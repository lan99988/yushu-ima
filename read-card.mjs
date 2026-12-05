// 完整读取条目原文并落盘：node read-card.mjs <media_id> <outfile>
import fs from 'node:fs';
import {bridgePayload, withLocalBridge} from './scripts/local-ima-bridge.mjs';

const [mediaId, outFile] = process.argv.slice(2);
if (!mediaId || !outFile) { console.error('usage: node read-card.mjs <media_id> <outfile>'); process.exit(2); }
const payload = bridgePayload(await withLocalBridge(call => call('ima_read_media', {media_id: mediaId})));
const content = payload?.data?.content;
if (payload?.status !== 'succeeded' || typeof content !== 'string') throw Error('未读回完整正文，输出文件未改动');
fs.writeFileSync(outFile, content, 'utf8');
console.log('status:', payload.status);
console.log('bytes:', Buffer.byteLength(content, 'utf8'));
console.log('has json fence:', content.includes('```json'));
console.log('has divider:', content.includes('\n---\n'));
console.log('head:', JSON.stringify(content.slice(0, 60)));
console.log('tail:', JSON.stringify(content.slice(-60)));
