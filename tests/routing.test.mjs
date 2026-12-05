import test from 'node:test';
import assert from 'node:assert/strict';
import {context} from './fixtures/cloud-context.mjs';
import {directoryAction} from '../worker/directories.js';
import {knowledgeAction} from '../worker/knowledge.js';
import {upgradePolicy} from '../worker/governance.js';
import {stable} from '../worker/storage.js';
test('fresh directory scan discovers native children and enforces explicit scanned destination',async()=>{
 const c=context(),invoke=c.invoke;await upgradePolicy(c);
 c.invoke=async(d,q)=>q.action==='folder.list'?{status:'succeeded',data:{items:q.folder_id==='folder-learning'?[{kind:'folder',media_id:'child',title:'01_主题'}]:[],has_more:false}}:invoke(d,q);
 await c.store.put('directories','child',{directory_id:'child',folder_id:'child',kb_id:'test-kb',primary_category:'learning',parent_folder_id:'folder-learning',name:'01_主题',depth:2,status:'ready'});
 const scan=await directoryAction('list',{refresh:true,for_request_id:'routed'},c);assert.equal(scan.status,'succeeded');assert.ok(scan.scan_id);
 const policy=await directoryAction('policy',{enabled:true,confirmation:'允许按需创建子目录并自动归类'},c);assert.equal(policy.status,'succeeded');
 const q={action:'ingest',request_id:'routed',policy_version:'2.0.0',mode:'organize',object:{key:'routed',type:'concept'},expected_version:0,material:{source_id:'source',locator:'source',content:'original',kind:'original'},entry:{title:'主题',primary_category:'learning',body:'正文'},execute:true};
 assert.equal((await knowledgeAction(q,c)).message,'directory_scan_and_selection_required');
 q.entry.directory_id='child';q.directory_scan_id=scan.scan_id;const r=await knowledgeAction(q,c);assert.equal(r.status,'succeeded',JSON.stringify(r));assert.equal(c.transport.folder_id,'child');
 const replay=await knowledgeAction({...q,reconcile:true},c);assert.equal(replay.replayed,true);
 await c.store.put('media_locations',stable({kb_id:'test-kb',media_id:r.object.media_id}),{folder_id:'moved',path:[{name:'新位置'}]});
 assert.equal((await knowledgeAction({action:'object.get',object_key:q.object.key},c)).object.current_location.folder_id,'moved');
 const bad={...q,request_id:'wrong-category',entry:{...q.entry,primary_category:'health'}};assert.equal((await knowledgeAction(bad,c)).status,'blocked');
 await c.store.put('directory_scans',scan.scan_id,{...scan,checked_at:'2020-01-01T00:00:00Z'});assert.equal((await knowledgeAction({...q,request_id:'stale'},c)).status,'blocked');
});
test('standing folder authorization is persisted, can be revoked, and requires the exact real grant',async()=>{
 const c=context();await upgradePolicy(c);const folders=new Map();let writes=0;
 c.invoke=async(d,q)=>q.action==='folder.list'?{status:'succeeded',data:{items:folders.get(q.folder_id)||[],has_more:false}}:q.action==='folder.create'?(writes++,folders.set(q.folder_id,[{media_id:'new',title:q.name,kind:'folder'}]),{status:'succeeded',resource:{folder_id:'new',kb_id:'test-kb'}}):{status:'unknown'};
 const p=await directoryAction('plan',{primary_category:'learning',paths:[{topics:['新主题'],purpose:'现有目录不适合本次知识卡'}]},c),q={plan_id:p.plan.plan_id,revision:1,decision:'confirm',authorization_mode:'standing',confirmation:'允许按需创建文件夹'};
 assert.equal((await directoryAction('apply',q,c)).status,'blocked');assert.equal(writes,0);
 await directoryAction('policy',{enabled:true,confirmation:q.confirmation},c);
 assert.equal((await directoryAction('apply',{...q,confirmation:'made up'},c)).status,'blocked');
 assert.equal((await directoryAction('apply',q,c)).status,'succeeded');assert.equal(writes,1);
 await directoryAction('policy',{enabled:false,confirmation:'关闭自动建目录'},c);assert.equal((await directoryAction('apply',q,c)).status,'blocked');assert.equal(writes,1);
});
test('failed folder scan never returns an apparently complete scan',async()=>{
 const c=context();c.invoke=async()=>({status:'unavailable'});const r=await directoryAction('list',{refresh:true},c);assert.equal(r.status,'verification_pending');assert.equal(r.scan_id,undefined);
});
