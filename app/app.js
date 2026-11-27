import {createPlanningPanel,planningAiEnabled,setPlanningAi} from './planning-panel.js';
import {calendarForm,updateEventPreset,updateEventTime,handOffEvent} from './calendar-handoff.js';
import {activeWelcomeSteps,welcomeExample} from './welcome.js';
import {$,escape,fmt,longDate,now,weekDayFormat,timeFormat,formatClock,formError} from './ui.js';
import {oneDriveSettings} from './sync-ui.js';
import {protectedBackup,protectBackup,unlockBackup,base64Bytes} from './backup.js';
import {data,loadWorkspace,commitWorkspace} from './workspace.js';
import { native, isAndroid, isIOS, isWindows } from './native.js';
import {Journal, journalHasContent, journalKey, journalKind, withJournalBody, MAX_ENTRIES_PER_DAY} from './journal.js';
import {journalArticle, journalBodyHtml, journalDetailsText, journalHtml} from './journal-format.js';
import {
  DAYS, COLORS, DEFAULT_LIST_COLOR, normalizeListColor, MAX_FILE, MAX_BACKUP, calendarIndex, dayKey, dateOf, shiftDay, shiftMonth, weekStart,
  showDate, validDay, makeTask, makeJournal, quickCapture, nextOccurrence, moveOccurrence, repeatForecast, matches, readBackup, daysBetween
} from './model.js';
import { MAX_JOURNAL_BODY, MAX_JOURNAL_TASKS, MAX_JOURNAL_FILES, APP_PALETTES, normalizePalette, journalMetadata, journalTemplates, taskDetails, listDetails, settingsDetails, listTemplate, localMoment, canPreviewImage, readTaskFile, writeTaskCsv, taskFingerprint, reorderTask, canParent, auditEdit, completeHistoryNotes } from './phase1.js';
import {loadDrafts,writeDrafts,parseDrafts,removeRetiredTaskFields,encodeDrafts,clearLocalDrafts,readEditor,writeEditor} from './drafts.js';

import {readCalendarFile,httpsLink,taskNotesText,taskNotesMarkdown,journalText} from './handoff.js';

const locale = new Intl.Locale(Intl.DateTimeFormat().resolvedOptions().locale);
const localFirstDay = (locale.getWeekInfo?.()?.firstDay ?? locale.weekInfo?.firstDay ?? 1) % 7;
const calendarWeekStart = date => {
  const setting=preferences().firstDay;
  return weekStart(date,setting==='sun'?0:setting==='mon'?1:localFirstDay);
};
const state = { date:now(), day:now(), followToday:true, mode:'day', scope:'all', rail:false, datesOpen:false, inlineDraft:'', inlineDue:'', inlineList:null, inlineLiteral:false, inlineFields:[], limit:50, busy:false, ready:false };
const journal=new Journal(data.journal,entry=>{
  if(!data.journal.has(entry.id))assertJournalRoom(entry.day);
  return commit([put('journal',entry)]);
},paintJournalStatus);
let journalReturn=null, journalRollover=false, journalShowAdded=false;
let reviewMode='', reviewLimit=15;
let journalView='day', libraryMode='all', libraryTag='', libraryLimit=24;
const reviewDismissed=new Set();
let androidBackEnabled=false;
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
let searchQuery = '', searchLimit=60;
const put = (kind,value) => ({kind,value});
const remove = (kind,id) => ({kind,id});
const preferences = () => {
  const saved=data.settings.get('preferences');
  return {id:'preferences',theme:'system',density:'comfortable',defaultList:'',reminderPrivacy:false,
    ...settingsDetails({}),...saved,palette:normalizePalette(saved?.palette)};
};
const tasks = () => [...data.task.values()];
const planner=createPlanningPanel({tasks,lists:()=>[...data.list.values()].filter(l=>!l.deleted),calendarWeekStart,preferences,dialog,sheetHeader});
const listName = id => data.list.get(id)?.name || 'Inbox';
const listColor = id => data.list.has(id)?normalizeListColor(data.list.get(id).color):'';
const listDot = color => color?'<i class="list-dot '+color+'" aria-hidden="true"></i>':'';
const counts = rows => rows.length;
const selected = (a,b) => a === b ? ' selected' : '';
const checked = value => value ? ' checked' : '';
const scopeTitle = () => ({
  all:'All tasks', inbox:'Inbox', unscheduled:'Unscheduled', completed:'Completed', trash:'Trash', journal:'Journal'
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

const drafts=isAndroid?loadDrafts():new Map();
let draftsReady=false;
function restoreInline() {
  const inlineSaved=drafts.get('inline')?.inline;
  if(!inlineSaved)return;
  state.inlineDraft=typeof inlineSaved.title==='string'?inlineSaved.title.slice(0,500):'';
  state.inlineDue=validDay(inlineSaved.due)?inlineSaved.due:'';
  state.inlineList=typeof inlineSaved.list==='string'?inlineSaved.list:null;
  state.inlineLiteral=inlineSaved.literal===true;
  state.inlineFields=Array.isArray(inlineSaved.fields)?inlineSaved.fields.filter(key=>typeof key==='string').slice(0,32):[];
}
if(isAndroid)restoreInline();
let editor=null, draftTimer=0, storageWarning=false;
const pendingLaunch=[];
let dayTimer=0, carryoverDay='', missed=[], missedRefresh=0, missedDirty=true, missedLoading=false, missedRead=0, hostReady=false;
function draftButton() {
  const button=$('drafts-button');
  button.hidden=!drafts.size;
  button.textContent='Drafts'+(drafts.size>1?' ('+drafts.size+')':'');
}
async function persistDrafts() {
  clearTimeout(draftTimer);
  draftButton();
  if(!draftsReady)return;
  try {
    if(isAndroid)writeDrafts(drafts);
    else await native('writeDrafts',{drafts:encodeDrafts(drafts)});
    storageWarning=false;
  }catch{
    if(!storageWarning)notify('Could not save drafts on this device. Save edits before quitting.');
    storageWarning=true;
  }
}
async function openProtectedDrafts() {
  if(draftsReady)return;
  if(isAndroid){
    if(removeRetiredTaskFields(drafts))writeDrafts(drafts);
    draftsReady=true;return;
  }
  const saved=await native('readDrafts');
  const previous=saved===null?loadDrafts():parseDrafts(saved);
  const cleaned=removeRetiredTaskFields(previous);
  if(cleaned||(saved===null&&previous.size))await native('writeDrafts',{drafts:encodeDrafts(previous)});
  clearLocalDrafts();
  for(const [id,draft] of previous)drafts.set(id,draft);
  restoreInline();
  draftsReady=true;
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
  appearance.palette=normalizePalette(palette);
  appearance.theme=mode==='dark'||(mode==='system'&&systemDark.matches)?'dark':'light';
  appearance.density=fields?.density.value||saved.density;
  appearance.contrast=(fields?.highContrast.checked??saved.highContrast)?'high':'normal';
  appearance.text=(fields?.largeText.checked??saved.largeText)?'large':'normal';
  if(isIOS)void native('appearance',{
    background:getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(),
    dark:appearance.theme==='dark'
  }).catch(()=>{});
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
function syncBackNavigation() {
  if(!isAndroid)return;
  const enabled=$('sheet').open||state.rail||(state.scope==='journal'&&(preferences().home!=='journal'||Boolean(journalReturn)));
  if(enabled===androidBackEnabled)return;
  androidBackEnabled=enabled;
  void native('handleBack',{enabled}).catch(()=>{});
}
function dialog(content, focus) {
  importDraft=null;
  void journal.flushAll();
  flushDrafts();editor=null;stopMedia();
  const sheet = $('sheet');
  if (!sheet.open) sheetReturn = document.activeElement;
  for(const photo of $('sheet-content').querySelectorAll('[data-photo]'))journalMediaObserver?.unobserve(photo);
  $('sheet-content').innerHTML = content;
  sheet.classList.toggle('task-editor', Boolean($('task-form')));
  sheet.classList.toggle('welcome-sheet', Boolean($('welcome-flow')));
  if (!sheet.open) sheet.showModal();
  syncBackNavigation();
  applyTheme();
  requestAnimationFrame(() => $(focus || 'sheet-title')?.focus());
}
function sheetHeader(title, eyebrow) {
  return '<header class="sheet-header"><div>'+(eyebrow?'<div class="eyebrow">'+escape(eyebrow)+'</div>':'')+
    '<h2 id="sheet-title" tabindex="-1">'+escape(title)+'</h2></div><button type="button" class="icon" data-action="close" aria-label="Close">×</button></header>';
}
function currentSheet(element){return element.isConnected&&$('sheet').open;}
function closeSheet(){
  if($('sheet').open){flushDrafts();editor=null;$('sheet').close();applyTheme();}
}
$('sheet').addEventListener('cancel', event => {
  if(welcomeIsOpen()){event.preventDefault();finishWelcome();return;}
  flushDrafts();editor=null;
});
$('sheet').addEventListener('close', () => {
  if(!$('sheet').open){
    importDraft=null;
    if($('backup-password'))$('sheet-content').replaceChildren();
  }
  syncBackNavigation();applyTheme();stopMedia();clearInterval(focusInterval);focusInterval=0;
  if(sheetReturn?.isConnected&&!sheetReturn.closest('[hidden]'))sheetReturn.focus();
  else if(sheetReturn?.dataset.action==='task'&&state.scope==='journal'){
    [...$('journal-context').querySelectorAll('[data-action=task]')].find(row=>row.dataset.id===sheetReturn.dataset.id)?.focus();
  }
});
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
  try {
    await commitWorkspace(upsert, drop, (previous,next)=>journal.recordChanged(previous,next));
    cloudSync.schedule();
  } catch(error) {
    if(error.message.startsWith('This task changed outside'))await reload();
    throw error;
  }
  if(upsert.some(r=>r.kind==='task'&&(r.value.reminder||r.value.extraReminders?.length||missed.some(item=>item.id===r.value.id)))||drop.some(r=>r.kind==='task'))missedDirty=true;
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
  if (preferences().home==='journal' && state.scope==='journal') {
    $('rail-contents').innerHTML='<div class="rail-section"><button class="scope active" data-action="journal-open" aria-current="page"><span class="ui-icon icon-journal" aria-hidden="true"></span>Journal</button><button class="scope" data-action="journal-month"><span class="ui-icon icon-calendar" aria-hidden="true"></span>Calendar</button></div>';
    $('rail').classList.remove('open');
    $('rail-scrim').hidden=true;
    syncBackNavigation();
    return;
  }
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
    scopeButton('journal','Journal','',null,'ui-icon icon-journal') +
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
  syncBackNavigation();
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
  if(state.scope==='journal'){
    $('calendar-heading').innerHTML='<div class="heading-main"><h1 id="journal-heading" tabindex="-1">Journal</h1><p class="heading-date">'+escape(longDate(state.date))+'</p></div>'+
      '<div class="calendar-tools journal-date-tools"><div class="date-controls">'+
      '<button type="button" class="quiet" data-action="journal-back">Back</button>'+
      '<button type="button" class="quiet" data-action="today"'+(today?' hidden':'')+'>Today</button>'+
      '<button type="button" class="icon" aria-label="Previous day" data-action="previous"><span class="ui-icon icon-prev" aria-hidden="true"></span></button>'+
      '<label class="journal-date-label"><span class="sr-only">Journal date</span><input id="journal-date" type="date" value="'+escape(state.date)+'"></label>'+
      '<button type="button" class="icon" aria-label="Next day" data-action="next"><span class="ui-icon icon-next" aria-hidden="true"></span></button></div></div>';
    return;
  }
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
  const hasJournal=[...(journal.byDay.get(key)?.values()||[])].some(journalHasContent);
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
    (d?'<i class="marker due"></i>':'')+(done?'<i class="marker done"></i>':'')+(projected.length?'<i class="marker repeat-marker"></i>':'')+(hasJournal?'<i class="marker journal-marker"></i>':'')+'</div>';
  const first=c?.plan[0]||c?.due[0];
  const preview=(month||state.mode==='week')&&first
    ? '<span class="cell-preview '+(p?(useColors?listColor(first.listId):''):'due')+'">'+escape(first.title)+'</span>'
    : projected.length?'<span class="cell-preview projected">'+escape(projected[0].title)+'</span>':'';
  return '<button class="date-cell '+(month?'month-cell ':'')+(outside?'outside ':'')+(selectedDay?'chosen ':'')+(current?'current':'')+
    '" aria-label="'+escape(longDate(key)+(p?', '+p+' planned':'')+(d?', '+d+' due':'')+(done?', '+done+' completed':'')+(projected.length?', '+projected.length+' repeat previews':'')+(hasJournal?', journal entry':''))+
    '" aria-pressed="'+selectedDay+'" tabindex="'+(selectedDay?0:-1)+'" data-action="date" data-id="'+key+'">'+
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
    [['plan','Planned'],['due','Due'],['done','Completed'],['repeat-marker','Repeat preview'],['journal-marker','Journal entry']].map(([marker,label])=>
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
function row(t, context='', children=[]) {
  const inlineChild=context==='subtask';
  const parentAttribute=inlineChild?' data-inline-parent="'+escape(t.parentId)+'"':'';
  const list=data.list.get(t.listId);
  const meta=[];
  if(list&&state.scope!==t.listId&&!(context==='agenda'&&groupToday())) meta.push('<span class="task-list">'+listDot(listColor(t.listId))+escape(list.name)+'</span>');
  if(t.due&&!t.completed) meta.push('<span class="'+(overdue(t)?'late':'')+'">'+(overdue(t)?'Overdue · ':'Due ')+escape(showDate(t.due)+(t.dueTime?' · '+formatClock(t.due,t.dueTime):''))+'</span>');
  if(t.plannedTime && !t.completed) meta.push('<span>'+escape(formatClock(t.planned,t.plannedTime,t.duration))+'</span>');
  else if(t.duration&&!t.completed) meta.push('<span>'+t.duration+' min</span>');
  if(t.habit&&!t.completed) meta.push('<span>Habit</span>');
  if(t.dailySelection&&t.dailySelection===now()&&scopedActive(t)&&(context!=='agenda'||groupToday()))
    meta.push('<span class="today-pick">In Today</span>');
  if(context==='agenda'&&groupToday()&&t.planned&&t.planned<state.date)meta.push('<span>Missed plan · '+escape(showDate(t.planned))+'</span>');
  if(!inlineChild&&t.parentId&&data.task.has(t.parentId)) meta.push('<span>Subtask of '+escape(data.task.get(t.parentId).title)+'</span>');
  if(t.grocery || t.aisle) meta.push('<span>'+escape([t.grocery,t.aisle].filter(Boolean).join(' · '))+'</span>');
  if(t.planned && (!t.completed && (context==='search' || inlineChild || state.scope==='inbox' || (state.mode==='day' && data.list.has(state.scope))))) meta.push('<span>Plan '+escape(showDate(t.planned))+'</span>');
  if(t.steps.length&&!scopedActive(t)) meta.push('<span>'+t.steps.filter(s=>s.done).length+'/'+t.steps.length+' steps</span>');
  if(t.repeat!=='none') meta.push('<span>'+(t.repeatPaused?'Repeat paused':'Repeats')+'</span>');
  if(t.skipped) meta.push('<span>Skipped</span>');
  if(t.completed) meta.push('<span>Done '+escape(showDate(dayKey(new Date(t.completed))))+'</span>');
  if(t.tags.length) meta.push('<span>'+escape(t.tags.slice(0,2).map(tag=>'#'+tag).join(' '))+'</span>');
  const active=scopedActive(t), showDetails=active&&!inlineChild&&context!=='search'&&(t.steps.length||children.length);
  const planning=active&&context==='agenda';
  const expanded=showDetails&&expandedSteps.has(t.id);
  const detailCount=t.steps.length+children.length;
  const doneCount=t.steps.filter(step=>step.done).length+children.filter(child=>child.completed).length;
  const detailKind=children.length?(t.steps.length?'checklist and subtasks':'subtasks'):'checklist';
  return '<article class="task-row '+(t.completed?'completed':'')+(context==='manual'?' manual':'')+(inlineChild?' inline-subtask':'')+'"'+
    (planning?' data-plan-row="'+escape(t.id)+'"':'')+'>'+
    '<button class="check" data-action="'+(t.deleted?'restore':t.skipped?'task':'complete')+'" data-id="'+escape(t.id)+'" aria-label="'+
    escape((t.deleted?'Restore ':t.skipped?'Open skipped task ':t.completed?'Reopen ':'Complete ')+t.title)+'"'+parentAttribute+'><span aria-hidden="true">'+
    (t.deleted?'↶':t.completed?'✓':'')+'</span></button>'+
    '<button class="task-body" data-action="task" data-id="'+escape(t.id)+'"'+parentAttribute+'><span class="task-title">'+escape(t.title)+'</span>'+
    (meta.length?'<span class="task-meta">'+meta.join('')+'</span>':'')+'</button>'+
    (context==='manual' ? '<button class="icon order" data-action="order-up" data-id="'+escape(t.id)+'" aria-label="Move '+escape(t.title)+' up">↑</button><button class="icon order" data-action="order-down" data-id="'+escape(t.id)+'" aria-label="Move '+escape(t.title)+' down">↓</button>' : '')+
    (showDetails?'<button class="quiet step-toggle" data-action="expand-steps" data-id="'+escape(t.id)+'" aria-expanded="'+Boolean(expanded)+
      '" aria-label="'+escape((expanded?'Hide ':'Show ')+detailKind+' for '+t.title+', '+doneCount+' of '+detailCount+' done')+'">'+doneCount+'/'+detailCount+'</button>':'')+
    (planning?'<button class="icon plan-handle" data-action="plan-task" data-id="'+escape(t.id)+'"'+
      (isWindows?' draggable="true"':'')+' aria-label="Plan '+escape(t.title)+'" title="Plan task"><span class="ui-icon icon-plan" aria-hidden="true"></span></button>':'')+
    (!inlineChild&&!t.deleted?'<button class="icon star '+(t.priority?'starred':'')+'" data-action="star" data-id="'+escape(t.id)+'" aria-label="'+
    (t.priority?'Remove importance':'Mark important')+'" aria-pressed="'+t.priority+'">'+(t.priority?'★':'☆')+'</button>':'')+'</article>'+
    (expanded?'<div class="agenda-steps" role="group" aria-label="'+escape(detailKind+' for '+t.title)+'">'+t.steps.map((step,i)=>
      '<button class="quiet agenda-step" data-action="toggle-step" data-id="'+escape(t.id)+':'+i+'" aria-pressed="'+step.done+
      '"><span class="agenda-step-mark" aria-hidden="true">'+(step.done?'✓':'○')+'</span>'+escape(step.text)+'</button>').join('')+
      children.slice(0,20).map(child=>row(child,'subtask')).join('')+
      (children.length>20?'<button class="quiet" data-action="task" data-id="'+escape(t.id)+'">See all '+children.length+' subtasks</button>':'')+
      '</div>':'');
}
function defaultInlineList() {
  return data.list.has(state.scope)?state.scope:state.scope==='all'?preferences().defaultList:'';
}
function quickFieldMarkup(parsed, context) {
  return parsed.fields.map((field,i)=>{
    const name=field.kind==='planned'?'Plan · '+showDate(field.value):
      field.kind==='reminder'?'Reminder · '+formatClock(field.value.slice(0,10),field.value.slice(11)):
      field.kind==='repeat'?'Repeat · '+field.value:field.kind==='list'?'List · '+listName(field.value):'#'+field.value;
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
  const parsed=preferences().smartCapture?quickCapture(raw,[...data.list.values()],state.inlineFields):{title:raw.trim(),fields:[],tags:[]};
  if(preferences().keepCaptureText)parsed.title=raw.trim();
  const usable=state.inlineLiteral?null:parsed;
  return {parsed,title:usable?.title||raw.trim(),
    planned:usable?.planned||(state.scope==='all'?state.date:usable?.repeat?now():''), repeat:usable?.repeat||'none',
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
function agendaTasks(rows,date) {
  const isToday=date===now(), picks=[], due=[], planned=[], unfinished=[];
  const carry=isToday&&preferences().carry!=='hide';
  for(const task of rows){
    if(!scopedActive(task))continue;
    if(isToday&&task.dailySelection===date)picks.push(task);
    else if(task.planned===date)planned.push(task);
    else if(task.due&&(isToday?task.due<=date:task.due===date))due.push(task);
    else if(carry&&task.planned&&task.planned<date)unfinished.push(task);
  }
  return {picks:picks.sort(sortTasks),due:due.sort(sortTasks),planned:planned.sort(planSort),unfinished:unfinished.sort(sortTasks)};
}
function renderAgenda(visible,cells,forecast) {
  const childrenByParent=new Map();
  for(const task of data.task.values()){
    if(!task.parentId||task.deleted||task.skipped)continue;
    if(!childrenByParent.has(task.parentId))childrenByParent.set(task.parentId,[]);
    childrenByParent.get(task.parentId).push(task);
  }
  function section(label,rows,empty,accent='',context='',color='') {
    const slice=rows.slice(0,state.limit);
    return '<div class="agenda-group"><div class="group-head">'+listDot(color)+'<h3>'+escape(label)+'</h3>'+
      (rows.length?'<span class="group-count '+accent+'">'+counts(rows)+'</span>':'')+'</div>'+
      (rows.length?slice.map(t=>row(t,context,childrenByParent.get(t.id))).join(''):'<p class="group-empty">'+escape(empty)+'</p>')+
      (rows.length>slice.length?'<button class="quiet more" data-action="more">Show more</button>':'')+'</div>';
  }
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
    '<div class="agenda-tools">' + (state.scope==='all'||state.scope==='inbox'||isList?'<button class="quiet" data-action="overview">Overview</button>':'') +
    (state.scope==='all'&&date===now()?'<button class="quiet" data-action="suggest-today">Suggestions</button><button class="quiet" data-action="group-today" aria-pressed="'+groupToday()+'">Group by list</button>':'') + (isList ? '<button class="quiet" data-action="list-edit" data-id="' + escape(state.scope) + '">Edit list</button>' : '') +
    (activeView ? '<button class="quiet batch-select" data-action="bulk">Select</button>' : '') +
    (state.scope !== 'trash' ? '<button class="quiet share-action" data-action="share" aria-label="Share tasks"><span class="ui-icon icon-share" aria-hidden="true"></span><span>Share</span></button>' : '') +
    (activeView ? '<button class="icon" data-action="add-date" aria-label="Add a task with details" title="Add a task with details"><span class="ui-icon icon-more" aria-hidden="true"></span></button>' : '') + '</div></div>';
  let content='';
  if(state.scope==='trash'){
    content=section('Recently deleted',visible.filter(t=>t.deleted).sort((a,b)=>b.deleted-a.deleted),'Deleted tasks will appear here.')+journalTrash();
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
    const today=now();
    const order = sort === 'created' ? (a,b)=>b.created-a.created||a.id.localeCompare(b.id) :
      sort === 'today' ? (a,b)=>Number(b.dailySelection===today)-Number(a.dailySelection===today)||sortTasks(a,b) :
      sort === 'manual' ? manualSort : sort === 'title' ? nameSort :
      sort === 'due' ? (a,b) => (deadline(a) || 'z').localeCompare(deadline(b) || 'z') || sortTasks(a,b) : sortTasks;
    const groups = new Map([['',[]],...(list?.sections || []).map(s => [s,[]])]);
    for (const t of visible.filter(scopedActive).sort(order)) (groups.get(groupOf(t)) || groups.get('')).push(t);
    content = [...groups].filter(([name,rows]) => name || rows.length || groups.size === 1)
      .map(([name,rows]) => section(name || 'Tasks',rows,'No open tasks.','',sort === 'manual' ? 'manual' : '')).join('')+
      (completed.length?section('Completed',completed,''):'')+
      (visible.some(t=>t.skipped&&!t.deleted)?section('Skipped',visible.filter(t=>t.skipped&&!t.deleted),''):'');
  } else {
    const {picks,due,planned,unfinished}=agendaTasks(visible,date);
    const unplanned=visible.filter(t=>scopedActive(t)&&!t.planned&&!t.due&&(date!==now()||t.dailySelection!==date));
    const open=[...picks,...due,...planned,...unfinished];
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
      groups=(picks.length?section("Today's picks",picks,'','','agenda'):'')+
        (due.length?section(date===now()?'Due & overdue':'Due this day',due,'','urgent','agenda'):'')+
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
  if (!$('agenda-content')) $('agenda').innerHTML = '<div id="journal-slot"></div><div id="inline-slot"></div><div id="backup-slot"></div><div id="missed-slot"></div><div id="agenda-content"></div>';
  const input = $('inline-title');
  if (!activeView || !input) $('inline-slot').innerHTML = inline;
  else input.placeholder = context + '…';
  $('journal-slot').innerHTML=state.scope==='all'&&preferences().home!=='tasks'?journalAgendaRow(date):'';
  $('agenda-content').innerHTML=header+content;
  renderMissed();syncInline();
}
function render() {
  applyTheme();
  const inJournal=state.scope==='journal';
  const journalHome=inJournal&&preferences().home==='journal';
  document.documentElement.dataset.home=preferences().home;
  document.documentElement.classList.toggle('journal-home',journalHome);
  const search=document.querySelector('.search-open');
  search.setAttribute('aria-label',journalHome?'Find entries':'Find a task');
  search.querySelector('span:not(.ui-icon)').textContent=journalHome?'Find entries':'Search tasks';
  const all=journalHome?[]:tasks();
  $('journal-pane').hidden=!inJournal;
  $('agenda').hidden=inJournal;
  if(!inJournal&&journalReturn){
    journalReturn=null;
    void journal.flushAll();
  }
  const focus=document.activeElement?.closest('#rail, #calendar-heading, #calendar, #agenda, #journal-pane');
  const inputFocused = document.activeElement === $('inline-title');
  const anchor=focus?document.activeElement.dataset:null;

  renderRail(all);renderHeading();
  if(inJournal){$('calendar').hidden=true;renderJournalView(all);}
  else {
    journalMediaObserver?.disconnect();
    const visible=filterTasks(all), cells=calendarIndex(visible), range=calendarRange();
    const forecast=state.mode==='day'?new Map():repeatForecast(visible,range.first,range.last);
    renderCalendar(cells,forecast,range);renderAgenda(visible,cells,forecast);renderBackupDue();
  }
  if (inputFocused) $('inline-title')?.focus({preventScroll:true});
  if (anchor?.action) {
    const equivalent=[...document.querySelectorAll('[data-action]')].find(el=>el.dataset.action===anchor.action&&el.dataset.id===anchor.id&&el.dataset.inlineParent===anchor.inlineParent);
    if(equivalent?.getClientRects().length) equivalent.focus({preventScroll:true});
    else if (focus?.id==='agenda') $('agenda').querySelector('.task-body, #inline-title')?.focus({preventScroll:true});
  }
  if($('search-results')) renderSearch(searchQuery);
  if($('journal-search-form'))renderJournalSearch();
  planner.refresh();
}

function journalAgendaRow(day) {
  const count=journal.byDay.get(day)?.size||0;
  const preview=preferences().journalPreviews?journal.previews.get(day):'';
  const copy=preview||(count?count+(count===1?' entry':' entries'):
    day===now()?'Write about today':'Write about '+showDate(day));
  return '<button type="button" class="journal-agenda-row" data-action="journal-open">'+
    '<span class="ui-icon icon-journal" aria-hidden="true"></span><span><strong>Journal</strong>'+
    '<span class="journal-preview">'+escape(copy)+'</span></span><span class="ui-icon icon-next" aria-hidden="true"></span></button>';
}

function journalTrash() {
  const deleted=[...data.journal.values()].filter(entry=>entry.deleted);
  if(!deleted.length)return '';
  const rows=deleted.sort((a,b)=>b.deleted-a.deleted).slice(0,state.limit);
  return '<section class="agenda-group" aria-label="Journal entries"><div class="group-head"><h3>Journal entries</h3></div>'+
    rows.map(entry=>'<div class="journal-trash-row"><span>'+escape(longDate(entry.day)+' · '+timeFormat.format(new Date(entry.created)))+'</span>'+
      '<div class="journal-actions"><button type="button" class="quiet" data-action="journal-restore" data-id="'+escape(entry.id)+'">Restore entry</button>'+
      '<button type="button" class="quiet danger" data-action="journal-purge" data-id="'+escape(entry.id)+'">Delete permanently</button></div></div>').join('')+
    (deleted.length>rows.length?'<button type="button" class="quiet more" data-action="more">Show more</button>':'')+'</section>';
}

function openJournal(day=state.date,entryId='') {
  if(!state.ready)return;
  if(state.scope!=='journal'){
    const origin=$('sheet').open?sheetReturn:document.activeElement;
    journalReturn={scope:state.scope,mode:state.mode,date:state.date,followToday:state.followToday,
      datesOpen:state.datesOpen,limit:state.limit,scroll:window.scrollY,
      focusAction:origin?.dataset.action,focusId:origin?.dataset.id};
  }
  journalView='day';
  if(entryId)sheetReturn=null;
  closeSheet();
  Object.assign(state,{scope:'journal',mode:'day',rail:false});
  setDate(day,day===now());
  const field=entryId&&$('journal-field-'+entryId);
  if(field){
    if(field.hidden)toggleJournalReading(entryId);
    field.focus({preventScroll:true});
    field.closest('.journal-card').scrollIntoView({block:'nearest'});
  }
  else{window.scrollTo(0,0);$('journal-heading').focus({preventScroll:true});}
}

function startWriting(){
  if(journalView!=='day'){journalView='day';render();}
  const entries=journal.entries(state.date);
  let entry=entries.find(row=>row.type==='entry'&&!data.journal.has(row.id)&&!journal.text(row.id).trim()&&!journal.title(row.id));
  if(!entry){
    if(entries.length>=MAX_ENTRIES_PER_DAY){notify('This day already has '+MAX_ENTRIES_PER_DAY+' entries. Choose an existing entry to continue.');return;}
    entry=journal.start(state.date);
    render();
  }
  $('journal-field-'+entry.id)?.focus();
}

function captureJournalToday(){
  const today=now();
  const editing=()=>document.activeElement?.matches('.journal-text,.journal-title-field');
  if(state.scope!=='journal'||state.date!==today||journalView!=='day'||$('sheet').open||!editing()){
    openJournal(today);
    sheetReturn=null;
    startWriting();
  }
  if(isAndroid&&editing())void native('showKeyboard').catch(()=>{});
}
function leaveJournal() {
  void journal.flushAll();
  const previous=journalReturn;
  journalReturn=null;
  journalRollover=false;
  resetJournalReview();
  if(previous){
    const {scroll,focusAction,focusId,...view}=previous;
    Object.assign(state,view);
    render();
    requestAnimationFrame(()=>{
      window.scrollTo(0,scroll);
      const origin=[...document.querySelectorAll('[data-action]')].find(el=>el.dataset.action===focusAction&&el.dataset.id===focusId&&el.getClientRects().length);
      (origin||(focusAction==='scope'?document.querySelector('.mobile-nav [data-action=toggle-rail]'):null))?.focus({preventScroll:true});
    });
  }else{
    state.scope='all';state.mode='day';
    render();
  }
}

let lastJournalField='', journalCompleted=[];
function renderJournal(all) {
  const date=state.date, host=$('journal-entries');
  const activeDay=host.dataset.day===date;
  if(!activeDay){
    for(const photo of host.querySelectorAll('[data-photo]'))journalMediaObserver?.unobserve(photo);
    host.replaceChildren();
    host.dataset.day=date;
    lastJournalField='';
  }
  const saved=journal.byDay.get(date)?.size||0;
  const rows=journal.entries(date);
  if(!rows.some(entry=>entry.type==='entry')&&rows.length<MAX_ENTRIES_PER_DAY)rows.push(journal.start(date,true));
  $('journal-add').hidden=saved===0||rows.length>=MAX_ENTRIES_PER_DAY;
  $('journal-add').disabled=rows.some(entry=>!data.journal.has(entry.id)&&!journal.text(entry.id).trim()&&!journal.title(entry.id));
  $('journal-day-limit').hidden=rows.length<MAX_ENTRIES_PER_DAY;
  $('journal-rollover').hidden=!journalRollover;
  const live=new Map([...host.children].map(child=>[child.dataset.id,child]));
  for(const [i,entry] of rows.entries()){
    const id=entry.id, time=rows.length>1?' · '+timeFormat.format(new Date(entry.created)):'';
    let card=live.get(id);
    if(!card){
      card=document.createElement('article');
      card.className='journal-card';
      card.dataset.id=id;
      const fieldId='journal-field-'+escape(id);
      card.innerHTML='<header class="journal-entry-heading"><label class="journal-label" for="'+fieldId+'"></label>'+
        '<input class="journal-title-field" aria-label="Entry title" placeholder="Entry title" data-journal-title="'+escape(id)+'" maxlength="160" type="text"></header>'+
        '<div class="journal-editor-tools" aria-label="Text styling">'+journalFormatButtons(id)+
        '<button type="button" class="quiet journal-preview-toggle" data-action="journal-reading" data-id="'+escape(id)+'" aria-pressed="false" hidden>Read</button></div>'+
        '<div class="journal-reading journal-rich" hidden></div><textarea class="journal-text" id="'+fieldId+'" data-journal-id="'+escape(id)+'" maxlength="'+MAX_JOURNAL_BODY+
        '" rows="7" enterkeyhint="enter" autocapitalize="sentences" aria-describedby="'+fieldId+'-status"></textarea>'+
        '<div class="journal-actions journal-card-footer"><span id="'+fieldId+'-status" class="hint journal-status" role="status"></span>'+
        '<button type="button" class="quiet" data-action="journal-retry" data-id="'+escape(id)+'" hidden>Retry</button>'+
        '<button type="button" class="quiet" data-action="journal-details" data-id="'+escape(id)+'">Details</button>'+
        '<button type="button" class="quiet" data-action="journal-add-file" data-id="'+escape(id)+'">Attach</button>'+
        '<button type="button" class="quiet journal-follow-up" data-action="journal-create-task" data-id="'+escape(id)+'" hidden>Create task</button>'+
        '<button type="button" class="quiet" data-action="journal-entry-menu" data-id="'+escape(id)+'" hidden>Entry options</button></div>'+
        '<div class="journal-entry-metadata" hidden></div><div class="journal-entry-media" hidden></div><div class="journal-linked" hidden></div>'+
        '<p class="hint journal-limit" hidden>Journal entries can hold up to 40,000 characters.</p>';
      card.querySelector('textarea').value=journal.text(id);
    }
    card.querySelector('label').textContent=journalKind(entry)+(time||' for '+fmt(date,{weekday:'long',month:'long',day:'numeric'}));
    const title=card.querySelector('.journal-title-field');
    if(title!==document.activeElement&&title.value!==journal.title(id))title.value=journal.title(id);
    const field=card.querySelector('textarea');
    field.placeholder=entry.type==='daily'?'What happened today? What needs a follow-up?':
      entry.type==='weekly'?'What moved forward this week? What needs attention?':'Write about this day…';
    if(field!==document.activeElement&&field.value!==journal.text(id))field.value=journal.text(id);
    updateJournalCard(card,entry);
    card.querySelector('.journal-limit').hidden=field.value.length<MAX_JOURNAL_BODY;
    if(host.children[i]!==card)host.insertBefore(card,host.children[i]||null);
    live.delete(id);
    paintJournalStatus(id);
  }
  for(const card of live.values()){
    for(const photo of card.querySelectorAll('[data-photo]'))journalMediaObserver?.unobserve(photo);
    card.remove();
  }

  journalCompleted=[];
  if(preferences().home==='journal'){
    $('journal-context').replaceChildren();
    $('journal-review').hidden=true;
    $('journal-review').replaceChildren();
    return;
  }
  const added=[];
  for(const task of all){
    if(task.deleted)continue;
    if(task.completed&&dayKey(new Date(task.completed))===date)journalCompleted.push(task);
    if(task.created&&dayKey(new Date(task.created))===date)added.push(task);
  }
  journalCompleted.sort((a,b)=>b.completed-a.completed);
  added.sort((a,b)=>b.created-a.created);
  renderJournalReview(all);
  const minutes=journalCompleted.reduce((sum,task)=>sum+(task.focusMinutes||0),0);
  function contextRow(task,complete){
    return '<div class="journal-context-row">'+(complete?'<button type="button" class="check journal-reopen" data-action="complete" data-id="'+escape(task.id)+
      '" aria-label="Reopen '+escape(task.title)+'"><span aria-hidden="true">✓</span></button>':'')+
      '<button type="button" class="task-body" data-action="task" data-id="'+escape(task.id)+'"><span class="task-title">'+escape(task.title)+
      '</span><span class="task-meta">'+escape(listName(task.listId))+'</span></button></div>';
  }
  $('journal-context').innerHTML='<h2 id="journal-context-heading">Your day</h2>'+
    '<h3>Completed</h3>'+(journalCompleted.length?journalCompleted.map(task=>contextRow(task,true)).join(''):'<p class="hint">Nothing completed on this date.</p>')+
    (added.length?'<h3>Added</h3>'+added.slice(0,journalShowAdded?added.length:10).map(task=>contextRow(task,false)).join('')+
      (added.length>10?'<button type="button" class="quiet" data-action="journal-added">'+(journalShowAdded?'Show fewer':'Show all')+'</button>':''):'')+
    (minutes?'<p class="journal-focus"><strong>Focus</strong> '+minutes+' min</p>':'');
}

function paintJournalStatus(id) {
  const status=journal.status(id), field=$('journal-field-'+id);
  if(!field||$('journal-pane').hidden)return;
  const card=field.closest('.journal-card'), label=card.querySelector('.journal-status');
  const message={failed:'Not saved. Your text is still here.',saving:'Saving…',saved:'Saved on this device',empty:''}[status];
  if(label.textContent!==message)label.textContent=message;
  card.querySelector('[data-action=journal-retry]').hidden=status!=='failed';
}

function journalInput(field) {
  const id=field.dataset.journalId;
  if(!journal.input(id,field.value)){
    field.value=journal.text(id);
    field.closest('.journal-card').querySelector('.journal-limit').hidden=false;
    return;
  }
  field.closest('.journal-card').querySelector('.journal-limit').hidden=field.value.length<MAX_JOURNAL_BODY;
  const card=field.closest('.journal-card');
  const entry=data.journal.get(id)||journal.blank.get(id);
  if(entry)updateJournalCard(card,entry);
}

function stopOversizeJournalInput(event, text) {
  const field=event.target;
  if(field.matches('.journal-text')&&text&&field.value.length-(field.selectionEnd-field.selectionStart)+text.length>MAX_JOURNAL_BODY){
    event.preventDefault();
    field.closest('.journal-card').querySelector('.journal-limit').hidden=false;
  }
}

function insertCompletedTasks() {
  if(!journalCompleted.length){notify('Nothing completed on this date.');return;}
  const field=$('journal-field-'+lastJournalField)||$('journal-entries').lastElementChild?.querySelector('textarea');
  if(!field)return;
  const heading=fmt(state.date,{weekday:'short',month:'short',day:'numeric'});
  const nl=String.fromCharCode(10);
  const block=(field.value?nl+nl:'')+'Completed on '+heading+nl+journalCompleted.map(task=>'- '+task.title).join(nl);
  if(field.value.length+block.length>MAX_JOURNAL_BODY){
    field.closest('.journal-card').querySelector('.journal-limit').hidden=false;
    return;
  }
  field.focus();
  field.setSelectionRange(field.value.length,field.value.length);
  if(!document.execCommand('insertText',false,block)){
    field.setRangeText(block,field.value.length,field.value.length,'end');
    journalInput(field);
  }
}

async function changeJournalTrash(id,action) {
  if(action==='journal-delete'){
    if(!await journal.flush(id))return;
  }
  const saved=data.journal.get(id);
  if(!saved)return;
  if(action==='journal-purge'){
    if(saved.deleted&&confirm('Permanently delete this journal entry? This cannot be undone.')){
      const files=(saved.attachments||[]).filter(file=>!assetUsed(file,'',id));
      await commit([], [remove('journal',id),...files.map(file=>remove('attachment',file))]);
      notify('Journal entry permanently deleted');
    }
    return;
  }
  const deleting=action==='journal-delete';
  if(Boolean(saved.deleted)===deleting)return;
  if(!deleting&&(journal.byDay.get(saved.day)?.size||0)>=MAX_ENTRIES_PER_DAY)throw new Error('That date already has 20 journal entries.');
  const stamp=Date.now();
  const updated={...saved,updated:stamp,deleted:deleting?stamp:0};
  await commit([put('journal',updated)]);
  notify(deleting?'Journal entry moved to Trash':'Journal entry restored',async()=>{
    const current=data.journal.get(id);
    if(current?.deleted!==updated.deleted)return;
    await commit([put('journal',{...current,updated:Date.now(),deleted:saved.deleted})]);
    notify('Journal change undone');
  });
}

const moodLabels=['','Very low','Low','Okay','Good','Great'];
const imageTypes=new Set(['image/png','image/jpeg','image/webp']);
const attachmentLabel=id=>data.attachment.get(id)?.name;
const previewImage=asset=>asset&&imageTypes.has(asset.mime)&&canPreviewImage(asset.mime,asset.content)
  ?'data:'+asset.mime+';base64,'+asset.content:null;
const journalMediaObserver=typeof IntersectionObserver==='function'?new IntersectionObserver(records=>{
  for(const {target,isIntersecting} of records){
    if(!isIntersecting)continue;
    journalMediaObserver.unobserve(target);
    target.dataset.attempted='true';
    void native('asset',{id:target.dataset.photo}).then(asset=>{
      const src=previewImage(asset);
      const photo=target.querySelector('img');
      if(src&&target.isConnected&&photo){photo.src=src;photo.hidden=false;}
    }).catch(()=>{});
  }
},{rootMargin:'120px 0px'}):null;

function refreshJournalMarkup(node,markup) {
  if(node.journalMarkup!==markup){
    for(const photo of node.querySelectorAll('[data-photo]'))journalMediaObserver?.unobserve(photo);
    node.journalMarkup=markup;
    node.innerHTML=markup;
  }
  for(const photo of node.querySelectorAll('[data-photo]:not([data-attempted])'))journalMediaObserver?.observe(photo);
}

function renderJournalView(all) {
  $('journal-day').hidden=journalView!=='day';
  $('journal-library').hidden=journalView==='day';
  document.querySelector('[data-action=journal-review]').hidden=journalView!=='day';
  for(const button of document.querySelectorAll('.journal-views button')){
    button.setAttribute('aria-pressed',String(button.dataset.id===journalView));
  }
  if(journalView==='day')renderJournal(all);
  else renderJournalLibrary();
}

function renderJournalLibrary() {
  const onDay=now(), gallery=journalView==='gallery', tags=new Map();
  const entries=journal.search('','','',Infinity);
  for(const entry of entries)for(const tag of entry.tags||[])tags.set(journalKey(tag),tag);
  const tagOptions=[...tags].sort((a,b)=>a[1].localeCompare(b[1])).map(([key,label])=>
    '<option value="'+escape(key)+'"'+selected(libraryTag,key)+'>'+escape(label)+'</option>').join('');
  refreshJournalMarkup($('journal-filters'),'<div class="journal-library-tools"><div class="segmented" aria-label="Filter entries">'+
    [['all','All'],['favorites','Favorites'],['memories','On this day']].map(([id,label])=>'<button type="button" data-action="journal-filter" data-id="'+
      id+'" aria-pressed="'+(libraryMode===id)+'">'+label+'</button>').join('')+'</div>'+
    '<label class="journal-tag-filter"><span class="sr-only">Filter journal by tag</span><select id="journal-tag-filter">'+
    '<option value="">All tags</option>'+tagOptions+'</select></label></div>');
  const rows=[];
  let seen=0;
  const matched=entries.filter(entry=>
    (libraryMode!=='favorites'||entry.favorite)&&
    (libraryMode!=='memories'||(entry.day.slice(0,4)<onDay.slice(0,4)&&entry.day.slice(5)===onDay.slice(5)))&&
    (!libraryTag||entry.tags?.some(tag=>journalKey(tag)===libraryTag)));
  if(gallery){
    for(const entry of matched){
      for(const id of entry.attachments||[]){
        const file=data.attachment.get(id);
        if(!file)continue;
        seen++;
        if(rows.length<libraryLimit)rows.push('<article class="journal-gallery-tile">'+journalFileTile(file,entry)+
          '<button type="button" class="quiet" data-action="journal-view-entry" data-id="'+escape(entry.id)+'">'+
          escape(entry.title||longDate(entry.day))+'</button></article>');
        if(seen>libraryLimit)break;
      }
      if(seen>libraryLimit)break;
    }
  }else{
    let month='';
    for(const entry of matched.slice(0,libraryLimit)){
      if(entry.day.slice(0,7)!==month){
        month=entry.day.slice(0,7);
        rows.push('<h2 class="journal-month-heading">'+escape(fmt(entry.day,{month:'long',year:'numeric'}))+'</h2>');
      }
      rows.push('<article class="journal-timeline-row"><time datetime="'+entry.day+'">'+escape(fmt(entry.day,{day:'numeric',weekday:'short'}))+'</time>'+
        '<button type="button" class="journal-timeline-entry" data-action="journal-view-entry" data-id="'+escape(entry.id)+'">'+
        '<strong>'+escape(entry.title||journalKind(entry))+'</strong>'+
        (entry.body?'<span class="journal-preview">'+escape(journalExcerpt(entry.body,''))+'</span>':'')+
        (entry.tags?.length||entry.favorite||entry.attachments?.length?'<span class="journal-timeline-meta">'+
        escape([entry.favorite?'Favorite':'',...(entry.tags||[]),entry.attachments?.length?entry.attachments.length+' attached':''].filter(Boolean).join(' · '))+'</span>':'')+
        '</button></article>');
    }
    seen=matched.length;
  }
  const empty=libraryMode==='memories'?'No memories for this date in earlier years.':gallery?'No saved attachments in this view.':'No entries in this view.';
  refreshJournalMarkup($('journal-library-rows'),(rows.length?'<div class="'+(gallery?'journal-gallery':'journal-timeline')+'">'+rows.join('')+'</div>':
    '<p class="group-empty">'+escape(empty)+'</p>')+(seen>libraryLimit?'<button type="button" class="outline" data-action="journal-library-more">Show more</button>':''));
}

function journalFileTile(file,entry) {
  const photo=imageTypes.has(file.mime), type=photo?'Photo':file.mime==='audio/webm'?'Voice note':'File';
  return '<button type="button" class="journal-file-tile" data-action="journal-file" data-id="'+escape(file.id)+'" data-entry="'+escape(entry.id)+'">'+
    (photo?'<div class="journal-photo" data-photo="'+escape(file.id)+'"><span aria-hidden="true">Photo</span><img alt="" hidden decoding="async"></div>':
      '<span class="journal-file-type">'+type+'</span>')+
    '<span class="journal-file-name">'+escape(file.name)+'</span></button>';
}

function updateJournalDetails(card,entry) {
  const field=card.querySelector('.journal-text'), output=card.querySelector('.journal-reading');
  const read=card.querySelector('[data-action=journal-reading]');
  read.hidden=!field.value.trim();
  if(read.hidden){output.hidden=true;field.hidden=false;read.textContent='Read';read.setAttribute('aria-pressed','false');}
  if(!output.hidden)refreshJournalMarkup(output,journalBodyHtml(field.value,entry.formatted));
  const metadata=card.querySelector('.journal-entry-metadata');
  const labels=[entry.favorite?'★ Favorite':'',entry.mood?moodLabels[entry.mood]:'',entry.place,...(entry.tags||[]),
    ...(entry.trackers||[]).map(row=>row.name+' · '+row.value)].filter(Boolean);
  metadata.hidden=!labels.length;
  refreshJournalMarkup(metadata,labels.map(label=>'<span>'+escape(label)+'</span>').join(''));
  const media=card.querySelector('.journal-entry-media');
  const tiles=(entry.attachments||[]).map(id=>data.attachment.get(id)).filter(Boolean);
  media.hidden=!tiles.length;
  refreshJournalMarkup(media,tiles.map(file=>journalFileTile(file,entry)).join(''));
}

const journalFormats=[
  ['bold','B','Bold'],['italic','I','Italic'],['heading','H','Heading'],
  ['bullet','•','Bulleted list'],['number','1.','Numbered list'],['quote','❞','Quote']
];

function journalFormatButtons(id,action='journal-format') {
  return journalFormats.map(([name,label,description])=>'<button type="button" class="quiet journal-format-'+name+
    '" data-action="'+action+'" data-id="'+escape(id)+'" data-style="'+name+'" aria-label="'+description+
    '" title="'+description+'">'+label+'</button>').join('');
}

function formatSelection(field,style) {
  const value=field.value, start=field.selectionStart, end=field.selectionEnd;
  const marker={bold:'**',italic:'*'}[style], offset=marker?start:start>0?value.lastIndexOf('\n',start-1)+1:0;
  const selection=value.slice(offset,end);
  const prefix={heading:'## ',bullet:'- ',number:'1. ',quote:'> '}[style];
  const inserted=marker?marker+selection+marker:selection.split('\n').map(line=>prefix+line).join('\n');
  const body=value.slice(0,offset)+inserted+value.slice(end);
  if(body.length>MAX_JOURNAL_BODY)throw new Error('The formatted text exceeds 40,000 characters.');
  return {body,caret:marker&&!selection?offset+marker.length:offset+inserted.length};
}

async function applyJournalFormat(id,style) {
  const field=$('journal-field-'+id), card=field?.closest('.journal-card');
  if(!card||!journalFormats.some(item=>item[0]===style))return;
  const {body,caret}=formatSelection(field,style);
  field.readOnly=true;
  try{
    await updateAnyJournalEntry(id,entry=>commit([put('journal',{...withJournalBody(entry,body),formatted:true})]));
    field.value=body;
    card.querySelector('.journal-reading').hidden=true;
    field.hidden=false;
    const toggle=card.querySelector('[data-action=journal-reading]');
    toggle.textContent='Read';toggle.setAttribute('aria-pressed','false');
    field.focus();
    field.setSelectionRange(caret,caret);
  }finally{field.readOnly=false;}
}

function toggleJournalReading(id) {
  const field=$('journal-field-'+id), card=field?.closest('.journal-card');
  if(!card||!field.value.trim())return;
  const output=card.querySelector('.journal-reading'), read=output.hidden;
  const button=card.querySelector('[data-action=journal-reading]');
  output.hidden=!read;field.hidden=read;
  button.textContent=read?'Write':'Read';
  button.setAttribute('aria-pressed',String(read));
  if(read)refreshJournalMarkup(output,journalBodyHtml(field.value,data.journal.get(id)?.formatted));
  else field.focus({preventScroll:true});
}

function openJournalDetails(id) {
  const entry=data.journal.get(id)||journal.blank.get(id);
  if(!entry||entry.deleted)return;
  const names=new Set();
  for(const prior of data.journal.values())if(!prior.deleted)for(const row of prior.trackers||[])names.add(row.name);
  const trackers=Array.from({length:8},(_,i)=>entry.trackers?.[i]||{});
  dialog(sheetHeader('Entry details')+'<form id="journal-details-form" data-id="'+escape(id)+'">'+
    '<label>Tags<input name="tags" maxlength="420" placeholder="Separate tags with commas" value="'+escape(entry.tags?.join(', '))+'"></label>'+
    '<label>Place<input name="place" maxlength="100" value="'+escape(entry.place)+'" placeholder="Optional place name"></label>'+
    '<label>Mood<select name="mood"><option value="0">Unspecified</option>'+moodLabels.slice(1).map((label,i)=>
    '<option value="'+(i+1)+'"'+selected(i+1,entry.mood)+'>'+label+'</option>').join('')+'</select></label>'+
    '<label class="check-label"><input type="checkbox" name="favorite"'+checked(entry.favorite)+'> Favorite</label>'+
    '<details class="detail-extra"'+(entry.trackers?.length?' open':'')+'><summary>Trackers</summary>'+
    '<p class="hint">Record a value such as pages read or distance walked.</p>'+
    '<datalist id="journal-tracker-names">'+[...names].sort().slice(0,150).map(name=>'<option value="'+escape(name)+'"></option>').join('')+'</datalist>'+
    trackers.map((row,i)=>'<div class="form-grid journal-tracker-row"><label>Tracker '+(i+1)+'<input name="tracker" list="journal-tracker-names" maxlength="45" value="'+
      escape(row.name)+'"></label><label>Value<input name="value" maxlength="100" value="'+escape(row.value)+'"></label></div>').join('')+
    '</details>'+formError()+formActions('Save details')+'</form>','sheet-title');
}

async function updateAnyJournalEntry(id,write) {
  if(!await journal.flush(id))throw new Error('Retry the journal save before continuing.');
  return journal.enqueue(()=>{
    const saved=data.journal.get(id), entry=saved||journal.blank.get(id);
    if(!entry||entry.deleted)throw new Error('This journal entry is unavailable.');
    if(saved)return write(entry);
    assertJournalRoom(entry.day);
    const stamp=Date.now();
    return write({...entry,created:stamp,updated:stamp});
  });
}

function journalFileSheet(id) {
  const entry=data.journal.get(id)||journal.blank.get(id);
  if(!entry||entry.deleted)return;
  dialog(sheetHeader('Entry attachments')+'<section id="journal-file-controls" data-entry="'+escape(id)+'">'+
    '<div class="journal-actions"><button type="button" class="outline" data-action="journal-pick-file" data-id="'+escape(id)+'">Choose file</button>'+
    '<button type="button" class="quiet" data-action="journal-pick-photo" data-id="'+escape(id)+'">Choose photo</button>'+
    (!isIOS?'<button type="button" class="quiet" data-action="journal-capture-photo" data-id="'+escape(id)+'">Take photo</button>'+
    '<button type="button" class="quiet" data-action="journal-record-audio" data-id="'+escape(id)+'">Record audio</button>':'')+'</div>'+
    '<p class="hint">Up to 5 MB per file.</p>'+formError()+
    ((entry.attachments||[]).length?'<div class="journal-entry-media">'+entry.attachments.map(key=>data.attachment.get(key))
      .filter(Boolean).map(file=>journalFileTile(file,entry)).join('')+'</div>':'')+'</section>','sheet-title');
  for(const photo of $('journal-file-controls').querySelectorAll('[data-photo]'))journalMediaObserver?.observe(photo);
}

async function addJournalAsset(id,asset) {
  await updateAnyJournalEntry(id,entry=>{
    const files=entry.attachments||[];
    if(files.length>=MAX_JOURNAL_FILES)throw new Error('This entry already has 25 attachments.');
    return commit([put('attachment',asset),put('journal',{...entry,attachments:[...files,asset.id],updated:Date.now()})]);
  });
  notify('File attached');
}

function assetUsed(id, skipTask='', skipEntry='') {
  return tasks().some(task=>task.id!==skipTask&&task.attachments?.includes(id))||
    [...data.journal.values()].some(entry=>entry.id!==skipEntry&&entry.attachments?.includes(id));
}

async function openJournalAsset(id,entryId) {
  const asset=await native('asset',{id});
  if(!asset)throw new Error('The file could not be found.');
  const photo=previewImage(asset), audio=asset.mime==='audio/webm'&&asset.content.startsWith('GkXf');
  dialog(sheetHeader(asset.name)+
    (photo?'<img class="attachment-preview" alt="'+escape(asset.name)+'" src="'+photo+'">':
      audio?'<audio class="capture-media" id="journal-voice" controls></audio>':'')+
    '<div class="form-actions"><button type="button" class="quiet danger" data-action="journal-remove-file" data-id="'+escape(id)+
    '" data-entry="'+escape(entryId)+'">Remove attachment</button><button type="button" class="primary" data-action="attachment-save" data-id="'+
    escape(id)+'">Save file</button></div>','sheet-title');
  if(audio){
    previewUrl=URL.createObjectURL(new Blob([decode64(asset.content)],{type:'audio/webm'}));
    $('journal-voice').src=previewUrl;
  }
}

function updateJournalCard(card,entry) {
  const saved=data.journal.has(entry.id);
  card.querySelector('[data-action=journal-entry-menu]').hidden=!saved;
  card.querySelector('[data-action=journal-create-task]').hidden=!saved&&!journal.text(entry.id).trim();
  const links=card.querySelector('.journal-linked');
  updateJournalDetails(card,entry);
  const ids=entry.taskIds||[];
  const markup=ids.length?'<span class="journal-linked-label">Linked tasks</span>'+ids.map(id=>{
    const task=data.task.get(id), label=task&&!task.deleted?task.title:task?'Task in Trash':'Task unavailable';
    return '<div class="journal-link-row">'+(task?
      '<button type="button" class="quiet journal-link-title" data-action="task" data-id="'+escape(id)+'">'+escape(label)+'</button>':
      '<span class="hint">'+label+'</span>')+
      '<button type="button" class="icon" data-action="journal-unlink" data-id="'+escape(entry.id)+'" data-task="'+escape(id)+
      '" aria-label="Unlink '+escape(label)+'">×</button></div>';
  }).join(''):'';
  links.hidden=!markup;
  if(links.dataset.markup!==markup){links.dataset.markup=markup;links.innerHTML=markup;}
}

function taskJournal(t, open=false) {
  const refs=journal.references(t.id);
  if(t.deleted&&!refs.length)return '';
  return '<details class="task-journal"'+(open?' open':'')+'><summary>Journal references'+(refs.length?' ('+refs.length+')':'')+'</summary>'+
    '<div class="journal-actions">'+(!t.deleted?'<button type="button" class="outline" data-action="journal-task-note" data-id="'+
    escape(t.id)+'">Add task note</button>':'')+'</div>'+
    (refs.length?'<ul class="detail-list">'+refs.map(entry=>'<li><button type="button" class="quiet" data-action="journal-view-entry" data-id="'+
      escape(entry.id)+'">'+escape(longDate(entry.day)+' · '+journalKind(entry)+' · '+timeFormat.format(new Date(entry.created)))+'</button></li>').join('')+
      '</ul>':'')+'</details>';
}

function journalSource(id) {
  const saved=data.journal.get(id);
  if(!saved||saved.deleted)throw new Error('This journal entry is unavailable.');
  return saved;
}

async function updateJournalEntry(id, write) {
  if(!await journal.flush(id))throw new Error('Retry the journal save before continuing.');
  await journal.enqueue(()=>write(journalSource(id)));
}

function journalMonth(anchor=state.date, focus='sheet-title') {
  const first=anchor.slice(0,7)+'-01', start=calendarWeekStart(first);
  const days=Array.from({length:7},(_,i)=>'<span class="journal-month-label">'+
    escape(weekDayFormat.format(dateOf(shiftDay(start,i))))+'</span>').join('');
  const cells=Array.from({length:42},(_,i)=>{
    const date=shiftDay(start,i);
    if(!validDay(date)||date.slice(0,7)!==first.slice(0,7))return '<span aria-hidden="true"></span>';
    const count=[...(journal.byDay.get(date)?.values()||[])].filter(journalHasContent).length;
    return '<button type="button" class="journal-month-cell" data-action="journal-month-day" data-id="'+date+
      '" aria-pressed="'+(state.date===date)+'" aria-label="'+escape(longDate(date)+(count?', '+count+(count===1?' entry':' entries'):''))+'">'+
      Number(date.slice(8))+(count?'<span class="journal-month-dot" aria-hidden="true"></span>':'')+'</button>';
  }).join('');
  dialog(sheetHeader('Journal calendar')+'<div class="journal-month-head">'+
    '<button type="button" class="icon" data-action="journal-month" id="journal-month-previous" data-id="'+shiftMonth(first,-1)+
    '" aria-label="Previous month"><span class="ui-icon icon-prev" aria-hidden="true"></span></button>'+
    '<strong aria-live="polite">'+escape(fmt(first,{month:'long',year:'numeric'}))+'</strong>'+
    '<button type="button" class="icon" data-action="journal-month" id="journal-month-next" data-id="'+shiftMonth(first,1)+
    '" aria-label="Next month"><span class="ui-icon icon-next" aria-hidden="true"></span></button></div>'+
    '<div class="journal-month-grid">'+days+cells+'</div>',focus||'sheet-title');
}

function openJournalSearch() {
  dialog(sheetHeader('Find journal entries')+
    '<form id="journal-search-form" role="search"><label>Search text<input type="search" id="journal-query" name="query" maxlength="200" autocomplete="off"></label>'+
    '<div class="form-grid"><label>From<input type="date" name="from"></label><label>Through<input type="date" name="to"></label></div>'+
    '</form><p class="hint" id="journal-search-count" role="status"></p><div id="journal-search-results" class="journal-results"></div>','sheet-title');
  renderJournalSearch();
}

function renderJournalSearch() {
  const form=$('journal-search-form');
  if(!form)return;
  const {query,from,to}=form.elements;
  const invalid=from.value&&to.value&&from.value>to.value;
  const hits=invalid?[]:journal.search(query.value,from.value,to.value,61);
  $('journal-search-count').textContent=invalid?'Choose an end date on or after the start date.':
    hits.length===61?'Showing the first 60 entries':hits.length===1?'1 entry':hits.length+' entries';
  const previews=preferences().journalPreviews;
  $('journal-search-results').innerHTML=hits.slice(0,60).map(entry=>{
    const excerpt=previews?journalExcerpt(entry.body,query.value):'';
    return '<button type="button" class="journal-result" data-action="journal-view-entry" data-id="'+escape(entry.id)+'">'+
      '<strong>'+escape(previews&&entry.title?entry.title:longDate(entry.day))+'</strong><small>'+escape(journalKind(entry)+' · '+timeFormat.format(new Date(entry.created)))+
      '</small>'+(excerpt?'<span class="journal-preview">'+escape(excerpt)+'</span>':'')+'</button>';
  }).join('');
}

function journalExcerpt(value,query) {
  const body=value.trim().replace(/\s+/g,' ');
  const start=Math.max(0,body.toLowerCase().indexOf(query.trim().toLowerCase())-24);
  return (start?'…':'')+body.slice(start,start+120)+(body.length>start+120?'…':'');
}

function openJournalExport() {
  dialog(sheetHeader('Export journal')+
    '<form id="journal-export-form"><div class="form-grid"><label>From<input type="date" name="from" required value="'+
    escape(state.date)+'"></label><label>Through<input type="date" name="to" required value="'+escape(state.date)+'"></label></div>'+
    '<label>File format<select name="format"><option value="txt">Plain text (.txt)</option><option value="md">Markdown (.md)</option><option value="html">Web page (.html)</option></select></label>'+
    '<label class="check-label" hidden><input type="checkbox" name="photos"> Embed attached photos</label>'+
    '<label class="check-label"><input type="checkbox" name="logNotes"> Include dated task notes</label>'+
    '<p class="hint">Anyone with this file can read it. To restore the workspace later, export a JSON backup in Settings.</p>'+
    formError()+formActions('Save export')+'</form>','sheet-title');
}

async function exportJournal(form) {
  const {from,to,format,logNotes,photos}=form.elements;
  if(!validDay(from.value)||!validDay(to.value)||from.value>to.value)throw new Error('Choose a valid date range.');
  const start=from.value, end=to.value, ext=['md','html'].includes(format.value)?format.value:'txt';
  const includeNotes=logNotes.checked, includePhotos=ext==='html'&&photos.checked;
  if(!await journal.flushAll())throw new Error('Retry your unsaved journal entries before exporting.');
  const entries=journal.search('',start,end,Infinity,entry=>includeNotes||entry.type!=='taskNote').reverse();
  if(!entries.length)throw new Error('No entries in this date range.');
  const sources=new Map();
  if(includePhotos){
    const ids=new Set(entries.flatMap(entry=>entry.attachments||[]));
    for(const id of ids)if(imageTypes.has(data.attachment.get(id)?.mime)){
      const src=previewImage(await native('asset',{id}));
      if(src)sources.set(id,src);
    }
  }
  const text=ext==='html'?journalHtml(entries,journalKind,attachmentLabel,id=>sources.get(id)):
    journalText(entries,ext==='md',journalKind,entry=>journalDetailsText(entry,attachmentLabel));
  if(await native('export',{name:'kritado-journal-'+start+'-to-'+end+'.'+ext,text})){
    if(currentSheet(form))closeSheet();
    notify('Journal export saved');
  }
}

async function printJournal(id) {
  if(!await journal.flush(id))throw new Error('Retry the unsaved entry before printing.');
  const entry=journalSource(id);
  $('print-document').classList.add('journal-print');
  $('print-document').innerHTML=journalArticle(entry,journalKind(entry),attachmentLabel);
  await document.fonts.ready;
  await native('printChecklist',{journal:true});
}

async function openJournalEntryMenu(id) {
  if(!await journal.flush(id))return;
  const entry=journalSource(id), history=entry.history||[];
  dialog(sheetHeader('Entry options',journalKind(entry))+'<form id="journal-date-form" data-id="'+escape(id)+'">'+
    '<label>Entry date<input type="date" name="day" required value="'+escape(entry.day)+'"></label>'+
    '<div class="journal-actions"><button type="submit" class="outline">Change date</button>'+
    '<button type="button" class="quiet" data-action="journal-link-task" data-id="'+escape(id)+'">Link existing task</button>'+
    '<button type="button" class="quiet" data-action="journal-print" data-id="'+escape(id)+'">Print / PDF</button>'+
    '<button type="button" class="quiet danger" data-action="journal-delete" data-id="'+escape(id)+'">Move to Trash</button></div>'+
    formError()+'</form>'+
    (history.length?'<details class="journal-history"><summary>Earlier versions ('+history.length+')</summary>'+
      history.map(({at,body},i)=>'<details><summary>'+escape(new Date(at).toLocaleString())+'</summary><p class="journal-history-text">'+
        escape(body||'Empty entry')+'</p><button type="button" class="outline" data-action="journal-restore-text" data-id="'+escape(id)+
        '" data-version="'+i+'">Restore this version</button></details>').join('')+'</details>':''),'sheet-title');
}

function openTaskNote(id) {
  const task=data.task.get(id);
  if(!task||task.deleted)return;
  dialog(sheetHeader('Add task note')+'<p class="plan-title">'+escape(task.title)+'</p>'+
    '<form id="journal-note-form" data-id="'+escape(id)+'"><label>Journal date<input type="date" name="day" required value="'+now()+
    '"></label><label>Note<textarea id="journal-note-text" name="body" rows="5" maxlength="'+MAX_JOURNAL_BODY+'" required></textarea></label>'+
    formError()+formActions('Save note')+'</form>','journal-note-text');
}

function openJournalTaskComposer(id,title='',reviewTask='') {
  const task=data.task.get(reviewTask), onReview=Boolean(task&&reviewMode);
  const day=onReview?reviewPeriod().first:state.date, kind=reviewMode;
  if(!onReview&&!journal.text(id).trim()&&!data.journal.has(id))return;
  dialog(sheetHeader('Create follow-up')+'<form id="journal-task-form" data-id="'+escape(id)+'" data-task="'+escape(reviewTask)+
    '" data-new="'+crypto.randomUUID()+'" data-day="'+escape(day)+'" data-kind="'+escape(kind)+'">'+
    '<label>Task title<input id="journal-task-title" name="title" required maxlength="500" value="'+escape(title)+'"></label>'+
    '<div class="form-grid"><label>List<select name="list">'+options(task?.listId||preferences().defaultList)+'</select></label>'+
    '<label>Plan for <span class="hint">(optional)</span><input type="date" name="planned"></label></div>'+
    '<p class="hint">This title can appear on task lists, widgets, and reminders. Your journal stays linked inside Kritado.</p>'+
    formError()+formActions('Create task')+'</form>','journal-task-title');
}

async function createJournalTask(form) {
  const f=form.elements, {id,task:origin,day,kind,new:taskId}=form.dataset;
  const title=f.title.value.trim(), planned=f.planned.value, listId=f.list.value;
  if(!title||title.length>500)throw new Error('Enter a task title up to 500 characters.');
  if(planned&&!validDay(planned))throw new Error('Choose a valid planned date.');
  if(listId&&!data.list.has(listId))throw new Error('Choose an existing list.');
  const task=makeTask(title,{id:taskId,listId,planned});
  const write=entry=>commit([put('task',task),put('journal',addJournalTask(entry,task.id))]);
  if(id)await updateJournalEntry(id,write);
  else{
    const draft=reviewEntry(day,kind);
    if(draft&&!await journal.flush(draft.id))throw new Error('Retry the review save before continuing.');
    await journal.enqueue(async()=>{
      const original=data.task.get(origin);
      if(!original||original.deleted)throw new Error('This task is unavailable.');
      let entry=reviewEntry(day,kind);
      if(!entry||!data.journal.has(entry.id))assertJournalRoom(day);
      if(!entry)entry=makeJournal(day,{type:kind});
      await write(addJournalTask(entry,origin));
    });
  }
  if(currentSheet(form)){sheetReturn=id?$('journal-field-'+id):$('journal-review-title');closeSheet();}
  notify('Follow-up created');
}

function openJournalTaskPicker(id) {
  journalSource(id);
  dialog(sheetHeader('Link existing task')+'<form id="journal-link-form" data-id="'+escape(id)+'">'+
    '<label>Find task<input id="journal-task-query" type="search" name="query" autocomplete="off" maxlength="200"></label>'+
    '<p id="journal-task-picker-count" class="hint" role="status"></p><div id="journal-task-picker" class="journal-results"></div>'+
    formError()+'</form>','journal-task-query');
  renderJournalTaskPicker();
}

function renderJournalTaskPicker() {
  const form=$('journal-link-form');
  if(!form)return;
  const linked=new Set(data.journal.get(form.dataset.id)?.taskIds||[]);
  const query=form.elements.query.value.trim().toLowerCase();
  const hits=tasks().filter(t=>!t.deleted&&!linked.has(t.id)&&t.title.toLowerCase().includes(query))
    .sort((a,b)=>b.created-a.created||nameSort(a,b)).slice(0,41);
  $('journal-task-picker-count').textContent=hits.length>40?'Showing 40 tasks. Search to narrow results.':
    hits.length?hits.length+(hits.length===1?' task':' tasks'):'No matching tasks to link.';
  $('journal-task-picker').innerHTML=hits.slice(0,40).map(task=>'<button type="submit" class="journal-result" value="'+
    escape(task.id)+'"><strong>'+escape(task.title)+'</strong><small>'+escape(listName(task.listId)+(task.completed?' · Completed':''))+'</small></button>').join('');
}

function addJournalTask(entry,id) {
  const ids=entry.taskIds||[];
  if(ids.includes(id))return entry;
  if(ids.length>=MAX_JOURNAL_TASKS)throw new Error('An entry can link up to '+MAX_JOURNAL_TASKS+' tasks.');
  return {...entry,taskIds:[...ids,id],updated:Date.now()};
}

function assertJournalRoom(day) {
  if((journal.byDay.get(day)?.size||0)>=MAX_ENTRIES_PER_DAY)throw new Error('That date already has 20 journal entries.');
}

function resetJournalReview() {
  reviewMode='';reviewLimit=15;reviewDismissed.clear();
}

function reviewPeriod(mode=reviewMode,day=state.date) {
  const first=mode==='weekly'?calendarWeekStart(day):day;
  return {first,last:mode==='weekly'?shiftDay(first,6):first};
}

function reviewEntry(day,kind) {
  return journal.entries(day).find(entry=>entry.type===kind);
}

function renderJournalReview(all=tasks()) {
  const panel=$('journal-review'), toggle=document.querySelector('[data-action=journal-review]');
  panel.hidden=!reviewMode;
  toggle.setAttribute('aria-expanded',String(Boolean(reviewMode)));
  if(!reviewMode){panel.replaceChildren();return;}
  const {first,last}=reviewPeriod();
  const planned=all.filter(t=>scopedActive(t)&&t.planned>=first&&t.planned<=last&&!reviewDismissed.has(t.id)).sort(planSort);
  const completed=all.filter(t=>{
    if(t.deleted||!t.completed)return false;
    const day=dayKey(new Date(t.completed));
    return day>=first&&day<=last;
  }).sort((a,b)=>b.completed-a.completed);
  panel.innerHTML='<div class="journal-review-head"><div><h2 id="journal-review-title" tabindex="-1">'+
    (reviewMode==='daily'?'Daily review':'Weekly review')+'</h2><p class="hint">'+escape(first===last?longDate(first):showDate(first)+' – '+showDate(last))+
    '</p></div><div class="segmented" aria-label="Review period">'+[['daily','Day'],['weekly','Week']].map(([mode,label])=>
      '<button type="button" data-action="journal-review-mode" data-id="'+mode+'" aria-pressed="'+(reviewMode===mode)+'">'+label+'</button>').join('')+
    '</div></div><div class="journal-actions"><button type="button" class="outline" data-action="journal-review-write">'+
    (reviewEntry(first,reviewMode)?'Open reflection':'Write a reflection')+'</button></div>'+
    '<div class="journal-review-content"><section><h3>Completed · '+completed.length+'</h3>'+
    (completed.length?completed.slice(0,reviewLimit).map(t=>'<button type="button" class="quiet journal-review-task" data-action="task" data-id="'+
      escape(t.id)+'">'+escape(t.title)+'</button>').join(''):'<p class="hint">Nothing completed in this period.</p>')+
    '</section><section><h3>Open plans · '+planned.length+'</h3>'+
    (planned.length?planned.slice(0,reviewLimit).map(t=>'<div class="journal-review-row"><button type="button" class="quiet journal-review-task" data-action="task" data-id="'+
      escape(t.id)+'">'+escape(t.title)+'</button><div class="journal-actions">'+
      '<button type="button" class="quiet" data-action="plan-task" data-id="'+escape(t.id)+'">Move plan</button>'+
      '<button type="button" class="quiet" data-action="journal-review-leave" data-id="'+escape(t.id)+'">Leave scheduled</button>'+
      '<button type="button" class="quiet" data-action="journal-review-follow-up" data-id="'+escape(t.id)+'">Create follow-up</button>'+
      '</div></div>').join(''):'<p class="hint">No open plans to review.</p>')+'</section></div>'+
    (Math.max(completed.length,planned.length)>reviewLimit?'<button type="button" class="quiet" data-action="journal-review-more">Show more</button>':'');
}

const builtInJournalTemplates={
  daily:['Daily reflection','What happened today?\n\nWhat do I want to remember?\n\nWhat needs a follow-up?'],
  decision:['Decision log','What changed?\n\nWhy did I decide this?\n\nWhat is the next action?'],
  weekly:['Weekly reflection','What moved forward?\n\nWhat kept coming up?\n\nWhat deserves attention next week?']
};

function openJournalTemplates() {
  const builtIns=Object.entries(builtInJournalTemplates).map(([id,[name,body]])=>({id,name,body}));
  const templates=preferences().journalTemplates;
  const use=({id,name})=>'<button type="button" class="journal-result" data-action="journal-use-template" data-id="'+escape(id)+'"><strong>'+
    escape(name)+'</strong></button>';
  dialog(sheetHeader('Journal templates')+'<div class="journal-results">'+builtIns.map(use).join('')+
    (templates.length?'<h3>My templates</h3>'+templates.map(template=>'<div class="journal-template-row">'+use(template)+
      '<button type="button" class="quiet" data-action="journal-template-edit" data-id="'+escape(template.id)+'">Edit</button></div>').join(''):'')+
    '</div><div class="form-actions"><button type="button" class="primary" data-action="journal-template-edit">New template</button></div>','sheet-title');
}

function editJournalTemplate(id) {
  const value=id?preferences().journalTemplates.find(template=>template.id===id):null;
  if(id&&!value)return;
  dialog(sheetHeader(value?'Edit template':'New template')+'<form id="journal-template-form" data-id="'+escape(id)+'">'+
    '<label>Template name<input id="journal-template-name" name="name" required maxlength="60" value="'+escape(value?.name)+'"></label>'+
    '<label>Writing prompts<textarea name="body" required maxlength="1500" rows="6">'+escape(value?.body)+'</textarea></label>'+
    formError()+formActions('Save template',value?'<button type="button" class="quiet danger" data-action="journal-template-delete" data-id="'+
    escape(id)+'">Delete template</button>':'')+'</form>','journal-template-name');
}

function options(id='') {
  return '<option value=""'+selected(id,'')+'>Inbox</option>'+[...data.list.values()].map(l=>'<option value="'+escape(l.id)+'"'+selected(id,l.id)+'>'+escape(l.name)+'</option>').join('');
}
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
  if(!$('capture-smart').checked)return {title:title.trim(),fields:[],tags:[]};
  const fields=quickCapture(title,[...data.list.values()],captureFieldKeys());
  if(preferences().keepCaptureText)fields.title=title.trim();
  return fields;
}
function capturePreview() {
  const title=$('capture-title').value, parsed=captureFields(title);
  const chosen=$('capture-plan').value;
  const planned=chosen||parsed.planned||(parsed.repeat?now():''), reminder=parsed.reminder;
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
    '<label class="label" for="capture-title">Task</label><textarea autofocus id="capture-title" name="title" rows="2" maxlength="15000" placeholder="What needs doing?" required>'+escape(draft?.title||'')+'</textarea>'+
    '<input type="hidden" id="capture-shared" name="sharedFile" value="'+escape(draft?.file?JSON.stringify(draft.file):'')+'">'+
    '<div id="capture-file" class="capture-file" hidden></div>'+
    '<p class="hint">One task per line. Try “Call tomorrow at 9am @Work #errands”.</p>'+
    '<div class="settings-controls">'+(!isIOS?'<button type="button" class="quiet" data-action="dictate">Dictate offline</button>':'')+
    '<button type="button" class="quiet" data-action="capture-link">Paste link</button></div>'+
    '<div class="form-grid"><label>List<select id="capture-list" name="list">'+options(list)+'</select></label>'+
    '<label>Plan for<input type="date" id="capture-plan" name="plan" value="'+(onDate?state.date:'')+'"></label></div>'+
    '<button type="button" id="suggest-list" class="quiet suggestion" data-action="suggest-list" hidden></button>'+
    '<label class="check-label"><input type="checkbox" id="capture-smart"'+checked(preferences().smartCapture)+'> Recognize dates, repeats, lists, and tags</label><p id="capture-preview" class="preview" hidden aria-live="polite"></p><div class="capture-chips" id="capture-chips"></div><input type="hidden" id="capture-dismissed" value="[]"><input type="hidden" id="capture-list-override" value="">'+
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
function openFilter(filter=null,status='all') {
  activeFilter=filter;
  searchLimit=60;
  searchQuery=filter?.query || '';
  dialog(sheetHeader('Find tasks')+'<form id="filter-form"><label>Search<input id="search-field" name="query" type="search" placeholder="Search names, notes, tags, or steps" maxlength="120" value="'+escape(searchQuery)+'"></label>'+
    '<div class="form-grid"><label>List<select name="filterList"><option value="">All lists</option><option value="inbox"'+selected(filter?.listId,'inbox')+'>Inbox</option>'+
    [...data.list.values()].map(l=>'<option value="'+escape(l.id)+'"'+selected(filter?.listId,l.id)+'>'+escape(l.name)+'</option>').join('')+'</select></label>'+
    '<label>Status<select name="filterStatus">'+[['all','All tasks'],['open','Open'],['planned','Planned or due'],['suggested','Suggested for Today'],['done','Completed']].map(([id,name])=>'<option value="'+id+'"'+selected(filter?.status||status,id)+'>'+name+'</option>').join('')+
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
async function createFromTemplate(name, saved, weekly=false) {
  const template=listTemplate(saved);
  const id=crypto.randomUUID(), list={id,name,color:DEFAULT_LIST_COLOR,favorite:false,...template.list};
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
      list={id:crypto.randomUUID(),name:r.list.slice(0,70),color:DEFAULT_LIST_COLOR,...listDetails({})};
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
  dialog(sheetHeader('Add to Calendar')+calendarForm(calendarTask));
  updateEventPreset(calendarTask);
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
function openTask(id, showJournal=false) {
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
    (!t.deleted?'<div class="settings-controls">'+
      (scopedActive(t)?'<button type="button" class="outline" data-action="toggle-today" data-id="'+escape(id)+'" aria-pressed="'+
        (t.dailySelection===now())+'">'+(t.dailySelection===now()?'Remove from Today':'Add to Today')+'</button>':'')+
      '<button type="button" class="outline" data-action="calendar-handoff" data-id="'+escape(id)+'">Add to Calendar</button></div>':'')+
    '<label>Notes<textarea name="notes" rows="2" maxlength="40000" placeholder="Add a note">'+escape(t.notes)+'</textarea></label>'+noteLinks(t.notes)+
    '<details id="task-note-format"><summary>Format and preview notes</summary><div class="settings-controls">'+journalFormatButtons(id,'note-format')+'</div><div class="journal-reading" id="note-preview"></div></details>'+
    (preferences().home==='tasks'&&!showJournal?'':taskJournal(t,showJournal))+notesExportOptions(id)+
    '<details class="detail-extra" '+(t.repeat!=='none'||t.steps.length||t.attachments.length||d.fields.length?'open':'')+'><summary>More details</summary><div class="detail-extra-fields">'+
    '<details><summary>Times and alerts</summary><div class="form-grid three"><label>Start time<input type="time" name="plannedTime" value="'+escape(d.plannedTime)+'"></label>'+
    '<label>Estimate (minutes)<input type="number" min="0" max="1440" name="duration" value="'+(d.duration||'')+'"></label>'+
    '<label>Due time<input type="time" name="dueTime" value="'+escape(d.dueTime)+'"></label></div>'+
    [0,1,2,3].map(i=>'<label>Additional reminder '+(i+1)+'<input name="extraReminder" type="datetime-local" value="'+escape(d.extraReminders[i])+'"></label>').join('')+'</details>'+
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
    '<div class="settings-controls">'+(!isIOS?'<button type="button" class="quiet" data-action="capture-voice">Record voice note</button>'+
    '<button type="button" class="quiet" data-action="capture-photo">Take photo</button>':'')+
    '<button type="button" class="quiet" data-action="pick-photo">Choose photo</button></div>'+fileRows+'</div>'+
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
      (!isIOS?'<button type="button" class="quiet" data-action="copy-task-link" data-id="'+escape(id)+'">Copy task link</button>':'')+'<button type="button" class="quiet" data-action="plan-today">Plan for today</button><button type="button" class="quiet" data-action="template-save">Save as template</button><button type="button" class="quiet" data-action="duplicate">Duplicate</button><button type="button" class="quiet danger" data-action="trash" data-id="'+escape(t.id)+'">Move to Trash</button>')+'</div>'+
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
    '<fieldset class="color-field"><legend>List color</legend><div class="list-colors">'+Object.entries(COLORS).map(([color,label])=>
      '<label class="color-choice"><input type="radio" name="color" value="'+color+'"'+checked(color===normalizeListColor(l?.color))+'>'+
      listDot(color)+'<span>'+label+'</span></label>').join('')+'</div></fieldset>'+
    '<label>Group<input name="group" maxlength="50" value="'+escape(l?.group)+'" placeholder="Work or Personal"></label>'+
    '<label>Sections<textarea name="sections" rows="2" maxlength="1220" placeholder="One section per line">'+escape(l?.sections?.join('\n'))+'</textarea></label>'+
    '<label>Sort tasks<select name="sort">'+[['priority','Importance, then deadline'],['manual','Manual'],['title','Task title'],['due','Deadline'],['created','Newest first'],['today',"Today’s picks first"]].map(([k,v])=>'<option value="'+k+'"'+selected(l?.sort||'priority',k)+'>'+v+'</option>').join('')+'</select></label>'+
    '<label class="check-label"><input name="grocery" type="checkbox"'+checked(l?.grocery)+'> Grocery list</label>'+
    '<label class="check-label"><input name="favorite" type="checkbox"'+checked(l?.favorite)+'> Pin to the top of Lists</label>'+formError()+
    formActions(l?'Save list':'Create list',l?'<button type="button" class="quiet" data-action="duplicate-list" data-id="'+escape(id)+'" title="Copy saved open tasks without reminders">Duplicate saved list</button><button type="button" class="quiet danger" data-action="list-delete" data-id="'+escape(id)+'">Remove list</button>':'')+'</form>','list-name');
}
function openSearch() {
  if(state.scope==='journal'&&preferences().home==='journal')openJournalSearch();
  else openFilter();
}
function renderSearch(query) {
  const result=$('search-results');if(!result)return;
  const fields=$('filter-form').elements, list=fields.filterList.value, status=fields.filterStatus.value, important=fields.important.checked;
  const today=now(), nextWeek=shiftDay(today,7);
  const accepts=t=>{
    if(status==='all')return true;
    if(status==='done')return !!t.completed;
    if(!scopedActive(t))return false;
    if(status==='planned')return !!(t.planned||t.due);
    if(status==='suggested')return t.dailySelection!==today && (!t.planned||t.planned<today) &&
      (t.priority || (t.due && t.due<=nextWeek) || (!t.due&&!t.planned) || !!t.planned);
    return true;
  };
  const found=tasks().filter(t=>!t.deleted&&!t.skipped&&(!list||(list==='inbox'?!t.listId:t.listId===list))&&
    accepts(t)&&(!important||t.priority)&&(!query.trim()||matches(t,query,listName(t.listId))))
    .sort((a,b)=>Number(!!a.completed)-Number(!!b.completed)||sortTasks(a,b));
  result.innerHTML=found.length?found.slice(0,searchLimit).map(t=>row(t,'search')).join('')+
    (found.length>searchLimit?'<button type="button" class="quiet" data-action="more-results">Show more ('+searchLimit+' of '+found.length+')</button>':''):'<p class="group-empty">No matching tasks.</p>';
}
function stopMedia() {
  if (mediaSession?.recorder?.state==='recording') mediaSession.recorder.stop();
  mediaSession?.stream.getTracks().forEach(track=>track.stop());
  clearTimeout(mediaSession?.timer);
  mediaSession=null;
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl='';
}
async function saveMedia(blob, name, mime, session) {
  if(!blob.size||blob.size>MAX_FILE)throw new Error('Capture a file under 5 MB.');
  const content=await new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onerror=()=>reject(new Error('Could not read the captured media.'));
    reader.onload=()=>resolve(reader.result.split(',')[1]);
    reader.readAsDataURL(blob);
  });
  const attach={id:crypto.randomUUID(),name,mime,content};
  if(session.entryId){
    await addJournalAsset(session.entryId,attach);
    if(mediaSession===session)journalFileSheet(session.entryId);
    return;
  }
  const task=session.task, previous=data.task.get(task.id);
  await commit([put('attachment',attach),put('task',{...auditEdit(previous,task),attachments:[...task.attachments,attach.id]})]);
  finishEditor('task:'+task.id);openTask(task.id);notify('Capture attached');
}
async function startMedia(kind,entryId='') {
  const form=entryId?$('journal-file-controls'):$('task-form');
  if(!form)return;
  const task=entryId?null:fieldsFromForm(form,data.task.get(form.dataset.id));
  if(task&&!task.title)throw new Error('Enter a task title first.');
  if((task?.attachments?.length||data.journal.get(entryId)?.attachments?.length||0)>=MAX_JOURNAL_FILES)throw new Error('This item already has 25 attachments.');
  const cancelAction=entryId?'journal-add-file':'task', cancelId=entryId||task.id;
  const audio=kind==='audio';
  if(!navigator.mediaDevices?.getUserMedia||(audio&&!globalThis.MediaRecorder?.isTypeSupported('audio/webm')))throw new Error('This device cannot capture that media here.');
  let stream;
  try{
    stream=await navigator.mediaDevices.getUserMedia(audio?{audio:true}:{video:{width:{ideal:1280,max:1920},height:{ideal:720,max:1080},facingMode:{ideal:'environment'}}});
  }catch{throw new Error('Allow access in system settings and connect a '+(audio?'microphone.':'camera.'));}
  if(!form.isConnected || !$('sheet').open){stream.getTracks().forEach(t=>t.stop());return;}
  dialog(sheetHeader(audio?'Record voice note':'Take a photo')+
    (audio?'<p class="hint" id="recording-status" aria-live="polite">Recording. Save when finished, up to 60 seconds.</p>':'<video class="capture-media" id="camera-preview" autoplay muted playsinline></video>')+
    formError()+'<div class="form-actions"><button class="outline" data-action="'+cancelAction+'" data-id="'+escape(cancelId)+'">Cancel</button><button class="primary" data-action="save-media">'+
    (audio?'Save voice note':'Take and attach photo')+'</button></div>','sheet-title');
  const session=mediaSession={stream,task,entryId,audio,chunks:[],done:null};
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
    await saveMedia(new Blob(session.chunks,{type:'audio/webm'}),'Voice note.webm','audio/webm',session);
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
  await saveMedia(blob,'Photo.jpg','image/jpeg',session);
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
  if(state.followToday&&state.scope==='journal'&&journal.hasUnsaved(state.date)){
    state.followToday=false;
    journalRollover=true;
  }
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
let welcomeStep=0, welcomeDate='', welcomeHome='both';
const welcomeTried=new Set();
const welcomeIsOpen=()=>$('sheet').open&&Boolean($('welcome-flow'));

function showWelcome() {
  const steps=activeWelcomeSteps(welcomeHome),step=steps[welcomeStep], last=welcomeStep===steps.length-1;
  dialog(sheetHeader(step.title,'Step '+(welcomeStep+1)+' of '+steps.length)+
    '<div id="welcome-flow">'+(welcomeStep===0?homeField(welcomeHome):'')+'<p class="welcome-instructions">'+escape(step.instructions)+'</p>'+
    '<section class="welcome-example" aria-label="Practice example"><div class="welcome-example-label">'+
    '<span class="ui-icon '+(welcomeHome==='journal'||welcomeHome==='both'&&last?'icon-journal':'icon-calendar')+'" aria-hidden="true"></span><span>Practice example</span></div>'+
    '<div id="welcome-result" aria-live="polite">'+welcomeExample(welcomeHome,welcomeStep,welcomeDate,welcomeTried)+'</div>'+
    '<button type="button" id="welcome-try" class="outline" data-action="welcome-try">'+
    (welcomeTried.has(welcomeStep)?'Reset example':step.action)+'</button></section>'+
    formError()+'<footer class="welcome-actions">'+
    (last?'':'<button type="button" class="quiet welcome-skip" data-action="welcome-finish">Skip guide</button>')+
    (welcomeStep?'<button type="button" class="outline" data-action="welcome-back">Back</button>':'')+
    '<button type="button" class="primary" data-action="'+(last?'welcome-finish':'welcome-next')+'">'+
    (last?'Start using Kritado':'Next')+'</button></footer></div>','sheet-title');
}

function openWelcome() {
  welcomeStep=0;welcomeHome=preferences().home;
  welcomeDate=now();
  welcomeTried.clear();
  showWelcome();
}

function finishWelcome() {
  if(!welcomeIsOpen())return;
  const changed=welcomeHome!==preferences().home;
  if(preferences().welcomeSeen&&!changed){closeSheet();return;}
  void work(async()=>{
    const flow=$('welcome-flow');
    await commit([put('settings',{...preferences(),home:welcomeHome,welcomeSeen:true})]);
    if(changed){applyHome();render();}
    if(currentSheet(flow))closeSheet();
  });
}

function offerWelcome(...launches) {
  const launchedIntoAction=launches.some(launch=>launch?.event&&launch.event!=='resumed');
  if(!launchedIntoAction&&!$('sheet').open&&!drafts.size&&Object.values(data).every(records=>records.size===0))openWelcome();
}

function applyHome(){
  journalReturn=null;resetJournalReview();journalView='day';
  Object.assign(state,{scope:preferences().home==='journal'?'journal':'all',mode:'day',date:now(),followToday:true,rail:false});
}
function homeField(value){
  return '<label>Home workspace<select name="home">'+[['both','Tasks + Journal'],['tasks','Tasks'],['journal','Journal']].map(([key,label])=>
    '<option value="'+key+'"'+selected(value,key)+'>'+label+'</option>').join('')+'</select></label>';
}
const cloudSync=oneDriveSettings({dialog,header:sheetHeader,escape,reload:async()=>{await reload();missedDirty=true;},
  canApply:()=>state.ready&&!state.busy&&!editor&&!journal.hasUnsaved()&&(!$('sheet').open||Boolean($('onedrive-panel')))});
function openSettings() {
  const pref=preferences();
  dialog(sheetHeader('Settings')+
    '<form id="settings-form">'+homeField(pref.home)+'<fieldset class="color-field"><legend>Color theme</legend><div class="palettes">'+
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
    '<label class="check-label"><input name="planningAI" type="checkbox"'+checked(planningAiEnabled())+'> Use on-device AI for related tasks</label>'+
    '<small>Find related English task titles in Overview and Suggestions. This setting applies to this device.</small>'+
    '<label>First day of the week<select name="firstDay">'+[['locale','System region'],['mon','Monday'],['sun','Sunday']].map(([k,v])=>
      '<option value="'+k+'"'+selected(pref.firstDay,k)+'>'+v+'</option>').join('')+'</select></label>'+
    '<label class="check-label"><input name="smartCapture" type="checkbox"'+checked(pref.smartCapture)+'> Recognize fields in new task titles</label>'+
    '<label class="check-label"><input name="keepCaptureText" type="checkbox"'+checked(pref.keepCaptureText)+'> Keep recognized words in the task title</label>'+
    '<label>Default list for Quick Add<select name="defaultList">'+options(pref.defaultList)+'</select></label>'+

    '<label>Unfinished plans<select name="carry">'+[['show','Show in Unfinished plans'],['hide','Hide on Today'],['move','Move to today automatically']].map(([k,v])=>
      '<option value="'+k+'"'+selected(pref.carry,k)+'>'+v+'</option>').join('')+'</select></label>'+
    '</div></details><details class="settings-section"><summary>Reminders</summary><div class="settings-fields">'+
    '<label class="check-label"><input name="private" type="checkbox"'+checked(pref.reminderPrivacy)+'> Hide task titles in reminder notifications</label>'+
    '<div class="form-grid"><label>Quiet hours start<input type="time" name="quietStart" value="'+escape(pref.quietStart)+'"></label>'+
    '<label>Quiet hours end<input type="time" name="quietEnd" value="'+escape(pref.quietEnd)+'"></label></div>'+
    '<label>Pause reminders through<input type="date" name="vacationUntil" value="'+escape(pref.vacationUntil)+'"></label>'+    '<p id="notification-status" class="hint" aria-live="polite"></p><button type="button" class="outline" data-action="notifications">Check reminders</button>'+
    (isIOS?'<p class="hint">Kritado schedules upcoming reminders. Missed reminders and notification actions are unavailable on iOS.</p>':'')+
    (isWindows?'<p class="hint">Allow Windows Task Scheduler to start this copy of Kritado at your next reminder while you are signed in. The scheduled task stores the time and app path.</p><button type="button" class="outline" id="after-quit" data-action="reminder-wake" disabled>Reminders after Quit</button>':'')+
    '</div></details><details class="settings-section"><summary>Journal</summary><div class="settings-fields">'+
    '<label class="check-label"><input name="journalPreviews" type="checkbox"'+checked(pref.journalPreviews)+'> Show journal excerpts on the agenda and in search</label>'+
    '</div></details><details class="settings-section"><summary>Tools</summary><div class="settings-fields">'+
    '<div class="settings-controls"><button type="button" class="outline" data-action="focus">Focus and review</button>'+
    '<button type="button" class="outline" data-action="list-templates">List templates</button>'+
    (!isIOS?'<button type="button" class="outline" data-action="widget">Task widget</button>':'')+
    (isWindows?'<button type="button" class="outline" data-action="enable-task-links">Enable task links on Windows</button>':'')+
    '</div><p id="widget-status" class="hint" role="status" hidden></p>'+
    '</div></details><button type="button" class="outline" data-action="sync-open">OneDrive sync</button><details class="settings-section"><summary>Backups and imports</summary><div class="settings-fields">'+
    '<p class="hint" id="last-backup">'+escape(backupStatus(pref))+'</p>'+
    '<p class="hint">Choose a protected backup for a cloud folder. Readable backups, text, Markdown, and CSV are for reading and sharing. Task exports exclude journal entries. A workspace backup includes journal entries and attached files.</p>'+
    '<label>Remind me to export<select name="backupInterval">'+[[0,'Off'],[7,'Weekly'],[30,'Every 30 days'],[90,'Every 90 days']].map(([n,label])=>
      '<option value="'+n+'"'+selected(pref.backupInterval,n)+'>'+label+'</option>').join('')+'</select></label>'+
    '<div class="settings-controls"><button type="button" class="outline" data-action="protected-backup">Save protected backup</button><button type="button" class="outline" data-action="backup">Export readable backup</button><button type="button" class="outline" data-action="import">Restore backup</button><button type="button" class="outline" data-action="import-tasks">Import CSV or text</button><button type="button" class="outline" data-action="import-calendar">Import calendar file</button><button type="button" class="outline" data-action="export-csv">Export task CSV</button></div>'+notesExportOptions()+
    '</div></details><div class="settings-controls"><button type="button" class="outline" data-action="welcome-open">Welcome guide</button>'+
    '<button type="button" class="outline privacy-link" data-action="privacy">Privacy policy</button></div>'+
    formError()+formActions('Save settings')+'</form>','sheet-title');
  const wake=$('after-quit');
  if(wake)native('reminderWakeStatus').then(enabled=>showWakeSetting(wake,enabled)).catch(()=>{wake.textContent='Windows reminder scheduling unavailable';});
}
function showWakeSetting(button,enabled){
  button.disabled=false;button.dataset.enabled=String(enabled);
  button.textContent=enabled?'Disable reminders after Quit':'Enable reminders after Quit';
}
function openPrivacy() {
  const content=$('privacy-policy').content.cloneNode(true);
  content.querySelector('h1')?.remove();
  dialog(sheetHeader('Privacy policy')+'<article class="privacy-policy" id="policy-content"></article>','sheet-title');
  $('policy-content').append(content);
}
function shareSelection(form) {
  const day=state.date, scope=form.list.value, completed=form.kind.value==='done';
  const name=scope==='unscheduled'?'Unscheduled':listName(scope);
  const title=completed?['Done',...(scope==='all'?[]:[name]),showDate(day)].join(' · '):
    scope==='all'?'Tasks · '+showDate(day):name;
  const all=tasks();
  const selected=scope==='all'?all:all.filter(task=>scope==='unscheduled'?!task.planned&&!task.due:task.listId===scope);
  const rows=completed?selected.filter(task=>!task.deleted&&task.completed&&dayKey(new Date(task.completed))===day).sort(sortTasks):
    scope==='all'?Object.values(agendaTasks(all,day)).flat():selected.filter(scopedActive).sort(sortTasks);
  return {title,rows:rows.map(({title,completed})=>({title,completed}))};
}
function openShare() {
  const id=state.scope==='inbox'?'':state.scope==='unscheduled'||data.list.has(state.scope)?state.scope:'all';
  dialog(sheetHeader('Share tasks','PREVIEW')+
    '<form id="share-form"><div class="form-grid"><label>Include<select name="kind"><option value="tasks">Task list</option><option value="done"'+selected(state.scope,'completed')+'>Completed on this date</option></select></label>'+
    '<label>List<select name="list"><option value="all"'+selected(id,'all')+'>Selected day</option><option value="unscheduled"'+selected(id,'unscheduled')+'>Unscheduled</option>'+options(id)+'</select></label></div>'+
    '<div id="share-preview" class="share-preview"></div>'+formError()+
    '<div class="form-actions"><button class="outline" type="button" data-action="print-checklist">Print / PDF</button>'+
    '<button class="outline" type="button" data-action="copy-checklist">Copy text</button><button class="outline" type="button" data-action="save-checklist-image">Save image</button>'+
    '<button class="outline" type="button" data-action="share-text">Share text</button><button class="primary" type="button" data-action="share-image">Share image</button></div></form>','sheet-title');
  renderShare();
}
function renderShare(more=false) {
  const form=$('share-form');if(!form)return;
  if(!more){form.preview=shareSelection(form);form.previewLimit=30;}
  else form.previewLimit+=30;
  const {title,rows}=form.preview;
  $('share-preview').innerHTML='<h3>'+escape(title)+'</h3>'+
    (rows.length?rows.slice(0,form.previewLimit).map(t=>'<div>'+(t.completed?'✓':'○')+' '+escape(t.title)+'</div>').join(''):'<p>No tasks for this selection.</p>')+
    (rows.length>form.previewLimit?'<button type="button" class="quiet" data-action="share-more">Show more ('+form.previewLimit+' of '+rows.length+')</button>':'')+
    (rows.length>30?'<p class="hint">Images include the first 30 tasks. Text and print include the full selection.</p>':'');
}
async function printChecklist(savePdf=false) {
  const {title,rows}=$('share-form').preview;
  if(!rows.length)throw new Error('Choose a checklist with tasks to print.');
  if(rows.length>1000)throw new Error('Choose a list or day with at most 1,000 tasks to print.');
  $('print-document').classList.remove('journal-print');
  $('print-document').innerHTML='<h1>'+escape(title)+'</h1><ul>'+rows.map(task=>
    '<li><span class="print-mark'+(task.completed?' done':'')+'" aria-hidden="true"></span><span>'+escape(task.title)+'</span></li>').join('')+'</ul>';
  await document.fonts.ready;
  if(savePdf){if(await native('saveChecklistPdf'))notify('Checklist PDF saved');}
  else await native('printChecklist');
}
async function share(asImage,local=false) {
  const {title,rows:items}=$('share-form').preview;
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
    const mark=new Image();
    mark.src='kritado-mark.svg';
    await mark.decode();
    ctx.drawImage(mark,56,42,34,34);
    ctx.fillStyle=ink;ctx.font='700 26px '+font;ctx.fillText('Kritado',103,68);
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
    const image={name:'kritado-'+state.date+'.png',base64:canvas.toDataURL('image/png').split(',')[1]};
    if(local){if(await native('export',image))notify('Image saved');}
    else await native(isWindows?'shareChecklist':'shareImage',image);
  } else {
    const result=await native(local?'copyText':isWindows?'shareChecklist':'shareText',{text});if(result)notify(result);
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
function notesExportOptions(id=''){
  return '<details class="notes-export"><summary>'+(id?'Export saved task':'Export tasks with notes')+'</summary>'+
    '<div class="settings-controls"><label>File format<select><option value="txt">Plain text (.txt)</option>'+
    '<option value="md">Markdown (.md)</option></select></label>'+
    '<button type="button" class="outline" data-action="export-notes"'+(id?' data-id="'+escape(id)+'"':'')+'>Save export</button></div></details>';
}
function backupStatus(pref){
  return pref.lastBackup?'Last exported '+showDate(pref.lastBackup):'No backup exported from this workspace yet.';
}
function backupPassword(unlock=false){
  dialog(sheetHeader(unlock?'Unlock backup':'Protect workspace backup')+
    '<form id="backup-password"><label>Passphrase<input name="password" id="backup-passphrase" type="password" maxlength="1024" required autocomplete="'+(unlock?'current-password':'new-password')+'"'+(unlock?'':' minlength="12"')+'></label>'+
    (unlock?'':'<label>Confirm passphrase<input name="repeat" type="password" required maxlength="1024" autocomplete="new-password"></label><p class="hint">Keep this passphrase somewhere safe. You need it to restore on any device. Kritado cannot recover it.</p>')+
    formError()+formActions(unlock?'Preview restore':'Choose where to save')+'</form>','backup-passphrase');
  return $('backup-password');
}
async function backup(password=''){
  const originForm=password?$('backup-password'):null;
  if(!await journal.flushAll())throw new Error('Retry your unsaved journal entries before exporting a backup.');
  const records=await native('all');
  const value=JSON.stringify({format:'kritado',version:1,exported:new Date().toISOString(),records});
  if(new TextEncoder().encode(value).byteLength>MAX_BACKUP)throw new Error('This workspace exceeds the backup size limit.');
  const file=password?{name:'kritado-'+now()+'.kritado',base64:base64Bytes(await protectBackup(value,password))}:
    {name:'kritado-'+now()+'.json',text:value};
  if(originForm&&!currentSheet(originForm))return;
  const result=await native('export',file);
  if(result){
    await commit([put('settings',{...preferences(),lastBackup:now(),backupDismissed:''})]);
    if($('last-backup'))$('last-backup').textContent=backupStatus(preferences());
    if(originForm&&currentSheet(originForm)){originForm.reset();closeSheet();}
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
  const bytes=decode64(file.content);
  if(protectedBackup(bytes)){
    const form=backupPassword(true);
    form.addEventListener('submit',event=>{
      event.preventDefault();event.stopPropagation();
      void work(async()=>{
        const parsed=readBackup(await unlockBackup(bytes,form.elements.password.value));
        if(currentSheet(form)){form.reset();previewRestore(file.name,parsed);}
      });
    });
    return;
  }
  previewRestore(file.name,readBackup(new TextDecoder('utf-8',{fatal:true}).decode(bytes)));
}
function previewRestore(name,parsed){
  dialog(sheetHeader('Restore backup','REVIEW')+'<p class="restore-notice">This replaces the current workspace on this device and discards task editor drafts.</p><p>'+parsed.filter(r=>r.kind==='task').length+
    ' tasks and '+parsed.filter(r=>r.kind==='list').length+' lists from <strong>'+escape(name)+'</strong>.</p>'+
    '<p>Journal entries: '+parsed.filter(r=>r.kind==='journal').length+'</p>'+
    '<p class="hint">Export your current workspace first if you may need it again.</p>'+formError()+
    '<div class="form-actions"><button type="button" class="outline" data-action="backup">Export current backup</button><button type="button" class="primary" data-action="import-confirm">Replace workspace</button></div>','sheet-title');
  importDraft=parsed;
}
async function reload(fromHome=false){
  await loadWorkspace();
  if(undo)notify('Workspace refreshed');
  journal.rebuild();
  if(fromHome)applyHome();
  state.ready=true;render();
}
function sameOccurrence(left,right){
  const {dailySelection:leftPick='',...leftTask}=left;
  const {dailySelection:rightPick='',...rightTask}=right;
  return leftPick===rightPick&&JSON.stringify(leftTask)===JSON.stringify(rightTask);
}
async function toggleComplete(id){
  const t=data.task.get(id);if(!t||t.deleted||t.skipped)return;
  if(t.completed){
    const next=t.nextId&&data.task.get(t.nextId);
    const original=nextOccurrence(t,dayKey(new Date(t.completed)));
    const safe=next&&original&&next.created===t.completed&&sameOccurrence(next,{...original,created:t.completed});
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
  const rows=wholeList?items.sort(sortTasks):Object.values(agendaTasks(items,state.date)).flat();
  dialog(sheetHeader('Select tasks','BULK EDIT')+'<form id="bulk-form"><div class="bulk-items">'+
    (rows.length?rows.slice(0,200).map(t=>'<label class="check-label bulk-option"><input type="checkbox" name="task" value="'+escape(t.id)+'"> '+escape(t.title)+'</label>').join(''):'<p class="group-empty">There are no open tasks in this selection.</p>')+
    '</div>'+(rows.length>200?'<p class="hint">Showing the first 200 available tasks.</p>':'')+
    '<div class="form-grid"><label>Change<select name="operation" id="batch-operation"><option value="plan">Plan for a date</option><option value="today">Add to Today</option><option value="move">Move to list</option><option value="done">Complete</option><option value="trash">Move to Trash</option></select></label>'+
    '<label id="batch-date">Date<input type="date" name="date" value="'+state.date+'"></label><label id="batch-list" hidden>List<select name="list">'+options('')+'</select></label></div>'+
    formError()+formActions('Apply to selected')+'</form>','sheet-title');
}
async function editBatch(form){
  const input=new FormData(form), keys=input.getAll('task'), operation=input.get('operation');
  const selectedTasks=keys.map(id=>data.task.get(id)).filter(t=>t&&scopedActive(t));
  if(!selectedTasks.length)throw new Error('Select at least one task.');
  const date=input.get('date');if(operation==='plan'&&!validDay(date))throw new Error('Choose a date.');
  const stamp=Date.now(), today=dayKey(new Date(stamp)), nextItems=new Map(), changes=[];
  for(const t of selectedTasks){
    let result;
    if(operation==='plan')result=moveOccurrence(t,date);
    else if(operation==='today')result={...t,dailySelection:today};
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
  notify(operation==='today'?'Added to Today':selectedTasks.length+' '+(selectedTasks.length===1?'task updated':'tasks updated'),async()=>{
    if(operation==='today'){
      const restore=selectedTasks.flatMap(task=>{
        const current=data.task.get(task.id);
        return current?.dailySelection===today?[put('task',{...current,dailySelection:task.dailySelection||''})]:[];
      });
      if(restore.length)await commit(restore);
      notify('Today picks restored');
      return;
    }
    const unused=[...nextItems.values()].filter(t=>JSON.stringify(data.task.get(t.id))===JSON.stringify(t));
    await commit(selectedTasks.map(t=>put('task',t)),unused.map(t=>remove('task',t.id)));
    notify('Bulk change undone');
  });
}

function setDate(key,followToday=false){
  if(!validDay(key))return;
  if(key!==state.date){
    resetJournalReview();
    void journal.flushAll();
    journalShowAdded=false;
    journalRollover=false;
  }
  state.date=key;state.followToday=followToday;state.limit=50;render();
}
function moveDate(direction){
  setDate(state.mode==='month'?shiftMonth(state.date,direction):shiftDay(state.date,direction*(state.mode==='week'?7:1)));
}
function onAction(e){
  const b=e.target.closest('[data-action]');if(!b)return;
  const {action,id}=b.dataset;
  if(!state.ready){if(action==='retry') boot();return;}
  if(action.startsWith('sync-')){void cloudSync.action(action);return;}
  switch(action){
    case 'add':state.rail=false;renderRail(tasks());openCapture();return;
    case 'add-date':openCapture(state.scope === 'all');return;
    case 'close':if(welcomeIsOpen())finishWelcome();else closeSheet();return;
    case 'welcome-open':openWelcome();return;
    case 'welcome-finish':finishWelcome();return;
    case 'welcome-back':case 'welcome-next':
      if(welcomeIsOpen()&&!state.busy){
        const next=welcomeStep+(action==='welcome-next'?1:-1);
        if(activeWelcomeSteps(welcomeHome)[next]){welcomeStep=next;showWelcome();}
      }
      return;
    case 'welcome-try':
      if(welcomeIsOpen()&&!state.busy){
        if(welcomeTried.has(welcomeStep))welcomeTried.delete(welcomeStep);else welcomeTried.add(welcomeStep);
        $('welcome-result').innerHTML=welcomeExample(welcomeHome,welcomeStep,welcomeDate,welcomeTried);
        $('welcome-try').textContent=welcomeTried.has(welcomeStep)?'Reset example':activeWelcomeSteps(welcomeHome)[welcomeStep].action;
      }
      return;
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
    case 'scope':
      if(id==='journal'){openJournal();return;}
      state.scope=id;state.mode='day';state.rail=false;state.limit=50;render();return;
    case 'start-writing':startWriting();return;
    case 'journal-open':openJournal();return;
    case 'journal-view-entry':{
      const entry=data.journal.get(id);
      if(entry&&!entry.deleted)openJournal(entry.day,id);
      else notify('This journal entry is unavailable');
      return;
    }
    case 'journal-search':openJournalSearch();return;
    case 'journal-month':journalMonth(id&&validDay(id)?id:state.date,b.id);return;
    case 'journal-month-day':openJournal(id);return;
    case 'journal-view':
      if(journalView!==id)void work(async()=>{
        if(!await journal.flushAll())throw new Error('Retry the unsaved entry before switching views.');
        journalView=id;libraryLimit=24;render();
      });
      return;
    case 'journal-filter':libraryMode=id;libraryLimit=24;renderJournalLibrary();
      document.querySelector('[data-action=journal-filter][aria-pressed=true]')?.focus({preventScroll:true});return;
    case 'journal-library-more':libraryLimit+=24;renderJournalLibrary();return;
    case 'journal-details':openJournalDetails(id);return;
    case 'journal-reading':toggleJournalReading(id);return;
    case 'journal-add-file':journalFileSheet(id);return;
    case 'journal-template-edit':editJournalTemplate(id);return;
    case 'journal-export':openJournalExport();return;
    case 'journal-template':openJournalTemplates();return;
    case 'journal-use-template':{
      const template=Object.hasOwn(builtInJournalTemplates,id)?builtInJournalTemplates[id][1]:preferences().journalTemplates.find(row=>row.id===id)?.body;
      if(!template)return;
      const rows=journal.entries(state.date);
      const empty=rows.find(entry=>entry.type==='entry'&&!data.journal.has(entry.id)&&!journal.text(entry.id).trim()&&!journal.title(entry.id));
      if(!empty&&rows.length>=MAX_ENTRIES_PER_DAY){notify('That date already has 20 journal entries');return;}
      const entry=empty||journal.start(state.date);
      journal.input(entry.id,template);
      render();
      sheetReturn=$('journal-field-'+entry.id);closeSheet();return;
    }
    case 'journal-task-note':openTaskNote(id);return;
    case 'journal-create-task':{
      const title=b.dataset.selection??journalSelection(id);
      delete b.dataset.selection;
      openJournalTaskComposer(id,title);return;
    }
    case 'journal-review':
      if(reviewMode)resetJournalReview();else reviewMode='daily';
      renderJournalReview();
      if(reviewMode)$('journal-review-title').focus();
      return;
    case 'journal-review-mode':
      if(reviewMode!==id){resetJournalReview();reviewMode=id;renderJournalReview();$('journal-review-title').focus();}
      return;
    case 'journal-review-more':reviewLimit+=15;renderJournalReview();$('journal-review-title').focus();return;
    case 'journal-review-leave':reviewDismissed.add(id);renderJournalReview();$('journal-review-title').focus();return;
    case 'journal-review-write':{
      const day=reviewPeriod().first;
      const existing=reviewEntry(day,reviewMode);
      if(!existing&&journal.entries(day).length>=MAX_ENTRIES_PER_DAY){notify('That date already has 20 journal entries');return;}
      openJournal(day,(existing||journal.start(day,false,{type:reviewMode})).id);
      return;
    }
    case 'journal-review-follow-up':openJournalTaskComposer('', '', id);return;
    case 'journal-back':leaveJournal();return;
    case 'journal-added':journalShowAdded=!journalShowAdded;render();return;
    case 'journal-add':{
      if(journal.entries(state.date).length>=MAX_ENTRIES_PER_DAY)return;
      const entry=journal.start(state.date);
      render();
      $('journal-field-'+entry.id)?.focus();
      return;
    }
    case 'journal-insert':insertCompletedTasks();return;
    case 'journal-retry':void journal.flush(id,true);return;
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
    case 'privacy':openPrivacy();return;
    case 'search':openSearch();return;
    case 'overview':planner.open('overview',state.scope);return;
    case 'suggest-today':planner.open('suggestions',state.scope);return;
    case 'all-suggestions':openFilter(null,'suggested');return;
    case 'more-results':searchLimit+=60;renderSearch(searchQuery);return;
    case 'apply-filter':openFilter(preferences().filters.find(f=>f.id===id));return;
    case 'list-templates':openListTemplate();return;
    case 'focus':openFocus(id);return;
    case 'field-add':if($('custom-fields').children.length<12)$('custom-fields').insertAdjacentHTML('beforeend',customFieldRow());scheduleDraftSave();return;
    case 'field-remove':b.closest('.custom-field').remove();scheduleDraftSave();return;
    case 'share-more':renderShare(true);return;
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
      case 'planner-undo':await planner.undo();break;
      case 'planner-pick':case 'planner-dismiss':{
        const task=data.task.get(id), day=now(),pick=action==='planner-pick';
        if(!task||!scopedActive(task))break;
        const field=pick?'dailySelection':'dismissedDay';
        if(task[field]===day)break;
        await commit([put('task',{...task,[field]:day})]);
        planner.feedback(pick?'Added to Today.':'Hidden from today’s suggestions.',async()=>{
          const current=data.task.get(id);
          if(current&&current[field]===day)await commit([put('task',{...current,[field]:task[field]||''})]);
          planner.feedback('Selection updated.');
        });
        break;
      }
      case 'dismiss-missed':missedRead++;missed=await native('dismissMissed',{id});renderMissed();notify('Missed reminders dismissed');break;
      case 'complete':await toggleComplete(id);break;
      case 'toggle-today':{
        const task=data.task.get(id);
        if(!task||!scopedActive(task))break;
        const today=now(), selection=task.dailySelection===today?'':today;
        await commit([put('task',{...task,dailySelection:selection})]);
        b.textContent=selection?'Remove from Today':'Add to Today';
        b.setAttribute('aria-pressed',String(Boolean(selection)));
        notify(selection?'Added to Today':'Removed from Today',async()=>{
          const current=data.task.get(id);
          if(current?.dailySelection!==selection)return;
          await commit([put('task',{...current,dailySelection:task.dailySelection||''})]);
          notify('Today pick restored');
        });
        break;
      }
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
        const assets=task.attachments.filter(a=>!assetUsed(a,id));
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
      case 'duplicate-list':{
        const source=data.list.get(id);
        if(!source)break;
        const copy={...source,id:crypto.randomUUID(),name:source.name.slice(0,63)+' (copy)'};
        const open=tasks().filter(t=>t.listId===id&&scopedActive(t));
        const copies=new Map(open.map(t=>[t.id,crypto.randomUUID()]));
        const records=open.map(t=>put('task',makeTask(t.title,{
          id:copies.get(t.id),listId:copy.id,parentId:copies.get(t.parentId)||'',
          notes:t.notes,steps:t.steps,tags:t.tags,attachments:t.attachments,priority:t.priority,
          planned:t.planned,due:t.due,plannedTime:t.plannedTime,dueTime:t.dueTime,duration:t.duration,
          section:t.section,rank:t.rank,fields:t.fields,grocery:t.grocery,aisle:t.aisle,
          repeat:t.repeat,interval:t.interval,repeatDays:t.repeatDays,repeatUntil:t.repeatUntil,
          repeatCount:t.repeatCount?Math.max(1,t.repeatCount-(t.occurrence||0)):0,
          repeatFrom:t.repeatFrom,repeatPaused:t.repeatPaused,habit:t.habit,missed:t.missed
        })));
        await commit([put('list',copy),...records]);
        state.scope=copy.id;state.mode='day';closeSheet();render();notify('List duplicated');break;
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
      case 'widget':{
        const message=await native('widget'), status=$('widget-status');
        if(status&&message){status.textContent=message;status.hidden=false;}
        break;
      }
      case 'enable-task-links':
        await native('enableTaskLinks');notify('Device task links enabled');break;
      case 'copy-task-link':
        if(data.task.has(id)){await native('copyText',{text:'kritado-task://open/'+id});notify('Device task link copied');}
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
        const copy=makeTask(t.title,{...t,id:crypto.randomUUID(),created:Date.now(),calendarSource:'',occurrenceSchedule:null,agendaRank:0,agendaOrderDay:'',dailySelection:'',dismissedDay:'',completed:0,deleted:0,series:'',seed:'',occurrence:0,nextId:'',steps:t.steps.map(s=>({...s,done:false}))});
        await commit([put('task',copy)]);openTask(copy.id);notify('Task duplicated');break;
      }
      case 'open-link':await native('openLink',{url:id});break;
      case 'attach':await addAttachment();break;
      case 'pick-photo':await addAttachment('photo');break;
      case 'capture-voice':await startMedia('audio');break;
      case 'capture-photo':await startMedia('photo');break;
      case 'save-media':await finishMedia();break;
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
        const shared=assetUsed(id,t.id);
        await commit([put('task',{...t,attachments:t.attachments.filter(a=>a!==id)})],shared?[]:[remove('attachment',id)]);
        finishEditor('task:'+t.id);openTask(t.id);notify('Attachment removed');break;
      }
      case 'print-checklist':await printChecklist();break;
      case 'save-checklist-pdf':await printChecklist(true);break;
      case 'share-text':await share(false);break;
      case 'share-image':await share(true);break;
      case 'copy-checklist':await share(false,true);break;
      case 'save-checklist-image':await share(true,true);break;
      case 'journal-entry-menu':await openJournalEntryMenu(id);break;
      case 'note-format':{
        const field=$('task-form').elements.notes;
        if(!journalFormats.some(item=>item[0]===b.dataset.style))break;
        const {body,caret}=formatSelection(field,b.dataset.style);
        field.value=body;field.focus();field.setSelectionRange(caret,caret);
        field.dispatchEvent(new Event('input',{bubbles:true}));break;
      }
      case 'journal-format':await applyJournalFormat(id,b.dataset.style);break;
      case 'journal-pick-file':case 'journal-pick-photo':{
        const source=$('journal-file-controls'), photo=action==='journal-pick-photo';
        const file=await native('pick',{purpose:photo?'photo':'attachment'});
        if(!file)break;
        if(photo&&!previewImage(file))throw new Error('Choose a PNG, JPEG, or WebP photo under 5 MB.');
        await addJournalAsset(id,{id:crypto.randomUUID(),...file});
        if(source&&currentSheet(source))journalFileSheet(id);
        break;
      }
      case 'journal-capture-photo':await startMedia('photo',id);break;
      case 'journal-record-audio':await startMedia('audio',id);break;
      case 'journal-file':await openJournalAsset(id,b.dataset.entry);break;
      case 'journal-remove-file':{
        const entryId=b.dataset.entry;
        if(!confirm('Remove this attachment from the journal entry?'))break;
        await updateAnyJournalEntry(entryId,entry=>commit([put('journal',{...entry,
          attachments:(entry.attachments||[]).filter(file=>file!==id),updated:Date.now()})],
          assetUsed(id,'',entryId)?[]:[remove('attachment',id)]));
        if(currentSheet(b))journalFileSheet(entryId);
        notify('Attachment removed');break;
      }
      case 'journal-template-delete':
        if(confirm('Delete this template? Existing entries keep their text.')){
          await commit([put('settings',{...preferences(),journalTemplates:preferences().journalTemplates.filter(item=>item.id!==id)})]);
          openJournalTemplates();
        }
        break;
      case 'journal-print':await printJournal(id);break;
      case 'journal-link-task':openJournalTaskPicker(id);break;
      case 'journal-unlink':
        await updateJournalEntry(id,entry=>commit([put('journal',{...entry,taskIds:(entry.taskIds||[]).filter(task=>task!==b.dataset.task),updated:Date.now()})]));
        $('journal-field-'+id)?.focus({preventScroll:true});notify('Task unlinked');break;
      case 'journal-restore-text':{
        await updateJournalEntry(id,entry=>{
          const version=entry.history?.[Number(b.dataset.version)];
          if(!version)throw new Error('This earlier version is unavailable.');
          return commit([put('journal',withJournalBody(entry,version.body))]);
        });
        if(currentSheet(b)){sheetReturn=$('journal-field-'+id);closeSheet();}
        notify('Earlier version restored');break;
      }
      case 'journal-delete':case 'journal-restore':case 'journal-purge':
        await changeJournalTrash(id,action);
        if(action==='journal-delete'&&currentSheet(b)&&data.journal.get(id)?.deleted){
          sheetReturn=$('journal-entries').querySelector('textarea');closeSheet();
        }
        break;
      case 'backup':await backup();break;
      case 'protected-backup':backupPassword();break;
      case 'export-notes':{
        const task=id?data.task.get(id):null;
        const rows=id?(task?[task]:[]):tasks().filter(t=>!t.deleted);
        if(!rows.length){notify('There are no saved tasks to export');break;}
        const format=b.closest('.notes-export').querySelector('select').value==='md'?'md':'txt';
        const serialize=format==='md'?taskNotesMarkdown:taskNotesText;
        const text=serialize(rows,listName,a=>data.attachment.get(a)?.name);
        b.focus({preventScroll:true});
        if(await native('export',{name:'kritado-'+(id?'task':'tasks')+'-'+now()+'.'+format,text}))notify('Task export saved');
        break;
      }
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
        if(!await journal.flushAll())throw new Error('Retry your unsaved journal entries before replacing this workspace.');
        await native('commit',{replace:true,upsert:importDraft,drop:[]});importDraft=null;
        journal.blank.clear();journal.defaultBlank.clear();
        for(const key of drafts.keys())if(key.startsWith('task:'))drafts.delete(key);
        persistDrafts();
        state.scope='all';await reload(true);missedDirty=true;closeSheet();notify('Backup restored');break;
      case 'reminder-wake':{
        const button=$('after-quit'),enabled=await native('reminderWake',{enabled:button.dataset.enabled!=='true'});
        showWakeSetting(button,enabled);
        $('notification-status').textContent=enabled?'Windows can start Kritado for a reminder while you are signed in. Keep this executable in its current folder.':'Keep Kritado in the notification area to receive reminders.';
        break;
      }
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
  e.dataTransfer.setData('application/x-kritado-task',draggedTask);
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
  if(!id||!target||e.dataTransfer.getData('application/x-kritado-task')!==id)return;
  draggedTask='';clearDrop();e.preventDefault();
  if(target.dataset.planRow){
    const box=target.getBoundingClientRect();
    void work(()=>arrangeTask(id,target.dataset.planRow,e.clientY>box.top+box.height/2));
  }else if(target.dataset.id!==data.task.get(id)?.planned)void work(()=>movePlannedTask(id,target.dataset.id));
});
document.addEventListener('dragend',()=>{draggedTask='';clearDrop();});
document.addEventListener('beforeinput',e=>stopOversizeJournalInput(e,e.data));
document.addEventListener('paste',e=>stopOversizeJournalInput(e,e.clipboardData?.getData('text/plain')));
function journalSelection(id) {
  const field=$('journal-field-'+id);
  return field?.value.slice(field.selectionStart,field.selectionEnd).trim().replace(/\s+/g,' ').slice(0,500)||'';
}
document.addEventListener('pointerdown',e=>{
  const b=e.target.closest('[data-action=journal-create-task]');
  if(b)b.dataset.selection=journalSelection(b.dataset.id);
});
document.addEventListener('focusin',e=>{if(e.target.dataset.journalId)lastJournalField=e.target.dataset.journalId;});
document.addEventListener('focusout',e=>{
  const id=e.target.dataset.journalId||e.target.dataset.journalTitle;
  if(id)void journal.flush(id);
});
function previewTaskNotes(){
  if($('task-note-format')?.open)
    $('note-preview').innerHTML=journalBodyHtml($('task-form').elements.notes.value,true);
}
document.addEventListener('toggle',e=>{if(e.target.id==='task-note-format')previewTaskNotes();},true);
document.addEventListener('input',e=>{
  if(e.target.name==='notes'&&e.target.form?.id==='task-form')previewTaskNotes();
  if(e.target.matches('.journal-text')){journalInput(e.target);return;}
  if(e.target.dataset.journalTitle){const id=e.target.dataset.journalTitle;journal.input(id,journal.text(id),e.target.value);return;}
  if(e.target.id==='journal-query')renderJournalSearch();
  if(e.target.id==='journal-task-query')renderJournalTaskPicker();
  if(e.target.form===editor?.form)scheduleDraftSave();
  if(e.target.id==='inline-title'){
    state.inlineDraft=e.target.value;if(!state.inlineDraft.trim()){state.inlineLiteral=false;state.inlineFields=[];}
    syncInline();scheduleDraftSave();
  }
  if(e.target.id==='capture-title'||e.target.id==='capture-plan')capturePreview();
  if(e.target.id==='search-field'){searchQuery=e.target.value;searchLimit=60;clearTimeout(searchTimer);searchTimer=setTimeout(()=>renderSearch(searchQuery),110);}
  if(e.target.form?.id==='task-form'&&/^(repeat|interval|due|planned|reminder|missed)/.test(e.target.name))repeatPreview();
});
document.addEventListener('change',e=>{
  if(e.target.matches('#welcome-flow [name=home]')){welcomeHome=e.target.value;welcomeTried.clear();showWelcome();document.querySelector('#welcome-flow [name=home]').focus();return;}
  if(e.target.id==='journal-date'){setDate(e.target.value,e.target.value===now());return;}
  if(e.target.id==='journal-tag-filter'){libraryTag=e.target.value;libraryLimit=24;renderJournalLibrary();return;}
  if(e.target.form?.id==='journal-export-form'){
    const photos=e.target.form.elements.photos;
    photos.closest('label').hidden=e.target.form.elements.format.value!=='html';
  }
  if(e.target.form?.id==='journal-search-form')renderJournalSearch();
  if(e.target.form?.id==='settings-form')applyTheme();
  if(e.target.form?.id==='plan-form')previewPlan();
  if(e.target.form?.id==='event-form'){
    if(e.target.name==='preset')updateEventPreset(calendarTask);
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
  if(e.target.form?.id==='filter-form'){searchLimit=60;renderSearch($('search-field').value);}
  if(e.target.form?.id==='share-form')renderShare();
  if(e.target.id==='batch-operation'){$('batch-date').hidden=e.target.value!=='plan';$('batch-list').hidden=e.target.value!=='move';}
});
const calendarKeySteps={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7};
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&state.rail&&!$('sheet').open){
    state.rail=false;renderRail(tasks());
    document.querySelector('.mobile-nav [data-action=toggle-rail]').focus();
    e.preventDefault();return;
  }
  if(!isAndroid&&e.ctrlKey&&!e.altKey&&!e.shiftKey&&e.key.toLowerCase()==='j'&&state.ready){
    e.preventDefault();if(!e.repeat)openJournal();return;
  }
  if(e.key==='Escape'&&state.scope==='journal'&&!$('sheet').open){
    e.preventDefault();
    if(e.target.matches('.journal-text'))$('journal-heading').focus({preventScroll:true});
    else if(journalReturn||preferences().home!=='journal')leaveJournal();
    return;
  }
  const cell=e.target.closest('#calendar .date-cell');
  if(cell&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.shiftKey){
    const date=cell.dataset.id;
    let next='';
    if(Object.hasOwn(calendarKeySteps,e.key))next=shiftDay(date,calendarKeySteps[e.key]);
    else if(e.key==='Home'||e.key==='End')next=shiftDay(calendarWeekStart(date),e.key==='Home'?0:6);
    if(validDay(next)){
      e.preventDefault();setDate(next);
      $('calendar').querySelector('.date-cell.chosen')?.focus({preventScroll:true});return;
    }
  }
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&!e.altKey&&state.ready){e.preventDefault();openSearch();return;}
  if(e.target.id==='capture-title'&&e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();$('capture-form').requestSubmit();return;}
  if(e.key.toLowerCase()==='n'&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!$('sheet').open&&!e.target.matches('textarea,input,[contenteditable]')&&state.ready){
    e.preventDefault();
    if(state.scope==='journal'&&preferences().home==='journal')startWriting();else openCapture();
  }
});
document.addEventListener('submit',e=>{
  e.preventDefault();const form=e.target,submitTarget=e.submitter?.value;
  if(form.id==='journal-search-form'){renderJournalSearch();return;}
  syncDay();
  work(async()=>{
    if(form.id==='backup-password'){
      const password=form.elements.password.value;
      if(password!==form.elements.repeat.value)throw new Error('The passphrases do not match.');
      await backup(password);return;
    }
    if (form.id === 'inline-form') {
      const raw = new FormData(form).get('title');
      const {title,listId,planned,due,reminder,tags,repeat}=inlinePreview(raw);
      if (!title) throw new Error('Enter a task title.');
      const task=makeTask(title,{listId,planned,due,reminder,repeat,tags:[...new Set(tags)]});
      const snapshot=[state.inlineDraft,state.inlineDue,state.inlineList,state.inlineLiteral,state.inlineFields];
      // A slow write must preserve what was typed while it was in progress.
      await commit([put('task',task)]);
      if(snapshot.every((value,i)=>value===[state.inlineDraft,state.inlineDue,state.inlineList,state.inlineLiteral,state.inlineFields][i]))resetInline();
      if(!isIOS)$('inline-title')?.focus({preventScroll:true});
      else $('inline-title')?.blur();
      notify(planned ? 'Task added for ' + (planned === now() ? 'today' : showDate(planned)) : 'Task added to ' + listName(listId), async () => {
        await commit([], [remove('task', task.id)]);
        notify('Capture undone');
      });
      if(reminder&&!isIOS)await native('notifications');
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
    if(form.id==='journal-export-form'){await exportJournal(form);return;}
    if(form.id==='journal-details-form'){
      const values=new FormData(form), id=form.dataset.id;
      const names=values.getAll('tracker'), trackerValues=values.getAll('value');
      if(names.some((name,i)=>Boolean(name.trim())!==Boolean(trackerValues[i].trim())))throw new Error('Enter both a tracker name and its value.');
      const details=journalMetadata({tags:values.get('tags').split(','),place:values.get('place'),
        mood:Number(values.get('mood')),favorite:values.has('favorite'),trackers:names.map((name,i)=>({name,value:trackerValues[i]}))});
      await updateAnyJournalEntry(id,entry=>commit([put('journal',{...entry,...details,updated:Date.now()})]));
      if(currentSheet(form))closeSheet();
      return;
    }
    if(form.id==='journal-template-form'){
      const f=form.elements, pref=preferences(), key=form.dataset.id||crypto.randomUUID();
      const items=pref.journalTemplates, index=items.findIndex(row=>row.id===key);
      if(index<0&&items.length>=10)throw new Error('You can save up to 10 personal templates.');
      const [template]=journalTemplates([{id:key,name:f.name.value,body:f.body.value}]);
      if(!template)throw new Error('Enter a name and writing prompts.');
      const saved=items.slice();
      if(index<0)saved.push(template);else saved[index]=template;
      await commit([put('settings',{...pref,journalTemplates:saved})]);
      if(currentSheet(form))openJournalTemplates();
      return;
    }
    if(form.id==='journal-date-form'){
      const id=form.dataset.id, day=form.elements.day.value;
      if(!validDay(day))throw new Error('Choose a valid entry date.');
      await updateJournalEntry(id,entry=>{
        if(entry.day===day)return;
        assertJournalRoom(day);
        return commit([put('journal',{...entry,day,updated:Date.now()})]);
      });
      if(currentSheet(form))openJournal(day,id);
      notify('Entry date saved');return;
    }
    if(form.id==='journal-note-form'){
      const id=form.dataset.id, task=data.task.get(id), day=form.elements.day.value, body=form.elements.body.value;
      if(!task||task.deleted)throw new Error('This task is unavailable.');
      if(!body.trim()||body.length>MAX_JOURNAL_BODY)throw new Error('Enter a note up to 40,000 characters.');
      const entry=makeJournal(day,{body,type:'taskNote',taskIds:[id]});
      await journal.enqueue(()=>{
        assertJournalRoom(day);
        return commit([put('journal',entry)]);
      });
      if(currentSheet(form))openTask(id,true);
      notify('Task note saved');return;
    }
    if(form.id==='journal-link-form'){
      if(!submitTarget)return;
      const id=form.dataset.id;
      await updateJournalEntry(id,entry=>{
        const task=data.task.get(submitTarget);
        if(!task||task.deleted)throw new Error('This task is unavailable.');
        return commit([put('journal',addJournalTask(entry,task.id))]);
      });
      if(currentSheet(form)){sheetReturn=$('journal-field-'+id);closeSheet();}
      notify('Task linked');return;
    }
    if(form.id==='journal-task-form'){await createJournalTask(form);return;}
    if(form.id==='event-form'){
      const message=await handOffEvent(calendarTask,form,submitTarget);
      if(message)notify(message);return;
    }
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
        return makeTask(parsed?.title||title,{listId,planned:explicitPlan||parsed?.planned||(parsed?.repeat?now():''),repeat:parsed?.repeat||'none',reminder,
          attachments:incoming?[incoming.id]:[],notes:template?.notes||'',steps:template?.steps||[],tags:[...new Set([...(template?.tags||[]),...(parsed?.tags||[])])].slice(0,30)});
      });
      await commit([...created.map(t=>put('task',t)),...(incoming?[put('attachment',{...incoming,incoming:true})]:[])]);
      const stillEditing=editor?.form===form;
      finishEditor(editorKey);if(stillEditing)closeSheet();
      notify(created.length===1?'Added to '+listName(created[0].listId):created.length+' tasks added',async()=>{
        await commit([], [...created.map(t=>remove('task',t.id)),...(incoming?[remove('attachment',incoming.id)]:[])]);notify('Capture undone');
      });
      if(!isIOS&&created.some(t=>t.reminder))await native('notifications');
    }else if(form.id==='task-form'){
      const previous=data.task.get(form.dataset.id), t=fieldsFromForm(form,previous);
      if(!t.title)throw new Error('Enter a task title.');
      if(t.reminder&&!localMoment(t.reminder))throw new Error('Choose a valid reminder date and time.');
      if(!canParent(t.id,t.parentId,data.task))throw new Error('This task has an invalid parent.');
      const updated=auditEdit(previous,t.listId===previous.listId&&t.section===previous.section?t:{...t,rank:0});
      await commit([put('task',updated)]);
      const stillEditing=editor?.form===form;
      finishEditor('task:'+t.id);if(stillEditing)closeSheet();notify('Task saved');
      if(!isIOS&&((t.reminder&&t.reminder!==previous.reminder)||(t.extraReminders.length&&JSON.stringify(t.extraReminders)!==JSON.stringify(previous.extraReminders))))await native('notifications');
    }else if(form.id==='list-form'){
      const values=new FormData(form),name=values.get('name').trim();
      if(!name)throw new Error('Enter a list name.');
      const id=form.dataset.id||crypto.randomUUID();
      const details=listDetails({group:values.get('group'),sections:values.get('sections').split(/\r?\n/),sort:values.get('sort'),grocery:values.has('grocery')});
      const detached=tasks().filter(t=>t.listId===id&&t.section&&!details.sections.includes(t.section)).map(t=>put('task',{...t,section:'',rank:0}));
      const color=normalizeListColor(values.get('color'));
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
      await commit([put('settings',{...pref,home:f.get('home'),smartCapture:f.has('smartCapture'),keepCaptureText:f.has('keepCaptureText'),backupInterval,backupSince:pref.backupSince||(backupInterval?now():''),
        theme:f.get('theme'),density:f.get('density'),defaultList:f.get('defaultList'),
        palette:settingsDetails({palette:f.get('palette')}).palette,calendarListColors:f.has('calendarListColors'),
        reminderPrivacy:f.has('private'),journalPreviews:f.has('journalPreviews'),quietStart,quietEnd,carry:f.get('carry'),vacationUntil:f.get('vacationUntil'),
        highContrast:f.has('highContrast'),largeText:f.has('largeText'),firstDay:f.get('firstDay')})]);
      if(pref.home!==preferences().home){applyHome();render();}
      setPlanningAi(f.has('planningAI'));
      closeSheet();notify('Settings saved');
    }
  });
});
function handleLaunch(event){
  if(!state.ready){state.launch=event;return;}
  if(event.event==='today'){
    if(state.busy){pendingLaunch.push(event);return;}
    closeSheet();state.mode='day';state.scope='all';state.rail=false;setDate(now(),true);return;
  }
  if(event.event==='writeJournal'||event.event==='quickAdd'||event.event==='showTask'||event.event==='sharedFile'||event.event==='openWidget'||event.event==='openFocus') {
    if(state.busy){pendingLaunch.push(event);return;}
    if(event.event==='writeJournal'){captureJournalToday();return;}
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
  if(event.event==='flushJournal'){void journal.flushAll();return;}
  if(event.event==='systemBack'){
    if(welcomeIsOpen())finishWelcome();
    else if($('sheet').open)closeSheet();
    else if(state.rail){state.rail=false;renderRail(tasks());document.querySelector('.mobile-nav [data-action=toggle-rail]')?.focus();}
    else if(state.scope==='journal')leaveJournal();
    return;
  }
  if(event.event==='shareError'){notify(event.message||'The shared file could not be read.');return;}
  if(event.event==='workspaceChanged'||event.event==='completeTask')void applyNativeChange(event);
}
async function applyNativeChange(event) {
  while(state.busy) await new Promise(resolve=>setTimeout(resolve,50));
  await work(async()=>{
    if(event.event==='workspaceChanged'){await reload();missedDirty=true;cloudSync.schedule();}
    else if(scopedActive(data.task.get(event.id)||{deleted:true})) await toggleComplete(event.id);
  });
}
addEventListener('kritado-native',e=>handleLaunch(e.detail));
function flushLocalEditing(){
  void journal.flushAll();
  flushDrafts();
}
addEventListener('pagehide',flushLocalEditing);
addEventListener('blur',flushLocalEditing);
document.addEventListener('visibilitychange',()=>{if(document.hidden)flushLocalEditing();else {checkDay();refreshMissed();}});
addEventListener('focus',()=>{checkDay();refreshMissed();});
setInterval(()=>{if(!document.hidden)refreshMissed();},60000);
async function boot(){
  $('agenda').replaceChildren($('loading-template').content.cloneNode(true));
  try{
    await openProtectedDrafts();
    await reload(true);
    draftButton();
    const launch=await native('ready'), queued=state.launch;
    hostReady=true;state.launch=null;
    if(launch?.event)handleLaunch(launch);
    if(queued)handleLaunch(queued);
    offerWelcome(launch,queued);
    checkDay();refreshMissed();
  }catch(error){
    $('agenda').innerHTML='<div class="load-error"><h2>Could not open Kritado</h2><p>'+escape(error.message)+'</p><button class="primary" data-action="retry">Try again</button></div>';
    state.ready=false;
  }
}
boot();
