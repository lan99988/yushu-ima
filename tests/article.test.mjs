import test from 'node:test';
import assert from 'node:assert/strict';
import {context} from './fixtures/cloud-context.mjs';
import {knowledgeAction} from '../worker/knowledge.js';
test('new articles retain author JSON but exclude generated metadata and history',async()=>{
 const c=context(),body='# Example\n\n## 摘要\n论点\n\n```json\n{"example":true}\n```';
 const q={action:'ingest',request_id:'article',policy_version:'2.0.0',mode:'organize',object:{key:'article',type:'concept'},material:{source_id:'private-id',locator:'source',content:'source',kind:'original'},entry:{title:'Example',primary_category:'learning',body},expected_version:0,execute:true};
 const r=await knowledgeAction(q,c);assert.equal(r.status,'succeeded',JSON.stringify(r));assert.equal(c.transport.content,body+'\n');assert.equal(c.transport.filename,'Example.md');assert.equal(r.object.materials[0].source_id,'private-id');
});
