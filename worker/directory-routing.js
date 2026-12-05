import {settings,fail} from './governance.js';
import {resolveDirectory} from './directories.js';
import {sha256,stable} from './storage.js';

export async function scanDirectories(ctx,category,for_request_id){
 const {b}=await settings(ctx),categories=category?[category]:Object.keys(b.categories),queue=[],directories=[],seen=new Set();
 for(const code of categories){if(!b.categories[code])fail('primary_category_not_registered');const r=await resolveDirectory(ctx,code);queue.push(r);}
 while(queue.length){
  const parent=queue.shift();if(seen.has(parent.directory_id)||seen.size>=500)fail('directory_scan_limit_or_cycle','verification_pending');seen.add(parent.directory_id);directories.push(parent);
  const r=await ctx.invoke('kb',{action:'folder.list',kb_id:b.kb_id,folder_id:parent.directory_id});
  if(r.status!=='succeeded'||r.data?.has_more!==false||!Array.isArray(r.data?.items))fail('directory_scan_incomplete','verification_pending');
  for(const child of r.data.items.filter(x=>x.kind==='folder'||String(x.media_id).startsWith('folder_'))){
   const saved=await ctx.store.get('directories',child.media_id);
   if(saved&&(saved.parent_folder_id!==parent.directory_id||saved.name!==child.title||saved.primary_category!==parent.primary_category))fail('directory_registry_drift','conflict');
   queue.push({...saved,directory_id:child.media_id,folder_id:child.media_id,kb_id:b.kb_id,primary_category:parent.primary_category,parent_folder_id:parent.directory_id,name:child.title,depth:parent.depth+1,path:[...parent.path,{directory_id:child.media_id,name:child.title}],status:saved?.status==='ready'?'ready':'unregistered'});
  }
 }
 const scan_id='scan_'+crypto.randomUUID(),scan={scan_id,for_request_id:for_request_id||null,full_library:categories.length===Object.keys(b.categories).length,kb_id:b.kb_id,account_sha256:b.account_sha256,roots_hash:await sha256(stable(b.categories)),directories,checked_at:new Date().toISOString()};
 await ctx.store.put('directory_scans',scan_id,scan);return {status:'succeeded',...scan,complete:true};
}
export async function selectedDirectory(q,ctx,scanRequestId=q.request_id){
 const {b,scope}=await settings(ctx),policy=await ctx.store.get('settings','directory_policy'),e=q.entry;
 const legacy=await ctx.store.get('governance_requests',scope+':ki_'+await sha256((ctx.workspace||'formal')+':'+q.request_id));
 if(policy?.enabled&&!legacy){
  if(!e.directory_id||!q.directory_scan_id)fail('directory_scan_and_selection_required','blocked');
  const scan=await ctx.store.get('directory_scans',q.directory_scan_id);
  if(!scan||scan.kb_id!==b.kb_id||scan.account_sha256!==b.account_sha256||scan.roots_hash!==await sha256(stable(b.categories))||Date.now()-Date.parse(scan.checked_at)>1800000)fail('directory_scan_missing_stale_or_scope_mismatch','blocked');
  if(!scan.full_library||scan.for_request_id!==scanRequestId)fail('directory_full_scan_for_current_request_required','blocked');
  if(!scan.directories.some(x=>x.directory_id===e.directory_id&&x.primary_category===e.primary_category&&x.status==='ready'))fail('directory_not_in_verified_scan','conflict');
 }
 if(!e.directory_id)return null;
 const target=await resolveDirectory(ctx,e.primary_category,e.directory_id);
 for(let i=1;i<target.path.length;i++){
  const parent=target.path[i-1],child=target.path[i],r=await ctx.invoke('kb',{action:'folder.list',kb_id:b.kb_id,folder_id:parent.directory_id});
  if(r.status!=='succeeded'||r.data?.has_more!==false||!r.data.items?.some(x=>x.media_id===child.directory_id&&x.title===child.name))fail('selected_directory_live_readback_failed','verification_pending');
 }
 return target;
}
