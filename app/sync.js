import {retiredFields,journalHistory,limitTaskHistory,MAX_JOURNAL_BODY,MAX_BOOK_ENTRIES,validBookId,bookEntryRanks,listExtras} from './phase1.js';
import {encodeEdits,decodeEdits,layoutConflict,chooseLayout,mergeEdit,discardOldEdits,recoverText,sameRevision} from './sync-edits.js';
import {uploadFile,prefetchPart,downloadFile,manifestFor,checkManifest,UnsupportedLocalFile,RejectedAttachment} from './sync-files.js';
import {dayKey,readBackup,migrateBookReferences,bookMigrationBatches,migrateJournalTemplates,sameValue} from './model.js';
import {native} from './native.js';
import {base64Bytes} from './backup.js';
import {appleBatchCipher,withFileCipher} from './sync-crypto.js';
import {bytesOf,isStream,originals} from './file-parts.js';

const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
const uuid='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const mediaId=new RegExp('^'+uuid+'$');
const recordTooLarge=/^(?:Record exceeds the size limit|One record is too long|Invalid sync metadata)\./;
export const batchName=new RegExp('^k[23]-('+uuid+')-([1-9][0-9]{0,14})[.]bin$');
const recordKey=/^(task|list|journal|book|attachment|template|settings)\/[a-zA-Z0-9:_-]{1,100}$/;
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const pendingBookMigrations=new Set();
const pendingPromptMigrations=new Set();
export function bytes64(text){
  try{return bytesOf(text);}
  catch{throw Error('Invalid sync encoding.');}
}

export async function batchCipher(rawKey,workspace){
  if(!crypto.subtle)return appleBatchCipher(rawKey,workspace);
  const key=await crypto.subtle.importKey('raw',bytes64(rawKey),'AES-GCM',false,['encrypt','decrypt']);
  const aad=name=>encoder.encode('Kritado 2/'+workspace+'/'+name);
  const fileAAD=name=>encoder.encode('Kritado 4/'+workspace+'/'+name);
  return withFileCipher({
    async seal(name,value){
      const iv=crypto.getRandomValues(new Uint8Array(12));
      const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(name)},key,encoder.encode(JSON.stringify(value)));
      return base64Bytes(iv)+base64Bytes(new Uint8Array(encrypted));
    },
    async open(name,text){
      if(text.length>1700000)throw Error('Sync batch is too large.');
      const raw=bytes64(text);
      const clear=await crypto.subtle.decrypt({name:'AES-GCM',iv:raw.slice(0,12),additionalData:aad(name)},key,raw.slice(12));
      return JSON.parse(decoder.decode(clear));
    }
  },async(name,raw)=>{
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const body=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:fileAAD(name)},key,raw);
    return base64Bytes(iv)+base64Bytes(new Uint8Array(body));
  },async(name,text)=>{
    const raw=bytes64(text);
    return new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:raw.subarray(0,12),additionalData:fileAAD(name)},key,raw.subarray(12)));
  });
}

const localSettings=['welcomeSeen','focus','backupSince','lastBackup','backupDismissed','reminderPrivacy'];
function project(key,value){
  if(!value)return null;
  const [kind,id]=key.split('/');
  const record={kind,value:{...value,id}};
  const clean=readBackup(JSON.stringify({format:'kritado',version:1,records:[record]}),true)[0].value;
  if(kind==='settings')for(const field of localSettings)delete clean[field];
  delete clean.id;
  return clean;
}
// Use the same schema as backup restore, including optional fields which may be
// delivered before the record's initial change. Strip keys from nested objects.
const skeletons={
  task:{title:'task'}, list:{name:'list'}, book:{name:'book'}, template:{name:'template',list:{},items:[]},
  settings:{}, journal:{day:'2000-01-01',type:'entry',body:'',created:0,updated:0,deleted:0}
};
const optionalFields={
  list:['railRank','purpose','pinnedEntry','guidance','routines'],
  task:['createdZone','completedLocal','calendarStart','calendarAlarms','checkBack'],
  journal:['createdZone','taskIds','history','title','tags','formatted','bookOnly','bookId','chapterOrder'],
  template:['list','items','prompt'],settings:['journalTemplates','listGroups','briefPick']
};
function validateFields(key,fields){
  const [kind,id]=key.split('/');
  if(Object.hasOwn(Object.prototype,id)||kind==='settings'&&id!=='preferences'||kind==='book'&&!validBookId(id)||
    kind==='journal'&&!/^j:[A-Za-z0-9_-]{1,98}$/.test(id))throw Error('Invalid sync record.');
  if(fields===null)return;
  if(kind==='journal'&&fields.bookOnly===false)fields.bookOnly=null;
  if(kind==='settings'&&Array.isArray(fields.journalTemplates)&&fields.journalTemplates.length===0)fields.journalTemplates=null;
  for(const field of retiredFields[kind]||[])delete fields[field];
  if(kind==='attachment'){
    if(Object.keys(fields).some(k=>!['file','mime','name'].includes(k))||
      Object.hasOwn(fields,'mime')&&(typeof fields.mime!=='string'||fields.mime.length>96)||
      Object.hasOwn(fields,'name')&&(typeof fields.name!=='string'||fields.name.length>180))throw Error('Invalid attachment metadata.');
    if(Object.hasOwn(fields,'file'))checkManifest(fields.file);
    return;
  }
  const clean=project(key,{...skeletons[kind],...fields});
  for(const field of Object.keys(fields)){
    if(['attachments','entries','id'].includes(field)||Object.hasOwn(Object.prototype,field)||
      !(Object.hasOwn(clean,field)||fields[field]===null&&optionalFields[kind]?.includes(field)))throw Error('Unsupported sync field. Check for a Kritado update.');
    if(fields[field]!==null)fields[field]=clean[field];
  }
}
function historyFull(){
  return Object.assign(Error('Sync paused. Competing edits do not fit in version history. Back up both devices before resolving the edits.'),{historyFull:true});
}
// Build 58 retained synced bodies separately from the visible checkpoints.
// A skipped draft between two known versions is evidence of a fork. Don't
// promote an expired predecessor just because it came from another device.
function recoverLegacyDraft(base,history){
  if(base.edits?.body||base.gone||base.values.deleted||base.unavailable||!history?.length)return history;
  const [current,draft,earlier]=base.versions||[];
  if(!earlier||current.body!==base.values.body||current.actor===draft.actor||
    !draft.body||draft.body.includes('[[file:')||history.some(h=>h.body===draft.body)||
    base.values.history?.some(h=>h.body===draft.body)||
    !(current.clock===draft.clock||base.values.history?.some(h=>h.body===earlier.body)))return history;
  return journalHistory([draft,...history]);
}
function shown(key,base){
  const value={...base.values};
  if(key.startsWith('book/')){
    value.entries={};
    for(const [id,stamp] of Object.entries(base.members||{}))if(stamp[2]!==null)value.entries[id]=stamp[2];
  }
  if(base.links)value.attachments=Object.keys(base.links).filter(id=>base.links[id][2]).sort((a,b)=>{
    const x=base.links[a],y=base.links[b];
    return x[0]-y[0]||x[1].localeCompare(y[1],'en')||x[3]-y[3]||(a<b?-1:1);
  });
  const journal=key.startsWith('journal/');
  const competing=recoverText(base,value,journal);
  // A checkpoint that is also an unresolved edit belongs at the front, even
  // when an ordinary history cap would have dropped it at its old position.
  const history=(value.history||[]).filter(row=>!competing.some(copy=>sameRevision(row,copy,journal)));
  if(competing.length&&!journal){
    value.history=limitTaskHistory(value,[...competing,...history]).history;
    if(competing.some(c=>!value.history.includes(c)))throw historyFull();
  }
  if(journal&&(base.versions||competing.length)){
    // Explicit checkpoints can legitimately share a body after a title or formatting edit.
    // Add distinct bodies retained by sync for concurrent edits and older clients.
    const savedBodies=new Set([value.body,...history.map(row=>row.body),...competing.map(row=>row.body)]);
    for(const version of base.versions||[])if(!savedBodies.has(version.body))history.push(version);
    history.sort((a,b)=>b.at-a.at);
    value.history=journalHistory([...competing,...history]);
    if(value.history.length<competing.length)throw historyFull();
    if(!competing.length)value.history=recoverLegacyDraft(base,value.history);
  }
  return value;
}
function complete(kind,value){
  if(kind==='journal')return value.day&&value.type&&Object.hasOwn(value,'body')&&
    ['created','updated','deleted'].every(field=>Object.hasOwn(value,field));
  if(kind==='task')return Boolean(value.title);
  if(kind==='settings')return Object.keys(value).length>0;
  return Boolean(value.name)&&(kind!=='attachment'||Boolean(value.file));
}
// Inline file markers are reserved only on a line of their own. Never strip an
// attachment from the saved record when preparing its portable representation.
const mediaLine=/^\[\[file:([A-Za-z0-9:_-]{1,100})\]\]$/gm;
function fileLinks(value){
  return [...(value?.attachments||[]),...(value?.history||[]).flatMap(v=>v.attachments||[])];
}
function withoutMedia(value,excluded){
  if(!value||!excluded.size)return value;
  const clean={...value};
  if(value.attachments)clean.attachments=value.attachments.filter(id=>!excluded.has(id));
  if(typeof value.body==='string')clean.body=value.body.replace(mediaLine,(token,id)=>excluded.has(id)?'':token);
  if(Array.isArray(value.history)&&typeof value.body==='string')clean.history=value.history.map(v=>withoutMedia(v,excluded));
  return clean;
}
// Cloud listings are unordered. Materialize text immediately, but keep missing
// links only in the sync shadow. Replaying the unseen batch after the file
// arrives restores them without publishing a spurious removal from this device.
async function availableMedia(value,base,read,textOnly,available=new Set()){
  const ids=[...new Set(fileLinks(value))].filter(id=>!available.has(id)),absent=new Set();
  let pending=false;
  for(let i=0;i<ids.length;i+=20){
    const page=ids.slice(i,i+20).map(id=>'attachment/'+id);
    const files=new Map((await read(page)).rows.map(row=>[row.key,row]));
    for(const key of page){
      const file=files.get(key),id=key.slice(11);
      if(file?.value){available.add(id);continue;}
      absent.add(id);
      // Older text-only writers left excluded media in revisions.
      if((!file?.shadow||!shadow(file).gone)&&(!textOnly||value.attachments?.includes(id)))pending=true;
    }
  }
  if(absent.size)base.unavailable=[...absent];
  else delete base.unavailable;
  return {value:withoutMedia(value,absent),pending};
}
function withDeviceMedia(normalized,row){
  const local=row.value,blocked=new Set(row.blockedLinks);
  if(!local||!blocked.size)return normalized;
  const original=withoutMedia(local,blocked);
  const localFiles=(local.attachments||[]).filter(id=>blocked.has(id));
  if(localFiles.length){
    normalized.attachments=sameValue(original.attachments,normalized.attachments||[])?local.attachments:
      [...new Set([...(normalized.attachments||[]),...localFiles])];
  }
  if(typeof local.body!=='string')return normalized;
  const history=normalized.history||[];
  for(const version of local.history||[]){
    if(!version.attachments?.some(id=>blocked.has(id)))continue;
    const clean=withoutMedia(version,blocked);
    const index=history.findIndex(other=>other.at===version.at&&other.body===clean.body);
    if(index===-1)history.push(version);
    else history[index]=version;
  }
  if(original.body===normalized.body)normalized.body=local.body;
  else if(original.body!==local.body){
    const version={at:local.updated,body:local.body,title:local.title,formatted:local.formatted,attachments:local.attachments};
    const index=history.findIndex(other=>other.body===original.body&&other.at===local.updated);
    if(index===-1)history.push(version);
    else history[index]=version;
  }
  if(history.length){
    // Preserve conflict priority when merging local-only media back in.
    normalized.history=journalHistory(history);
    if(normalized.history.length!==history.length)throw historyFull();
  }
  return normalized;
}
// The shadow keeps *all* memberships. The user can remove an entry from the
// visible book to free a slot. Hidden items are never interpreted as removals.
function visibleBook(value){
  const pairs=Object.entries(value.entries);
  if(pairs.length<=MAX_BOOK_ENTRIES)return value;
  pairs.sort(([a,x],[b,y])=>x-y||(a<b?-1:a>b?1:0));
  return {...value,entries:Object.fromEntries(pairs.slice(0,MAX_BOOK_ENTRIES))};
}
// Concurrent appends can exceed the line count or the shared list byte budget.
// Keep the complete merged order in the shadow and expose a restorable prefix.
function visibleList(value,base){
  delete base.hidden;
  if(!value.guidance?.length)return value;
  try{listExtras(value);return value;}catch{/* Find how many lines fit. */}
  const prefix=n=>({...value,guidance:n?value.guidance.slice(0,n):null});
  let low=0,high=value.guidance.length;
  while(low+1<high){
    const mid=Math.floor((low+high)/2);
    try{listExtras(prefix(mid));low=mid;}catch{high=mid;}
  }
  base.hidden=value.guidance.slice(low).map(line=>line.id);
  return prefix(low);
}
const listFull=(value,count)=>Error('Sync incomplete. “'+(value.name||'A list')+'” has '+count+
  ' pending Keep in mind '+(count===1?'line':'lines')+'. Remove or shorten list items to make room, then sync again.');
function shadow(row){
  const base=row.shadow?JSON.parse(row.shadow):{values:{},stamps:{}};
  if(base.gone&&!base.removed&&base.existence)forgetDeleted(base,base.existence);
  for(const field of retiredFields[row.key.split('/')[0]]||[]){delete base.values[field];delete base.stamps[field];}
  return base;
}
const later=([clock,actor],stamp)=>!stamp||clock>stamp[0]||clock===stamp[0]&&actor>stamp[1];
// A completion, skip or reopen replaces the whole occurrence decision. Older
// writers sent just the nonzero timestamp and omitted unchanged empty fields.
const occurrenceFields=['completed','skipped','completedLocal','nextId'];
const inboxPlacement={listId:'',section:'',rank:0};
function occurrenceDecision(value){
  const completed=value.completed||0,skipped=completed?0:value.skipped||0;
  return {completed,skipped,
    completedLocal:completed&&Date.parse(value.completedLocal)===completed?value.completedLocal:null,
    nextId:completed||skipped?value.nextId||'':''};
}
function forgetDeleted(base,stamp){
  base.removed=stamp;
  delete base.hidden;
  delete base.unavailable;
  for(const [field,version] of Object.entries(base.stamps))if(!later(version,stamp)){
    delete base.values[field];delete base.stamps[field];
  }
  discardOldEdits(base,stamp);
  for(const group of ['links','members'])if(base[group]){
    for(const [id,version] of Object.entries(base[group]))if(!later(version,stamp))delete base[group][id];
    if(!Object.keys(base[group]).length)delete base[group];
  }
  if(base.versions){
    base.versions=base.versions.filter(v=>later([v.clock,v.actor],stamp));
    if(!base.versions.length)delete base.versions;
  }
}

// Upgrade existing stores a page at a time, even offline. The host selects only
// absent, clean records and rejects an unbound workspace, so this request cannot
// reconnect a user. The checkpoint contains only an actor and opaque record key.
const sweepKey='kritado.sync.deleted.v1';
export async function pruneDeletedShadows({workspace,actor,call=native,storage=globalThis.localStorage}){
  if(!workspace||!storage)return false;
  let saved;
  try{saved=JSON.parse(storage.getItem(sweepKey));}catch{/* Restart an unreadable checkpoint. */}
  if(saved?.actor&&(!actor||actor===saved.actor)&&saved.after===null)return false;
  const after=(!actor||actor===saved?.actor)&&recordKey.test(saved?.after)?saved.after:'';
  const state=await call('syncRead',{workspace,keys:[],names:[],cleanupAfter:after});
  if(!state.cleanup||!state.actor||actor&&state.actor!==actor)return false;
  if(after&&state.actor!==saved.actor)return pruneDeletedShadows({workspace,actor:state.actor,call,storage});
  const shadows=[];
  for(const row of state.cleanup.rows){
    const base=JSON.parse(row.shadow);
    if(!base.gone||base.removed||!base.existence)continue;
    forgetDeleted(base,base.existence);
    shadows.push({key:row.key,shadow:JSON.stringify(base)});
  }
  if(shadows.length)await call('commit',{upsert:[],drop:[],syncTxn:{
    workspace,cleanupActor:state.actor,rev:state.rev,clock:state.clock,
    seen:'',pending:state.pending||'',shadows,keepDirty:true
  }});
  storage.setItem(sweepKey,JSON.stringify({actor:state.actor,after:state.cleanup.after}));
  return state.cleanup.after!==null;
}

function applyFields(base,change,clock,actor,skipField){
  const {fields,revive,links,bodyAt,members}=change;
  // Only an explicit recreation made after observing a tombstone can restore an ID.
  // Field updates can arrive before that recreation, so keep their stamps independently.
  const version=[clock,actor];
  if(!later(version,base.removed))return;
  if(fields===null)forgetDeleted(base,version);
  if((fields===null||revive)&&later(version,base.existence)){
    base.existence=version;base.gone=fields===null;
  }
  if(fields===null)return;
  if(members){
    base.members??={};
    for(const [id,rank] of Object.entries(members)){
      const old=base.members[id];
      if(later(version,old))base.members[id]=[clock,actor,rank];
    }
  }
  if(links){
    base.links??={};
    for(const [index,link] of links.entries()){
      const {id,present}=link;
      if(typeof id!=='string'||!/^[a-zA-Z0-9:_-]{1,100}$/.test(id)||Object.hasOwn(Object.prototype,id)||typeof present!=='boolean')
        throw Error('Invalid attachment reference.');
      const old=base.links[id];
      if(later(version,old))base.links[id]=[clock,actor,present,index];
    }
  }
  if(change.key.startsWith('journal/')&&typeof fields.body==='string'){
    if(fields.body.length>MAX_JOURNAL_BODY||!Number.isSafeInteger(bodyAt)||bodyAt<=0||bodyAt>=253402300799000)throw Error('Invalid journal revision.');
    const versions=[...(base.versions||[]),{clock,actor,at:bodyAt,body:fields.body}];
    versions.sort((a,b)=>b.clock-a.clock||(b.actor>a.actor?1:b.actor<a.actor?-1:0));
    let remaining=120000;
    base.versions=[];
    for(const version of versions){
      if(base.versions.some(v=>v.body===version.body))continue;
      if(version.body.length>remaining||base.versions.length===7)break;
      base.versions.push(version);remaining-=version.body.length;
    }
  }
  const decision=change.key.startsWith('task/')&&(Object.hasOwn(fields,'completed')||Object.hasOwn(fields,'skipped'));
  if(decision&&later(version,base.stamps.completed)&&later(version,base.stamps.skipped)){
    Object.assign(base.values,occurrenceDecision(fields));
    for(const field of occurrenceFields)base.stamps[field]=version;
  }
  for(const [field,value] of Object.entries(fields)){
    if(decision&&occurrenceFields.includes(field))continue;
    if(!/^[a-zA-Z][a-zA-Z0-9]{0,48}$/.test(field)||['id','constructor','prototype','attachments','location'].includes(field))throw Error('Unsupported sync field.');
    if(field===skipField)continue;
    if(['steps','title','notes','body','routines','guidance','sections'].includes(field)&&mergeEdit(base,change,field,version))continue;
    const stamp=base.stamps[field];
    if(later(version,stamp)){
      base.values[field]=value;base.stamps[field]=[clock,actor];
    }
  }
}
// An occurrence and its newly generated successor must use the same clock.
// They normally sort together, but can straddle a page (or sort backwards
// when the sequence grows to two digits). Pull the pair into its own batch.
async function pairOccurrence(s,read,waitingFiles){
  const pending=id=>waitingFiles.has(id)||s.dirty.includes('attachment/'+id);
  const tasks=new Map(s.rows.filter(r=>s.dirty.includes(r.key)&&r.key.startsWith('task/')&&r.value).map(r=>[r.key,r]));
  for(const row of tasks.values()){
    const t=row.value,forward=t.nextId&&(t.completed||t.skipped);
    if(!forward&&(!t.series||!t.occurrence||row.shadow&&!shadow(row).gone))continue;
    const key='task/'+(forward?t.nextId:t.series+(t.occurrence>1?':'+(t.occurrence-1):''));
    if(!recordKey.test(key))continue;
    let other=tasks.get(key);
    if(!other&&(s.dirty.length===20||waitingFiles.size)){
      const page=await read([key]);
      if(page.rev!==s.rev)throw Error('Workspace changed during sync. Try again.');
      other=page.rows.find(r=>r.key===key);
    }
    if(!other?.value||other.key===row.key)continue;
    const [parent,child]=forward?[row,other]:[other,row];
    if(child.shadow&&!shadow(child).gone||parent.value.nextId!==child.value.id||
      parent.value.attachments?.some(pending)||child.value.attachments?.some(pending)||
      child.value.created!==(parent.value.completed||parent.value.skipped))continue;
    return {...s,rows:[parent,child],dirty:[parent.key,child.key],paired:true};
  }
  return s;
}
async function prepareLocal(s,transport){
  const clock=s.clock+1,changes=[],shadows=[];
  let size=0;
  // Native dirty pages put attachment keys first. Send independent text now,
  // then publish originals before their links. A refused original is excluded
  // by the host before we re-read the owner, including journal revisions.
  const dirtyFiles=new Set(s.dirty.filter(k=>k.startsWith('attachment/')).map(k=>k.slice(11)));
  const priority=row=>row.key.startsWith('attachment/')?row.value?1:3:
    fileLinks(row.value).some(id=>dirtyFiles.has(id))?2:0;
  const rows=dirtyFiles.size?[...s.rows].sort((a,b)=>priority(a)-priority(b)):s.rows;
  for(const row of rows){
    if(!s.dirty.includes(row.key))continue;
    const base=shadow(row),kind=row.key.split('/')[0],isFile=kind==='attachment';
    if(isFile&&changes.length)break;
    let value;
    try{value=isFile&&row.value?await uploadFile(row.value.id,transport):project(row.key,row.value);}
    catch(error){
      if(!(error instanceof UnsupportedLocalFile))throw error;
      return {clock,changes,shadows,blocked:row.key};
    }
    if(row.blockedLinks?.length)value=withoutMedia(value,new Set(row.blockedLinks));
    // Locally withheld links are not user removals.
    const before=withoutMedia(shown(row.key,base),new Set(base.unavailable));
    if(kind==='book')for(const id of base.hidden||[])delete before.entries[id];
    if(kind==='list'&&value&&base.hidden?.length){
      const hidden=new Set(base.hidden);
      const pending=before.guidance.filter(line=>hidden.has(line.id));
      before.guidance=before.guidance.filter(line=>!hidden.has(line.id));
      if(!before.guidance.length)delete before.guidance;
      if(!sameValue(value.guidance,before.guidance)){
        const ids=new Set(value.guidance?.map(line=>line.id));
        value.guidance=[...(value.guidance||[]),...pending.filter(line=>!ids.has(line.id))];
        try{listExtras(value);}catch{throw listFull(value,pending.length);}
      }
    }
    const previous=kind==='settings'&&!Object.keys(base.values).length?project(row.key,{}):kind==='book'?visibleBook(before):before;
    let fields=null,links,members;
    if(value){
      const names=new Set([...Object.keys(value),...Object.keys(previous)]);
      fields={};
      for(const field of names){
        if(field==='entries'&&kind==='book'){
          const old=previous.entries||{},next=value.entries||{};
          const changes={};
          for(const id of new Set([...Object.keys(old),...Object.keys(next)])){
            if(old[id]!==next[id])changes[id]=next[id]??null;
          }
          if(Object.keys(changes).length||!base.stamps.name)members=changes;
        }else if(field==='attachments'){
          const old=new Set(previous.attachments||[]),next=new Set(value.attachments||[]);
          links=[...[...next].filter(id=>!old.has(id)).map(id=>({id,present:true})),
            ...[...old].filter(id=>!next.has(id)).map(id=>({id,present:false}))];
        }else if(base.gone||!(field==='history'?sameValue:equal)(value[field]??null,previous[field]??null))fields[field]=value[field]??null;
      }
    }
    if(kind==='task'&&fields&&occurrenceFields.some(field=>Object.hasOwn(fields,field)))
      Object.assign(fields,occurrenceDecision(value));
    if(value?Object.keys(fields).length||links?.length||members:!base.gone){
      const change={key:row.key,fields,...(value&&base.gone?{revive:true}:{}),
        ...(links?.length?{links}:{}),...(members?{members}:{}),...(kind==='journal'&&typeof fields?.body==='string'?{bodyAt:value.updated||value.created||1}:{})};
      const wire=encodeEdits(change,base,value,[clock,s.actor]);
      const length=encoder.encode(JSON.stringify(wire)).length;
      if(size+length>(s.paired?900000:512000)&&changes.length)break;
      if(length>900000)throw Error('A workspace record exceeds the sync limit.');
      changes.push(wire);size+=length;applyFields(base,change,clock,s.actor);
    }
    shadows.push({key:row.key,shadow:JSON.stringify(base)});
    if(isFile)break;
  }
  return {clock,changes,shadows};
}
export function decodeBatch(name,changes){
  const match=batchName.exec(name);
  if(!match||!Array.isArray(changes)||!changes.length||changes.length>20)throw Error('Invalid sync batch.');
  if(changes.length>1&&changes.some(item=>item?.key?.startsWith('attachment/')))throw Error('Invalid attachment batch.');
  const keys=new Set();
  for(const item of changes){
    if(!item||typeof item.key!=='string'||!recordKey.test(item.key)||keys.has(item.key)||!(item.fields===null||item.fields&&typeof item.fields==='object'&&!Array.isArray(item.fields))||
      Object.keys(item).some(k=>!['key','fields','revive','links','bodyAt','members'].includes(k))||
      Object.hasOwn(item,'revive')&&item.revive!==true)
      throw Error('Invalid sync change.');
    if(item.fields===null&&Object.keys(item).length!==2)throw Error('Invalid sync deletion.');
    if(Object.hasOwn(item,'members')){
      if(!item.key.startsWith('book/'))throw Error('Invalid book references.');
      bookEntryRanks(item.members,true);
    }
    if(Object.hasOwn(item,'links')&&(!Array.isArray(item.links)||!/^(journal|task)\//.test(item.key)))throw Error('Invalid attachment references.');
    if(item.links?.some(link=>typeof link?.id!=='string'||!/^[a-zA-Z0-9:_-]{1,100}$/.test(link.id)||
      Object.hasOwn(Object.prototype,link.id)||typeof link.present!=='boolean'||Object.keys(link).length!==2))throw Error('Invalid attachment reference.');
    if(item.key.startsWith('journal/')&&typeof item.fields?.body==='string'){
      if(!Number.isSafeInteger(item.bodyAt)||item.bodyAt<=0||item.bodyAt>=253402300799000)throw Error('Invalid journal revision.');
    }else if(Object.hasOwn(item,'bodyAt'))throw Error('Invalid journal revision.');
    const steps=item.key.startsWith('task/')&&item.fields?.steps?.[0]?.syncEdits;
    const text=/^(task|journal)\//.test(item.key)&&item.fields?.history?.[0]?.syncEdits;
    const list=item.key.startsWith('list/')&&{
      routines:item.fields?.routines?.[0]?.syncEdits,guidance:item.fields?.guidance?.[0]?.syncEdits,
      sections:item.fields?.sections?.[0]?.syncEdits
    };
    validateFields(item.key,item.fields);
    decodeEdits(item,[Number(match[2]),match[1]],steps,text,list);
    keys.add(item.key);
  }
  return {actor:match[1],clock:Number(match[2]),keys:[...keys]};
}
// Only the packed adapter can prove that a durable snapshot contains every
// original logical change and file index before retiring a physical object.
export async function compactSync({workspace,drive,call=native,canApply=()=>true},manual=false){
  const {actor}=await call('syncRead',{workspace,keys:[],names:[]});
  return drive.compact(actor,canApply,manual);
}

const linkLabels={task:'Task',list:'List',journal:'Journal entry',book:'Book',attachment:'File',template:'Template',settings:'Settings'};
const changedDuringLink=()=>Error('This device changed while connecting. Choose Sync now to compare again.');
function linkLabel(kind,local){
  const name=String(local.title||local.name||local.day||'').replace(/[\s\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]+/g,' ').trim();
  const label=Array.from(name);
  return linkLabels[kind]+(name?' · '+label.slice(0,60).join('')+(label.length>60?'…':''):'');
}

// Stop on an account change, otherwise respect the longest provider wait.
export function transferFailure(results){
  const errors=results.filter(r=>r.status==='rejected').map(r=>r.reason);
  return errors.find(e=>e.bindingChanged)||errors.sort((a,b)=>(b.retryAfter||0)-(a.retryAfter||0))[0];
}

// Keep one rolling window of reads. Commit strictly in listing order and
// drain all requests before leaving the workspace, even on a partial failure.
async function* readBatches(names,drive,prepare){
  const reads=[];
  let next=0,failed=false;
  async function fetchBatch(name){
    const body=await drive.get(name);
    return [name,body,body!=null&&prepare?await prepare(name,body):null];
  }
  try{
    while(next<names.length||reads.length){
      while(!failed&&next<names.length&&reads.length<(drive.parallel||1)){
        const read=fetchBatch(names[next++]);
        read.catch(()=>{failed=true;});
        reads.push(read);
      }
      yield await reads[0];
      reads.shift();
    }
  }finally{
    const failure=transferFailure(await Promise.allSettled(reads));
    if(failure)throw failure;
  }
}

// A new binding has no trusted baseline. Reconstruct only overlapping records,
// without staging, publishing or deleting anything before a decision. The
// provider and workspace were verified in openFastCloud before this point.
async function compareOnLink(initial,read,save,transport,resolveConflicts){
  if(initial.clock||initial.pending||!initial.dirty.length)return initial;
  const {drive,cipher,call,textOnly}=transport;
  const overlaps=new Map(),localFiles=new Map(),lists=new Map();
  async function inspectFile(id,historical=false){
    if(!localFiles.has(id)){
      const asset=await call('asset',{id,stream:!!drive.stageFrame});
      if(!asset&&historical)return null;
      if(!asset)throw changedDuringLink();
      try{localFiles.set(id,await manifestFor(asset,textOnly,call,null,!!drive.stageFrame));}
      catch(error){
        if(!(error instanceof UnsupportedLocalFile))throw error;
        localFiles.set(id,null);
      }
    }
    return localFiles.get(id);
  }
  let high=0,checked=0;
  const missing=()=>Error('Sync incomplete. Cloud records changed while connecting. Choose Sync now to compare again.');
  for await(const names of drive.pages(false)){
    if(names===null)throw missing();
    for await(const [name,body] of readBatches(names.filter(n=>batchName.test(n)),drive)){
      if(body===null)throw missing();
      let changes,info;
      try{
        changes=await cipher.open(name,body);
        info=decodeBatch(name,changes);
      }catch{throw Error('A cloud change could not be verified. Sync paused before merging records.');}
      const {keys,clock,actor}=info;
      checked+=keys.length;
      transport.onProgress('Comparing cloud changes · '+checked);
      high=Math.max(high,clock);
      const state=initial.dirty.length<20?initial:await read(keys);
      if(state.rev!==initial.rev)throw changedDuringLink();
      for(const change of changes){
        const key=change.key;
        if(key.startsWith('list/')&&(change.fields===null||change.revive)&&later([clock,actor],lists.get(key)?.stamp))
          lists.set(key,{stamp:[clock,actor],gone:change.fields===null});
        if(!overlaps.has(key)){
          const row=state.rows.find(r=>r.key===key);
          if(!row?.value)continue;
          // A fresh device may only have completed onboarding and set reminder privacy.
          // Even an explicit shared default (e.g. theme: system) still needs review.
          if(key==='settings/preferences'&&!row.shadow&&Object.keys(row.value).every(k=>k==='id'||localSettings.includes(k)))continue;
          overlaps.set(key,{local:row.value,base:{values:{},stamps:{}}});
        }
        const overlap=overlaps.get(key),version=[clock,actor];
        const different=layoutConflict(overlap.base,change,version);
        if(different)(overlap.unresolved??=[]).push(version);
        applyFields(overlap.base,change,clock,actor,different);
      }
    }
  }
  // A backup has no deletion ledger. A second device with local-only work
  // could silently reintroduce records discarded during the upgrade.
  if(checked){
    let count=0,page=initial;
    const preview=[];
    for(;;){
      if(page.rev!==initial.rev||page.actor!==initial.actor)throw changedDuringLink();
      for(const row of page.rows){
        if(!row.value||overlaps.has(row.key)||row.key==='settings/preferences')continue;
        // A text-only workspace will never receive unsupported media. Do not
        // ask permission to publish it when reconnecting a local backup.
        if(textOnly&&row.key.startsWith('attachment/')&&!await inspectFile(row.value.id))continue;
        count++;
        if(preview.length<5)preview.push(linkLabel(row.key.split('/')[0],row.value));
      }
      if(page.dirty.length<20)break;
      const cursor=page.dirty.at(-1);
      page=await read([],[],cursor);
      if(page.dirty[0]<=cursor)throw changedDuringLink();
    }
    if(count&&await resolveConflicts?.({localOnly:true,count,preview})!=='local')
      throw Object.assign(Error('Sync paused. Review items found only on this device before adding them to the workspace.'),{needsDecision:true});
  }
  if(!overlaps.size)return initial;
  const conflicts=new Set();
  let deleted=0;
  for(const [key,{local,base,unresolved}] of overlaps){
    if(base.gone){deleted++;conflicts.add(key);continue;}
    const field=key.startsWith('list/')?'sections':'steps';
    const reset=base.edits?.sections?.root??(!base.values.sections?.length?base.stamps.sections:null);
    if(unresolved?.some(([n,a])=>!base.edits?.[field]?.seen.some(([m,b])=>a===b&&m>=n)&&later([n,a],base.removed)&&
      !(reset?.[0]>n))){
      const subject=field==='sections'?'list sections':'a checklist';
      throw Object.assign(Error('Sync paused. Choose Sync now on a connected device to review '+subject+' before connecting this copy.'),{needsDecision:true});
    }
    const [kind,id]=key.split('/');
    const remote=shown(key,base);
    if(!complete(kind,remote))throw Error('Sync incomplete. A matching cloud record is missing details. Check the original device.');
    if(kind==='attachment'){
      if(!sameValue(await inspectFile(id),remote))conflicts.add(key);
    }else{
      const normalized=project(key,kind==='book'?visibleBook(remote):kind==='list'?visibleList(remote,base):remote);
      if(kind==='task'&&lists.get('list/'+normalized.listId)?.gone)Object.assign(normalized,inboxPlacement);
      let current=project(key,local);
      if(textOnly&&(kind==='journal'||kind==='task')){
        const blocked=new Set();
        for(const version of [current,...(current.history||[])])for(const id of version.attachments||[]){
          if(!await inspectFile(id,version!==current))blocked.add(id);
        }
        current=withoutMedia(current,blocked);
      }
      // Some older clients omit empty optional lists.
      if(kind==='journal')for(const value of [current,normalized]){
        value.attachments??=[];value.history??=[];
      }
      if(!sameValue(current,normalized))conflicts.add(key);
    }
  }
  const preview=[...conflicts].slice(0,5).map(key=>linkLabel(key.split('/')[0],overlaps.get(key).local));
  const choice=conflicts.size?await resolveConflicts?.({count:conflicts.size,deleted,preview}):'local';
  if(choice!=='cloud'&&choice!=='local'){
    throw Object.assign(Error('Sync paused. Choose Sync now to resolve differences between this device and the cloud.'),{needsDecision:true});
  }
  // A metadata-only commit advances the revision once. Any other write between
  // pages invalidates the review, even if it edited a page already saved.
  // Only the final page advances the clock and makes the decision durable.
  let expected=initial.rev;
  const staged=[...overlaps];
  for(let i=0;i<staged.length;i+=20){
    const page=staged.slice(i,i+20);
    const state=await read(page.map(([key])=>key));
    if(state.actor!==initial.actor||state.rev!==expected||
      page.some(([key,{local}])=>!sameValue(local,state.rows.find(row=>row.key===key)?.value)))
      throw changedDuringLink();
    const shadows=page.map(([key,{base}])=>{
      if(choice==='cloud'&&conflicts.has(key)&&key.startsWith('attachment/'))base.fetchFile=true;
      return {key,shadow:JSON.stringify(base)};
    });
    await save(state,{shadows,keepDirty:choice==='local',clock:i+page.length===staged.length?high:0});
    expected++;
  }
  return read();
}

// Some older clients marked an owner seen before its original had arrived.
// Check existing records once on upgrade, then revisit only affected keys.
// The original links stay in protected shadows. The checkpoint holds opaque
// record IDs only, and is written before hiding a link so a pause is harmless.
const linkRepairKey='kritado.sync.fileLinks.v1';
const linkRepairs=new Map();
const unavailableFile='Sync incomplete. A linked attachment is unavailable. Sync the original device, then try again.';
async function repairLegacyLinks(state,call,read,save,flush,textOnly,existing){
  const {actor}=state,storage=globalThis.localStorage;
  let keys=linkRepairs.get(actor);
  if(!keys){
    let previous;
    try{previous=JSON.parse(storage?.getItem(linkRepairKey));}catch{/* Recheck the device. */}
    keys=new Set(previous?.actor===actor&&Array.isArray(previous.keys)?
      previous.keys.filter(k=>typeof k==='string'&&recordKey.test(k)&&/^(task|journal)\//.test(k)):[]);
    // Reuse the one-time attachment scan. Only full histories can hide a draft.
    if((state.clock||state.dirty.length)&&(previous?.actor!==actor||previous.version!==3)){
      const records=existing||await call('load');
      const files=new Set(records.filter(row=>row.kind==='attachment').map(row=>row.value.id));
      const candidates=[];
      for(const {kind,value} of records)if(kind==='task'||kind==='journal'){
        const ids=fileLinks(value),key=kind+'/'+value.id;
        if(ids.some(id=>!files.has(id)))keys.add(key);
        else if((state.excludedFile&&ids.length)||(kind==='journal'&&!value.deleted&&
          (value.history?.length===6||value.history?.reduce((n,h)=>n+h.body.length,0)>80000-MAX_JOURNAL_BODY)))candidates.push(key);
      }
      for(let i=0;i<candidates.length;i+=20){
        const page=await read(candidates.slice(i,i+20)),updates=[];
        if(page.dirty.length||page.pending)throw Error('Workspace changed during history repair. Sync again.');
        for(const row of page.rows){
          if(!row.shadow||!row.value)continue;
          const base=shadow(row);
          if(row.blockedLinks?.length&&fileLinks(shown(row.key,base)).some(id=>row.blockedLinks.includes(id))){
            keys.add(row.key);
          }else if(row.key.startsWith('journal/')&&!row.blockedLinks?.length&&!row.value.deleted&&row.value.body===base.values.body){
            const history=recoverLegacyDraft(base,row.value.history);
            if(history!==row.value.history)updates.push({kind:'journal',value:{...row.value,history}});
          }
        }
        if(updates.length)await save(page,{},updates);
      }
    }
    storage?.setItem(linkRepairKey,JSON.stringify({actor,version:3,keys:[...keys]}));
    linkRepairs.set(actor,keys);
  }
  if(!keys.size)return;
  for(const key of keys){
    let current=await read([key]),row=current.rows.find(r=>r.key===key);
    if(current.dirty.length||current.pending)throw Error('Workspace changed during attachment repair. Sync again.');
    if(!row?.value){keys.delete(key);continue;}
    // An older uploader may already have sent a link before discovering it
    // could not transfer the original. Publish the ordinary filtered edit.
    if(row.blockedLinks?.length&&row.shadow&&fileLinks(shown(key,shadow(row))).some(id=>row.blockedLinks.includes(id))){
      await flush({...current,dirty:[key]});
      current=await read([key]);row=current.rows.find(r=>r.key===key);
      if(current.dirty.length||current.pending||!row?.value)throw Error('Workspace changed during attachment repair. Sync again.');
    }
    const base=shadow(row),kind=key.split('/')[0];
    const original=base.unavailable?withDeviceMedia(project(key,shown(key,base)),row):row.value;
    const {value,pending}=await availableMedia(original,base,read,textOnly);
    const restored={...value,id:row.value.id};
    if(!sameValue(row.value,restored))
      await save(current,{shadows:[{key,shadow:JSON.stringify(base)}]},[{kind,value:restored}]);
    if(!pending)keys.delete(key);
  }
  storage?.setItem(linkRepairKey,JSON.stringify({actor,version:3,keys:[...keys]}));
  if(keys.size)throw Error(unavailableFile);
}

// Check both delivery orders after the pull. A missing list alone can just be
// an out-of-order creation. Only an explicit, still-current deletion moves a
// task to Inbox. Keep the original stamps so a concurrent move can still win.
const checkedTasks=new Set();
const taskCheckKey='kritado.sync.tasks.v1';
async function repairTasks(lists,existing,call,read,save){
  const keys=new Set();
  if(existing){
    const known=new Set(existing.filter(r=>r.kind==='list').map(r=>r.value.id));
    for(const {kind,value} of existing)if(kind==='task'){
      if(value.listId&&!known.has(value.listId))lists.add(value.listId);
      if(value.completed&&value.skipped)keys.add('task/'+value.id);
    }
  }
  const removed=new Set(),ids=[...lists];
  for(let i=0;i<ids.length;i+=20){
    const page=await read(ids.slice(i,i+20).map(id=>'list/'+id));
    if(page.dirty.length||page.pending)throw Error('Workspace changed during task repair. Sync again.');
    for(const row of page.rows)if(!row.value&&shadow(row).gone)removed.add(row.key.slice(5));
  }
  if(removed.size)for(const {kind,value} of existing||await call('load')){
    if(kind==='task'&&removed.has(value.listId))keys.add('task/'+value.id);
  }
  const tasks=[...keys];
  for(let i=0;i<tasks.length;i+=20){
    const page=await read(tasks.slice(i,i+20)),upsert=[],shadows=[];
    if(page.dirty.length||page.pending)throw Error('Workspace changed during task repair. Sync again.');
    for(const row of page.rows){
      if(!row.value||!row.shadow)continue;
      const base=shadow(row),value={...row.value};
      if(removed.has(value.listId)){
        Object.assign(value,inboxPlacement);Object.assign(base.values,inboxPlacement);
      }
      // Devices upgraded after both older, partial edits were acknowledged
      // need the same winning decision as a fresh replay.
      if(value.completed&&value.skipped){
        const {completed,skipped}=base.stamps;
        const skip=skipped&&later(skipped,completed);
        const decision=occurrenceDecision(skip?{...value,completed:0}:value);
        Object.assign(value,decision);Object.assign(base.values,decision);
        if(!value.completedLocal)delete value.completedLocal;
        const stamp=skip?skipped:completed;
        if(stamp)for(const field of Object.keys(decision))base.stamps[field]=stamp;
      }
      if(!sameValue(value,row.value)){
        upsert.push({kind:'task',value});
        shadows.push({key:row.key,shadow:JSON.stringify(base)});
      }
    }
    if(upsert.length)await save(page,{shadows},upsert);
  }
}

// Older writers excluded a photo from the current entry but left its file ID
// inside revisions. Repair only after all available files have been received.
// Never change a local-only original or a still-pending attachment.
const checkedHistory=new Set();
async function repairHistory(state,call,read,save){
  const records=await call('load');
  const files=new Set(records.filter(row=>row.kind==='attachment').map(row=>row.value.id));
  for(const {kind,value} of records){
    if(kind!=='journal')continue;
    const missing=new Set();
    for(const v of value.history||[])for(const id of v.attachments||[])if(!files.has(id))missing.add(id);
    for(const v of [value,...(value.history||[])])for(const [,id] of v.body.matchAll(mediaLine)){
      if(!files.has(id)&&!v.attachments?.includes(id)&&mediaId.test(id))missing.add(id);
    }
    if(!missing.size)continue;
    const key='journal/'+value.id;
    const current=await read([key]);
    const row=current.rows.find(r=>r.key===key);
    if(current.dirty.length||current.pending||!sameValue(row?.value,value))
      throw Error('This device changed during journal repair. Sync again to finish.');
    const base=shadow(row);
    base.values=withoutMedia(base.values,missing);
    if(base.versions)base.versions=base.versions.map(v=>withoutMedia(v,missing));
    const body=base.edits?.body;
    if(body)for(const edit of [body,...(body.others||[])]){
      if(edit.context)edit.context=withoutMedia(edit.context,missing);
      if(typeof edit.value==='string')edit.value=withoutMedia({body:edit.value},missing).body;
    }
    const shadows=[{key,shadow:JSON.stringify(base)}];
    await save(current,{shadows},[{kind,value:withoutMedia(value,missing)}]);
  }
  checkedHistory.add(state.actor);
}

// Sync contract
// - Before the first upload on a new binding, compare matching local and remote
//   records. Conflicting edits and remote deletions require an explicit choice.
//   Restarting before the comparison is durable must never bypass that choice.
// - Send only allowed attachment links in current and historical journal text.
//   Preserve device-only originals. Repair broken old references after a full pull.
// - A deletion supersedes older content, including versions and link metadata.
//   Keep newer out-of-order changes for a possible explicit recreation.
// - Rescan a missing object once. Never report complete with unresolved work.
//   A failed iCloud page must stay retryable without blocking later changes.
// Local mutations and their dirty IDs commit together in each host. A sync decision
// can commit only against the revision it read, including native widget changes.
export async function syncTasks(options){
  let ok=false;
  try{
    const result=await synchronize(options);
    ok=true;return result;
  }finally{await options.drive.finish?.(ok);}
}
const paused=()=>Object.assign(Error('Sync paused while editing. Changes are saved on this device.'),{deferred:true});
async function synchronize({workspace,drive,cipher,textOnly=false,call=native,commitRecords=data=>call('commit',data),onProgress=()=>{},canApply=()=>true,resolveConflicts,uploadOnly=false}){
  const transport={drive,cipher,textOnly,call,onProgress};
  const lists=new Set();
  function checkList(id,actor){
    if(!id)return;
    // An interruption between applying a batch and checking its references
    // must retry even when the cloud no longer lists any unseen batches.
    if(!lists.size){
      checkedTasks.delete(actor);
      globalThis.localStorage?.setItem(taskCheckKey,'');
    }
    lists.add(id);
  }
  // A received file can be linked from several records or revisions. Cache
  // verified IDs only within this sync and invalidate on external edits.
  const available=new Set();
  let owners,revision;
  async function read(keys=[],names=[],dirtyAfter='',beginSync=false){
    const state=await call('syncRead',{workspace,keys,names,dirtyAfter,beginSync});
    if(state.rev!==revision){
      available.clear();owners=null;revision=state.rev;
    }
    return state;
  }
  // A purge can deliver many file tombstones in a row. Load owners once,
  // retain only linked rows and invalidate on a concurrent local revision.
  function rememberOwner(row){
    if(row.kind!=='task'&&row.kind!=='journal')return;
    const key=row.kind+'/'+(row.value?.id??row.id);
    if(fileLinks(row.value).length)owners.set(key,row);
    else owners.delete(key);
  }
  async function loadOwners(){
    if(!owners){
      owners=new Map();
      for(const row of await call('load'))rememberOwner(row);
    }
  }
  async function unlinkOwners(id,upsert){
    await loadOwners();
    for(const {kind,value} of owners.values())if(fileLinks(value).includes(id))
      upsert.push({kind,value:withoutMedia(value,new Set([id]))});
  }
  async function save(s,meta,upsert=[],drop=[]){
    if(!canApply()&&(!uploadOnly||upsert.length||drop.length))throw paused();
    const data={upsert,drop,syncTxn:{workspace,rev:s.rev,clock:s.clock,pending:'',seen:'',shadows:[],...meta}};
    const result=await (upsert.length||drop.length?commitRecords(data):call('commit',data));
    // Row triggers can advance the revision several times. Without an
    // in-transaction receipt the next read must invalidate both caches.
    revision=result?.rev;
    for(const row of [...upsert,...drop]){
      if(row.kind==='attachment'){
        if(row.value)available.add(row.value.id);
        else available.delete(row.id);
      }else if(owners)rememberOwner(row);
    }
  }
  // Duplicate starts out sharing the local original. Before publishing a new
  // task, give each shared file its own manifest. A peer that has never seen
  // this task can then retire the old ID without retiring the copy. Repeat
  // successors share a series and are not independent copies.
  async function separateTaskFile(s){
    for(const row of s.rows){
      if(!s.dirty.includes(row.key)||!row.key.startsWith('task/')||row.shadow||row.value?.series)continue;
      for(const id of row.value?.attachments||[]){
        if(row.blockedLinks?.includes(id)||s.dirty.includes('attachment/'+id))continue;
        await loadOwners();
        if(![...owners.values()].some(r=>r.kind==='task'&&r.value.id!==row.value.id&&r.value.series!==row.value.id&&r.value.attachments?.includes(id)))continue;
        const old='attachment/'+id,state=await read([old]);
        if(state.rev!==s.rev)throw Error('Workspace changed during sync. Try again.');
        const source=state.rows.find(r=>r.key===old);
        if(!source?.value||!source.shadow)continue;
        const base=shadow(source);
        if(base.gone||!complete('attachment',base.values))continue;
        const asset=await call('asset',{id});
        if(asset?.id!==id)throw Error(unavailableFile);
        const copy=crypto.randomUUID(),key='attachment/'+copy,clock=s.clock+1;
        const change={key,fields:base.values},next={values:{},stamps:{}};
        applyFields(next,change,clock,s.actor);
        const name='k3-'+s.actor+'-'+clock+'.bin';
        // A duplicated owner must survive removal of its source. Give the
        // copy a complete index, even if the original was in another pack.
        const parts=drive.parts(call);
        try{
          await uploadFile(id,{...transport,parts});
          await parts.flush();
        }finally{await parts.drain();}
        const pending=JSON.stringify(await drive.prepare([[name,[change]]],parts.blobs,false));
        const task={...row.value,attachments:row.value.attachments.map(item=>item===id?copy:item)};
        const file={...asset,id:copy};
        try{
          if(isStream(asset)){
            file.draftFile=copy;
            let index=0;
            for await(const content of originals(call,asset))await call('stagePart',{id:copy,index:index++,content});
          }
          // Commit the bytes, new link and durable upload together. The task
          // stays dirty until the manifest has reached the cloud.
          await save(s,{clock,pending,shadows:[{key,shadow:JSON.stringify(next)}]},
            [{kind:'attachment',value:file},{kind:'task',value:task}]);
        }catch(error){
          if(file.draftFile)await call('draftFileRemove',{id:copy}).catch(()=>{});
          throw error;
        }
        return true;
      }
    }
    return false;
  }
  const outgoing={records:0,files:0,bytes:0},incoming={records:0,files:0,bytes:0};
  function countChanges(total,changes){
    for(const change of changes){
      if(!change.key.startsWith('attachment/')){total.records++;continue;}
      total.files++;
      // The manifest reports base64 length. Show rounded logical file
      // volume, including reused parts, never a network bitrate.
      total.bytes+=(change.fields?.file?.chars||0)*.75;
    }
  }
  function progress(label,{records,files,bytes}){
    const counts=[];
    if(records)counts.push(records+(records===1?' record':' records'));
    if(files)counts.push(files+(files===1?' file':' files'));
    if(bytes>=104858)counts.push((bytes/1048576).toFixed(1)+' MiB');
    if(counts.length)onProgress(label+' · '+counts.join(' · '));
  }
  // The pending envelope and its shadows commit together after each native
  // page. A crash can shorten a group, but cannot acknowledge undelivered work.
  async function flush(s){
    // A native page holds 20 keys, not necessarily 20 ready records. Keep
    // only file IDs and the skipped prefix between reads. A byte cut or a
    // paired repeat can leave any of the selected keys dirty.
    const files=new Set();
    let after='',scanned=false;
    function reset(){after='';scanned=false;files.clear();}
    async function readyText(first){
      if(scanned)return null;
      const rows=[];
      let cursor=after,pages=0;
      for(;;){
        const page=cursor?await read([],[],cursor):first;
        if(page.rev!==first.rev||page.actor!==first.actor)throw Error('Workspace changed during sync. Try again.');
        if(!page.dirty.length||page.dirty[0]<=cursor)break;
        const indexed=new Map(page.rows.map(r=>[r.key,r]));
        for(const key of page.dirty){
          const row=indexed.get(key);
          if(key.startsWith('attachment/'))files.add(key.slice(11));
          else if(!fileLinks(row.value).some(id=>files.has(id))){
            rows.push(row);
            if(rows.length===20)return {...first,rows,dirty:rows.map(r=>r.key)};
          }
          if(!rows.length)after=key;
        }
        if(page.dirty.length<20)break;
        cursor=page.dirty.at(-1);
        // A file-heavy workspace must start transferring even when no
        // independent text is ready within the first 160 rows.
        if(++pages===8){
          if(!rows.length)return null;
          break;
        }
      }
      if(!rows.length){scanned=true;return null;}
      return {...first,rows,dirty:rows.map(r=>r.key)};
    }
    let entries=[],blobs=[],seed=s.clock===0;
    async function send(){
      if(!s.pending)return;
      const names=await drive.publish(JSON.parse(s.pending));
      while(names.length){
        const seen=names.splice(0,20);
        await save(s,{seen,pending:names.length?s.pending:''});
        s=await read();
      }
      entries=[];blobs=[];
      progress('Sent',outgoing);
    }
    await send();
    while(s.dirty.length){
      // Independent text commits must still reach other devices when a
      // media upload fails or is throttled. Hold back only dependent links.
      const hasFiles=s.dirty[0].startsWith('attachment/');
      if(!hasFiles)reset();
      const text=hasFiles?await readyText(s):null;
      if(text)s=text;
      const fileRows=hasFiles&&!text?s.rows.filter(r=>s.dirty.includes(r.key)&&r.key.startsWith('attachment/')):[];
      if(fileRows.length&&entries.length&&entries.some(([,rows])=>!rows[0].key.startsWith('attachment/'))){
        await send();continue;
      }
      const parts=fileRows.length?drive.parts(call):null,changes=[],shadows=[];
      let clock=s.clock,blocked;
      const append=result=>{
        shadows.push(...result.shadows);
        blocked=result.blocked;
        if(!result.changes.length)return;
        clock=result.clock;
        changes.push(['k3-'+s.actor+'-'+clock+'.bin',result.changes]);
      };
      if(parts){
        try{
          for(const row of fileRows){
            append(await prepareLocal({...s,clock,rows:[row],dirty:[row.key]},{...transport,parts}));
            if(blocked||parts.nearFull)break;
          }
          await parts.flush();
        }finally{await parts.drain();}
      }else{
        if(s.rows.some(r=>r.key.startsWith('task/')&&!r.shadow&&r.value?.attachments?.length&&!r.value.series)){
          if(s.pending){await send();continue;}
          if(await separateTaskFile(s)){s=await read();await send();continue;}
        }
        append(await prepareLocal(await pairOccurrence(s,read,files),transport));
      }
      const next=entries.concat(changes),index=blobs.concat(parts?.blobs||[]);
      let pending=s.pending||'';
      if(changes.length){
        try{pending=JSON.stringify(await drive.prepare(next,index,seed));}
        catch(error){
          if(!error.packFull||!s.pending)throw error;
          await send();continue;
        }
      }
      await save(s,{clock,pending,shadows,...(blocked?{blocked}:{})});
      for(const [,batch] of changes){
        countChanges(outgoing,batch);
        for(const {key,fields} of batch){
          if(key.startsWith('list/')&&!fields)checkList(key.slice(5),s.actor);
          if(key.startsWith('task/'))checkList(fields?.listId,s.actor);
        }
      }
      entries=next;blobs=index;
      const expected=revision;
      s=await read();
      if(s.rev!==expected)reset();
      if(s.rev!==expected||!s.dirty.length||pending.length>1200000||entries.length>=200)await send();
    }
    await send();
  }
  // Restore the entire comparison set before paging. A previous cloud choice
  // may have cleared all but a handful of dirty keys before an interruption.
  const initial=await read([],[],'',!uploadOnly);
  drive.begin?.(initial.actor);
  const checkExisting=!checkedTasks.has(initial.actor)&&globalThis.localStorage?.getItem(taskCheckKey)!==initial.actor;
  if(uploadOnly){
    if(!initial.clock&&!initial.pending)throw paused();
    await flush(initial);
    return (await read()).excludedFile||'';
  }
  await flush(await compareOnLink(initial,read,save,transport,resolveConflicts));
  async function decideLayout(s,change,field,clock,actor,keys,name){
    const key=change.key,row=s.rows.find(r=>r.key===key),base=shadow(row);
    const sections=field==='sections';
    const choice=await resolveConflicts?.({[sections?'sections':'checklist']:{
      title:sections?base.values.name||'List':base.values.title||'Task',
      local:base.values[field]||[],cloud:change.fields[field]}});
    if(choice!=='local'&&choice!=='cloud')throw Object.assign(
      Error('Sync paused. Choose Sync now to review two edits to the same '+(sections?'list.':'checklist.')),{needsDecision:true});
    const next=Math.max(s.clock,clock)+1;
    const decision=chooseLayout(base,change,field,choice,[next,s.actor],[clock,actor]);
    const batch='k3-'+s.actor+'-'+next+'.bin';
    const pending=JSON.stringify(await drive.prepare([[batch,[decision]]],[],false));
    // The choice, local content and upload queue commit against the revision
    // shown in the review. A crash cannot acknowledge a choice we never sent.
    const upsert=row.value&&choice==='cloud'?[{kind:sections?'list':'task',value:{...row.value,[field]:base.values[field]}}]:[];
    await save(s,{clock:next,pending,shadows:[{key,shadow:JSON.stringify(base)}]},upsert);
    let state=await read(keys,[name]);
    while(state.pending||state.dirty.length){await flush(state);state=await read(keys,[name]);}
    return state;
  }
  let rejected=null,missing=false,retryable=null,checkHistory=false,layoutDeferred=false;
  const needsRescan=()=>missing||retryable||(drive.service==='iCloud'&&rejected);
  async function prepareBatch(name,body){
    let changes,metadata;
    try{
      changes=await cipher.open(name,body);
      metadata=decodeBatch(name,changes);
    }catch{return null;}
    const {key,fields}=changes[0];
    let prefetched;
    if(!drive.stageFrame&&!textOnly&&key.startsWith('attachment/')&&fields?.file?.parts?.length<=2&&fields.name){
      // Do not touch revision caches or assume this snapshot is authoritative.
      // The ordered pass still merges, rechecks the manifest and verifies bytes.
      const state=await call('syncRead',{workspace,keys:[key],names:[name]});
      const row=state.rows.find(r=>r.key===key);
      if(row&&!row.value&&!row.shadow&&!state.seen.length&&!state.pending&&!state.dirty.length&&canApply())
        try{prefetched=await prefetchPart(fields,transport);}
        catch(error){
          // Reject this file in the ordered pass without dropping independent edits.
          if(!(error instanceof RejectedAttachment))throw error;
        }
    }
    return {changes,metadata,prefetched};
  }
  async function pull(incremental,reviewLayouts=false){
    for await(const names of drive.pages(incremental)){
      // A concurrent compaction may have replaced a listed delta with a
      // snapshot. Relist to find it before trusting a provider checkpoint.
      if(names===null){
        missing=true;
        if(incremental&&drive.service==='iCloud')break;
        continue;
      }
      const candidates=names.filter(n=>batchName.test(n));
      const known=new Set((await read([],candidates)).seen);
      batches: for await(const [name,body,batch] of readBatches(candidates.filter(n=>!known.has(n)),drive,prepareBatch)){
        // A writer can compact a redundant batch after this page was listed.
        // A fresh listing will see the retained witnesses. Never mark a missing item seen.
        if(body===null){missing=true;continue;}
        if(!batch){
          rejected??=new Error('Could not verify '+name+'. Check your cloud workspace or update Kritado.');
          continue;
        }
        const {changes,metadata,prefetched}=batch;
        const {keys,clock,actor}=metadata;
        let s=await read(keys,[name]);
        while(s.dirty.length||s.pending){await flush(s);s=await read(keys,[name]);}
        if(s.seen.length)continue;
        // Out-of-order delivery may hide a later decision. Allow a full pass
        // before asking. Keep ambiguous rows unseen until an explicit choice.
        if(reviewLayouts)for(const change of changes)if(change.fields?.steps||change.fields?.sections){
          const field=layoutConflict(shadow(s.rows.find(r=>r.key===change.key)),change,[clock,actor]);
          if(field)s=await decideLayout(s,change,field,clock,actor,keys,name);
        }
        const rows=new Map(s.rows.map(row=>[row.key,row])),upsert=[],drop=[],shadows=[],received=[];
        let incomplete=false;
        for(const change of changes){
          const key=change.key,row=rows.get(key),base=shadow(row),[kind,id]=key.split('/');
          const conflict=layoutConflict(base,change,[clock,actor]);
          if(conflict){
            incomplete=true;layoutDeferred=true;
            retryable??=Error('Sync incomplete. Two '+(conflict==='sections'?'section':'checklist')+' edits need review. Choose Sync now.');
            continue;
          }
          if(kind==='settings'&&change.fields?.journalTemplates?.length)pendingPromptMigrations.add(workspace);
          if(kind==='journal'&&(change.fields?.bookId!=null||change.fields?.chapterOrder!=null)||
            kind==='book'&&!row.value&&change.fields?.name)pendingBookMigrations.add(workspace);
          const oldManifest=base.values.file;
          applyFields(base,change,clock,actor);
          if(kind==='list'&&base.gone)checkList(id,s.actor);
          if(kind==='task'&&!base.gone)checkList(base.values.listId,s.actor);
          let value;
          try{value=shown(key,base);}
          catch(error){
            if(!error.historyFull)throw error;
            // Leave this batch unseen. Later pages may contain a resolving edit.
            incomplete=true;retryable??=error;
            continue;
          }
          if(kind==='list'&&!base.gone){
            value=visibleList(value,base);
            if(base.hidden){
              incomplete=true;
              retryable??=listFull(value,base.hidden.length);
            }
          }
          if(kind==='book'&&!base.gone){
            const visible=visibleBook(value);
            delete base.hidden;
            if(visible!==value){
              incomplete=true;
              retryable??=Error('Sync incomplete. “'+(value.name||'A book')+'” has '+Object.keys(value.entries).length+' entries. Remove entries from this book to fit '+MAX_BOOK_ENTRIES+' and sync again. The journal entries are safe.');
              base.hidden=Object.keys(value.entries).filter(key=>!Object.hasOwn(visible.entries,key));
              value=visible;
            }
          }
          if(kind==='journal'&&textOnly&&(change.fields?.body?.includes('[[file:')||
            change.fields?.history?.some(v=>v.attachments?.length||v.body.includes('[[file:'))))checkHistory=true;
          if(!base.gone&&(kind==='task'||kind==='journal')){
            const media=await availableMedia(value,base,read,textOnly,available);
            value=media.value;
            if(media.pending){
              incomplete=true;
              if(!drive.textFirst)retryable??=Error(unavailableFile);
            }
          }
          let serialized=JSON.stringify(base);
          if(serialized.length>1500000){
            incomplete=true;
            rejected??=Error('Sync incomplete. One record has too much sync history. Its changes remain in the cloud.');
            continue;
          }
          if(base.gone&&row.value){
            if(kind==='settings'){
              const keep=Object.fromEntries(localSettings.filter(f=>Object.hasOwn(row.value,f)).map(f=>[f,row.value[f]]));
              upsert.push({kind,value:{id,...keep}});
            }else{
              if(kind==='attachment'){
                // A tombstone can precede the owner's unlink batch. Remove any
                // visible links in the same transaction as the original.
                await unlinkOwners(id,upsert);
              }
              drop.push({kind,id});
            }
          }
          else if(!base.gone&&complete(kind,value)){
            if(kind==='attachment'){
              if(base.fetchFile||!row.value||!equal(oldManifest,value.file)||row.value.name!==value.name||row.value.mime!==value.mime){
                try{upsert.push({kind,value:await downloadFile(id,value,{...transport,prefetched},received)});}
                catch(error){
                  if(!(error instanceof RejectedAttachment))throw error;
                  // Attachment batches contain one record. Keep it unseen for recovery.
                  rejected??=new Error(error.message+' Check '+name+' in your cloud workspace.');
                  continue batches;
                }
                if(base.fetchFile){delete base.fetchFile;serialized=JSON.stringify(base);}
              }
            }else{
              let normalized;
              try{normalized=withDeviceMedia(project(key,value),row);}
              catch(error){
                incomplete=true;
                rejected??=Error('Sync incomplete. '+error.message);
                continue;
              }
              if(!equal(project(key,row.value),normalized)){
                const privateFields=kind==='settings'?localSettings:[];
                const local=row.value?Object.fromEntries(privateFields.filter(f=>Object.hasOwn(row.value,f)).map(f=>[f,row.value[f]])):{};
                // Only the interval travels. Anchor the first reminder in the same transaction on this device.
                if(kind==='settings'&&normalized.backupInterval&&!local.lastBackup&&!local.backupSince)local.backupSince=dayKey();
                upsert.push({kind,value:{...normalized,...local,id}});
              }
            }
          }
          shadows.push({key,shadow:serialized});
        }
        try{
          await save(s,{clock:Math.max(clock,s.clock),seen:incomplete?'':name,shadows,received},upsert,drop);
          if(!incomplete){
            countChanges(incoming,changes);
            progress('Received',incoming);
          }
        }catch(error){
          if(recordTooLarge.test(error.message)){
            retryable??=Error('Sync incomplete. A record exceeds this device’s size limit. Shorten it on the original device, then sync again.');
            // The host rolled back the entire transaction. Keep the batch unseen
            // and apply independent rows, each with the original revision guard.
            if(shadows.length>1)for(const entry of shadows){
              const current=await read([entry.key]);
              if(current.dirty.length||current.pending||!sameValue(rows.get(entry.key),current.rows.find(row=>row.key===entry.key)))
                throw Error('Workspace changed during sync. Try again.');
              const matches=r=>r.kind+'/'+(r.value?.id??r.id)===entry.key;
              try{
                await save(current,{clock:Math.max(clock,current.clock),shadows:[entry]},upsert.filter(matches),drop.filter(matches));
              }catch(e){if(!recordTooLarge.test(e.message))throw e;}
            }
            continue;
          }
          const file=upsert.find(row=>row.kind==='attachment');
          if(!file||!/^Workspace attachment(s exceed the size limit| storage is full)/.test(error.message))throw error;
          // The native transaction rolled back. Leave the file unseen so it can be retried.
          rejected??=Error('Free attachment space and sync again to receive '+file.value.name+'.');
        }
      }
      // CloudKit cannot checkpoint a page with an unseen batch. Stop before
      // checkpointing, then read later pages without advancing the cursor.
      if(incremental&&drive.service==='iCloud'&&needsRescan())break;
    }
  }
  await pull(true);
  if(needsRescan()){
    async function rescan(review){
      drive.retryListing?.();
      missing=false;retryable=null;layoutDeferred=false;
      if(drive.service==='iCloud')rejected=null;
      await pull(false,review);
    }
    // CloudKit pauses at the first incomplete page. A later page can contain
    // a decision from another device, so read through it before prompting.
    await rescan(drive.service!=='iCloud');
    if(layoutDeferred&&drive.service==='iCloud')await rescan(true);
    if(missing)rejected??=Error('Sync incomplete. A cloud change is still unavailable. Choose Sync now to retry.');
    if(retryable)rejected??=retryable;
  }
  if(rejected)drive.retryListing?.();
  let final=await read();
  if(pendingPromptMigrations.has(workspace)&&!missing&&!rejected){
    const prefKey='settings/preferences';
    const prefs=(await read([prefKey])).rows.find(row=>row.key===prefKey)?.value;
    if(prefs?.journalTemplates?.length){
      const s=await read([prefKey,...prefs.journalTemplates.map(t=>'template/'+t.id)]);
      if(!sameValue(s.rows.find(row=>row.key===prefKey)?.value,prefs))throw Error('Templates changed. Retry sync.');
      const removed=new Set(s.rows.filter(row=>row.key.startsWith('template/')&&shadow(row).gone).map(row=>row.key.slice('template/'.length)));
      const records=s.rows.filter(row=>row.value).map(row=>({kind:row.key.split('/')[0],value:row.value}));
      const updates=migrateJournalTemplates(records,removed);
      if(updates.length)await save(s,{clock:s.clock},updates);
      final=await read();
    }
    pendingPromptMigrations.delete(workspace);
  }
  if(pendingBookMigrations.has(workspace)&&!missing&&!rejected){
    const records=await call('load');
    const ids=[...new Set(records.filter(row=>row.kind==='journal'&&row.value.bookId).map(row=>'book/'+row.value.bookId))];
    const removed=new Map();
    for(let start=0;start<ids.length;start+=20){
      for(const row of (await read(ids.slice(start,start+20))).rows){
        const members=shadow(row).members;
        if(members)removed.set(row.key.slice(5),new Set(Object.keys(members).filter(id=>members[id][2]===null)));
      }
    }
    const migrated=migrateBookReferences(records,false,removed);
    if(migrated.length){
      const originals=new Map(records.map(row=>[row.kind+'/'+row.value.id,row.value]));
      for(const batch of bookMigrationBatches(migrated)){
        const keys=batch.map(row=>row.kind+'/'+row.value.id);
        const state=await read(keys);
        for(const key of keys){
          const current=state.rows.find(row=>row.key===key)?.value;
          if(!sameValue(current??null,originals.get(key)??null))throw Error('Workspace changed during book migration. Retry sync.');
        }
        await save(state,{clock:state.clock},batch);
      }
      final=await read();
    }
    pendingBookMigrations.delete(workspace);
  }
  await flush(final);
  const existing=checkExisting&&!rejected&&(initial.clock||initial.dirty.length)?await call('load'):null;
  if(!rejected&&(checkExisting||lists.size)){
    await repairTasks(lists,existing,call,read,save);
    checkedTasks.add(initial.actor);
    globalThis.localStorage?.setItem(taskCheckKey,initial.actor);
  }
  await repairLegacyLinks({...initial,excludedFile:final.excludedFile},call,read,save,flush,textOnly,existing);
  if(rejected)throw rejected;
  if(textOnly&&(checkHistory||!checkedHistory.has(final.actor)))await repairHistory(final,call,read,save);
  await pruneDeletedShadows({workspace,actor:final.actor,call});
  return (final.dirty.length||final.pending?await read():final).excludedFile||'';
}
