// 反复核对一个待确认的原生删除，直到 resolved 或达到次数上限。
// 用法：node drain-delete.mjs <request_id> [workspace] [maxRounds]
import {bridgePayload, withLocalBridge} from './scripts/local-ima-bridge.mjs';

const rid = process.argv[2];
const workspace = process.argv[3] || 'isolated';
const maxRounds = Number(process.argv[4] || 12);
if (!rid || !Number.isSafeInteger(maxRounds) || maxRounds < 1) { console.error('usage: node drain-delete.mjs <request_id> [workspace] [maxRounds]'); process.exit(2); }

await withLocalBridge(async call => {
  for (let i = 1; i <= maxRounds; i += 1) {
    const out = bridgePayload(await call('ima_delete_reconcile', {workspace, request_id: rid}));
    const p = out.progress || {};
    console.log(`round ${i}: ${out.status} stage=${p.stage || '-'} folders=${p.scan?.folders_checked ?? '-'} pending=${p.scan?.pending_folders ?? '-'} items=${p.scan?.items_checked ?? '-'} ${out.message || ''}`);
    if (out.status !== 'verification_pending') { console.log('final:', JSON.stringify(out.verification || out.message || out.status)); break; }
  }
});
