import {makeJournal,validDay} from './model.js';
import {journalHistory, MAX_JOURNAL_BODY, validBookId} from './phase1.js';
import {mediaFileIds,mediaToken} from './journal-media.js';
import {displayText} from './journal-format.js';
import {isStream,originals} from './file-parts.js';

const chronological=(a,b)=>a.created-b.created||a.id.localeCompare(b.id);
export const journalKey=value=>value.normalize('NFKC').toLowerCase();
export const journalHasContent=entry=>Boolean(entry.body.trim()||entry.title||entry.tags?.length||
  entry.attachments?.length||entry.taskIds?.length||entry.history?.length);
export const journalHashtag=tag=>tag.startsWith('#')?tag:'#'+tag;
function searchIndex(entry){
  // Keep link addresses and literal emoticons searchable alongside the words
  // readers see. Plain entries need just one copy in the in-memory index.
  const fields=[entry.body,entry.title,...(entry.tags||[]).map(journalHashtag)];
  const body=displayText(entry.body,entry.formatted),title=displayText(entry.title);
  if(body!==entry.body)fields.push(body);
  if(title!==entry.title)fields.push(title);
  return journalKey(fields.join('\n'));
}
export const journalKind=entry=>({taskNote:'Task note',daily:'Daily review',weekly:'Weekly review'}[entry.type]||'Journal entry');

const contentKeys=['body','title','formatted'];
const contentOf=entry=>({body:entry.body,title:(entry.title||'').trim(),formatted:entry.formatted===true});
const sameContent=(first,second)=>contentKeys.every(key=>first[key]===second[key]);
const metadataKeys=['tags','taskIds','attachments','day'];
const equalList=(a=[],b=[])=>typeof a==='string'||typeof b==='string'?a===b:a.length===b.length&&a.every((value,i)=>value===b[i]);
const sameMetadata=(a,b)=>metadataKeys.every(key=>Object.hasOwn(a,key)===Object.hasOwn(b,key)&&equalList(a[key],b[key]));
const metadataConflict=(base,patch,saved)=>base.bookOnly&&!saved.bookOnly||Object.entries(patch||{}).some(([key,values])=>
  !equalList(base[key],saved[key])&&!equalList(values,saved[key]));

// Only owned, whole-line media tokens are links. Keep all surrounding text,
// including examples of the syntax that the writer typed into the entry.
function replaceMedia(entry,changes){
  const owned=new Set(entry.attachments);
  const body=entry.body.replace(/^\[\[file:([A-Za-z0-9:_-]{1,100})\]\]$/gm,(token,id)=>{
    if(!owned.has(id)||!changes.has(id))return token;
    return changes.get(id)?mediaToken(changes.get(id)):'';
  });
  return {...entry,body,
    ...(entry.attachments?{attachments:entry.attachments.map(id=>changes.has(id)?changes.get(id):id).filter(Boolean)}:{}),
    ...(entry.history?{history:entry.history.map(version=>replaceMedia(version,changes))}:{})};
}

// Old conflict copies could contain stale links, even in earlier revisions.
// A recovery export must never change the library or retract a pending link.
export function journalBackupRows(records,approve){
  const files=new Set(records.filter(row=>row.kind==='attachment').map(row=>row.value.id));
  const missing=new Map(),affected=[];
  for(const {kind,value} of records)if(kind==='journal'){
    const ids=mediaFileIds(value).filter(id=>!files.has(id));
    if(ids.length)affected.push(value);
    for(const id of ids)missing.set(id,null);
  }
  if(!missing.size)return records;
  if(!approve(missing.size,affected))return null;
  return records.map(row=>{
    if(row.kind!=='journal'||!mediaFileIds(row.value).some(id=>missing.has(id)))return row;
    return {...row,value:replaceMedia(row.value,missing)};
  });
}

// A remote tombstone must not consume the only original still being used in
// a local draft. Give it a new identity so the old deletion stays effective.
async function stageOriginal(id,call){
  const file=await call('asset',{id});
  if(!file||file.id!==id)throw Error('The original attachment is unavailable. Sync again to retry.');
  const copy={id:crypto.randomUUID(),name:file.name,mime:file.mime};
  try{
    if(isStream(file)){
      copy.byteLength=file.byteLength;
      let index=0;
      for await(const content of originals(call,file))await call('stagePart',{id:copy.id,index:index++,content});
    }else await call('draftFilePut',{id:copy.id,content:file.content});
    return copy;
  }catch(error){
    await call('draftFileRemove',{id:copy.id}).catch(()=>{});
    throw error;
  }
}

// Older checkpoints contain just the body. Keep fields they never recorded.
export function withJournalRevision(entry,version,stamp=Date.now()) {
  const previous=contentOf(entry);
  const next=contentOf({...previous,...version});
  const attachments=version.attachments??entry.attachments??[];
  if(sameContent(previous,next)&&equalList(attachments,entry.attachments))return entry;
  const at=entry.updated||entry.created;
  return {...entry,...(attachments.length||entry.attachments?{attachments}:{}),body:next.body,
    ...(next.title||Object.hasOwn(entry,'title')?{title:next.title}:{}),
    ...(next.formatted||Object.hasOwn(entry,'formatted')?{formatted:next.formatted}:{}),
    updated:Math.max(stamp,at+1),history:journalHistory([{at,...previous,...(entry.attachments||attachments.length?{attachments:entry.attachments||[]}: {})},...(entry.history||[])])};
}

export function withJournalBody(entry,body,stamp){
  return withJournalRevision(entry,{body},stamp);
}

function mergeDraft(original,requested,saved,fields=contentKeys) {
  const base=contentOf(original), next=contentOf(saved);
  let conflict=false;
  for(const key of fields){
    // A reconciled draft keeps an older baseline only for conflicting fields.
    // Undo to that baseline must not acknowledge a different peer value.
    if(next[key]!==base[key]&&next[key]!==requested[key])conflict=true;
    if(requested[key]===base[key])continue;
    next[key]=requested[key];
  }
  return {next,conflict};
}

const validInput=(body,title,formatted)=>typeof body==='string'&&body.length<=MAX_JOURNAL_BODY&&
  typeof title==='string'&&title.length<=160&&typeof formatted==='boolean';

export class Journal {
  constructor(records, save, statusChanged, attachments) {
    this.records=records;
    this.attachments=attachments;
    this.writeEntry=save;
    this.statusChanged=statusChanged;
    this.byDay=new Map();
    this.byTask=new Map();
    this.searchText=new Map();
    this.revision=0;
    this.dayOrder=new Map();
    this.timelineOrder=null;
    this.bookSearchOrder=null;
    this.blank=new Map();
    this.pending=new Map();
    this.queue=Promise.resolve();
  }

  index(entry) {
    // Personal views must stay clean even while a book's membership is in transit.
    if(entry.deleted||entry.bookOnly||!journalHasContent(entry))return;
    if(!this.byDay.has(entry.day))this.byDay.set(entry.day,new Map());
    this.byDay.get(entry.day).set(entry.id,entry);
    for(const id of entry.taskIds||[]){
      if(!this.byTask.has(id))this.byTask.set(id,new Map());
      this.byTask.get(id).set(entry.id,entry);
    }
  }

  references(id) {
    return [...(this.byTask.get(id)?.values()||[])].sort((a,b)=>b.day.localeCompare(a.day)||chronological(b,a));
  }

  // Saved records are replaced on edits. Index only text a query inspects,
  // including book-only text only when a book specifically asks for it.
  matches(entry,needle) {
    if(!entry||entry.deleted)return false;
    if(!needle)return true;
    if(!this.searchText.has(entry.id))this.searchText.set(entry.id,searchIndex(entry));
    return this.searchText.get(entry.id).includes(needle);
  }

  savedDay(day) {
    const entries=this.byDay.get(day);
    if(!entries)return [];
    if(!this.dayOrder.has(day))this.dayOrder.set(day,[...entries.values()].sort(chronological));
    return this.dayOrder.get(day);
  }

  timeline() {
    if(!this.timelineOrder){
      const rows=[];
      for(const day of [...this.byDay.keys()].sort().reverse()){
        const entries=this.savedDay(day);
        for(let i=entries.length-1;i>=0;i--)rows.push(entries[i]);
      }
      this.timelineOrder=Object.freeze(rows);
    }
    return this.timelineOrder;
  }

  search(query,from='',to='',limit=60,include=()=>true,{includeBookOnly=false}={}) {
    if(limit<=0)return [];
    const needle=journalKey(query.trim()),results=[];
    if(includeBookOnly){
      this.bookSearchOrder??=[...this.records.values()].filter(entry=>!entry.deleted&&journalHasContent(entry))
        .sort((a,b)=>b.day.localeCompare(a.day)||chronological(b,a));
    }
    for(const entry of includeBookOnly?this.bookSearchOrder:this.timeline()){
      if(from&&entry.day<from)break;
      if((!to||entry.day<=to)&&include(entry)&&this.matches(entry,needle))results.push(entry);
      if(results.length>=limit)break;
    }
    return results;
  }

  enqueue(action) {
    const operation=this.queue.then(action);
    this.queue=operation.catch(()=>{});
    return operation;
  }

  reconcileDraft(saved) {
    const draft=this.pending.get(saved.id);
    if(!draft||draft.promise)return;
    // The workspace calls recordChanged before installing the new record in its map.
    queueMicrotask(()=>this.statusChanged(saved.id));
    if(saved.deleted)return;
    const old=contentOf(draft.entry), edits=contentOf(draft), latest=contentOf(saved);
    const baseline={...saved}, conflicts=[];
    // A remote move to the personal timeline cannot silently publish a
    // book-only draft. Let the writer keep those edits as a separate chapter.
    if(draft.entry.bookOnly)baseline.bookOnly=true;
    for(const key of contentKeys){
      // An independent edit can join the draft immediately. Keep the original
      // comparison value only for a field the writer actually changed.
      if(edits[key]===latest[key]||(edits[key]===old[key]&&!draft.conflicts?.includes(key)))draft[key]=latest[key];
      else{
        baseline[key]=old[key];
        if(latest[key]!==old[key])conflicts.push(key);
      }
    }
    for(const [key,values] of Object.entries(draft.metadata||{})){
      if(equalList(values,saved[key]))delete draft.metadata[key];
      else baseline[key]=draft.entry[key];
    }
    draft.entry=baseline;
    draft.conflicts=conflicts;
    draft.wasSaved=true;
    if(!draft.preservedHistory&&sameContent(contentOf(draft),latest)&&!Object.keys(draft.metadata||{}).length)this.pending.delete(saved.id);
  }

  rebuild() {
    this.revision++;
    this.bookSearchOrder=null;
    this.timelineOrder=null;
    this.dayOrder.clear();
    this.byDay.clear();
    this.byTask.clear();
    this.searchText.clear();
    for(const entry of this.records.values()){
      this.discardBlank(entry.id);
      this.reconcileDraft(entry);
      this.index(entry);
    }
    for(const [id,draft] of this.pending){
      if(draft.wasSaved&&!this.records.has(id))queueMicrotask(()=>this.statusChanged(id));
    }
  }

  recordChanged(before,after) {
    this.revision++;
    this.bookSearchOrder=this.timelineOrder=null;
    if(after)this.dayOrder.delete(after.day);
    if(before){
      this.dayOrder.delete(before.day);
      this.searchText.delete(before.id);
      const entries=this.byDay.get(before.day);
      entries?.delete(before.id);
      if(entries&&!entries.size)this.byDay.delete(before.day);
      for(const id of before.taskIds||[]){
        const entries=this.byTask.get(id);
        entries?.delete(before.id);
        if(entries&&!entries.size)this.byTask.delete(id);
      }
    }
    if(after){
      this.blank.delete(after.id);
      this.reconcileDraft(after);
      this.index(after);
    }else if(before&&this.pending.has(before.id))queueMicrotask(()=>this.statusChanged(before.id));
  }

  entries(day) {
    const rows=this.savedDay(day).slice(),saved=rows.length;
    for(const entry of this.blank.values())if(entry.day===day&&!entry.bookOnly)rows.push(entry);
    return rows.length===saved?rows:rows.sort(chronological);
  }

  datedCount(day) {
    return this.byDay.get(day)?.size||0;
  }

  start(day,fields={},targetBookId='') {
    const row=makeJournal(day,fields);
    if(targetBookId){
      if(!row.bookOnly||!validBookId(targetBookId))throw Error('Invalid chapter destination.');
      // Draft-only destination. The first Save commits the entry and membership together.
      row.targetBookId=targetBookId;
    }
    this.blank.set(row.id,row);
    return row;
  }

  // Return a new value for the caller's atomic book and journal commit.
  setBookOnly(id,bookOnly) {
    const entry=this.records.get(id);
    if(!entry||entry.deleted)throw Error('This entry is no longer available.');
    if(typeof bookOnly!=='boolean')throw Error('Invalid journal visibility.');
    if(Boolean(entry.bookOnly)===bookOnly)return entry;
    if(this.pending.has(id))throw Error('Save or discard your draft before changing where this entry appears.');
    const next={...entry,updated:Math.max(Date.now(),entry.updated+1)};
    if(bookOnly)next.bookOnly=true;
    else delete next.bookOnly;
    return next;
  }

  discardBlank(id) {
    if(this.pending.has(id))return false;
    return this.blank.delete(id);
  }

  text(id) {
    return this.pending.get(id)?.body??this.records.get(id)?.body??this.blank.get(id)?.body??'';
  }

  title(id) {
    return this.pending.get(id)?.title??this.records.get(id)?.title??this.blank.get(id)?.title??'';
  }

  formatted(id) {
    return this.pending.get(id)?.formatted??this.records.get(id)?.formatted??this.blank.get(id)?.formatted??false;
  }

  editing(id){
    const draft=this.pending.get(id), entry=this.records.get(id)||this.blank.get(id);
    return draft?{...draft.entry,...draft.metadata,body:draft.body,title:draft.title,formatted:draft.formatted,
      ...(draft.preservedHistory?{history:draft.preservedHistory}:{})}:entry;
  }

  async preserveDraftFiles(drop,call){
    const files=new Set(drop.filter(row=>row.kind==='attachment').map(row=>row.id));
    const entries=new Set(drop.filter(row=>row.kind==='journal').map(row=>row.id));
    const staged=new Map(),used=new Set();
    const affected=id=>mediaFileIds(this.editing(id)).filter(original=>
      (files.has(original)||entries.has(id))&&this.attachments.has(original));
    try{
      for(const id of this.pending.keys())for(const original of affected(id)){
        if(!staged.has(original))staged.set(original,await stageOriginal(original,call));
      }
      // Re-read edits after the last asynchronous copy. A writer may still be typing.
      for(const [id,draft] of this.pending){
        const current=this.editing(id),ids=affected(id);
        const keepHistory=current.history?.length&&(entries.has(id)||current.history.some(version=>
          version.attachments?.some(key=>files.has(key))));
        if(!ids.length&&!keepHistory)continue;
        const next=replaceMedia(current,new Map(ids.map(key=>[key,staged.get(key).id])));
        if(next.body.length>MAX_JOURNAL_BODY||keepHistory&&journalHistory(next.history).length!==next.history.length)
          throw Error('The journal draft and its history no longer fit. Save your writing before syncing deletions.');
        draft.body=next.body;
        if(next.attachments)draft.metadata={...draft.metadata,attachments:next.attachments};
        if(keepHistory)draft.preservedHistory=next.history;
        draft.stagedFiles=[...(draft.stagedFiles||[]),...ids.map(key=>staged.get(key))];
        for(const key of ids)used.add(key);
        this.statusChanged(id);
      }
    }finally{
      for(const [original,file] of staged)if(!used.has(original))await call('draftFileRemove',{id:file.id}).catch(()=>{});
    }
    return used.size;
  }

  missingFiles(ids=[],staged=[]){
    return this.attachments?ids.filter(id=>!this.attachments.has(id)&&!staged.some(file=>file.id===id)):[];
  }

  startConflictCopy(id,approve){
    const source=this.editing(id),draft=this.pending.get(id);
    if(!draft||draft.promise)return null;
    // A surviving entry retains its own history. Only copy revisions whose
    // original entry or media were removed on another device.
    const saved=this.records.get(id);
    const history=draft.preservedHistory||(!saved||saved.deleted?source.history:undefined);
    const snapshot={...source,history};
    const missing=this.missingFiles(mediaFileIds(snapshot),draft.stagedFiles);
    if(missing.length&&!approve(missing.length))return null;
    const entry=missing.length?replaceMedia(snapshot,new Map(missing.map(key=>[key,null]))):snapshot;
    const copy=this.start(entry.day,{history:entry.history,bookOnly:entry.bookOnly||saved?.bookOnly},entry.targetBookId);
    this.input(copy.id,entry.body,entry.title,entry.formatted);
    for(const key of metadataKeys)if(entry[key]?.length)
      this.setMetadata(copy.id,key,entry[key],key==='attachments'?draft.stagedFiles:undefined);
    if(copy.history?.length)this.pending.get(copy.id).stagedFiles=draft.stagedFiles;
    return copy;
  }

  setMetadata(id,key,values,files){
    if(!metadataKeys.includes(key)||(key==='day'?typeof values!=='string'||!validDay(values):!Array.isArray(values)))return false;
    const entry=this.editing(id);
    if(!entry||entry.deleted)return false;
    const draft=this.pending.get(id)||{entry,wasSaved:this.records.has(id),...contentOf(entry)};
    draft.metadata={...draft.metadata};
    const baseline=this.records.get(id)||draft.entry;
    if(equalList(values,baseline[key])&&!(draft.promise&&Object.hasOwn(draft.requested.metadata,key)))delete draft.metadata[key];
    else draft.metadata[key]=values;
    if(files){
      const retained=new Set(mediaFileIds({history:draft.preservedHistory}));
      draft.stagedFiles=[...files,...(draft.stagedFiles||[]).filter(file=>retained.has(file.id)&&!files.some(item=>item.id===file.id))];
    }
    this.pending.set(id,draft);
    return this.input(id,draft.body,draft.title,draft.formatted);
  }

  status(id) {
    const draft=this.pending.get(id), saved=this.records.get(id);
    if(!draft)return saved&&!saved.deleted?'saved':'empty';
    if(draft.promise)return 'saving';
    if(draft.preservedHistory&&saved||this.attachments&&this.missingFiles(mediaFileIds(this.editing(id)),draft.stagedFiles).length||
      saved?.deleted||(!saved&&draft.wasSaved)||saved&&(mergeDraft(draft.entry,contentOf(draft),saved).conflict||
      metadataConflict(draft.entry,draft.metadata,saved)))return 'conflict';
    if(saved&&!journalHasContent(this.editing(id))&&!saved.body.trim()&&!saved.title)return 'incomplete';
    return draft.failed?'failed':'dirty';
  }

  hasUnsaved(day) {
    return [...this.pending.values()].some(item=>!day||item.entry.day===day);
  }

  input(id,body,title=this.title(id),formatted=this.formatted(id)) {
    const current=this.pending.get(id), saved=this.records.get(id);
    const entry=current?.entry||saved||this.blank.get(id);
    if(!entry||entry.deleted||!validInput(body,title,formatted))return false;
    const draft=current||{entry,wasSaved:Boolean(saved)};
    Object.assign(draft,{body,title,formatted,failed:false});
    const reverted=draft.wasSaved?saved&&!saved.deleted&&sameContent(contentOf(draft),contentOf(saved)):
      !body.trim()&&!title.trim()&&!entry.history?.length;
    if(!draft.promise&&!draft.preservedHistory&&reverted&&!Object.keys(draft.metadata||{}).length)this.pending.delete(id);
    else this.pending.set(id,draft);
    this.statusChanged(id);
    return true;
  }

  discardDraft(id) {
    if(this.pending.get(id)?.promise)return false;
    this.pending.delete(id);
    this.statusChanged(id);
    return true;
  }

  restoreDraft({entry,wasSaved,body,title,formatted,metadata={},stagedFiles=[],preservedHistory,conflicts}) {
    if(!entry||typeof wasSaved!=='boolean'||!validInput(body,title,formatted)||this.pending.has(entry.id))return false;
    const saved=this.records.get(entry.id);
    if(!preservedHistory&&saved&&!saved.deleted&&sameContent(contentOf(saved),contentOf({body,title,formatted}))&&
      Object.entries(metadata).every(([key,values])=>equalList(saved[key],values)))return false;
    if(saved?.deleted||(!saved&&wasSaved)){
      // Preserve the draft's files and tags, never the deleted ID or task links.
      metadata={...(entry.tags?{tags:entry.tags}:{}),...(entry.attachments?{attachments:entry.attachments}:{}),...metadata};
      entry=this.start(entry.day,{type:entry.type,created:entry.created,createdZone:entry.createdZone,bookOnly:entry.bookOnly||saved?.bookOnly},entry.targetBookId);
      delete metadata.taskIds;
      wasSaved=false;
    }else if(!saved)this.blank.set(entry.id,entry);
    this.pending.set(entry.id,{entry,wasSaved,body,title,formatted,metadata,stagedFiles,preservedHistory,conflicts});
    if(saved&&!saved.deleted)this.reconcileDraft(saved);
    else this.statusChanged(entry.id);
    return this.pending.has(entry.id)?entry.id:false;
  }

  saveDraft(id) {
    const draft=this.pending.get(id);
    if(!draft)return Promise.resolve(true);
    if(!draft.promise&&this.status(id)==='conflict')return Promise.resolve(false);
    // Save captures exactly the text, metadata and attachments visible at that moment.
    const requested=contentOf(draft);
    const metadata={...draft.metadata}, files=[...(draft.stagedFiles||[])];
    if(draft.promise&&sameContent(draft.requested,requested)&&sameMetadata(draft.requested.metadata,metadata))return draft.promise;
    requested.metadata=metadata;
    const base=contentOf(draft.entry);
    const changed=contentKeys.filter(key=>requested[key]!==base[key]||draft.promise&&requested[key]!==draft.requested[key]);
    draft.requested=requested;
    draft.failed=false;
    const operation=this.enqueue(async()=>{
      try{
        const saved=this.records.get(id);
        if(saved?.deleted||(!saved&&draft.wasSaved)||saved&&draft.preservedHistory)return false;
        const {next,conflict}=mergeDraft(draft.entry,requested,saved||draft.entry,changed);
        if(conflict||saved&&metadataConflict(draft.entry,metadata,saved))return false;
        const targetBookId=saved?undefined:draft.entry.targetBookId;
        let value=saved?withJournalRevision(saved,{...next,attachments:metadata.attachments??saved.attachments}):{...draft.entry,...next,updated:Date.now()};
        if(targetBookId)delete value.targetBookId;
        if(draft.preservedHistory)value.history=draft.preservedHistory;
        if(Object.keys(metadata).length)value={...value,...metadata,updated:Math.max((saved?.updated||0)+1,value.updated,Date.now())};
        if(!journalHasContent(value)||this.missingFiles(mediaFileIds(value),files).length)return false;
        if(value!==saved)await this.writeEntry(value,files,targetBookId);
        // Keep any keystrokes entered during the write as a separate unsaved edit.
        const live=contentOf(draft);
        for(const key of contentKeys)if(live[key]===requested[key])draft[key]=next[key];
        for(const key of Object.keys(draft.metadata||{})){
          if(equalList(draft.metadata[key],value[key]))delete draft.metadata[key];
        }
        if(draft.stagedFiles){
          const linked=new Set(mediaFileIds(value));
          draft.stagedFiles=draft.stagedFiles.filter(file=>!linked.has(file.id));
        }
        delete draft.preservedHistory;
        draft.entry=value;
        draft.wasSaved=true;
        draft.failed=false;
        return true;
      }catch(error){
        if(error.name==='AbortError')throw error;
        draft.failed=true;
        return false;
      }finally{
        if(draft.requested===requested){
          draft.promise=null;
          const live=this.records.get(id);
          if(!draft.failed&&!draft.preservedHistory&&draft.wasSaved&&live&&!live.deleted&&sameContent(contentOf(draft),contentOf(live))&&
            !Object.keys(draft.metadata||{}).length)this.pending.delete(id);
        }
        this.statusChanged(id);
      }
    });
    draft.promise=operation;
    this.statusChanged(id);
    return operation;
  }

  // Lifecycle, export and navigation guards may await an explicit save, never start one.
  async flush(id) {
    await this.pending.get(id)?.promise;
    return !this.pending.has(id);
  }

  async flushAll() {
    await Promise.all([...this.pending.values()].map(draft=>draft.promise));
    return !this.hasUnsaved();
  }
}
