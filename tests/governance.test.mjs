import test from 'node:test';
import assert from 'node:assert/strict';
import {context,golden,contract} from './fixtures/cloud-context.mjs';
const mod=await import('../worker/governance.js').catch(()=>({}));
const run=(a,q,c)=>mod.governance(a,q,c);
const prepare=(q={})=>({policy_version:'1.0.0',request_id:'req-1',entry:structuredClone(golden.entry),...q});
test('治理导出契约',()=>assert.equal(typeof mod.governance,'function'));
test('金样正文/元数据/文件名和三个hash完全一致，且正文不再内嵌元数据',async()=>{const r=await run('entry.prepare',prepare(),context());assert.equal(r.status,'preview');for(const k of ['filename','body_sha256','content_sha256','metadata_sha256'])assert.equal(r.artifact[k],golden[k],k);assert.deepEqual(r.metadata,golden.metadata);assert.equal(r.transport_request.content,golden.content);assert.ok(!r.transport_request.content.includes('```json'));assert.ok(!r.transport_request.content.includes('\n---\n'));});
test('optional title_only_v1 naming keeps content and legacy contract unchanged and binds its reservation',async()=>{
 const c=context(),q=prepare({naming_profile:'title_only_v1',entry:{...golden.entry,title:'鱼油'}});const p=await run('entry.prepare',q,c);assert.equal(p.status,'preview',JSON.stringify(p));assert.equal(p.transport_request.filename,'鱼油.md');
 c.receipt=await c.invoke('kb',{...p.transport_request,execute:true});assert.equal((await run('index.commit',{...q,media_id:'media-1'},c)).status,'succeeded');
 const changed={...q};delete changed.naming_profile;assert.equal((await run('entry.prepare',changed,c)).status,'conflict');
 assert.equal((await run('entry.prepare',prepare({naming_profile:'unsafe'}),context())).status,'invalid_input');
});
test('a durable website publication with inline metadata can finish indexing its original bytes', async () => {
 const c = context(), q = prepare({naming_profile:'title_only_v1'});
 const preview = await run('entry.prepare', q, c);
 assert.equal(preview.status, 'preview');
 const heading = '# ' + preview.metadata.title + '\n\n';
 const body = preview.transport_request.content.slice(heading.length);
 const legacy = heading + '```json\n' + mod.packed(preview.metadata, 2) + '\n```\n\n---\n\n' + body;
 assert.notEqual(legacy, preview.transport_request.content);
 await c.invoke('kb', {...preview.transport_request, content:legacy, execute:true});
 const replay = await run('entry.prepare', q, c);
 assert.equal(replay.transport_request.content, legacy);
 assert.equal(replay.artifact.content_sha256, await mod.sha(legacy));
 const commit = await run('index.commit', {...q, media_id:'media-1'}, c);
 assert.equal(commit.status, 'succeeded', JSON.stringify(commit));
 const read = await run('entry.get', {entry_id:q.entry.entry_id, include_content:true}, c);
 assert.equal(read.content, legacy);
 assert.equal(c.calls.filter(x => x.q.execute === true).length, 1);
});
test('只接受settings绑定且拒绝请求覆盖、非法字段和失效政策',async()=>{for(const q of [prepare({kb_id:'evil'}),prepare({entry:{...golden.entry,typo:true}}),prepare({entry:{...golden.entry,title:' unsafe'}})])assert.equal((await run('entry.prepare',q,context())).status,'invalid_input');const c=context();await c.store.put('settings','policy',{...contract.policy,policy_version:'2.0'});assert.equal((await run('entry.prepare',prepare(),c)).status,'unavailable');});
test('schema检查必填绑定与真正日期，不接受未注册分类',async()=>{const c=context();const b=structuredClone(contract.bindings);delete b.categories.learning.verified_at;await c.store.put('settings','bindings',b);assert.equal((await run('entry.prepare',prepare(),c)).status,'unavailable');for(const e of [{updated_date:'2026-02-30'},{primary_category:'fake'},{sources:[{kind:'url',locator:'https://u:p@example.org'}]}])assert.equal((await run('entry.prepare',prepare({entry:{...golden.entry,...e}}),context())).status,'invalid_input');});
test('原子预留同版本和request，冲突不能覆盖',async()=>{const c=context();const rs=await Promise.all(['a','b'].map(request_id=>run('entry.prepare',prepare({request_id}),c)));assert.equal(rs.filter(x=>x.status==='preview').length,1);assert.ok(rs.some(x=>x.status==='conflict'));assert.equal((await run('entry.prepare',prepare({request_id:'a',entry:{...golden.entry,body:'不同正文'}}),c)).status,'conflict');});
test('commit从防重放invoke取收据并校验远程原文；失败不登记',async()=>{const c=context(),q=prepare();const p=await run('entry.prepare',q,c);c.receipt=await c.invoke('kb',{...p.transport_request,execute:true});c.remoteContent='篡改';assert.equal((await run('index.commit',{...q,media_id:'media-1'},c)).status,'verification_pending');assert.equal((await run('index.lookup',{entry_id:q.entry.entry_id},c)).latest,null);c.remoteContent=p.transport_request.content;assert.equal((await run('index.commit',{...q,media_id:'media-1'},c)).status,'succeeded');assert.equal((await run('index.lookup',{entry_id:q.entry.entry_id},c)).latest.version,'1.0');assert.equal(c.calls.filter(x=>x.q.execute===true).length,1);});
test('低层unknown和伪造q收据不会成为成功',async()=>{const c=context(),q=prepare();await run('entry.prepare',q,c);assert.equal((await run('index.commit',{...q,media_id:'media-1'},c)).status,'unknown');assert.equal((await run('index.commit',{...q,media_id:'media-1',receipt:{status:'succeeded'}},c)).status,'invalid_input');});
test('兼容action桥且分页读取全部索引',async()=>{assert.equal((await mod.handleGovernanceBridge({action:'policy.get'},context())).status,'succeeded');assert.equal((await run('index.lookup',{entry_id:'bad'},context())).status,'invalid_input');});

test('index lookup paginates only the requested entry and sorts versions numerically', async () => {
 const c = context();
 const scope = contract.bindings.account_sha256 + ':' + contract.bindings.kb_id;
 const entry_id = golden.entry.entry_id;
 for (let i = 1; i <= 51; i++) {
  const version = i + '.0';
  await c.store.put('governance_index', `${scope}:${entry_id}:${version}`, {entry_id, version, media_id: `m${i}`});
 }
 await c.store.put('governance_index', `${scope}:00000000-0000-0000-0000-000000000001:1.0`, {entry_id: 'another', version: '1.0'});
 const list = c.store.list.bind(c.store);
 const prefixes = [];
 c.store.list = (collection, options) => {
  if (collection === 'governance_index') prefixes.push(options.prefix);
  return list(collection, options);
 };
 const result = await run('index.lookup', {entry_id}, c);
 assert.equal(result.status, 'succeeded');
 assert.equal(result.versions.length, 51);
 assert.equal(result.latest.version, '51.0');
 assert.ok(prefixes.length > 0);
 assert.ok(prefixes.every(prefix => prefix === `${scope}:${entry_id}:`), JSON.stringify(prefixes));
});

test('release targets the two entries of a complete reservation and leaves other requests intact', async () => {
 const c = context(), ours = prepare({request_id: 'ours'}), other = prepare({request_id: 'other'});
 other.entry.entry_id = '00000000-0000-0000-0000-000000000001';
 assert.equal((await run('entry.prepare', ours, c)).status, 'preview');
 assert.equal((await run('entry.prepare', other, c)).status, 'preview');
 const list = c.store.list.bind(c.store);
 c.store.list = async () => { throw Error('complete reservation must not scan the collection'); };
 assert.equal(await mod.releaseReservationForRequest(c, 'ours'), 2);
 c.store.list = list;
 assert.deepEqual((await c.store.list('governance_reservations')).items.map(row => row.value.request_id), ['other']);
 assert.equal((await run('entry.prepare', {...ours, request_id: 'retry'}, c)).status, 'preview');
});

test('release recovers the old reservation when the request row was removed earlier', async () => {
 const c = context(), ours = prepare({request_id: 'interrupted-release'});
 assert.equal((await run('entry.prepare', ours, c)).status, 'preview');
 const scope = contract.bindings.account_sha256 + ':' + contract.bindings.kb_id;
 await c.store.remove('governance_requests', `${scope}:${ours.request_id}`);
 assert.equal(await mod.releaseReservationForRequest(c, ours.request_id), 1);
 assert.equal((await run('entry.prepare', {...ours, request_id: 'retry'}, c)).status, 'preview');
});

test('绑定account hash拒绝非SHA256；空白source元数据不允许',async()=>{const c=context();await c.store.put('settings','bindings',{...contract.bindings,account_sha256:'not-sha256'});assert.equal((await run('policy.get',{},c)).status,'unavailable');assert.equal((await run('entry.prepare',prepare({entry:{...golden.entry,sources:[{kind:'book',locator:'  '}]}}),context())).status,'invalid_input');});
test('与实际transport分离resource/receipt兼容，私有blob原文也能读回',async()=>{const c=context(),q=prepare();const p=await run('entry.prepare',q,c);c.transport=p.transport_request;c.receipt={status:'succeeded',request_id:q.request_id,resource:{kb_id:'test-kb',folder_id:'folder-learning',media_ids:['media-1']},receipt:{input_sha256:p.artifact.content_sha256,stages:{readback:'verified'}}};await c.blobs.put('transport/content',p.transport_request.content,{contentType:'text/markdown'});const invoke=c.invoke.bind(c);c.invoke=async(d,r)=>r.action==='media.read'?{status:'succeeded',data:{blob_id:'transport/content',sha256:p.artifact.content_sha256,private:true}}:invoke(d,r);assert.equal((await run('index.commit',{...q,media_id:'media-1'},c)).status,'succeeded');});

test('低层顶层unknown即使携带旧成功receipt也不得登记',async()=>{const c=context(),q=prepare();const p=await run('entry.prepare',q,c);c.transport=p.transport_request;c.receipt={status:'unknown',receipt:{status:'succeeded',resource:{kb_id:'test-kb',folder_id:'folder-learning',filename:p.artifact.filename,content_sha256:p.artifact.content_sha256,media_ids:['media-1']}}};c.remoteContent=p.transport_request.content;assert.equal((await run('index.commit',{...q,media_id:'media-1'},c)).status,'unknown');});

test('commit仅用已持久operations记录，request或指纹篡改失败；不调用重发接口',async()=>{const c=context(),q=prepare();const p=await run('entry.prepare',q,c);const canonical={...p.transport_request};delete canonical.execute;const {packed,sha}=await import('../worker/governance.js');const receipt={status:'succeeded',resource:{kb_id:canonical.kb_id,folder_id:canonical.folder_id,filename:canonical.filename,content_sha256:p.artifact.content_sha256,media_ids:['media-1']}};const record={status:'succeeded',request:canonical,fingerprint:await sha(packed(canonical)+contract.bindings.account_sha256),receipt};await c.store.put('operations',q.request_id,record);c.remoteContent=p.transport_request.content;c.invoke=async(d,r)=>{assert.equal(r.action,'media.read');return {status:'succeeded',data:{content:c.remoteContent}};};assert.equal((await run('index.commit',{...q,media_id:'media-1'},c)).status,'succeeded');const c2=context();await run('entry.prepare',q,c2);await c2.store.put('operations',q.request_id,{...record,fingerprint:'bad'});assert.equal((await run('index.commit',{...q,media_id:'media-1'},c2)).status,'conflict');});

test('同一media不能登记为两个版本',async()=>{const c=context(),q=prepare();let p=await run('entry.prepare',q,c);c.receipt=await c.invoke('kb',{...p.transport_request,execute:true});assert.equal((await run('index.commit',{...q,media_id:'media-1'},c)).status,'succeeded');const next=prepare({request_id:'req-2',entry:{...golden.entry,body:'第二版',version:'2.0',previous_version:'1.0'}});p=await run('entry.prepare',next,c);const receipt=await c.invoke('kb',{...p.transport_request,execute:true});c.receipt={...receipt,resource:{...receipt.resource,media_ids:['media-1']}};assert.equal((await run('index.commit',{...next,media_id:'media-1'},c)).status,'conflict');});

test('policy.get保留本机政策原文件hash；有active绑定时版本/hash不符拒绝',async()=>{const c=context();assert.equal((await run('policy.get',{},c)).policy_sha256,contract.policy_sha256);await c.store.put('settings','active',{policy_version:'1.0.0',policy_sha256:'f'.repeat(64)});assert.equal((await run('policy.get',{},c)).status,'unavailable');});

test('隔离库可使用自己的名称而正式绑定仍严格校验',async()=>{const c=context();const b={...contract.bindings,kb_name:'隔离验收库'};await c.store.put('settings','bindings',b);assert.equal((await run('policy.get',{},c)).status,'unavailable');c.workspace='isolated';assert.equal((await run('policy.get',{},c)).status,'succeeded');b.kb_name='';await c.store.put('settings','bindings',b);assert.equal((await run('policy.get',{},c)).status,'unavailable');});

test('entry default content follows the replacement while an explicit historical publication stays immutable',async()=>{
 const c=context(),q=prepare(),p=await run('entry.prepare',q,c);c.receipt=await c.invoke('kb',{...p.transport_request,execute:true});assert.equal((await run('index.commit',{...q,media_id:'media-1'},c)).status,'succeeded');
 const {sha}=mod,currentText='# 修订正文\n',record=(await c.store.list('governance_index',{limit:100})).items[0];await c.store.put('governance_index',record.key,{...record.value,current_content:{state:'replaced',version:'1.1',media_id:'new-media',sha256:await sha(currentText),review_status:'pending'}});c.remoteContent=currentText;
 const current=await run('entry.get',{entry_id:q.entry.entry_id,include_content:true},c);assert.equal(current.content,currentText);assert.equal(current.content_source,'current_replacement');
 const old=await run('entry.get',{entry_id:q.entry.entry_id,version:'1.0',include_content:true},c);assert.equal(old.content,p.transport_request.content);assert.equal(old.entry.content_sha256,p.artifact.content_sha256);
 const next={...golden.entry,version:'2.0',previous_version:'1.1',body:'重新核查后的正式下一版'};assert.equal((await run('entry.prepare',prepare({request_id:'after-replacement',entry:next}),c)).status,'preview');
});
