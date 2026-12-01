import {makeJournal} from './model.js';
import {journalHistory, MAX_JOURNAL_BODY} from './phase1.js';

export const MAX_ENTRIES_PER_DAY=20;
const chronological=(a,b)=>a.created-b.created||a.id.localeCompare(b.id);
export const journalKey=value=>value.normalize('NFKC').toLowerCase();
export const journalHasContent=entry=>Boolean(entry.body.trim()||entry.title||entry.place||entry.tags?.length||
  entry.mood||entry.favorite||entry.attachments?.length||entry.trackers?.length||entry.taskIds?.length||entry.history?.length);
const searchIndex=entry=>journalKey([entry.body,entry.title,entry.place,...(entry.tags||[]),
  ...(entry.trackers||[]).flatMap(row=>[row.name,row.value])].join('\n'));
export const journalKind=entry=>({taskNote:'Task note',daily:'Daily review',weekly:'Weekly review'}[entry.type]||'Journal entry');

const contentKeys=['body','title','formatted'];
const contentOf=entry=>({body:entry.body,title:(entry.title||'').trim(),formatted:entry.formatted===true});
const sameContent=(first,second)=>contentKeys.every(key=>first[key]===second[key]);

// Older checkpoints contain just the body. Keep fields they never recorded.
export function withJournalRevision(entry,version,stamp=Date.now()) {
  const previous=contentOf(entry);
  const next=contentOf({...previous,...version});
  if(sameContent(previous,next))return entry;
  const at=entry.updated||entry.created;
  return {...entry,body:next.body,
    ...(next.title||Object.hasOwn(entry,'title')?{title:next.title}:{}),
    ...(next.formatted||Object.hasOwn(entry,'formatted')?{formatted:next.formatted}:{}),
    updated:Math.max(stamp,at+1),history:journalHistory([{at,...previous},...(entry.history||[])])};
}

export function withJournalBody(entry,body,stamp){
  return withJournalRevision(entry,{body},stamp);
}

function mergeDraft(original,requested,saved,fields=contentKeys) {
  const base=contentOf(original), next=contentOf(saved);
  let conflict=false;
  for(const key of fields){
    if(requested[key]===base[key])continue;
    if(next[key]!==base[key]&&next[key]!==requested[key])conflict=true;
    next[key]=requested[key];
  }
  return {next,conflict};
}

const validInput=(body,title,formatted)=>typeof body==='string'&&body.length<=MAX_JOURNAL_BODY&&
  typeof title==='string'&&title.length<=160&&typeof formatted==='boolean';

export class Journal {
  constructor(records, save, statusChanged) {
    this.records=records;
    this.writeEntry=save;
    this.statusChanged=statusChanged;
    this.byDay=new Map();
    this.byTask=new Map();
    this.searchText=new Map();
    this.blank=new Map();
    this.pending=new Map();
    this.queue=Promise.resolve();
  }

  index(entry) {
    if(entry.deleted)return;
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

  search(query,from='',to='',limit=60,include=()=>true) {
    const needle=journalKey(query.trim()), results=[];
    const days=[...this.byDay.keys()].sort().reverse();
    for(const day of days){
      if((from&&day<from)||(to&&day>to))continue;
      const entries=[...this.byDay.get(day).values()].sort((a,b)=>chronological(b,a));
      for(const entry of entries){
        if(journalHasContent(entry)&&include(entry)&&(!needle||this.searchText.get(entry.id)?.includes(needle))){
          results.push(entry);
          if(results.length===limit)return results;
        }
      }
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
    const baseline={...saved};
    for(const key of contentKeys){
      // An independent edit can join the draft immediately. Keep the original
      // comparison value only for a field the writer actually changed.
      if(edits[key]===old[key]||edits[key]===latest[key])draft[key]=latest[key];
      else baseline[key]=old[key];
    }
    draft.entry=baseline;
    draft.wasSaved=true;
    if(sameContent(contentOf(draft),latest))this.pending.delete(saved.id);
  }

  rebuild() {
    this.byDay.clear();
    this.byTask.clear();
    this.searchText.clear();
    for(const entry of this.records.values()){
      this.discardBlank(entry.id);
      this.reconcileDraft(entry);
      this.index(entry);
      if(!entry.deleted)this.searchText.set(entry.id,searchIndex(entry));
    }
    for(const [id,draft] of this.pending){
      if(draft.wasSaved&&!this.records.has(id))queueMicrotask(()=>this.statusChanged(id));
    }
  }

  recordChanged(before,after) {
    if(before){
      const entries=this.byDay.get(before.day);
      entries?.delete(before.id);
      if(entries&&!entries.size)this.byDay.delete(before.day);
      for(const id of before.taskIds||[]){
        const entries=this.byTask.get(id);
        entries?.delete(before.id);
        if(entries&&!entries.size)this.byTask.delete(id);
      }
    }
    if(!after||after.deleted){
      if(before)this.searchText.delete(before.id);
    }else if(!before||before.deleted||['body','title','place','tags','trackers'].some(key=>before[key]!==after[key])){
      this.searchText.set(after.id,searchIndex(after));
    }
    if(after){
      this.blank.delete(after.id);
      this.reconcileDraft(after);
      this.index(after);
    }else if(before&&this.pending.has(before.id))queueMicrotask(()=>this.statusChanged(before.id));
  }

  entries(day) {
    const rows=[...(this.byDay.get(day)?.values()||[])];
    for(const entry of this.blank.values())if(entry.day===day)rows.push(entry);
    return rows.sort(chronological);
  }

  start(day,fields={}) {
    const row=makeJournal(day,fields);
    this.blank.set(row.id,row);
    return row;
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

  status(id) {
    const draft=this.pending.get(id), saved=this.records.get(id);
    if(!draft)return saved&&!saved.deleted?'saved':'empty';
    if(draft.promise)return 'saving';
    if(saved?.deleted||(!saved&&draft.wasSaved)||saved&&mergeDraft(draft.entry,contentOf(draft),saved).conflict)return 'conflict';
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
    const reverted=draft.wasSaved?sameContent(contentOf(draft),contentOf(entry)):!body.trim()&&!title.trim();
    if(!draft.promise&&reverted)this.pending.delete(id);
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

  restoreDraft({entry,wasSaved,body,title,formatted}) {
    if(!entry||typeof wasSaved!=='boolean'||!validInput(body,title,formatted)||this.pending.has(entry.id))return false;
    const saved=this.records.get(entry.id);
    if(saved&&!saved.deleted&&sameContent(contentOf(saved),contentOf({body,title,formatted})))return false;
    if(saved?.deleted||(!saved&&wasSaved)){
      // Never resurrect a deleted entry or its links when recovering local writing.
      entry=this.start(entry.day,{type:entry.type,created:entry.created,createdZone:entry.createdZone});
      wasSaved=false;
    }else if(!saved)this.blank.set(entry.id,entry);
    this.pending.set(entry.id,{entry,wasSaved,body,title,formatted});
    if(saved&&!saved.deleted)this.reconcileDraft(saved);
    else this.statusChanged(entry.id);
    return this.pending.has(entry.id)?entry.id:false;
  }

  saveDraft(id) {
    const draft=this.pending.get(id);
    if(!draft)return Promise.resolve(true);
    // Only the text present when Save was pressed is authorized for this write.
    const requested=contentOf(draft);
    if(draft.promise&&sameContent(draft.requested,requested))return draft.promise;
    const base=contentOf(draft.entry);
    const changed=contentKeys.filter(key=>requested[key]!==base[key]||draft.promise&&requested[key]!==draft.requested[key]);
    draft.requested=requested;
    draft.failed=false;
    const operation=this.enqueue(async()=>{
      try{
        const saved=this.records.get(id);
        if(saved?.deleted||(!saved&&draft.wasSaved))return false;
        const {next,conflict}=mergeDraft(draft.entry,requested,saved||draft.entry,changed);
        if(conflict)return false;
        const value=saved?withJournalRevision(saved,next):{...draft.entry,...next,updated:Date.now()};
        if(value!==saved)await this.writeEntry(value);
        // Keep any keystrokes entered during the write as a separate unsaved edit.
        const live=contentOf(draft);
        for(const key of contentKeys)if(live[key]===requested[key])draft[key]=next[key];
        draft.entry=value;
        draft.wasSaved=true;
        draft.failed=false;
        return true;
      }catch{
        draft.failed=true;
        return false;
      }finally{
        if(draft.requested===requested){
          draft.promise=null;
          if(!draft.failed&&draft.wasSaved&&sameContent(contentOf(draft),contentOf(draft.entry)))this.pending.delete(id);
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
