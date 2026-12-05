import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { contract, golden } from '../tests/fixtures/cloud-context.mjs';
import { runtime } from '../tests/fixtures/runtime.mjs';

const current = new URL('..', import.meta.url);
const baseline = process.argv[2];
const sources = await Promise.all([
 ...(baseline ? [load('baseline', resolve(baseline))] : []),
 load('current', fileURLToPath(current)),
]);

async function load(label, directory) {
 const app = await import(pathToFileURL(resolve(directory, 'worker/app.js')).href);
 return {label, ...app};
}

async function time(run, samples = 21) {
 for (let i = 0; i < 5; i++) await run();
 const timings = [];
 for (let i = 0; i < samples; i++) {
  const start = performance.now();
  await run();
  timings.push(performance.now() - start);
 }
 timings.sort((a, b) => a - b);
 const at = quantile => Number(timings[Math.ceil(samples * quantile) - 1].toFixed(3));
 return {p50_ms: at(0.5), p95_ms: at(0.95)};
}

const rows = [];
for (const entries of [100, 1000, 10_000, 50_000]) {
 const env = runtime();
 try {
  const store = sources.at(-1).context(env).store;
  const scope = contract.bindings.account_sha256 + ':' + contract.bindings.kb_id;
  await store.put('settings', 'policy', contract.policy);
  await store.put('settings', 'bindings', contract.bindings);
  for (let i = 0; i < entries; i++) {
   const entry_id = '00000000-0000-0000-0000-' + i.toString(16).padStart(12, '0');
   await store.put('governance_index', `${scope}:${entry_id}:1.0`, {
    entry_id, version: '1.0', media_id: `fixture-${i}`, metadata: golden.metadata,
    content_sha256: golden.content_sha256, body_sha256: golden.body_sha256, filename: golden.filename,
   });
  }
  const {entry_id} = golden.entry;
  for (const version of ['1.0', '2.0', '10.0']) {
   await store.put('governance_index', `${scope}:${entry_id}:${version}`, {entry_id, version, media_id: `target-${version}`, metadata: golden.metadata});
  }

  let pages = 0;
  const prepare = env.DB.prepare.bind(env.DB);
  env.DB.prepare = sql => {
   if (sql.startsWith('SELECT document_key,payload FROM documents')) pages++;
   return prepare(sql);
  };
  for (const source of sources) {
   const query = async () => {
    pages = 0;
    const response = await source.default.fetch(new Request('https://bench.invalid/bridge/v1/governance', {
     method: 'POST', headers: {'x-ima-bridge-token': env.IMA_CLOUD_BRIDGE_TOKEN},
     body: JSON.stringify({action: 'index.lookup', entry_id}),
    }), env);
    const result = await response.json();
    assert.equal(result.status, 'succeeded');
    assert.deepEqual(result.versions.map(row => row.version), ['1.0', '2.0', '10.0']);
   };
   rows.push({scenario: 'governance.index.lookup', entries: entries + 3, build: source.label, ...await time(query), index_pages: pages});
  }
 } finally { env.close(); }
}

const args = {content: '中😀'.repeat(500_000)};
for (const source of sources) {
 const {inputSchema} = source.TOOLS.find(tool => tool.name === 'ima_hash_text');
 rows.push({scenario: 'validateArgs (3.5 MB UTF-8)', build: source.label, ...await time(() => source.validateArgs(args, inputSchema))});
}
console.table(rows);
