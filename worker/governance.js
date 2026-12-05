import {listDocuments,sha256 as sha,withShortLease} from './storage.js';
import {textLengthInRange} from './ima-bytes.js';
import policyRelease from '../assets/governance-1.1.0.json' with {type:'json'};
import {resolveDirectory} from './directories.js';
import {withMovePublicationLease,projectCurrentLocation} from './move-index.js';
export {upgradePolicy} from './policy-release.js';
// The published 1.1.0 asset supplies the shared, immutable policy and schema fields.
const legacyVersion = '1.0.0';
const legacyDirectoryRules = {
 initial_root_count: 11,
 max_folder_depth: 3,
 root_changes: 'new_policy_version_and_explicit_user_authorization',
 subfolder_changes: 'register_parent_id_scope_aliases_and_readback_before_use',
 subfolder_min_items: 3,
 one_primary_location: true,
 semantic_classification_owner: 'host_ai',
 ambiguous_category: 'inbox',
 frameworks_are_metadata_only: true,
 do_not_upload_rules_or_indexes: true,
 no_create_unsupported_move_rename_delete: true,
};
const POLICY = {
 ...policyRelease.policy, policy_version: legacyVersion, effective_date: '2026-10-24',
 directory_rules: legacyDirectoryRules,
};
const {policy: policySchema, bindings: bindingsSchema, entry: entrySchema} = policyRelease.schemas;
const {directory_id: _directoryId, ...legacyEntryProperties} = entrySchema.properties;
const SCHEMAS = {
 policy: {...policySchema, title: 'IMA policy release 1.0.0', properties: {
  ...policySchema.properties, policy_version: {const: legacyVersion}, directory_rules: {const: legacyDirectoryRules},
 }},
 bindings: {...bindingsSchema, title: 'IMA account-bound folder registry 1.0', properties: {
  ...bindingsSchema.properties, policy_version: {const: legacyVersion},
 }},
 entry: {...entrySchema, title: 'IMA governed knowledge entry 1.0', properties: legacyEntryProperties},
};

const POLICY_FILE_SHA256 = 'c21cba26d3836598e62acacc137a3e53a7f465808524f8268c7dfefab210a005';
export function fail(message,status='invalid_input'){throw Object.assign(new Error(message),{status});}
export function requiredText(v,name,max=10000){if(typeof v!=='string'||!v.trim()||!v.isWellFormed()||!textLengthInRange(v,1,max))fail(name+'_invalid');return v;}
export function fields(q,allowed,required=[]){if(!q||typeof q!=='object'||Array.isArray(q))fail('object_required');for(const k of Object.keys(q))if(!allowed.includes(k))fail('unknown_field:'+k);for(const k of required)if(!Object.hasOwn(q,k))fail('missing_field:'+k);}
export {sha};
const cmp=(a,b)=>{const x=[...a].map(c=>c.codePointAt(0)),y=[...b].map(c=>c.codePointAt(0));for(let i=0;i<Math.min(x.length,y.length);i++)if(x[i]!==y[i])return x[i]-y[i];return x.length-y.length;};
// Python json.dumps(ensure_ascii=False, sort_keys=True), including default separators.
export function packed(v,indent=null,level=0){if(v===null||typeof v!=='object')return JSON.stringify(v);const array=Array.isArray(v),keys=array?v.map((_,i)=>i):Object.keys(v).sort(cmp);if(!keys.length)return array?'[]':'{}';const pad=n=>' '.repeat(n*(indent||0));const parts=keys.map(k=>(array?'':JSON.stringify(k)+': ')+packed(v[k],indent,level+1));return (array?'[':'{')+(indent?'\n'+pad(level+1):'')+parts.join(indent?',\n'+pad(level+1):', ')+(indent?'\n'+pad(level):'')+(array?']':'}');}
function date(v){if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||v.slice(0,4)==='0000'||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)fail('date_invalid');}
export function webUrl(v){requiredText(v,'url',4000);let u;try{u=new URL(v);}catch{fail('source_url_invalid');}if(!['http:','https:'].includes(u.protocol)||!u.hostname||u.username||u.password)fail('source_url_invalid');return v;}
export function uuid(v){requiredText(v,'uuid',36);const s=v.replace(/^urn:uuid:/,'').replace(/[{}-]/g,'');if(!/^[a-fA-F0-9]{32}$/.test(s))fail('entry_id_must_be_uuid');return [s.slice(0,8),s.slice(8,12),s.slice(12,16),s.slice(16,20),s.slice(20)].join('-').toLowerCase();}
function version(v){if(typeof v!=='string'||v.length>20||! /^[1-9][0-9]*\.(?:0|[1-9][0-9]*)$/.test(v))fail('version_invalid');return v.split('.').map(BigInt);}
function versionCmp(a,b){const x=version(a),y=version(b);return x[0]===y[0]?(x[1]>y[1]?1:x[1]<y[1]?-1:0):(x[0]>y[0]?1:-1);}
// Schema patterns in the local exported schemas are double escaped; semantic checks below
// implement the Python regex/date/UUID contract rather than evaluating those strings.
function schema(v,s,path='config'){
 if(Object.hasOwn(s,'const')&&packed(v)!==packed(s.const))fail(path+'_constant');
 if(s.enum&&!s.enum.includes(v))fail(path+'_enum');
 if(s.type){const types=Array.isArray(s.type)?s.type:[s.type];if(!types.some(t=>t==='null'?v===null:t==='array'?Array.isArray(v):t==='object'?v!==null&&typeof v==='object'&&!Array.isArray(v):t==='integer'?Number.isInteger(v):typeof v===t))fail(path+'_type');}
 if(typeof v==='string'){if(!v.isWellFormed()||[...v].length<(s.minLength||0)||[...v].length>(s.maxLength??Infinity))fail(path+'_length');if(s.format==='date')date(v);if(s.format==='date-time'&&(!/^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/.test(v)||!Number.isFinite(Date.parse(v))))fail(path+'_datetime');}
 if(Array.isArray(v)){if(v.length<(s.minItems||0)||v.length>(s.maxItems??Infinity))fail(path+'_items');if(s.items)v.forEach((x,i)=>schema(x,s.items,path+'.'+i));}
 else if(v&&typeof v==='object'){for(const k of s.required||[])if(!Object.hasOwn(v,k))fail(path+'_missing:'+k);for(const [k,x]of Object.entries(v)){if(s.properties?.[k])schema(x,s.properties[k],path+'.'+k);else if(s.additionalProperties===false)fail(path+'_unknown:'+k);}}
}
function configuration(p,b,ctx,policy_sha256){
 const modern=p?.policy_version==='1.1.0',release=modern?policyRelease:null;
 schema(p,modern?release.schemas.policy:SCHEMAS.policy);
 if(packed(p)!==packed(modern?release.policy:POLICY))fail('policy_release_mismatch');
 const expected=modern?release.policy_sha256:POLICY_FILE_SHA256;
 if(policy_sha256&&policy_sha256!==expected)fail('active_policy_checksum_or_version_mismatch');
 const bindingSchema=modern?release.schemas.bindings:SCHEMAS.bindings;
 if(ctx.workspace==='isolated'){requiredText(b?.kb_name,'isolated_kb_name',200);schema({...b,kb_name:POLICY.knowledge_base_name},bindingSchema);}else schema(b,bindingSchema);
 if(!/^[0-9a-f]{64}$/.test(b.account_sha256))fail('account_sha256_invalid');
 if(b.status!=='ready'||(b.kb_name!==p.knowledge_base_name&&ctx.workspace!=='isolated')||b.policy_version!==p.policy_version)fail('bindings_not_ready');
 if(p.categories.length!==Object.keys(b.categories).length)fail('category_binding_mismatch');
 const ids=new Set();for(const c of p.categories){const r=b.categories[c.code];if(!r||r.folder_name!==c.folder_name||r.parent_folder_id!==null||ids.has(r.folder_id))fail('folder_binding_invalid');ids.add(r.folder_id);}
 if(!b.verified_at)fail('bindings_verification_required');return {p,b,policy_sha256:expected,scope:b.account_sha256+':'+b.kb_id};
}
export async function settings(ctx){try{
 const [active, policy, bindings] = await Promise.all(['active', 'policy', 'bindings'].map(key => ctx.store.get('settings', key)));
 let p = policy, b = bindings;
 if(active?.release_id){
  const release=await ctx.store.get('policy_releases',active.release_id);
  if(!release||active.release_id!==release.policy?.policy_version+':'+await sha(packed(release))||release.policy_sha256!==active.policy_sha256||release.policy?.policy_version!==active.policy_version)fail('active_release_missing_or_invalid');
  // Root bindings remain a separate registry. Upgrading changes the active release,
  // not eleven independently verified roots or the child directory collection.
  configuration(p,b,ctx);p=release.policy;b={...b,policy_version:p.policy_version};
  if(b.account_sha256!==release.bindings.account_sha256||b.kb_id!==release.bindings.kb_id)fail('active_release_scope_mismatch');
 }
 if(active&&(active.policy_version!==p?.policy_version||active.policy_sha256!==(p?.policy_version==='1.1.0'?policyRelease.policy_sha256:POLICY_FILE_SHA256)))fail('active_policy_checksum_or_version_mismatch');
 return configuration(p,b,ctx,active?.policy_sha256);
 }catch(e){fail(e.status?e.message:'settings_io_error','unavailable');}}
export function normalize(entry,p){schema(entry,SCHEMAS.entry,'entry');const e=structuredClone(entry);e.entry_id=uuid(e.entry_id);version(e.version);const t=requiredText(e.title,'title',p.naming.title_max_chars);if(t!==t.trim()||t.includes('__')||t.endsWith('.')||/[\\/:*?"<>|\x00-\x1f\x7f]/.test(t))fail('title_not_safe_filename_component');
 for(const [name,vocab,min,max]of [['content_natures',p.content_natures,1,4],['life_goals',p.life_goals,0,6],['human_dimensions',p.human_dimensions,0,4],['tags',null,0,20],['aliases',null,0,20]]){const a=e[name]??[];if(!Array.isArray(a)||a.length<min||a.length>max)fail(name+'_invalid');for(const v of a){requiredText(v,name,80);if(vocab&&!Object.hasOwn(vocab,v))fail(name+'_unknown_value');}e[name]=[...new Set(a)].sort(cmp);}
 for(const s of e.sources){requiredText(s.locator,'source_locator',4000);if(s.kind==='url')webUrl(s.locator);for(const k of ['author','title'])if(k in s)requiredText(s[k],'source_'+k,500);}
 date(e.created_date);date(e.updated_date);if(e.updated_date<e.created_date)fail('updated_date_before_created_date');if(e.verification==='verified')requiredText(e.verification_note,'verification_note_required',4000);if(e.primary_category==='inbox')requiredText(e.classification_reason,'inbox_classification_reason_required',1000);for(const k of ['classification_reason','verification_note'])if(k in e)requiredText(e[k],k,4000);if('previous_version' in e)version(e.previous_version);if(e.related_entry_ids)e.related_entry_ids=[...new Set(e.related_entry_ids.map(uuid))].sort(cmp);
 e.body=requiredText(e.body,'body',p.entry_rules.body_max_utf8_bytes).replaceAll('\r\n','\n').replaceAll('\r','\n');if(!e.body.endsWith('\n'))e.body+='\n';if(new TextEncoder().encode(e.body).length>p.entry_rules.body_max_utf8_bytes)fail('body_utf8_size_limit');return e;
}
export function renderEntry(e, namingProfile) {
 const heading = '# ' + e.title;
 if (namingProfile === 'article_title_v1' && (e.body.startsWith(heading + '\n') || e.body.trim() === heading)) return e.body;
 return heading + '\n\n' + e.body;
}
async function artifact(e, p, namingProfile, recordedContent) {
 const {body, ...rest} = e;
 const metadata = {...rest, policy_version:p.policy_version, body_sha256:await sha(body)};
 let content = renderEntry(e, namingProfile);
 // Recover the exact legacy Markdown only when it was persisted by transport.
 if (namingProfile !== 'article_title_v1' && typeof recordedContent === 'string' && recordedContent !== content) {
  const legacy = '# ' + e.title + '\n\n```json\n' + packed(metadata, 2) + '\n```\n\n---\n\n' + body;
  if (recordedContent === legacy) content = legacy;
 }
 const filename = namingProfile === 'versioned_v1'
  ? e.title + '__' + p.content_types[e.content_type] + '__v' + e.version + '.md'
  : e.title + '.md';
 return {metadata, artifact:{filename, body_sha256:metadata.body_sha256, content_sha256:await sha(content), metadata_sha256:await sha(packed(metadata))}, content};
}
async function indexRows(store, prefix) {
 const rows = [];
 for await (const {value} of listDocuments(store, 'governance_index', {prefix, limit: 50, error: 'index_pagination_invalid'})) rows.push(value);
 return rows;
}
export function currentEntryVersion(row){const v=['replaced','deleted_from_knowledge_base'].includes(row.current_content?.state)&&row.current_content.version?row.current_content.version:row.version;if(versionCmp(v,row.version)<0)fail('current_revision_version_drift','conflict');return v;}
function decision(rows,e,a){const same=rows.filter(x=>x.entry_id===e.entry_id);for(const x of same)if(x.version===e.version){if(x.metadata_sha256===a.metadata_sha256&&x.filename===a.filename)return x;fail('same_version_has_different_content_or_metadata','conflict');}for(const x of rows)if(x.entry_id!==e.entry_id){if(x.body_sha256===a.body_sha256||x.current_content?.body_sha256===a.body_sha256)fail('duplicate_body_existing_entry:'+x.entry_id,'duplicate');const mergedIntoSameEntry=x.merged_into&&x.current_content?.state==='replaced'&&same.some(row=>row.media_id===x.current_content.media_id);if(!mergedIntoSameEntry&&(x.filename===a.filename||x.current_content?.filename===a.filename))fail('filename_already_indexed','conflict');}same.sort((x,y)=>versionCmp(x.version,y.version));if(same.length){const last=currentEntryVersion(same.at(-1));if(e.previous_version!==last||versionCmp(e.version,last)<=0)fail('revision_must_extend_current_indexed_version','conflict');}else if(e.version!=='1.0'||e.previous_version)fail('new_entry_must_start_at_1.0','conflict');return null;}
async function entryContent(ctx,row,requestedVersion){
 const current=row.current_content;if(current?.state==='replaced'&&(!requestedVersion||requestedVersion===current.version&&requestedVersion!==row.version)){
  const r=await ctx.invoke('kb',{action:'media.read',media_id:current.media_id});if(r.status!=='succeeded')fail('current_revision_original_unreadable','verification_pending');let content=r.data?.content;
  if(typeof content!=='string'&&r.data?.blob_id){const blob=await ctx.blobs.get(r.data.blob_id);if(blob)content=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await blob.arrayBuffer());}
  if(typeof content!=='string'||await sha(content)!==current.sha256)fail('current_revision_hash_changed','verification_pending');return {content,content_source:'current_replacement',content_sha256:current.sha256};
 }
 const blob=await ctx.blobs.get(row.blob_key);if(!blob)fail('entry_blob_missing','verification_pending');return {content:await blob.text(),content_source:requestedVersion?'historical_version':'published_original'};
}
export async function governance(action,q,ctx){
 try{
  const shapes={'policy.get':[[],[]],'bindings.get':[[],[]],'cloud.verify':[[],[]],'index.lookup':[['entry_id'],['entry_id']],'entry.get':[['entry_id','version','include_content'],['entry_id']],'entry.prepare':[['policy_version','request_id','entry','directory_id','naming_profile'],['policy_version','request_id','entry']],'index.commit':[['policy_version','request_id','entry','media_id','directory_id','naming_profile'],['policy_version','request_id','entry','media_id']]};
  if(!shapes[action])return {status:'unsupported',message:'unknown_governance_action'};fields(q,['action',...shapes[action][0]],shapes[action][1]);if(q.action&&q.action!==action)fail('action_mismatch');const {p,b,scope,policy_sha256}=await settings(ctx);
  if(action==='policy.get')return {status:'succeeded',policy:p,policy_sha256};if(action==='bindings.get')return {status:'succeeded',bindings:b};
  if(action==='cloud.verify'){const info=await ctx.invoke('kb',{action:'kb.get',kb_id:b.kb_id});if(info.status!=='succeeded')return info;if(info.data?.knowledge_base?.name!==b.kb_name)return {status:'drift',message:'knowledge_base_name_changed'};const r=await ctx.invoke('kb',{action:'folder.list',kb_id:b.kb_id});if(r.status!=='succeeded')return r;if(r.data?.has_more)return {status:'verification_pending',message:'folder_list_incomplete'};const actual=(r.data?.items||[]).filter(x=>x.kind==='folder').map(x=>[x.media_id,x.title]).sort();const expected=Object.values(b.categories).map(x=>[x.folder_id,x.folder_name]).sort();return {status:packed(actual)===packed(expected)?'succeeded':'drift'};}
  if (action === 'index.lookup' || action === 'entry.get') {
   const id = uuid(q.entry_id);
   const indexed = await indexRows(ctx.store, `${scope}:${id}:`);
   const versions = await Promise.all(indexed.filter(row => row.entry_id === id)
    .sort((a, b) => versionCmp(a.version, b.version)).map(row => projectCurrentLocation(ctx, row, b.kb_id)));
   const latest = versions.at(-1) || null;
   if (action === 'index.lookup') return {status: 'succeeded', versions, latest, scope: 'cloud committed entries only'};
   const row = q.version ? (versions.find(x => x.version === q.version)
    || versions.find(x => x.current_content?.state === 'replaced' && x.current_content.version === q.version)) : latest;
   if (!row) return {status: 'not_found'};
   const result = {status: 'succeeded', entry: row};
   if (q.include_content) Object.assign(result, await entryContent(ctx, row, q.version));
   return result;
  }
  requiredText(q.request_id,'request_id',200);
  const apply=ctx=>withShortLease(ctx,'governance:'+scope,async ctx=>{
   const current=await settings(ctx),requestKey=scope+':'+q.request_id;
   const saved=await ctx.store.get('governance_requests',requestKey);
   const naming_profile=q.naming_profile??'versioned_v1';
   if(!['versioned_v1','title_only_v1','article_title_v1'].includes(naming_profile))fail('naming_profile_invalid');
   const namingFields=naming_profile==='versioned_v1'?{}:{naming_profile};
   if(saved&&(saved.naming_profile??'versioned_v1')!==naming_profile)fail('reserved_naming_profile_mismatch','conflict');
   const snapshot=saved?.transaction_snapshot;
   const selected=snapshot?configuration(snapshot.policy,snapshot.bindings,ctx,snapshot.policy_sha256):current;
   const {p,b,policy_sha256}=selected;
   if(selected.scope!==scope||current.scope!==scope)fail('transaction_scope_mismatch','conflict');
   if(q.policy_version!==p.policy_version)fail('expected_policy_version_mismatch','conflict');
   const input=structuredClone(q.entry),directory_id=q.directory_id??input?.directory_id;
   if(q.directory_id!==undefined&&input?.directory_id!==undefined&&q.directory_id!==input.directory_id)fail('directory_argument_mismatch');
   if(input&&typeof input==='object')delete input.directory_id;
   if(directory_id!==undefined){requiredText(directory_id,'directory_id',500);if(p.policy_version!=='1.1.0')fail('directory_policy_upgrade_required','conflict');}
   const e=normalize(input,p);
   // The parent's durable operation record is the authority for commit and recovery.
   const record=saved||action==='index.commit'?await ctx.store.get('operations',q.request_id):null;
   const a=await artifact(e,p,naming_profile,record?.request?.content);
   const wanted=directory_id||b.categories[e.primary_category].folder_id;
   let directory_snapshot=saved?.directory_snapshot;
   if(directory_snapshot){if(directory_snapshot.directory_id!==wanted||directory_snapshot.primary_category!==e.primary_category)fail('reserved_directory_mismatch','conflict');}
   else if(snapshot&&p.policy_version==='1.0.0'){
    const r=b.categories[e.primary_category];directory_snapshot={directory_id:r.folder_id,folder_id:r.folder_id,kb_id:b.kb_id,primary_category:e.primary_category,depth:1,path:[{directory_id:r.folder_id,name:r.folder_name}]};
   }else{const target=await resolveDirectory(ctx,e.primary_category,directory_id);directory_snapshot=Object.fromEntries(['directory_id','folder_id','kb_id','primary_category','depth','path'].map(k=>[k,target[k]]));}
   const transport={action:'text.create',kb_id:b.kb_id,folder_id:directory_snapshot.folder_id,filename:a.artifact.filename,content:a.content,request_id:q.request_id,execute:false};
   const rows=await indexRows(ctx.store,scope+':'),old=decision(rows,e,a.artifact);
   if(old){if(old.folder_id&&old.folder_id!==transport.folder_id)fail('indexed_directory_mismatch','conflict');if(action==='index.commit'&&(old.request_id!==q.request_id||old.media_id!==q.media_id))fail('indexed_receipt_does_not_match_request','conflict');const projected=action==='index.commit'?await projectCurrentLocation(ctx,old,b.kb_id):old;if(projected!==old&&!await ctx.store.compareAndSwap('governance_index',scope+':'+old.entry_id+':'+old.version,old,projected))fail('current_location_sync_conflict','verification_pending');return {status:action==='index.commit'?'succeeded':'already_indexed',...projected,replayed:true};}
   const reservationKey=scope+':'+e.entry_id+':'+e.version;
   const modern=p.policy_version==='1.1.0';
   const signature=await sha(packed({entry:e,bindings:b,...namingFields,...(modern?{directory:directory_snapshot}:{})}));
   const reservation={request_id:q.request_id,...namingFields,signature,signature_version:modern?'1.1':'1.0',entry_id:e.entry_id,version:e.version,transaction_snapshot:{policy:p,bindings:b,policy_sha256},directory_snapshot};
   // Both identities are atomically reserved. Partial reservations remain recoverable by the same request.
   for(const [collection,key]of [['governance_requests',requestKey],['governance_reservations',reservationKey]]){if(!await ctx.store.create(collection,key,reservation)){const r=await ctx.store.get(collection,key);if(r?.signature!==signature||r.request_id!==q.request_id)fail('version_or_request_reserved','conflict');}}
   if(action==='entry.prepare')return {status:'preview',policy_version:p.policy_version,metadata:a.metadata,artifact:a.artifact,transport_request:transport,directory_snapshot};
   requiredText(q.media_id,'media_id',500);
   if(!record)return {status:'unknown',request_id:q.request_id,message:'operation_record_missing_reconcile_only'};
   const canonical=Object.fromEntries(Object.entries(transport).filter(([k])=>!['execute','reconcile'].includes(k)));
   if(packed(record.request)!==packed(canonical)||record.fingerprint!==await sha(packed(canonical)+b.account_sha256))fail('operation_receipt_fingerprint_or_request_mismatch','conflict');
   let receipt=record.receipt;if(typeof receipt==='string'){try{receipt=JSON.parse(receipt);}catch{fail('operation_receipt_invalid','conflict');}}
   if(record.status!=='succeeded'||receipt?.status!=='succeeded')return {status:record.status==='unknown'||receipt?.status==='unknown'?'unknown':'verification_pending',request_id:q.request_id,message:'successful_operation_receipt_required'};
   const r=receipt.resource||{};const staged=receipt.receipt||{};const exactHash=r.content_sha256??staged.input_sha256;const filenameBound=r.filename===transport.filename||(r.filename===undefined&&staged.input_sha256===a.artifact.content_sha256&&staged.stages?.readback==='verified');if((receipt.request_id&&receipt.request_id!==q.request_id)||['kb_id','folder_id'].some(k=>r[k]!==transport[k])||!filenameBound||exactHash!==a.artifact.content_sha256||(receipt.account_sha256&&receipt.account_sha256!==b.account_sha256)||!Array.isArray(r.media_ids)||r.media_ids.length!==1||r.media_ids[0]!==q.media_id)fail('operation_receipt_resource_mismatch','conflict');
   if(rows.some(x=>x.media_id===q.media_id))fail('media_already_indexed','conflict');
   const read=await ctx.invoke('kb',{action:'media.read',media_id:q.media_id});let content=read?.data?.content;if(read?.status==='succeeded'&&typeof content!=='string'&&read.data?.private===true&&typeof read.data.blob_id==='string'){const blob=await ctx.blobs.get(read.data.blob_id);if(blob){const bytes=await blob.arrayBuffer();if(await sha(bytes)===a.artifact.content_sha256)content=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}}
   if(read?.status!=='succeeded'||typeof content!=='string'||await sha(content)!==a.artifact.content_sha256)return {status:'verification_pending',request_id:q.request_id,message:'remote_content_readback_mismatch_or_unavailable'};
   const blob_key='governance/'+await sha(reservationKey)+'/content.md';await ctx.blobs.put(blob_key,content,{contentType:'text/markdown; charset=utf-8'});
   const row=await projectCurrentLocation(ctx,{account:b.account_sha256,kb_id:b.kb_id,entry_id:e.entry_id,version:e.version,metadata:a.metadata,...a.artifact,policy_sha256,directory_id:directory_snapshot.directory_id,folder_id:directory_snapshot.folder_id,directory_snapshot,media_id:q.media_id,request_id:q.request_id,blob_key},b.kb_id);
   if(!await ctx.store.create('governance_index',reservationKey,row)){const current=await ctx.store.get('governance_index',reservationKey);if(packed(current)!==packed(row))fail('concurrent_index_conflict','conflict');}
   return {status:'succeeded',entry_id:e.entry_id,version:e.version,media_id:q.media_id,request_id:q.request_id};
  });
  return action==='index.commit'?await withMovePublicationLease(ctx,b.kb_id,apply):await apply(ctx);
 }catch(e){return {status:e.status||'unavailable',message:e.status?e.message:'governance_storage_or_transport_error'};}
}
export async function handleGovernanceBridge(q,ctx){return governance(q?.action,q,ctx);}

// 明确未写入的失败需要交还版本号：只释放属于该请求自身的预留，
// 否则该版本会被永久占用，后续合法提交会一直报 version_or_request_reserved。
export async function releaseReservationForRequest(ctx,requestId){
 const {scope}=await settings(ctx);
 return withShortLease(ctx,'governance:'+scope,async({store})=>{
  const requestKey=scope+':'+requestId;
  const request=await store.get('governance_requests',requestKey);
  let released=0;
  if(request?.entry_id&&request?.version){
   const key=scope+':'+request.entry_id+':'+request.version;
   if((await store.get('governance_reservations',key))?.request_id===requestId){
    await store.remove('governance_reservations',key);released++;
   }
  }else{
   // Older interrupted cleanup could remove the request row before its reservation.
   for await(const {key,value} of listDocuments(store,'governance_reservations',{prefix:scope+':',error:'reservation_pagination_invalid'})){
    if(value?.request_id===requestId){await store.remove('governance_reservations',key);released++;}
   }
  }
  if(request){await store.remove('governance_requests',requestKey);released++;}
  return released;
 });
}
