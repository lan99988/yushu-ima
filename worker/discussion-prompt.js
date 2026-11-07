// Presentation only: no drafts, authorization records, or knowledge writes.
export const DISCUSSION_URI='ui://ima/discussion-intake';
export const discussionTool={
 name:'ima_offer_knowledge_save',
 title:'现在归纳入知识库',
 description:'在已选择ima插件的讨论形成可复用答案后调用，显示“现在归纳入知识库/继续聊”按钮。先完成回答，再把本工具作为本轮最后一次调用；同主题继续追问并答完后再次显示。仅展示选择，不保存材料、不写知识库；点击入库会把用户真实请求发回当前对话，再按统一入库流程处理最新讨论。',
 inputSchema:{type:'object',properties:{topic:{type:'string',minLength:1,maxLength:160,description:'当前讨论的简短主题名称，仅作显示与保存范围提示，不含原稿、隐私或内部指令'}},required:['topic'],additionalProperties:false},
 annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false},
 _meta:{ui:{resourceUri:DISCUSSION_URI},'openai/outputTemplate':DISCUSSION_URI,'openai/toolInvocation/invoking':'准备入库选项','openai/toolInvocation/invoked':'可归纳入库，也可继续追问'},
};
export function discussionPrompt({topic}){
 return {status:'succeeded',topic,save_message:'请把当前对话中关于'+JSON.stringify(topic)+'的讨论，截至最新一轮的相关问题、答案和补充一起归纳入 ima 知识库；先检索同一对象的现有主卡，有则按规则更新，无则新建，并完成实际正文读回。保留依据和未确定之处。',message:'尚未入库。可选择“现在归纳入知识库”，或直接继续追问；后续回答结束后再次提供选项。'};
}
export const DISCUSSION_HTML=String.raw`<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>归纳入知识库</title>
<style>
:root{color-scheme:light dark;font-family:system-ui,-apple-system,"Microsoft YaHei",sans-serif;font-size:14px;color:var(--color-text-primary,#202522);background:var(--color-background-primary,#fff)}
*{box-sizing:border-box}body{margin:0;padding:16px}.card{border:1px solid var(--color-border-primary,#dce3df);border-radius:14px;padding:18px}.eyebrow{font-size:12px;color:var(--color-text-secondary,#637269);margin:0 0 6px}h2{font-size:17px;line-height:1.5;margin:0 0 6px;overflow-wrap:anywhere}.hint{color:var(--color-text-secondary,#637269);font-size:13px;line-height:1.65;margin:0 0 16px}.actions{display:flex;gap:10px;flex-wrap:wrap}button{font:inherit;line-height:1.4;border-radius:9px;padding:10px 15px;cursor:pointer;border:1px solid var(--color-border-primary,#dce3df);background:var(--color-background-secondary,#f4f6f5);color:inherit}#save{background:#17634e;color:#fff;border-color:#17634e}button:disabled{opacity:.55;cursor:default}button:focus-visible{outline:3px solid #60bca0;outline-offset:3px}#status{font-size:12px;line-height:1.65;margin:12px 0 0;color:var(--color-text-secondary,#637269)}#fallback{font-size:12px;line-height:1.6;overflow-wrap:anywhere;white-space:pre-wrap;margin-top:10px}html[data-theme=dark]{color-scheme:dark} @media(prefers-color-scheme:dark){:root{color:var(--color-text-primary,#e8eee9);background:var(--color-background-primary,#202522)}.card{border-color:var(--color-border-primary,#435149)}.hint,.eyebrow,#status{color:var(--color-text-secondary,#bbc7bf)}button{background:var(--color-background-secondary,#303c35);border-color:var(--color-border-primary,#526257)}}
</style></head><body><section class="card" aria-label="讨论入库选项"><p class="eyebrow">这次讨论可以留作以后查阅</p><h2 id="topic">归纳本次讨论</h2><p class="hint">整理截至最新一轮的相关问答。也可以直接输入追问，答完再决定。</p><div class="actions"><button id="save" type="button" disabled>现在归纳入知识库</button><button id="continue" type="button">继续聊</button></div><p id="status" role="status" aria-live="polite">正在连接对话。尚未入库。</p><p id="fallback" hidden></p></section>
<script>
const el=id=>document.getElementById(id),pending=new Map();
let counter=0,ready=false,data=null,busy=false;
function send(method,params){
 return new Promise((resolve,reject)=>{
  const id=++counter,timer=setTimeout(()=>{pending.delete(id);reject(Error('连接超时'));},15000);
  pending.set(id,{resolve,reject,timer});
  window.parent.postMessage({jsonrpc:'2.0',id,method,params},'*');
 });
}
function notify(method,params){window.parent.postMessage({jsonrpc:'2.0',method,params},'*');}
function resize(){notify('ui/notifications/size-changed',{height:document.documentElement.scrollHeight,width:document.documentElement.clientWidth});}
function applyContext(context){
 if(context?.theme)document.documentElement.dataset.theme=context.theme;
 for(const [key,value]of Object.entries(context?.styles?.variables||{}))if(key.startsWith('--')&&typeof value==='string')document.documentElement.style.setProperty(key,value);
}
function show(result){
 if(!result?.structuredContent?.save_message)return;
 data=result.structuredContent;busy=false;el('topic').textContent=data.topic;el('save').disabled=!ready;
 el('continue').disabled=false;el('status').textContent='尚未入库。由你决定何时整理。';el('fallback').hidden=true;resize();
}
window.addEventListener('message',event=>{
 if(event.source!==window.parent)return;
 const m=event.data;if(!m||m.jsonrpc!=='2.0')return;
 if(pending.has(m.id)){
  const p=pending.get(m.id);pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(Error(m.error.message||'请求失败')):p.resolve(m.result);return;
 }
 if(m.method==='ui/notifications/tool-result')show(m.params);
 if(m.method==='ui/notifications/host-context-changed')applyContext(m.params);
 if(m.method==='ui/resource-teardown')window.parent.postMessage({jsonrpc:'2.0',id:m.id,result:{}},'*');
});
el('continue').addEventListener('click',()=>{el('status').textContent='继续在对话框输入追问即可，答完后会再次提供入库选项。尚未入库。';resize();});
el('save').addEventListener('click',async()=>{
 if(!ready||!data||busy)return;
 busy=true;el('save').disabled=true;el('continue').disabled=true;el('status').textContent='正在发出归纳请求；知识库保存结果以对话回执为准。';
 try{
  await send('ui/message',{role:'user',content:{type:'text',text:data.save_message}});
  el('status').textContent='归纳请求已发出，请在对话中查看整理与保存结果。';
 }catch(error){
  busy=false;el('save').disabled=false;el('continue').disabled=false;
  el('status').textContent='请求未发出。可以重试，或把下方文字发到当前对话。';
  el('fallback').textContent=data.save_message;el('fallback').hidden=false;
 }resize();
});
send('ui/initialize',{protocolVersion:'2026-01-26',appInfo:{name:'ima-discussion-intake',version:'1.0.0'},appCapabilities:{availableDisplayModes:['inline']}}).then(result=>{
 applyContext(result.hostContext);ready=!!result.hostCapabilities?.message;
 notify('ui/notifications/initialized',{});
 el('save').disabled=!ready||!data;
 if(!ready){el('status').textContent='当前页面不支持按钮发消息。可在对话中回复“现在归纳入库”。尚未入库。';}
 else if(!data)el('status').textContent='正在载入本轮讨论。尚未入库。';resize();
}).catch(()=>{el('status').textContent='暂时无法连接对话。可直接回复“现在归纳入库”，或继续追问。尚未入库。';});
</script></body></html>`;
export const discussionResource={uri:DISCUSSION_URI,name:'ima-discussion-intake',description:'回答末尾的归纳入库与继续讨论选项',mimeType:'text/html;profile=mcp-app'};
export function readDiscussionResource(){return {...discussionResource,text:DISCUSSION_HTML,_meta:{ui:{prefersBorder:false,csp:{connectDomains:[],resourceDomains:[]}}}};}
