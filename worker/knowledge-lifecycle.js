import {resolveCurrentContent} from './move-index.js';
import {sha256} from './storage.js';

// The durable media projection also covers deletions made before object
// lifecycle support. Do not mutate the historical object or reset its version.
export async function objectLifecycle(ctx,object,bindings){
 if(!object?.media_id)return {};
 const current=await resolveCurrentContent(ctx,bindings.kb_id,object.media_id);
 if(current?.state!=='deleted_from_knowledge_base')return {content_state:'registered'};
 return {content_state:current.state,body_source:'registered_history',current_body_available:false,recovery:{action:'ingest',object_key:object.object_key,expected_version:object.revision,delete_request_id:current.request_id,requires_verified_deletion:true},deletion:current};
}
export async function recoverDeletedObject(ctx,object,bindings,lifecycle){
 if(lifecycle.content_state!=='deleted_from_knowledge_base')return null;
 const fail=message=>{throw Object.assign(Error(message),{status:'blocked'});};
 const state=lifecycle.deletion,op=await ctx.store.get('content_operations',state.request_id);
 if(op?.operation!=='delete'||op.status!=='succeeded'||op.snapshot?.kb_id!==bindings.kb_id||op.snapshot.media_id!==object.media_id||state.media_id!==object.media_id||op.snapshot.original?.sha256!==state.original_sha256||op.backup?.sha256!==state.original_sha256||op.backup?.blob_key!==state.backup_blob_key||op.index_synchronized!==true||!['same_original_identity','source_absent','complete_library_absence','backup_hash_verified'].every(k=>op.verification?.[k]===true))fail('knowledge_deleted_object_verified_receipt_required');
 const backup=await ctx.blobs.get(state.backup_blob_key);
 if(!backup||await sha256(new Uint8Array(await backup.arrayBuffer()))!==state.original_sha256)fail('knowledge_deleted_object_backup_unavailable');
 return lifecycle.recovery;
}
export function lifecycleView(lifecycle){const {deletion,...view}=lifecycle;return view;}
