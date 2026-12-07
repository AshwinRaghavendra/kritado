// Standalone planning and file import. Files contain data only.
import {readZone} from './record-time.js';
export const taskDetails = value => ({
  ...(value.checkBack!==undefined?{checkBack:dateOnly(value.checkBack)}:{}),
  plannedTime: clock(value.plannedTime), dueTime: clock(value.dueTime),
  duration: integer(value.duration, 1440), parentId: id(value.parentId),
  agendaRank: integer(value.agendaRank, 2000000000), agendaOrderDay: dateOnly(value.agendaOrderDay),
  dailySelection: dateOnly(value.dailySelection), dismissedDay: dateOnly(value.dismissedDay),
  calendarSource: typeof value.calendarSource === 'string' && /^[a-f0-9]{64}$/.test(value.calendarSource) ? value.calendarSource : '',
  ...(value.calendarStart?{calendarStart:calendarStart(value.calendarStart)}:{}),
  occurrenceSchedule: value.occurrenceSchedule && typeof value.occurrenceSchedule === 'object' ? scheduleSnapshot(value.occurrenceSchedule) : null,
  section: text(value.section, 60), rank: integer(value.rank, 2000000000),
  repeatDays: Array.isArray(value.repeatDays) ? [...new Set(value.repeatDays.filter(n => Number.isInteger(n) && n >= 1 && n <= 7))] : [],
  repeatUntil: text(value.repeatUntil, 10), repeatCount: integer(value.repeatCount, 1000000),
  repeatPaused: value.repeatPaused === true, missed: value.missed === 'next' ? 'next' : '',
  skipped: Number.isSafeInteger(value.skipped) && value.skipped > 0 && value.skipped < 253402300799000 ? value.skipped : 0,
  extraReminders: Array.isArray(value.extraReminders) ? [...new Set(value.extraReminders.filter(localMoment))].slice(0, 4) : [],
  fields: Array.isArray(value.fields) ? value.fields.slice(0, 12).map(f => ({ name: text(f?.name, 60), value: text(f?.value, 300) })).filter(f => f.name) : [],
  grocery: text(value.grocery, 60), aisle: text(value.aisle, 60),
  habit: value.habit === true, focusMinutes: integer(value.focusMinutes, 1000000),
  history: Array.isArray(value.history) ? value.history.slice(0, 6).map(h => ({
    at: Number.isSafeInteger(h?.at) && h.at > 0 && h.at < 253402300799000 ? h.at : 0,
    title: text(h?.title, 500), notes: typeof h?.notes === 'string' ? h.notes.slice(0,40000) : '',
    notesComplete: completeHistoryNotes(h), planned: text(h?.planned,10), due: text(h?.due,10),
    ...(typeof h?.plannedTime==='string'?{plannedTime:clock(h.plannedTime),duration:integer(h.duration,1440)}:{}),
    ...(typeof h?.dueTime==='string'?{dueTime:clock(h.dueTime)}:{})
  })).filter(h => h.at && h.title) : []
});

export const MAX_JOURNAL_BODY = 40000;
export const JOURNAL_TYPES = Object.freeze(['entry','taskNote','daily','weekly']);
export const validBookId = id => typeof id==='string' && /^b:[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}(?::part-[1-9][0-9]{0,3})?$/.test(id);
export const MAX_BOOK_ENTRIES=1900;
export function bookEntryRanks(entries,allowRemoved=false) {
  if(!entries||typeof entries!=='object'||Array.isArray(entries))throw Error('Invalid book contents.');
  const pairs=Object.entries(entries);
  if(pairs.length>(allowRemoved?MAX_BOOK_ENTRIES*2:MAX_BOOK_ENTRIES))throw Error('A book can contain up to '+MAX_BOOK_ENTRIES+' entries.');
  for(const [id,rank] of pairs){
    if(!/^j:[A-Za-z0-9_-]{1,98}$/.test(id)||!(allowRemoved&&rank===null)&&(!Number.isSafeInteger(rank)||rank<0))
      throw Error('Invalid book entry or order.');
  }
  return Object.fromEntries(pairs);
}
export function bookRecord(value) {
  if(!validBookId(value.id)||typeof value.name!=='string'||!value.name.trim()||value.name.length>160)
    throw new Error('Invalid journal book name or ID.');
  return {id:value.id,name:value.name.trim(),entries:bookEntryRanks(value.entries===undefined?{}:value.entries)};
}
export function legacyChapterFields(value) {
  if(value.bookId!=null&&!validBookId(value.bookId))throw Error('Invalid journal book ID.');
  if(value.chapterOrder!=null&&(!Number.isSafeInteger(value.chapterOrder)||value.chapterOrder<0))throw Error('Invalid chapter order.');
  return {
    ...(value.bookId!=null?{bookId:value.bookId}:{}),
    ...(value.chapterOrder!=null?{chapterOrder:value.chapterOrder}:{})
  };
}
export const journalDetails = value => ({
  day: dateOnly(value.day),
  type: JOURNAL_TYPES.includes(value.type)?value.type:'entry',
  body: typeof value.body==='string'?value.body:'',
  created: journalTime(value.created), updated: journalTime(value.updated), deleted: journalTime(value.deleted),
  ...(value.createdZone!=null?{createdZone:readZone(value.createdZone)}:{}),
  ...(Array.isArray(value.taskIds)?{taskIds:[...new Set(value.taskIds.slice(0,MAX_JOURNAL_TASKS).map(id).filter(Boolean))]}:{}),
  ...(Array.isArray(value.history)?{history:journalHistory(value.history)}:{}),
  ...journalMetadata(value)
});
export const MAX_JOURNAL_TASKS = 50;
export const MAX_JOURNAL_FILES = 25;

export function journalMetadata(value) {
  return {
    ...(typeof value.title==='string'?{title:text(value.title,160)}:{}),
    ...(Array.isArray(value.tags)?{tags:journalTags(value.tags)}:{}),
    ...(typeof value.formatted==='boolean'?{formatted:value.formatted}:{}),
    ...(Array.isArray(value.attachments)?{attachments:[...new Set(value.attachments.slice(0,MAX_JOURNAL_FILES).map(id).filter(Boolean))]}:{})
  };
}

// Preserve previously authored values when restoring a full workspace backup.
export function legacyJournalMetadata(value) {
  return {
    ...(typeof value.place==='string'?{place:text(value.place,100)}:{}),
    ...(Number.isInteger(value.mood)?{mood:integer(value.mood,5)}:{}),
    ...(typeof value.favorite==='boolean'?{favorite:value.favorite}:{}),
    ...(Array.isArray(value.trackers)?{trackers:value.trackers.slice(0,8).map(row=>({
      name:text(row?.name,45), value:text(row?.value,100)
    })).filter(row=>row.name&&row.value)}:{})
  };
}

export function journalTags(tags) {
  const labels=new Map();
  for(const raw of tags.slice(0,30)){
    const label=text(raw,32), key=label.normalize('NFKC').toLowerCase();
    if(label&&!labels.has(key)&&labels.size<12)labels.set(key,label);
  }
  return [...labels.values()];
}

export function journalTemplates(value) {
  if(!Array.isArray(value))return [];
  const seen=new Set();
  return value.slice(0,10).flatMap(row=>{
    const key=id(row?.id), name=text(row?.name,60), body=text(row?.body,1500);
    if(!key||!name||!body||seen.has(key))return [];
    seen.add(key);
    return [{id:key,name,body}];
  });
}

export function journalHistory(versions) {
  let remaining=80000;
  const history=[];
  for(const version of versions.slice(0,6)){
    const at=journalTime(version?.at), body=version?.body;
    if(!at||typeof body!=='string'||body.length>MAX_JOURNAL_BODY)continue;
    if(body.length>remaining)break;
    history.push({at,body,
      ...(typeof version.title==='string'?{title:text(version.title,160)}:{}),
      ...(typeof version.formatted==='boolean'?{formatted:version.formatted}:{})});
    remaining-=body.length;
  }
  return history;
}

const journalTime = value => Number.isSafeInteger(value)&&value>=0&&value<253402300799000?value:0;

export const listDetails = value => ({
  group: text(value.group, 50),
  sections: Array.isArray(value.sections) ? [...new Set(value.sections.map(x => text(x, 60)).filter(Boolean))].slice(0, 20) : [],
  sort: ['manual', 'title', 'due', 'priority', 'created', 'today'].includes(value.sort) ? value.sort : 'priority',
  grocery: value.grocery === true
});

export const localMoment = s => typeof s === 'string' && /^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d$/.test(s) &&
  Number.isFinite(Date.parse(s + ':00Z')) && new Date(s + ':00Z').toISOString().slice(0, 16) === s;
const dateOnly = value => localMoment(value + 'T00:00') ? value : '';
function calendarStart(source){
  if(!localMoment(source.local)||!Number.isSafeInteger(source.instant)||Math.abs(source.instant)>253402300799000||
    typeof source.zone!=='string'||!source.zone.length||source.zone.length>80||
    !/^[A-Za-z0-9_+-]+(?:\/[A-Za-z0-9_+-]+)*$/.test(source.zone))throw Error('Invalid imported calendar start.');
  return {instant:source.instant,local:source.local,zone:source.zone};
}
export const scheduleSnapshot = value => ({
  planned:dateOnly(value.planned), due:dateOnly(value.due),
  reminder:localMoment(value.reminder)?value.reminder:'',
  extraReminders:Array.isArray(value.extraReminders)?[...new Set(value.extraReminders.filter(localMoment))].slice(0,4):[]
});
const clock = s => typeof s === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s) ? s : '';
const text = (s, limit) => typeof s === 'string' ? s.slice(0, limit).trim() : '';
const id = s => typeof s === 'string' && /^[A-Za-z0-9:_-]{1,100}$/.test(s) ? s : '';
const integer = (n, max) => Number.isSafeInteger(n) ? Math.max(0, Math.min(n, max)) : 0;

export const APP_PALETTES = Object.freeze({indigo:'Blue', royal:'Royal Blue & Gold', clay:'Clay', plum:'Plum', graphite:'Graphite'});
export const UI_FONTS = Object.freeze({ubuntu:'Ubuntu Sans',atkinson:'Atkinson Hyperlegible Next',noto:'Noto Serif'});
export const normalizeFont = key => Object.hasOwn(UI_FONTS,key)?key:'ubuntu';
export const normalizePalette = palette => Object.hasOwn(APP_PALETTES,palette) ? palette : 'royal';

export const settingsDetails = value => ({
  smartCapture: value.smartCapture !== false, keepCaptureText: value.keepCaptureText === true,
  palette: normalizePalette(value.palette),
  calendarListColors: value.calendarListColors !== false,
  firstDay: ['mon','sun'].includes(value.firstDay)?value.firstDay:'locale',
  carry: ['show', 'hide', 'move'].includes(value.carry) ? value.carry : 'show',
  quietStart: clock(value.quietStart), quietEnd: clock(value.quietEnd), vacationUntil: text(value.vacationUntil, 10),
  fontFamily:normalizeFont(value.fontFamily), highContrast: value.highContrast === true, largeText: value.largeText === true,
  todayByList: value.todayByList === true, journalPreviews: value.journalPreviews === true,
  journalTemplates: journalTemplates(value.journalTemplates),
  home: ['tasks','journal'].includes(value.home)?value.home:'both',
  welcomeSeen: value.welcomeSeen === true,
  backupInterval: [7,30,90].includes(value.backupInterval)?value.backupInterval:0,
  backupSince: dateOnly(value.backupSince), lastBackup: dateOnly(value.lastBackup),
  backupDismissed: dateOnly(value.backupDismissed),
  filters: Array.isArray(value.filters) ? value.filters.slice(0, 20).map(f => ({
    id:id(f?.id), name:text(f?.name, 60), query:text(f?.query, 120), listId:id(f?.listId),
    status:['open', 'done', 'all', 'planned', 'suggested', 'waiting'].includes(f?.status) ? f.status : 'all', important:f?.important === true,
    ...(integer(f?.minutes,1440)?{minutes:integer(f.minutes,1440),includeUnknown:f.includeUnknown===true}:{})
  })).filter(f => f.id && f.name) : [],
  focus: value.focus && typeof value.focus === 'object' ? {
    taskId:id(value.focus.taskId), started:integer(value.focus.started, 253402300799000),
    until:integer(value.focus.until, 253402300799000), mode:value.focus.mode === 'break' ? 'break' : 'work'
  } : null
});

export function listTemplate(value) {
  if (!value.list || !Array.isArray(value.items)) return {};
  const items = value.items.slice(0, 50).map(t => ({
      key:id(t?.key||t?.id), parentKey:id(t?.parentKey||t?.parentId),
      repeat:['daily','weekdays','weekly','monthly','yearly'].includes(t?.repeat)?t.repeat:'none',
      interval:Math.max(1,integer(t?.interval,99)), repeatFrom:t?.repeatFrom==='completion'?'completion':'schedule',
      repeatDays:taskDetails(t||{}).repeatDays,
      title:text(t?.title, 500), notes:text(t?.notes, 1000), section:text(t?.section, 60),
      tags:Array.isArray(t?.tags) ? t.tags.slice(0, 12).map(tag => text(tag, 50)).filter(Boolean) : [],
      steps:Array.isArray(t?.steps) ? t.steps.slice(0, 10).map(step => ({ text:text(step?.text, 200), done:false })).filter(step => step.text) : [],
      aisle:text(t?.aisle, 60), grocery:text(t?.grocery, 60)
    })).filter(t => t.title);
  const parents = new Map();
  for (const item of items) {
    if (!item.key) continue;
    if (parents.has(item.key)) throw new Error('A list template contains duplicate task keys.');
    parents.set(item.key, {parentId:item.parentKey});
  }
  for (const item of items) {
    if (item.parentKey && !parents.has(item.parentKey)) {
      item.parentKey = '';
      if (item.key) parents.get(item.key).parentId = '';
    }
  }
  for (const item of items) {
    if (!canParent(item.key, item.parentKey, parents)) throw new Error('A list template has a parent cycle.');
  }
  return {list:listDetails(value.list), items};
}

export function readTaskFile(raw, csv) {
  if (raw.length > 2 * 1024 * 1024) throw new Error('Choose a task file under 2 MB.');
  const input = raw.replace(/^\uFEFF/, '');
  if (!csv) return input.split(/\r\n|\n|\r/).filter(line => line.trim()).slice(0, 2001).map(title => ({ title:title.trim() }));
  const rows = parseCsv(input);
  const header = rows.shift()?.map(name => name.trim().toLowerCase());
  if (!header?.some(name => name === 'title' || name === 'task')) {
    throw new Error('Use a CSV header with a Title or Task column.');
  }
  const index = (...names) => header.findIndex(name => names.includes(name));
  const fields = {
    title:index('title','task'), notes:index('notes','description'), planned:index('planned','plan'),
    due:index('due','due date','duedate'), dueTime:index('due time'), reminder:index('reminder'),
    tags:index('tags'), list:index('list','list name'), priority:index('priority','important'), completed:index('completed')
  };
  return rows.map(row => Object.fromEntries(Object.entries(fields).map(([key, index]) => {
    const value = row[index] || '';
    return [key, key === 'notes' ? value : value.trim()];
  })));
}

function parseCsv(input) {
  let field = '', row = [], rows = [], quoted = false, ended = false;
  const pushField = () => {
    if (row.length >= 100) throw new Error('The CSV has too many columns.');
    row.push(field); field = ''; ended = false;
  };
  const pushRow = () => {
    pushField();
    if (row.some(cell => cell.trim())) rows.push(row);
    if (rows.length > 2001) throw new Error('Import at most 2,000 tasks at a time.');
    row = [];
  };
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (input[i + 1] === '"') { field += '"'; i++; }
      else { quoted = false; ended = true; }
    } else if (c === ',') pushField();
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && input[i + 1] === '\n') i++;
      pushRow();
    } else if (c === '"' && !field && !ended) quoted = true;
    else if (!ended && c !== '"') field += c;
    else throw new Error('The CSV contains incorrectly quoted values.');
  }
  if (quoted) throw new Error('The CSV ends inside a quoted value.');
  if (field || row.length || ended) pushRow();
  return rows;
}

export const MAX_EXPORT_BYTES=48*1024*1024;
const exportEncoder=new TextEncoder();
export function boundedText(parts,separator='',limit=MAX_EXPORT_BYTES,message='This export is too large. Choose fewer items.'){
  const chunks=[],separatorBytes=exportEncoder.encode(separator).byteLength;
  let remaining=limit;
  for(const part of parts){
    if(chunks.length)remaining-=separatorBytes;
    if(part.length>remaining||(remaining-=exportEncoder.encode(part).byteLength)<0)
      throw Error(message);
    chunks.push(part);
  }
  return chunks.join(separator);
}

export function writeTaskCsv(rows) {
  const header=['Title','List','Notes','Planned','Due date','Due time','Reminder','Important','Tags','Completed'];
  // Spreadsheet programs can interpret fields as formulas, even inside double quotes.
  const cell=value=>{
    let text=String(value ?? '');
    if (/^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/.test(text)) text="'"+text;
    return '"'+text.replaceAll('"','""')+'"';
  };
  function* lines(){
    yield header.join(',')+'\r\n';
    for(const row of rows)yield row.map(cell).join(',')+'\r\n';
  }
  return boundedText(lines());
}

export function taskFingerprint(t) {
  return JSON.stringify([(t.title || '').normalize('NFC').trim().toLowerCase(), t.listId || '',
    t.planned || '', t.due || '', t.dueTime || '', t.reminder || '', (t.notes || '').trim()]);
}

export function reorderTask(items, id, direction) {
  const i = items.findIndex(t => t.id === id), next = i + direction;
  if (i < 0 || next < 0 || next >= items.length) return [];
  [items[i], items[next]] = [items[next], items[i]];
  return items.flatMap((t, j) => t.rank === j + 1 ? [] : [{ ...t, rank:j + 1 }]);
}

export function canParent(taskId, parentId, tasks) {
  const seen = new Set([taskId]);
  while (parentId) {
    if (seen.has(parentId) || !tasks.has(parentId)) return false;
    seen.add(parentId);
    parentId = tasks.get(parentId).parentId;
  }
  return true;
}

export function completeHistoryNotes(entry) {
  if (typeof entry?.notes !== 'string' || entry.notes.length > 40000) return false;
  if (typeof entry.notesComplete === 'boolean') return entry.notesComplete;
  return entry.notes.length < 4000; // Older builds clipped notes at 4,000 characters.
}

// Include characters that the Windows JSON serializer may escape.
const recordLength = value => JSON.stringify(value).replace(/[<>&'\u0085\u2028\u2029]/g,'\\u0000').length;
export function limitTaskHistory(task, versions=task.history || []) {
  if (!versions.length) return task;
  const history=[];
  let room=236000-recordLength({...task,history});
  for(const version of versions.slice(0,6)) {
    let entry=version, size=recordLength(entry)+1;
    if(size>room&&history.length===0) {
      entry={...version,notes:version.notes.slice(0,4000),notesComplete:false};
      size=recordLength(entry)+1;
      if(size>room) {
        entry={...entry,notes:''};
        size=recordLength(entry)+1;
      }
    }
    if(size>room)break;
    history.push(entry);room-=size;
  }
  return {...task,history};
}

export function auditEdit(previous, updated) {
  const {title, notes, planned, due} = previous;
  const schedule={plannedTime:previous.plannedTime||'',dueTime:previous.dueTime||'',duration:previous.duration||0};
  if (!['title','notes','planned','due'].some(k=>previous[k]!==updated[k]) &&
      !Object.keys(schedule).some(k=>schedule[k]!==(updated[k]??(k==='duration'?0:''))))return limitTaskHistory(updated);
  return limitTaskHistory(updated,[{at:Date.now(),title,notes,notesComplete:true,planned,due,...schedule},...(previous.history||[])]);
}

export function canPreviewImage(mime, content) {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(content) || content.length%4!==0) return false;
  const head=atob(content.slice(0,262144));
  const byte=i=>head.charCodeAt(i);
  const be16=i=>byte(i)*256+byte(i+1);
  const le16=i=>byte(i)+byte(i+1)*256;
  const le24=i=>le16(i)+byte(i+2)*65536;
  const be32=i=>be16(i)*65536+be16(i+2);
  let width=0,height=0;
  if(mime==='image/png'&&head.startsWith('\x89PNG\r\n\x1a\n')&&head.slice(12,16)==='IHDR'){
    width=be32(16);height=be32(20);
  }
  if(mime==='image/jpeg'&&head.startsWith('\xff\xd8\xff')){
    for(let i=2;i+9<head.length;){
      if(byte(i++)!==255)break;
      while(byte(i)===255)i++;
      const marker=byte(i++), length=be16(i);
      if(marker===0xda||marker===0xd9||length<2)break;
      if(marker>=0xc0&&marker<=0xcf&&![0xc4,0xc8,0xcc].includes(marker)&&length>=8){
        width=be16(i+5);height=be16(i+3);break;
      }
      i+=length;
    }
  }
  if(mime==='image/webp'&&head.startsWith('RIFF')&&head.slice(8,12)==='WEBP'){
    const kind=head.slice(12,16);
    if(kind==='VP8X') { width=le24(24)+1; height=le24(27)+1; }
    if(kind==='VP8L'&&byte(20)===47&&head.length>=25) {
      width=(le16(21)&16383)+1;
      height=((le24(22)>>>6)&16383)+1;
    }
    if(kind==='VP8 '&&head.slice(23,26)==='\x9d\x01\x2a'){ width=le16(26)&16383;height=le16(28)&16383; }
  }
  return width>0&&height>0&&width<=8192&&height<=8192&&width*height<=30000000;
}
