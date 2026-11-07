import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import worker from '../worker/app.js';

const uri='ui://ima/discussion-intake';
async function rpc(method,params={},authenticated=true){
 const headers={'content-type':'application/json'};
 if(authenticated)headers['oai-authenticated-user-id']='owner-test';
 const response=await worker.fetch(new Request('https://service.example/mcp',{method:'POST',headers,body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})}),{});
 return {status:response.status,body:await response.json()};
}
test('discussion tool exposes a real UI resource, remains read-only, and needs no storage',async()=>{
 const {body}=await rpc('tools/list');
 const tool=body.result.tools.find(t=>t.name==='ima_offer_knowledge_save');
 assert.ok(tool);
 assert.equal(tool.annotations.readOnlyHint,true);
 assert.equal(tool.annotations.openWorldHint,false);
 assert.equal(tool._meta.ui.resourceUri,uri);
 const call=await rpc('tools/call',{name:tool.name,arguments:{topic:'鱼油'}});
 assert.equal(call.body.result.isError,undefined);
 assert.equal(call.body.result.structuredContent.topic,'鱼油');
 assert.match(call.body.result.content[0].text,/尚未入库/);
 assert.match(call.body.result.structuredContent.save_message,/最新/);
 assert.match(call.body.result.structuredContent.save_message,/鱼油/);
});
test('UI discovery works and resource reads enforce caller identity and exact URI',async()=>{
 const list=await rpc('resources/list');
 assert.ok(list.body.result.resources.some(r=>r.uri===uri));
 const read=await rpc('resources/read',{uri});
 assert.equal(read.body.result.contents[0].mimeType,'text/html;profile=mcp-app');
 assert.match(read.body.result.contents[0].text,/现在归纳入知识库/);
 assert.equal((await rpc('resources/read',{uri},false)).status,401);
 assert.ok((await rpc('resources/read',{uri:'file:///secret'})).body.error);
 assert.equal((await rpc('tools/call',{name:'ima_offer_knowledge_save',arguments:{topic:'鱼油'}},false)).status,401);
 const invalid=await rpc('tools/call',{name:'ima_offer_knowledge_save',arguments:{topic:'鱼油',execute:true}});
 assert.equal(invalid.body.result.isError,true);
});

async function widget(){
 const {body}=await rpc('resources/read',{uri});
 const html=body.result.contents[0].text;
 const elements=new Map(['save','continue','topic','status','fallback'].map(id=>[id,{disabled:false,hidden:true,textContent:'',addEventListener(event,fn){this[event]=fn;}}]));
 const messages=[],listeners={};
 const parent={postMessage(message){messages.push(message);}};
 const sandbox={console,setTimeout,clearTimeout,Map,Promise,Error,JSON,window:{parent,addEventListener(name,fn){listeners[name]=fn;}},document:{getElementById:id=>elements.get(id),documentElement:{style:{setProperty(){}},dataset:{}}}};
 vm.runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/)[1],sandbox);
 const receive=data=>listeners.message({source:parent,data});
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 const init=messages.find(m=>m.method==='ui/initialize');
 receive({jsonrpc:'2.0',id:init.id,result:{hostCapabilities:{message:{}},hostContext:{theme:'dark'}}});
 await flush();
 return {html,elements,messages,receive,flush};
}
test('continue never sends a save; a subsequent result updates scope; click sends once and awaits host acknowledgment',async()=>{
 const w=await widget();
 w.receive({jsonrpc:'2.0',method:'ui/notifications/tool-result',params:(await rpc('tools/call',{name:'ima_offer_knowledge_save',arguments:{topic:'第一轮'}})).body.result});
 w.elements.get('continue').click();
 assert.equal(w.messages.filter(m=>m.method==='ui/message').length,0);
 assert.match(w.elements.get('status').textContent,/追问/);
 const topic='<img src=x onerror=alert(1)>';
 w.receive({jsonrpc:'2.0',method:'ui/notifications/tool-result',params:(await rpc('tools/call',{name:'ima_offer_knowledge_save',arguments:{topic}})).body.result});
 assert.equal(w.elements.get('topic').textContent,topic);
 assert.equal(w.html.includes('innerHTML'),false);
 const saving=w.elements.get('save').click();
 w.elements.get('save').click();
 assert.equal(w.messages.filter(m=>m.method==='ui/message').length,1);
 const request=w.messages.find(m=>m.method==='ui/message');
 assert.equal(request.params.role,'user');
 assert.equal(request.params.content.type,'text');
 assert.match(request.params.content.text,/最新/);
 assert.ok(request.params.content.text.includes(topic));
 assert.doesNotMatch(w.elements.get('status').textContent,/已保存|已入库/);
 w.receive({jsonrpc:'2.0',id:request.id,result:{}});
 await saving;
 assert.match(w.elements.get('status').textContent,/已发出/);
 assert.doesNotMatch(w.elements.get('status').textContent,/已保存|已入库/);
});
test('denied send is visible, restores retry, and exposes a usable text fallback',async()=>{
 const w=await widget();
 w.receive({jsonrpc:'2.0',method:'ui/notifications/tool-result',params:(await rpc('tools/call',{name:'ima_offer_knowledge_save',arguments:{topic:'鱼油'}})).body.result});
 const saving=w.elements.get('save').click();
 const request=w.messages.find(m=>m.method==='ui/message');
 w.receive({jsonrpc:'2.0',id:request.id,error:{code:-32000,message:'denied'}});
 await saving;
 assert.equal(w.elements.get('save').disabled,false);
 assert.equal(w.elements.get('fallback').hidden,false);
 assert.match(w.elements.get('status').textContent,/未发出/);
});
