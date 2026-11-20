import { native, isAndroid } from './native.js';
import {
  DAYS, COLORS, MAX_FILE, MAX_BACKUP, calendarIndex, dayKey, dateOf, shiftDay, shiftMonth, weekStart,
  showDate, validDay, makeTask, quickCapture, nextOccurrence, moveOccurrence, repeatForecast, matches, readBackup, daysBetween
} from './model.js';
import { APP_PALETTES, taskDetails, listDetails, settingsDetails, listTemplate, taskLocation, localMoment, canPreviewImage, readTaskFile, writeTaskCsv, taskFingerprint, reorderTask, canParent, auditEdit, completeHistoryNotes, limitTaskHistory } from './phase1.js';
import {loadDrafts,writeDrafts,readEditor,writeEditor} from './drafts.js';

import {calendarChoices,eventDetails,calendarFile,readCalendarFile,httpsLink} from './handoff.js';

const $ = id => document.getElementById(id);
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const fmt = (date, options) => dateOf(date).toLocaleDateString(undefined, options);
const longDate = date => fmt(date, { weekday:'long',month:'long',day:'numeric',year:'numeric' });
const now = () => dayKey();
const weekDayFormat = new Intl.DateTimeFormat(undefined,{weekday:'short'});
const timeFormat = new Intl.DateTimeFormat(undefined,{hour:'numeric',minute:'2-digit'});
const locale = new Intl.Locale(Intl.DateTimeFormat().resolvedOptions().locale);
const localFirstDay = (locale.getWeekInfo?.()?.firstDay ?? locale.weekInfo?.firstDay ?? 1) % 7;
const calendarWeekStart = date => {
  const setting=preferences().firstDay;
  return weekStart(date,setting==='sun'?0:setting==='mon'?1:localFirstDay);
};
function formatClock(day,time,minutes=0) {
  if (!day||!time) return '';
  const date=new Date(day+'T'+time);
  if (!Number.isFinite(date.valueOf())) return time;
  return minutes ? timeFormat.format(date)+' – '+timeFormat.format(new Date(date.getTime()+minutes*60000)) : timeFormat.format(date);
}
const state = { date:now(), day:now(), followToday:true, mode:'day', scope:'all', rail:false, datesOpen:false, inlineDraft:'', inlineDue:'', inlineList:null, inlineLiteral:false, inlineFields:[], limit:50, busy:false, ready:false };
const data = { task:new Map(),list:new Map(),template:new Map(),attachment:new Map(),settings:new Map() };
const expandedSteps=new Set();
let draggedTask='';
let undo = null;
let toastTimer = 0;
let sheetReturn = null;
let searchTimer = 0;
let importDraft = null;
let calendarTask=null;
let fileDraft = null;
let activeFilter = null;
let focusInterval = 0;
let mediaSession = null;
let previewUrl = '';
let searchQuery = '';
const put = (kind,value) => ({kind,value});
const remove = (kind,id) => ({kind,id});
const preferences = () => ({ id:'preferences',theme:'system',density:'comfortable',defaultList:'',reminderPrivacy:false,...settingsDetails({}),...data.settings.get('preferences') });
const tasks = () => [...data.task.values()];
const listName = id => data.list.get(id)?.name || 'Inbox';
const listColor = id => {
  const color=data.list.get(id)?.color;
  return COLORS.includes(color)?color:'';
};
const listDot = color => color?'<i class="list-dot '+color+'" aria-hidden="true"></i>':'';
const counts = rows => rows.length;
const selected = (a,b) => a === b ? ' selected' : '';
const checked = value => value ? ' checked' : '';
const scopeTitle = () => ({
  all:'All tasks', inbox:'Inbox', unscheduled:'Unscheduled', completed:'Completed', trash:'Trash'
}[state.scope] || listName(state.scope));
const scopedActive = task => !task.deleted && !task.completed && !task.skipped;
const groupOf = t => t.section || '';
const manualSort = (a,b) => (a.rank || Number.MAX_SAFE_INTEGER) - (b.rank || Number.MAX_SAFE_INTEGER) || a.created - b.created || a.id.localeCompare(b.id);
const nameSort = (a,b) => a.title.localeCompare(b.title);
const deadline = t => t.due + (t.dueTime ? 'T'+t.dueTime : '');
function overdue(t) {
  const today = now();
  const time = new Date().toTimeString().slice(0,5);
  return t.due < today || (t.due === today && t.dueTime && t.dueTime < time);
}

const drafts=loadDrafts();
const inlineSaved=drafts.get('inline')?.inline;
if(inlineSaved) {
  state.inlineDraft=typeof inlineSaved.title==='string'?inlineSaved.title.slice(0,500):'';
  state.inlineDue=validDay(inlineSaved.due)?inlineSaved.due:'';
  state.inlineList=typeof inlineSaved.list==='string'?inlineSaved.list:null;
  state.inlineLiteral=inlineSaved.literal===true;
  state.inlineFields=Array.isArray(inlineSaved.fields)?inlineSaved.fields.filter(key=>typeof key==='string').slice(0,32):[];
}
let editor=null, draftTimer=0, storageWarning=false;
const pendingLaunch=[];
let dayTimer=0, carryoverDay='', missed=[], missedRefresh=0, missedDirty=true, missedLoading=false, missedRead=0, hostReady=false;
function draftButton() {
  const button=$('drafts-button');
  button.hidden=!drafts.size;
  button.textContent='Drafts'+(drafts.size>1?' ('+drafts.size+')':'');
}
function persistDrafts() {
  clearTimeout(draftTimer);
  try {writeDrafts(drafts);storageWarning=false;}
  catch {
    if(!storageWarning)notify('Could not save drafts on this device. Save edits before quitting.');
    storageWarning=true;
  }
  draftButton();
}
function storeDraft(id, draft) {
  const previous=drafts.get(id);
  if(draft)drafts.set(id,draft);
  else drafts.delete(id);
  if(draft||previous)persistDrafts();
}
function stashEditor() {
  if(!editor?.form.isConnected)return;
  const snapshot=readEditor(editor.form), encoded=JSON.stringify(snapshot);
  if(encoded===editor.last)return;
  editor.last=encoded;
  const label=(snapshot.values.title?.[0]||'').trim().slice(0,90)||editor.label;
  storeDraft(editor.key,encoded===editor.baseline?null:{label,snapshot,at:Date.now()});
}
function mountEditor(form, key, label, incoming=false) {
  const initial=readEditor(form);
  if(incoming){initial.values.title=[''];if(initial.values.sharedFile)initial.values.sharedFile=[''];}
  editor={form,key,label,baseline:JSON.stringify(initial),last:null};
  const saved=drafts.get(key)?.snapshot;
  if(saved?.values) {
    writeEditor(form,saved,updateSections);
    if(form.id==='task-form') {
      $('step-rows').innerHTML=(Array.isArray(saved.steps)?saved.steps:[]).filter(step=>typeof step?.text==='string').slice(0,200).map(stepRow).join('');
      $('custom-fields').innerHTML=(Array.isArray(saved.fields)?saved.fields:[]).filter(field=>typeof field?.name==='string').slice(0,12).map(customFieldRow).join('');
    }
    editor.last=JSON.stringify(readEditor(form));
  } else if(incoming)stashEditor();
  else editor.last=editor.baseline;
}
function finishEditor(key=editor?.key) {
  if(!key)return;
  if(editor?.key===key)editor=null;
  storeDraft(key,null);
}
function stashInline() {
  const title=state.inlineDraft, due=state.inlineDue, list=state.inlineList, literal=state.inlineLiteral, fields=state.inlineFields;
  if(title||due||list!==null) {
    const inline={title,due,list,literal,fields};
    if(JSON.stringify(drafts.get('inline')?.inline)!==JSON.stringify(inline))
      storeDraft('inline',{label:title.trim().slice(0,90)||'Inline task',inline,at:Date.now()});
  } else if(drafts.has('inline'))storeDraft('inline',null);
}
function flushDrafts() {
  clearTimeout(draftTimer);
  stashEditor();stashInline();
}
function scheduleDraftSave() {
  clearTimeout(draftTimer);draftTimer=setTimeout(flushDrafts,200);
}
function openDrafts() {
  flushDrafts();
  dialog(sheetHeader('Drafts')+'<ul class="detail-list">'+[...drafts].sort((a,b)=>b[1].at-a[1].at).map(([id,draft])=>
    '<li><span><strong>'+escape(draft.label)+'</strong></span><div class="settings-controls">'+
    '<button type="button" class="outline" data-action="open-draft" data-id="'+escape(id)+'">Open</button>'+
    '<button type="button" class="quiet danger" data-action="discard-draft" data-id="'+escape(id)+'">Discard</button></div></li>').join('')+
    '</ul>'+(drafts.size?'':'<p class="hint">No drafts.</p>'),'sheet-title');
}
function openDraft(key) {
  if(!drafts.has(key))return;
  if(key==='inline') {
    closeSheet();state.mode='day';state.scope='all';setDate(now(),true);$('inline-title')?.focus();
  } else if(key.startsWith('task:')) {
    const id=key.slice(5);
    if(data.task.has(id))openTask(id);
    else notify('This task is no longer in the workspace.');
  } else if(key==='capture'||key.startsWith('capture:'))openCapture(false,null,key);
}

const systemDark=matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const saved=preferences();
  const fields=$('sheet').open?$('settings-form')?.elements:null;
  const mode=fields?.theme.value||saved.theme;
  const appearance=document.documentElement.dataset;
  const palette=fields?.palette.value||saved.palette;
  appearance.palette=Object.hasOwn(APP_PALETTES,palette)?palette:'indigo';
  appearance.theme=mode==='dark'||(mode==='system'&&systemDark.matches)?'dark':'light';
  appearance.density=fields?.density.value||saved.density;
  appearance.contrast=(fields?.highContrast.checked??saved.highContrast)?'high':'normal';
  appearance.text=(fields?.largeText.checked??saved.largeText)?'large':'normal';
}
systemDark.addEventListener('change',applyTheme);

function notify(message, callback) {
  clearTimeout(toastTimer);
  undo = callback || null;
  $('toast-text').textContent = message;
  $('toast-undo').hidden = !undo;
  $('toast').hidden = false;
  toastTimer = setTimeout(() => { $('toast').hidden = true; undo = null; }, callback ? 10000 : 4200);
}
function dialog(content, focus) {
  flushDrafts();editor=null;stopMedia();
  const sheet = $('sheet');
  if (!sheet.open) sheetReturn = document.activeElement;
  $('sheet-content').innerHTML = content;
  sheet.classList.toggle('task-editor', Boolean($('task-form')));
  if (!sheet.open) sheet.showModal();
  applyTheme();
  requestAnimationFrame(() => $(focus || 'sheet-title')?.focus());
}
function sheetHeader(title, eyebrow) {
  return '<header class="sheet-header"><div>'+(eyebrow?'<div class="eyebrow">'+escape(eyebrow)+'</div>':'')+
    '<h2 id="sheet-title" tabindex="-1">'+escape(title)+'</h2></div><button type="button" class="icon" data-action="close" aria-label="Close">×</button></header>';
}
function closeSheet(){
  if($('sheet').open){flushDrafts();editor=null;$('sheet').close();applyTheme();}
}
$('sheet').addEventListener('cancel', () => {flushDrafts();editor=null;});
$('sheet').addEventListener('close', () => { applyTheme();stopMedia(); clearInterval(focusInterval); focusInterval=0; if (sheetReturn?.isConnected && !sheetReturn.closest('[hidden]')) sheetReturn.focus(); });
function announceError(error) {
  const errorBox = $('form-error');
  if (errorBox) { errorBox.textContent = error.message || 'Something went wrong.'; errorBox.hidden = false; }
  else notify(error.message || 'Something went wrong.');
}
async function work(fn) {
  if (state.busy || !state.ready) return;
  state.busy = true;
  try { await fn(); }
  catch (error) { announceError(error); }
  finally {
    state.busy=false;
    for(const event of pendingLaunch.splice(0))handleLaunch(event);
    checkDay();
    if(missedDirty)refreshMissed();
  }
}

async function commit(upsert = [], drop = []) {
  upsert=upsert.map(row=>row.kind==='task'?put('task',limitTaskHistory(row.value)):row);
  const affected = new Set([...upsert.filter(r=>r.kind==='task').map(r=>r.value.id),...drop.filter(r=>r.kind==='task').map(r=>r.id)]);
  const checks = isAndroid ? [...affected].map(id=>data.task.get(id)).filter(Boolean)
    .map(({id,completed,deleted,skipped})=>({id,completed,deleted,skipped:skipped||0})) : [];
  try { await native('commit', { upsert, drop, checks }); }
  catch (error) {
    if (error.message.startsWith('This task changed outside')) await reload();
    throw error;
  }
  if(upsert.some(r=>r.kind==='task'&&(r.value.reminder||r.value.extraReminders?.length||missed.some(item=>item.id===r.value.id)))||drop.some(r=>r.kind==='task'))missedDirty=true;
  for (const {kind,id} of drop) data[kind].delete(id);
  for (const {kind,value} of upsert) {
    if (kind === 'attachment') {
      const {content,incoming,...meta} = value;
      data.attachment.set(value.id,meta);
    } else data[kind].set(value.id,value);
  }
  render();
}

function filterTasks(all) {
  switch (state.scope) {
    case 'all': return all;
    case 'inbox': return all.filter(t => !t.listId);
    case 'unscheduled': return all.filter(t => !t.planned && !t.due);
    case 'completed': return all.filter(t => !!t.completed);
    case 'trash': return all.filter(t => !!t.deleted);
    default: return all.filter(t => t.listId === state.scope);
  }
}
function scopeButton(id,label,mark,count,extra='') {
  return '<button class="scope '+(state.scope===id?'active':'')+'" aria-pressed="'+(state.scope===id)+'" data-action="scope" data-id="'+escape(id)+'">'+
    '<span class="scope-mark '+extra+'" aria-hidden="true">'+mark+'</span><span>'+escape(label)+'</span>'+(count==null?'':'<small>'+count+'</small>')+'</button>';
}
function renderRail(all) {
  const active = all.filter(scopedActive);
  const tally = new Map();
  for (const t of active) tally.set(t.listId, (tally.get(t.listId) || 0) + 1);
  const grouped = new Map();
  const noDate = active.filter(t => !t.planned && !t.due).length;
  const lists = [...data.list.values()].sort((a,b) => Number(b.favorite) - Number(a.favorite) || a.name.localeCompare(b.name));
  for (const l of lists) {
    const group = l.group || 'My lists';
    if (!grouped.has(group)) grouped.set(group,[]);
    grouped.get(group).push(l);
  }
  const isToday = state.scope === 'all' && state.mode === 'day';
  const isCalendar = state.mode !== 'day' && state.scope === 'all';
  $('rail-contents').innerHTML = '<div class="rail-section">' +
    '<button class="scope' + (isToday?' active':'') + '" data-action="workspace-today" aria-pressed="' + isToday + '"><span class="ui-icon icon-today" aria-hidden="true"></span><span>Today</span></button>' +
    '<button class="scope' + (isCalendar?' active':'') + '" data-action="open-calendar" aria-pressed="' + isCalendar + '"><span class="ui-icon icon-calendar" aria-hidden="true"></span><span>Calendar</span></button>' +
    scopeButton('inbox','Inbox','',tally.get('') || null,'ui-icon icon-inbox') +
    scopeButton('unscheduled','Unscheduled','',noDate || null,'ui-icon icon-circle') +
    scopeButton('completed','Completed','',null,'ui-icon icon-done') +
    scopeButton('trash','Trash','',null,'ui-icon icon-trash') + '</div>' +
    '<div class="rail-section"><div class="rail-label rail-label-flex">Lists<button class="mini-icon" data-action="list-new" aria-label="New list"><span class="ui-icon icon-plus" aria-hidden="true"></span></button></div>' +
    [...grouped].map(([name,items]) => (name === 'My lists' ? '' : '<div class="list-group-label">'+escape(name)+'</div>') +
      items.map(l => scopeButton(l.id,l.name,'',tally.get(l.id) || null,'list-dot '+listColor(l.id))).join('')).join('') + '</div>' +
    (preferences().filters.length ? '<div class="rail-section"><div class="rail-label">Saved filters</div>'+preferences().filters.map(f =>
      '<button class="scope" data-action="apply-filter" data-id="'+escape(f.id)+'"><span class="ui-icon icon-search" aria-hidden="true"></span><span>'+escape(f.name)+'</span></button>').join('')+'</div>' : '');
  $('rail').classList.toggle('open', state.rail);
  $('rail-scrim').hidden = !state.rail;
  document.querySelector('.mobile-nav [data-action=workspace-today]').setAttribute('aria-pressed', isToday);
  document.querySelector('.mobile-nav [data-action=open-calendar]').setAttribute('aria-pressed', isCalendar);
  document.querySelector('.mobile-nav [data-action=toggle-rail]').setAttribute('aria-expanded', state.rail);
}
function rangeLabel() {
  if (state.mode==='month') return fmt(state.date,{month:'long',year:'numeric'});
  if (state.mode==='week') {
    const start=calendarWeekStart(state.date), end=shiftDay(start,6);
    return showDate(start)+' – '+showDate(end);
  }
  return fmt(state.date,{ month:'long',day:'numeric' });
}
function renderHeading() {
  const today = state.date === now();
  const title = state.scope !== 'all' ? scopeTitle() : state.mode === 'day'
    ? (today ? 'Today' : fmt(state.date, { weekday:'long' })) : rangeLabel();
  const dateLine = state.scope === 'all' && state.mode === 'day'
    ? fmt(state.date, today ? { weekday:'long', month:'long', day:'numeric' } : { month:'long', day:'numeric', year:'numeric' })
    : data.list.has(state.scope) && state.mode !== 'day' ? rangeLabel() : '';
  const dateToolbar = state.scope === 'all' || data.list.has(state.scope);
  const titleDot=listDot(listColor(state.scope));
  $('calendar-heading').innerHTML = '<div class="heading-main"><h1>'+titleDot+escape(title)+'</h1>'+
    (dateLine ? '<p class="heading-date">' + escape(dateLine) + '</p>' : '') + '</div>' +
    (dateToolbar ? '<div class="calendar-tools"><div class="segmented" aria-label="Calendar mode">' +
      ['day','week','month'].map(m => '<button data-action="mode" data-id="' + m + '" aria-pressed="' + (state.mode===m) + '">' + m[0].toUpperCase() + m.slice(1) + '</button>').join('') +
      '</div>' + (state.scope !== 'all' && state.mode === 'day' ? '' : '<div class="date-controls">' +
      (state.mode === 'day' ? '<button class="icon" data-action="toggle-dates" aria-label="Show date strip" aria-pressed="' + state.datesOpen + '"><span class="ui-icon icon-calendar" aria-hidden="true"></span></button>' : '') +
      '<button class="quiet today-btn" data-action="today"' + (today && state.mode === 'day' ? ' hidden' : '') + '>Today</button>' +
      '<button class="icon" aria-label="Previous ' + state.mode + '" data-action="previous"><span class="ui-icon icon-prev" aria-hidden="true"></span></button>' +
      '<button class="icon" aria-label="Next ' + state.mode + '" data-action="next"><span class="ui-icon icon-next" aria-hidden="true"></span></button></div>') + '</div>' : '');
}
function dateButton(key,cells,forecast,month,useColors,outside=false) {
  const c=cells.get(key);
  const p=c?.plan.length||0, d=c?.due.length||0, done=c?.done.length||0;
  const selectedDay=key===state.date, current=key===now(), projected=forecast.get(key)||[];
  const planMarks=new Set();
  if(p){
    if(useColors){
      for(const task of c.plan){
        planMarks.add(listColor(task.listId));
        if(planMarks.size===3)break;
      }
    }else planMarks.add('');
  }
  const markers='<div class="date-markers" aria-hidden="true">'+[...planMarks].map(color=>'<i class="marker plan '+color+'"></i>').join('')+
    (d?'<i class="marker due"></i>':'')+(done?'<i class="marker done"></i>':'')+(projected.length?'<i class="marker repeat-marker"></i>':'')+'</div>';
  const first=c?.plan[0]||c?.due[0];
  const preview=(month||state.mode==='week')&&first
    ? '<span class="cell-preview '+(p?(useColors?listColor(first.listId):''):'due')+'">'+escape(first.title)+'</span>'
    : projected.length?'<span class="cell-preview projected">'+escape(projected[0].title)+'</span>':'';
  return '<button class="date-cell '+(month?'month-cell ':'')+(outside?'outside ':'')+(selectedDay?'chosen ':'')+(current?'current':'')+
    '" aria-label="'+escape(longDate(key)+(p?', '+p+' planned':'')+(d?', '+d+' due':'')+(done?', '+done+' completed':'')+(projected.length?', '+projected.length+' repeat previews':''))+
    '" aria-pressed="'+selectedDay+'" data-action="date" data-id="'+key+'">'+
    (month?'':'<span class="week-label">'+escape(fmt(key,{weekday:'short'}))+'</span>')+
    '<span class="date-number">'+dateOf(key).getDate()+'</span>'+markers+preview+'</button>';
}
function calendarRange() {
  const month=state.mode==='month';
  const monthFirst=state.date.slice(0,7)+'-01';
  const first=month?calendarWeekStart(monthFirst):calendarWeekStart(state.date);
  const last=month?shiftDay(calendarWeekStart(shiftDay(shiftMonth(monthFirst,1),-1)),6):shiftDay(first,6);
  return {first,last,month};
}
function renderCalendar(cells,forecast,range) {
  const showsDates = state.scope === 'all' || (state.mode !== 'day' && data.list.has(state.scope));
  $('calendar').hidden = !showsDates || (state.mode === 'day' && !state.datesOpen);
  const {first,last,month}=range, useColors=preferences().calendarListColors!==false;
  const buttons=[];
  for(let date=first;date<=last;date=shiftDay(date,1)){
    buttons.push(dateButton(date,cells,forecast,month,useColors,month&&date.slice(0,7)!==state.date.slice(0,7)));
  }
  $('calendar').innerHTML=(month?'<div class="month-weekdays">'+Array.from({length:7},(_,i)=>weekDayFormat.format(dateOf(shiftDay(first,i)))).map(d=>'<span>'+d+'</span>').join('')+'</div>':'')+
    '<div class="calendar-grid '+(month?'month-grid':'week-strip')+'">'+buttons.join('')+'</div>'+
    '<ul class="calendar-legend" aria-label="Calendar markers">'+
    [['plan','Planned'],['due','Due'],['done','Completed'],['repeat-marker','Repeat preview']].map(([marker,label])=>
      '<li><i class="marker '+marker+'" aria-hidden="true"></i>'+label+'</li>').join('')+'</ul>';
}

const sortTasks = (a,b) => Number(b.priority)-Number(a.priority) || (a.due||'9999').localeCompare(b.due||'9999') || a.created-b.created;
const planningContext = () => state.scope==='all' || (state.mode!=='day'&&data.list.has(state.scope));
const groupToday = () => state.scope==='all'&&state.date===now()&&preferences().todayByList;
const agendaRank = t => t.agendaOrderDay===t.planned&&t.agendaRank?t.agendaRank:Number.MAX_SAFE_INTEGER;
const planSort = (a,b) => (a.plannedTime||'z').localeCompare(b.plannedTime||'z') ||
  (!a.plannedTime&&!b.plannedTime?agendaRank(a)-agendaRank(b):0) || sortTasks(a,b);
function untimedPlans(t) {
  return filterTasks(tasks()).filter(x=>scopedActive(x)&&x.planned===t.planned&&!x.plannedTime&&
    (!groupToday()||x.listId===t.listId)).sort(planSort);
}
function row(t, context='') {
  const list=data.list.get(t.listId);
  const meta=[];
  if(list&&state.scope!==t.listId&&!(context==='agenda'&&groupToday())) meta.push('<span class="task-list">'+listDot(listColor(t.listId))+escape(list.name)+'</span>');
  if(t.due&&!t.completed) meta.push('<span class="'+(overdue(t)?'late':'')+'">'+(overdue(t)?'Overdue · ':'Due ')+escape(showDate(t.due)+(t.dueTime?' · '+formatClock(t.due,t.dueTime):''))+'</span>');
  if(t.plannedTime && !t.completed) meta.push('<span>'+escape(formatClock(t.planned,t.plannedTime,t.duration))+'</span>');
  else if(t.duration&&!t.completed) meta.push('<span>'+t.duration+' min</span>');
  if(t.habit&&!t.completed) meta.push('<span>Habit</span>');
  if(context==='agenda'&&groupToday()&&t.planned&&t.planned<state.date)meta.push('<span>Missed plan · '+escape(showDate(t.planned))+'</span>');
  if(t.parentId && data.task.has(t.parentId)) meta.push('<span>Subtask of '+escape(data.task.get(t.parentId).title)+'</span>');
  if(t.grocery || t.aisle) meta.push('<span>'+escape([t.grocery,t.aisle].filter(Boolean).join(' · '))+'</span>');
  if(t.planned && (!t.completed && (context==='search' || state.scope==='inbox' || (state.mode==='day' && data.list.has(state.scope))))) meta.push('<span>Plan '+escape(showDate(t.planned))+'</span>');
  if(t.steps.length&&!scopedActive(t)) meta.push('<span>'+t.steps.filter(s=>s.done).length+'/'+t.steps.length+' steps</span>');
  if(t.repeat!=='none') meta.push('<span>'+(t.repeatPaused?'Repeat paused':'Repeats')+'</span>');
  if(t.skipped) meta.push('<span>Skipped</span>');
  if(t.completed) meta.push('<span>Done '+escape(showDate(dayKey(new Date(t.completed))))+'</span>');
  if(t.tags.length) meta.push('<span>'+escape(t.tags.slice(0,2).map(tag=>'#'+tag).join(' '))+'</span>');
  const active=scopedActive(t), steps=active&&t.steps.length&&context!=='search';
  const planning=active&&context==='agenda';
  const expanded=steps&&expandedSteps.has(t.id);
  return '<article class="task-row '+(t.completed?'completed':'')+(context==='manual'?' manual':'')+'"'+
    (planning?' data-plan-row="'+escape(t.id)+'"':'')+'>'+
    '<button class="check" data-action="'+(t.deleted?'restore':t.skipped?'task':'complete')+'" data-id="'+escape(t.id)+'" aria-label="'+
    escape((t.deleted?'Restore ':t.skipped?'Open skipped task ':t.completed?'Reopen ':'Complete ')+t.title)+'"><span aria-hidden="true">'+
    (t.deleted?'↶':t.completed?'✓':'')+'</span></button>'+
    '<button class="task-body" data-action="task" data-id="'+escape(t.id)+'"><span class="task-title">'+escape(t.title)+'</span>'+
    (meta.length?'<span class="task-meta">'+meta.join('')+'</span>':'')+'</button>'+
    (context==='manual' ? '<button class="icon order" data-action="order-up" data-id="'+escape(t.id)+'" aria-label="Move '+escape(t.title)+' up">↑</button><button class="icon order" data-action="order-down" data-id="'+escape(t.id)+'" aria-label="Move '+escape(t.title)+' down">↓</button>' : '')+
    (steps?'<button class="quiet step-toggle" data-action="expand-steps" data-id="'+escape(t.id)+'" aria-pressed="'+Boolean(expanded)+
      '" aria-label="'+escape((expanded?'Hide':'Show')+' checklist for '+t.title)+'">'+t.steps.filter(step=>step.done).length+'/'+t.steps.length+'</button>':'')+
    (planning?'<button class="icon plan-handle" data-action="plan-task" data-id="'+escape(t.id)+'"'+
      (!isAndroid?' draggable="true"':'')+' aria-label="Plan '+escape(t.title)+'" title="Plan task">↕</button>':'')+
    (!t.deleted?'<button class="icon star '+(t.priority?'starred':'')+'" data-action="star" data-id="'+escape(t.id)+'" aria-label="'+
    (t.priority?'Remove importance':'Mark important')+'" aria-pressed="'+t.priority+'">'+(t.priority?'★':'☆')+'</button>':'')+'</article>'+
    (expanded?'<div class="agenda-steps" aria-label="'+escape(t.title)+' checklist">'+t.steps.map((step,i)=>
      '<button class="quiet agenda-step" data-action="toggle-step" data-id="'+escape(t.id)+':'+i+'" aria-pressed="'+step.done+
      '"><span class="agenda-step-mark" aria-hidden="true">'+(step.done?'✓':'○')+'</span>'+escape(step.text)+'</button>').join('')+'</div>':'');
}
function section(label,rows,empty,accent='',context='',color='') {
  const slice=rows.slice(0,state.limit);
  return '<div class="agenda-group"><div class="group-head">'+listDot(color)+'<h3>'+escape(label)+'</h3>'+
    (rows.length?'<span class="group-count '+accent+'">'+counts(rows)+'</span>':'')+'</div>'+
    (rows.length?slice.map(t=>row(t,context)).join(''):'<p class="group-empty">'+escape(empty)+'</p>')+
    (rows.length>slice.length?'<button class="quiet more" data-action="more">Show more</button>':'')+'</div>';
}
function defaultInlineList() {
  return data.list.has(state.scope)?state.scope:state.scope==='all'?preferences().defaultList:'';
}
function quickFieldMarkup(parsed, context) {
  return parsed.fields.map((field,i)=>{
    const name=field.kind==='planned'?'Plan · '+showDate(field.value):
      field.kind==='reminder'?'Reminder · '+formatClock(field.value.slice(0,10),field.value.slice(11)):
      field.kind==='list'?'List · '+listName(field.value):'#'+field.value;
    const action=field.literal?'Recognize ':'Keep as text: ';
    return '<button type="button" class="capture-chip" aria-pressed="'+!field.literal+'" aria-label="'+escape(action+field.source)+
      '" data-action="'+context+'-field" data-id="'+i+'">'+escape(name)+' <span aria-hidden="true">'+(field.literal?'+':'×')+'</span></button>';
  }).join('');
}
function toggleField(keys,field) {
  if(!field)return keys;
  return field.literal?keys.filter(key=>key!==field.key):[...keys.filter(key=>key!==field.key).slice(-31),field.key];
}
function refreshChips(id,markup) {
  const root=$(id), active=document.activeElement;
  if(root.contains(active)&&root.innerHTML!==markup) {
    const i=active.dataset.id;
    root.innerHTML=markup;
    root.querySelector('[data-id="'+Number(i)+'"]')?.focus({preventScroll:true});
  } else if(root.innerHTML!==markup)root.innerHTML=markup;
}

function inlinePreview(raw=state.inlineDraft) {
  const parsed=quickCapture(raw,[...data.list.values()],state.inlineFields);
  const usable=state.inlineLiteral?null:parsed;
  return {parsed,title:usable?.title||raw.trim(),
    planned:usable?.planned||(state.scope==='all'?state.date:''),
    reminder:usable?.reminder||'', due:state.inlineDue, tags:usable?.tags||[],
    listId:state.inlineList!==null&&data.list.has(state.inlineList)?state.inlineList:
      state.inlineList===null?usable?.list||defaultInlineList():''};
}
function syncInline() {
  const form=$('inline-form');
  if(!form)return;
  const {parsed,planned,reminder,listId}=inlinePreview();
  form.dataset.active=Boolean(state.inlineDraft||state.inlineDue||state.inlineList!==null);
  const list=$('inline-list'), choices=options(listId);
  if(list.dataset.choices!==choices){list.innerHTML=choices;list.dataset.choices=choices;}
  list.value=listId;
  $('inline-due').value=state.inlineDue;
  $('inline-date-preview').hidden=!parsed.fields.length;
  $('inline-date-label').textContent=parsed.fields.length?(state.inlineLiteral?'Keeping the title as typed':
    ((planned?'Plan '+showDate(planned)+' · ':'')+(reminder?'Remind at '+formatClock(reminder.slice(0,10),reminder.slice(11))+' · ':'')+parsed.title)):'';
  $('inline-smart-toggle').textContent=state.inlineLiteral?'Recognize fields':'Keep text';
  refreshChips('inline-chips',state.inlineLiteral?'':quickFieldMarkup(parsed,'inline'));
}
function resetInline() {
  Object.assign(state,{inlineDraft:'',inlineDue:'',inlineList:null,inlineLiteral:false,inlineFields:[]});
  const input=$('inline-title');if(input)input.value='';
  storeDraft('inline',null);syncInline();
}

function renderMissed() {
  const slot=$('missed-slot');
  if(!slot)return;
  const isToday=state.scope==='all'&&state.mode==='day'&&state.date===now();
  const items=isToday?missed.filter(item=>{
    const task=data.task.get(item.id);return task&&scopedActive(task);
  }):[];
  const open=slot.querySelector('details')?.open;
  slot.innerHTML=items.length?'<details class="missed-reminders"'+(open?' open':'')+'><summary>Missed reminders <small>'+items.length+'</small></summary>'+
    items.map(item=>'<div class="missed-row"><button type="button" class="task-body" data-action="task" data-id="'+escape(item.id)+'"><span class="task-title">'+escape(item.title)+
      '</span><span class="task-meta">'+escape(showDate(item.at.slice(0,10))+' · '+formatClock(item.at.slice(0,10),item.at.slice(11)))+
      (item.count>1?' · '+item.count+' reminders':'')+'</span></button><button type="button" class="quiet" data-action="dismiss-missed" data-id="'+escape(item.id)+
      '" aria-label="Dismiss missed reminders for '+escape(item.title)+'">Dismiss</button></div>').join('')+'</details>':'';
}
function refreshMissed(force=false) {
  if(force||Date.now()-missedRefresh>60000)missedDirty=true;
  if(!missedDirty||!hostReady||state.busy||missedLoading)return;
  missedDirty=false;missedLoading=true;missedRefresh=Date.now();
  const read=++missedRead;
  native('missedReminders').then(rows=>{
    if(read===missedRead){missed=rows;renderMissed();}
  }).catch(()=>{}).finally(()=>{
    missedLoading=false;
    if(missedDirty)refreshMissed();
  });
}
function renderAgenda(all, visible, cells, forecast) {
  const date=state.date, c=cells.get(date)||{plan:[],due:[],done:[]};
  const isList = data.list.has(state.scope);
  const activeView = state.scope !== 'completed' && state.scope !== 'trash';
  const dateContext = state.mode !== 'day' && (state.scope === 'all' || isList);
  const dayLabel = dateContext ? (date === now() ? 'Today' : fmt(date,{weekday:'short',month:'short',day:'numeric'})) : '';
  const context = state.scope === 'all' && date !== now() ? 'Plan for ' + showDate(date) : 'Add a task';
  const inline = activeView ? '<form id="inline-form" class="inline-capture"><div class="inline-form"><span class="ui-icon icon-plus" aria-hidden="true"></span>' +
    '<input id="inline-title" name="title" type="text" required maxlength="500" enterkeyhint="done" placeholder="' + escape(context) + '…" aria-label="Add a task" value="' + escape(state.inlineDraft) + '">' +
    
    '<button type="submit" class="primary inline-submit">Add</button></div>'+
    '<div class="inline-options"><label>Due date<input id="inline-due" name="due" type="date"></label>'+
    '<label>List<select id="inline-list" name="list"></select></label></div>'+
    '<div id="inline-date-preview" class="inline-date-preview" hidden><span id="inline-date-label" aria-live="polite"></span>'+
    '<button type="button" class="quiet" id="inline-smart-toggle" data-action="inline-smart">Keep text</button></div><div class="capture-chips" id="inline-chips"></div></form>' : '';
  const header = '<div class="agenda-header">' + (dayLabel ? '<h2>' + escape(dayLabel) + '</h2>' : '') +
    '<div class="agenda-tools">' + (state.scope==='all'&&date===now()?'<button class="quiet" data-action="group-today" aria-pressed="'+groupToday()+'">Group by list</button>':'') + (isList ? '<button class="quiet" data-action="list-edit" data-id="' + escape(state.scope) + '">Edit list</button>' : '') +
    (activeView ? '<button class="quiet batch-select" data-action="bulk">Select</button>' : '') +
    (state.scope !== 'trash' ? '<button class="quiet share-action" data-action="share" aria-label="Share tasks"><span class="ui-icon icon-share" aria-hidden="true"></span><span>Share</span></button>' : '') +
    (activeView ? '<button class="icon" data-action="add-date" aria-label="More task options"><span class="ui-icon icon-more" aria-hidden="true"></span></button>' : '') + '</div></div>';
  let content='';
  if(state.scope==='trash'){
    content=section('Recently deleted',visible.filter(t=>t.deleted).sort((a,b)=>b.deleted-a.deleted),'Deleted tasks will appear here.');
  } else if(state.scope==='completed'){
    const completed=visible.filter(t=>t.completed&&!t.deleted).sort((a,b)=>b.completed-a.completed);
    content=section('On this date',c.done,'No tasks completed on this date.')+
      (completed.some(t=>dayKey(new Date(t.completed))!==date)
        ? section('Other dates',completed.filter(t=>dayKey(new Date(t.completed))!==date),'') : '');
  } else if(state.scope==='unscheduled'){
    content=section('No date',visible.filter(scopedActive).sort(sortTasks),'No unscheduled tasks.');
  } else if(state.scope==='inbox' || (isList && state.mode==='day')){
    const completed=visible.filter(t=>t.completed&&!t.deleted).sort((a,b)=>b.completed-a.completed);
    const list = data.list.get(state.scope), sort = list?.sort;
    const order = sort === 'manual' ? manualSort : sort === 'title' ? nameSort :
      sort === 'due' ? (a,b) => (deadline(a) || 'z').localeCompare(deadline(b) || 'z') || sortTasks(a,b) : sortTasks;
    const groups = new Map([['',[]],...(list?.sections || []).map(s => [s,[]])]);
    for (const t of visible.filter(scopedActive).sort(order)) (groups.get(groupOf(t)) || groups.get('')).push(t);
    content = [...groups].filter(([name,rows]) => name || rows.length || groups.size === 1)
      .map(([name,rows]) => section(name || 'Tasks',rows,'No open tasks.','',sort === 'manual' ? 'manual' : '')).join('')+
      (completed.length?section('Completed',completed,''):'')+
      (visible.some(t=>t.skipped&&!t.deleted)?section('Skipped',visible.filter(t=>t.skipped&&!t.deleted),''):'');
  } else {
    const planIds=new Set(c.plan.map(t=>t.id));
    const attention=(date===now() ? visible.filter(t=>scopedActive(t)&&t.due&&t.due<=date) : c.due).filter(t=>!planIds.has(t.id));
    const attentionIds=new Set(attention.map(t=>t.id));
    const carry=date===now()&&preferences().carry!=='hide'?visible.filter(t=>scopedActive(t)&&t.planned&&t.planned<date&&!attentionIds.has(t.id)):[];
    const unplanned=visible.filter(t=>scopedActive(t)&&!t.planned&&!t.due);
    const planned=[...c.plan].sort(planSort), due=attention.sort(sortTasks), unfinished=carry.sort(sortTasks);
    const open=[...due,...planned,...unfinished];
    const estimates=open.filter(task=>task.duration>0);
    const mins=estimates.reduce((sum,t)=>sum+t.duration,0), remaining=open.length-estimates.length;
    const estimateLabel=[mins>=60?Math.floor(mins/60)+'h':'',mins%60?mins%60+'m':''].filter(Boolean).join(' ');
    const workload=estimates.length?'<p class="agenda-estimate">'+
      escape(estimateLabel+' estimated'+
        (remaining?' · '+remaining+' without estimates':''))+'</p>':'';
    const total=open.length+c.done.length;
    const completion=total?'<div class="agenda-completion"><span>'+c.done.length+' of '+total+' done</span>'+
      '<progress max="'+total+'" value="'+c.done.length+'" aria-label="Tasks completed for this day"></progress></div>':'';
    const summary=completion||workload?'<div class="agenda-summary">'+completion+workload+'</div>':'';
    let groups='';
    if(groupToday()&&open.length){
      const byList=new Map();
      for(const t of open.slice(0,state.limit)){
        if(!byList.has(t.listId))byList.set(t.listId,[]);
        byList.get(t.listId).push(t);
      }
      groups=[...byList].sort(([a],[b])=>listName(a).localeCompare(listName(b))).map(([id,entries])=>
        section(listName(id),entries,'','','agenda',listColor(id))).join('')+
        (open.length>state.limit?'<button class="quiet more" data-action="more">Show more</button>':'');
    } else {
      groups=(due.length?section(date===now()?'Due & overdue':'Due this day',due,'','urgent','agenda'):'')+
        section('Planned',planned,'No tasks planned for this day.','','agenda')+
        (unfinished.length?section('Unfinished plans',unfinished,'','','agenda'):'');
    }
    content=summary+groups+
      ((isList||state.scope==='inbox') ? section('No date',unplanned.sort(sortTasks),'No unscheduled tasks.'):'')+
      (c.done.length ? section('Completed',c.done.sort((a,b)=>b.completed-a.completed),''):'');
  }
  const projected=forecast.get(date)||[];
  if(projected.length)content+='<section class="agenda-group forecast" aria-label="Repeat previews"><div class="group-head"><h3>Repeat previews</h3></div>'+
    projected.slice(0,state.limit).map(task=>'<button type="button" class="quiet projection-row" data-action="task" data-id="'+escape(task.id)+'">'+
      '<span>'+escape(task.title)+'</span><small>'+(task.tentative?'Tentative · after completion':'Expected repeat')+'</small></button>').join('')+'</section>';
  if (!$('agenda-content')) $('agenda').innerHTML = '<div id="inline-slot"></div><div id="backup-slot"></div><div id="missed-slot"></div><div id="agenda-content"></div>';
  const input = $('inline-title');
  if (!activeView || !input) $('inline-slot').innerHTML = inline;
  else input.placeholder = context + '…';
  $('agenda-content').innerHTML = header + content;
  renderMissed();syncInline();
}
function render() {
  applyTheme();
  const all=tasks(), visible=filterTasks(all);
  const focus=document.activeElement?.closest('#rail, #calendar-heading, #calendar, #agenda');
  const inputFocused = document.activeElement === $('inline-title');
  const anchor=focus?document.activeElement.dataset:null;
  const cells=calendarIndex(visible), range=calendarRange();
  const forecast=state.mode==='day'?new Map():repeatForecast(visible,range.first,range.last);
  renderRail(all);renderHeading();renderCalendar(cells,forecast,range);renderAgenda(all,visible,cells,forecast);
  renderBackupDue();
  if (inputFocused) $('inline-title')?.focus({preventScroll:true});
  if (anchor?.action) {
    const equivalent=[...document.querySelectorAll('[data-action]')].find(el=>el.dataset.action===anchor.action&&el.dataset.id===anchor.id);
    if(equivalent?.getClientRects().length) equivalent.focus({preventScroll:true});
    else if (focus?.id==='agenda') $('agenda').querySelector('.task-body, #inline-title')?.focus({preventScroll:true});
  }
  if($('search-results')) renderSearch(searchQuery);
}

function options(id='') {
  return '<option value=""'+selected(id,'')+'>Inbox</option>'+[...data.list.values()].map(l=>'<option value="'+escape(l.id)+'"'+selected(id,l.id)+'>'+escape(l.name)+'</option>').join('');
}
function formError(){return '<p class="form-error" id="form-error" role="alert" hidden></p>';}
function formActions(label, extras=''){return '<footer class="form-actions">'+extras+'<button type="button" class="outline" data-action="cancel">Cancel</button><button class="primary" type="submit">'+label+'</button></footer>';}
function inferredList(title) {
  const name=title.trim().toLowerCase(); if(name.length<3)return null;
  const hits=new Map();
  for(const t of data.task.values()) if(!t.deleted&&t.listId&&t.title.toLowerCase()===name) hits.set(t.listId,(hits.get(t.listId)||0)+1);
  const id=[...hits].sort((a,b)=>b[1]-a[1])[0]?.[0]; return data.list.get(id);
}
function captureFieldKeys() {
  try {const keys=JSON.parse($('capture-dismissed').value);return Array.isArray(keys)?keys.filter(key=>typeof key==='string').slice(0,32):[];}
  catch {return [];}
}
function captureFields(title) {
  return $('capture-smart').checked?quickCapture(title,[...data.list.values()],captureFieldKeys()):
    {title:title.trim(),fields:[],tags:[]};
}
function capturePreview() {
  const title=$('capture-title').value, parsed=captureFields(title);
  const chosen=$('capture-plan').value;
  const planned=chosen||parsed.planned, reminder=parsed.reminder;
  $('capture-preview').textContent=parsed.fields.length?
    (planned?'Plan '+showDate(planned)+' · ':'')+(reminder?'Reminder '+formatClock(planned||reminder.slice(0,10),reminder.slice(11))+' · ':'')+parsed.title:'';
  $('capture-preview').hidden=!parsed.fields.length;
  refreshChips('capture-chips',quickFieldMarkup(parsed,'capture'));
  const list=title.includes('\n')||parsed.list?null:inferredList(parsed.title||title);
  $('suggest-list').hidden=!list||$('capture-list').value===list.id;
  if(list){$('suggest-list').dataset.id=list.id;$('suggest-list').textContent='Use '+list.name;}
}
function sharedDraftFile(value) {
  try{
    const file=typeof value==='string'?JSON.parse(value):value;
    if(!file||typeof file.name!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(file.id)||
        !['image/png','image/jpeg','image/webp','application/pdf'].includes(file.mime))return null;
    return {id:file.id,name:file.name.slice(0,180),mime:file.mime};
  }catch{return null;}
}
function refreshSharedDraft() {
  const slot=$('capture-file');
  if(!slot)return;
  const file=sharedDraftFile($('capture-shared').value);
  slot.hidden=!file;
  slot.innerHTML=file?'<div class="file-row"><span>'+escape(file.name)+'</span><button type="button" class="quiet" data-action="remove-capture-file">Remove</button></div>':'';
}
function discardSharedFile(file) {
  if(isAndroid&&file)void native('discardShared',{id:file.id}).catch(()=>{});
}
function discardCaptureDraft() {
  if(editor?.form.id==='capture-form')discardSharedFile(sharedDraftFile($('capture-shared')?.value));
  finishEditor();
}

function openCapture(onDate=false,draft,key='capture') {
  const list=data.list.has(state.scope)?state.scope:state.scope==='inbox'?'':preferences().defaultList;
  const templates=[...data.template.values()].filter(t=>!t.list);
  dialog(sheetHeader('New task','QUICK CAPTURE')+'<form id="capture-form">'+
    '<div class="settings-controls"><button type="button" class="quiet" data-action="dictate">Dictate offline</button>'+
    '<button type="button" class="quiet" data-action="capture-link">Paste link</button></div>'+
    '<label class="label" for="capture-title">Task</label><textarea autofocus id="capture-title" name="title" rows="2" maxlength="15000" placeholder="What needs doing?" required>'+escape(draft?.title||'')+'</textarea>'+
    '<input type="hidden" id="capture-shared" name="sharedFile" value="'+escape(draft?.file?JSON.stringify(draft.file):'')+'">'+
    '<div id="capture-file" class="capture-file" hidden></div>'+
    '<p class="hint">One task per line. Try “Call tomorrow at 9am @Work #errands”.</p>'+
    '<div class="form-grid"><label>List<select id="capture-list" name="list">'+options(list)+'</select></label>'+
    '<label>Plan for<input type="date" id="capture-plan" name="plan" value="'+(onDate?state.date:'')+'"></label></div>'+
    '<button type="button" id="suggest-list" class="quiet suggestion" data-action="suggest-list" hidden></button>'+
    '<label class="check-label"><input type="checkbox" id="capture-smart" checked> Recognize dates, lists, and tags</label><p id="capture-preview" class="preview" hidden aria-live="polite"></p><div class="capture-chips" id="capture-chips"></div><input type="hidden" id="capture-dismissed" value="[]"><input type="hidden" id="capture-list-override" value="">'+
    (templates.length?'<label>Template<select id="capture-template"><option value="">Choose a template</option>'+templates.map(t=>'<option value="'+escape(t.id)+'">'+escape(t.name)+'</option>').join('')+'</select></label>':'')+
    formError()+formActions('Add task')+'</form>','capture-title');
  mountEditor($('capture-form'),key,'New task',Boolean(draft?.title||draft?.file));
  refreshSharedDraft();capturePreview();
}
function updateSections(form, section='') {
  const select=form.elements.section;
  select.innerHTML='<option value="">No section</option>'+ (data.list.get(form.elements.list.value)?.sections || [])
    .map(name=>'<option'+selected(name,section)+'>'+escape(name)+'</option>').join('');
}
function customFieldRow(field={name:'',value:''}) {
  return '<div class="custom-field"><input aria-label="Field name" name="fieldName" maxlength="60" placeholder="Field name" value="'+escape(field.name)+'">'+
    '<input aria-label="Field value" name="fieldValue" maxlength="300" placeholder="Value" value="'+escape(field.value)+'">'+
    '<button type="button" class="icon" aria-label="Remove custom field" data-action="field-remove">×</button></div>';
}
function noteLinks(notes) {
  const urls=new Set();
  for(const found of notes.matchAll(/https:\/\/[^\s<>"']+/gi)) {
    try {
      const url=new URL(found[0].replace(/[),.:;!?]+$/,''));
      if(url.protocol==='https:'&&!url.username&&!url.password&&url.href.length<=2048)urls.add(url.href);
    } catch { /* Leave malformed links as plain text. */ }
    if(urls.size===8)break;
  }
  if(!urls.size)return '';
  return '<ul class="detail-list note-links">'+[...urls].map(url=>
    '<li><button class="quiet" type="button" data-action="open-link" data-id="'+escape(url)+'">'+escape(url)+'</button></li>').join('')+'</ul>';
}
function taskHistory(t) {
  const history=t.history || [];
  if (!history.length) return '';
  return '<details><summary>Recent edits</summary><ul class="detail-list">'+history.map((h,i)=>{
    const complete=completeHistoryNotes(h), preview=h.notes.slice(0,180)+(h.notes.length>180?'…':'');
    return '<li class="history-entry"><span><strong>'+escape(h.title)+'</strong><br>'+escape(new Date(h.at).toLocaleString())+
      (preview?'<br>'+escape(preview):'')+(!complete?'<br><small>Partial note</small>':'')+'</span>'+
      '<div class="settings-controls"><button type="button" class="outline" data-action="restore-edit" data-id="'+i+'">'+
      (complete?'Restore details':'Restore title and dates')+'</button>'+
      (h.notes?'<button type="button" class="quiet" data-action="copy-history" data-id="'+i+'">'+(complete?'Copy note':'Copy partial note')+'</button>':'')+'</div></li>';
  }).join('')+'</ul></details>';
}
function moveRank(t, direction) {
  const list=data.list.get(t?.listId);
  if (list?.sort !== 'manual') return [];
  const items=tasks().filter(other=>scopedActive(other)&&other.listId===t.listId&&groupOf(other)===groupOf(t)).sort(manualSort);
  return reorderTask(items,t.id,direction);
}
function openFilter(filter=null) {
  activeFilter=filter;
  searchQuery=filter?.query || '';
  dialog(sheetHeader('Find tasks')+'<form id="filter-form"><label>Search<input id="search-field" name="query" type="search" placeholder="Search names, notes, tags, or steps" maxlength="120" value="'+escape(searchQuery)+'"></label>'+
    '<div class="form-grid"><label>List<select name="filterList"><option value="">All lists</option><option value="inbox"'+selected(filter?.listId,'inbox')+'>Inbox</option>'+
    [...data.list.values()].map(l=>'<option value="'+escape(l.id)+'"'+selected(filter?.listId,l.id)+'>'+escape(l.name)+'</option>').join('')+'</select></label>'+
    '<label>Status<select name="filterStatus">'+[['all','All tasks'],['open','Open'],['done','Completed']].map(([id,name])=>'<option value="'+id+'"'+selected(filter?.status,id)+'>'+name+'</option>').join('')+
    '</select></label></div><label class="check-label"><input type="checkbox" name="important"'+checked(filter?.important)+'> Important only</label>'+
    '<div id="search-results" class="search-results"></div><label>Saved filter name<input name="filterName" maxlength="60" value="'+escape(filter?.name)+'" placeholder="Name this filter"></label>'+
    formError()+'<div class="form-actions">'+(filter?'<button type="button" class="quiet danger" data-action="remove-filter" data-id="'+escape(filter.id)+'">Remove filter</button>':'')+
    '<button type="submit" class="outline">Save filter</button></div></form>','search-field');
  renderSearch(searchQuery);
}
function openListTemplate() {
  const list=data.list.get(state.scope);
  const templates=[...data.template.values()].filter(t=>t.list);
  dialog(sheetHeader('List templates')+
    (list?'<button type="button" class="outline" data-action="save-list-template" data-id="'+escape(list.id)+'">Save current list as template</button>':'')+
    '<ul class="detail-list">'+templates.map(t=>'<li><strong>'+escape(t.name)+'</strong><button type="button" class="outline" data-action="use-list-template" data-id="'+escape(t.id)+'">Create list</button></li>').join('')+'</ul>'+
    '<div class="settings-controls"><button type="button" class="outline" data-action="starter-list" data-id="grocery">Grocery checklist</button>'+
    '<button type="button" class="outline" data-action="starter-list" data-id="chores">Weekly chores</button></div>'+formError(),'sheet-title');
}
async function createFromTemplate(name, template, weekly=false) {
  const id=crypto.randomUUID(), list={id,name,color:'pine',favorite:false,...template.list};
  const ids=new Map(template.items.filter(t=>t.key).map(t=>[t.key,crypto.randomUUID()]));
  const created=template.items.map(t=>{
    const {key,parentKey,...values}=t, repeat=weekly?'weekly':t.repeat||'none';
    return makeTask(t.title,{...values,id:ids.get(key)||crypto.randomUUID(),listId:id,parentId:ids.get(parentKey)||'',repeat,
      planned:repeat==='none'?'':now()});
  });
  await commit([put('list',list),...created.map(t=>put('task',t))]);
  state.scope=id;state.mode='day';state.rail=false;render();closeSheet();notify('List created');
}
async function previewTaskFile() {
  const file=await native('pick',{purpose:'tasks'});
  if (!file) return;
  const records=readTaskFile(from64(file.content),/\.csv$/i.test(file.name) || file.mime==='text/csv');
  if (records.length>2000) throw new Error('Import at most 2,000 tasks at a time.');
  const known=new Set(tasks().map(taskFingerprint)), names=new Map([...data.list.values()].map(l=>[l.name.toLowerCase(),l])), lists=new Map();
  const listKey=name=>name.slice(0,70).toLowerCase();
  let duplicates=0, invalid=0;
  const imported=[];
  for (const r of records) {
    if (!r.title || r.title.length>500 || r.notes?.length>40000 ||
        (r.planned&&!validDay(r.planned)) || (r.due&&!validDay(r.due)) ||
        (r.dueTime&&(!r.due||!localMoment(r.due+'T'+r.dueTime))) ||
        (r.reminder&&!localMoment(r.reminder))) { invalid++; continue; }
    const key=listKey(r.list || '');
    let list=names.get(key)||lists.get(key);
    const completed=r.completed&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(r.completed)?Date.parse(r.completed):0;
    if(r.completed&&!completed){invalid++;continue;}
    const t=makeTask(r.title,{listId:list?.id||'',notes:r.notes||'',planned:r.planned||'',due:r.due||'',
      dueTime:r.dueTime||'',reminder:r.reminder||'',completed:completed||0,priority:/^(yes|true|1)$/i.test(r.priority||''),
      tags:(r.tags||'').split(/[,;]/).map(x=>x.trim().slice(0,50)).filter(Boolean).slice(0,30)});
    if(key&&!list) {
      list={id:crypto.randomUUID(),name:r.list.slice(0,70),color:'pine',...listDetails({})};
      t.listId=list.id;
    }
    const signature=taskFingerprint(t);
    if(known.has(signature)){duplicates++;continue;}
    if(key&&!names.has(key)) lists.set(key,list);
    known.add(signature);imported.push(t);
  }
  fileDraft={tasks:imported,lists:[...lists.values()]};
  dialog(sheetHeader('Review task import')+'<p><strong>'+escape(file.name)+'</strong></p>'+
    '<p>'+imported.length+' new tasks · '+duplicates+' duplicates · '+invalid+' invalid rows · '+lists.size+' new lists</p>'+
    '<ul class="detail-list">'+imported.slice(0,15).map(t=>'<li>'+escape(t.title)+'</li>').join('')+'</ul>'+
    (imported.length>15?'<p class="hint">Showing the first 15 tasks.</p>':'')+
    formError()+'<div class="form-actions"><button class="outline" data-action="close">Cancel</button>'+
    (imported.length?'<button class="primary" data-action="confirm-tasks">Import tasks</button>':'')+'</div>','sheet-title');
}

async function previewCalendarImport(){
  const file=await native('pick',{purpose:'calendar'});
  if(!file)return;
  const {records,skipped}=readCalendarFile(from64(file.content));
  const ids=new Set(tasks().map(t=>t.calendarSource).filter(Boolean)), entries=[];
  let duplicates=0, partial=0;
  const encoder=new TextEncoder();
  for(const record of records){
    const digest=await crypto.subtle.digest('SHA-256',encoder.encode(record.uid));
    const key=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
    if(ids.has(key)){duplicates++;continue;}
    ids.add(key);partial+=Number(record.unsupported);
    entries.push(makeTask(record.task.title,{...record.task,calendarSource:key}));
  }
  fileDraft={tasks:entries,lists:[]};
  dialog(sheetHeader('Review calendar import')+'<p><strong>'+escape(file.name)+'</strong></p>'+
    '<p>'+entries.length+' new tasks · '+duplicates+' duplicates · '+skipped+' skipped entries</p>'+
    (partial?'<p class="hint">'+partial+' entries will import with fewer details. Some recurrence rules, alerts, and calendar fields cannot be preserved.</p>':'')+
    (skipped?'<p class="hint">Entries with unsupported dates, recurrence overrides, or missing required fields were skipped.</p>':'')+
    '<ul class="detail-list">'+entries.slice(0,15).map(t=>'<li>'+escape(t.title)+(t.planned||t.due?' · '+escape(showDate(t.planned||t.due)):'')+'</li>').join('')+'</ul>'+
    (entries.length>15?'<p class="hint">Showing the first 15 tasks.</p>':'')+
    formError()+'<div class="form-actions"><button class="outline" data-action="close">Cancel</button>'+
    (entries.length?'<button class="primary" data-action="confirm-tasks">Import tasks</button>':'')+'</div>','sheet-title');
}
function openLinkCapture(){
  dialog(sheetHeader('Paste link as task')+'<form id="link-form">'+
    '<label>HTTPS link<input name="url" type="url" id="link-url" maxlength="2048" required placeholder="https://"></label>'+
    '<label>Task title<input name="title" maxlength="500" placeholder="Defaults to the site name"></label>'+
    '<label>List<select name="list">'+options(defaultInlineList())+'</select></label>'+
    formError()+formActions('Add task')+'</form>','link-url');
}
function openCalendarHandoff(id) {
  const saved=data.task.get(id);
  if(!saved||saved.deleted)return;
  const taskForm=$('task-form');
  calendarTask=taskForm?.dataset.id===id?fieldsFromForm(taskForm,saved):saved;
  const choices=calendarChoices(calendarTask);
  dialog(sheetHeader('Add to Calendar')+
    '<form id="event-form"><label>Event title<input id="event-title" name="title" maxlength="500" required value="'+escape(calendarTask.title)+'"></label>'+
    '<label>Start from<select name="preset">'+choices.map(choice=>'<option value="'+choice.key+'">'+escape(choice.label)+'</option>').join('')+'</select></label>'+
    '<div class="form-grid"><label>Date<input name="date" type="date" required></label>'+
    '<label class="check-label"><input name="allDay" type="checkbox"> All day</label></div>'+
    '<div class="form-grid" id="event-time"><label>Start time<input name="time" type="time"></label>'+
    '<label>Duration (minutes)<input name="eventDuration" type="number" min="1" max="1440"></label></div>'+
    '<label>Alert in calendar file<select name="alert"><option value="">No alert</option><option value="0">At start</option>'+
    '<option value="5">5 minutes before</option><option value="15">15 minutes before</option>'+
    '<option value="30">30 minutes before</option><option value="60">1 hour before</option>'+
    '<option value="1440">1 day before</option></select></label>'+
    (calendarTask.notes?'<label class="check-label"><input name="notes" type="checkbox"> Include task notes</label>':'')+
    (isAndroid?'<p class="hint">Set the alert in the calendar editor if you open Calendar.</p>':'')+
    formError()+'<div class="form-actions"><button type="button" class="quiet" data-action="task" data-id="'+escape(id)+'">Back to task</button>'+
    '<button class="'+(isAndroid?'outline':'primary')+'" type="submit" value="file">Save calendar file</button>'+
    (isAndroid?'<button class="primary" type="submit" value="calendar">Open Calendar</button>':'')+'</div></form>','event-title');
  updateEventPreset();
}
function updateEventTime() {
  const form=$('event-form');
  const allDay=form.elements.allDay.checked;
  $('event-time').hidden=allDay;
  form.elements.time.disabled=allDay;form.elements.time.required=!allDay;
  form.elements.eventDuration.disabled=allDay;form.elements.eventDuration.required=!allDay;
}
function updateEventPreset() {
  const {elements}= $('event-form');
  const preset=calendarChoices(calendarTask).find(choice=>choice.key===elements.preset.value);
  if(!preset)return;
  elements.date.value=preset.date;elements.time.value=preset.time||'09:00';
  elements.eventDuration.value=preset.length;elements.allDay.checked=!preset.time;
  elements.alert.value=preset.key.startsWith('reminder')?'0':'';
  updateEventTime();
}
async function handOffEvent(form,target) {
  const input=new FormData(form);
  const event=eventDetails(calendarTask,{...Object.fromEntries(input),length:input.get('eventDuration'),allDay:input.has('allDay'),notes:input.has('notes')});
  if(isAndroid&&target==='calendar'){
    const opened=await native('calendarEvent',{title:event.title,start:event.start,end:event.end,allDay:event.allDay,notes:event.notes});
    if(opened){notify('Calendar editor opened');return;}
    notify('No calendar editor found. Save a calendar file instead.');
    return;
  }
  if(await native('export',{name:'kritado-event-'+event.date+'.ics',text:calendarFile(event)}))notify('Calendar file saved');
}

function openPlanTask(id, scope='plan') {
  const t=data.task.get(id);
  if(!t||!scopedActive(t))return;
  const base=scope==='plan'?(t.planned||state.date):(t.due||t.planned||t.reminder?.slice(0,10)||now());
  const order=scope==='plan'&&t.planned===state.date&&!t.plannedTime?untimedPlans(t):[];
  const index=order.findIndex(x=>x.id===id);
  const repeat=scope!=='plan'&&t.repeat!=='none';
  dialog(sheetHeader(scope==='plan'?'Plan task':'Reschedule repeat')+
    '<p class="plan-title">'+escape(t.title)+'</p><form id="plan-form" data-id="'+escape(id)+'">'+
    '<label>'+ (scope==='plan'?'Plan for':'New date')+'<input name="day" type="date" value="'+escape(base)+'" required></label>'+
    (repeat?'<label>Apply to<select name="scope"><option value="this">This occurrence</option><option value="series">This and future occurrences</option></select></label>'+
      '<label class="check-label"><input type="checkbox" name="shiftAlerts"> Move reminders by the same number of days</label>':
      '<p class="hint">Your deadline and reminders keep their current dates.</p>')+
    (index>=0&&order.length>1?'<div class="settings-controls"><button class="outline" type="button" data-action="plan-up" data-id="'+escape(id)+'"'+(index===0?' disabled':'')+'>Move up</button>'+
      '<button class="outline" type="button" data-action="plan-down" data-id="'+escape(id)+'"'+(index===order.length-1?' disabled':'')+'>Move down</button></div>':'')+
    (repeat?'<p class="hint" id="plan-preview" aria-live="polite"></p>':'')+
    formError()+formActions(scope==='plan'?'Save plan':'Reschedule')+'</form>','sheet-title');
  previewPlan();
}
function previewPlan(){
  const target=$('plan-preview'), form=$('plan-form');
  if(!target||!form)return;
  const p=new FormData(form), t=data.task.get(form.dataset.id);
  if(!p.get('day')||!t){target.textContent='';return;}
  try{
    const moved=moveOccurrence(t,p.get('day'),p.get('scope'),p.has('shiftAlerts'));
    const next=nextOccurrence(moved);
    const alerts=[moved.reminder,...(moved.extraReminders||[])].filter(Boolean);
    target.textContent=(next?'Next occurrence: '+showDate(next.seed)+'. ':'')+
      (alerts.length?'Reminders: '+alerts.map(at=>showDate(at.slice(0,10))+' '+formatClock(at.slice(0,10),at.slice(11))).join(', ')+'.':'');
  }catch(error){target.textContent=error.message;}
}
async function arrangeTask(id,targetId,after) {
  const task=data.task.get(id), target=data.task.get(targetId);
  if(!task||!target||task.id===target.id||task.planned!==state.date||task.plannedTime||!scopedActive(task))return;
  const before=untimedPlans(task);
  if(!before.some(t=>t.id===targetId))return;
  const ordered=before.filter(t=>t.id!==id);
  ordered.splice(ordered.findIndex(t=>t.id===targetId)+Number(after),0,task);
  const changes=ordered.map((t,i)=>({...t,agendaOrderDay:t.planned,agendaRank:i+1}))
    .filter(t=>t.agendaRank!==data.task.get(t.id).agendaRank||t.agendaOrderDay!==data.task.get(t.id).agendaOrderDay);
  if(!changes.length)return;
  const originals=new Map(before.map(t=>[t.id,t]));
  await commit(changes.map(t=>put('task',t)));
  notify('Plan reordered',async()=>{
    const restored=changes.flatMap(t=>{
      const current=data.task.get(t.id), original=originals.get(t.id);
      return current&&current.agendaRank===t.agendaRank&&current.agendaOrderDay===t.agendaOrderDay
        ?[put('task',{...current,agendaRank:original.agendaRank||0,agendaOrderDay:original.agendaOrderDay||''})]:[];
    });
    if(restored.length)await commit(restored);
    notify('Order restored');
  });
}
async function movePlannedTask(id,date,scope='plan',shiftAlerts=false){
  const previous=data.task.get(id);
  if(!previous||!scopedActive(previous))return;
  if(drafts.has('task:'+id))throw new Error('Save or discard this task’s draft before moving it.');
  const moved=moveOccurrence(previous,date,scope,shiftAlerts);
  if(moved===previous){closeSheet();return;}
  const updated=auditEdit(previous,moved);
  await commit([put('task',updated)]);
  closeSheet();
  notify(scope==='plan'?'Plan moved':'Repeat rescheduled',async()=>{
    if(data.task.get(id)===updated||JSON.stringify(data.task.get(id))===JSON.stringify(updated)){
      await commit([put('task',previous)]);notify('Reschedule undone');
    } else notify('This task has changed since it was moved');
  });
}
function openTask(id) {
  const t=data.task.get(id); if(!t)return;
  const d=taskDetails(t);
  const repeatLabels={none:'Never',daily:'Daily',weekdays:'Weekdays',weekly:'Weekly',monthly:'Monthly',yearly:'Yearly'};
  const fileRows=t.attachments.map(a=>data.attachment.get(a)).filter(Boolean).map(a=>
    '<div class="file-row"><button type="button" class="quiet" data-action="attachment-open" data-id="'+escape(a.id)+'">'+escape(a.name)+'</button><button type="button" class="quiet" data-action="attachment-remove" data-id="'+escape(a.id)+'" aria-label="Remove '+escape(a.name)+'">×</button></div>').join('');
  const steps=t.steps.map((s,i)=>stepRow(s,i)).join('');
  dialog(sheetHeader(t.deleted?'Task in Trash':'Task details',t.completed?'COMPLETED':listName(t.listId).toUpperCase())+
    '<form id="task-form" data-id="'+escape(t.id)+'"><label>Title<input name="title" id="task-title" required maxlength="500" value="'+escape(t.title)+'"></label>'+
    '<div class="form-grid"><label>List<select name="list">'+options(t.listId)+'</select></label><label>Section<select name="section"></select></label></div>'+
    '<div class="form-grid three task-dates"><label>Plan for<input name="planned" type="date" value="'+escape(t.planned)+'"></label>'+
    '<label>Due<input name="due" type="date" value="'+escape(t.due)+'"></label><label>Remind me<input name="reminder" type="datetime-local" value="'+escape(t.reminder)+'"></label></div>'+
    (!t.deleted?'<div class="settings-controls"><button type="button" class="outline" data-action="calendar-handoff" data-id="'+escape(id)+'">Add to Calendar</button></div>':'')+
    '<label>Notes<textarea name="notes" rows="2" maxlength="40000" placeholder="Add a note">'+escape(t.notes)+'</textarea></label>'+noteLinks(t.notes)+
    '<details class="detail-extra" '+(t.repeat!=='none'||t.steps.length||t.attachments.length||d.location||d.fields.length?'open':'')+'><summary>More details</summary><div class="detail-extra-fields">'+
    '<details><summary>Times and alerts</summary><div class="form-grid three"><label>Start time<input type="time" name="plannedTime" value="'+escape(d.plannedTime)+'"></label>'+
    '<label>Estimate (minutes)<input type="number" min="0" max="1440" name="duration" value="'+(d.duration||'')+'"></label>'+
    '<label>Due time<input type="time" name="dueTime" value="'+escape(d.dueTime)+'"></label></div>'+
    [0,1,2,3].map(i=>'<label>Additional reminder '+(i+1)+'<input name="extraReminder" type="datetime-local" value="'+escape(d.extraReminders[i])+'"></label>').join('')+'</details>'+
    (isAndroid?'<details id="task-location"><summary>Location reminder</summary>'+
      '<p class="hint">Android checks arrival locally. Coordinates are included in workspace backups.</p>'+
      '<div class="form-grid three"><label>Latitude<input name="latitude" type="number" min="-90" max="90" step="any" value="'+(d.location?.latitude??'')+'"></label>'+
      '<label>Longitude<input name="longitude" type="number" min="-180" max="180" step="any" value="'+(d.location?.longitude??'')+'"></label>'+
      '<label>Radius (m)<input name="radius" type="number" min="150" max="5000" step="1" value="'+(d.location?.radius??250)+'"></label></div>'+
      '<div class="settings-controls"><button type="button" class="outline" data-action="location-use">Use current location</button>'+
      '<button type="button" class="quiet" data-action="location-status">Check location permissions</button></div>'+
      '<p id="location-status" class="hint" aria-live="polite"></p></details>':'')+
    '<label>Tags<input name="tags" maxlength="300" value="'+escape(t.tags.join(', '))+'" placeholder="Comma separated"></label>'+
    '<details '+(t.repeat!=='none'?'open':'')+'><summary>Repeat</summary><div class="form-grid three"><label>Frequency<select name="repeat">'+
    Object.entries(repeatLabels).map(([k,v])=>'<option value="'+k+'"'+selected(k,t.repeat)+'>'+v+'</option>').join('')+
    '</select></label><label>Every<input name="interval" type="number" min="1" max="99" value="'+t.interval+'"></label>'+
    '<label>Count from<select name="repeatFrom"><option value="schedule"'+selected('schedule',t.repeatFrom)+'>Scheduled date</option><option value="completion"'+selected('completion',t.repeatFrom)+'>Completion</option></select></label></div>'+
    '<fieldset class="repeat-days"><legend>Weekly days</legend>'+DAYS.map((label,i)=>'<label class="check-label"><input type="checkbox" name="repeatDays" value="'+(i+1)+'"'+checked(d.repeatDays.includes(i+1))+'>'+label+'</label>').join('')+'</fieldset>'+
    '<div class="form-grid"><label>Stop after date<input type="date" name="repeatUntil" value="'+escape(d.repeatUntil)+'"></label>'+
    '<label>Maximum occurrences<input type="number" name="repeatCount" min="1" max="1000000" value="'+(d.repeatCount||'')+'"></label></div>'+
    '<label>Missed occurrences<select name="missed"><option value="">Keep each occurrence</option><option value="next"'+selected(d.missed,'next')+'>Advance to today or later</option></select></label>'+
    '<label class="check-label"><input type="checkbox" name="repeatPaused"'+checked(d.repeatPaused)+'> Pause repeat</label>'+
    (t.repeat!=='none'&&scopedActive(t)?'<div class="settings-controls"><button type="button" class="outline" data-action="reschedule-repeat" data-id="'+escape(id)+'">Reschedule repeat</button><button type="button" class="quiet" data-action="skip-occurrence">Skip this occurrence</button></div>':'')+
    '<p id="repeat-preview" class="hint" aria-live="polite"></p></details>'+

    '<div class="field-group"><div class="field-heading">Checklist <button type="button" class="quiet" data-action="step-add">+ Add step</button></div><div id="step-rows">'+steps+'</div></div>'+
    '<div class="field-group"><div class="field-heading">Attachments <button type="button" class="quiet" data-action="attach">+ Attach file</button></div>'+
    '<div class="settings-controls"><button type="button" class="quiet" data-action="capture-voice">Record voice note</button>'+
    '<button type="button" class="quiet" data-action="capture-photo">Take photo</button>'+
    (isAndroid?'<button type="button" class="quiet" data-action="pick-photo">Choose photo</button>':'')+'</div>'+fileRows+'</div>'+
    '<details><summary>Subtasks and custom fields</summary>'+
    (d.parentId&&data.task.has(d.parentId)?'<p>Subtask of <button type="button" class="quiet" data-action="task" data-id="'+escape(d.parentId)+'">'+escape(data.task.get(d.parentId).title)+'</button></p>':'')+
    '<ul class="detail-list">'+tasks().filter(child=>child.parentId===t.id&&!child.deleted).map(child=>'<li><button type="button" class="quiet" data-action="task" data-id="'+escape(child.id)+'">'+(child.completed?'✓ ':'')+escape(child.title)+'</button></li>').join('')+
    '</ul><button type="button" class="outline" data-action="subtask-add">Add subtask</button>'+
    (d.parentId?'<label class="check-label"><input type="checkbox" name="unlinkParent"> Detach from parent</label>':'')+
    '<div class="form-grid"><label>Quantity<input name="grocery" maxlength="60" value="'+escape(d.grocery)+'"></label><label>Aisle<input name="aisle" maxlength="60" value="'+escape(d.aisle)+'"></label></div>'+
    '<div id="custom-fields">'+d.fields.map(customFieldRow).join('')+'</div><button type="button" class="quiet" data-action="field-add">Add custom field</button></details>'+
    taskHistory(t)+
    '<label class="check-label"><input type="checkbox" name="habit"'+checked(d.habit)+'> Track as a habit</label>'+
    '<label class="check-label"><input type="checkbox" name="priority"'+checked(t.priority)+'> Mark important</label>'+
    '<div class="task-secondary">'+(t.deleted?'<button type="button" class="quiet" data-action="restore" data-id="'+escape(t.id)+'">Restore task</button><button type="button" class="quiet danger" data-action="purge" data-id="'+escape(t.id)+'">Delete permanently</button>':
      '<button type="button" class="quiet" data-action="copy-task-link" data-id="'+escape(id)+'">Copy task link</button><button type="button" class="quiet" data-action="plan-today">Plan for today</button><button type="button" class="quiet" data-action="template-save">Save as template</button><button type="button" class="quiet" data-action="duplicate">Duplicate</button><button type="button" class="quiet danger" data-action="trash" data-id="'+escape(t.id)+'">Move to Trash</button>')+'</div>'+
    '</div></details>'+formError()+formActions('Save changes')+'</form>','sheet-title');
  updateSections($('task-form'),d.section);
  mountEditor($('task-form'),'task:'+t.id,t.title);
  repeatPreview();
}
function stepRow(s,i){
  return '<div class="step-row"><input type="checkbox" aria-label="Complete step '+(i+1)+'"'+checked(s.done)+'><input type="text" aria-label="Step '+(i+1)+'" maxlength="500" value="'+
  escape(s.text)+'" placeholder="Next step"><button type="button" class="icon" data-action="step-remove" aria-label="Remove step '+(i+1)+'">×</button></div>';
}
function fieldsFromForm(form,t){
  const d=new FormData(form), names=d.getAll('fieldName'), values=d.getAll('fieldValue');
  const extra=taskDetails({...t,section:d.get('section'),plannedTime:d.get('planned')?d.get('plannedTime'):'',
    duration:Number(d.get('duration')),dueTime:d.get('due')?d.get('dueTime'):'',
    parentId:d.has('unlinkParent')?'':t.parentId,extraReminders:d.getAll('extraReminder'),grocery:d.get('grocery'),aisle:d.get('aisle'),
    habit:d.has('habit'),fields:names.map((name,i)=>({name,value:values[i]})),repeatDays:d.getAll('repeatDays').map(Number),
    repeatUntil:validDay(d.get('repeatUntil'))?d.get('repeatUntil'):'',repeatCount:Number(d.get('repeatCount')),
    repeatPaused:d.has('repeatPaused'),missed:d.get('missed')});
  if(form.elements.latitude) {
    const latitude=d.get('latitude'), longitude=d.get('longitude');
    extra.location=latitude&&longitude ? taskLocation({latitude:Number(latitude),longitude:Number(longitude),radius:Number(d.get('radius'))}) : null;
  }
  const datesChanged=t.due!==d.get('due')||t.planned!==d.get('planned')||t.repeat!==d.get('repeat');
  const scheduleChanged=datesChanged||t.reminder!==d.get('reminder')||t.repeatFrom!==d.get('repeatFrom')||
    (t.interval||1)!==(Number(d.get('interval'))||1)||JSON.stringify(t.extraReminders||[])!==JSON.stringify(extra.extraReminders);
  return { ...t,...extra,occurrenceSchedule:scheduleChanged?null:extra.occurrenceSchedule,
    agendaRank:t.planned===d.get('planned')?extra.agendaRank:0,agendaOrderDay:t.planned===d.get('planned')?extra.agendaOrderDay:'',
    title:d.get('title').trim(),listId:d.get('list'),notes:d.get('notes'), planned:d.get('planned'),due:d.get('due'),reminder:d.get('reminder'),
    priority:d.has('priority'),tags:[...new Set(d.get('tags').split(',').map(x=>x.trim().replace(/^#/, '').slice(0,50)).filter(Boolean))].slice(0,30),
    repeat:d.get('repeat'),interval:Math.max(1,Math.min(99, Number(d.get('interval'))||1)),repeatFrom:d.get('repeatFrom'),
    anchor:datesChanged?0:t.anchor,
    steps:[...form.querySelectorAll('.step-row')].map(r=>({done:r.querySelector('[type=checkbox]').checked,text:r.querySelector('[type=text]').value.trim()})).filter(s=>s.text)
  };
}
function repeatPreview(){
  const form=$('task-form');if(!form)return;
  const t=data.task.get(form.dataset.id), temp=fieldsFromForm(form,t);
  const next=nextOccurrence(temp);
  $('repeat-preview').textContent=next?'Next after completion: '+showDate(next.due||next.planned):'This task does not repeat.';
}
function openList(id) {
  const l=data.list.get(id);
  dialog(sheetHeader(l?'Edit list':'New list','WORKSPACE')+'<form id="list-form" data-id="'+escape(id||'')+'"><label>Name<input name="name" id="list-name" maxlength="70" required value="'+escape(l?.name||'')+'" placeholder="e.g. Groceries"></label>'+
    '<fieldset class="color-field"><legend>List color</legend><div class="list-colors">'+COLORS.map(color=>
      '<label class="color-choice"><input type="radio" name="color" value="'+color+'"'+checked(color===(l?.color||'pine'))+'>'+
      listDot(color)+'<span>'+color[0].toUpperCase()+color.slice(1)+'</span></label>').join('')+'</div></fieldset>'+
    '<label>Group<input name="group" maxlength="50" value="'+escape(l?.group)+'" placeholder="Work or Personal"></label>'+
    '<label>Sections<textarea name="sections" rows="2" maxlength="1220" placeholder="One section per line">'+escape(l?.sections?.join('\n'))+'</textarea></label>'+
    '<label>Sort tasks<select name="sort">'+[['priority','Importance, then deadline'],['manual','Manual'],['title','Task title'],['due','Deadline']].map(([k,v])=>'<option value="'+k+'"'+selected(l?.sort||'priority',k)+'>'+v+'</option>').join('')+'</select></label>'+
    '<label class="check-label"><input name="grocery" type="checkbox"'+checked(l?.grocery)+'> Grocery list</label>'+
    '<label class="check-label"><input name="favorite" type="checkbox"'+checked(l?.favorite)+'> Pin to the top of Lists</label>'+formError()+
    formActions(l?'Save list':'Create list',l?'<button type="button" class="quiet danger" data-action="list-delete" data-id="'+escape(id)+'">Remove list</button>':'')+'</form>','list-name');
}
function openSearch() {
  openFilter();
}
function renderSearch(query) {
  const result=$('search-results');if(!result)return;
  const fields=$('filter-form').elements, list=fields.filterList.value, status=fields.filterStatus.value, important=fields.important.checked;
  if(!query.trim()&&!list&&status==='all'&&!important&&!activeFilter){result.innerHTML='<p class="group-empty">Search open and completed tasks.</p>';return;}
  const found=tasks().filter(t=>!t.deleted&&!t.skipped&&(!list||(list==='inbox'?!t.listId:t.listId===list))&&
    (status==='all'||(status==='done'?!!t.completed:scopedActive(t)))&&(!important||t.priority)&&(!query.trim()||matches(t,query,listName(t.listId))))
    .sort((a,b)=>Number(!!a.completed)-Number(!!b.completed)||sortTasks(a,b));
  result.innerHTML=found.length?found.slice(0,60).map(t=>row(t,'search')).join('')+
    (found.length>60?'<p class="hint">Showing 60 of '+found.length+' results. Refine your search to see more.</p>':''):'<p class="group-empty">No matching tasks.</p>';
}
function stopMedia() {
  if (mediaSession?.recorder?.state==='recording') mediaSession.recorder.stop();
  mediaSession?.stream.getTracks().forEach(track=>track.stop());
  clearTimeout(mediaSession?.timer);
  mediaSession=null;
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl='';
}
async function saveMedia(blob, name, mime, task) {
  if(!blob.size||blob.size>MAX_FILE)throw new Error('Capture a file under 5 MB.');
  const content=await new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onerror=()=>reject(new Error('Could not read the captured media.'));
    reader.onload=()=>resolve(reader.result.split(',')[1]);
    reader.readAsDataURL(blob);
  });
  const attach={id:crypto.randomUUID(),name,mime,content};
  const previous=data.task.get(task.id);
  await commit([put('attachment',attach),put('task',{...auditEdit(previous,task),attachments:[...task.attachments,attach.id]})]);
  finishEditor('task:'+task.id);openTask(task.id);notify('Capture attached');
}
async function startMedia(kind) {
  const form=$('task-form'), task=fieldsFromForm(form,data.task.get(form.dataset.id));
  if(!task.title)throw new Error('Enter a task title first.');
  if(task.attachments.length>=25)throw new Error('This task already has 25 attachments.');
  const audio=kind==='audio';
  if(!navigator.mediaDevices?.getUserMedia||(audio&&!globalThis.MediaRecorder?.isTypeSupported('audio/webm')))throw new Error('This device cannot capture that media here.');
  let stream;
  try{
    stream=await navigator.mediaDevices.getUserMedia(audio?{audio:true}:{video:{width:{ideal:1280,max:1920},height:{ideal:720,max:1080},facingMode:{ideal:'environment'}}});
  }catch{throw new Error('Allow access in system settings and connect a '+(audio?'microphone.':'camera.'));}
  if(!form.isConnected || !$('sheet').open){stream.getTracks().forEach(t=>t.stop());return;}
  dialog(sheetHeader(audio?'Record voice note':'Take a photo')+
    (audio?'<p class="hint" id="recording-status" aria-live="polite">Recording. Save when finished, up to 60 seconds.</p>':'<video class="capture-media" id="camera-preview" autoplay muted playsinline></video>')+
    formError()+'<div class="form-actions"><button class="outline" data-action="task" data-id="'+escape(task.id)+'">Cancel</button><button class="primary" data-action="save-media">'+
    (audio?'Save voice note':'Take and attach photo')+'</button></div>','sheet-title');
  const session=mediaSession={stream,task,audio,chunks:[],done:null};
  if(!audio){$('camera-preview').srcObject=stream;return;}
  try{
    const recorder=session.recorder=new MediaRecorder(stream,{mimeType:'audio/webm',audioBitsPerSecond:64000});
    recorder.ondataavailable=e=>{if(e.data.size)session.chunks.push(e.data);};
    session.done=new Promise(resolve=>{
      recorder.onstop=()=>{stream.getTracks().forEach(track=>track.stop());resolve(true);};
      recorder.onerror=()=>{stream.getTracks().forEach(track=>track.stop());resolve(false);};
    });
    recorder.start();
    session.timer=setTimeout(()=>{
      if(recorder.state==='recording')recorder.stop();
      if($('recording-status'))$('recording-status').textContent='Recording finished. Save or cancel.';
    },60000);
  }catch(error){stopMedia();throw error;}
}
async function finishMedia() {
  const session=mediaSession;
  if(!session)return;
  if(session.audio){
    if(session.recorder.state==='recording')session.recorder.stop();
    if(!await session.done)throw new Error('Could not finish the recording.');
    if(mediaSession!==session)return;
    await saveMedia(new Blob(session.chunks,{type:'audio/webm'}),'Voice note.webm','audio/webm',session.task);
    return;
  }
  const video=$('camera-preview');
  if(!video.videoWidth)throw new Error('Wait for the camera preview.');
  const canvas=document.createElement('canvas');
  canvas.width=video.videoWidth;canvas.height=video.videoHeight;
  canvas.getContext('2d').drawImage(video,0,0);
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.85));
  if(mediaSession!==session)return;
  if(!blob)throw new Error('Could not capture the photo.');
  await saveMedia(blob,'Photo.jpg','image/jpeg',session.task);
}

function openFocus(taskId='') {
  const pref=preferences(), focus=pref.focus;
  const start=calendarWeekStart(now());
  const week=tasks().filter(t=>!t.deleted&&t.completed&&dayKey(new Date(t.completed))>=start&&dayKey(new Date(t.completed))<=now());
  const habits=new Map();
  for (const t of tasks().filter(t=>t.habit&&!t.deleted&&!t.skipped)) {
    const id=t.series||t.id;
    if (!habits.has(id)) habits.set(id,{name:t.title,days:new Set()});
    if (t.completed) habits.get(id).days.add(dayKey(new Date(t.completed)));
  }
  clearInterval(focusInterval);
  dialog(sheetHeader('Focus and review')+
    '<div class="focus-clock" id="focus-clock">'+(focus?'':'25:00')+'</div>'+
    (focus?'<p class="hint">'+escape(data.task.get(focus.taskId)?.title || (focus.mode==='break'?'Break':'Focus session'))+'</p>'+
      '<button class="primary" data-action="focus-stop">Finish session</button>':
      '<form id="focus-form"><div class="form-grid"><label>Minutes<input name="minutes" type="number" min="1" max="180" value="25" required></label>'+
      '<label>Task<select name="task"><option value="">No task</option>'+tasks().filter(scopedActive).slice(0,200).map(t=>
        '<option value="'+escape(t.id)+'"'+selected(t.id,taskId)+'>'+escape(t.title)+'</option>').join('')+'</select></label></div>'+
      '<div class="settings-controls"><button class="primary" type="submit">Start focus</button><button type="button" class="outline" data-action="focus-break">Start 5-minute break</button></div></form>')+
    '<div class="settings-divider"></div><h3>This week</h3><p>'+week.length+' tasks completed · '+week.reduce((sum,t)=>sum+(t.focusMinutes||0),0)+' focus minutes on completed tasks</p>'+
    '<h3>Habits</h3>'+(habits.size?'<ul class="detail-list">'+[...habits.values()].map(h=>{
      let day=h.days.has(now())?now():shiftDay(now(),-1), streak=0;
      while(h.days.has(day)){streak++;day=shiftDay(day,-1);}
      return '<li><strong>'+escape(h.name)+'</strong><span>'+streak+'-day streak</span></li>';
    }).join('')+'</ul>':'<p class="hint">Mark a repeating task as a habit in task details to see its streak here.</p>')+
    formError(),'sheet-title');
  if(focus){
    const paint=()=>{
      if(!$('focus-clock')){clearInterval(focusInterval);return;}
      const seconds=Math.max(0,Math.ceil((focus.until-Date.now())/1000));
      $('focus-clock').textContent=seconds?String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0'):'Time’s up';
    };
    paint();focusInterval=setInterval(paint,1000);
  }
}
async function startFocus(mode,minutes,taskId='') {
  const started=Date.now();
  await commit([put('settings',{...preferences(),focus:{mode,taskId,started,until:started+minutes*60000}})]);
  openFocus();
  if(isAndroid)await native('notifications');
}
function syncDay() {
  const today=now();
  if(today===state.day)return;
  state.day=today;
  if(state.followToday)state.date=today;
  if(state.ready)render();
}
function checkDay() {
  clearTimeout(dayTimer);
  const next=new Date();next.setHours(24,0,0,50);
  dayTimer=setTimeout(checkDay,Math.max(100,next.getTime()-Date.now()));
  syncDay();
  if(state.ready&&!state.busy&&carryoverDay!==state.day){
    carryoverDay=state.day;
    if(preferences().carry==='move')void work(applyCarryover);
  }
}

async function applyCarryover() {
  const today=now();
  if(preferences().carry!=='move' || (preferences().vacationUntil && today<=preferences().vacationUntil)) return;
  const moved=tasks().filter(t=>scopedActive(t)&&t.planned&&t.planned<today);
  const changes=[];
  for(const t of moved){
    try{changes.push(put('task',auditEdit(t,moveOccurrence(t,today))));}
    catch(error){if(t.repeat==='none')throw error;}
  }
  if(changes.length)await commit(changes);
}
function openSettings() {
  const pref=preferences();
  dialog(sheetHeader('Settings')+
    '<form id="settings-form"><fieldset class="color-field"><legend>Color theme</legend><div class="palettes">'+
    Object.entries(APP_PALETTES).map(([key,name])=>'<label class="palette-choice" data-palette="'+key+'">'+
      '<input type="radio" name="palette" value="'+key+'"'+checked(key===pref.palette)+'>'+
      '<span class="palette-sample" aria-hidden="true"><i></i><b></b></span><span>'+name+'</span></label>').join('')+'</div></fieldset>'+
    '<div class="form-grid"><label>Appearance<select name="theme"><option value="system"'+selected(pref.theme,'system')+'>System</option>'+
    '<option value="light"'+selected(pref.theme,'light')+'>Light</option><option value="dark"'+selected(pref.theme,'dark')+'>Dark</option></select></label>'+
    '<label>Density<select name="density"><option value="comfortable"'+selected(pref.density,'comfortable')+'>Comfortable</option><option value="compact"'+selected(pref.density,'compact')+'>Compact</option></select></label></div>'+
    '<div class="settings-toggles"><label class="check-label"><input name="highContrast" type="checkbox"'+checked(pref.highContrast)+'> High contrast</label>'+
    '<label class="check-label"><input name="largeText" type="checkbox"'+checked(pref.largeText)+'> Larger text</label>'+
    '<label class="check-label"><input name="calendarListColors" type="checkbox"'+checked(pref.calendarListColors!==false)+'> List colors on calendar</label></div>'+
    '<details class="settings-section"><summary>Planning</summary><div class="settings-fields">'+
    '<label>First day of the week<select name="firstDay">'+[['locale','System region'],['mon','Monday'],['sun','Sunday']].map(([k,v])=>
      '<option value="'+k+'"'+selected(pref.firstDay,k)+'>'+v+'</option>').join('')+'</select></label>'+
    '<label>Default list for Quick Add<select name="defaultList">'+options(pref.defaultList)+'</select></label>'+

    '<label>Unfinished plans<select name="carry">'+[['show','Show in Unfinished plans'],['hide','Hide on Today'],['move','Move to today automatically']].map(([k,v])=>
      '<option value="'+k+'"'+selected(pref.carry,k)+'>'+v+'</option>').join('')+'</select></label>'+
    '</div></details><details class="settings-section"><summary>Reminders</summary><div class="settings-fields">'+
    '<label class="check-label"><input name="private" type="checkbox"'+checked(pref.reminderPrivacy)+'> Hide task titles in reminder notifications</label>'+
    '<div class="form-grid"><label>Quiet hours start<input type="time" name="quietStart" value="'+escape(pref.quietStart)+'"></label>'+
    '<label>Quiet hours end<input type="time" name="quietEnd" value="'+escape(pref.quietEnd)+'"></label></div>'+
    '<label>Pause reminders through<input type="date" name="vacationUntil" value="'+escape(pref.vacationUntil)+'"></label>'+    '<p id="notification-status" class="hint" aria-live="polite"></p><button type="button" class="outline" data-action="notifications">Check reminders</button>'+
    '</div></details><details class="settings-section"><summary>Tools</summary><div class="settings-fields">'+
    '<div class="settings-controls"><button type="button" class="outline" data-action="focus">Focus and review</button>'+
    '<button type="button" class="outline" data-action="list-templates">List templates</button>'+
    (!isAndroid?'<button type="button" class="outline" data-action="widget">Task widget</button>'+
      '<button type="button" class="outline" data-action="enable-task-links">Enable task links on Windows</button>':'')+'</div>'+
    '</div></details><details class="settings-section"><summary>Backups and imports</summary><div class="settings-fields">'+
    '<p class="hint" id="last-backup">'+escape(backupStatus(pref))+'</p>'+
    '<label>Remind me to export<select name="backupInterval">'+[[0,'Off'],[7,'Weekly'],[30,'Every 30 days'],[90,'Every 90 days']].map(([n,label])=>
      '<option value="'+n+'"'+selected(pref.backupInterval,n)+'>'+label+'</option>').join('')+'</select></label>'+
    '<div class="settings-controls"><button type="button" class="outline" data-action="backup">Export backup</button><button type="button" class="outline" data-action="import">Restore backup</button><button type="button" class="outline" data-action="import-tasks">Import CSV or text</button><button type="button" class="outline" data-action="import-calendar">Import calendar file</button><button type="button" class="outline" data-action="export-csv">Export task CSV</button></div>'+
    '</div></details>'+formError()+formActions('Save settings')+'</form>','sheet-title');
}
function shareRows(completed, list) {
  const all=tasks().filter(t=>!t.deleted);
  const results=completed
    ? all.filter(t=>t.completed&&dayKey(new Date(t.completed))===state.date)
    : list==='all' ? all.filter(t=>scopedActive(t)&&(t.planned===state.date||
      (t.due&&(state.date===now()?t.due<=state.date:t.due===state.date))||
      (state.date===now()&&preferences().carry!=='hide'&&t.planned&&t.planned<state.date)))
    : all.filter(t=>scopedActive(t)&& t.listId===list);
  return results.sort(sortTasks);
}
function shareTitle(form) { return form.kind.value==='done'?'Done · '+showDate(state.date):form.list.value==='all'?'Tasks · '+showDate(state.date):listName(form.list.value); }
function openShare() {
  const id=data.list.has(state.scope)?state.scope:'all';
  dialog(sheetHeader('Share tasks','PREVIEW')+
    '<form id="share-form"><div class="form-grid"><label>Include<select name="kind"><option value="tasks">Task list</option><option value="done">Completed on this date</option></select></label>'+
    '<label>List<select name="list"><option value="all"'+selected(id,'all')+'>Selected day</option>'+options(id)+'</select></label></div>'+
    '<div id="share-preview" class="share-preview"></div>'+formError()+
    '<div class="form-actions"><button class="outline" type="button" data-action="print-checklist">'+(isAndroid?'Print / PDF':'Print')+'</button>'+
    (!isAndroid?'<button class="outline" type="button" data-action="save-checklist-pdf">Save PDF</button>'+
      '<button class="outline" type="button" data-action="copy-checklist">Copy text</button><button class="outline" type="button" data-action="save-checklist-image">Save image</button>':'')+'<button class="outline" type="button" data-action="share-text">Share text</button><button class="primary" type="button" data-action="share-image">Share image</button></div></form>','sheet-title');
  renderShare();
}
function renderShare() {
  const form=$('share-form');if(!form)return;
  const entries=shareRows(form.kind.value==='done',form.list.value);
  form.list.disabled=form.kind.value==='done';
  $('share-preview').innerHTML='<h3>'+escape(shareTitle(form))+'</h3>'+
    (entries.length?entries.slice(0,30).map(t=>'<div>'+(t.completed?'✓':'○')+' '+escape(t.title)+'</div>').join(''):'<p>No tasks for this selection.</p>')+
    (entries.length>30?'<p class="hint">Showing the first 30 of '+entries.length+' tasks.</p>':'');
}
async function printChecklist(savePdf=false) {
  const form=$('share-form'), rows=shareRows(form.kind.value==='done',form.list.value);
  if(!rows.length)throw new Error('Choose a checklist with tasks to print.');
  if(rows.length>1000)throw new Error('Choose a list or day with at most 1,000 tasks to print.');
  $('print-document').innerHTML='<h1>'+escape(shareTitle(form))+'</h1><ul>'+rows.map(task=>
    '<li><span class="print-mark'+(task.completed?' done':'')+'" aria-hidden="true"></span><span>'+escape(task.title)+'</span></li>').join('')+'</ul>';
  await document.fonts.ready;
  if(savePdf){if(await native('saveChecklistPdf'))notify('Checklist PDF saved');}
  else await native('printChecklist');
}
async function share(asImage,local=false) {
  const form=$('share-form'), title=shareTitle(form), items=shareRows(form.kind.value==='done',form.list.value);
  if(!items.length)throw new Error('Choose a list or day with tasks to share.');
  const text=title+'\n\n'+items.map(t=>(t.completed?'✓ ':'○ ')+t.title.replace(/\s+/g,' ')).join('\n');
  if(asImage){
    await document.fonts.ready;
    const canvas=document.createElement('canvas'), ctx=canvas.getContext('2d');
    canvas.width=960;canvas.height=240+Math.min(30,items.length)*63;
    const style=getComputedStyle(document.documentElement);
    const background=style.getPropertyValue('--bg').trim(), accent=style.getPropertyValue('--accent').trim();
    const ink=style.getPropertyValue('--ink').trim(), line=style.getPropertyValue('--line').trim();
    ctx.fillStyle=background;ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.fillStyle=accent;ctx.fillRect(0,0,960,14);
    const font=style.fontFamily;
    ctx.font='700 23px '+font;ctx.fillText('KRITADO',56,69);
    ctx.fillStyle=ink;ctx.font='700 54px '+font;ctx.fillText(title,56,144,840);
    ctx.font='32px '+font;
    for(const [i,t] of items.slice(0,30).entries()){
      const y=185+i*63;ctx.fillStyle=line==='currentColor'?ink:line;ctx.fillRect(56,y,848,1);
      ctx.strokeStyle=accent;ctx.lineWidth=2;
      ctx.beginPath();ctx.arc(67,y+34,10,0,Math.PI*2);ctx.stroke();
      if(t.completed){
        ctx.beginPath();ctx.moveTo(62,y+34);ctx.lineTo(66,y+38);ctx.lineTo(73,y+30);ctx.stroke();
      }
      ctx.fillStyle=ink;
      let label=t.title.replace(/\s+/g,' ');while(ctx.measureText(label).width>790) label=label.slice(0,-2)+'…';
      ctx.fillText(label,101,y+45);
    }
    const result=await native(isAndroid||local?'shareImage':'shareChecklist',{name:'kritado-'+state.date+'.png',base64:canvas.toDataURL('image/png').split(',')[1]});
    if(result) notify(result);
  } else {
    const result=await native(isAndroid?'shareText':local?'copyText':'shareChecklist',{text});if(result)notify(result);
  }
}
function renderBackupDue(){
  const slot=$('backup-slot');
  if(!slot)return;
  const pref=preferences(), today=now(), since=pref.lastBackup||pref.backupSince;
  const due=state.scope==='all'&&state.date===today&&pref.backupInterval&&validDay(since)&&
    daysBetween(since,today)>=pref.backupInterval&&pref.backupDismissed!==today;
  slot.innerHTML=due?'<div class="backup-reminder"><span>Time to save a workspace backup.</span>'+
    '<button class="quiet" data-action="backup">Export</button><button class="quiet" data-action="dismiss-backup">Tomorrow</button></div>':'';
}
function backupStatus(pref){
  return pref.lastBackup?'Last exported '+showDate(pref.lastBackup):'No backup exported from this workspace yet.';
}
async function backup(){
  const records=await native('all');
  const value=JSON.stringify({format:'daybook',version:1,exported:new Date().toISOString(),records});
  if(new TextEncoder().encode(value).byteLength>MAX_BACKUP)throw new Error('This workspace exceeds the backup size limit.');
  const result=await native('export',{name:'kritado-'+now()+'.json',text:value});
  if(result){
    await commit([put('settings',{...preferences(),lastBackup:now(),backupDismissed:''})]);
    if($('last-backup'))$('last-backup').textContent=backupStatus(preferences());
    notify('Backup saved');
  }
}
function decode64(value){
  const decoded=atob(value);
  const bytes=new Uint8Array(decoded.length);
  for(let i=0;i<decoded.length;i++)bytes[i]=decoded.charCodeAt(i);
  return bytes;
}
const from64 = value => new TextDecoder('utf-8',{fatal:true}).decode(decode64(value));
async function importBackup(){
  const file=await native('pick',{purpose:'backup'});
  if(!file)return;
  const parsed=readBackup(from64(file.content));
  importDraft=parsed;
  dialog(sheetHeader('Restore backup','REVIEW')+'<p class="restore-notice">This replaces the current workspace on this device and discards task editor drafts.</p><p>'+parsed.filter(r=>r.kind==='task').length+
    ' tasks and '+parsed.filter(r=>r.kind==='list').length+' lists from <strong>'+escape(file.name)+'</strong>.</p>'+
    '<p class="hint">Export your current workspace first if you may need it again.</p>'+formError()+
    '<div class="form-actions"><button type="button" class="outline" data-action="backup">Export current backup</button><button type="button" class="primary" data-action="import-confirm">Replace workspace</button></div>','sheet-title');
}
async function reload(){
  const records=await native('load');
  Object.values(data).forEach(m=>m.clear());for(const {kind,value} of records) if(Object.hasOwn(data,kind))data[kind].set(value.id,value);
  state.ready=true;render();
}
async function toggleComplete(id){
  const t=data.task.get(id);if(!t||t.deleted||t.skipped)return;
  if(t.completed){
    const next=t.nextId&&data.task.get(t.nextId);
    const original=nextOccurrence(t,dayKey(new Date(t.completed)));
    const safe=next&&original&&next.created===t.completed&&JSON.stringify(next)===JSON.stringify({...original,created:t.completed});
    const updated={...t,completed:0,nextId:''};
    await commit([put('task',updated)],safe?[remove('task',next.id)]:[]);
    notify('Task reopened');return;
  }
  await advanceTask(t,false);
}
async function advanceTask(t,skip){
  const stamp=Date.now(), candidate=nextOccurrence(t);
  const next=candidate&&!data.task.has(candidate.id)?{...candidate,created:stamp}:null;
  await commit([put('task',{...t,completed:skip?0:stamp,skipped:skip?stamp:0,nextId:next?.id||candidate?.id||''}),...(next?[put('task',next)]:[])]);
  notify(skip?'Occurrence skipped':next?'Done · next occurrence scheduled':'Task completed',async ()=>{
    const current=next&&data.task.get(next.id);
    const unchanged=current&&JSON.stringify(current)===JSON.stringify(next);
    await commit([put('task',t)],unchanged?[remove('task',next.id)]:[]);
    notify('Completion undone');
  });
}
async function taskTrash(id,restore){
  const t=data.task.get(id);if(!t)return;
  await commit([put('task',{...t,deleted:restore?0:Date.now()})]);closeSheet();
  notify(restore?'Task restored':'Moved to Trash',async()=>{await commit([put('task',t)]);notify('Change undone');});
}
async function addAttachment(purpose='attachment') {
  const form=$('task-form'), task=data.task.get(form.dataset.id);
  const revised=fieldsFromForm(form,task);if(!revised.title)throw new Error('Enter a task title first.');
  if(task.attachments.length>=25)throw new Error('This task already has 25 attachments.');
  const file=await native('pick',{purpose});if(!file)return;
  if(purpose==='photo'&&!canPreviewImage(file.mime,file.content))throw new Error('Choose a supported PNG, JPEG, or WebP photo under 5 MB.');
  const current=await native('attachmentSize');
  if(current+file.content.length>40*1024*1024)throw new Error('The workspace attachment limit is about 30 MB.');
  const attach={id:crypto.randomUUID(),...file};
  await commit([put('attachment',attach),put('task',{...revised,attachments:[...task.attachments,attach.id]})]);
  finishEditor('task:'+task.id);openTask(task.id);notify('File attached');
}
async function attachmentChoice(id){
  const attachment=await native('asset',{id});
  if(!attachment)throw new Error('The file could not be found.');
  if(attachment.mime==='audio/webm'&&/^[A-Za-z0-9+/]+={0,2}$/.test(attachment.content)&&atob(attachment.content.slice(0,8)).startsWith('\x1a\x45\xdf\xa3')){
    const taskId=$('task-form')?.dataset.id;
    dialog(sheetHeader(attachment.name)+'<audio class="capture-media" id="voice-preview" controls></audio>'+
      '<footer class="form-actions"><button class="outline" data-action="task" data-id="'+escape(taskId)+'">Back to task</button>'+
      '<button class="primary" data-action="attachment-save" data-id="'+escape(id)+'">Save file</button></footer>','sheet-title');
    previewUrl=URL.createObjectURL(new Blob([decode64(attachment.content)],{type:'audio/webm'}));
    $('voice-preview').src=previewUrl;
    return;
  }
  const mayPreview=['image/png','image/jpeg','image/webp'].includes(attachment.mime);
  if(mayPreview){
    const t=$('task-form')?.dataset.id;
    const mime=attachment.mime;
    const safe=canPreviewImage(mime,attachment.content);
    if(safe){dialog(sheetHeader(attachment.name,'ATTACHMENT')+'<img class="attachment-preview" alt="'+escape(attachment.name)+'" src="data:'+mime+';base64,'+
      attachment.content+'"><footer class="form-actions"><button class="outline" data-action="task" data-id="'+escape(t)+'">Back to task</button><button class="primary" data-action="attachment-save" data-id="'+escape(id)+'">Save file</button></footer>','sheet-title');return;}
  }
  await native('export',{name:attachment.name,base64:attachment.content});
}

function openBatch(){
  const items=filterTasks(tasks()).filter(scopedActive);
  const wholeList=['unscheduled','inbox'].includes(state.scope)||data.list.has(state.scope);
  const rows=(wholeList?items:items.filter(t=>t.planned===state.date||(t.due&&(state.date===now()?t.due<=state.date:t.due===state.date)))).sort(sortTasks);
  dialog(sheetHeader('Select tasks','BULK EDIT')+'<form id="bulk-form"><div class="bulk-items">'+
    (rows.length?rows.slice(0,200).map(t=>'<label class="check-label bulk-option"><input type="checkbox" name="task" value="'+escape(t.id)+'"> '+escape(t.title)+'</label>').join(''):'<p class="group-empty">There are no open tasks in this selection.</p>')+
    '</div>'+(rows.length>200?'<p class="hint">Showing the first 200 available tasks.</p>':'')+
    '<div class="form-grid"><label>Change<select name="operation" id="batch-operation"><option value="plan">Plan for a date</option><option value="move">Move to list</option><option value="done">Complete</option><option value="trash">Move to Trash</option></select></label>'+
    '<label id="batch-date">Date<input type="date" name="date" value="'+state.date+'"></label><label id="batch-list" hidden>List<select name="list">'+options('')+'</select></label></div>'+
    formError()+formActions('Apply to selected')+'</form>','sheet-title');
}
async function editBatch(form){
  const input=new FormData(form), keys=input.getAll('task'), operation=input.get('operation');
  const selectedTasks=keys.map(id=>data.task.get(id)).filter(t=>t&&scopedActive(t));
  if(!selectedTasks.length)throw new Error('Select at least one task.');
  const date=input.get('date');if(operation==='plan'&&!validDay(date))throw new Error('Choose a date.');
  const stamp=Date.now(), nextItems=new Map(), changes=[];
  for(const t of selectedTasks){
    let result;
    if(operation==='plan')result=moveOccurrence(t,date);
    else if(operation==='move')result={...t,listId:input.get('list'),section:'',rank:0};
    else if(operation==='trash')result={...t,deleted:stamp};
    else if(operation==='done'){
      const next=nextOccurrence(t);
      if(next&&!data.task.has(next.id))nextItems.set(next.id,{...next,created:stamp});
      result={...t,completed:stamp,nextId:next?.id||''};
    }else throw new Error('Select a valid action.');
    changes.push(put('task',result));
  }
  await commit([...changes,...[...nextItems.values()].map(t=>put('task',t))]);closeSheet();
  notify(selectedTasks.length+' '+(selectedTasks.length===1?'task updated':'tasks updated'),async()=>{
    const unused=[...nextItems.values()].filter(t=>JSON.stringify(data.task.get(t.id))===JSON.stringify(t));
    await commit(selectedTasks.map(t=>put('task',t)),unused.map(t=>remove('task',t.id)));
    notify('Bulk change undone');
  });
}

function setDate(key,followToday=false){ if(!validDay(key))return;state.date=key;state.followToday=followToday;state.limit=50;render(); }
function moveDate(direction){
  setDate(state.mode==='month'?shiftMonth(state.date,direction):shiftDay(state.date,direction*(state.mode==='week'?7:1)));
}
function onAction(e){
  const b=e.target.closest('[data-action]');if(!b)return;
  const {action,id}=b.dataset;
  if(!state.ready){if(action==='retry') boot();return;}
  switch(action){
    case 'add':state.rail=false;renderRail(tasks());openCapture();return;
    case 'add-date':openCapture(state.scope === 'all');return;
    case 'close':closeSheet();return;
    case 'cancel':discardCaptureDraft();closeSheet();return;
    case 'remove-capture-file':
      discardSharedFile(sharedDraftFile($('capture-shared').value));$('capture-shared').value='';refreshSharedDraft();flushDrafts();return;
    case 'drafts':openDrafts();return;
    case 'open-draft':openDraft(id);return;
    case 'discard-draft':
      if(!confirm('Discard this draft?'))return;
      if(id==='inline')resetInline();else {
        discardSharedFile(sharedDraftFile(drafts.get(id)?.snapshot?.values?.sharedFile?.[0]));
        storeDraft(id,null);
      }
      openDrafts();return;
    case 'mode':state.mode=id;if(id!=='day')state.followToday=false;state.limit=50;render();return;
    case 'workspace-today':state.mode='day';state.scope='all';state.rail=false;setDate(now(),true);return;
    case 'open-calendar':state.mode='month';state.scope='all';state.rail=false;state.followToday=false;render();return;
    case 'toggle-dates':state.datesOpen=!state.datesOpen;render();return;
    case 'date':setDate(id);return;
    case 'today':state.mode='day';setDate(now(),true);return;
    case 'inline-smart':state.inlineLiteral=!state.inlineLiteral;syncInline();scheduleDraftSave();return;
    case 'inline-field':state.inlineFields=toggleField(state.inlineFields,inlinePreview().parsed.fields[Number(id)]);syncInline();scheduleDraftSave();return;
    case 'capture-field':
      $('capture-dismissed').value=JSON.stringify(toggleField(captureFieldKeys(),captureFields($('capture-title').value).fields[Number(id)]));
      capturePreview();scheduleDraftSave();return;
    case 'previous':moveDate(-1);return;
    case 'next':moveDate(1);return;
    case 'scope':state.scope=id;state.mode='day';state.rail=false;state.limit=50;render();return;
    case 'toggle-rail':state.rail=!state.rail;renderRail(tasks());if(state.rail)$('rail').querySelector('.scope.active')?.focus();else document.querySelector('.mobile-nav [data-action=toggle-rail]')?.focus();return;
    case 'more':state.limit+=50;render();return;
    case 'task':openTask(id);return;
    case 'capture-link':openLinkCapture();return;
    case 'plan-task':openPlanTask(id);return;
    case 'reschedule-repeat':
      stashEditor();
      if(drafts.has('task:'+id)){announceError(new Error('Save your task edits before rescheduling.'));return;}
      openPlanTask(id,'this');return;
    case 'expand-steps':
      if(expandedSteps.has(id))expandedSteps.delete(id);else expandedSteps.add(id);
      render();return;
    case 'calendar-handoff':openCalendarHandoff(id);return;
    case 'list-new':case 'list-edit':openList(id);return;
    case 'settings':state.rail=false;renderRail(tasks());openSettings();return;
    case 'search':openSearch();return;
    case 'apply-filter':openFilter(preferences().filters.find(f=>f.id===id));return;
    case 'list-templates':openListTemplate();return;
    case 'focus':openFocus(id);return;
    case 'field-add':if($('custom-fields').children.length<12)$('custom-fields').insertAdjacentHTML('beforeend',customFieldRow());scheduleDraftSave();return;
    case 'field-remove':b.closest('.custom-field').remove();scheduleDraftSave();return;
    case 'share':openShare();return;
    case 'bulk':openBatch();return;
    case 'suggest-list':$('capture-list').value=id;$('capture-list-override').value='yes';capturePreview();scheduleDraftSave();return;
    case 'step-add':{
      const rows=$('step-rows');if(rows.children.length>=200)return;
      rows.insertAdjacentHTML('beforeend',stepRow({text:'',done:false},rows.children.length));
      rows.lastElementChild.querySelector('[type=text]').focus();scheduleDraftSave();return;
    }
    case 'step-remove':b.closest('.step-row').remove();scheduleDraftSave();return;
  }
  work(async ()=>{
    switch(action){
      case 'dismiss-missed':missedRead++;missed=await native('dismissMissed',{id});renderMissed();notify('Missed reminders dismissed');break;
      case 'complete':await toggleComplete(id);break;
      case 'group-today':await commit([put('settings',{...preferences(),todayByList:!groupToday()})]);break;
      case 'plan-up':case 'plan-down':{
        const task=data.task.get(id);
        if(!task)return;
        const plan=untimedPlans(task), down=action==='plan-down';
        const target=plan[plan.findIndex(t=>t.id===id)+(down?1:-1)];
        if(target){await arrangeTask(id,target.id,down);openPlanTask(id);}
        break;
      }
      case 'toggle-step':{
        const index=id.lastIndexOf(':'), taskId=id.slice(0,index), stepIndex=Number(id.slice(index+1));
        const task=data.task.get(taskId), step=task?.steps[stepIndex];
        if(!task||!step||!scopedActive(task))return;
        if(drafts.has('task:'+taskId))throw new Error('Save or discard this task’s draft before changing its checklist.');
        const steps=task.steps.map((item,i)=>i===stepIndex?{...item,done:!item.done}:item);
        await commit([put('task',{...task,steps})]);
        notify(step.done?'Step reopened':'Step completed',async()=>{
          const current=data.task.get(taskId);
          if(!current||!scopedActive(current)||JSON.stringify(current.steps)!==JSON.stringify(steps))return;
          await commit([put('task',{...current,steps:task.steps})]);notify('Checklist change undone');
        });break;
      }
      case 'undo':{const callback=undo;undo=null;if(callback)await callback();break;}
      case 'star':{const t=data.task.get(id);if(t)await commit([put('task',{...t,priority:!t.priority})]);break;}
      case 'trash':await taskTrash(id,false);break;
      case 'order-up':case 'order-down':{
        const changed=moveRank(data.task.get(id),action==='order-up'?-1:1);
        if(changed.length)await commit(changed.map(t=>put('task',t)));
        break;
      }
      case 'purge':{
        const task=data.task.get(id);
        if(!task?.deleted||!confirm('Permanently delete this task and its edit history? This cannot be undone.'))break;
        const others=tasks().filter(t=>t.id!==id);
        const changes=others.filter(t=>t.parentId===id).map(t=>put('task',{...t,parentId:''}));
        const assets=task.attachments.filter(a=>!others.some(t=>t.attachments.includes(a)));
        await commit(changes,[remove('task',id),...assets.map(a=>remove('attachment',a))]);finishEditor('task:'+id);closeSheet();notify('Task permanently deleted');break;
      }
      case 'skip-occurrence':{
        const form=$('task-form'), t=data.task.get(form.dataset.id), updated=fieldsFromForm(form,t);
        if(!scopedActive(t)||updated.repeat==='none'||!updated.title)break;
        if(updated.repeatPaused)throw new Error('Resume the repeat before skipping it.');
        await advanceTask(auditEdit(t,updated),true);finishEditor('task:'+t.id);closeSheet();break;
      }
      case 'restore-edit':{
        const task=data.task.get($('task-form')?.dataset.id), version=task?.history?.[Number(id)];

        if(!version)break;
        const complete=completeHistoryNotes(version);
        if(!confirm(complete?'Restore the saved title, note, and dates?':'Restore the saved title and dates? The current note stays in place.'))break;
        const {title,planned,due}=version;
        const plannedTime=planned?(version.plannedTime??(planned===task.planned?task.plannedTime||'':'')):'';
        const dueTime=due?(version.dueTime??(due===task.due?task.dueTime||'':'')):'';
        const duration=version.duration??(planned===task.planned?task.duration||0:0);
        const updated={...task,title,notes:complete?version.notes:task.notes,planned,due,plannedTime,dueTime,duration};
        if(planned!==task.planned||due!==task.due)updated.anchor=0;
        await commit([put('task',auditEdit(task,updated))]);finishEditor('task:'+task.id);openTask(task.id);notify('Task details restored');break;
      }
      case 'copy-history':{
        const task=data.task.get($('task-form')?.dataset.id), version=task?.history?.[Number(id)];
        if(version?.notes){await native('copyText',{text:version.notes});notify('Copied to clipboard');}
        break;
      }
      case 'subtask-add':{
        const form=$('task-form'), task=data.task.get(form.dataset.id), revised=fieldsFromForm(form,task);
        if(!revised.title)throw new Error('Enter a task title first.');
        const title=prompt('Subtask title')?.trim().slice(0,500);
        if(!title)break;
        const child=makeTask(title,{listId:revised.listId,section:revised.section,parentId:revised.id});
        await commit([put('task',auditEdit(task,revised)),put('task',child)]);finishEditor('task:'+task.id);openTask(child.id);notify('Subtask added');break;
      }
      case 'remove-filter':{
        await commit([put('settings',{...preferences(),filters:preferences().filters.filter(f=>f.id!==id)})]);closeSheet();break;
      }
      case 'save-list-template':{
        const list=data.list.get(id);
        if(!list)break;
        const name=prompt('Template name',list.name)?.trim().slice(0,70);
        if(!name)break;
        const items=tasks().filter(t=>t.listId===id&&scopedActive(t)).sort(manualSort);
        if(items.length>50)throw new Error('List templates can hold up to 50 open tasks.');
        const template=listTemplate({list,items});
        await commit([put('template',{id:crypto.randomUUID(),name,...template})]);openListTemplate();notify('List template saved');break;
      }
      case 'use-list-template':{
        const template=data.template.get(id);
        if(!template?.list)break;
        const name=prompt('New list name',template.name)?.trim().slice(0,70);
        if(name)await createFromTemplate(name,template);
        break;
      }
      case 'starter-list':{
        const grocery=id==='grocery';
        const starter=grocery?{list:{grocery:true,sort:'manual',sections:['Produce','Pantry']},items:[]}:
          {list:{group:'Home',sort:'manual'},items:['Clean kitchen','Do laundry','Take out recycling'].map(title=>({title}))};
        await createFromTemplate(grocery?'Groceries':'Weekly chores',starter,!grocery);break;
      }
      case 'widget':await native('widget');break;
      case 'enable-task-links':
        await native('enableTaskLinks');notify('Device task links enabled');break;
      case 'copy-task-link':
        if(data.task.has(id)){await native('copyText',{text:'daybook-task://open/'+id});notify('Device task link copied');}
        break;
      case 'focus-break':await startFocus('break',5);break;
      case 'focus-stop':{
        const pref=preferences(), focus=pref.focus;
        if(!focus)break;
        const t=data.task.get(focus.taskId), elapsed=Math.max(0,Math.floor((Math.min(focus.until,Date.now())-focus.started)/60000));
        await commit([put('settings',{...pref,focus:null}),...(t&&focus.mode==='work'&&elapsed?[put('task',{...t,focusMinutes:(t.focusMinutes||0)+elapsed})]:[])]);
        openFocus();notify('Session finished');break;
      }
      case 'restore':await taskTrash(id,true);break;
      case 'list-delete':{
        if(!confirm('Remove this list? Its tasks will move to Inbox.'))break;
        const toMove=tasks().filter(t=>t.listId===id).map(t=>put('task',{...t,listId:'',section:'',rank:0}));
        if(preferences().defaultList===id)toMove.push(put('settings',{...preferences(),defaultList:''}));
        state.scope='all';await commit(toMove,[remove('list',id)]);closeSheet();notify('List removed. Tasks are in Inbox.');break;
      }
      case 'plan-today':{
        const form=$('task-form'), t=fieldsFromForm(form,data.task.get(form.dataset.id));
        if(!t.title)throw new Error('Enter a task title first.');
        await commit([put('task',auditEdit(data.task.get(t.id),moveOccurrence(t,now())))]);finishEditor('task:'+t.id);closeSheet();notify('Planned for today');break;
      }
      case 'template-save':{
        const form=$('task-form'), t=fieldsFromForm(form,data.task.get(form.dataset.id));
        if(!t.title)throw new Error('Enter a title for the template.');
        const name=prompt('Template name',t.title)?.trim().slice(0,70);if(!name)break;
        await commit([put('template',{id:crypto.randomUUID(),name,title:t.title,notes:t.notes,steps:t.steps.map(s=>({...s,done:false})),tags:t.tags})]);notify('Template saved');break;
      }
      case 'duplicate':{
        const form=$('task-form'), t=fieldsFromForm(form,data.task.get(form.dataset.id));
        if(!t.title)throw new Error('Enter a title before duplicating.');
        const copy=makeTask(t.title,{...t,id:crypto.randomUUID(),created:Date.now(),calendarSource:'',occurrenceSchedule:null,agendaRank:0,agendaOrderDay:'',completed:0,deleted:0,series:'',seed:'',occurrence:0,nextId:'',steps:t.steps.map(s=>({...s,done:false}))});
        await commit([put('task',copy)]);openTask(copy.id);notify('Task duplicated');break;
      }
      case 'open-link':await native('openLink',{url:id});break;
      case 'attach':await addAttachment();break;
      case 'pick-photo':await addAttachment('photo');break;
      case 'capture-voice':await startMedia('audio');break;
      case 'capture-photo':await startMedia('photo');break;
      case 'save-media':await finishMedia();break;
      case 'location-use':{
        const form=$('task-form'), position=await native('locate');
        if(form?.isConnected&&position){
          form.elements.latitude.value=position.latitude.toFixed(6);
          form.elements.longitude.value=position.longitude.toFixed(6);
        }
        break;
      }
      case 'location-status':{
        const status=await native('locationStatus');
        if($('location-status'))$('location-status').textContent=status;
        break;
      }
      case 'dictate':{
        const input=$('capture-title');
        const text=await native('dictation');
        if(input?.isConnected&&typeof text==='string') {
          input.value=(input.value+' '+text).trim().slice(0,15000);capturePreview();
        }
        break;
      }
      case 'attachment-open':await attachmentChoice(id);break;
      case 'attachment-save':{const a=await native('asset',{id});if(a)await native('export',{name:a.name,base64:a.content});break;}
      case 'attachment-remove':{
        const form=$('task-form'), t=fieldsFromForm(form,data.task.get(form.dataset.id));
        if(!t.title)throw new Error('Enter a title first.');
        const shared=tasks().some(other=>other.id!==t.id&&other.attachments.includes(id));
        await commit([put('task',{...t,attachments:t.attachments.filter(a=>a!==id)})],shared?[]:[remove('attachment',id)]);
        finishEditor('task:'+t.id);openTask(t.id);notify('Attachment removed');break;
      }
      case 'print-checklist':await printChecklist();break;
      case 'save-checklist-pdf':await printChecklist(true);break;
      case 'share-text':await share(false);break;
      case 'share-image':await share(true);break;
      case 'copy-checklist':await share(false,true);break;
      case 'save-checklist-image':await share(true,true);break;
      case 'backup':await backup();break;
      case 'export-csv':{
        const rows=tasks().filter(t=>!t.deleted&&!t.skipped).map(t=>[t.title,t.listId?listName(t.listId):'',t.notes,
          t.planned,t.due,t.dueTime,t.reminder,t.priority?'Yes':'',t.tags.join('; '),t.completed?new Date(t.completed).toISOString():'']);
        if(await native('export',{name:'kritado-tasks-'+now()+'.csv',text:writeTaskCsv(rows)}))notify('Task CSV saved');
        break;
      }
      case 'import':await importBackup();break;
      case 'import-tasks':await previewTaskFile();break;
      case 'import-calendar':await previewCalendarImport();break;
      case 'dismiss-backup':
        await commit([put('settings',{...preferences(),backupDismissed:now()})]);break;
      case 'confirm-tasks':{
        if(!fileDraft)break;
        const draft=fileDraft;
        await commit([...draft.lists.map(l=>put('list',l)),...draft.tasks.map(t=>put('task',t))]);
        fileDraft=null;closeSheet();notify(draft.tasks.length+' tasks imported');break;
      }
      case 'import-confirm':
        if(!importDraft)break;
        await native('commit',{replace:true,upsert:importDraft,drop:[]});importDraft=null;
        for(const key of drafts.keys())if(key.startsWith('task:'))drafts.delete(key);
        persistDrafts();
        state.scope='all';await reload();missedDirty=true;closeSheet();notify('Backup restored');break;
      case 'notifications':{const status=await native('notifications');if($('notification-status'))$('notification-status').textContent=status;break;}
    }
  });
}
document.addEventListener('click',onAction);
const dropTarget=e=>e.target.closest(state.mode==='week'?'[data-plan-row], #calendar [data-action=date]':'[data-plan-row]');
let markedDrop=null;
function clearDrop(){
  markedDrop?.classList.remove('drop-target');
  markedDrop=null;
}
document.addEventListener('dragstart',e=>{
  const handle=e.target.closest('[data-action=plan-task][draggable]');
  if(!handle||!planningContext())return;
  draggedTask=handle.dataset.id;
  e.dataTransfer.setData('application/x-daybook-task',draggedTask);
  e.dataTransfer.effectAllowed='move';
});
document.addEventListener('dragover',e=>{
  if(!draggedTask)return;
  const target=dropTarget(e);
  if(!target||target.dataset.planRow===draggedTask){clearDrop();return;}
  e.preventDefault();e.dataTransfer.dropEffect='move';
  if(target!==markedDrop){clearDrop();markedDrop=target;target.classList.add('drop-target');}
});
document.addEventListener('drop',e=>{
  const target=dropTarget(e), id=draggedTask;
  if(!id||!target||e.dataTransfer.getData('application/x-daybook-task')!==id)return;
  draggedTask='';clearDrop();e.preventDefault();
  if(target.dataset.planRow){
    const box=target.getBoundingClientRect();
    void work(()=>arrangeTask(id,target.dataset.planRow,e.clientY>box.top+box.height/2));
  }else if(target.dataset.id!==data.task.get(id)?.planned)void work(()=>movePlannedTask(id,target.dataset.id));
});
document.addEventListener('dragend',()=>{draggedTask='';clearDrop();});
document.addEventListener('input',e=>{
  if(e.target.form===editor?.form)scheduleDraftSave();
  if(e.target.id==='inline-title'){
    state.inlineDraft=e.target.value;if(!state.inlineDraft.trim()){state.inlineLiteral=false;state.inlineFields=[];}
    syncInline();scheduleDraftSave();
  }
  if(e.target.id==='capture-title'||e.target.id==='capture-plan')capturePreview();
  if(e.target.id==='search-field'){searchQuery=e.target.value;clearTimeout(searchTimer);searchTimer=setTimeout(()=>renderSearch(searchQuery),110);}
  if(e.target.form?.id==='task-form'&&/^(repeat|interval|due|planned|reminder|missed)/.test(e.target.name))repeatPreview();
});
document.addEventListener('change',e=>{
  if(e.target.form?.id==='settings-form')applyTheme();
  if(e.target.form?.id==='plan-form')previewPlan();
  if(e.target.form?.id==='event-form'){
    if(e.target.name==='preset')updateEventPreset();
    if(e.target.name==='allDay')updateEventTime();
  }
  if(e.target.form===editor?.form)scheduleDraftSave();
  if(e.target.id==='inline-due'){state.inlineDue=e.target.value;syncInline();scheduleDraftSave();}
  if(e.target.id==='inline-list'){state.inlineList=e.target.value;syncInline();scheduleDraftSave();}
  if(e.target.id==='capture-list')$('capture-list-override').value='yes';
  if(['capture-smart','capture-list','capture-plan'].includes(e.target.id))capturePreview();
  if(e.target.id==='capture-template'){
    const template=data.template.get(e.target.value);
    if(template){$('capture-title').value=template.title;capturePreview();}
  }
  if(e.target.form?.id==='task-form'){
    if(e.target.name==='list')updateSections(e.target.form);
    if(/^(repeat|interval|due|planned|reminder|missed)/.test(e.target.name))repeatPreview();
  }
  if(e.target.form?.id==='filter-form')renderSearch($('search-field').value);
  if(e.target.form?.id==='share-form')renderShare();
  if(e.target.id==='batch-operation'){$('batch-date').hidden=e.target.value!=='plan';$('batch-list').hidden=e.target.value!=='move';}
});
document.addEventListener('keydown',e=>{
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&!e.altKey&&state.ready){e.preventDefault();openSearch();return;}
  if(e.target.id==='capture-title'&&e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();$('capture-form').requestSubmit();return;}
  if(e.key.toLowerCase()==='n'&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!$('sheet').open&&!e.target.matches('textarea,input,[contenteditable]')&&state.ready){
    e.preventDefault();openCapture();
  }
});
document.addEventListener('submit',e=>{
  e.preventDefault();const form=e.target,submitTarget=e.submitter?.value;
  syncDay();
  work(async()=>{
    if (form.id === 'inline-form') {
      const raw = new FormData(form).get('title');
      const {title,listId,planned,due,reminder,tags}=inlinePreview(raw);
      if (!title) throw new Error('Enter a task title.');
      const task=makeTask(title,{listId,planned,due,reminder,tags:[...new Set(tags)]});
      const snapshot=[state.inlineDraft,state.inlineDue,state.inlineList,state.inlineLiteral,state.inlineFields];
      // A slow write must preserve what was typed while it was in progress.
      await commit([put('task',task)]);
      if(snapshot.every((value,i)=>value===[state.inlineDraft,state.inlineDue,state.inlineList,state.inlineLiteral,state.inlineFields][i]))resetInline();
      $('inline-title')?.focus({preventScroll:true});
      notify(planned ? 'Task added for ' + (planned === now() ? 'today' : showDate(planned)) : 'Task added to ' + listName(listId), async () => {
        await commit([], [remove('task', task.id)]);
        notify('Capture undone');
      });
      if(reminder)await native('notifications');
      return;
    }
    if(form.id==='link-form'){
      const formData=new FormData(form), url=httpsLink(formData.get('url'));
      if(!url)throw new Error('Paste an HTTPS link without embedded credentials.');
      const task=makeTask(formData.get('title').trim()||url.hostname,{notes:url.href,listId:formData.get('list')});
      await commit([put('task',task)]);closeSheet();
      notify('Link saved as a task',async()=>{await commit([], [remove('task',task.id)]);notify('Link capture undone');});return;
    }
    if(form.id==='plan-form'){
      const values=new FormData(form);
      await movePlannedTask(form.dataset.id,values.get('day'),values.get('scope')||'plan',values.has('shiftAlerts'));return;
    }
    if(form.id==='event-form'){await handOffEvent(form,submitTarget);return;}
    if(form.id==='bulk-form'){await editBatch(form);return;}
    if(form.id==='focus-form'){
      const f=new FormData(form), minutes=Number(f.get('minutes'));
      if(!Number.isInteger(minutes)||minutes<1||minutes>180)throw new Error('Choose a session from 1 to 180 minutes.');
      await startFocus('work',minutes,f.get('task'));return;
    }
    if(form.id==='filter-form'){
      const f=new FormData(form), pref=preferences(), name=f.get('filterName').trim(), filters=pref.filters;
      if(!name)throw new Error('Name the filter first.');
      if(!activeFilter&&filters.length>=20)throw new Error('Remove an existing saved filter first.');
      const next={id:activeFilter?.id||crypto.randomUUID(),name,query:f.get('query'),listId:f.get('filterList'),status:f.get('filterStatus'),important:f.has('important')};
      await commit([put('settings',{...pref,filters:[...filters.filter(x=>x.id!==next.id),next]})]);openFilter(next);notify('Filter saved');return;
    }
    if(form.id==='capture-form'){
      const editorKey=editor?.key;
      const values=new FormData(form), titles=values.get('title').split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
      if(!titles.length)throw new Error('Enter a task title.');
      if(titles.length>200||titles.some(t=>t.length>500))throw new Error('Use up to 200 lines with at most 500 characters per task.');
      const incoming=sharedDraftFile(values.get('sharedFile'));
      if(incoming&&titles.length!==1)throw new Error('Use one title for a task with a shared file.');
      const template=titles.length===1?data.template.get($('capture-template')?.value):null;
      const created=titles.map(title=>{
        const parsed=titles.length===1?captureFields(values.get('title')):null;
        const explicitPlan=values.get('plan'), listId=$('capture-list-override').value?values.get('list'):parsed?.list||values.get('list');
        const reminder=parsed?.reminder?(explicitPlan||parsed.reminder.slice(0,10))+parsed.reminder.slice(10):'';
        return makeTask(parsed?.title||title,{listId,planned:explicitPlan||parsed?.planned||'',reminder,
          attachments:incoming?[incoming.id]:[],notes:template?.notes||'',steps:template?.steps||[],tags:[...new Set([...(template?.tags||[]),...(parsed?.tags||[])])].slice(0,30)});
      });
      await commit([...created.map(t=>put('task',t)),...(incoming?[put('attachment',{...incoming,incoming:true})]:[])]);
      const stillEditing=editor?.form===form;
      finishEditor(editorKey);if(stillEditing)closeSheet();
      notify(created.length===1?'Added to '+listName(created[0].listId):created.length+' tasks added',async()=>{
        await commit([], [...created.map(t=>remove('task',t.id)),...(incoming?[remove('attachment',incoming.id)]:[])]);notify('Capture undone');
      });
      if(created.some(t=>t.reminder))await native('notifications');
    }else if(form.id==='task-form'){
      const previous=data.task.get(form.dataset.id), t=fieldsFromForm(form,previous);
      if(!t.title)throw new Error('Enter a task title.');
      if(t.reminder&&!localMoment(t.reminder))throw new Error('Choose a valid reminder date and time.');
      if(isAndroid&&(form.elements.latitude.value||form.elements.longitude.value)&&!t.location)throw new Error('Enter both coordinates and a radius from 150 to 5,000 metres.');
      if(!canParent(t.id,t.parentId,data.task))throw new Error('This task has an invalid parent.');
      const updated=auditEdit(previous,t.listId===previous.listId&&t.section===previous.section?t:{...t,rank:0});
      await commit([put('task',updated)]);
      const stillEditing=editor?.form===form;
      finishEditor('task:'+t.id);if(stillEditing)closeSheet();notify('Task saved');
      if((t.reminder&&t.reminder!==previous.reminder)||(t.extraReminders.length&&JSON.stringify(t.extraReminders)!==JSON.stringify(previous.extraReminders)))await native('notifications');
    }else if(form.id==='list-form'){
      const values=new FormData(form),name=values.get('name').trim();
      if(!name)throw new Error('Enter a list name.');
      const id=form.dataset.id||crypto.randomUUID();
      const details=listDetails({group:values.get('group'),sections:values.get('sections').split(/\r?\n/),sort:values.get('sort'),grocery:values.has('grocery')});
      const detached=tasks().filter(t=>t.listId===id&&t.section&&!details.sections.includes(t.section)).map(t=>put('task',{...t,section:'',rank:0}));
      const color=COLORS.includes(values.get('color'))?values.get('color'):'pine';
      await commit([put('list',{id,name,color,favorite:values.has('favorite'),...details}),...detached]);
      state.scope=id;state.mode='day';state.rail=false;render();closeSheet();notify('List saved');
    }else if(form.id==='settings-form'){
      const f=new FormData(form), pref=preferences(), quietStart=f.get('quietStart'),quietEnd=f.get('quietEnd');
      if(Boolean(quietStart)!==Boolean(quietEnd)){
        form.elements.quietStart.closest('details').open=true;
        form.elements.quietStart.focus();
        throw new Error('Set both quiet hours times or clear both.');
      }
      if(pref.carry!==f.get('carry'))carryoverDay='';
      const backupInterval=Number(f.get('backupInterval'));
      await commit([put('settings',{...pref,backupInterval,backupSince:pref.backupSince||(backupInterval?now():''),
        theme:f.get('theme'),density:f.get('density'),defaultList:f.get('defaultList'),
        palette:settingsDetails({palette:f.get('palette')}).palette,calendarListColors:f.has('calendarListColors'),
        reminderPrivacy:f.has('private'),quietStart,quietEnd,carry:f.get('carry'),vacationUntil:f.get('vacationUntil'),
        highContrast:f.has('highContrast'),largeText:f.has('largeText'),firstDay:f.get('firstDay')})]);closeSheet();notify('Settings saved');
    }
  });
});
function handleLaunch(event){
  if(!state.ready){state.launch=event;return;}
  if(event.event==='today'){
    if(state.busy){pendingLaunch.push(event);return;}
    closeSheet();state.mode='day';state.scope='all';state.rail=false;setDate(now(),true);return;
  }
  if(event.event==='quickAdd'||event.event==='showTask'||event.event==='sharedFile'||event.event==='openWidget'||event.event==='openFocus') {
    if(state.busy){pendingLaunch.push(event);return;}
    if(event.event==='openFocus'){openFocus();return;}
    if(event.event==='openWidget'){
      closeSheet();
      const [type,id]=event.source.split('/');
      state.scope=type==='list'&&data.list.has(id)?id:'all';state.mode='day';state.rail=false;setDate(now(),true);
      if(type==='filter'){
        const filter=preferences().filters.find(item=>item.id===id);
        if(filter)openFilter(filter);
      }
      return;
    }
    if(event.event==='quickAdd'){openCapture(false,{title:event.text||''},event.text?'capture:'+crypto.randomUUID():'capture');return;}
    if(event.event==='sharedFile') {
      const file=sharedDraftFile(event.file);
      if(file)openCapture(false,{title:file.name.replace(/\.(png|jpe?g|webp|pdf)$/i,'').trim()||'Shared file',file},'capture:'+file.id);
      return;
    }
  }
  if(event.event==='showTask'){
    if(data.task.has(event.id))openTask(event.id);else notify('This task is unavailable on this device');
    return;
  }
  if(event.event==='resumed'){checkDay();refreshMissed();return;}
  if(event.event==='shareError'){notify(event.message||'The shared file could not be read.');return;}
  if(event.event==='workspaceChanged'||event.event==='completeTask')void applyNativeChange(event);
}
async function applyNativeChange(event) {
  while(state.busy) await new Promise(resolve=>setTimeout(resolve,50));
  await work(async()=>{
    if(event.event==='workspaceChanged'){await reload();missedDirty=true;}
    else if(scopedActive(data.task.get(event.id)||{deleted:true})) await toggleComplete(event.id);
  });
}
addEventListener('daybook-native',e=>handleLaunch(e.detail));
addEventListener('pagehide',flushDrafts);
addEventListener('blur',flushDrafts);
document.addEventListener('visibilitychange',()=>{if(document.hidden)flushDrafts();else {checkDay();refreshMissed();}});
addEventListener('focus',()=>{checkDay();refreshMissed();});
setInterval(()=>{if(!document.hidden)refreshMissed();},60000);
async function boot(){
  $('agenda').replaceChildren($('loading-template').content.cloneNode(true));
  try{
    await reload();
    draftButton();
    const launch=await native('ready');hostReady=true;if(launch?.event)handleLaunch(launch);
    if(state.launch){handleLaunch(state.launch);state.launch=null;}
    checkDay();refreshMissed();
  }catch(error){
    $('agenda').innerHTML='<div class="load-error"><h2>Could not open Kritado</h2><p>'+escape(error.message)+'</p><button class="primary" data-action="retry">Try again</button></div>';
    state.ready=false;
  }
}
boot();
