// 通用卡片修订：node update-card.mjs <mediaId> <folderId> <bodyFile> <requestPrefix>
// 流程：编辑预览 → 新版本创建 → 旧卡删除预览 → 删除执行 → 读回核对。自带桥生命周期。
import fs from 'node:fs';
import path from 'node:path';
import {bridgePayload, withLocalBridge, workspace} from './scripts/local-ima-bridge.mjs';

const log = (k, v) => console.log(k, ':', typeof v === 'string' ? v : JSON.stringify(v)?.slice(0, 400));

const [mediaId, folderId, bodyFile, prefix] = process.argv.slice(2);
if (!mediaId || !folderId || !bodyFile || !prefix) {
  console.error('usage: node update-card.mjs <mediaId> <folderId> <bodyFile> <requestPrefix>');
  process.exit(2);
}
const BODY = fs.readFileSync(path.resolve(workspace, bodyFile), 'utf8');
const RID = `${prefix}-${new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14)}`;
await withLocalBridge(async call => {
  const mcp = async (name, args) => bridgePayload(await call(name, args));

  log('修订目标', mediaId.slice(-14));
  log('新正文字节', Buffer.byteLength(BODY, 'utf8'));

  const ed = await mcp('ima_edit_preview', {workspace: 'isolated', request_id: RID, media_id: mediaId, folder_id: folderId, new_content: BODY});
  log('1.编辑预览', `${ed.status}${ed.message ? ' / ' + ed.message : ''}`);
  log('1.新文件名', ed.replacement_plan?.create_arguments?.filename);
  log('1.候选版本', ed.preview?.candidate?.version);
  if (ed.status !== 'preview') { process.exitCode = 1; return; }

  const created = await mcp('ima_create_text_file', ed.replacement_plan.create_arguments);
  log('2.新版本创建', `${created.status}${created.message ? ' / ' + created.message : ''}`);
  const newMedia = created.resource?.media_ids?.[0] || created.receipt?.media_ids?.[0] || null;
  log('2.新 media_id', newMedia || '(none)');
  if (created.status !== 'succeeded' || !newMedia) { process.exitCode = 1; return; }

  const dp = await mcp('ima_delete_preview', {...ed.replacement_plan.delete_arguments, workspace: 'isolated'});
  log('3.旧卡删除预览', `${dp.status}${dp.message ? ' / ' + dp.message : ''}`);
  if (dp.status === 'preview') {
    const del = await mcp('ima_delete_execute', {workspace: 'isolated', request_id: ed.replacement_plan.delete_arguments.request_id, preview_hash: dp.preview_hash});
    log('3.旧卡删除执行', `${del.status}${del.message ? ' / ' + del.message : ''}`);
    if (del.status !== 'succeeded') log('3.待核对请求号', ed.replacement_plan.delete_arguments.request_id);
  }

  const payload = await mcp('ima_read_media', {media_id: newMedia});
  const content = payload.data?.content;
  if (payload.status !== 'succeeded' || typeof content !== 'string') throw Error('未读回完整新版本正文');
  const output = /\.md$/i.test(bodyFile) ? bodyFile.replace(/\.md$/i, '.remote.md') : bodyFile + '.remote.md';
  fs.writeFileSync(path.resolve(workspace, output), content, 'utf8');
  const title = (BODY.match(/^# (.+)$/m) || [])[1] ?? '';
  log('4.读回字节', Buffer.byteLength(content, 'utf8'));
  log('4.含 JSON 围栏', content.includes('```json'));
  log('4.含分隔线', content.includes('\n---\n'));
  log('4.开头是标题', title ? content.startsWith(`# ${title}\n\n`) : content.startsWith('# '));
  log('4.正文与预览一致', content === ed.replacement_plan.create_arguments.content);
  log('4.NEW_MEDIA', newMedia);
});
