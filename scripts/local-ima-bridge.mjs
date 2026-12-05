import net from 'node:net';
import {access, readFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';

export const workspace = fileURLToPath(new URL('../', import.meta.url));
const address = {host: '127.0.0.1', port: 8787};

function probe() {
 return new Promise(resolve => {
  const socket = net.connect(address);
  const finish = ready => { socket.destroy(); resolve(ready); };
  socket.setTimeout(300);
  socket.once('connect', () => finish(true));
  socket.once('timeout', () => finish(false));
  socket.once('error', () => finish(false));
 });
}

async function bridgeToken() {
 if (process.env.IMA_CLOUD_BRIDGE_TOKEN) return process.env.IMA_CLOUD_BRIDGE_TOKEN;
 const local = await readFile(new URL('../.dev.vars', import.meta.url), 'utf8').catch(error => {
  if (error.code !== 'ENOENT') throw error;
  return '';
 });
 const token = local.match(/^IMA_CLOUD_BRIDGE_TOKEN=(.+)$/m)?.[1].trim();
 if (!token) throw Error('请配置 IMA_CLOUD_BRIDGE_TOKEN');
 return token;
}

export async function withLocalBridge(work) {
 const token = await bridgeToken();
 let child;
 try {
  if (!await probe()) {
   const server = fileURLToPath(new URL('../local-server.mjs', import.meta.url));
   await access(server).catch(() => { throw Error('本地桥尚未启动，且找不到 local-server.mjs'); });
   child = spawn(process.execPath, [server], {cwd: workspace, windowsHide: true, stdio: 'ignore'});
   let startError;
   child.once('error', error => { startError = error; });
   let ready = false;
   for (let attempt = 0; attempt < 40 && child.exitCode === null && !startError; attempt++) {
    await delay(250);
    if (await probe()) { ready = true; break; }
   }
   if (startError) throw startError;
   if (!ready) throw Error('本地桥未在限定时间内启动');
  }
  return await work(async (name, args) => {
   const response = await fetch(`http://${address.host}:${address.port}/bridge/v1/mcp`, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(120_000),
    headers: {'content-type': 'application/json', 'x-ima-bridge-token': token},
    body: JSON.stringify({jsonrpc: '2.0', id: crypto.randomUUID(), method: 'tools/call', params: {name, arguments: args}}),
   });
   return response.json();
  });
 } finally { child?.kill(); }
}

export function bridgePayload(response) {
 if (response?.error) throw Error('本地桥返回 RPC 错误');
 const text = response?.result?.content?.[0]?.text;
 try { return JSON.parse(text); } catch { return {raw: text}; }
}
