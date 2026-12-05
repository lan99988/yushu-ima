// 单次探测：node probe-one.mjs <tool> '<json>' —— 自带桥生命周期，打印原始返回。
import {withLocalBridge} from './scripts/local-ima-bridge.mjs';

const [name, raw] = process.argv.slice(2);
if (!name) { console.error('usage: node probe-one.mjs <tool> [json]'); process.exit(2); }
const args = JSON.parse(raw || '{}');
const j = await withLocalBridge(call => call(name, args));
console.log(JSON.stringify(j, null, 1).slice(0, 3000));
