import {sha256,stable} from './storage.js';
const canonical=q=>Object.fromEntries(Object.entries(q).filter(([k])=>!['execute','reconcile','workspace'].includes(k)));

// This is an internal capability, never a request flag. Only the exact
// backed-up sources of an activated consolidation may share its new filename.
export async function authorizeConsolidationDuplicate(ctx,q){
 try{
  if(q.action!=='text.create')return false;
  const active=await ctx.store.get('settings','knowledge_consolidation_active');if(!active||active.resolved)return false;
  const op=await ctx.store.get('knowledge_consolidations',active.request_id),child=await ctx.store.get('knowledge_operations',active.child_request_id);
  if(op?.phase!=='ingest'||op.status!=='verification_pending'||op.child.request_id!==active.child_request_id||!child?.transport||stable(canonical(child.transport))!==stable(canonical(q)))return false;
  const ids=[];
  for(const source of op.sources){
   const blob=source.backup_blob_key&&await ctx.blobs.get(source.backup_blob_key);if(!blob||await sha256(new Uint8Array(await blob.arrayBuffer()))!==source.sha256)return false;
   const deletion=op.deletions.find(d=>d.media_id===source.media_id),preview=deletion&&await ctx.store.get('content_operations',deletion.request_id);
   if(preview?.status!=='preview'||preview.snapshot?.kb_id!==q.kb_id||preview.snapshot.media_id!==source.media_id||preview.snapshot.original?.sha256!==source.sha256)return false;
   if(source.folder_id===q.folder_id&&preview.snapshot.title===q.filename)ids.push(source.media_id);
  }
  if(!ids.length)return false;
  const listing=await ctx.invoke('kb',{action:'folder.list',kb_id:q.kb_id,folder_id:q.folder_id});
  if(listing.status!=='succeeded'||listing.data?.has_more!==false||!Array.isArray(listing.data.items))return false;
  const duplicates=listing.data.items.filter(x=>x.title===q.filename).map(x=>x.media_id).sort();
  return stable(duplicates)===stable(ids.sort());
 }catch{return false;}
}
