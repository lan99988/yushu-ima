import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFile } from 'node:fs/promises';
let api = {};
try { api = await import('../worker/storage.js'); } catch {}
function database() {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE documents (collection TEXT NOT NULL, document_key TEXT NOT NULL, payload TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY(collection,document_key))');
  return { prepare(sql) { let values=[]; return {bind(...args){values=args;return this;},async first(){return db.prepare(sql).get(...values)||null;},async all(){return {results:db.prepare(sql).all(...values)};},async run(){const r=db.prepare(sql).run(...values);return {meta:{changes:Number(r.changes)}};}}; }};
}
test('persistent storage supports atomic create, CAS, pagination, and resource ownership',async()=>{
  assert.equal(typeof api.D1Store,'function');
  const store = new api.D1Store(database());
  assert.equal(await store.create('tasks','a',{n:1}),true);
  assert.equal(await store.create('tasks','a',{n:2}),false);
  assert.deepEqual(await store.get('tasks','a'),{n:1});
  assert.equal(await store.compareAndSwap('tasks','a',{n:0},{n:2}),false);
  assert.equal(await store.compareAndSwap('tasks','a',{n:1},{n:2}),true);
  await store.put('tasks','b',{n:3});
  const one=await store.list('tasks',{limit:1});assert.equal(one.has_more,true);
  const two=await store.list('tasks',{limit:1,cursor:one.next_cursor});assert.equal(two.items[0].key,'b');
  assert.equal(await store.acquireLock('note:1','r1'),true);
  assert.equal(await store.acquireLock('note:1','r2'),false);
  await store.releaseLock('note:1','r2');assert.equal(await store.acquireLock('note:1','r2'),false);
  await store.releaseLock('note:1','r1');assert.equal(await store.acquireLock('note:1','r2'),true);
});
test('write replay and timeout reconcile never dispatch a second create',async()=>{
  assert.equal(typeof api.runOperation,'function');
  const store=new api.D1Store(database());let writes=0;let reads=0;
  const provider=async(domain,q,ctx)=>{if(q.reconcile){reads++;return {status:'succeeded',resource:{note_id:'n1'}};}writes++;await ctx.onStage({resource:{note_id:'n1'}});return {status:'unknown',resource:{note_id:'n1'}};};
  const q={action:'create',request_id:'req-1',execute:true,content:'中文'};
  assert.equal((await api.runOperation('notes',q,{store,provider,env:{}})).status,'unknown');
  assert.equal((await api.runOperation('notes',q,{store,provider,env:{}})).status,'verification_pending');
  assert.equal(writes,1);
  assert.equal((await api.runOperation('notes',{...q,reconcile:true},{store,provider,env:{}})).status,'succeeded');
  assert.equal(reads,1);assert.equal(writes,1);
  assert.equal((await api.runOperation('notes',q,{store,provider,env:{}})).replayed,true);
  assert.equal((await api.runOperation('notes',{...q,content:'changed'},{store,provider,env:{}})).status,'conflict');
});
test('concurrent different requests cannot mutate same note and the loser can resume only before dispatch',async()=>{
  assert.equal(typeof api.runOperation,'function');const store=new api.D1Store(database());
  let resume;const gate=new Promise(r=>resume=r);let writes=0;
  const provider=async()=>{writes++;await gate;return {status:'succeeded',resource:{note_id:'same'}};};
  const ctx={store,provider,env:{}};
  const a=api.runOperation('notes',{action:'rename',request_id:'a',note_id:'same',title:'A',execute:true},ctx);
  await new Promise(r=>setTimeout(r,10));
  const b=await api.runOperation('notes',{action:'rename',request_id:'b',note_id:'same',title:'B',execute:true},ctx);
  assert.equal(b.status,'conflict');assert.equal(writes,1);resume();await a;
});
test('only a proven same-name preflight conflict may resume the exact original execute after host authorization',async()=>{
 const store=new api.D1Store(database()),q={action:'text.create',request_id:'preflight',execute:true,kb_id:'k',filename:'x.md',content:'original'};let calls=0;
 const ctx={store,env:{},provider:async()=>{calls++;return calls===1?{status:'conflict',message:'same_name_file_exists',receipt:{stages:{}}}:{status:'succeeded',resource:{media_ids:['new']}};}};
 assert.equal((await api.runOperation('kb',q,ctx)).status,'conflict');ctx.authorizeSameNameReplacement=async()=>true;
 assert.equal((await api.runOperation('kb',{...q,reconcile:true},ctx)).status,'conflict');assert.equal(calls,1);
 assert.equal((await api.runOperation('kb',{...q,content:'changed'},ctx)).status,'conflict');assert.equal(calls,1);
 assert.equal((await api.runOperation('kb',q,ctx)).status,'succeeded');assert.equal(calls,2);
 assert.equal((await store.get('operations',q.request_id)).recovery_history[0].reason,'verified_consolidation_same_name_preflight');
});
test('same-name recovery never retries a request with any write intent or recorded media',async()=>{
 for(const fault of ['stage','receipt_stage','media']){
  const store=new api.D1Store(database()),q={action:'text.create',request_id:'unsafe-'+fault,execute:true,kb_id:'k',filename:'x.md',content:'original'};let calls=0;
  const ctx={store,env:{},provider:async()=>{calls++;return {status:'conflict',message:'same_name_file_exists',receipt:{stages:{}}};},authorizeSameNameReplacement:async()=>true};
  await api.runOperation('kb',q,ctx);const row=await store.get('operations',q.request_id);
  if(fault==='stage')row.state.stage='create_media';if(fault==='receipt_stage')row.receipt.receipt.stages.create_media='before';if(fault==='media')row.receipt.resource.media_ids=['old'];await store.put('operations',q.request_id,row);
  assert.equal((await api.runOperation('kb',q,ctx)).status,'conflict');assert.equal(calls,1);
 }
});

test('prefix and cursor preserve supplementary Unicode keys in SQLite order', async () => {
  const store = new api.D1Store(database());
  const keys = ['prefix', 'prefix\uffff', 'prefix😀', 'prefix\u{10ffff}x'];
  for (const key of ['', ...keys, 'prefiy', '\u{10ffff}', '\u{10ffff}x']) await store.put('keys', key, {});
  const page = await store.list('keys', {prefix: 'prefix', limit: 2});
  assert.deepEqual(page.items.map(row => row.key), keys.slice(0, 2));
  assert.equal(page.has_more, true);
  assert.deepEqual((await store.list('keys', {prefix: 'prefix', cursor: page.next_cursor})).items.map(row => row.key), keys.slice(2));
  assert.deepEqual((await store.list('keys', {prefix: '\u{10ffff}'})).items.map(row => row.key), ['\u{10ffff}', '\u{10ffff}x']);
  const first = await store.list('keys', {limit: 1});
  assert.equal(first.items[0].key, '');
  assert.equal((await store.list('keys', {limit: 1, cursor: first.next_cursor})).items[0].key, 'prefix');
});

test('a completed transport can replay and clean up its own lock after an interrupted release', async () => {
  const store = new api.D1Store(database());
  const release = store.releaseLock.bind(store);
  let interrupted = false;
  store.releaseLock = async (...args) => {
    if (!interrupted) { interrupted = true; throw Error('interrupted lock release'); }
    return release(...args);
  };
  let writes = 0;
  const ctx = {store, env: {}, provider: async () => { writes++; return {status: 'succeeded'}; }};
  const q = {action: 'rename', request_id: 'old', note_id: 'same', title: 'A', execute: true};
  await assert.rejects(api.runOperation('notes', q, ctx), /interrupted lock release/);
  assert.equal((await api.runOperation('notes', q, ctx)).replayed, true);
  assert.equal(writes, 1);
  assert.equal((await api.runOperation('notes', {...q, request_id: 'next', title: 'B'}, ctx)).status, 'succeeded');
  assert.equal(writes, 2);
});

test('a delayed resource conflict cannot overwrite the completion of the same request', async () => {
  const store = new api.D1Store(database());
  const acquire = store.acquireLock.bind(store);
  const q = {action: 'rename', request_id: 'same-request', note_id: 'same', title: 'A', execute: true};
  let writes = 0;
  const ctx = {store, env: {}, provider: async () => { writes++; return {status: 'succeeded'}; }};
  store.acquireLock = async (key, id) => {
    store.acquireLock = acquire;
    // Another attempt completes between the busy lock result and the losing ledger update.
    assert.equal((await api.runOperation('notes', q, ctx)).status, 'succeeded');
    return false;
  };
  await api.runOperation('notes', q, ctx);
  assert.equal((await store.get('operations', q.request_id)).status, 'succeeded');
  assert.equal((await api.runOperation('notes', q, ctx)).replayed, true);
  assert.equal(writes, 1);
});

test('reconcile leaves a blocked request undispatched and available for a later explicit execution', async () => {
  const store = new api.D1Store(database());
  const q = {action: 'rename', request_id: 'waiting', note_id: 'same', title: 'A', execute: true};
  const resource = api.stable({domain: 'knowledge', note_id: 'same'}, true);
  await store.acquireLock(resource, 'busy');
  let writes = 0;
  const ctx = {store, env: {}, provider: async () => { writes++; return {status: 'succeeded'}; }};
  assert.equal((await api.runOperation('notes', q, ctx)).status, 'conflict');
  await store.releaseLock(resource, 'busy');
  assert.equal((await api.runOperation('notes', {...q, reconcile: true}, ctx)).status, 'verification_pending');
  assert.equal(writes, 0);
  assert.equal(await store.get('locks', resource), null);
  assert.equal((await api.runOperation('notes', q, ctx)).status, 'succeeded');
  assert.equal(writes, 1);
});
