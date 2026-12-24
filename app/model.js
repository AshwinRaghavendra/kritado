import {captureZone,readZone,completionDay,completionFields} from './record-time.js';
import { scheduleSnapshot, taskDetails, listDetails, listExtras, settingsDetails, listTemplate, limitTaskHistory, journalDetails, currentRecord, bookRecord, legacyChapterFields, MAX_BOOK_ENTRIES, JOURNAL_TYPES, MAX_JOURNAL_BODY, boundedText } from './phase1.js';

export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// Local assistant grants used a single ID before multiple selection. An
// explicitly cleared selection must never fall back to an older permission.
export function selectedIds(grant,field){
  const ids=Object.hasOwn(grant,field+'s')?grant[field+'s']:[grant[field]];
  if(!Array.isArray(ids))return [];
  return [...new Set(ids.filter(key))];
}
export const COLORS = Object.freeze({indigo:'Blue', royal:'Royal blue', ochre:'Gold', ocean:'Ocean', plum:'Plum', brick:'Brick', slate:'Slate'});
export const DEFAULT_LIST_COLOR = 'indigo';
export const normalizeListColor = color => Object.hasOwn(COLORS,color) ? color : DEFAULT_LIST_COLOR;
// Full workspaces have a separate budget from selected-item exports.
export const MAX_BACKUP = 256 * 1024 * 1024;
export const MAX_BACKUP_FILE = 128 * 1024 * 1024;
// Inline storage and legacy JSON only. Larger originals use the native part store.
export const MAX_FILE = 5 * 1024 * 1024;
// Saved attachments use Base64 inside a portable workspace backup.
export const MAX_BACKUP_BASE64 = 96 * 1024 * 1024;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const momentPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const idPattern = /^[A-Za-z0-9:_-]{1,100}$/;

export function dayKey(date = new Date()) {
  if (!Number.isFinite(date.valueOf())) return '';
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((x, i) => String(x).padStart(i ? 2 : 4, '0')).join('-');
}

export function dateOf(key) {
  const [y, m, d] = key.split('-').map(Number);
  const date = new Date(2000, 0, 1, 12);
  date.setFullYear(y,m-1,d);
  return date;
}

export function shiftDay(key, count) {
  const date = dateOf(key);
  date.setDate(date.getDate() + count);
  return dayKey(date);
}

export function shiftMonth(key, count, anchor = dateOf(key).getDate()) {
  const date = dateOf(key);
  date.setDate(1);
  date.setMonth(date.getMonth() + count);
  const end = new Date(date);
  end.setMonth(date.getMonth()+1,0);
  const last = end.getDate();
  date.setDate(Math.min(anchor, last));
  return dayKey(date);
}

export function weekStart(key,firstDay=1) {
  return shiftDay(key, -((dateOf(key).getDay() + 7 - firstDay) % 7));
}

export function daysBetween(a, b) {
  return Math.round((dateOf(b) - dateOf(a)) / 86400000);
}

export function validDay(value) {
  return typeof value === 'string' && datePattern.test(value) && !value.startsWith('0000-') && dayKey(dateOf(value)) === value;
}

const dateText = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
export const showDate = key => dateText.format(dateOf(key));
const uid = () => crypto.randomUUID();

function taskRecord(title, fields) {
  return {
    id: fields.id??uid(), title, listId: '', notes: '', steps: [], tags: [], attachments: [],
    planned: '', due: '', reminder: '', priority: false, repeat: 'none', interval: 1,
    repeatFrom: 'schedule', anchor: 0, series: '', occurrence: 0, seed: '',
    created: fields.created??Date.now(), completed: 0, deleted: 0, nextId: '', ...fields
  };
}

export function makeTask(title, fields = {}) {
  const created=fields.created??Date.now();
  return taskRecord(title,{...taskDetails(fields),...currentRecord('task',fields),created,createdZone:captureZone(created)});
}

export function sameValue(a,b) {
  if(a===b)return true;
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length&&keys.every(key=>Object.hasOwn(b,key)&&sameValue(a[key],b[key]));
}

// Undo only if the fields written by this action still have their saved values.
export function undoTaskChange(before,after,current) {
  if(!current)return null;
  const changed=[...new Set([...Object.keys(before),...Object.keys(after)])].filter(key=>!sameValue(before[key],after[key]));
  if(changed.some(key=>!sameValue(after[key],current[key])))return null;
  const restored={...current};
  for(const key of changed){
    if(Object.hasOwn(before,key))restored[key]=before[key];
    else delete restored[key];
  }
  return restored;
}

// Evaluate once per undo, against the latest records. Restorable entries
// and children still count as links even while they are in Trash.
export function occurrenceLinks(tasks,journals) {
  const linked=new Set();
  for(const task of tasks.values())if(task.parentId)linked.add(task.parentId);
  for(const entry of journals.values())for(const id of entry.taskIds||[])linked.add(id);
  return linked;
}

// Earlier workspace formats omit empty optional fields, and native stores may reorder keys.
export function disposableOccurrence(expected,tasks,journals,links) {
  const current=tasks.get(expected.id);
  const defaults={dailySelection:'',calendarStart:null,calendarAlarms:null,completedLocal:null};
  if(!current||!sameValue({...defaults,...current},{...defaults,...expected}))return false;
  return !(links||occurrenceLinks(tasks,journals)).has(current.id);
}

export function localMomentAt(instant){
  const date=new Date(instant);
  return dayKey(date)+'T'+date.toTimeString().slice(0,5);
}

// Imported instants are projected only for display. Unbound times stay local.
export function localPlan(task){
  const source=task.calendarStart;
  let display=task;
  if(source&&source.local===task.planned+'T'+task.plannedTime){
    const local=localMomentAt(source.instant);
    if(local!==source.local)display={...task,planned:local.slice(0,10),plannedTime:local.slice(11)};
  }
  if(!task.calendarAlarms?.length)return display;
  const project=time=>{
    const alarm=task.calendarAlarms.find(item=>item.local===time);
    return alarm?localMomentAt(alarm.instant):time;
  };
  return {...display,reminder:project(task.reminder),extraReminders:(task.extraReminders||[]).map(project)};
}

export function makeJournal(day, fields = {}) {
  if(!validDay(day))throw new Error('Choose a valid journal date.');
  if(typeof fields.body==='string'&&fields.body.length>MAX_JOURNAL_BODY)throw new Error('Journal writing exceeds the entry length limit.');
  const clock=Date.now();
  return {id:fields.id||'j:'+uid(),...journalDetails({created:clock,updated:clock,
    createdZone:captureZone(fields.created??clock),...fields,day})};
}

const captureDate = /(?:^|\s)(tomorrow|today|next week|\d{4}-\d{2}-\d{2})(\s+at\s+(\d{1,2})(?::([0-5]\d))?\s*(am|pm)?)?\s*$/i;

function recognizeDate(text,today) {
  const match=captureDate.exec(text);
  if(!match||!text.slice(0,match.index).trim())return [];
  const token=match[1].toLowerCase();
  const date=({today,tomorrow:shiftDay(today,1),'next week':shiftDay(today,7)})[token]||token;
  if(!validDay(date))return [];
  const start=match.index+match[0].search(/\S/), end=start+match[1].length;
  const fields=[{kind:'planned',start,end,value:date}];
  if(match[3]){
    let hour=Number(match[3]);
    const meridian=match[5]?.toLowerCase();
    if(meridian&&hour>=1&&hour<=12)hour=hour%12+(meridian==='pm'?12:0);
    else if(hour>23||meridian||(hour>=1&&hour<=12&&!match[4]))return [];
    const time=end+match[2].search(/\S/);
    fields.push({kind:'reminder',start:time,end:end+match[2].trimEnd().length,
      value:date+'T'+String(hour).padStart(2,'0')+':'+(match[4]||'00')});
  }
  return fields;
}

export function quickCapture(text,lists=[],literalFields=[],today=dayKey(),allowSchedule=true) {
  const fields=[];
  if(!text.trim()||/[\r\n]/.test(text.trim()))return {title:text.trim(),fields,tags:[]};
  const token=/(?:^|\s)(@(?:"[^"\r\n]+"|[\p{L}\p{N}_-][\p{L}\p{M}\p{N}_-]*)|#[\p{L}\p{N}_-][\p{L}\p{M}\p{N}_-]*)(?=\s|$)/gu;
  const nameKey=value=>value.normalize('NFC').toLowerCase();
  const listNames=new Map();
  for(const list of lists) {
    const name=nameKey(list.name);
    listNames.set(name,listNames.has(name)?null:list.id);
  }
  let hasList=false, tagCount=0;
  for(const match of text.matchAll(token)) {
    const source=match[1], end=match.index+match[0].length, start=end-source.length;
    if(source.startsWith('#')) {
      const value=source.slice(1).normalize('NFC');
      if(tagCount<30&&value.length<=50){fields.push({kind:'tag',value,start,end});tagCount++;}
    } else if(!hasList) {
      const id=listNames.get(nameKey(source.slice(1).replace(/^"|"$/g,'')));
      if(id){fields.push({kind:'list',value:id,start,end});hasList=true;}
    }
  }
  let masked=fields.reduce((s,f)=>s.slice(0,f.start)+' '.repeat(f.end-f.start)+s.slice(f.end),text);
  // Accept a trailing repeat phrase, optionally followed by a recognized date and time.
  const repeatPhrase=/\s+(every (?:day|weekday|week|month|year)|daily|weekly|monthly|yearly)(?=\s|$)/ig;
  const frequencies={day:'daily',weekday:'weekdays',week:'weekly',month:'monthly',year:'yearly'};
  for(const match of masked.matchAll(repeatPhrase)){
    const end=match.index+match[0].length, tail=masked.slice(end);
    if(!masked.slice(0,match.index).trim())continue;
    if(tail.trim() && recognizeDate('x '+tail.trim(),today)[0]?.start!==2)continue;
    const phrase=match[1].toLowerCase(), start=end-match[1].length;
    fields.push({kind:'repeat',value:frequencies[phrase.slice(6)]||phrase,start,end});
    masked=masked.slice(0,start)+' '.repeat(end-start)+masked.slice(end);
    break;
  }
  for(const field of recognizeDate(masked,today)) {
    if(!fields.some(other=>other.start<field.end&&field.start<other.end))fields.push(field);
  }
  fields.sort((a,b)=>a.start-b.start);
  const literals=new Set(literalFields);
  let cursor=0, title='';
  const attributes={tags:[]};
  for(const field of fields) {
    field.source=text.slice(field.start,field.end);
    field.key=[field.kind,field.start,field.source].join(':');
    field.literal=literals.has(field.key)||(!allowSchedule&&['planned','reminder','repeat'].includes(field.kind));
    if(field.literal)continue;
    title+=text.slice(cursor,field.start);cursor=field.end;
    if(field.kind==='tag'){if(!attributes.tags.includes(field.value))attributes.tags.push(field.value);}
    else attributes[field.kind]=field.value;
  }
  title=(title+text.slice(cursor)).replace(/\s{2,}/g,' ').trim();
  return title?{title,fields,...attributes}:{title:text.trim(),fields:[],tags:[]};
}

function advance(key, task, anchor) {
  if (task.repeat === 'weekly' && task.repeatDays?.length) {
    const weekday = (dateOf(key).getDay() + 6) % 7 + 1;
    const days = [...task.repeatDays].sort((a,b) => a - b);
    const later = days.find(day => day > weekday);
    return shiftDay(key, later ? later - weekday : 7 * task.interval - weekday + days[0]);
  }
  switch (task.repeat) {
    case 'daily': return shiftDay(key, task.interval);
    case 'weekly': return shiftDay(key, 7 * task.interval);
    case 'monthly': return shiftMonth(key, task.interval, anchor);
    case 'yearly': return shiftMonth(key, 12 * task.interval, anchor);
    case 'weekdays': {
      let result = key;
      for (let i = 0; i < task.interval; i++) {
        do { result = shiftDay(result, 1); } while ([0, 6].includes(dateOf(result).getDay()));
      }
      return result;
    }
    default: return '';
  }
}

function recurrenceBase(task,today) {
  const schedule=task.occurrenceSchedule||task;
  return schedule.due||schedule.planned||schedule.reminder?.slice(0,10)||task.seed||today;
}

function nextRepeatDate(task, from, today, anchor, occurrence, budget) {
  if (task.repeat === 'none' || task.repeatPaused || (task.repeatCount && occurrence >= task.repeatCount)) return '';
  let seed = advance(from, task, anchor);
  if (task.missed === 'next' && task.repeatFrom !== 'completion' && seed && seed < today) {
    // Fast-forward stale daily schedules without allocating their missed tasks.
    if (task.repeat === 'daily') {
      const skip = Math.ceil(daysBetween(seed, today) / task.interval) * task.interval;
      seed = shiftDay(seed, skip);
    } else {
      for (let i=0;seed&&seed<today&&i<40000;i++){
        if(budget&&budget.remaining--<=0)return '';
        seed=advance(seed,task,anchor);
      }
    }
  }
  return validDay(seed) && (!task.repeatUntil || seed<=task.repeatUntil) &&
    (task.series || task.id).length+String(occurrence).length+1<=100 ? seed : '';
}

export function nextOccurrence(task, today = dayKey()) {
  const base = recurrenceBase(task,today);
  const from = task.repeatFrom === 'completion' ? today : base;
  const anchor = task.repeatFrom === 'completion' ? dateOf(from).getDate() : (task.anchor || dateOf(base).getDate());
  const seed = nextRepeatDate(task,from,today,anchor,task.occurrence+1);
  if(!seed)return null;
  const days = daysBetween(base, seed);
  const schedule = task.occurrenceSchedule || task;
  const series = task.series || task.id;
  return makeTask(task.title, {
    ...task, ...(task.checkBack!==undefined?{checkBack:''}:{}), id: series + ':' + (task.occurrence + 1), series, seed, anchor,
    occurrence: task.occurrence + 1, completed: 0, completedLocal:null, deleted: 0, skipped: 0, nextId: '', rank: 0, history: [], focusMinutes: 0,
    created: Date.now(), agendaRank:0, agendaOrderDay:'', calendarSource:'', calendarStart:null, occurrenceSchedule:null, dailySelection:'', dismissedDay:'',
    ...(task.calendarAlarms?{calendarAlarms:null}:{}),
    planned: schedule.planned ? shiftDay(schedule.planned, days) : seed,
    due: schedule.due ? shiftDay(schedule.due, days) : '',
    reminder: schedule.reminder ? shiftDay(schedule.reminder.slice(0, 10), days) + schedule.reminder.slice(10) : '',
    extraReminders: (schedule.extraReminders || []).map(date => shiftDay(date.slice(0, 10), days) + date.slice(10)),
    steps: task.steps.map(step => ({ ...step, done: false }))
  });
}

export function advanceOccurrence(task,tasks,skip=false,stamp=Date.now()){
  const candidate=nextOccurrence(task,dayKey(new Date(stamp)));
  const next=candidate&&!tasks.has(candidate.id)?{...candidate,created:stamp}:null;
  const after={...task,...completionFields(skip?0:stamp),skipped:skip?stamp:0,nextId:candidate?.id||''};
  return {after,next};
}

// One-off moves keep the schedule and alert offsets used by subsequent occurrences.
export function moveOccurrence(task, day, scope='plan', shiftAlerts=false, today=dayKey()) {
  if (!validDay(day)) throw new Error('Choose a valid date.');
  const display=localPlan(task);
  if(scope==='plan'&&display.planned===day)return task;
  // Only shifted alerts detach from the imported instants.
  task={...task,planned:display.planned,plannedTime:display.plannedTime};
  const isRepeat=task.repeat!=='none';
  const original=task.occurrenceSchedule||scheduleSnapshot(task);
  const base=scope==='plan'?(task.planned||day):(task.due||task.planned||task.reminder?.slice(0,10)||task.seed||today);
  const offset=daysBetween(base,day);
  const shifted=value=>value?shiftDay(value.slice(0,10),offset)+value.slice(10):'';
  const moved={...task,agendaRank:0,agendaOrderDay:''};
  if(scope==='plan') moved.planned=day;
  else {
    moved.planned=task.planned?shifted(task.planned):task.due?'':day;
    moved.due=shifted(task.due);
    if(shiftAlerts){
      moved.reminder=shifted(display.reminder);moved.extraReminders=(display.extraReminders||[]).map(shifted);
      delete moved.calendarAlarms;
    }
  }
  if(moved.planned!==task.planned&&task.calendarStart)delete moved.calendarStart;
  if ([moved.planned,moved.due,moved.reminder,...(moved.extraReminders||[])].some(value=>value&&!validDay(value.slice(0,10))))
    throw new Error('The new dates are outside the calendar range.');
  if(isRepeat && scope==='series'){
    moved.occurrenceSchedule=null; moved.seed=day; moved.anchor=0;
  } else if(isRepeat) {
    const basis={...task,occurrenceSchedule:original};
    const next=nextOccurrence({...basis,repeatPaused:false,missed:''},today);
    const boundary=next&&task.repeatFrom!=='completion'?next.seed:task.repeatUntil;
    if (boundary && (day>boundary || (next&&task.repeatFrom!=='completion'&&day===boundary)))
      throw new Error('Choose a date before the next occurrence'+(task.repeatUntil?' and within the repeat end date.':'.'));
    moved.occurrenceSchedule=original;
    if(!original.due&&!original.planned&&!original.reminder&&!moved.seed)moved.seed=today;
  }
  return moved;
}

// Calendar forecasts are bounded and never generate persisted occurrences.
export function repeatForecast(tasks, first, last, today=dayKey()) {
  const result=new Map(), series=new Map();
  const start=first>today?first:today, horizon=shiftDay(today,90);
  if(last>horizon)last=horizon;
  if(last<start)return result;
  for(const task of tasks) {
    if(task.deleted||task.completed||task.skipped||task.repeat==='none')continue;
    const id=task.series||task.id;
    const current=series.get(id);
    if(!current||task.occurrence>current.occurrence)series.set(id,task);
  }
  const budget={remaining:16000};
  for(const task of series.values()) {
    if(task.repeatPaused||budget.remaining<=0)continue;
    const scheduled=recurrenceBase(task,today);
    const tentative=task.repeatFrom==='completion';
    if(scheduled>last||(!tentative&&task.missed!=='next'&&daysBetween(scheduled,start)>366))continue;
    let date=scheduled;
    const anchor=task.anchor||dateOf(date).getDate();
    for(let i=1;budget.remaining>0;i++) {
      budget.remaining--;
      const base=tentative&&date<today?today:date;
      date=nextRepeatDate(task,base,today,tentative?dateOf(base).getDate():anchor,(task.occurrence||0)+i,budget);
      if(!date||date>last)break;
      if(date<start)continue;
      if(!result.has(date))result.set(date,[]);
      result.get(date).push({id:task.id,title:task.title,tentative});
    }
  }
  return result;
}

const normalize = text => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
function oneEdit(a,b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  if (a.length > b.length) [a,b] = [b,a];
  let i=0, j=0, edits=0;
  while (i<a.length && j<b.length) {
    if (a[i]===b[j]) { i++; j++; continue; }
    if (++edits>1) return false;
    if (a.length===b.length) i++;
    j++;
  }
  return edits + Number(i<a.length || j<b.length) <= 1;
}
export const hasTaskReference = query => /\p{N}/u.test(query);
export function matches(task, query, listName = '') {
  return taskMatcher(query)(task,listName);
}
// Only the search sheet reuses this cache. Workspace edits replace the row,
// and a list rename invalidates its entry even if the task stayed the same.
export function taskSearchText(){
  const cache=new WeakMap();
  let remaining=2*1024*1024;
  return (task,listName)=>{
    const hit=cache.get(task);
    if(hit?.listName===listName)return hit.text;
    const text=normalizedTask(task,listName);
    if(text.length<=remaining&&text.length<=4096){
      cache.set(task,{listName,text});
      remaining-=text.length;
    }
    return text;
  };
}
function normalizedTask(task,listName){
  return normalize([task.title, listName, task.notes, ...task.tags, ...task.steps.map(s => s.text)].join(' '));
}
export function taskMatcher(query,readText=normalizedTask) {
  const terms = normalize(query.trim()).split(/\s+/).map(value=>({value,reference:hasTaskReference(value)}));
  return (task,listName='')=>matchesTerms(readText(task,listName),terms);
}
function matchesTerms(text,terms) {
  let words, identifiers;
  return terms.every(({value:term,reference}) => {
    if(reference){
      if(!text.includes(term))return false;
      if(!/^[\p{L}\p{M}\p{N}_-]+$/u.test(term))return true;
      identifiers??=new Set(text.match(/[\p{L}\p{M}\p{N}_-]+/gu));
      return identifiers.has(term);
    }
    if(text.includes(term))return true;
    if(term.length<=3)return false;
    words??=text.split(/[^\p{L}\p{M}\p{N}]+/u);
    return words.some(word=>oneEdit(term,word));
  });
}

function string(value, length) { return typeof value === 'string' ? value.slice(0,length) : ''; }
function timestamp(value) { return Number.isSafeInteger(value) && value >= 0 && value < 253402300799000 ? value : 0; }
function key(value) { return typeof value === 'string' && idPattern.test(value) ? value : ''; }
function day(value) { return validDay(value) ? value : ''; }
function moment(value) {
  return typeof value === 'string' && momentPattern.test(value) && day(value.slice(0,10)) && Number.isFinite(Date.parse(value)) && +value.slice(11,13)<24 ? value : '';
}
const steps = values => Array.isArray(values) ? values.slice(0,200).map(step => ({ text:string(step?.text,500),done:step?.done===true })).filter(step=>step.text) : [];
const tags = values => Array.isArray(values) ? values.slice(0,30).map(tag=>string(tag,50).trim()).filter(Boolean) : [];

// Earlier builds used the app name as metadata in this timestamped envelope.
function isEarlierBackup(data) {
  return typeof data.format === 'string' && /^[a-z][a-z0-9-]{0,31}$/.test(data.format) &&
    Object.keys(data).length === 4 && typeof data.exported === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(data.exported) &&
    Number.isFinite(Date.parse(data.exported));
}

// Older readers discard unknown entry fields. Require a newer reader only
// when ignoring visibility would put a chapter in the personal timeline.
export const hasBookOnlyEntries=records=>records.some(r=>r?.kind==='journal'&&r.value?.bookOnly===true);

export function writeBackup(records,includeExportTime=true) {
  if(!Array.isArray(records)||records.length>100000)throw Error('The backup exceeds the supported record limit.');
  const data={format:'kritado',version:hasBookOnlyEntries(records)?2:1,...(includeExportTime?{exported:new Date().toISOString()}:{}),records};
  function* parts(){
    const header={format:data.format,version:data.version,...(data.exported?{exported:data.exported}:{})};
    yield JSON.stringify(header).slice(0,-1)+',"records":[';
    for(const [i,record] of records.entries()){
      if(i)yield ',';
      const value=currentRecord(record?.kind,record?.value);
      yield JSON.stringify(value===record?.value?record:{...record,value})??'null';
    }
    yield ']}';
  }
  const raw=boundedText(parts(),'',MAX_BACKUP,'Workspace backups support up to 256 MiB of expanded data.');
  validateBackup(data,false);
  return raw;
}

export function readBackup(raw, individualSyncRecord=false) {
  if (typeof raw !== 'string' || raw.length > MAX_BACKUP ||
      (raw.length>Math.floor(MAX_BACKUP/3)&&new Blob([raw]).size>MAX_BACKUP)) throw new Error('The backup exceeds the supported size.');
  return validateBackup(JSON.parse(raw),individualSyncRecord);
}

// Preview builds stored membership on the journal itself. A partial sync can
// deliver the book after its entries; postpone those conversions until it arrives.
export function migrateBookReferences(records,fullBackup=false,removed=new Map()) {
  const legacy=records.filter(row=>row.kind==='journal'&&(row.value.bookId!=null||row.value.chapterOrder!=null));
  if(!legacy.length)return [];
  const books=new Map(records.filter(row=>row.kind==='book').map(row=>[row.value.id,row.value]));
  const groups=new Map(),bookWrites=[],journals=[];
  for(const {value} of legacy){
    const {bookId,chapterOrder,...entry}=value;
    if(!books.has(bookId)&&!fullBackup)continue;
    if(books.has(bookId)&&!removed.get(bookId)?.has(entry.id)){
      if(!groups.has(bookId))groups.set(bookId,[]);
      groups.get(bookId).push([entry.id,chapterOrder??0]);
    }
    journals.push({kind:'journal',value:entry});
  }
  for(const [bookId,pairs] of groups){
    const original=books.get(bookId),known=new Set();
    let volume=1,current=original,entries={...current.entries},count=Object.keys(entries).length,changed=false;
    for(let existing=original,part=1;existing;existing=books.get(bookId+':part-'+(++part))){
      for(const id of Object.keys(existing.entries||{}))known.add(id);
    }
    // A preview book had no limit on chapter count. Fill deterministic volumes
    // in its original reading order so all devices recover the same links.
    pairs.sort(([a,x],[b,y])=>x-y||(a<b?-1:a>b?1:0));
    for(const [id,rank] of pairs){
      if(known.has(id))continue;
      while(count>=MAX_BOOK_ENTRIES){
        if(changed)bookWrites.push({kind:'book',value:bookRecord({...current,entries})});
        const nextId=bookId+':part-'+(++volume), suffix=' · Part '+volume;
        current=books.get(nextId)||{id:nextId,name:original.name.slice(0,160-suffix.length)+suffix};
        entries={...current.entries}; count=Object.keys(entries).length; changed=false;
      }
      entries[id]=rank;count++;changed=true;
    }
    if(changed)bookWrites.push({kind:'book',value:bookRecord({...current,entries})});
  }
  return [...bookWrites,...journals];
}

// Reference records are emitted first. After an interrupted migration, the
// remaining legacy entries can be retried without duplicating a reference.
export function* bookMigrationBatches(rows) {
  let batch=[],size=0;
  for(const row of rows){
    const bytes=JSON.stringify(row).length*3;
    if(batch.length&&(batch.length===20||size+bytes>2*1024*1024)){
      yield batch;batch=[];size=0;
    }
    batch.push(row);size+=bytes;
  }
  if(batch.length)yield batch;
}

// Only the streaming reader can supply this map. File handles are generated on
// this device and are never accepted from imported JSON.
export function validateStagedBackup(records,stages){
  return validateBackup({format:'kritado',version:1,records},false,stages);
}
function validateBackup(data,individualSyncRecord,stages) {
  const supported=data?.format==='kritado'?(data.version===1||data.version===2):data?.version===1&&isEarlierBackup(data);
  if (!supported || !Array.isArray(data.records) || data.records.length > 100000) {
    throw new Error('Choose a Kritado workspace backup.');
  }
  const reader=backupReader(stages,individualSyncRecord);
  for(const record of data.records)reader.add(record);
  return reader.finish();
}

// Android BackupTransfer stores a four-byte length plus JSONObject UTF-8, which
// also escapes forward slashes. Check the normalized records that replacement
// will dispatch. Streamed file bytes stay on disk, only the stage token travels.
export function restoreSize(total,recordBytes){
  const next=total+recordBytes+4;
  if(recordBytes>16*1024*1024||next>MAX_BACKUP)
    throw Error('The backup exceeds the restore limit for saved records. Files in separate backup frames do not count toward it.');
  return next;
}

function restoreBudget(){
  const encoder=new TextEncoder();
  let total=0,count=0;
  return (row,streamed=false)=>{
    if(++count>100000)throw Error('The backup exceeds the supported record limit.');
    if(streamed&&row.kind==='attachment'&&!row.value.draftFile){
      const {id,name,mime,byteLength}=row.value;
      row={kind:'attachment',value:{id,name,mime,byteLength:byteLength||MAX_FILE,draftFile:'0'.repeat(36)}};
    }
    const text=JSON.stringify(row);
    let bytes=encoder.encode(text).byteLength;
    for(let i=text.indexOf('/');i>=0;i=text.indexOf('/',i+1))bytes++;
    total=restoreSize(total,bytes);
  };
}

// The streamed reader hands over one complete record at a time. Discard each
// source object after normalization and wait until EOF to resolve references.
export function backupReader(stages,individualSyncRecord=false){
  let bytes=0;
  const records=[],lookup=new Map(),measure=individualSyncRecord?null:restoreBudget();
  function normalize(record){
    const { kind, value } = record || {};
    if (!value || !key(value.id) || !['task','list','template','attachment','settings','journal','book'].includes(kind) || lookup.has(kind + '/' + value.id)) {
      throw new Error('The backup has an invalid or duplicate record.');
    }
    let clean = { id: value.id };
    if (kind === 'task') {
      const title = string(value.title,500).trim();
      if (!title) throw new Error('The backup contains a task without a title.');
      const details=taskDetails(value);
      clean = limitTaskHistory(taskRecord(title, {
        id:value.id, listId:key(value.listId), notes:string(value.notes,40000),
        steps:steps(value.steps), tags:tags(value.tags),
        attachments:Array.isArray(value.attachments) ? [...new Set(value.attachments.map(key).filter(Boolean))] : [],
        planned:day(value.planned), due:day(value.due), reminder:moment(value.reminder),
        priority:value.priority===true, repeat:['daily','weekdays','weekly','monthly','yearly'].includes(value.repeat)?value.repeat:'none',
        interval:Math.max(1,Math.min(99,Math.trunc(value.interval)||1)), repeatFrom:value.repeatFrom==='completion'?'completion':'schedule',
        anchor:Math.min(31,Math.max(0,Math.trunc(value.anchor)||0)), series:key(value.series), seed:day(value.seed),
        occurrence:Math.max(0,Math.min(10000000,Math.trunc(value.occurrence)||0)),
        created:timestamp(value.created),completed:timestamp(value.completed),deleted:timestamp(value.deleted), nextId:key(value.nextId),
        ...(typeof value.completedLocal==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}(?:Z|[+-]\d{2}:\d{2})$/.test(value.completedLocal)&&Number.isFinite(Date.parse(value.completedLocal))?{completedLocal:value.completedLocal}:{}),
        ...(value.createdZone!=null?{createdZone:readZone(value.createdZone)}:{}),
        ...details, repeatUntil:day(value.repeatUntil),
        history:details.history.map(h => ({...h, planned:day(h.planned), due:day(h.due)}))
      }));
    } else if (kind === 'journal') {
      if(!/^j:[A-Za-z0-9_-]{1,98}$/.test(value.id)||!validDay(value.day)||
        typeof value.body!=='string'||value.body.length>MAX_JOURNAL_BODY||!JOURNAL_TYPES.includes(value.type)||
        ['created','updated','deleted'].some(field=>value[field]!==timestamp(value[field]))) {
        throw new Error('The backup contains an invalid journal entry.');
      }
      Object.assign(clean,journalDetails(value),legacyChapterFields(value));
    } else if (kind === 'book') {
      clean=bookRecord(value);
    } else if (kind === 'list') {
      clean.name=string(value.name,70).trim();
      if (['all','inbox','unscheduled','completed','trash','journal','deadlines'].includes(value.id)) throw new Error('The backup contains a reserved list ID.');
      if (!clean.name) throw new Error('The backup contains a list without a name.');
      clean.color=normalizeListColor(value.color);
      clean.favorite=value.favorite===true;
      if(Number.isSafeInteger(value.railRank)&&value.railRank>0)clean.railRank=value.railRank;
      Object.assign(clean,listDetails(value),listExtras(value));
    } else if (kind === 'template') {
      clean.name=string(value.name,70).trim();
      if (!clean.name) throw new Error('The backup contains an unnamed template.');
      if(value.prompt!=null){
        if(typeof value.prompt!=='string'||!value.prompt.trim()||value.prompt.length>1500)throw Error('Invalid journal template prompts.');
        clean.prompt=value.prompt;
      }else{
        clean.title=string(value.title,500); clean.notes=string(value.notes,40000);
        clean.steps=steps(value.steps);clean.tags=tags(value.tags);
        Object.assign(clean,listTemplate(value));
      }
    } else if (kind === 'attachment') {
      clean.name=string(value.name,180).replace(/[\\/:*?"<>|\x00-\x1F]/g,'_') || 'Attachment';
      clean.mime=['image/png','image/jpeg','image/webp','application/pdf','text/plain','audio/webm'].includes(value.mime)?value.mime:'application/octet-stream';
      if(stages){
        const file=stages.get(value.id);
        if(!file||file.name!==clean.name||file.mime!==clean.mime)throw Error('Missing or invalid backup attachment.');
        return {kind,value:file};
      }
      clean.content=string(value.content,Math.ceil(MAX_FILE/3)*4);
      bytes+=clean.content.length;
      if (value.content!==clean.content || !clean.content || clean.content.length%4!==0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(clean.content) ||
          clean.content.length / 4 * 3 - (clean.content.endsWith('==') ? 2 : Number(clean.content.endsWith('='))) > MAX_FILE || bytes>MAX_BACKUP_BASE64) {
        throw new Error('The backup has an invalid attachment or exceeds the attachment limit.');
      }
    } else {
      if(value.id !== 'preferences') throw new Error('The backup has invalid settings.');
      clean.theme=['light','dark','system'].includes(value.theme)?value.theme:'system';
      clean.density=value.density==='compact'?'compact':'comfortable';
      clean.reminderPrivacy=value.reminderPrivacy===true;
      clean.defaultList=key(value.defaultList);
      Object.assign(clean,settingsDetails(value),{vacationUntil:day(value.vacationUntil)});
    }
    return {kind,value:clean};
  }
  function add(record){
    const row=normalize(record);
    measure?.(row,!!stages);
    lookup.set(row.kind+'/'+row.value.id,row.value);
    records.push(row);
  }
  return {add,finish:()=>individualSyncRecord?records:finishBackup(records,lookup,!!stages)};
}

function finishBackup(records,lookup,streamed){
  const templates=migrateJournalTemplates(records);
  for(const row of templates){
    lookup.set(row.kind+'/'+row.value.id,row.value);
    if(row.kind==='template')records.push(row);
    else records.find(record=>record.kind==='settings').value=row.value;
  }
  const chapters=migrateBookReferences(records,true);
  for(const {kind,value} of chapters){
    const original=lookup.get(kind+'/'+value.id);
    if(!original){
      records.push({kind,value});
      lookup.set(kind+'/'+value.id,value);
      continue;
    }
    delete original.bookId; delete original.chapterOrder;
    Object.assign(original,value);
  }
  for (const {kind,value} of records) {
    if (kind==='settings' && value.defaultList && !lookup.has('list/'+value.defaultList)) value.defaultList = '';
    if(kind==='book')for(const id of Object.keys(value.entries))if(!lookup.has('journal/'+id))delete value.entries[id];
    if (kind==='journal'&&[...(value.attachments||[]),...(value.history||[]).flatMap(version=>version.attachments||[])].some(id=>!lookup.has('attachment/'+id))) throw new Error('The backup is missing a journal attachment.');
    if (kind!=='task') continue;
    if (value.parentId && (value.parentId === value.id || !lookup.has('task/'+value.parentId))) value.parentId = '';
    if (!lookup.get('list/'+value.listId)?.sections.some(s=>s.id===value.section)) value.section = '';
    if (value.listId && !lookup.has('list/'+value.listId)) value.listId = '';
    if (value.attachments.some(id => !lookup.has('attachment/' + id))) throw new Error('The backup is missing an attached file.');
  }
  // Migration may add chapters or templates after the initial measurement.
  if(templates.length||chapters.length){
    const measure=restoreBudget();
    for(const row of records)measure(row,streamed);
  }
  const visited = new Set();
  for (const {kind,value} of records) {
    if (kind !== 'task' || !value.parentId) continue;
    const path = new Set();
    let cursor = value;
    while (cursor?.parentId && !visited.has(cursor.id)) {
      if (path.has(cursor.id)) throw new Error('The backup contains a cycle in its subtasks.');
      path.add(cursor.id);
      cursor = lookup.get('task/'+cursor.parentId);
    }
    for (const id of path) visited.add(id);
  }
  return records;
}

// The settings update and its extracted templates must be written together.
export function migrateJournalTemplates(records,removed=new Set()){
  const settings=records.find(row=>row.kind==='settings'&&row.value.id==='preferences')?.value;
  if(!settings?.journalTemplates?.length)return [];
  const {journalTemplates,...preferences}=settings;
  const existing=new Map(records.filter(row=>row.kind==='template').map(row=>[row.value.id,row.value]));
  const updates=[];
  for(const {id,name,body} of settingsDetails(settings).journalTemplates||[]){
    if(removed.has(id))continue;
    if(existing.has(id)){
      if(!existing.get(id).prompt)throw Error('A journal template and a task or list template share an ID.');
    }else updates.push({kind:'template',value:{id,name,prompt:body}});
  }
  return [...updates,{kind:'settings',value:preferences}];
}

export function calendarIndex(tasks, personalDates=false) {
  const index = new Map();
  function entry(key) {
    if (!index.has(key)) index.set(key, { plan:[], due:[], done:[] });
    return index.get(key);
  }
  for (const task of tasks) {
    if (task.deleted || task.skipped) continue;
    if (task.completed) entry(completionDay(task)).done.push(task);
    else {
      if(task.planned) entry(task.planned).plan.push(task);
      if(task.due) entry(task.due).due.push(task);
      if(personalDates){
        if(task.dailySelection&&task.dailySelection!==task.planned)entry(task.dailySelection).plan.push(task);
        for(const day of new Set([task.reminder,...(task.extraReminders||[])].filter(Boolean).map(value=>value.slice(0,10)))){
          const cell=entry(day);
          (cell.reminders??=[]).push(task);
        }
      }
    }
  }
  return index;
}
