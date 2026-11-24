import {makeJournal} from './model.js';
import {journalHistory, MAX_JOURNAL_BODY} from './phase1.js';

export const MAX_ENTRIES_PER_DAY=20;
const chronological=(a,b)=>a.created-b.created||a.id.localeCompare(b.id);
export const journalKey=value=>value.normalize('NFKC').toLowerCase();
export const journalHasContent=entry=>Boolean(entry.body.trim()||entry.title||entry.place||entry.tags?.length||
  entry.mood||entry.favorite||entry.attachments?.length||entry.trackers?.length||entry.taskIds?.length);
const searchIndex=entry=>journalKey([entry.body,entry.title,entry.place,...(entry.tags||[]),
  ...(entry.trackers||[]).flatMap(row=>[row.name,row.value])].join('\n'));
export const journalKind=entry=>({taskNote:'Task note',daily:'Daily review',weekly:'Weekly review'}[entry.type]||'Journal entry');

export function withJournalBody(entry,body,stamp=Date.now()) {
  if(entry.body===body)return entry;
  const history=journalHistory([{at:entry.updated||entry.created,body:entry.body},...(entry.history||[])]);
  return {...entry,body,updated:Math.max(stamp,entry.updated),...(history.length?{history}:{})};
}

export class Journal {
  constructor(records, save, statusChanged) {
    this.records=records;
    this.save=save;
    this.statusChanged=statusChanged;
    this.byDay=new Map();
    this.previews=new Map();
    this.byTask=new Map();
    this.searchText=new Map();
    this.blank=new Map();
    this.defaultBlank=new Map();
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

  updatePreview(day) {
    const rows=[...(this.byDay.get(day)?.values()||[])].sort(chronological);
    const first=rows.find(entry=>entry.type==='entry'&&(entry.title||entry.body.trim()))||rows.find(entry=>entry.title||entry.body.trim());
    if(first)this.previews.set(day,first.title||first.body.trim().split(/\r?\n/,2).map(line=>line.slice(0,160)).join('\n').slice(0,200));
    else this.previews.delete(day);
    if(!rows.length)this.byDay.delete(day);
  }

  rebuild() {
    this.byDay.clear();
    this.previews.clear();
    this.byTask.clear();
    this.searchText.clear();
    for(const entry of this.records.values()){
      this.discardBlank(entry.id);
      this.index(entry);
      if(!entry.deleted)this.searchText.set(entry.id,searchIndex(entry));
    }
    for(const day of this.byDay.keys())this.updatePreview(day);
  }

  recordChanged(before,after) {
    if(before){
      this.byDay.get(before.day)?.delete(before.id);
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
      if(this.defaultBlank.get(after.day)===after.id)this.defaultBlank.delete(after.day);
      this.index(after);
    }
    if(before&&before.day!==after?.day)this.updatePreview(before.day);
    if(after)this.updatePreview(after.day);
  }

  entries(day) {
    const rows=[...(this.byDay.get(day)?.values()||[])];
    const placeholder=this.defaultBlank.get(day);
    if(rows.some(entry=>entry.type==='entry')&&placeholder&&!this.text(placeholder).trim()&&!this.title(placeholder))this.discardBlank(placeholder);
    for(const entry of this.blank.values())if(entry.day===day)rows.push(entry);
    return rows.sort(chronological);
  }

  start(day,automatic=false,fields={}) {
    const row=makeJournal(day,fields);
    this.blank.set(row.id,row);
    if(automatic)this.defaultBlank.set(day,row.id);
    return row;
  }

  discardBlank(id) {
    if(this.pending.has(id))return false;
    const entry=this.blank.get(id);
    if(entry&&this.defaultBlank.get(entry.day)===id)this.defaultBlank.delete(entry.day);
    return this.blank.delete(id);
  }

  text(id) {
    return this.pending.get(id)?.body??this.records.get(id)?.body??this.blank.get(id)?.body??'';
  }

  title(id) {
    return this.pending.get(id)?.title??this.records.get(id)?.title??this.blank.get(id)?.title??'';
  }

  status(id) {
    const pending=this.pending.get(id);
    if(pending?.failed)return 'failed';
    if(pending)return 'saving';
    return this.records.has(id)?'saved':'empty';
  }

  hasUnsaved(day) {
    return [...this.pending.values()].some(item=>!day||item.entry.day===day);
  }

  input(id,body,title=this.title(id)) {
    const entry=this.records.get(id)||this.blank.get(id);
    if(!entry||entry.deleted||body.length>MAX_JOURNAL_BODY)return false;
    if(!this.records.has(id)&&!this.pending.has(id)&&!body.trim()&&!title.trim()){
      this.blank.set(id,{...entry,body});
      return true;
    }
    const current=this.pending.get(id)||{entry};
    clearTimeout(current.timer);
    current.body=body;
    current.title=title;
    current.failed=false;
    current.timer=setTimeout(()=>void this.flush(id),800);
    this.pending.set(id,current);
    this.statusChanged(id);
    return true;
  }

  flush(id,retry=false) {
    const current=this.pending.get(id);
    if(!current||(current.failed&&!retry))return Promise.resolve(!current);
    clearTimeout(current.timer);
    if(current.promise){
      current.again=true;
      return current.promise.then(ok=>ok&&this.pending.has(id)?this.flush(id):ok);
    }
    current.failed=false;
    current.again=false;
    const run=async()=>{
      const saved=this.records.get(id), body=current.body, promptTitle=current.title, title=promptTitle.trim().slice(0,160);
      try{
        if(saved?.deleted)throw new Error('Entry is in Trash.');
        if(saved?(saved.body!==body||(saved.title||'')!==title):Boolean(body.trim()||title)){
          const stamp=Math.max(Date.now(),saved?.updated||0);
          const next=saved?withJournalBody(saved,body,stamp):{...current.entry,body,created:stamp};
          await this.save({...next,...(title||saved?.title?{title}:{}),updated:stamp});
        }else if(!saved){
          this.blank.set(id,{...current.entry,body});
        }
        if(current.body===body&&current.title===promptTitle){
          clearTimeout(current.timer);
          this.pending.delete(id);
        }
        return true;
      }catch{
        current.failed=true;
        return false;
      }finally{
        current.promise=null;
        this.statusChanged(id);
        if(current.again&&this.pending.has(id)&&!current.failed)void this.flush(id);
      }
    };
    current.promise=this.enqueue(run);
    this.statusChanged(id);
    return current.promise;
  }

  async flushAll() {
    await Promise.all([...this.pending.keys()].map(id=>this.flush(id)));
    return !this.hasUnsaved();
  }
}
