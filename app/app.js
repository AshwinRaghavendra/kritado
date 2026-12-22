import {taskChanges,taskFileIds,stageTaskFile,taskEditTransaction,duplicateTask,alarmEdits,taskCompletions} from './task-editor.js';
import {listLayout,orderedLists,organizeLists,keepGroups,organizationUndo} from './list-order.js';
import {enableTaskDrag,planTaskMove} from './task-drag.js';
import {reviewInbox} from './inbox-review.js';
import {reviewFollowUps} from './follow-ups.js';
import {openItemRestore} from './item-restore.js';
import {tasksForDay,dayOrder,fitsTime,isOverdue,sortTasks,planSort,scopedActive,deadlineOrder,listHierarchy,listSummary,completedRepeats,repeatSeries} from './agenda.js';
import {createPlanningPanel} from './planning-panel.js';
import {createListNotes} from './list-notes.js';
import {suggestedForToday} from './planning.js';
import {relatedTasks} from './semantic.js';
import {calendarForm,updateEventPreset,updateEventTime,handOffEvent} from './calendar-handoff.js';
import {syncDigest} from './sync-crypto.js';
import {activeWelcomeSteps,welcomeExample} from './welcome.js';
import {recordClock,recordedAt,completionDay,completionFields} from './record-time.js';
import {calendarStream,activityDays,creationDay} from './activity.js';
import {$,escape,fmt,longDate,now,formatClock,formError,icon,previewSlice,composing} from './ui.js';
import {calendarGrid,weekLabel} from './calendar-view.js';
import {openMicrosoftImport} from './ms-todo-panel.js';
import {setupSettingsHelp,explainSettingsChoice,fillSettingsHints} from './settings-help.js';
import {oneDriveSettings} from './sync-ui.js';
import {protectedBackup,protectBackup,unlockBackup,base64Bytes,localRecovery} from './backup.js';
import {data,loadWorkspace,commitWorkspace,applyWorkspaceChanges} from './workspace.js';
import { native, isAndroid, isIOS, isWindows } from './native.js';
import * as feedback from './feedback.js';
import {Journal, journalBackupRows, journalHasContent, journalHashtag, journalKey, journalKind, withJournalRevision} from './journal.js';
import {showMediaEditor,focusMediaCaret,formatWriting,fitTextField} from './journal-media-editor.js';
import {showJournalViewer} from './journal-viewer.js';
import {mediaParts,mediaToken,mediaFileIds,insertMedia,mediaText} from './journal-media.js';
import {journalArticle, journalBodyHtml, journalDetailsText, journalHtml, sharedJournalArticle} from './journal-format.js';
import {createSharing} from './sharing.js';
import {createJournalBooks,chapterTitle,newlyReadableChapters} from './books.js';
import {
  DAYS, COLORS, DEFAULT_LIST_COLOR, normalizeListColor, MAX_FILE, calendarIndex, dayKey, dateOf, shiftDay, shiftMonth, weekStart,
  showDate, validDay, makeTask, makeJournal, localPlan, quickCapture, nextOccurrence, moveOccurrence, repeatForecast, taskMatcher, readBackup, writeBackup, daysBetween,
  disposableOccurrence,undoTaskChange,hasTaskReference,sameValue,advanceOccurrence,taskSearchText
} from './model.js';
import { MAX_JOURNAL_BODY, MAX_JOURNAL_TASKS, APP_PALETTES, normalizePalette, UI_FONTS, normalizeFont, taskDetails, listDetails, settingsDetails, listTemplate, localMoment, canPreviewImage, readTaskFile, writeTaskCsv, taskFingerprint, canParent, auditEdit, completeHistoryNotes } from './phase1.js';
import {loadDrafts,parseDrafts,removeRetiredTaskFields,encodeDrafts,retainedOnRestore,clearLocalDrafts,journalDraftSnapshot,readJournalDraft,readEditor,writeEditor,taskDraft,taskDraftConflicts} from './drafts.js';
import {stageBackup,readFileBackup,protectedStage,backupSnapshot} from './file-backup.js';
import {partWriter,isStream} from './file-parts.js';
import {attachVoicePlayer} from './voice-player.js';
import {attachmentExport,checkedAttachment,stageAttachment,checkStaged} from './sync-files.js';

import {readCalendarFile,httpsLink,taskNotesText,taskNotesMarkdown,journalText,sharedContent} from './handoff.js';
import {captureReviewFields,reviewCapture} from './capture-review.js';

const locale = new Intl.Locale(Intl.DateTimeFormat().resolvedOptions().locale);
const localFirstDay = (locale.getWeekInfo?.()?.firstDay ?? locale.weekInfo?.firstDay ?? 1) % 7;
const calendarWeekStart = date => {
  const setting=preferences().firstDay;
  return weekStart(date,setting==='sun'?0:setting==='mon'?1:localFirstDay);
};
const state = { date:now(), day:now(), followToday:true, mode:'day', scope:'all', rail:false, calendarLayer:'tasks', calendarDetail:false, inlineDraft:'', inlineDue:'', inlineList:null, inlineLiteral:false, inlineFields:[], limit:50, busy:false, ready:false };
const journal=new Journal(data.journal,async(entry,staged=[],targetBookId='')=>{
  const linked=new Set(mediaFileIds(entry));
  const upsert=staged.filter(file=>linked.has(file.id)&&!data.attachment.has(file.id))
    .map(file=>put('attachment',{...file,draftFile:file.id}));
  const removed=mediaFileIds(data.journal.get(entry.id))
    .filter(id=>!linked.has(id)&&!assetUsed(id,'',entry.id)).map(id=>remove('attachment',id));
  const book=targetBookId&&books.appendChapter(targetBookId,entry.id);
  if(book)upsert.push(put('book',book));
  const result=await commit([...upsert,put('journal',entry)],removed);
  if(targetBookId&&!book)notify('The book is full or unavailable. Find this entry in Books → Unfiled.');
  return result;
},id=>{journalDraftChanged(id);paintJournalStatus(id);},data.attachment);
let journalReturn=null, journalRollover=false, journalShowAdded=false;
let reviewMode='', reviewLimit=15;
let journalEntryId='', journalEditingId='', journalEntrySource=null;
let journalView='timeline', libraryMode='all', libraryTag='', libraryLimit=24, libraryGallery=false;
let journalCalendarOrigin=null;
const reviewDismissed=new Set();
let androidBackEnabled=false;
const expandedSteps=new Set();
const childLimits=new Map();
let draggedTask='';
let planTargets=new Set();
let undo = null;
let toastTimer = 0;
let sheetReturn = null;
let settingsOrigin = null;
let searchTimer = 0;
let relatedSearchTimer=0, relatedSearchRevision=0;
let importDraft = null;
const restoreStages=new Set();
function rememberRestoreFiles(records){
  for(const {kind,value} of records)if(kind==='attachment'&&value.draftFile)restoreStages.add(value.draftFile);
}
async function releaseRestoreStages(){
  const ids=[...restoreStages];restoreStages.clear();
  for(const id of ids)await native('draftFileRemove',{id}).catch(()=>{});
}
let calendarTask=null;
let fileDraft = null;
let activeFilter = null;
let focusInterval = 0;
let mediaSession = null;
let stopVoice;
let searchQuery = '', searchLimit=60;
const put = (kind,value) => ({kind,value});
const remove = (kind,id) => ({kind,id});
const preferenceDefaults={id:'preferences',theme:'system',density:'comfortable',defaultList:'',reminderPrivacy:false,...settingsDetails({})};
// Editing one device preference must not turn every fallback into an explicit sync choice.
const changedSettings=fields=>put('settings',{id:'preferences',...data.settings.get('preferences'),...fields});
const preferences = () => {
  const saved={...preferenceDefaults,...data.settings.get('preferences')};
  delete saved.accent;
  saved.palette=normalizePalette(saved.palette);
  return saved;
};
const tasks = () => [...data.task.values()];
const installedApp=isAndroid||isWindows||isIOS;
const appleKeyboard=isIOS||/Mac|iPhone|iPad|iPod/.test(navigator.platform);
let assistantAvailable=false,projectBookIds=[],bookGrants=[],assistantModule;
let isMac=false;
const mobileHaptics=()=>isAndroid||(isIOS&&!isMac);
const listsInOrder=()=>orderedLists(data.list.values(),preferences().listGroups);
const listNotes=createListNotes({data,state,preferences,listsInOrder,put,commit,notify,dialog,sheetHeader,closeSheet,
  formActions,showTaskScope,excerpt:entry=>journalExcerpt(mediaText(entry,()=>null),'')});
const planner=createPlanningPanel({tasks,lists:()=>listsInOrder().filter(l=>!l.deleted),calendarWeekStart,preferences,dialog,sheetHeader,journal,
  listReminder:listNotes.brief,
  projects:()=>projectBookIds.some(id=>data.book.has(id))});
const sharing=createSharing({data,native,installed:installedApp,pdfSessions:isAndroid||isIOS,dialog,sheetHeader,closeSheet,work,notify,commit,
  afterImport(format,id){
    state.mode='day';state.rail=false;
    if(format==='kritado-list'){state.scope=id;render();}
    else if(format==='kritado-book'){state.scope='journal';showBook(id);}
    else openJournal(data.journal.get(id).day,id);
  }});
const books=createJournalBooks({data,journal,commit,work,dialog,sheetHeader,closeSheet,render,notify,sharing,
  enterBooks,guardJournalEdits,pinImpact:listNotes.pinImpact,previews:()=>preferences().journalPreviews,
  writeInBook:bookId=>{
    const day=now();
    openJournal(day,journal.start(day,{bookOnly:true},bookId).id,true);
  },
  openChapter:entry=>openJournal(entry.day,entry.id),
  exportBook:async(book,text)=>{
    const name=book.name.replace(/[<>:"/\\|?*\u0000-\u001f]/g,'-').slice(0,100).trim();
    if(await native('export',{name:'Kritado - '+(name||'Book')+'.md',text}))notify('Book exported');
  }});
const listName = id => data.list.get(id)?.name || 'Inbox';
const sectionName = task => data.list.get(task.listId)?.sections?.find(s=>s.id===task.section)?.name||'';
// Resolve display and export copies against the complete tree, even if only one
// child was selected. Keep its own saved section intact for later detachment.
function withVisibleSections(rows){
  if(!rows.some(t=>t.parentId))return rows;
  const {membership}=listSummary(tasks(),data.list);
  return rows.map(t=>membership.has(t.id)&&membership.get(t.id)!==t.section?{...t,section:membership.get(t.id)}:t);
}
const unfiledLabel=sections=>sections?.some(s=>s.name.toLowerCase()==='no section')?'No section (unassigned)':'No section';
function checkSectionName(name){
  if(name.toLowerCase()==='no section')throw Error('Choose another name. “No section” is for tasks without a section.');
}
// Navigation only. An empty section ID means "No section"; null means all.
function selectedSection(){
  const focus=state.listSection;
  if(!focus||state.scope!==focus.listId)return null;
  const sections=data.list.get(state.scope)?.sections;
  if(!sections?.length)return null;
  return focus.id===''?{id:'',name:unfiledLabel(sections)}:sections.find(s=>s.id===focus.id)||null;
}
function sectionFor(listId,id){
  return data.list.get(listId)?.sections?.some(s=>s.id===id)?id:'';
}
function sectionDraftKey(kind){
  return kind+':section:'+state.scope+'/'+state.listSection.id;
}
const listColor = id => data.list.has(id)?normalizeListColor(data.list.get(id).color):'';
const listDot = color => color?'<i class="list-dot '+color+'" aria-hidden="true"></i>':'';
const selected = (a,b) => a === b ? ' selected' : '';
const checked = value => value ? ' checked' : '';
const scopeTitle = () => ({
  all:'Today', deadlines:'All tasks', inbox:'Inbox', unscheduled:'Unscheduled', completed:'Completed', trash:'Trash', journal:'Journal'
}[state.scope] || listName(state.scope));
function listOrder(sort,today){
  if(sort==='manual')return manualSort;
  if(sort==='title')return nameSort;
  if(sort==='created')return (a,b)=>b.created-a.created||a.id.localeCompare(b.id);
  if(sort==='today')return (a,b)=>Number(b.dailySelection===today)-Number(a.dailySelection===today)||sortTasks(a,b);
  if(sort==='due')return deadlineOrder;
  return sortTasks;
}
const manualSort = (a,b) => (a.rank || Number.MAX_SAFE_INTEGER) - (b.rank || Number.MAX_SAFE_INTEGER) || a.created - b.created || a.id.localeCompare(b.id);
const nameSort = (a,b) => a.title.localeCompare(b.title);
const localMinute=()=>new Date().toTimeString().slice(0,5);
const overdue=t=>isOverdue(t,now(),localMinute());

const drafts=new Map();
let draftsReady=false, draftReadFailed=false;
const editsWhileDraftsLocked=new Set();
const changedJournalDrafts=new Set();
let journalDraftTimer=0, draftWriteVersion=0, draftWrites=Promise.resolve(true);
let inlineKey='', inlineBaseDay='', inlineMode='day', recoveredInlineKey='';
function restoreInline(saved={}) {
  state.inlineDraft=typeof saved.title==='string'?saved.title.slice(0,500):'';
  state.inlineDue=validDay(saved.due)?saved.due:'';
  state.inlineList=typeof saved.list==='string'?saved.list:null;
  state.inlineLiteral=saved.literal===true;
  state.inlineFields=Array.isArray(saved.fields)?saved.fields.filter(key=>typeof key==='string').slice(0,32):[];
  inlineBaseDay=validDay(saved.baseDay)?saved.baseDay:'';
}
function selectInlineContext(active) {
  if(state.scope!=='inbox')recoveredInlineKey='';
  const key=!active?'':recoveredInlineKey||(state.listSection?sectionDraftKey('inline'):
    state.scope==='all'?'inline:day:'+state.date:'inline:scope:'+state.scope);
  if(key===inlineKey)return;
  stashInline();
  inlineKey=key;
  restoreInline(drafts.get(key)?.inline);
  inlineMode=state.mode;
}
function migrateInlineDraft() {
  const draft=drafts.get('inline'), key='inline:day:'+now();
  if(!draft?.inline||drafts.has(key))return false;
  drafts.set(key,draft);
  drafts.delete('inline');
  return true;
}
let editor=null, draftTimer=0, storageWarning=false;
const pendingLaunch=[];
const unreadableShares=new Map();
// A native inbox read can finish after its draft is dismissed, even after
// deletion is acknowledged. Retain only recent receipt IDs for this session.
const releasedShares=new Set();
function markReleased(id){
  releasedShares.add(id);
  if(releasedShares.size>64)releasedShares.delete(releasedShares.values().next().value);
}
const isReceipt=event=>event.id&&['sharedContent','sharedFile','shareError'].includes(event.event);
const calendarShares=[];
let reviewingCalendar=null;
let dayTimer=0, carryoverDay='', missed=[], missedRefresh=0, missedDirty=true, missedLoading=false, missedRead=0, hostReady=false;
function draftButton() {
  const button=$('drafts-button');
  const count=drafts.size+unreadableShares.size;
  button.hidden=!count&&!draftReadFailed&&!storageWarning;
  button.textContent='Drafts'+(count>1?' ('+count+')':'');
}
const shareReceipts=new Set();
async function writeProtectedDrafts(){
  if(await native('writeDrafts',{drafts:encodeDrafts(drafts)})!==true)throw Error('Draft storage did not confirm this write.');
}
function persistDrafts() {
  draftButton();
  if(!draftsReady)return Promise.resolve(false);
  const version=++draftWriteVersion;
  draftWrites=draftWrites.then(async()=>{
    if(version!==draftWriteVersion)return false;
    try{
      // Only acknowledge receipts included in this exact write. A later edit can
      // supersede a queued write, and a failed write needs redelivery on restart.
      const receipts=[...shareReceipts].filter(id=>drafts.has('share:'+id));
      await writeProtectedDrafts();
      for(const id of receipts)acknowledgeAndroidShare(id);
      storageWarning=false;draftButton();return true;
    }catch{
      if(!storageWarning)notify('Could not keep drafts on this device. Save your edits before quitting.');
      storageWarning=true;draftButton();return false;
    }
  });
  return draftWrites;
}
async function openProtectedDrafts() {
  if(draftsReady)return true;
  try{
    const saved=await native('readDrafts');
    const previous=saved===null?loadDrafts():parseDrafts(saved);
    const cleaned=removeRetiredTaskFields(previous);
    for(const [id,draft] of previous)if(!editsWhileDraftsLocked.has(id))drafts.set(id,draft);
    const migrated=migrateInlineDraft();
    if(cleaned||migrated||(saved===null&&previous.size)||editsWhileDraftsLocked.size){
      await writeProtectedDrafts();
    }
    clearLocalDrafts();
    draftsReady=true;draftReadFailed=false;
    for(const id of unreadableShares.keys())if(drafts.has('share:'+id))unreadableShares.delete(id);
    if(editsWhileDraftsLocked.size){editsWhileDraftsLocked.clear();await persistDrafts();}
    return true;
  }catch{
    // A locked or damaged draft store must not prevent ordinary workspace saves.
    // Keep the original until a retry can read and merge it.
    draftReadFailed=true;draftButton();return false;
  }
}
function journalDraftChanged(id) {
  if(draftReadFailed)editsWhileDraftsLocked.add('journal:'+id);
  changedJournalDrafts.add(id);
  if(!journal.pending.has(id)){
    // Save and Discard must also remove a previously checkpointed edit.
    checkpointJournalDrafts();
  }else if(!journalDraftTimer){
    journalDraftTimer=setTimeout(checkpointJournalDrafts,300);
  }
}
function checkpointJournalDrafts() {
  clearTimeout(journalDraftTimer);journalDraftTimer=0;
  let changed=false;
  const retired=new Set();
  for(const id of changedJournalDrafts){
    const key='journal:'+id,current=journal.pending.get(id);
    for(const file of drafts.get(key)?.journal?.stagedFiles||[]){
      if(!current?.stagedFiles?.some(active=>active.id===file.id))retired.add(file.id);
    }
    if(current){
      const label=current.title.trim().slice(0,90)||'Journal · '+current.entry.day;
      const previous=drafts.get(key),field=journalEditingId===id&&$('journal-field-'+id);
      const position=field?{caret:field.selectionStart,top:field.closest('.journal-page-scroll').scrollTop}:previous?.position;
      // Reading a checkpoint at launch should not date every draft as just edited.
      const sameText=previous?.journal?.body===current.body&&previous.journal.title===current.title;
      drafts.set(key,{label,journal:journalDraftSnapshot(current),position,at:sameText&&previous.at||Date.now()});
      changed=true;
    }else if(drafts.delete(key))changed=true;
  }
  changedJournalDrafts.clear();
  if(!changed)return draftWrites;
  const write=persistDrafts();
  if(retired.size)void write.then(async ok=>{
    if(!ok)return;
    // The conflict-copy path can transfer a staged file to a different draft.
    for(const item of drafts.values())for(const file of item.journal?.stagedFiles||[])retired.delete(file.id);
    for(const item of journal.pending.values())for(const file of item.stagedFiles||[])retired.delete(file.id);
    for(const id of retired)await native('draftFileRemove',{id}).catch(()=>{});
  });
  return write;
}
function recoverJournalDrafts() {
  let changed=false;
  for(const [key,draft] of [...drafts]){
    if(!key.startsWith('journal:')||journal.pending.has(key.slice(8)))continue;
    const saved=readJournalDraft(key,draft);
    const restored=saved&&journal.restoreDraft(saved);
    if(!restored||key!=='journal:'+restored){drafts.delete(key);changed=true;}
  }
  if(changed)persistDrafts();
  checkpointJournalDrafts();
}
function storeDraft(id, draft) {
  if(draftReadFailed)editsWhileDraftsLocked.add(id);
  const previous=drafts.get(id);
  if(draft)drafts.set(id,draft);
  else drafts.delete(id);
  if(draft||previous){
    const saved=persistDrafts();
    const retired=previous?.snapshot?.changes?.files?.filter(file=>!draft?.snapshot?.changes?.files?.some(f=>f.id===file.id))||[];
    if(retired.length)void saved.then(async ok=>{
      if(ok)for(const file of retired)await native('draftFileRemove',{id:file.id}).catch(()=>{});
    });
  }
}
function stashEditor() {
  if(!editor?.form.isConnected)return;
  const snapshot=readEditor(editor.form), encoded=JSON.stringify(snapshot);
  if(encoded===editor.last)return;
  editor.last=encoded;
  const label=(snapshot.values.title?.[0]||'').trim().slice(0,90)||editor.label;
  const patch=editor.original?taskDraft(editor.original,snapshot):snapshot;
  storeDraft(editor.key,encoded===editor.baseline?null:{label,snapshot:patch,at:Date.now()});
}
function reviewTaskDraft(form,initial,saved){
  const conflicts=taskDraftConflicts(initial,saved);
  if(!conflicts.length)return;
  const panel=document.createElement('section');
  panel.className='field-group';
  const preview=key=>{
    if(key==='steps')return initial.steps.map(step=>(step.done?'✓ ':'○ ')+step.text).join('\n');
    const values=initial.values[key]||[];
    if(key==='list')return listName(values[0]);
    if(key==='section')return data.list.get(initial.values.list[0])?.sections?.find(s=>s.id===values[0])?.name;
    if(key==='repeatDays')return DAYS.filter((_,i)=>values[i]).join(', ');
    return values.map(v=>v===true?'Yes':v===false?'No':v?.instant!=null?new Date(v.instant).toLocaleString():v).filter(Boolean).join(', ');
  };
  // Keep the old base until this conflict is explicitly resolved, even if
  // the user edits another field and closes the dialog again.
  for(const key of conflicts){
    if(key==='steps')editor.original.steps=saved.original?.steps;
    else editor.original.values[key]=saved.original?.values[key];
  }
  panel.innerHTML='<h3>Review newer changes</h3><p>The form shows your draft. These values changed while it was closed.</p>'+
    conflicts.map(key=>'<details><summary>Saved '+escape(key==='priority'?'importance':key.replace(/[A-Z]/g,m=>' '+m.toLowerCase()))+
      '</summary><p class="recover-body">'+escape(preview(key)||'None')+'</p></details>').join('')+
    '<button type="button" class="quiet">Use saved values for these fields</button>'+
    '<label class="check-label"><input type="checkbox" required> Replace these saved values with my edits</label>';
  panel.querySelector('button').onclick=()=>{
    const draft=taskDraft(initial,readEditor(form));
    for(const key of conflicts){
      if(key==='steps')delete draft.steps;
      else delete draft.values[key];
    }
    const id=form.dataset.id;
    const keep=draft.changes||draft.steps||Object.keys(draft.values).length;
    storeDraft(editor.key,keep?{snapshot:draft,label:editor.label,at:Date.now()}:null);
    editor=null;openTask(id);
  };
  form.prepend(panel);
}
function mountEditor(form, key, label, incoming=false) {
  const initial=readEditor(form);
  if(incoming){initial.values.title=[''];if(initial.values.sharedFile)initial.values.sharedFile=[''];}
  editor={form,key,label,baseline:JSON.stringify(initial),last:null};
  if(form.id==='task-form'){
    editor.source=data.task.get(form.dataset.id);
    if(!form.recovery)editor.original=structuredClone(initial);
  }
  const saved=drafts.get(key)?.snapshot;
  if(saved?.values) {
    writeEditor(form,saved,updateSections);
    if(form.id==='task-form') {
      if(saved.changes)form.taskChanges=structuredClone(saved.changes);
      if(Array.isArray(saved.steps))$('step-rows').innerHTML=saved.steps.filter(step=>typeof step?.text==='string').slice(0,200).map(stepRow).join('');
      if(!form.recovery)reviewTaskDraft(form,initial,saved);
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
function inlineSnapshot(){
  return {title:state.inlineDraft,due:state.inlineDue,list:state.inlineList,literal:state.inlineLiteral,
    fields:state.inlineFields,baseDay:inlineBaseDay,mode:inlineMode};
}
function stashInline() {
  if(!inlineKey)return;
  const inline=inlineSnapshot();
  if(inline.title||inline.due||inline.list!==null) {
    if(JSON.stringify(drafts.get(inlineKey)?.inline)!==JSON.stringify(inline))
      storeDraft(inlineKey,{label:inline.title.trim().slice(0,90)||'Inline task',inline,at:Date.now()});
  } else if(drafts.has(inlineKey))storeDraft(inlineKey,null);
}
function flushDrafts() {
  clearTimeout(draftTimer);
  stashEditor();stashInline();
  return checkpointJournalDrafts();
}
function scheduleDraftSave() {
  clearTimeout(draftTimer);draftTimer=setTimeout(flushDrafts,200);
}
function journalDraftDetails(draft){
  const entry=draft.journal?.entry;
  if(!entry)return '';
  const book=entry.targetBookId?data.book.get(entry.targetBookId):
    [...data.book.values()].find(b=>!b.deleted&&Object.hasOwn(b.entries||{},entry.id));
  const at=new Date(Number.isFinite(draft.at)?draft.at:NaN);
  const when=Number.isFinite(at.valueOf())?at.toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):'';
  const destination=book?.name||(entry.bookOnly?'Book only':'Journal');
  return '<br><small class="hint">'+escape([destination,when].filter(Boolean).join(' · '))+'</small>';
}
function openDrafts() {
  flushDrafts();
  const warning=draftReadFailed?'Could not open drafts on this device. Unlock the device and retry. Save current edits before closing Kritado.':
    storageWarning?'Draft recovery is full or unavailable. Save or discard a draft, then retry.':'';
  dialog(sheetHeader('Drafts')+(warning?'<p role="alert">'+warning+'</p><button class="outline" data-action="retry-drafts">Retry draft recovery</button>':'')+
    '<ul id="draft-list" class="detail-list">'+[...unreadableShares.values()].map(({id,message,locked})=>
    '<li data-unreadable><span><strong>Shared item unavailable</strong><br>'+escape(message)+'</span><div class="settings-controls">'+
    '<button type="button" class="outline" data-action="share-retry" data-id="'+escape(id)+'">Retry</button>'+
    (locked!==false||!draftsReady||drafts.has('share:'+id)?'':'<button type="button" class="quiet danger" data-action="share-discard" data-id="'+escape(id)+'">Discard</button>')+
    '</div></li>').join('')+[...drafts].sort((a,b)=>b[1].at-a[1].at).map(([id,draft])=>
    '<li><span><strong>'+escape(draft.label)+'</strong>'+journalDraftDetails(draft)+'</span><div class="settings-controls">'+
    '<button type="button" class="outline" data-action="open-draft" data-id="'+escape(id)+'">Open</button>'+
    '<button type="button" class="quiet danger" data-action="discard-draft" data-id="'+escape(id)+'">Discard</button></div></li>').join('')+
    '</ul>'+(drafts.size||unreadableShares.size||warning?'':'<p class="hint">No drafts.</p>'),'sheet-title');
}
async function recoverShare(id,discard){
  const receipt=unreadableShares.get(id);
  if(!receipt)return;
  const panel=$('draft-list');
  if(discard){
    if(receipt.locked!==false||!draftsReady||drafts.has('share:'+id)||
       !confirm('Permanently discard this unreadable copy? The original in the sending app will be kept.'))return;
    if(await native('discardSharedReceipt',{id})!==true)throw Error('Could not discard this item. Retry opening it.');
    markReleased(id);
  }
  const result=discard?null:await native('retryShared',{id});
  if(result&&(!isReceipt(result)||result.id!==id))throw Error('Could not recover the shared item.');
  unreadableShares.delete(id);
  draftButton();
  if(panel&&currentSheet(panel)&&result&&result.event!=='shareError')closeSheet();
  if(result)handleLaunch(result);
  else if(panel&&currentSheet(panel))openDrafts();
}
function openDraft(key) {
  if(!drafts.has(key))return;
  if(key.startsWith('journal:')){
    const id=key.slice(8), entry=journal.pending.get(id)?.entry;
    if(entry)openJournal((data.journal.get(id)||entry).day,id,true);
  }else if(drafts.get(key).inline) {
    const saved=drafts.get(key).inline;
    const date=key.startsWith('inline:day:')?key.slice(11):now();
    let scope=key.startsWith('inline:scope:')?key.slice(13):'all';
    state.listSection=null;
    if(key.startsWith('inline:section:')){
      const path=key.slice('inline:section:'.length), separator=path.indexOf('/');
      scope=path.slice(0,separator);
      const id=path.slice(separator+1);
      if(data.list.get(scope)?.sections?.length&&(!id||sectionFor(scope,id)))state.listSection={listId:scope,id};
      else scope='';
    }
    recoveredInlineKey='';
    if(key==='inline'||(!['all','deadlines','inbox','unscheduled'].includes(scope)&&!data.list.has(scope))){
      scope='inbox';
      recoveredInlineKey=key;
      notify('Draft opened in Inbox. Review its list before adding.');
    }
    closeSheet();
    Object.assign(state,{scope,mode:scope==='all'&&['week','month'].includes(saved.mode)?saved.mode:'day',
      calendarLayer:'tasks',calendarDetail:true,rail:false});
    setDate(validDay(date)?date:now(),date===now());
    $('inline-title')?.focus();
  } else if(key.startsWith('task:')) {
    const id=key.slice(5);
    if(data.task.has(id))openTask(id);
    else openTask(id,false,null,null,makeTask(drafts.get(key).label||'Recovered task'));
  } else if(key.startsWith('share:'))openSharedContent(key);
  else if(key==='capture'||key.startsWith('capture:'))openCapture(false,null,key);
}

const systemDark=matchMedia('(prefers-color-scheme: dark)');
let nativeThemeKey="";
function applyTheme() {
  listNotes.tint();
  const saved=preferences();
  const form=$('sheet').open?($('settings-form')||settingsOrigin?.form):null;
  const fields=form?.elements;
  const mode=fields?.theme.value||saved.theme;
  const appearance=document.documentElement.dataset;
  const palette=fields?.palette.value||saved.palette;
  appearance.palette=normalizePalette(palette);
  appearance.theme=mode==='dark'||(mode==='system'&&systemDark.matches)?'dark':'light';
  appearance.density=fields?.density.value||saved.density;
  appearance.contrast=(fields?.highContrast.checked??saved.highContrast)?'high':'normal';
  appearance.font=normalizeFont(fields?.fontFamily.value||saved.fontFamily);
  appearance.text=(fields?.largeText.checked??saved.largeText)?'large':'normal';
  if(fields){
    form.querySelector('#settings-palette-name').textContent=APP_PALETTES[appearance.palette];
    const paletteHelp=form.querySelector('#setting-note-palette');
    if(paletteHelp)paletteHelp.textContent=appearance.palette==='nakshatra'
      ?'Nakshatra adds celestial borders and changes the font. You can choose another font below.'
      :'Choose the color for highlights and buttons throughout Kritado.';
    form.querySelector('#settings-appearance-value').textContent=APP_PALETTES[appearance.palette]+' · '+UI_FONTS[appearance.font];
  }
  if(isIOS||isAndroid){
    const background=getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
    const key=appearance.theme+background;
    if(nativeThemeKey!==key){
      nativeThemeKey=key;
      void native('appearance',{background,dark:appearance.theme==='dark'}).catch(()=>{if(nativeThemeKey===key)nativeThemeKey='';});
    }
  }
}
systemDark.addEventListener('change',applyTheme);

function notify(message, callback, actionLabel='Undo') {
  clearTimeout(toastTimer);
  if(!callback||callback!==undo)$('capture-view')?.remove();
  // A modal makes the rest of the document inert, including its Undo button.
  const toast=$('toast'), host=$('sheet').open?$('sheet'):document.body;
  if(toast.parentElement!==host)host.append(toast);
  undo = callback || null;
  $('toast-text').textContent = message;
  $('toast-undo').textContent = actionLabel;
  $('toast-undo').hidden = !undo;
  $('toast').hidden = false;
  toastTimer = setTimeout(() => { toast.hidden = true; undo = null; }, callback ? 10000 : 4200);
}
function openMenu(){
  return [...document.querySelectorAll('.action-disclosure[open]')].find(menu=>menu.getClientRects().length);
}
// Keep overflow menus attached to their trigger and out of the phone dock.
// The writing palette is already contained by the full-width editor footer.
function fitMenu(menu) {
  const panel=menu.querySelector(':scope > .action-items,:scope > .calendar-tools');
  if(!panel||!menu.open||!panel.getClientRects().length)return;
  const rect=menu.getBoundingClientRect(), viewport=window.visualViewport;
  const top=viewport?.offsetTop||0, left=viewport?.offsetLeft||0;
  const right=left+(viewport?.width||document.documentElement.clientWidth);
  const bottom=top+(viewport?.height||innerHeight);
  const dockTop=dock.offsetHeight?dock.getBoundingClientRect().top:bottom;
  const above=rect.top-top-8, below=Math.min(bottom,dockTop)-rect.bottom-8;
  const flip=above>below&&panel.scrollHeight>below;
  const available=flip?above:below;
  const end=Math.min(right-8,Math.max(left+8+panel.offsetWidth,rect.right));
  menu.classList.toggle('above',flip);
  panel.style.setProperty('--menu-height',Math.max(64,Math.floor(available))+'px');
  panel.style.setProperty('--menu-end',(rect.right-end)+'px');
}
function fitOpenMenu(){
  const menu=document.querySelector('.action-disclosure[open]:not(.journal-writing-tools)');
  if(menu)fitMenu(menu);
}
// A native details toggle can fire after the first paint. Fit newly opened
// menus in the same frame, including keyboard and programmatic opens.
new MutationObserver(changes=>{
  for(const {target} of changes){
    if(target.matches('details.action-disclosure[open]'))fitMenu(target);
  }
}).observe(document,{subtree:true,attributeFilter:['open']});
document.fonts.addEventListener('loadingdone',()=>{
  if(!CSS.supports('field-sizing','content')){
    document.querySelectorAll('.journal-segment,#task-title').forEach(fitTextField);
  }
  fitOpenMenu();
});
window.addEventListener('resize',fitOpenMenu);
window.addEventListener('scroll',fitOpenMenu,{passive:true});
window.visualViewport?.addEventListener('resize',fitOpenMenu);
function dismissMenu(){
  const menu=openMenu();
  if(!menu)return false;
  menu.open=false;
  menu.querySelector('summary').focus({preventScroll:true});
  return true;
}
function syncBackNavigation() {
  if(!isAndroid)return;
  const enabled=$('sheet').open||state.rail||Boolean(state.listSection)||Boolean(openMenu())||(inCalendar()&&Boolean(state.calendarDetail||reviewMode||journalCalendarOrigin))||
    (state.scope==='journal'&&(preferences().home!=='journal'||journalView!=='timeline'||libraryGallery||Boolean(journalReturn||journalEntryId)));
  if(enabled===androidBackEnabled)return;
  androidBackEnabled=enabled;
  void native('handleBack',{enabled}).catch(()=>{});
}
function dialog(content, focus, settingsRoute, nested=false) {
  if(pendingLaunch.length&&launchBlocked())queueMicrotask(resumeLaunches);
  if($('feature-guide').open)$('feature-guide').close();
  flushDrafts();editor=null;stopMedia();
  const sheet = $('sheet');
  settingsOrigin=settingsRoute&&sheet.open?settingsRouteOrigin(settingsRoute,nested):null;
  importDraft=null;fileDraft=null;
  if (!sheet.open) sheetReturn = document.activeElement;
  for(const photo of $('sheet-content').querySelectorAll('[data-photo],[data-pdf]'))journalMediaObserver?.unobserve(photo);
  if(content instanceof DocumentFragment)$('sheet-content').replaceChildren(content);
  else $('sheet-content').innerHTML = content;
  sheet.scrollTop=0;
  if(!installedApp){
    // Do not send visitors into native-only flows that end with a bridge error.
    for(const action of ['dictate','import-content-file','calendar-handoff','protected-backup',
      'import','notifications','import-tasks','import-calendar','recovery-open']){
      for(const button of sheet.querySelectorAll('button[data-action="'+action+'"]'))button.hidden=true;
    }
    const backup=sheet.querySelector('[data-action=backup]');
    if(backup)backup.parentElement.insertAdjacentHTML('beforebegin',
      '<p class="hint">You can download a readable copy of your demo data. Install Kritado to restore a backup, sync across devices or import CSV files.</p>');
  }
  fillSettingsHints($('sheet-content'));
  if(settingsOrigin){
    $('sheet-content').insertAdjacentHTML('afterbegin',settingsTrail);
    showSettingsTrail([...settingsOrigin.names,...settingsOrigin.parents.map(page=>page.title)]);
    sheet.scrollTop=0;
  }
  sheet.classList.toggle('task-editor', Boolean($('task-form')));
  sheet.classList.toggle('welcome-sheet', Boolean($('welcome-flow')));
  if (!sheet.open) sheet.showModal();
  observeJournalMedia($('sheet-content'));
  syncBackNavigation();
  applyTheme();
  const target=$(focus||'sheet-title'), originalFocus=document.activeElement;
  requestAnimationFrame(()=>{
    if(sheet.open&&target?.isConnected&&document.activeElement===originalFocus)target.focus();
  });
}
function sheetHeader(title, eyebrow) {
  return '<header class="sheet-header"><div>'+(eyebrow?'<div class="eyebrow">'+escape(eyebrow)+'</div>':'')+
    '<h2 id="sheet-title" tabindex="-1">'+escape(title)+'</h2></div><button type="button" class="icon" data-action="close" aria-label="Close">'+icon('x')+'</button></header>';
}
function currentSheet(element){return element.isConnected&&$('sheet').open;}
// Keep just the result page that opened the item. Reuse the live controls so
// that unsaved filters, expanded groups and the scroll position all survive.
function keepResults(trigger){
  if(!trigger?.closest('#search-in-tasks,#search-in-journal,#planning-facts,#activity-details,#sheet .planning-panel'))return null;
  const activity=$('activity-details')?.activitySource;
  clearTimeout(searchTimer);
  clearTimeout(relatedSearchTimer);
  return {...keepSheetPage(trigger),origin:sheetReturn,filter:activeFilter,limit:searchLimit,
    brief:Boolean(trigger.closest('.planning-panel')),activity,settings:activity?settingsOrigin:null};
}
async function restoreResults(page){
  const {trigger,origin,content,limit,filter,scroll}=page;
  dialog(content);
  sheetReturn=origin;
  searchLimit=limit;activeFilter=filter;
  if(page.activity){
    settingsOrigin=page.settings;
    openActivity();
    const {day,week,limit}=page.activity;
    const target=day?'[data-day="'+day+'"]':week!==undefined?'[data-week="'+week+'"]':'.activity-linked';
    const group=$('activity-report').querySelector(target);
    if(group&&!group.disabled){group.activityLimit=limit;group.click();}
  }else if($('planning-facts'))planner.refresh();
  else{
    renderJournalSearch();
    const field=$('search-field');
    if(field){
      searchQuery=field.value;
      // Large searches yield between batches. Restore focus only after the row
      // exists, and only if the user is still waiting on this results page.
      const pending=renderSearch(searchQuery,Boolean(trigger.closest('#search-related')));
      const revision=relatedSearchRevision,initial=document.activeElement;
      await pending;
      if(!currentSheet(field)||revision!==relatedSearchRevision||
        (document.activeElement!==initial&&document.activeElement!==$('sheet-title')))return;
    }
  }
  const result=[...$('sheet-content').querySelectorAll('[data-action="'+CSS.escape(trigger.dataset.action)+'"]')]
    .find(el=>el.dataset.id===trigger.dataset.id&&el.getClientRects().length);
  $('sheet').scrollTop=scroll;
  (result||$('sheet-title')).focus({preventScroll:true});
}
function closeSheet(returnToResults=true){
  if($('feature-guide').open)$('feature-guide').close();
  settingsOrigin=null;
  if(!$('sheet').open)return;
  const update=$('journal-note-form');
  if(returnToResults&&update){
    if(update.elements.body.value.trim()&&!confirm('Discard this unsaved journal update?'))return;
    if(!pendingLaunch.length&&returnToTask(update.taskOrigin))return;
  }
  const previous=$('task-form')?.resultsPage;
  if(returnToResults&&previous){restoreResults(previous);return;}
  flushDrafts();editor=null;$('sheet').close();applyTheme();
}
$('sheet').addEventListener('cancel', event => {
  if(savingEditor()){event.preventDefault();return;}
  if($('journal-note-form')){event.preventDefault();closeSheet();return;}
  if($('task-form')?.resultsPage){event.preventDefault();closeSheet();return;}
  if(settingsBack()){event.preventDefault();return;}
  if(welcomeIsOpen()){event.preventDefault();finishWelcome();return;}
  flushDrafts();editor=null;
});
$('sheet').addEventListener('close', () => {
  if(!$('sheet').open){
    if($('toast').parentElement===$('sheet'))document.body.append($('toast'));
    settingsOrigin=null;
    libraryCapture=null;
    void releaseRestoreStages();
    importDraft=null;fileDraft=null;
    if($('backup-password')||$('recover-results')||$('recover-item')||$('follow-up-lines')||$('follow-up-review')||$('copy-panel')||$('intake-form'))$('sheet-content').replaceChildren();
  }
  syncBackNavigation();applyTheme();stopMedia();clearInterval(focusInterval);focusInterval=0;
  // The close event is queued. Restore focus only if the browser and the
  // user have both left it unset since the sheet closed.
  if($('sheet').open||document.activeElement!==document.body)return;
  if(sheetReturn?.isConnected&&sheetReturn.getClientRects().length)sheetReturn.focus();
  else if(sheetReturn?.dataset.action){
    const triggers=document.querySelectorAll('[data-action="'+CSS.escape(sheetReturn.dataset.action)+'"]');
    const origin=[...triggers].find(el=>el.dataset.id===sheetReturn.dataset.id&&el.getClientRects().length);
    if(origin)origin.focus({preventScroll:true});
    else document.querySelector('#calendar-heading h1')?.focus({preventScroll:true});
  }
});
function announceError(error) {
  if(/ENOSPC|SQLITE_FULL|disk (?:is )?full|out of (disk )?space|not enough (?:free |disk |storage )?space|no space left/i.test(error.message))
    error=Error('Storage is full. Free space on your device or choose a different destination, then try again.');
  const errorBox = document.querySelector('#sheet[open] #form-error');
  if (errorBox&&!errorBox.parentElement.closest('[hidden],details:not([open])')) {
    errorBox.textContent = error.message || 'Something went wrong.';
    errorBox.hidden = false;
    errorBox.scrollIntoView({block:'nearest'});
  }
  else notify(error.message || 'Something went wrong.');
}
function savingEditor(){
  return $('sheet').open&&$('sheet-content').querySelector('form[aria-busy=true][inert]');
}
addEventListener('kritado-write-wait',({detail:waiting})=>{
  const panel=$('write-wait');
  if(!waiting){panel?.close();panel?.remove();return;}
  if(panel)return;
  const status=document.createElement('dialog');
  status.id='write-wait';
  status.setAttribute('aria-labelledby','write-status');
  status.innerHTML='<div class="sheet-body"><h2 id="write-status">Still saving…</h2><p>Wait for Kritado to confirm the save before making more changes. If this screen stays open, restart Kritado and check your last edit before trying again.</p></div>';
  status.oncancel=e=>e.preventDefault();
  document.body.append(status);
  status.showModal();
});

// These editors close after committing a single snapshot. Keep their form
// values available to FormData but do not accept edits the save cannot include.
async function work(fn, form) {
  if (state.busy || !state.ready) return;
  state.busy = true;
  const lock=form instanceof HTMLFormElement&&form.closest('#sheet-content')&&!form.matches('#journal-export-form,#backup-password');
  const external=lock?[...form.elements].filter(field=>!form.contains(field)&&!field.inert):[];
  const focus=lock&&document.activeElement;
  const close=lock&&$('sheet-content').querySelector('[data-action=close]');
  if(lock){
    form.setAttribute('aria-busy','true');
    form.inert=true;
    for(const field of external)field.inert=true;
    if(close)close.disabled=true;
  }
  try { await cloudSync.afterCommit(fn); }
  catch (error) { announceError(error); }
  finally {
    if(lock){
      form.inert=false;
      for(const field of external)field.inert=false;
      form.removeAttribute('aria-busy');
      if(close)close.disabled=false;
      if(currentSheet(form)&&form.contains(focus))focus.focus({preventScroll:true});
    }
    state.busy=false;
    completions.drain();
    resumeLaunches();
    nextCalendarShare();nextSharedCopy();
    checkDay();
    if(missedDirty)refreshMissed();
  }
}

async function persist(upsert = [], drop = [], assistant) {
  if(!assistant&&bookGrants.length){
    const changes=newlyReadableChapters(data,upsert,bookGrants);
    if(changes.length){
      const detail=changes.map(b=>'“'+b.name+'” · '+b.count+(b.count===1?' entry':' entries')+' → '+[...b.clients].join(', '));
      if(!confirm('Allow these assistants to read the full text and future edits?\n\n'+detail.join('\n')+
        '\n\nConnected tools may send this text to their provider.')){
        throw new DOMException('Cancelled. Book access is unchanged.','AbortError');
      }
    }
  }
  try {
    await commitWorkspace(upsert, drop, (previous,next)=>journal.recordChanged(previous,next),assistant);
    cloudSync.schedule();
  } catch(error) {
    if(error.message.startsWith('This task changed outside'))await reload();
    throw error;
  }
  if(upsert.some(r=>r.kind==='task'&&(r.value.reminder||r.value.extraReminders?.length||missed.some(item=>item.id===r.value.id)))||drop.some(r=>r.kind==='task'))missedDirty=true;
}
async function commit(upsert,drop,assistant) {
  await persist(upsert,drop,assistant);
  render();
}

function filterTasks(all,summary) {
  const section=selectedSection();
  if(section){
    const {membership}=summary||listSummary(all,data.list);
    return all.filter(t=>t.listId===state.scope&&membership.get(t.id)===section.id);
  }
  switch (state.scope) {
    case 'all': case 'deadlines': return all;
    case 'inbox': return all.filter(t => !t.listId);
    case 'unscheduled': return all.filter(t => !t.planned && !t.due);
    case 'completed': return all.filter(t => !!t.completed);
    case 'trash': return all.filter(t => !!t.deleted);
    default: return all.filter(t => t.listId === state.scope);
  }
}
const phoneLayout=matchMedia('(max-width:690px)');
// Date suggestions, a draft and larger text all change the space needed to
// scroll the last task clear of the fixed phone navigation.
const dock=document.querySelector('.mobile-dock');
new ResizeObserver(()=>{
  document.documentElement.style.setProperty('--dock-height',dock.offsetHeight+'px');
}).observe(dock);
const listsTab=document.querySelector('.mobile-nav [data-action=tasks-home]');
const secondaryScopes=['deadlines','unscheduled','completed','trash'];
let lastListMarkup='', lastFilterMarkup='';

// Expansion is a navigation preference for this device, independent of sync.
const groupExpansionKey='kritado.lists.expanded';
function savedGroupExpansion(rows){
  try{
    const slots=new Set(JSON.parse(localStorage.getItem(groupExpansionKey)));
    return new Set(rows.filter(row=>row.items).filter((_,i)=>slots.has(i)).map(row=>row.name));
  }
  catch{return new Set();}
}
const expandedGroups=()=>new Set([...$('rail-list-rows').querySelectorAll('.list-group[open]')].map(group=>group.dataset.listGroup));
function rememberGroupExpansion(){
  try{
    // Never leave the user's group names in plain WebView storage.
    const groups=$('rail-list-rows').querySelectorAll('.list-group');
    localStorage.setItem(groupExpansionKey,JSON.stringify([...groups].flatMap((g,i)=>g.open?[i]:[])));
  }
  catch{/* Keep navigation working when device storage is unavailable. */}
}
$('rail-list-rows').addEventListener('toggle',event=>{
  if(event.target.matches('.list-group'))rememberGroupExpansion();
},true);

function listGroupRow(group,listRow){
  const name=escape(group.name);
  return '<div class="rail-group"><details class="rail-library list-group" data-list-group="'+name+'"><summary>'+
    icon('folder')+'<span>'+name+'</span>'+icon('chevron-down')+'</summary>'+group.items.map(listRow).join('')+
    '<button class="quiet group-add" data-action="group-list-new" data-group="'+name+'" aria-label="New list in '+name+'">'+icon('plus')+'New list</button></details>'+
    '<button class="mini-icon group-edit" data-action="group-edit" data-group="'+name+'" aria-label="Edit group '+name+'" title="Edit group">'+icon('ellipsis')+'</button></div>';
}

// On phones the sidebar's collections are a destination, with the other tabs still available.
function setTaskHome(open) {
  state.rail=open&&phoneLayout.matches&&preferences().home!=='journal';
  render();
  window.scrollTo(0,0);
  (state.rail?$('rail').querySelector('h1'):document.querySelector('.mobile-nav .active'))?.focus({preventScroll:true});
}
phoneLayout.addEventListener('change',()=>{
  if(!state.ready)return;
  if(state.rail)setTaskHome(false);
  else render();
});

function markDestination(button,current) {
  button.classList.toggle('active',current);
  button.setAttribute('aria-pressed',String(current));
  if(current)button.setAttribute('aria-current','page');
  else button.removeAttribute('aria-current');
}

function expandSections(toggle,open){
  toggle.setAttribute('aria-expanded',String(open));
  $(toggle.getAttribute('aria-controls')).hidden=!open;
}
function renderRail(summary) {
  const home=preferences().home, calendar=inCalendar();
  const today=state.scope==='all'&&!calendar&&state.date===now(), journalPage=state.scope==='journal';
  const listPage=state.scope==='inbox'||secondaryScopes.includes(state.scope)||data.list.has(state.scope);
  if(home==='journal')state.rail=false;
  markDestination(listsTab,state.rail||listPage);
  markDestination(document.querySelector('.mobile-nav [data-action=workspace-today]'),!state.rail&&today);
  markDestination(document.querySelector('.mobile-nav [data-action=open-calendar]'),!state.rail&&calendar);
  markDestination(document.querySelector('.nav-journal'),!state.rail&&journalPage);
  $('rail').classList.toggle('open',state.rail);
  const nav=$('rail-contents'), prev=nav.querySelector('.scope.active');
  if(home!=='journal'){
    const {counts:tally,noDate,sections}=summary;
    $('inbox-count').textContent=tally.get('')||'';
    $('unscheduled-count').textContent=noDate||'';
    const {pinned,root}=listLayout(data.list.values(),preferences().listGroups);
    $('edit-lists').hidden=!pinned.length&&!root.length;
    const listRow=list=>{
      const name=escape(list.name), count=tally.get(list.id);
      const button='<button class="scope" data-action="scope" data-id="'+escape(list.id)+'" title="'+name+(list.favorite?' (pinned)':'')+'">'+
        '<span aria-hidden="true" class="scope-mark list-glyph '+listColor(list.id)+'">'+icon(list.favorite?'bookmark':'folder')+'</span><span>'+name+
        (list.favorite?'<span class="sr-only"> (pinned)</span>':'')+'</span>'+
        (count?'<small>'+count+'</small>':'')+'</button>';
      const totals=sections.get(list.id);
      if(!totals)return button;
      const id=escape(list.id), choices=[...list.sections];
      if(totals.get('')||state.listSection?.listId===list.id&&state.listSection.id==='')choices.unshift({id:'',name:unfiledLabel(list.sections)});
      return '<div class="section-parent">'+button+
        '<button class="section-toggle" data-action="toggle-sections" data-id="'+id+'" aria-label="Sections in '+name+'" aria-expanded="false" aria-controls="sections-'+id+'">'+icon('chevron-right')+'</button></div>'+
        '<div role="group" class="rail-sections" id="sections-'+id+'" aria-label="'+name+' sections" hidden>'+
        choices.map(s=>'<button class="scope section-link" data-action="section-scope" data-id="'+id+'" data-section="'+escape(s.id)+'" title="'+escape(s.name)+'">'+
          '<span>'+escape(s.name)+'</span><small>'+(totals.get(s.id)||0)+'</small></button>').join('')+'</div>';
    };
    const markup=(pinned.length?'<div class="pinned-lists">'+pinned.map(listRow).join('')+'</div>':'')+
      root.map(row=>row.items?listGroupRow(row,listRow):listRow(row)).join('');
    if(markup!==lastListMarkup){
      const target=$('rail-list-rows');
      const expanded=new Set([...target.querySelectorAll('.section-toggle[aria-expanded=true]')].map(b=>b.dataset.id));
      const open=lastListMarkup?expandedGroups():savedGroupExpansion(root);
      const focusedSummary=document.activeElement.closest('#rail-list-rows summary')?.parentElement.dataset.listGroup;
      target.innerHTML=markup;
      for(const toggle of target.querySelectorAll('.section-toggle')){
        if(expanded.has(toggle.dataset.id))expandSections(toggle,true);
      }
      for(const group of target.querySelectorAll('details')){
        group.open=open.has(group.dataset.listGroup);
        if(group.dataset.listGroup===focusedSummary)group.firstElementChild.focus({preventScroll:true});
      }
      lastListMarkup=markup;
    }
    const filters=preferences().filters;
    const filterMarkup=filters.map(filter=>'<button class="scope" data-action="apply-filter" data-id="'+escape(filter.id)+'" title="'+escape(filter.name)+'">'+icon('search')+'<span>'+escape(filter.name)+'</span></button>').join('');
    if(lastFilterMarkup!==filterMarkup){$('rail-filter-rows').innerHTML=filterMarkup;lastFilterMarkup=filterMarkup;}
    $('rail-filters').hidden=!filters.length;
  }
  const active=calendar?'[data-action=open-calendar]':today?'[data-action=workspace-today]':'[data-action=scope][data-id="'+CSS.escape(state.scope)+'"]';
  const parent=nav.querySelector(active);
  const selected=state.listSection;
  const current=selected&&parent?[...$('sections-'+state.scope).children].find(b=>b.dataset.section===selected.id):parent;
  if(prev!==current){
    if(prev)markDestination(prev,false);
    if(current){
      markDestination(current,true);
      if(selected&&(prev?.dataset.id!==state.scope||prev?.dataset.section!==selected.id))expandSections(parent.nextElementSibling,true);
      const group=current.closest('details');
      if(group&&(!group.matches('.list-group')||prev?.dataset.id!==state.scope))group.open=true;
    }
  }
  syncBackNavigation();
}
function rangeLabel() {
  if (state.mode==='month') return fmt(state.date,{month:'long',year:'numeric'});
  if (state.mode==='week') return weekLabel(calendarWeekStart(state.date));
  return fmt(state.date,{ month:'long',day:'numeric' });
}
function inCalendar() {
  return state.scope==='all' && state.mode!=='day';
}
function calendarContent(layer=localStorage.getItem('kritado.calendar.content')) {
  const home=preferences().home;
  if(home!=='both')return home==='journal'?'journal':'tasks';
  return ['tasks','journal'].includes(layer)?layer:'both';
}
function showCalendar(layer) {
  resetJournalReview();
  closeSheet();
  Object.assign(state,{scope:'all',mode:'month',calendarLayer:calendarContent(layer),calendarDetail:false,rail:false,followToday:false,limit:50});
  render();window.scrollTo(0,0);
}
function showCalendarGrid() {
  state.calendarDetail=false;
  render();
  focusCalendarDate();
}
function focusCalendarDate(){
  const cell=$('calendar').querySelector('.date-cell.chosen');
  if(!cell)return;
  cell.focus({preventScroll:true});
  cell.scrollIntoView({block:'nearest'});
}
function selectCalendarDate(day){
  state.monthAnchor=undefined;
  if(day!==state.date)setDate(day);
  focusCalendarDate();
  // On short phones reveal the preview without scrolling the chosen date out of reach.
  if(phoneLayout.matches){
    const grid=$('calendar'),heading=grid.querySelector('.calendar-agenda-heading');
    const bottom=document.querySelector('.mobile-dock').getBoundingClientRect().top;
    const delta=heading.getBoundingClientRect().bottom+40-bottom;
    if(delta>0&&grid.querySelector('.chosen').getBoundingClientRect().top>delta)window.scrollBy(0,delta);
  }
}
function openCalendarDay(section){
  // Retain the parent grid so Back returns to the same date, filter and range.
  if(state.calendarDetail)return;
  state.calendarDetail=true;
  state.limit=50;
  render();
  const target=section==='journal'?document.querySelector('#calendar-day-stream:not([hidden]) [data-action=journal-view-entry].stream-title,#calendar-journal:not([hidden]) .journal-timeline-entry'):
    section==='repeats'?document.querySelector('#calendar-day-stream:not([hidden]) .stream-repeats button,#agenda:not([hidden]) .forecast button'):
    section==='completed'?document.querySelector('#calendar-day-stream:not([hidden]) .completed .stream-title,#agenda:not([hidden]) .completed .task-body'):null;
  const history=target?.closest('details.agenda-history');
  if(history)history.open=true;
  (target||$('calendar-day-heading')).focus();
  if(target)target.scrollIntoView({block:'center'});
}
function calendarPaging(unit) {
  return '<div class="date-controls calendar-paging"><button class="icon" aria-label="Previous '+unit+'" data-action="previous">'+icon('chevron-left')+'</button>'+
    '<button class="quiet today-btn" data-action="today">Today</button>'+
    '<button class="icon" aria-label="Next '+unit+'" data-action="next">'+icon('chevron-right')+'</button></div>';
}
function renderHeading() {
  const today = state.date === now();
  $('calendar-heading').hidden=state.scope==='journal'&&(journalView==='books'||bookReader()&&books.nav.wide);
  if(state.scope==='journal'){
    $('calendar-heading').innerHTML='<div class="heading-main"><h1 id="journal-heading" tabindex="-1">'+(journalEntryId?'Journal entry':'Journal')+'</h1><p class="heading-date">'+escape(longDate(state.date))+'</p></div>'+
      '<details class="action-disclosure date-picker"><summary>Change date</summary><div class="calendar-tools journal-date-tools"><div class="date-controls">'+
      '<button type="button" class="quiet" data-action="today"'+(today?' hidden':'')+'>Today</button>'+
      '<button type="button" class="icon" aria-label="Previous day" data-action="previous">'+icon('chevron-left')+'</button>'+
      '<label class="journal-date-label"><span class="sr-only">Journal date</span><input id="journal-date" type="date" value="'+escape(state.date)+'"></label>'+
      '<button type="button" class="icon" aria-label="Next day" data-action="next">'+icon('chevron-right')+'</button></div></div></details>';
    return;
  }
  if(inCalendar()&&state.calendarDetail){
    $('calendar-heading').innerHTML='<div class="heading-main"><h1 id="calendar-day-heading" tabindex="-1">'+escape(fmt(state.date,{weekday:'long'}))+'</h1><p class="heading-date">'+escape(fmt(state.date,{month:'short',day:'numeric',year:'numeric'}))+'</p></div>'+
      calendarPaging('day');
    return;
  }
  const section=selectedSection();
  const title = section?section.name:state.scope !== 'all' ? scopeTitle() : state.mode === 'day'
    ? (today ? 'Today' : fmt(state.date, { weekday:'long' })) : rangeLabel();
  const dateLine = state.scope === 'all' && state.mode === 'day'
    ? fmt(state.date, today&&phoneLayout.matches ? {weekday:'short',month:'short',day:'numeric'} : today ? { weekday:'long', month:'long', day:'numeric' } : { month:'long', day:'numeric', year:'numeric' })
    : data.list.has(state.scope) && state.mode !== 'day' ? rangeLabel() : '';
  const titleDot=listDot(listColor(state.scope));
  const back=section?'<button class="section-back" data-action="scope" data-id="'+escape(state.scope)+'">'+icon('chevron-left')+escape(listName(state.scope))+'</button>':'';
  $('calendar-heading').innerHTML='<div class="heading-main'+(title==='Today'?' today-heading':'')+'">'+back+'<h1 tabindex="-1">'+escape(title)+titleDot+'</h1>'+
    (dateLine?'<p class="heading-date">'+escape(dateLine)+'</p>':'')+'</div>'+(inCalendar()?calendarPaging(state.mode):'');
}
function calendarRange() {
  const month=state.mode==='month';
  const monthFirst=state.date.slice(0,7)+'-01';
  const first=month?calendarWeekStart(monthFirst):calendarWeekStart(state.date);
  const last=month?shiftDay(calendarWeekStart(shiftDay(shiftMonth(monthFirst,1),-1)),6):shiftDay(first,6);
  return {first,last,month};
}
function renderCalendar(cells,forecast,range) {
  const {calendarListColors,journalPreviews}=preferences();
  $('calendar').innerHTML=calendarGrid(range,state.date,cells,forecast,{
    limit:state.limit,
    color:task=>calendarListColors===false?'':listColor(task.listId),
    entryCount:day=>state.calendarLayer==='tasks'?0:journal.datedCount(day),
    previewEntry:day=>journalPreviews?calendarEntries(day)[0]:null,
    layer:state.calendarLayer
  });
}

const planningContext = () => state.scope==='all';
const groupToday = () => state.scope==='all'&&!inCalendar()&&state.date===now()&&preferences().todayByList;
function untimedPlans(t) {
  const all=[], visible=[];
  if(!planningContext()||todayFilter!=='all'||t?.planned!==state.date||t.plannedTime)return {all,visible};
  const {day,open}=daySelection(tasks().map(localPlan),state.date);
  const grouped=groupToday(), shown=new Set((grouped?byListOrder(open):day.planned).slice(0,state.limit));
  for(const row of day.planned){
    if(row.plannedTime)continue;
    const original=data.task.get(row.id);
    all.push(original);
    if(shown.has(row)&&(!grouped||row.listId===t.listId))visible.push(original);
  }
  return {all,visible:visible.some(row=>row.id===t.id)?visible:[]};
}
function orderControl(t,index,count){
  const sections=data.list.get(t.listId)?.sections?.length;
  if(count<2&&!sections)return '';
  const id=escape(t.id);
  return '<details class="action-disclosure order" data-order="'+id+'"><summary aria-label="Move '+escape(t.title)+'" title="Move task">'+
    icon('ellipsis')+'</summary><div class="action-items">'+
    (count>1?'<button data-action="order-up" data-id="'+id+'"'+(index===0?' disabled':'')+'>Move up</button>'+
      '<button data-action="order-down" data-id="'+id+'"'+(index===count-1?' disabled':'')+'>Move down</button>':'')+
    (sections?'<button data-action="order-section" data-id="'+id+'">Move to section…</button>':'')+'</div></details>';
}
function row(t, context='', children=[], inTree=false, agendaChildren=null, move='') {
  const inlineChild=context==='subtask';
  const parentAttribute=inlineChild?' data-inline-parent="'+escape(t.parentId)+'"':'';
  const list=data.list.get(t.listId);
  const meta=[];
  if(list&&state.scope!==t.listId&&!(context==='agenda'&&groupToday())) meta.push('<span class="task-list">'+listDot(listColor(t.listId))+escape(list.name)+'</span>');
  const todayRow=context==='agenda'&&state.scope==='all'&&state.date===now()&&!inCalendar();
  const groupedDue=todayRow&&!groupToday()&&t.due===state.date&&!overdue(t);
  if(groupedDue&&t.dueTime)meta.push('<span>Due '+escape(formatClock(t.due,t.dueTime))+'</span>');
  if(t.due&&!t.completed&&!groupedDue) meta.push('<span class="'+(overdue(t)?'late':'')+'">'+(overdue(t)?'Overdue · ':'Due ')+escape(showDate(t.due)+(t.dueTime?' · '+formatClock(t.due,t.dueTime):''))+'</span>');
  const showPlan=t.planned&&(context!=='agenda'||t.planned!==state.date);
  if(!t.completed&&(showPlan||t.plannedTime)){
    const day=showPlan?(context==='agenda'&&t.planned<state.date?'Missed plan · ':'Plan ')+showDate(t.planned):'';
    const time=t.plannedTime?formatClock(t.planned,t.plannedTime,t.duration):t.duration?t.duration+' min':'';
    meta.push('<span>'+escape([day,time].filter(Boolean).join(' · '))+'</span>');
  }
  else if(t.duration&&!t.completed) meta.push('<span>'+t.duration+' min</span>');
  if(t.checkBack&&scopedActive(t))meta.push('<span>Waiting · Check back '+escape(showDate(t.checkBack))+'</span>');
  if(t.habit&&!t.completed) meta.push('<span>Habit</span>');
  if(t.dailySelection&&t.dailySelection===now()&&scopedActive(t)&&(context!=='agenda'||groupToday()||t.due&&t.due<=now()))
    meta.push('<span class="today-pick">In Today</span>');
  if(!inlineChild&&t.parentId&&data.task.has(t.parentId)) meta.push('<span>Subtask of '+escape(data.task.get(t.parentId).title)+'</span>');
  if(t.steps.length&&!scopedActive(t)) meta.push('<span>'+t.steps.filter(s=>s.done).length+'/'+t.steps.length+(t.steps.length===1?' step':' steps')+'</span>');
  if(t.repeat!=='none'&&(!todayRow||t.repeatPaused)) meta.push('<span>'+(t.repeatPaused?'Repeat paused':'Repeats')+'</span>');
  if(t.skipped) meta.push('<span>Skipped</span>');
  if(t.completed) meta.push('<span>Done '+escape(showDate(completionDay(t)))+'</span>');
  if(t.tags.length&&!todayRow) meta.push('<span>'+escape(t.tags.slice(0,2).map(tag=>'#'+tag).join(' '))+'</span>');
  const active=scopedActive(t), showDetails=active&&(!inlineChild||inTree)&&context!=='search'&&(t.steps.length||children.length);
  const planning=active&&context==='agenda';
  const expanded=showDetails&&expandedSteps.has(t.id);
  // In Today, a subtask may already own a row under a different deadline or list.
  const nested=expanded&&!inTree&&agendaChildren?
    children.filter(child=>todayFilter==='all'&&!agendaChildren.has(child.id)):children;
  const detailCount=t.steps.length+children.length;
  const doneCount=t.steps.filter(step=>step.done).length+children.filter(child=>child.completed).length;
  const detailKind=children.length?(t.steps.length?'steps and subtasks':children.length===1?'subtask':'subtasks'):t.steps.length===1?'step':'steps';
  return '<article class="task-row '+(t.completed?'completed':'')+(context==='manual'?' manual':'')+(inlineChild?' inline-subtask':'')+'"'+
    (planning?' data-plan-row="'+escape(t.id)+'"':'')+'>'+
    '<button class="check" data-action="'+(t.deleted?'restore':t.skipped?'task':'complete')+'" data-id="'+escape(t.id)+'" aria-label="'+
    escape((t.deleted?'Restore ':t.skipped?'Open skipped task ':t.completed?'Reopen ':'Complete ')+t.title)+'"'+parentAttribute+'><span aria-hidden="true">'+
    (t.deleted?icon('undo-2'):t.completed?icon('check'):'')+'</span></button>'+
    '<button class="task-body" data-action="task" data-id="'+escape(t.id)+'"'+parentAttribute+' title="Open task details'+(move?' · Hold to drag':'')+'">'+
    '<span class="sr-only">Open task details for </span><span class="task-title">'+escape(t.title)+(showDetails?icon('chevron-right'):'')+'</span>'+
    (meta.length?'<span class="task-meta">'+meta.join('')+'</span>':'')+'</button>'+
    (showDetails?'<button class="quiet step-toggle" data-action="expand-steps" data-id="'+escape(t.id)+'" aria-expanded="'+Boolean(expanded)+
      '" aria-label="'+escape((expanded?'Hide ':'Show ')+detailKind+' for '+t.title+', '+doneCount+' of '+detailCount+' done')+'">'+
      '<span>'+doneCount+'/'+detailCount+' '+detailKind+icon('chevron-down')+'</span></button>':'')+
    move+(planning?'<button class="icon plan-handle" data-action="plan-task" data-id="'+escape(t.id)+'"'+
      (isWindows?' draggable="true"':'')+' aria-label="Plan '+escape(t.title)+'" title="Plan task">'+icon('calendar-clock')+'</button>':'')+
    (!inlineChild&&!t.deleted?'<button class="icon star '+(t.priority?'starred':'')+'" data-action="star" data-id="'+escape(t.id)+'" aria-label="'+
    (t.priority?'Remove importance from ':'Mark important · ')+escape(t.title)+'" aria-pressed="'+t.priority+'">'+icon('star')+'</button>':'')+'</article>'+
    (expanded?'<div class="agenda-steps" role="group" aria-label="'+escape(detailKind+' for '+t.title)+'">'+t.steps.map((step,i)=>
      '<button class="quiet agenda-step" data-action="toggle-step" data-id="'+escape(t.id)+':'+i+'" aria-pressed="'+step.done+
      '"><span class="agenda-step-mark" aria-hidden="true">'+icon(step.done?'check':'circle')+'</span>'+escape(step.text)+'</button>').join('')+
      (inTree?'':nested.slice(0,20).map(child=>row(child,'subtask')).join(''))+
      (!inTree&&children.length>Math.min(nested.length,20)?'<button class="quiet" data-action="task" data-id="'+escape(t.id)+'">See all '+children.length+' subtasks</button>':'')+
      '</div>':'');
}
function defaultInlineList() {
  return data.list.has(state.scope)?state.scope:state.scope==='inbox'?'':preferences().defaultList;
}
function resolveCapture(text,smart,keys,baseDay,fallback,manualDay=null) {
  const parsed=smart?quickCapture(text,text.includes('@')?data.list.values():[],keys,baseDay,manualDay!==''):{title:text.trim(),fields:[],tags:[]};
  if(preferences().keepCaptureText)parsed.title=text.trim();
  // A default destination is not a request to move a recognized reminder.
  parsed.planned=manualDay??(parsed.planned||fallback||(parsed.repeat?baseDay:''));
  if(manualDay&&parsed.reminder)parsed.reminder=manualDay+parsed.reminder.slice(10);
  for(const field of parsed.fields){
    if(!field.literal&&(field.kind==='planned'||field.kind==='reminder'))field.value=parsed[field.kind];
  }
  return parsed;
}
const dateWord=parsed=>parsed.fields.find(field=>field.kind==='planned')?.source.toLowerCase();
function rememberDateWord(input,parsed){
  // While typing a time the parser may temporarily have no complete match.
  const prior=input.dataset.dateWord;
  input.dataset.dateWord=dateWord(parsed)||(prior&&input.value.toLowerCase().includes(prior)?prior:'');
}
function editedCaptureDay(input,base){
  const today=now();
  if(!base||base===today||!input.value.trim())return today;
  // Spelling fixes and clock edits keep the draft's day. A new date phrase
  // (e.g. replacing "tomorrow" with "next week") starts from today.
  const word=dateWord(quickCapture(input.value,[...data.list.values()],[],today));
  return word&&word!==input.dataset.dateWord?today:base;
}
function reminderLabel(value,planned,active=true) {
  const day=value.slice(0,10), clock=formatClock(day,value.slice(11));
  const date=day===planned?'':fmt(day,{month:'short',day:'numeric',year:'numeric'})+' · ';
  return date+clock+(active&&value.slice(0,16)<now()+'T'+localMinute()?' · In the past':'');
}
function quickFieldMarkup(parsed, context) {
  return parsed.fields.map((field,i)=>{
    const name=field.kind==='planned'?'Plan · '+showDate(field.value):
      field.kind==='reminder'?'Reminder · '+reminderLabel(field.value,parsed.planned,!field.literal):
      field.kind==='repeat'?'Repeat · '+field.value:field.kind==='list'?'List · '+listName(field.value):'#'+field.value;
    const action=field.literal?'Recognize ':'Keep as text: ';
    return '<button type="button" class="capture-chip" aria-pressed="'+!field.literal+'" aria-description="'+escape(name)+'" aria-label="'+escape(action+field.source)+
      '" data-action="'+context+'-field" data-id="'+i+'">'+escape(name)+' <span aria-hidden="true">'+icon(field.literal?'plus':'x')+'</span></button>';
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
  const fallback=state.scope==='all'?state.date:'';
  const parsed=resolveCapture(raw,preferences().smartCapture,state.inlineFields,inlineBaseDay||now(),fallback);
  const usable=state.inlineLiteral?null:parsed;
  return {parsed,title:usable?.title||raw.trim(),
    planned:usable?.planned||fallback, repeat:usable?.repeat||'none',
    reminder:usable?.reminder||'', due:state.inlineDue, tags:usable?.tags||[],
    listId:state.inlineList!==null&&data.list.has(state.inlineList)?state.inlineList:
      state.inlineList===null?usable?.list||defaultInlineList():''};
}
function syncInline() {
  const form=$('inline-form');
  if(!form)return;
  if(!inlineBaseDay&&(state.inlineDraft||state.inlineDue||state.inlineList!==null))inlineBaseDay=now();
  const {parsed,planned,reminder,listId}=inlinePreview();
  rememberDateWord($('inline-title'),parsed);
  form.dataset.active=Boolean(state.inlineDraft||state.inlineDue||state.inlineList!==null);
  const list=$('inline-list'), choices=options(listId);
  if(list.dataset.choices!==choices){list.innerHTML=choices;list.dataset.choices=choices;}
  list.value=listId;
  $('inline-due').value=state.inlineDue;
  $('inline-date-preview').hidden=!parsed.fields.length;
  $('inline-date-label').textContent=parsed.fields.length?(state.inlineLiteral?'Keeping the title as typed':
    ((planned?'Plan '+showDate(planned)+' · ':'')+(reminder?'Reminder · '+reminderLabel(reminder,planned)+' · ':'')+parsed.title)):'';
  $('inline-smart-toggle').textContent=state.inlineLiteral?'Recognize fields':'Keep text';
  refreshChips('inline-chips',state.inlineLiteral?'':quickFieldMarkup(parsed,'inline'));
}
function resetInline() {
  restoreInline();
  const input=$('inline-title');if(input)input.value='';
  if(inlineKey)storeDraft(inlineKey,null);
  if(recoveredInlineKey){
    recoveredInlineKey='';inlineKey='';
    selectInlineContext(true);
    if(input)input.value=state.inlineDraft;
  }
  syncInline();
}

function renderMissed() {
  const slot=$('missed-slot');
  if(!slot)return;
  const isToday=state.scope==='all'&&state.mode==='day'&&state.date===now();
  const items=isToday&&todayFilter==='all'?missed.filter(item=>{
    const task=data.task.get(item.id);return task&&scopedActive(task);
  }):[];
  const open=slot.querySelector('details')?.open??true;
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
const attentionLabels={overdue:'Overdue',due:'Due today',picks:'My picks'};
let todayFilter='all', todayRenderMinute='', nextDueMinute='';
let trashSource='tasks';

function refreshTodayDeadlines(){
  if(!state.ready||state.scope!=='all'||inCalendar()||state.date!==now())return;
  const time=localMinute();
  if(time<todayRenderMinute||(nextDueMinute&&nextDueMinute<time))render();
}
function openDayTasks(rows,date,time=localMinute()) {
  const today=state.scope==='all'&&!inCalendar()&&date===now();
  return tasksForDay(rows,date,{today,time,carryPlans:preferences().carry!=='hide'});
}
// The list, the selection sheet and the exported preview use the same set of rows.
function daySelection(rows,date,time) {
  const day=openDayTasks(rows,date,time);
  const {overdue,due}=day;
  const open=dayOrder.flatMap(reason=>day[reason]);
  const groups={overdue,due:[...overdue.filter(t=>t.due===date),...due],picks:open.filter(t=>t.dailySelection===date)};
  return {day,open,groups,matching:groups[todayFilter]||open};
}
function orderedList(rows,list) {
  const groups=new Map([['',0],...(list?.sections||[]).map((s,i)=>[s.id,i+1])]);
  const order=listOrder(list?.sort,now());
  const {parents,children}=listHierarchy(rows);
  const roots=rows.filter(t=>!parents.has(t.id)).sort((a,b)=>Number(!!a.completed)-Number(!!b.completed)||
    (a.completed&&b.completed?b.completed-a.completed:0)||(groups.get(a.section)||0)-(groups.get(b.section)||0)||order(a,b));
  const ordered=[],pending=roots.reverse();
  while(pending.length){
    const row=pending.pop();ordered.push(row);
    for(const child of (children.get(row.id)||[]).sort(order).reverse())pending.push(child);
  }
  return {ordered,parents};
}
// Keep the grouped Today screen and its exported selection in the same order.
function byListOrder(rows) {
  const positions=new Map(listsInOrder().map((list,index)=>[list.id,index]));
  return rows.sort((a,b)=>(positions.get(a.listId)??-1)-(positions.get(b.listId)??-1));
}
function openSelection(rows,scope) {
  if(scope==='all'){
    const {matching}=daySelection(rows,state.date);
    if(groupToday())byListOrder(matching);
    return matching;
  }
  const open=rows.filter(scopedActive);
  if(scope==='deadlines')return open.sort(deadlineOrder);
  if(scope==='unscheduled')return open.sort(sortTasks);
  return orderedList(open,data.list.get(scope)).ordered;
}
function todayAttention(groups,open){
  const pastDue=groups.overdue.filter(t=>t.due===state.date).length;
  const pickedDue=groups.picks.filter(t=>t.due&&t.due<=state.date).length;
  // Calendar shows tasks dated today. Today also carries unfinished work forward.
  const carried=open.filter(t=>t.planned!==state.date&&t.due!==state.date&&t.checkBack!==state.date&&t.dailySelection!==state.date&&
    t.reminder?.slice(0,10)!==state.date&&!t.extraReminders?.some(r=>r.slice(0,10)===state.date)).length;
  const details=[carried&&carried+' carried over',pastDue&&pastDue+(pastDue===1?' deadline':' deadlines')+' passed today',
    pickedDue&&pickedDue+(pickedDue===1?' pick':' picks')+' also due or overdue'].filter(Boolean);
  const summary=groups[todayFilter]?groups[todayFilter].length+' matching · '+open.length+' open today':
    details.length?[open.length+' open',...details].join(' · '):'';
  const hint=summary?'<small id="today-overlap">'+summary+'</small>':'';
  const filters=Object.entries(attentionLabels).map(([key,label])=>
    '<button type="button" data-action="today-filter" data-id="'+key+'" aria-label="'+label+' · '+groups[key].length+'" aria-pressed="'+(todayFilter===key)+'" aria-controls="agenda-content">'+
    '<span>'+label+'</span><strong>'+groups[key].length+'</strong></button>').join('');
  return '<div class="today-counts" role="group" aria-label="Today task filters"'+(hint?' aria-describedby="today-overlap"':'')+'>'+filters+'</div><div class="today-choices">'+
    (todayFilter==='all'?'<button class="quiet" data-action="suggest-today">Daily brief</button>':
      '<button class="quiet" data-action="today-filter" data-id="all">Show all</button>')+'</div>'+hint;
}
function renderAgenda(visible,forecast,summaryIndex) {
  const isList=data.list.has(state.scope);
  const tree=state.scope==='inbox'||(isList&&state.mode==='day')?
    (summaryIndex.sections.has(state.scope)&&summaryIndex.hierarchy)||listHierarchy(visible):null;
  let agendaChildren=null;
  const childrenByParent=new Map();
  if(!tree&&state.scope==='all')for(const task of visible){
    if(!task.parentId||task.deleted||task.skipped)continue;
    if(!childrenByParent.has(task.parentId))childrenByParent.set(task.parentId,[]);
    childrenByParent.get(task.parentId).push(task);
  }
  function treeRows(root,context,index,count){
    const html=[], pending=[{task:root,depth:0}];
    const move=context?orderControl(root,index,count):'';
    while(pending.length){
      const {task,depth}=pending.pop(), children=tree.children.get(task.id)||[];
      const item=row(task,depth?'subtask':context,children,true,null,depth?'':move);
      html.push(depth?'<div class="task-depth depth-'+Math.min(3,depth)+'">'+item+'</div>':item);
      if(!expandedSteps.has(task.id)||!children.length)continue;
      const limit=childLimits.get(task.id)||20;
      if(children.length>limit)html.push('<button class="quiet" data-action="more-subtasks" data-id="'+escape(task.id)+'">Show more subtasks ('+(children.length-limit)+')</button>');
      for(let i=Math.min(limit,children.length)-1;i>=0;i--)pending.push({task:children[i],depth:depth+1});
    }
    return move?'<div data-move-task="'+escape(root.id)+'">'+html.join('')+'</div>':html.join('');
  }
  function history(label,rows){
    if(!rows.length)return '';
    if(rows.length<=3)return section(label,rows,'');
    const key=state.scope+'/'+state.date+'/'+label;
    const expanded=$('agenda-content')?.querySelector('details[data-history="'+CSS.escape(key)+'"]')?.open;
    return '<details class="agenda-history" data-history="'+escape(key)+'"'+(expanded?' open':'')+'><summary>'+
      escape(label)+' <span class="group-count">'+rows.length+'</span></summary>'+
      rows.slice(0,state.limit).map(t=>tree?treeRows(t,''):row(t)).join('')+
      (rows.length>state.limit?'<button class="quiet more" data-action="more">Show more</button>':'')+'</details>';
  }
  function section(label,rows,empty,accent='',context='',color='',count=rows.length,sectionId) {
    const slice=rows.slice(0,state.limit);
    const destination=sectionId===undefined?'':' data-task-section="'+escape(sectionId)+'"';
    return '<div class="agenda-group"'+destination+'><div class="group-head">'+listDot(color)+'<h3>'+escape(label)+'</h3>'+
      (count?'<span class="group-count '+accent+'">'+count+'</span>':'')+'</div>'+
      (rows.length?slice.map((t,i)=>tree?treeRows(t,context,i,rows.length):row(t,context,childrenByParent.get(t.id),false,agendaChildren)).join(''):'<p class="group-empty">'+escape(empty)+'</p>')+
      (rows.length>slice.length?'<button class="quiet more" data-action="more">Show more</button>':'')+'</div>';
  }
  const date=state.date;
  const done=state.scope==='all'||state.scope==='completed'?visible.filter(t=>!t.deleted&&t.completed&&completionDay(t)===date).sort((a,b)=>b.completed-a.completed):[];
  const activeView = state.scope !== 'completed' && state.scope !== 'trash';
  const inlineEnabled=activeView&&!inCalendar();
  selectInlineContext(inlineEnabled);
  const context = state.scope === 'all' && date !== now() ? 'Plan for ' + showDate(date) : 'Add a task';
  const inline = inlineEnabled ? '<form id="inline-form" class="inline-capture"><div class="inline-form">'+icon('plus') +
    '<input spellcheck="true" id="inline-title" name="title" type="text" required maxlength="500" enterkeyhint="done" placeholder="' + escape(context) + '…" aria-label="Add a task" value="' + escape(state.inlineDraft) + '">' +
    '<button type="submit" class="primary inline-submit">Add</button><button type="button" class="icon expand-capture" data-action="expand-capture" aria-label="Add a task with details" title="Add a task with details">'+icon('chevron-right')+'</button></div>'+
    '<div class="inline-options"><label>Due date<input id="inline-due" name="due" type="date"></label>'+
    '<label>List<select id="inline-list" name="list"></select></label></div>'+
    '<div id="inline-date-preview" class="inline-date-preview" hidden><span id="inline-date-label" aria-live="polite"></span>'+
    '<button type="button" class="quiet" id="inline-smart-toggle" data-action="inline-smart">Keep text</button></div><div class="capture-chips" id="inline-chips"></div></form>' : '';
  const dayAgenda=state.scope==='all'&&!inCalendar();
  const todayMenu=dayAgenda&&date===now();
  const moreActions=[
    state.scope==='inbox'?'<button data-action="review-inbox">Review Inbox</button>':'',
    state.scope==='completed' ? '<button data-action="repeat-cleanup">Clean up completed repeats</button>' : '',
    todayMenu ? '<button data-action="group-today" aria-pressed="'+groupToday()+'">Group by list'+(groupToday()?icon('check'):'')+'</button>' : '',
    isList&&installedApp&&!isMac?'<button data-action="widget" data-id="'+escape(state.scope)+'">Task list widget</button>':'',
    selectedSection()?'<button data-action="section-new">Add section to list</button>':'',
    isList ? '<button data-action="list-edit" data-id="'+escape(state.scope)+'">Edit list</button><button data-action="list-templates">List templates</button>' : '',
    isList ? '<button data-action="list-note-manage">List notes &amp; checklists</button>' : '',
    activeView ? '<button data-action="bulk">Select tasks</button>' : '',
    state.scope!=='trash' ? '<button data-action="share">Share tasks</button>' : '',
  ].join('');
  if(!inCalendar()){
    $('day-actions').hidden=!moreActions;
    const menu=$('day-actions').querySelector('.action-items');
    if(menu.innerHTML!==moreActions)menu.innerHTML=moreActions;
  }
  let attention='',summary='';
  let content='';
  if(state.scope==='trash'){
    const both=preferences().home==='both';
    const tabs=both?'<div class="search-scopes" role="group" aria-label="Show deleted items">'+
      ['tasks','journal'].map(key=>'<button data-action="trash-source" data-id="'+key+'" aria-pressed="'+(trashSource===key)+'">'+
        (key==='tasks'?'Tasks':'Journal')+'</button>').join('')+'</div>':'';
    content=tabs+(both&&trashSource==='journal'?journalTrash():
      section('Recently deleted',visible.filter(t=>t.deleted).sort((a,b)=>b.deleted-a.deleted),'Deleted tasks will appear here.'));
  } else if(state.scope==='completed'){
    const completed=visible.filter(t=>t.completed&&!t.deleted).sort((a,b)=>b.completed-a.completed);
    content=section(date===now()?'Today':longDate(date),done,'No tasks completed on this date.')+
      (completed.some(t=>completionDay(t)!==date)
        ? section('Other dates',completed.filter(t=>completionDay(t)!==date),'') : '');
  } else if(state.scope==='deadlines'){
    const open=visible.filter(scopedActive).sort(deadlineOrder);
    content=section('By due date',open.filter(t=>t.due),'No tasks with a deadline.')+
      (open.some(t=>!t.due)?section('No due date',open.filter(t=>!t.due),''):'');
  } else if(state.scope==='unscheduled'){
    content=section('No date',visible.filter(scopedActive).sort(sortTasks),'No unscheduled tasks.');
  } else if(state.scope==='inbox' || (isList && state.mode==='day')){
    const roots=visible.filter(t=>!tree.parents.has(t.id));
    const completed=roots.filter(t=>t.completed&&!t.deleted).sort((a,b)=>b.completed-a.completed);
    const list = data.list.get(state.scope), sort = list?.sort;
    const today=now();
    const order=listOrder(sort,today);
    const focus=selectedSection(), totals=summaryIndex.sections.get(state.scope);
    feedback.progress(focus?totals?.get(focus.id):summaryIndex.counts.get(list?.id||''),
      visible.reduce((n,t)=>t.completed&&!t.deleted&&!t.skipped?n+1:n,0));
    const groups = new Map(focus?[[focus.id,[]]]:[['',[]],...(list?.sections || []).map(s => [s.id,[]])]);
    for(const task of visible)tree.children.get(task.id)?.sort(order);
    for (const t of roots.filter(scopedActive).sort(order)) groups.get(summaryIndex.membership.get(t.id)??'').push(t);
    // Only reveal an empty "No section" destination at the end during a drag.
    // Revealing it above the named sections would shift every row on lift.
    const unassigned=groups.size>1&&!groups.get('').length;
    content = [...groups].filter(([id])=>id||!unassigned)
      .map(([id,rows]) => {
        const label=focus?'Open tasks':list?.sections?.find(s=>s.id===id)?.name||(totals?unfiledLabel(list.sections):'Tasks');
        const count=totals?totals.get(id):summaryIndex.counts.get(list?.id||'');
        return section(label,rows,'No open tasks.','',list?(sort==='manual'?'manual':'sorted'):'','',count,list?id:undefined);
      }).join('')+
      (unassigned?'<div class="task-unassigned" data-task-section=""><div class="group-head"><h3>'+unfiledLabel(list.sections)+'</h3></div></div>':'')+
      (!focus&&list?.routines?.length?'<div id="list-checklists">'+listNotes.checklists(list)+'</div>':'')+
      history('Completed',completed)+history('Skipped',visible.filter(t=>t.skipped&&!t.deleted));
  } else {
    const minute=localMinute();
    const {day,open,groups:attentionGroups,matching}=daySelection(visible,date,minute);
    const {picks,planned,due,reminders,overdue:late,missed:missedPlans,checkBacks}=day;
    const grouped=groupToday(), listPage=grouped?byListOrder(matching).slice(0,state.limit):null;
    if(childrenByParent.size){
      const shown=listPage??(todayMenu&&todayFilter!=='all'?matching.slice(0,state.limit):
        dayOrder.flatMap(key=>day[key].slice(0,state.limit)));
      agendaChildren=new Set([...shown,...done.slice(0,state.limit)].map(task=>task.id));
    }
    let dueHeading='Due today',picksHeading=inCalendar()?'Selected for this day':"Today's picks";
    if(todayMenu){
      // A deadline owns its task row. Picks and today's deadlines can also include overdue tasks.
      attention=todayAttention(attentionGroups,open);
      if(attentionGroups.due.length>due.length)dueHeading='Still due today';
      picksHeading=attentionGroups.picks.length>picks.length?'Other picks':'My picks';
      todayRenderMinute=minute;
      nextDueMinute=due.find(t=>t.dueTime)?.dueTime||'';
    }
    const total=open.length+done.length;
    if(todayMenu&&todayFilter==='all')feedback.progress(open.length,done.length);
    if(todayMenu&&groupToday()&&missedPlans.length)summary='<div class="agenda-summary">'+
      missedPlans.length+(missedPlans.length===1?' missed plan':' missed plans')+'</div>';
    let groups='';
    if(grouped&&matching.length){
      const byList=new Map(), totals=new Map();
      for(const t of matching)totals.set(t.listId,(totals.get(t.listId)||0)+1);
      for(const t of listPage){
        if(!byList.has(t.listId))byList.set(t.listId,[]);
        byList.get(t.listId).push(t);
      }
      groups=[...byList].map(([id,entries])=>
        section(listName(id),entries,'','','agenda',listColor(id),totals.get(id))).join('')+
        (matching.length>state.limit?'<button class="quiet more" data-action="more">Show more</button>':'');
    } else if(todayMenu&&todayFilter!=='all'){
      const empty={overdue:'No overdue tasks.',due:'No tasks due today.',picks:'You haven’t picked any tasks for today.'};
      groups=section(attentionLabels[todayFilter],matching,empty[todayFilter],'','agenda','',0);
    } else {
      groups=(late.length?section('Overdue',late,'','urgent','agenda','',todayMenu?0:late.length):'')+
        (todayMenu&&due.length?section(dueHeading,due,'','urgent','agenda','',dueHeading==='Due today'?0:due.length):'')+
        (picks.length?section(picksHeading,picks,'','','agenda','',picksHeading==='My picks'?0:picks.length):'')+
        (!todayMenu&&due.length?section(date===now()?'Due today':'Due this day',due,'','urgent','agenda'):'')+
        (planned.length||(!todayMenu&&!total)?section('Planned',planned,'No tasks planned for this day.','','agenda'):'')+
        (reminders.length?section('Reminders',reminders,'','','agenda'):'')+
        (checkBacks.length?section('Check back',checkBacks,'','','agenda'):'')+
        (missedPlans.length?section('Missed plans',missedPlans,'','','agenda'):'');
    }
    if(todayMenu&&todayFilter!=='all')summary='';
    content=groups+(todayFilter==='all'?history('Completed',done):'');
    if(todayMenu&&!content)content='<p class="group-empty">No open tasks for today.</p>';
  }
  const projected=state.scope==='all'&&todayFilter==='all'?(forecast.get(date)||[]):[];
  if(projected.length)content+='<section class="agenda-group forecast" aria-label="Repeat previews"><div class="group-head"><h3>Repeat previews</h3></div>'+
    projected.slice(0,state.limit).map(task=>'<button type="button" class="quiet projection-row" data-action="repeat-preview" data-days="'+date+'" data-id="'+escape(task.id)+'">'+
      '<span>'+escape(task.title)+'</span><small>'+(task.tentative?'Tentative · after completion':'Expected repeat')+'</small></button>').join('')+
    (projected.length>state.limit?'<button class="quiet" data-action="more">Show more repeat previews</button>':'')+'</section>';
  if (!$('agenda-content')) $('agenda').innerHTML = '<div id="today-attention" hidden></div><div id="list-header"></div><div id="inline-slot"></div><div id="backup-slot"></div><div id="agenda-content"></div><div id="missed-slot"></div>';
  $('list-header').innerHTML=isList&&!selectedSection()?listNotes.header(data.list.get(state.scope)):'';
  $('today-attention').hidden=!attention;
  $('today-attention').innerHTML=attention;
  const input=$('inline-title');
  const host=phoneLayout.matches?$('mobile-inline'):$('inline-slot');
  if(!inlineEnabled||!input){
    $('inline-form')?.remove();
    host.innerHTML=inline;
  }
  else {
    if(!host.contains(input))host.append($('inline-form'));
    input.placeholder=context+'…';
    if(input.value!==state.inlineDraft)input.value=state.inlineDraft;
  }
  $('agenda-content').innerHTML=summary+content;
  renderMissed();syncInline();
}
let renderRevision=0;
function render() {
  renderRevision++;
  cancelTaskDrag();
  feedback.progress();
  if(!selectedSection())state.listSection=null;
  $('add-section').hidden=!data.list.has(state.scope)||!!state.listSection;
  applyTheme();
  const inJournal=state.scope==='journal';
  if(inCalendar()&&preferences().home!=='both')state.calendarLayer=calendarContent();
  const calendar=inCalendar(), journalLayer=calendar&&state.calendarLayer==='journal';
  if(!calendar&&!(inJournal&&journalEntryId))journalCalendarOrigin=null;
  $('journal-calendar-back').hidden=!calendar||!journalCalendarOrigin||state.calendarDetail||Boolean(reviewMode);
  const journalHome=(inJournal||calendar)&&preferences().home==='journal';
  document.documentElement.classList.toggle('focused-list',data.list.has(state.scope)||state.scope==='inbox');
  const dayAgenda=state.scope==='all'&&!calendar;
  if(!dayAgenda||state.date!==now())todayFilter='all';
  if(reviewMode&&(!calendar||(journalLayer&&reviewMode==='weekly')))resetJournalReview();
  $('calendar-switch').hidden=!calendar||Boolean(reviewMode);
  if(calendar||inJournal){
    $('day-actions').open=false;
    $('day-actions').hidden=true;
  }
  const combined=calendar&&state.calendarLayer==='both';
  $('calendar-layer').value=state.calendarLayer;
  $('calendar-layer').parentElement.hidden=!calendar||preferences().home!=='both';
  $('calendar-content-label').innerHTML=combined?'<span class="layer-full">Tasks + Journal</span><span class="layer-compact">Both</span>':journalLayer?'Journal':'Tasks';
  const tasksDay=calendar&&state.calendarDetail&&state.calendarLayer==='tasks';
  $('calendar-task-actions').hidden=!calendar||journalLayer||(!installedApp&&!tasksDay);
  for(const button of $('calendar-task-actions').querySelectorAll('[data-action=bulk],[data-action=share]'))button.hidden=!tasksDay;
  $('calendar-task-actions').open=false;
  $('calendar-import').hidden=!installedApp;
  $('calendar-write').hidden=!combined;
  $('desktop-write').hidden=!combined;
  $('period-review').hidden=!calendar;
  const mobileCapture=document.querySelector('.mobile-dock .nav-add');
  const combinedHome=preferences().home==='both';
  const captureAction=!state.rail&&(journalLayer||inJournal)?'start-writing':'add';
  if(mobileCapture.dataset.action!==captureAction){
    mobileCapture.dataset.action=captureAction;
    mobileCapture.innerHTML=captureAction==='start-writing'?icon('pen-line')+'<span>Write entry</span>':icon('plus')+'<span>Add task</span>';
  }
  document.documentElement.classList.toggle('journal-surface',inJournal||journalLayer);
  const activeRange=calendar&&state.calendarDetail?'day':state.mode;
  for(const button of $('calendar-range').querySelectorAll('button'))button.setAttribute('aria-pressed',String(button.dataset.id===activeRange));
  $('calendar-journal').hidden=!(journalLayer&&state.calendarDetail&&!reviewMode);
  $('calendar-day-stream').hidden=!(combined&&state.calendarDetail);
  document.documentElement.dataset.home=preferences().home;
  document.documentElement.classList.toggle('journal-home',journalHome);
  const search=document.querySelector('.search-open');
  search.querySelector('kbd').textContent=appleKeyboard?'⌘K':'Ctrl K';
  search.setAttribute('aria-label',combinedHome?'Search tasks and journal':(inJournal||journalLayer)?'Find entries':'Find a task');
  search.querySelector('span:not(.ui-icon)').textContent=combinedHome?'Search':(inJournal||journalLayer)?'Find entries':'Search tasks';
  const all=journalHome&&(inJournal||journalLayer)?[]:tasks().map(localPlan);
  $('journal-pane').hidden=!inJournal;
  $('agenda').hidden=inJournal||(calendar&&(!state.calendarDetail||state.calendarLayer!=='tasks'));
  if(!inJournal&&(journalReturn||journalEntryId)){
    journalReturn=null;journalEntryId='';journalEntrySource=null;
    journalEditingId='';
  }
  const focus=document.activeElement?.closest('#rail, #calendar-heading, #calendar, #calendar-day-stream, #calendar-journal, #agenda, #journal-pane, #journal-review');
  const inputFocused = document.activeElement === $('inline-title');
  const anchor=focus?document.activeElement.dataset:null;

  const summary=listSummary(all,data.list);
  renderRail(summary);renderHeading();
  const gridVisible=calendar&&!state.calendarDetail&&!reviewMode;
  $('calendar').hidden=!gridVisible;
  if(!gridVisible&&$('calendar').childElementCount)$('calendar').replaceChildren();
  renderJournalReview(all);
  if(reviewMode){
    $('calendar-heading').hidden=true;
    $('agenda').hidden=true;
    $('calendar-day-stream').hidden=true;
  }
  else if(inJournal){renderJournalView(all);}
  else {
    journalMediaObserver?.disconnect();
    const visible=journalLayer?[]:filterTasks(all,summary);
    const range=calendar?calendarRange():null;
    const forecast=calendar&&!journalLayer?repeatForecast(visible,state.calendarDetail?state.date:range.first,state.calendarDetail?state.date:range.last):new Map();
    if(gridVisible)renderCalendar(journalLayer?new Map():calendarIndex(visible,true),forecast,range);
    if(!$('agenda').hidden){renderAgenda(visible,forecast,summary);renderBackupDue();}
    if(!$('calendar-journal').hidden)renderCalendarJournal();
    if(!$('calendar-day-stream').hidden)renderCalendarStream(visible,forecast.get(state.date)||[]);
  }
  const inlineVisible=!state.rail&&!$('agenda').hidden&&!!$('mobile-inline').firstElementChild;
  $('mobile-inline').hidden=!inlineVisible;
  $('capture-bar').hidden=inlineVisible||(!state.rail&&(['completed','trash'].includes(state.scope)||(inJournal&&journalView==='books')));
  if(state.rail)$('calendar-write').hidden=true;
  if (!state.rail&&inputFocused&&!$('agenda').hidden) $('inline-title')?.focus({preventScroll:true});
  if (anchor?.action) {
    const equivalent=[...focus.querySelectorAll('[data-action="'+CSS.escape(anchor.action)+'"]')].find(el=>el.dataset.id===anchor.id&&el.dataset.section===anchor.section&&el.dataset.inlineParent===anchor.inlineParent&&el.getClientRects().length);
    if(equivalent?.getClientRects().length) equivalent.focus({preventScroll:true});
    else if (focus?.id==='agenda') $('agenda').querySelector('.task-body, #inline-title')?.focus({preventScroll:true});
    else if(focus?.id==='calendar-day-stream')(focus.querySelector('.stream-title')||$('calendar-day-heading'))?.focus({preventScroll:true});
  }
  if($('search-results')) renderSearch(searchQuery);
  if($('journal-search-form'))renderJournalSearch();
  if($('sheet').open&&$('journal-trash-rows'))renderJournalTrashSheet();
  planner.refresh();
}

function calendarEntries(day){
  return journal.entries(day).filter(entry=>data.journal.has(entry.id)&&journalHasContent(entry));
}
function renderJournalDayTimeline(host,action) {
  const entries=calendarEntries(state.date);
  const previews=preferences().journalPreviews;
  const rows=entries.slice(0,state.limit).map(entry=>{
    const title=entry.title||journalKind(entry), body=previews?mediaText(entry,attachmentLabel):'';
    return '<article class="journal-timeline-row"><time title="'+escape(recordedAt(entry))+'">'+escape(recordClock(entry))+'</time>'+
      '<button class="journal-timeline-entry" data-action="journal-view-entry" data-id="'+escape(entry.id)+'"><strong>'+escape(title)+'</strong>'+
      (previews&&body?'<span class="journal-preview">'+escape(journalExcerpt(body,''))+'</span>':'')+'</button></article>';
  });
  refreshJournalMarkup(host,'<div class="calendar-journal-heading"><h2>Journal entries</h2>'+
    (action?'<button class="quiet journal-write-action" data-action="'+action+'">Write entry</button>':'')+'</div>'+
    (rows.length?'<div class="journal-timeline">'+rows.join('')+'</div>':'<p class="group-empty">No entries on this day.</p>')+
    (entries.length>state.limit?'<button class="quiet" data-action="more">Show more entries</button>':''));
}
function renderCalendarJournal() {
  renderJournalDayTimeline($('calendar-journal'));
}

function renderCalendarStream(visible,forecast) {
  const entries=calendarEntries(state.date);
  const items=calendarStream(state.date,visible,entries), previews=preferences().journalPreviews;
  function linkedButton(record,kind){
    const task=kind==='task', action=task?'task':'journal-view-entry';
    return '<button class="quiet stream-link" data-action="'+action+'" data-id="'+escape(record.id)+'">'+
      escape((task?'Linked task · ':'Linked entry · ')+(record.title||(task?'Task':journalKind(record))))+'</button>';
  }
  function streamRow({kind,record,clock}){
    const task=kind==='task', title=task?record.title:record.title||journalKind(record);
    const related=task?journal.references(record.id):(record.taskIds||[]).map(id=>data.task.get(id)).filter(t=>t&&!t.deleted);
    const relatedButtons=related.slice(0,3).map(link=>linkedButton(link,task?'journal':'task')).join('');
    const moreLinks=related.length>3?'<button class="quiet stream-link" data-action="'+(task?'task':'journal-view-entry')+'" data-links="true" data-id="'+escape(record.id)+'">View all '+related.length+' links</button>':'';
    const time=clock?'<time class="stream-time" title="'+escape(task?formatClock(state.date,clock):recordedAt(record))+'">'+
      escape(task?formatClock(state.date,clock):recordClock(record))+'</time>':'';
    const list=task?'<span class="stream-kind">'+escape((record.completed?'Completed · ':'')+listName(record.listId))+'</span>':'';
    return '<article class="stream-row'+(task&&record.completed?' completed':'')+'"><div class="stream-item">'+
      '<button class="stream-title" data-action="'+(task?'task':'journal-view-entry')+'" data-id="'+escape(record.id)+'">'+
      '<span class="stream-name">'+escape(title)+'</span>'+time+list+'</button>'+
      (!task&&previews&&record.body?'<span class="journal-preview">'+escape(journalExcerpt(mediaText(record,attachmentLabel),''))+'</span>':'')+
      relatedButtons+moreLinks+'</div>'+(task?'<button class="check" data-action="complete" data-id="'+escape(record.id)+'" aria-label="'+
      escape((record.completed?'Reopen ':'Complete ')+title)+'"><span aria-hidden="true">'+(record.completed?icon('check'):'')+'</span></button>':'')+'</article>';
  }
  const group=(title,rows)=>rows.length?'<section class="stream-group"><h3>'+title+'</h3>'+rows.slice(0,state.limit).map(streamRow).join('')+
    (rows.length>state.limit?'<button class="quiet" data-action="more">Show more '+title.toLowerCase()+'</button>':'')+'</section>':'';
  refreshJournalMarkup($('calendar-day-stream'),group('Tasks',items.filter(item=>item.kind==='task'&&!item.record.completed))+
    group('Completed',items.filter(item=>item.kind==='task'&&item.record.completed))+
    (forecast.length?'<section class="stream-group stream-repeats"><h3>Repeat previews</h3>'+forecast.slice(0,state.limit).map(t=>'<button class="stream-title" data-action="repeat-preview" data-days="'+state.date+'" data-id="'+
      escape(t.id)+'">'+escape(t.title)+(t.tentative?' · estimated':'')+'</button>').join('')+(forecast.length>state.limit?'<button class="quiet" data-action="more">Show more repeat previews</button>':'')+'</section>':'')+
    group('Journal',items.filter(item=>item.kind==='journal'))+
    (!items.length&&!forecast.length?'<p class="group-empty">No tasks or journal entries on this day.</p>':''));
}

function trashIdentity(entry) {
  let count=0;
  for(const book of data.book.values())if(Object.hasOwn(book.entries||{},entry.id))count++;
  const title=entry.title||(preferences().journalPreviews?chapterTitle(entry):journalKind(entry));
  const details=[longDate(entry.day),recordClock(entry,true),count===1?'1 book':count+' books'].join(' · ');
  return {title,details};
}
function journalTrash(limit=state.limit,standalone=false) {
  const deleted=[...data.journal.values()].filter(entry=>entry.deleted);
  if(!deleted.length)return '<p class="group-empty">No journal entries in Trash.</p>';
  const rows=deleted.sort((a,b)=>b.deleted-a.deleted).slice(0,limit);
  return '<section class="agenda-group" aria-label="Deleted journal entries">'+(standalone?'':'<div class="group-head"><h3>Journal entries</h3></div>')+
    rows.map(entry=>{
      const {title,details}=trashIdentity(entry),label=escape(title+' · '+details);
      return '<div class="journal-trash-row"><span><strong>'+escape(title)+'</strong><br>'+escape(details)+'</span>'+
        '<div class="journal-actions"><button type="button" class="quiet" aria-label="Restore entry '+label+'" data-action="journal-restore" data-id="'+escape(entry.id)+'">Restore entry</button>'+
        '<button type="button" class="quiet danger" aria-label="Delete permanently '+label+'" data-action="journal-purge" data-id="'+escape(entry.id)+'">Delete permanently</button></div></div>';
    }).join('')+
    (deleted.length>rows.length?'<button type="button" class="quiet more" data-action="'+(standalone?'journal-trash-more':'more')+'">Show more</button>':'')+'</section>';
}

function renderJournalTrashSheet(){
  const host=$('journal-trash-rows'), focused=host.contains(document.activeElement)?document.activeElement.dataset:null;
  refreshJournalMarkup(host,journalTrash(Number(host.dataset.limit),true));
  if(focused?.action&&document.activeElement===document.body){
    const next=[...host.querySelectorAll('button')].find(b=>b.dataset.action===focused.action);
    (next||$('sheet-title')).focus({preventScroll:true});
  }
}

function focusJournalEntry(id) {
  const field=$('journal-field-'+id);
  if(!field)return;
  const card=field.closest('.journal-card');
  if(!field.hidden){focusMediaCaret(field);return;}
  (card.querySelector('.journal-read-title:not(:empty)')||card.querySelector('.journal-page-scroll')).focus({preventScroll:true});
}

function resumeWriting(id){
  // Don't let the dialog's deferred close callback steal the writing caret.
  sheetReturn=null;
  closeSheet();
  focusJournalEntry(id);
}

// Anchor the plain-text caret to the line in view when a reader picks Edit.
function diaryCaret(field,page) {
  if(!page.scrollTop&&!window.scrollY)return 0;
  const reading=page.querySelector('.journal-reading');
  const box=reading.getBoundingClientRect(), bar=field.closest('.journal-card').querySelector('.journal-save-bar').getBoundingClientRect();
  const y=Math.max(box.top,page.getBoundingClientRect().top,bar.bottom,0)+parseFloat(getComputedStyle(reading).lineHeight)/2;
  if(y>=box.bottom)return field.value.length;
  const x=box.left+2, position=document.caretPositionFromPoint?.(x,y);
  const legacy=!position&&document.caretRangeFromPoint?.(x,y);
  const node=position?.offsetNode||legacy?.startContainer, offset=position?.offset??legacy?.startOffset;
  if(!node||node.nodeType!==Node.TEXT_NODE||!reading.contains(node))return null;
  if(journal.editing(field.dataset.journalId)?.formatted){
    const start=field.value.indexOf(node.data);
    return start<0||start!==field.value.lastIndexOf(node.data)?null:start+offset;
  }
  const range=document.createRange();
  range.selectNodeContents(reading);range.setEnd(node,offset);
  return range.toString().length;
}

function resumeDraftPosition(id,field){
  if(!journal.pending.has(id))return false;
  const position=drafts.get('journal:'+id)?.position;
  if(!Number.isSafeInteger(position?.caret)||position.caret<0)return false;
  const offset=Math.min(position.caret,field.value.length);
  field.setSelectionRange(offset,offset);
  focusJournalEntry(id);
  if(Number.isFinite(position.top))field.closest('.journal-page-scroll').scrollTop=position.top;
  return true;
}

function switchJournalEditor(id,editing){
  const field=$('journal-field-'+id);
  if(!field)return;
  const page=field.closest('.journal-page-scroll'), top=page.scrollTop, windowTop=window.scrollY;
  const atEnd=top>0&&page.scrollHeight-page.clientHeight-top<2;
  const caret=editing?diaryCaret(field,page):null;
  journalEditingId=editing?id:'';
  render();
  if(editing&&resumeDraftPosition(id,field))return;
  if(caret!==null)field.setSelectionRange(caret,caret);
  focusJournalEntry(id);
  page.scrollTop=atEnd?page.scrollHeight:top;
  if(window.scrollY!==windowTop)window.scrollTo(0,windowTop);
}

function openJournal(day,entryId='',edit=false,trigger) {
  if(!state.ready)return;
  if(journalEntryId!==entryId&&guardJournalEdits(()=>openJournal(day,entryId,edit,trigger)))return;
  const origin=$('sheet').open?sheetReturn:document.activeElement;
  const resultsPage=keepResults(trigger);
  const taskOrigin=taskReturnPoint(trigger?.closest('#task-form'));
  if(state.scope!=='journal'){
    journalEntrySource=null;
    journalReturn={resultsPage,taskOrigin,filter:todayFilter,scope:state.scope,listSection:state.listSection,mode:state.mode,date:state.date,followToday:state.followToday,
      review:reviewMode?{mode:reviewMode,limit:reviewLimit,dismissed:[...reviewDismissed]}:null,
      calendarLayer:state.calendarLayer,calendarDetail:state.calendarDetail,monthAnchor:state.monthAnchor,limit:state.limit,scroll:window.scrollY,
      focusAction:origin?.dataset.action,focusId:origin?.dataset.id};
  }
  else if(entryId&&!journalEntryId){
    journalEntrySource={resultsPage,taskOrigin,view:journalView,day:state.date,scroll:window.scrollY,action:origin?.dataset.action,id:origin?.dataset.id};
    if(journalView==='books')journalEntrySource.bookOrigin=books.nav.listOrigin(entryId);
  }
  else if(resultsPage||taskOrigin){
    // Search can also be opened while reading another entry.
    journalEntrySource={resultsPage,taskOrigin,view:'day',day:state.date,returnEntry:journalEntryId,source:journalEntrySource};
  }
  if(!entryId)journalEntrySource=null;
  journalEntryId=entryId;
  journalEditingId=entryId&&(edit||!data.journal.has(entryId))?entryId:'';
  journalView=day?'day':'timeline';
  if(!day){day=now();libraryMode='all';libraryTag='';libraryLimit=24;libraryGallery=false;}
  if(entryId)sheetReturn=null;
  closeSheet(false);
  Object.assign(state,{scope:'journal',mode:'day',rail:false});
  setDate(day,day===now()&&!entryId);
  const field=entryId&&$('journal-field-'+entryId);
  if(field){
    delete field.closest('.journal-card').dataset.savedAt;
    paintJournalStatus(entryId);
    if(!journalEditingId||!resumeDraftPosition(entryId,field))focusJournalEntry(entryId);
    field.closest('.journal-card').scrollIntoView({block:'start'});
  }
  else{window.scrollTo(0,0);$('journal-heading').focus({preventScroll:true});}
}

function writingDate(){
  return state.scope==='journal'&&journalView!=='day'?now():state.date;
}
function browseJournalCalendar(day){
  journalCalendarOrigin={day,scroll:window.scrollY,previous:journalReturn};
  state.date=day||now();
  state.monthAnchor=undefined;
  showCalendar('journal');
  focusCalendarDate();
  syncBackNavigation();
}
function returnToTimeline(){
  const origin=journalCalendarOrigin;
  if(!origin)return;
  journalReturn=origin.previous;
  journalView='timeline';
  Object.assign(state,{scope:'journal',mode:'day',calendarDetail:false});
  setDate(now(),true);
  window.scrollTo(0,origin.scroll);
  const day=origin.day&&$('journal-library').querySelector('[data-action=journal-month][data-id="'+CSS.escape(origin.day)+'"]');
  (day||document.querySelector('.journal-calendar')).focus({preventScroll:true});
}
function startWriting(day=writingDate()){
  const entries=journal.entries(day);
  let entry=entries.find(row=>row.type==='entry'&&!data.journal.has(row.id)&&!journal.pending.has(row.id)&&!journalHasContent(row));
  if(!entry){
    entry=journal.start(day);
  }
  openJournal(day,entry.id);
}

function bookReader(){
  return journalView==='day'&&journalEntrySource?.view==='books'&&books.bookId&&journalEntryId;
}
function enterBooks(){
  if(journalEntryId)journal.discardBlank(journalEntryId);
  journalEntryId='';journalEditingId='';journalEntrySource=null;
  journalView='books';
}
function showBook(bookId) {
  if(!guardJournalEdits(()=>showBook(bookId)))books.open(bookId);
}

function captureJournalToday(){
  const today=now();
  const editing=()=>document.activeElement?.matches('.journal-text,.journal-segment,.journal-title-field');
  if(state.scope!=='journal'||state.date!==today||journalView!=='day'||$('sheet').open||!editing()){
    sheetReturn=null;
    startWriting(today);
  }
  if(isAndroid&&editing())void native('showKeyboard').catch(()=>{});
}
function journalBack(){
  if(journalEditingId){cancelJournalEdit(journalEditingId);return;}
  if(bookReader()&&books.nav.focused){books.nav.toggleFocus();return;}
  if(journalView==='timeline'&&libraryGallery){
    libraryGallery=false;libraryLimit=24;renderJournalLibrary();syncBackNavigation();return;
  }
  if(!journalEntryId&&journalView==='day'&&!journalReturn){
    journalView='timeline';render();window.scrollTo(0,0);return;
  }
  if(journalEntryId||journalReturn||journalView==='books'||preferences().home!=='journal')void leaveJournal();
}
async function leaveJournal() {
  if(guardJournalEdits(leaveJournal))return;
  if(journalView==='books'){
    if(!books.back()){
      journalView='timeline';render();window.scrollTo(0,0);
      $('journal-books-shortcut').focus({preventScroll:true});
    }
    return;
  }
  const entrySource=journalEntrySource;
  if(journalEntryId){
    const previousId=journalEntryId;
    journal.discardBlank(journalEntryId);
    journalEntryId='';
    journalEditingId='';
    journalEntrySource=null;
    if(entrySource||!journalReturn){
      journalView=entrySource?.view||'timeline';
      if(entrySource?.returnEntry&&data.journal.has(entrySource.returnEntry)){
        journalEntryId=entrySource.returnEntry;
        journalEntrySource=entrySource.source;
      }
      setDate(entrySource?.day||state.date);
      if(returnToTask(entrySource?.taskOrigin))return;
      if(entrySource?.resultsPage){restoreResults(entrySource.resultsPage);return;}
      requestAnimationFrame(()=>{
        if(state.scope!=='journal'||journalEntryId)return;
        window.scrollTo(0,entrySource?.scroll||0);
        if(entrySource?.view==='books'){
          books.nav.returnToList(previousId,entrySource.bookOrigin);
          return;
        }
        const origin=[...$('journal-pane').querySelectorAll('[data-action]')].find(node=>
          node.dataset.action===entrySource?.action&&node.dataset.id===entrySource?.id&&node.getClientRects().length);
        (origin||$('journal-heading'))?.focus({preventScroll:true});
      });
      return;
    }
  }
  const previous=journalReturn;
  journalReturn=null;
  journalRollover=false;
  resetJournalReview();
  if(previous){
    const {scroll,focusAction,focusId,resultsPage,review,taskOrigin,filter,...view}=previous;
    if(view.followToday&&view.date!==now()){
      view.date=now();view.monthAnchor=undefined;
      todayFilter='all';
    }else todayFilter=filter||'all';
    Object.assign(state,view);
    if(review){
      reviewMode=review.mode;reviewLimit=review.limit;
      for(const id of review.dismissed)reviewDismissed.add(id);
    }
    render();
    if(taskOrigin){window.scrollTo(0,scroll);if(returnToTask(taskOrigin))return;}
    if(resultsPage){window.scrollTo(0,scroll);restoreResults(resultsPage);return;}
    requestAnimationFrame(()=>{
      window.scrollTo(0,scroll);
      const origin=[...document.querySelectorAll('[data-action]')].find(el=>el.dataset.action===focusAction&&el.dataset.id===focusId&&el.getClientRects().length);
      origin?.focus({preventScroll:true});
    });
  }else{
    state.scope='all';state.mode='day';
    render();
  }
}

let journalCompleted=[];
function renderJournal(all) {
  const date=state.date, host=$('journal-entries');
  const activeDay=host.dataset.day===date;
  if(!activeDay){
    for(const photo of host.querySelectorAll('[data-photo],[data-pdf]'))journalMediaObserver?.unobserve(photo);
    host.replaceChildren();
    host.dataset.day=date;
  }
  const entries=journal.entries(date);
  const record=data.journal.get(journalEntryId)||journal.blank.get(journalEntryId);
  const selected=record&&!record.deleted&&record.day===date?record:journal.pending.get(journalEntryId)?.entry;
  if(!selected){journalEntryId='';journalEditingId='';journalEntrySource=null;}
  const dayTimeline=$('journal-day-timeline'), writing=Boolean(selected);
  dayTimeline.hidden=writing;
  if(!writing)renderJournalDayTimeline(dayTimeline,'start-writing');
  host.hidden=!writing;
  $('journal-rollover').hidden=!journalRollover;
  const previous=host.firstElementChild;
  if(previous&&previous.dataset.id!==journalEntryId){
    for(const photo of previous.querySelectorAll('[data-photo],[data-pdf]'))journalMediaObserver?.unobserve(photo);
    previous.remove();
  }
  if(selected){
    const entry=selected, id=entry.id;
    let card=host.firstElementChild;
    if(!card){
      card=document.createElement('article');
      card.className='journal-card';
      card.dataset.id=id;
      const fieldId='journal-field-'+escape(id);
      card.innerHTML='<div class="journal-save-bar"><div class="journal-save-actions">'+
        '<button type="button" class="quiet" data-action="journal-cancel" data-id="'+escape(id)+'">Cancel</button>'+
        '<button type="button" class="primary" data-action="journal-save" data-id="'+escape(id)+'">Save</button></div>'+
        '<span id="'+fieldId+'-status" class="journal-status" role="status" aria-atomic="true"></span></div>'+
        '<p class="hint journal-book-notice" hidden>Saving updates this journal entry in every book that includes it.</p>'+
        '<div class="journal-page-scroll" tabindex="0" role="region" aria-label="Journal entry"><header class="journal-entry-heading"><p class="journal-label"></p>'+
        '<input spellcheck="true" class="journal-title-field" aria-label="Entry title" placeholder="Title (optional)" data-journal-title="'+escape(id)+'" maxlength="160" type="text">'+
        '<h2 class="journal-read-title" tabindex="-1"></h2></header>'+
        '<div class="journal-reading journal-rich" hidden></div><div class="journal-writing-field"><textarea spellcheck="true" class="journal-text" id="'+fieldId+'" data-journal-id="'+escape(id)+'" maxlength="'+MAX_JOURNAL_BODY+
        '" rows="7" enterkeyhint="enter" autocapitalize="sentences" aria-label="Entry body" aria-describedby="'+fieldId+'-status"></textarea></div>'+
        '<div class="journal-segments" hidden></div><div class="journal-linked" hidden></div>'+
        '<div class="journal-entry-metadata" hidden></div>'+
        '<div class="journal-entry-media" hidden></div><p class="hint journal-limit" hidden>Journal entries can hold up to 40,000 characters.</p></div>'+
        '<button type="button" class="primary journal-selection-task" data-action="journal-create-task" data-id="'+escape(id)+'" hidden>Create task</button>'+
        '<nav class="book-reading-nav" aria-label="Chapter navigation" hidden></nav>'+
        '<div class="journal-actions journal-card-footer">'+
        (installedApp?'<button type="button" class="quiet" data-action="journal-add-file" data-id="'+escape(id)+'">Insert</button>':'')+
        '<details class="action-disclosure journal-writing-tools" id="journal-writing-actions"><summary>Writing tools</summary><div class="journal-tool-palette">'+
        '<div class="journal-editor-tools" aria-label="Text styling"><details class="editor-disclosure"><summary>Format</summary><div>'+journalFormatButtons(id)+'</div></details>'+
        '<button type="button" class="quiet" data-action="journal-preview" data-id="'+escape(id)+'">Preview</button></div>'+
        '<div class="journal-compose-tools journal-actions"><button type="button" class="quiet" data-action="journal-details" data-id="'+escape(id)+'">Tags</button>'+
        '<button type="button" class="quiet" data-action="journal-link-task" data-id="'+escape(id)+'">Link task</button>'+
        '<button type="button" class="quiet" data-action="journal-template">Use a template</button>'+
        '<button type="button" class="quiet" data-action="journal-history" data-id="'+escape(id)+'">Version history</button>'+
        '<button type="button" class="quiet" data-action="journal-insert" hidden>Insert completed tasks</button></div></div></details></div>';
      card.querySelector('textarea').value=journal.text(id);
      card.querySelector('.journal-page-scroll').addEventListener('scroll',positionJournalSelection);
    }
    const shared=journalEditingId===id&&inBook(id);
    card.querySelector('.journal-book-notice').hidden=!shared;
    card.querySelector('.journal-card-footer').hidden=journalEditingId!==id;
    refreshJournalMarkup(card.querySelector('.journal-label'),escape(longDate(entry.day)+(entry.type==='entry'?'':' · '+journalKind(entry)))+
      ' · <time>'+escape(recordClock(entry))+'</time>'+(entry.bookOnly?' · Book only':''));
    card.querySelector('[data-action=journal-history]').textContent='Version history'+(entry.history?.length?' ('+entry.history.length+')':'');
    const title=card.querySelector('.journal-title-field');
    if(title.value!==journal.title(id))title.value=journal.title(id);
    const field=card.querySelector('textarea');
    field.placeholder=entry.type==='daily'?'What happened today? What needs a follow-up?':
      entry.type==='weekly'?'What moved forward this week? What needs attention?':'Write about this day…';
    if(field.value!==journal.text(id))field.value=journal.text(id);
    const chapterNav=card.querySelector('.book-reading-nav');
    const navigation=journalEntrySource?.view==='books'&&journalEditingId!==id?books.navigation(id):'';
    refreshJournalMarkup(chapterNav,navigation);chapterNav.hidden=!navigation;
    updateJournalCard(card,entry);
    card.querySelector('.journal-limit').hidden=field.value.length<MAX_JOURNAL_BODY;
    if(!card.isConnected)host.append(card);
    paintJournalStatus(id);
  }
  journalCompleted=[];
  const insertCompleted=host.querySelector('[data-action=journal-insert]');
  if(insertCompleted)insertCompleted.hidden=true;
  if(preferences().home==='journal'){
    $('journal-context').replaceChildren();
    return;
  }
  const added=[];
  for(const task of all){
    if(task.deleted)continue;
    if(task.completed&&completionDay(task)===date)journalCompleted.push(task);
    if(task.created&&creationDay(task)===date)added.push(task);
  }
  if(insertCompleted)insertCompleted.hidden=!journalCompleted.length;
  journalCompleted.sort((a,b)=>b.completed-a.completed);
  added.sort((a,b)=>b.created-a.created);
  const minutes=journalCompleted.reduce((sum,task)=>sum+(task.focusMinutes||0),0);
  function contextRow(task,complete){
    return '<div class="journal-context-row">'+(complete?'<button type="button" class="check journal-reopen" data-action="complete" data-id="'+escape(task.id)+
      '" aria-label="Reopen '+escape(task.title)+'"><span aria-hidden="true">'+icon('check')+'</span></button>':'')+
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
  const field=$('journal-field-'+id);
  if(!field||$('journal-pane').hidden)return;
  const card=field.closest('.journal-card'), label=card.querySelector('.journal-status');
  const entry=data.journal.get(id), editing=journalEditingId===id;
  const status=editing||!entry?journal.status(id):'saved';
  const stamp=entry?.updated||entry?.created;
  let saved=isWindows||isAndroid||isIOS?'Saved on this device':'Saved in this demo';
  if(status==='saved'&&stamp){
    const at=new Date(stamp);
    label.title=at.toLocaleString(undefined,{dateStyle:'full',timeStyle:'long'});
    const today=dayKey(at)===now();
    if(!editing)saved+=' · '+at.toLocaleString(undefined,{...(today?{}:{month:'short',day:'numeric',year:'numeric'}),hour:'numeric',minute:'2-digit'});
  }else label.removeAttribute('title');
  const message={empty:'New entry',dirty:'Unsaved changes',saving:'Saving…',failed:'Save failed. Your edits are still here.',
    incomplete:'Add content to keep this entry, or cancel and move it to Trash.',
    conflict:'The saved entry changed. You can keep your edits as a new entry.',
    saved}[status];
  if(label.dataset.state!==status||label.textContent!==message){
    label.dataset.state=status;
    label.innerHTML=(status==='saved'?icon('check'):'')+escape(message);
  }
  const save=card.querySelector('[data-action=journal-save]');
  save.hidden=!editing;
  save.disabled=!['dirty','failed','conflict'].includes(status);
  save.textContent=status==='failed'?'Retry save':status==='conflict'?'Save as new entry':'Save';
  const cancel=card.querySelector('[data-action=journal-cancel]');
  cancel.hidden=!editing;
  cancel.textContent=status==='saved'?'Done':'Cancel';
  label.hidden=!editing&&card.dataset.savedAt!==String(stamp);
  const edit=document.querySelector('.journal-reader-actions [data-action=journal-edit]');
  edit.textContent=journal.pending.has(id)?'Resume draft':'Edit';
  // Older WebViews size a textarea from its rows. The mirror lets the page
  // scroll as one document and reflows with the selected font and rotation.
  if(editing&&!CSS.supports('field-sizing','content')){
    field.parentElement.dataset.text=journal.text(id);
  }
  card.querySelector('[data-action=journal-preview]').hidden=!journal.text(id).trim();
}

async function saveJournalEditor(id,keepWriting=false) {
  if(id!==journalEntryId||journalEditingId!==id)return false;
  if(journal.status(id)==='conflict'){
    const draft=journal.pending.get(id);
    if(!draft)return false;
    const source=journal.editing(id);
    const copy=journal.startConflictCopy(id,count=>confirm(count+' journal attachment'+(count===1?' is':'s are')+
      ' unavailable on this device. Save a new entry with your writing and available files? Cancel to keep the draft and retry sync.'));
    if(!copy)return false;
    if(!await journal.saveDraft(copy.id)||!data.journal.has(copy.id)){
      journal.discardDraft(copy.id);journal.discardBlank(copy.id);
      notify('Could not save the copy. Your edits are still here.');return false;
    }
    const current=journal.editing(id);
    if(!current||['body','title','formatted','tags','taskIds','attachments'].some(key=>current[key]!==source[key])){
      notify('Copy saved. Your newer edits are still open.');return false;
    }
    journal.discardDraft(id);journal.discardBlank(id);
    openJournal(copy.day,copy.id,keepWriting);
    feedback.saved($('journal-entries'));
    notify('Saved as a new entry');
    return true;
  }
  if(!await journal.saveDraft(id)||journal.pending.has(id)||!data.journal.has(id))return false;
  if(journalEntryId===id&&!keepWriting){
    const card=$('journal-entries').firstElementChild;
    if(card)card.dataset.savedAt=String(data.journal.get(id).updated);
    switchJournalEditor(id,false);
  }
  if(journalEntryId===id)feedback.saved($('journal-entries'));
  return true;
}

// A synchronously resumed navigation can pass through more than one guard.
// The draft must stay pending for conflict detection and protected file staging.
let leavingWithDraft='';
function journalNeedsChoice(){
  return journalEditingId&&journalEditingId!==leavingWithDraft&&journal.pending.has(journalEditingId);
}
function guardJournalEdits(continueAction) {
  const id=journalEntryId;
  if(!journalNeedsChoice())return false;
  const prompt=$('journal-leave');
  if(prompt.open)return true;
  const save=$('journal-leave-save'), discard=$('journal-leave-discard'), draft=$('journal-leave-draft'),keep=$('journal-leave-keep');
  const controls=busy=>{
    const status=journal.status(id);
    keep.disabled=busy;
    discard.disabled=draft.disabled=busy||status==='saving';
    save.disabled=discard.disabled||status==='incomplete';
    save.textContent=status==='conflict'?'Save as new entry':'Save changes';
  };
  controls(false);
  if(discard.disabled)void journal.queue.then(()=>{if(prompt.open&&keep.onclick===keepEditing)controls(false);});
  $('journal-leave-hint').textContent=installedApp?'Drafts stay on this device. Open Drafts to finish later.':
    'Demo drafts last only until you close or reload this tab.';
  $('journal-leave-error').textContent='';
  prompt.showModal();
  keep.focus();
  const keepEditing=()=>{
    if(keep.disabled)return;
    prompt.close();
    if(!$('sheet').open&&journalEditingId===id)focusJournalEntry(id);
  };
  keep.onclick=keepEditing;
  prompt.oncancel=event=>{event.preventDefault();keepEditing();};
  discard.onclick=()=>{
    if(!journal.discardDraft(id))return;
    prompt.close();render();continueAction();resumeLaunches();
  };
  draft.onclick=async()=>{
    controls(true);
    try{
      // Force a fresh checkpoint even after an earlier failed background write.
      changedJournalDrafts.add(id);
      const write=checkpointJournalDrafts(),snapshot=drafts.get('journal:'+id);
      if(!await write||!snapshot||drafts.get('journal:'+id)!==snapshot||changedJournalDrafts.has(id)){
        $('journal-leave-error').textContent='Could not keep this draft. Your edits are still here. Retry or save the entry.';
        return;
      }
    }finally{controls(false);}
    prompt.close();
    leavingWithDraft=id;
    try{continueAction();}finally{leavingWithDraft='';}
    resumeLaunches();
  };
  save.onclick=async()=>{
    controls(true);
    try{
      const ok=await cloudSync.afterCommit(()=>saveJournalEditor(id));
      if(ok){prompt.close();continueAction();resumeLaunches();}
      else $('journal-leave-error').textContent='Your edits are still here. Keep editing or try again.';
    }catch(error){$('journal-leave-error').textContent=error.message;}
    finally{controls(false);}
  };
  return true;
}

function cancelJournalEdit(id){
  if(guardJournalEdits(()=>cancelJournalEdit(id)))return;
  if(!data.journal.has(id)){void leaveJournal();return;}
  switchJournalEditor(id,false);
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

function stopOversizeInput(event, text) {
  const field=event.target;
  if(!text||!field.matches('textarea[maxlength],input[type=text][maxlength],input:not([type])[maxlength]'))return;
  const journalField=field.matches('.journal-text,.journal-segment');
  // Textareas normalize clipboard line endings before applying maxlength.
  const length=text.replace(/\r\n?|\n/g,field.tagName==='TEXTAREA'?'\n':'').length;
  const master=journalField?field.closest('.journal-card').querySelector('.journal-text'):field;
  const available=master.maxLength-master.value.length+field.selectionEnd-field.selectionStart;
  if(length<=available)return;
  event.preventDefault();
  if(journalField)field.closest('.journal-card').querySelector('.journal-limit').hidden=false;
  if(!journalField||length>1||event.type==='paste'||event.inputType==='insertFromDrop'){
    const over=length-available;
    notify('This text is '+over.toLocaleString()+(over===1?' character':' characters')+' too long. Your existing text is unchanged.');
  }
}

function appendWriting(id,block){
  // When an entry includes inline media the hidden textarea stores all of the
  // writing. Insert in the visible last paragraph to keep native undo and focus.
  const master=$('journal-field-'+id);
  const field=master.closest('.journal-card').querySelector('.journal-segment:last-child')||master;
  field.focus();
  field.setSelectionRange(field.value.length,field.value.length);
  if(!document.execCommand('insertText',false,block)){
    field.setRangeText(block,field.value.length,field.value.length,'end');
    field.dispatchEvent(new Event('input',{bubbles:true}));
  }
  const page=field.closest('.journal-page-scroll');
  page.scrollTop=page.scrollHeight;
}
function insertCompletedTasks() {
  if(!journalCompleted.length){notify('Nothing completed on this date.');return;}
  const field=$('journal-field-'+journalEditingId);
  if(!field)return;
  const heading=fmt(state.date,{weekday:'short',month:'short',day:'numeric'});
  const block=(field.value?'\n\n':'')+'Completed on '+heading+'\n'+journalCompleted.map(task=>'- '+task.title).join('\n');
  if(field.value.length+block.length>MAX_JOURNAL_BODY){
    field.closest('.journal-card').querySelector('.journal-limit').hidden=false;
    notify('The completed tasks would exceed the entry limit.');
    return;
  }
  appendWriting(journalEditingId,block);
}

async function changeJournalTrash(id,action) {
  if(action==='journal-delete'){
    if(!await journal.flush(id))throw new Error('Save or discard this entry’s draft before moving it to Trash.');
  }
  const saved=data.journal.get(id);
  if(!saved)return;
  if(action==='journal-purge'){
    const {title,details}=trashIdentity(saved);
    if(saved.deleted&&confirm('Permanently delete “'+title+'”?\n'+details+'\n\nThis removes the entry from every book and cannot be undone.')){
      const files=mediaFileIds(saved).filter(file=>!assetUsed(file,'',id));
      const booksToUpdate=[];
      for(const book of data.book.values())if(Object.hasOwn(book.entries||{},id)){
        const entries={...book.entries};
        delete entries[id];
        booksToUpdate.push(put('book',{...book,entries}));
      }
      await commit(booksToUpdate,[remove('journal',id),...files.map(file=>remove('attachment',file))]);
      notify('Journal entry permanently deleted');
    }
    return;
  }
  const deleting=action==='journal-delete';
  if(Boolean(saved.deleted)===deleting)return;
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

const imageTypes=new Set(['image/png','image/jpeg','image/webp']);
const attachmentLabel=id=>data.attachment.get(id)?.name;
const previewImage=asset=>asset&&imageTypes.has(asset.mime)&&canPreviewImage(asset.mime,asset.content)
  ?'data:'+asset.mime+';base64,'+asset.content:null;
function previewAudio(asset){
  if(asset.mime!=='audio/webm')return false;
  if(isStream(asset))return true;
  try{checkedAttachment(asset);return true;}catch{return false;}
}
function observeJournalMedia(root){
  for(const target of root.querySelectorAll('[data-photo]:not([data-attempted]),[data-pdf]:not([data-attempted])'))journalMediaObserver?.observe(target);
}
const journalMediaObserver=typeof IntersectionObserver==='function'?new IntersectionObserver(records=>{
  for(const {target,isIntersecting} of records){
    if(!isIntersecting){
      if(target.dataset.attempted){
        delete target.dataset.attempted;
        const preview=target.querySelector('img');
        if(preview){preview.hidden=true;preview.removeAttribute('src');}
      }
      continue;
    }
    if(target.dataset.attempted)continue;
    target.dataset.attempted='true';
    if(target.dataset.pdf){
      void native('pdfPage',{id:target.dataset.pdf,page:0,edge:320}).then(result=>{
        if(!target.isConnected||!target.dataset.attempted)return;
        const img=target.querySelector('img');img.src='data:image/jpeg;base64,'+result.image;img.hidden=false;
        target.querySelector('span').textContent='PDF · '+result.pages+(result.pages===1?' page':' pages');
      }).catch(()=>{});
      continue;
    }
    void journalReadAsset(target.dataset.photo,target.closest('[data-entry]')?.dataset.entry,320).then(asset=>{
      const src=previewImage(asset);
      const photo=target.querySelector('img');
      if(src&&target.isConnected&&target.dataset.attempted&&photo){photo.src=src;photo.hidden=false;}
    }).catch(()=>{});
  }
},{rootMargin:'120px 0px'}):null;

function refreshJournalMarkup(node,markup) {
  if(node.journalMarkup!==markup){
    for(const photo of node.querySelectorAll('[data-photo],[data-pdf]'))journalMediaObserver?.unobserve(photo);
    node.journalMarkup=markup;
    node.innerHTML=markup;
  }
  observeJournalMedia(node);
}

function alignJournalToolbar() {
  if(!journalEditingId||!window.visualViewport)return;
  const viewport=window.visualViewport;
  // A software keyboard can pan the visible area inside the layout viewport.
  // Leave pinch zoom under the reader's control.
  const offset=viewport.scale===1?Math.max(0,viewport.offsetTop):0;
  $('journal-pane').style.setProperty('--journal-visible-top',offset+'px');
  if(viewport.scale===1)$('workspace').style.setProperty('--journal-visible-height',Math.round(viewport.height)+'px');
  else $('workspace').style.removeProperty('--journal-visible-height');
}
window.visualViewport?.addEventListener('resize',alignJournalToolbar);
window.visualViewport?.addEventListener('scroll',alignJournalToolbar);

function renderJournalView(all) {
  // A local removal or sync can detach the open page. Keep any active draft.
  if(bookReader()&&!journalEditingId&&!Object.hasOwn(data.book.get(books.bookId)?.entries||{},journalEntryId))enterBooks();
  const inBooks=journalView==='books';
  if(journalView==='day'||inBooks)$('journal-filters').hidden=true;
  $('journal-pane').querySelector('.journal-toolbar').hidden=inBooks;
  $('journal-brief').hidden=preferences().home!=='journal'||journalView!=='timeline';
  $('journal-pane').setAttribute('aria-labelledby',inBooks||bookReader()&&books.nav.wide?'journal-books-heading':'journal-heading');
  $('journal-day').hidden=journalView!=='day';
  $('journal-library').hidden=journalView==='day'||inBooks;
  for(const button of document.querySelectorAll('.journal-toolbar [data-action=journal-view]')){
    button.setAttribute('aria-pressed',String(button.dataset.id===journalView));
  }
  if(journalView==='day')renderJournal(all);
  else if(!inBooks)renderJournalLibrary();
  const entryOpen=journalView==='day'&&Boolean(journalEntryId), writing=entryOpen&&journalEditingId===journalEntryId;
  for(const button of document.querySelectorAll('.journal-reader-actions [data-action]:not(#journal-back)')){
    button.hidden=!entryOpen||writing;
    button.dataset.id=journalEntryId;
  }
  $('journal-pane').classList.toggle('editing-entry',entryOpen);
  $('journal-pane').classList.toggle('writing-entry',writing);
  if(writing)alignJournalToolbar();
  $('journal-pane').classList.toggle('browsing-library',journalView!=='day');
  if(inBooks||bookReader()){
    if(bookReader()&&!writing)books.remember(journalEntryId);
    books.render(journalEntryId,writing);
  }else books.nav.hide();
  const back=$('journal-back');
  back.hidden=inBooks?Boolean(books.bookId):writing||(!entryOpen&&(journalView!=='day'||!journalReturn));
  const backLabel=inBooks?'Back to Journal':entryOpen&&(journalEntrySource||journalReturn)?.taskOrigin?'Back to task':entryOpen&&(journalEntrySource||journalReturn)?.resultsPage?
    ((journalEntrySource||journalReturn).resultsPage.activity?'Back to activity':(journalEntrySource||journalReturn).resultsPage.brief?'Back to brief':'Back to search'):entryOpen&&journalEntrySource?'Back to '+({day:'day',timeline:'timeline',books:books.bookId?'contents':'Books'}[journalEntrySource.view]):
    journalReturn?.review?'Back to review':journalReturn&&journalReturn.scope==='all'&&journalReturn.mode!=='day'?'Back to calendar':'Back';
  if(!back.hidden&&back.textContent!==backLabel)back.innerHTML=icon('chevron-left')+escape(backLabel);
  syncBackNavigation();
}

function renderJournalLibrary() {
  const onDay=now(), gallery=libraryGallery, tags=new Map();
  const entries=journal.search('','','',Infinity);
  for(const entry of entries)for(const tag of entry.tags||[])tags.set(journalKey(tag),tag);
  if(libraryTag&&!tags.has(libraryTag))tags.set(libraryTag,libraryTag);
  const tagOptions=[...tags].sort((a,b)=>a[1].localeCompare(b[1])).map(([key,label])=>
    '<option value="'+escape(key)+'"'+selected(libraryTag,key)+'>'+escape(label)+'</option>').join('');
  refreshJournalMarkup($('journal-filters'),'<div class="journal-library-tools"><div class="segmented" aria-label="Filter entries">'+
    [['all','All'],['memories','On this day']].map(([id,label])=>'<button type="button" data-action="journal-filter" data-id="'+
      id+'" aria-pressed="'+(libraryMode===id)+'">'+label+'</button>').join('')+'</div>'+
    (installedApp||data.attachment.size?'<button type="button" class="quiet" data-action="journal-gallery" aria-pressed="'+gallery+'">'+(gallery?icon('check'):'')+' Attachment gallery</button>':'')+
    (tags.size?'<label class="journal-tag-filter"><span class="sr-only">Filter journal by tag</span><select id="journal-tag-filter">'+
    '<option value="">All tags</option>'+tagOptions+'</select></label>':'')+'</div>');
  const activeFilters=[gallery?'Attachment gallery':'',libraryMode==='memories'?'On this day':'',tags.get(libraryTag)||''].filter(Boolean);
  const active=$('journal-active-filters');
  active.hidden=!activeFilters.length;
  if(activeFilters.length)refreshJournalMarkup(active,'<span>'+escape(activeFilters.join(' · '))+'</span><button class="quiet" data-action="journal-clear-filters">Clear filters</button>');
  const rows=[];
  let seen=0;
  const matched=entries.filter(entry=>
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
    let day='';
    for(const entry of matched.slice(0,libraryLimit)){
      if(entry.day!==day){
        day=entry.day;
        const label=fmt(day,{weekday:'long',month:'long',day:'numeric',...(day.slice(0,4)===onDay.slice(0,4)?{}:{year:'numeric'})});
        rows.push('<h2 class="journal-date-heading"><button type="button" data-action="journal-month" data-id="'+escape(day)+'" aria-label="Open '+escape(longDate(day))+' in Calendar">'+
          '<time datetime="'+escape(day)+'">'+escape(label)+'</time>'+icon('chevron-right')+'</button></h2>');
      }
      const excerpt=mediaText(entry,attachmentLabel).trim();
      rows.push('<article class="journal-timeline-row">'+
        '<button type="button" class="journal-timeline-entry" data-action="journal-view-entry" data-id="'+escape(entry.id)+'">'+
        '<span class="journal-row-heading"><strong dir="auto">'+escape(entry.title||journalKind(entry))+'</strong><time>'+escape(recordClock(entry))+'</time></span>'+
        (excerpt?'<span class="journal-preview" dir="auto">'+escape(previewSlice(excerpt,0,240)+(excerpt.length>240?'…':''))+'</span>':'')+
        (entry.attachments?.length?'<span class="journal-timeline-meta">'+entry.attachments.length+' attached</span>':'')+
        '</button></article>');
    }
    seen=matched.length;
  }
  $('journal-filters').hidden=!entries.length;
  const empty=!entries.length&&!gallery?'Your first entry will appear here.':libraryMode==='memories'?'No memories for this date in earlier years.':gallery?'No saved attachments in this view.':'No entries in this view.';
  refreshJournalMarkup($('journal-library-rows'),(rows.length?'<div class="'+(gallery?'journal-gallery':'journal-timeline')+'">'+rows.join('')+'</div>':
    '<p class="group-empty">'+escape(empty)+'</p>')+(seen>libraryLimit?'<button type="button" class="outline" data-action="journal-library-more">Show more</button>':''));
}

function journalPlacement(key,entry){
  const file=journalFileInfo(key,entry.id);
  return file?journalFileTile(file,entry):'<span class="journal-file-missing" role="status">Waiting for attachment</span>';
}
function journalMediaHtml(entry,current){
  const files=new Set(entry.attachments), remaining=new Set(files);
  const body=mediaParts(entry.body,entry.attachments).map(part=>{
    if(!part.id)return part.text?journalBodyHtml(part.text,entry.formatted):'';
    return remaining.delete(part.id)?journalPlacement(part.id,entry):'';
  }).join('');
  const tiles=[...remaining].map(id=>journalPlacement(id,entry)).join('');
  const saved=new Set(current.attachments);
  function changes(label,from,to){
    const names=[...from].filter(id=>!to.has(id)).map(id=>attachmentLabel(id)||'Unavailable file');
    return names.length?'<p class="hint">'+label+' '+escape(names.join(', '))+'</p>':'';
  }
  return (body||tiles?body+tiles:'<p class="hint">Empty body</p>')+
    changes('Restoring adds',files,saved)+changes('Restoring removes',saved,files);
}
function journalFileTile(file,entry) {
  const photo=imageTypes.has(file.mime), type=photo?'Photo':file.mime==='audio/webm'?'Voice note':file.mime==='application/pdf'?'PDF':'File';
  if(!installedApp)return '<span class="journal-file-name">'+escape(file.name)+'</span>';
  return '<button type="button" class="journal-file-tile" data-action="journal-file" data-id="'+escape(file.id)+'" data-entry="'+escape(entry.id)+'">'+
    (photo?'<div class="journal-photo" data-photo="'+escape(file.id)+'"><span aria-hidden="true">Photo</span><img alt="" hidden decoding="async"></div>':
      type==='PDF'?'<div class="journal-photo pdf-cover" data-pdf="'+escape(file.id)+'"><span>PDF</span><img alt="" hidden decoding="async"></div>':'<span class="journal-file-type">'+type+'</span>')+
    '<span class="journal-file-name">'+escape(file.name)+'</span></button>';
}

function updateJournalDetails(card,entry) {
  const field=card.querySelector('.journal-text'), output=card.querySelector('.journal-reading');
  const editing=journalEditingId===entry.id;
  output.hidden=editing;field.hidden=!editing;
  card.querySelector('.journal-title-field').hidden=!editing;
  card.querySelector('.journal-editor-tools').hidden=!editing;
  card.querySelector('[data-action=journal-history]').hidden=!data.journal.has(entry.id)||editing&&!entry.history?.length;
  const insert=card.querySelector('[data-action=journal-add-file]');if(insert)insert.hidden=!editing;
  const parts=mediaParts(entry.body,entry.attachments),placed=new Set(parts.filter(p=>p.id).map(p=>p.id));
  const getTile=key=>journalPlacement(key,entry);
  showMediaEditor(card,entry,editing,getTile,observeJournalMedia,journalInput,parts);
  if(!output.hidden){
    card.querySelector('.journal-read-title').textContent=entry.title||'';
    refreshJournalMarkup(output,parts.map(p=>p.id?getTile(p.id):p.text?journalBodyHtml(p.text,entry.formatted):'').join(''));
  }
  const metadata=card.querySelector('.journal-entry-metadata');
  const tags=entry.tags||[];
  metadata.hidden=!tags.length;
  refreshJournalMarkup(metadata,tags.length?'<div class="journal-entry-tags"><span>Tags</span>'+tags.map(tag=>editing?
    '<span>'+escape(journalHashtag(tag))+'</span>':'<button class="quiet" data-action="journal-tag" data-id="'+escape(tag)+'" aria-label="Show entries tagged '+escape(tag)+'">'+escape(journalHashtag(tag))+'</button>').join('')+'</div>':'');
  const media=card.querySelector('.journal-entry-media');
  const tiles=(entry.attachments||[]).filter(key=>!placed.has(key));
  media.hidden=!tiles.length;
  refreshJournalMarkup(media,tiles.map(getTile).join(''));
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

function applyJournalFormat(id,style) {
  const field=$('journal-field-'+id), card=field?.closest('.journal-card');
  if(!card||journalEditingId!==id||!journalFormats.some(item=>item[0]===style))return;
  const {body,caret}=formatWriting(field,paragraph=>formatSelection(paragraph,style));
  if(body.length>MAX_JOURNAL_BODY)throw new Error('The formatted text exceeds 40,000 characters.');
  if(!journal.input(id,body,journal.title(id),true))return;
  field.value=body;updateJournalDetails(card,journal.editing(id));field.setSelectionRange(caret,caret);focusMediaCaret(field);
  card.querySelector('.journal-limit').hidden=body.length<MAX_JOURNAL_BODY;
}

function openJournalDetails(id) {
  const entry=journal.editing(id);
  if(!entry||entry.deleted||journalEditingId!==id)return;
  dialog(sheetHeader('Entry tags')+'<form id="journal-details-form" data-id="'+escape(id)+'">'+
    '<label>Tags<input spellcheck="false" autocorrect="off" autocapitalize="none" id="journal-tags" name="tags" maxlength="420" placeholder="Work, travel" value="'+escape((entry.tags||[]).join(', '))+'"></label>'+
    '<p class="hint">Separate up to 12 tags with commas. Tap a saved tag to see matching entries.</p>'+
    formError()+formActions('Apply tags')+'</form>','journal-tags');
}

function journalFileInfo(id,entryId) {
  return data.attachment.get(id)||journal.pending.get(entryId)?.stagedFiles?.find(file=>file.id===id);
}

async function journalReadAsset(id,entryId=journalEntryId,edge=1600) {
  const file=journalFileInfo(id,entryId);
  if(!file)return null;
  const draft=!data.attachment.has(id);
  if(isStream(file)){
    if(!file.mime.startsWith('image/'))return file;
    const content=await native('imagePreview',{id,draft,edge}).catch(()=>null);
    return content?{id,name:file.name,mime:'image/jpeg',content}:file;
  }
  if(!draft)return native('asset',{id});
  const content=await native('draftFileRead',{id});
  return content?{...file,content}:null;
}

function changeJournalMetadata(id,key,values,files) {
  if(journalEditingId!==id||!journal.setMetadata(id,key,values,files))throw new Error('Reopen the entry to edit it.');
  render();
}

function journalFileSheet(id) {
  if(!installedApp||journalEditingId!==id)return;
  const entry=journal.editing(id);
  if(!entry||entry.deleted)return;
  dialog(sheetHeader('Insert into entry')+'<section id="journal-file-controls" data-entry="'+escape(id)+'">'+
    '<div class="journal-actions"><button type="button" class="quiet" data-action="journal-pick-file" data-id="'+escape(id)+'">'+icon('file')+'Choose file</button>'+
    '<button type="button" class="quiet" data-action="journal-pick-photo" data-id="'+escape(id)+'">'+icon('photo')+'Choose photo</button>'+
    (!isIOS?'<button type="button" class="quiet" data-action="journal-capture-photo" data-id="'+escape(id)+'">'+icon('camera')+'Take photo</button>'+
    '<button type="button" class="quiet" data-action="journal-record-audio" data-id="'+escape(id)+'">'+icon('mic')+'Record audio</button>':'')+'</div>'+
    formError()+
    ((entry.attachments||[]).length?'<div class="journal-entry-media">'+entry.attachments.map(key=>journalFileInfo(key,id))
      .filter(Boolean).map(file=>'<div>'+journalFileTile(file,entry)+((imageTypes.has(file.mime)||file.mime==='application/pdf')?'<button type="button" class="quiet" data-action="journal-place-file" data-id="'+escape(file.id)+'" data-entry="'+escape(id)+'">Place at cursor</button>':'')+'</div>').join('')+'</div>':'')+'</section>','sheet-title');
  observeJournalMedia($('journal-file-controls'));
}

function placeJournalFile(entryId,fileId){
  const field=$('journal-field-'+entryId),body=journal.text(entryId);
  const base=body.split('\n').filter(line=>line!==mediaToken(fileId)).join('\n');
  const prefix=body.slice(0,field.selectionStart).split('\n').filter(line=>line!==mediaToken(fileId)).join('\n');
  const next=insertMedia(base,fileId,Math.min(prefix.length,base.length));
  if(!journal.input(entryId,next))throw Error('There is no space left in this entry for an inline attachment.');
  render();
  selectAfterFile(entryId,fileId);
}
function selectAfterFile(entryId,fileId){
  const field=$('journal-field-'+entryId),token=mediaToken(fileId);
  const end=field.value.indexOf(token)+token.length+1;
  field.setSelectionRange(end,end);
}
async function addJournalAsset(id,asset,isCurrent,photo=false) {
  if(!isCurrent()){
    if(asset.staged)await native('draftFileRemove',{id:asset.id});
    return;
  }
  const file=await stageAttachment(asset,native,photo);
  const current=journal.editing(id), ids=current?.attachments||[];
  if(!current||journalEditingId!==id||!isCurrent()){
    await native('draftFileRemove',{id:file.id});
    if(!isCurrent())return;
    throw new Error('Reopen the entry and check its attachments.');
  }
  const offset=$('journal-field-'+id)?.selectionStart??current.body.length;
  const body=(imageTypes.has(file.mime)||file.mime==='application/pdf')?insertMedia(current.body,file.id,offset):current.body;
  const inline=body!==current.body&&body.length<=MAX_JOURNAL_BODY;
  if(inline)journal.input(id,body);
  changeJournalMetadata(id,'attachments',[...ids,file.id],[...(journal.pending.get(id)?.stagedFiles||[]),file]);
  if(inline)selectAfterFile(id,file.id);
  const recoverable=await checkpointJournalDrafts()||await draftWrites;
  if(isCurrent())notify(recoverable?'File added to draft':'Draft recovery is unavailable. Save this entry before closing Kritado.');
}

function assetUsed(id, skipTask='', skipEntry='') {
  return tasks().some(task=>task.id!==skipTask&&task.attachments?.includes(id))||
    [...data.journal.values()].some(entry=>entry.id!==skipEntry&&mediaFileIds(entry).includes(id));
}

async function openJournalAsset(id,entryId) {
  const entry=journal.editing(entryId);
  if(!entry||!mediaFileIds(entry).includes(id))throw Error('This file is unavailable in this entry.');
  const file=journalFileInfo(id,entryId);
  const viewer={file,entryId,editing:journalEditingId===entryId,saved:data.attachment.has(id),dialog,sheetHeader,escape,native};
  if(file?.mime==='application/pdf'){showJournalViewer({...viewer,pdfSessions:isAndroid||isIOS});return;}
  const asset=await journalReadAsset(id,entryId);
  if(!asset)throw new Error('The file could not be found.');
  const photo=previewImage(asset), audio=previewAudio(asset);
  if(photo){showJournalViewer({...viewer,photo});return;}
  dialog(sheetHeader(asset.name)+
    (audio?'<audio class="capture-media" id="journal-voice" controls></audio>':isStream(asset)?'<p class="hint">Save the original to open it in another app.</p>':'')+
    '<div class="form-actions">'+(journalEditingId===entryId?'<button type="button" class="quiet danger" data-action="journal-remove-file" data-id="'+escape(id)+
    '" data-entry="'+escape(entryId)+'">Remove attachment</button>':'')+(data.attachment.has(id)?'<button type="button" class="primary" data-action="attachment-save" data-id="'+
    escape(id)+'">Save file</button>':'')+'</div>','sheet-title');
  if(audio)stopVoice=attachVoicePlayer($('journal-voice'),asset,{native,draft:!viewer.saved});
}

function updateJournalCard(card,entry) {
  const editing=journalEditingId===entry.id;
  if(editing)entry=journal.editing(entry.id)||entry;
  const combined=preferences().home==='both';
  const writingTools=card.querySelector('.journal-writing-tools');
  writingTools.hidden=!editing;
  if(!editing)writingTools.open=false;
  card.querySelector('.journal-compose-tools').hidden=!editing;
  card.querySelector('[data-action=journal-link-task]').hidden=!combined;
  if(editing||!combined)card.querySelector('.journal-selection-task').hidden=true;
  const links=card.querySelector('.journal-linked');
  updateJournalDetails(card,entry);
  const ids=combined?entry.taskIds||[]:[];
  const markup=ids.length?'<span class="journal-linked-label">Linked tasks</span>'+ids.map(id=>{
    const task=data.task.get(id), label=task&&!task.deleted?task.title:task?'Task in Trash':'Task unavailable';
    return '<div class="journal-link-row">'+(!editing&&task&&!task.deleted?
      '<button type="button" class="quiet journal-link-title" data-action="task" data-id="'+escape(id)+'">'+
        (task.completed?icon('check'):'')+escape(label)+(task.completed?'<small>Completed</small>':'')+'</button>':
      '<span>'+escape(label)+'</span>')+(editing?
      '<button type="button" class="icon" data-action="journal-unlink" data-id="'+escape(entry.id)+'" data-task="'+escape(id)+
      '" aria-label="Unlink '+escape(label)+'">'+icon('x')+'</button>':'')+'</div>';
  }).join(''):'';
  links.hidden=!markup;
  refreshJournalMarkup(links,markup);
}

function taskReturnPoint(form){
  return form?{id:form.dataset.id,resultsPage:form.resultsPage,scroll:$('sheet').scrollTop}:null;
}
function returnToTask(origin){
  if(!origin||!data.task.has(origin.id))return false;
  openTask(origin.id,true,null,origin.resultsPage);
  $('sheet').scrollTop=origin.scroll;
  return true;
}
function taskJournal(t){
  const enabled=preferences().home==='both';
  const refs=enabled?journal.references(t.id):[];
  const focus=scopedActive(t)?'<button type="button" class="quiet" data-action="start-task-focus" data-id="'+escape(t.id)+'">'+icon('calendar-clock')+'Focus</button>':'';
  const write=enabled&&!t.deleted?'<button type="button" class="quiet" data-action="journal-task-note" data-id="'+escape(t.id)+'">'+icon('pen-line')+'Write update</button>':'';
  if(!focus&&!write&&!refs.length)return '';
  return '<div class="task-journal"><div class="task-context">'+focus+write+'</div>'+
    refs.map(entry=>'<button type="button" class="quiet task-source" data-action="journal-view-entry" data-id="'+escape(entry.id)+'">'+
      icon('notebook-pen')+'<span>'+escape(entry.title||journalKind(entry))+
      '<small>'+(state.scope==='journal'&&journalEntryId===entry.id?'Return to open entry':escape(showDate(entry.day)+' · '+recordClock(entry)))+
      '</small></span>'+icon('chevron-right')+'</button>').join('')+'</div>';
}

function journalSource(id) {
  const saved=data.journal.get(id);
  if(!saved||saved.deleted)throw new Error('This journal entry is unavailable.');
  return saved;
}

function showJournalTagWidget(active,choice=active) {
  const tags=new Map();
  for(const entry of data.journal.values()){
    if(!entry.deleted&&!entry.bookOnly)for(const label of entry.tags||[])tags.set(journalKey(label),label);
  }
  if(active)tags.set(journalKey(active),active);
  const options=[...tags.values()].sort((a,b)=>a.localeCompare(b));
  const tag=tags.get(journalKey(choice||libraryTag))||options[0]||'';
  const rows=tag?journal.search('','','',3,entry=>entry.tags?.some(label=>journalKey(label)===journalKey(tag))):[];
  const enabled=Boolean(active&&journalKey(active)===journalKey(tag));
  dialog(sheetHeader('Journal tag widget')+
    (tag?'<label>Journal tag<select id="widget-journal-tag">'+options.map(label=>'<option'+selected(label,tag)+'>'+escape(label)+'</option>').join('')+
      '</select></label><p class="hint">Up to three recent dates and titles appear on your '+(isWindows?'desktop':'Home Screen')+
      '. Future entries with this tag appear automatically. All tag widgets on this device show the same tag.</p>'+
      (rows.length?'<ul aria-label="Widget preview">'+rows.map(row=>'<li>'+escape(row.day+(row.title?' · '+[...row.title.trim()].slice(0,64).join(''):''))+'</li>').join('')+'</ul>':'<p>No matching entries yet.</p>'):
      '<p>Add a tag to a journal entry to see a widget preview here.</p>')+
    (active?'<p>Currently shared on this device: <strong>'+escape(active)+'</strong>.</p>':'')+
    '<div class="journal-actions">'+(tag&&!enabled?'<button class="primary" data-action="journal-tag-enable" data-id="'+escape(tag)+'">'+
      (active?'Replace shared tag':'Allow this tag')+'</button>':'')+
    (enabled&&isAndroid?'<button class="quiet" data-action="journal-tag-add">Add widget to Home Screen</button>':'')+
    (active?'<button class="quiet" data-action="journal-tag-disable">Remove access</button>':'')+'</div>'+
    (enabled&&isIOS?'<p class="hint">In the Home Screen widget gallery, choose Kritado → Journal tag.</p>':'')+
    formError(),'sheet-title','journal-tag-widget');
  const picker=$('widget-journal-tag');
  if(picker)picker.onchange=()=>{showJournalTagWidget(active,picker.value);$('widget-journal-tag')?.focus();};
}

async function showStickyNote(id,enabled) {
  const style=await native('stickyStyle');
  const entry=journalSource(id),surface=isWindows?'desktop':'Home Screen';
  const label=isIOS?(enabled?'Remove from widget choices':'Make available to widgets'):
    isWindows?'Show on desktop':'Add to Home Screen';
  dialog(sheetHeader('Sticky note')+
    '<p class="plan-title">'+escape(entry.title||longDate(entry.day))+'</p>'+
    '<p>'+(enabled?'Add Kritado’s Sticky note from the widget gallery. Edit the widget to choose this entry.':
      isAndroid?'Your Home Screen will show '+(style.titleOnly?'only the title or date.':'the title or date and a short excerpt.')+
        ' Change this in Settings → Widgets → Sticky note appearance.':
      'Your '+surface+' will show the title and, unless hidden, an excerpt.')+'</p>'+
    (enabled||isAndroid?'':feedback.stickyControls(style))+
    '<div class="journal-actions"><button type="button" class="'+(enabled?'quiet':'primary')+'" data-action="journal-pin" data-id="'+
    escape(id)+'" data-enable="'+String(!enabled)+'">'+label+'</button></div>'+formError(),'sheet-title');
}

async function updateJournalEntry(id, write) {
  if(journalEditingId===id&&!await journal.flush(id))throw new Error('Save your journal changes before continuing.');
  await journal.enqueue(()=>write(journalSource(id)));
}

function journalSearchFields() {
  const mediaChoices=installedApp||data.attachment.size?'<option value="photo">Photo</option><option value="pdf">PDF</option><option value="recording">Voice recording</option>':'';
  return '<form id="journal-search-form" role="search"><label><span class="sr-only">Search journal entries</span><input spellcheck="false" autocorrect="off" autocapitalize="none" type="search" placeholder="Titles, text or tags" id="journal-query" name="query" maxlength="200" autocomplete="off"></label>'+
    '<h3 class="both-heading">Journal</h3><details id="journal-search-filters"><summary>Filters<span id="journal-filter-count"></span></summary><div class="search-filter-fields">'+
    '<div class="form-grid"><label>From<input type="date" name="from"></label><label>Through<input type="date" name="to"></label></div>'+
    '<label>Contains<select name="content"><option value="">Any content</option>'+mediaChoices+'<option value="link">Web link</option></select></label>'+
    '<button class="quiet clear-search" type="button" data-action="clear-search-filters" hidden>Clear filters</button></div></details>'+
    '</form><div class="search-matches"><p class="hint" id="journal-search-count" role="status"></p><div id="journal-search-results" class="journal-results"></div></div>';
}

function renderJournalSearch(showMore=false) {
  const form=$('journal-search-form');
  if(!form||!$('sheet').open||form.parentElement.hidden)return;
  const {query,from,to,content}=form.elements;
  const active=[from.value&&'From '+showDate(from.value),to.value&&'Through '+showDate(to.value),
    content.value&&content.selectedOptions[0].textContent].filter(Boolean);
  $('journal-filter-count').textContent=active.join(' · ');
  form.querySelector('.clear-search').hidden=!active.length;
  const tag=journalKey($('search-tag')?.dataset.id||'');
  const both=searchBoth();
  const filter=JSON.stringify([query.value,from.value,to.value,content.value,tag,both]);
  if(filter!==form.journalFilter){
    form.journalFilter=filter;
    form.journalLimit=both?4:60;
  }
  const previous=form.journalLimit;
  if(showMore)form.journalLimit+=60;
  const limit=form.journalLimit;
  const invalid=from.value&&to.value&&from.value>to.value;
  const hits=invalid||both&&!tag&&!query.value.trim()?[]:journal.search(query.value,from.value,to.value,limit+1,entry=>{
    if(tag&&!entry.tags?.some(value=>journalKey(value)===tag))return false;
    if(!content.value)return true;
    if(content.value==='link')return webLinks(entry.body,1).size>0;
    return (entry.attachments||[]).some(id=>{
      const mime=data.attachment.get(id)?.mime;
      if(content.value==='pdf')return mime==='application/pdf';
      return content.value==='photo'?imageTypes.has(mime):mime==='audio/webm';
    });
  });
  $('journal-search-count').textContent=invalid?'Choose an end date on or after the start date.':
    hits.length>limit?'Showing the first '+limit+' entries':hits.length===1?'1 entry':hits.length+' entries';
  const previews=preferences().journalPreviews;
  const results=$('journal-search-results');
  const rows=hits.slice(0,limit).map(entry=>{
    const excerpt=previews?journalExcerpt(mediaText(entry,attachmentLabel),query.value):'';
    return '<button type="button" class="journal-result" data-action="journal-view-entry" data-id="'+escape(entry.id)+'">'+
      '<strong>'+escape(entry.title||longDate(entry.day))+'</strong><small>'+escape((entry.title?showDate(entry.day)+' · ':'')+journalKind(entry)+' · '+recordClock(entry,true))+
      '</small>'+(excerpt?'<span class="journal-preview">'+escape(excerpt)+'</span>':'')+'</button>';
  }).join('');
  refreshJournalMarkup(results,rows+(!invalid&&!hits.length&&query.value.trim()?searchElsewhere('tasks'):'')+(hits.length>limit?'<button type="button" class="quiet" data-action="journal-search-more">Show more entries</button>':''));
  if(showMore)results.children[previous]?.focus({preventScroll:true});
}

function journalExcerpt(value,query) {
  const body=value.trim().replace(/\s+/g,' ');
  const start=Math.max(0,body.toLowerCase().indexOf(query.trim().toLowerCase())-24);
  return (start?'…':'')+previewSlice(body,start,start+120)+(body.length>start+120?'…':'');
}

function openJournalExport() {
  dialog(sheetHeader('Export journal')+
    '<form id="journal-export-form"><div class="form-grid"><label>From<input type="date" name="from" required value="'+
    escape(state.date)+'"></label><label>Through<input type="date" name="to" required value="'+escape(state.date)+'"></label></div>'+
    '<label>File format<select name="format"><option value="txt">Plain text (.txt)</option><option value="md">Markdown (.md)</option><option value="html">Web page (.html)</option></select></label>'+
    '<label class="check-label" hidden><input type="checkbox" name="photos"> Embed attached photos</label>'+
    '<label class="check-label"><input type="checkbox" name="logNotes"> Include dated task notes</label>'+
    '<p class="hint">Anyone with this file can read it. For a restorable copy, open Settings and save a protected or readable workspace backup.</p>'+
    formError()+formActions('Save export')+'</form>','sheet-title');
}

async function exportJournal(form) {
  const {from,to,format,logNotes,photos}=form.elements;
  if(!validDay(from.value)||!validDay(to.value)||from.value>to.value)throw new Error('Choose a valid date range.');
  const start=from.value, end=to.value, ext=['md','html'].includes(format.value)?format.value:'txt';
  const includeNotes=logNotes.checked, includePhotos=ext==='html'&&photos.checked;
  await journal.queue;
  const entries=journal.search('',start,end,Infinity,entry=>includeNotes||entry.type!=='taskNote').reverse();
  if(!entries.length)throw new Error('No entries in this date range.');
  const sources=new Map();
  if(includePhotos){
    const ids=new Set(entries.flatMap(entry=>entry.attachments||[]));
    for(const id of ids)if(imageTypes.has(data.attachment.get(id)?.mime)){
      const src=previewImage(await journalReadAsset(id));
      if(!src)throw Error('A photo could not be rendered. Save a full backup to keep all originals.');
      sources.set(id,src);
    }
  }
  const text=ext==='html'?journalHtml(entries,journalKind,attachmentLabel,id=>sources.get(id)):
    journalText(entries.map(entry=>({...entry,body:mediaText(entry,attachmentLabel)})),ext==='md',journalKind,entry=>journalDetailsText(entry,attachmentLabel));
  if(await native('export',{name:'kritado-journal-'+start+'-to-'+end+'.'+ext,text})){
    if(currentSheet(form))closeSheet();
    notify('Journal export saved');
  }
}

function journalPdfOptions(id) {
  const entry=journalSource(id);
  dialog(sheetHeader('Print / PDF',entry.title||journalKind(entry))+
    '<p>Share the saved title, date and full entry text. Tags, files and attachment names stay out of the shared PDF.</p>'+
    '<p class="hint">Print includes tags and attachment names, without a footer.</p>'+
    '<div class="form-actions"><button class="outline" type="button" data-action="journal-print" data-id="'+escape(id)+'">Print</button>'+
    (isWindows?'<button class="outline" type="button" data-action="journal-save-pdf" data-id="'+escape(id)+'">Save PDF</button>':'')+
    '<button class="primary" type="button" data-action="journal-share-pdf" data-id="'+escape(id)+'">Share PDF</button></div>'+formError(),'sheet-title');
}

async function printJournal(id,action='print') {
  await journal.queue;
  const entry=journalSource(id);
  const html=action==='print'?journalArticle(entry,journalKind(entry),attachmentLabel):sharedJournalArticle(entry);
  await outputDocument(action,html,true);
}

function recordStamp(label,record){
  if(!record.created)return '';
  const original=recordedAt(record);
  const date=record.createdZone?original.slice(0,10):dayKey(new Date(record.created));
  const display=fmt(date,{month:'short',day:'numeric',year:'numeric'})+' · '+recordClock(record,true);
  return '<p class="hint record-stamp">'+label+' <time datetime="'+new Date(record.created).toISOString()+'" title="'+escape(original)+'">'+escape(display)+'</time></p>';
}
function inBook(id) {
  return [...data.book.values()].some(book=>Object.hasOwn(book.entries||{},id));
}
async function openJournalEntryMenu(id,selection) {
  await journal.queue;
  const entry=journalSource(id);
  const sharing=entry.bookOnly?[]:newlyReadableChapters(data,[put('journal',{...entry,bookOnly:true})],bookGrants);
  const impact=listNotes.pinImpact([id],Boolean(entry.bookOnly));
  dialog(sheetHeader('Entry options',journalKind(entry))+'<form id="journal-date-form" data-id="'+escape(id)+'">'+
    '<div class="journal-actions"><details class="entry-date"><summary>'+icon('calendar-days')+'Change date</summary>'+
    '<div class="entry-date-controls"><label>Entry date<input type="date" name="day" required value="'+escape(entry.day)+'"></label>'+
    '<button type="submit" class="outline">Apply date</button></div>'+recordStamp('Recorded',entry)+'</details>'+
    '<button type="button" class="quiet" data-action="journal-history" data-id="'+escape(id)+'">'+icon('calendar-clock')+'Version history'+(entry.history?.length?' ('+entry.history.length+')':'')+'</button>'+
    '<button type="button" class="quiet" data-action="journal-save-template" data-id="'+escape(id)+'">'+icon('templates')+'Save as template</button></div>'+
    '<h3>Organize</h3><div class="journal-actions">'+
    '<button type="button" class="quiet" data-action="journal-add-to-book" data-id="'+escape(id)+'">'+icon('book-open')+'Add to book</button>'+
    (!entry.bookOnly&&preferences().home==='both'?'<button type="button" class="quiet" data-action="list-note-from-entry" data-id="'+escape(id)+'">'+icon('pin')+'Pin to list</button>':'')+
    (entry.bookOnly||inBook(id)?'<div class="book-visibility"><button type="button" class="quiet" data-action="journal-visibility" data-id="'+escape(id)+
      '" data-visibility="'+(entry.bookOnly?'journal':'books')+'">'+icon('notebook-pen')+(entry.bookOnly?'Show in journal':'Keep in books only')+'</button>'+
      '<p class="hint">'+(entry.bookOnly?'Return to the timeline on its original date.':'Hide from your timeline, calendar, search and widgets.')+
      (impact?' '+escape(impact):'')+
      (sharing.length?' This would let '+escape([...new Set(sharing.flatMap(b=>[...b.clients]))].join(', '))+' read this entry.':'')+'</p></div>':'')+
    (preferences().home==='both'?'<button type="button" class="quiet" data-action="journal-create-task" data-id="'+escape(id)+'" data-selection="'+escape(selection)+'">'+icon('plus')+'Create follow-up task</button>':'')+
    (preferences().home==='both'&&data.journal.has(id)?'<button type="button" class="quiet" data-action="journal-follow-ups" data-id="'+escape(id)+'" data-selection="'+escape(selection)+'">'+icon('list-checks')+'Create tasks from lines</button>':'')+
    '</div><h3>Share</h3><div class="journal-actions">'+
    '<button type="button" class="quiet" data-action="share-entry-copy" data-id="'+escape(id)+'" data-selection="'+escape(journalEditingId===id?'':selection)+'">'+icon('arrow-up-right')+'Share a copy</button>'+
    '<button type="button" class="quiet" data-action="'+(installedApp?'journal-pdf-options':'journal-print')+'" data-id="'+escape(id)+'">'+icon('file')+'Print / PDF</button>'+
    (installedApp&&!isMac&&!entry.bookOnly?'<button type="button" class="quiet" data-action="journal-sticky" data-id="'+escape(id)+'">'+icon('sticky-note')+'Sticky note</button>':'')+
    '</div><div class="journal-actions entry-trash">'+
    '<button type="button" class="quiet danger" data-action="journal-delete" data-id="'+escape(id)+'">'+icon('trash-2')+'Move to Trash</button></div>'+
    formError()+'</form>','sheet-title');
}

function openJournalHistory(id) {
  const entry=journalSource(id), versions=[entry,...(entry.history||[])];
  const snippet=document.createElement('div');
  const rows=versions.map((version,index)=>{
    const date=new Date(version.at||entry.updated||entry.created), title=version.title??entry.title;
    // A late edit to a diary page can leave every revision with the same opening.
    // Show the earlier wording near its first difference from the following save.
    const plain=v=>mediaText({...entry,...v},attachmentLabel);
    const body=plain(version), newer=index?plain(versions[index-1]):body;
    let difference=0;
    if(body!==newer)while(difference<Math.min(body.length,newer.length)&&body[difference]===newer[difference])difference++;
    let start=difference>85?difference-40:0;
    if(start){
      const boundary=body.lastIndexOf(' ',start);
      if(boundary>=start-18&&boundary>=0)start=boundary+1;
      else if(body.charCodeAt(start)>=0xdc00&&body.charCodeAt(start)<=0xdfff)start--;
    }
    const section=body.slice(start,start+250).trim();
    snippet.innerHTML=journalBodyHtml(section,version.formatted??entry.formatted);
    const excerpt=(start?'…':'')+journalExcerpt([...snippet.children].map(block=>block.textContent).join(' '),'');
    const description=index?(title?excerpt:''):[title,excerpt].filter(Boolean).join(' · ');
    const count=(version.attachments??entry.attachments)?.length;
    const fallback=count?count+(count===1?' attachment':' attachments'):'Empty entry';
    return '<details data-version="'+index+'"><summary><strong>'+escape(index?(title||excerpt||fallback):'Current saved version')+'</strong>'+
      '<time datetime="'+escape(date.toISOString())+'">'+escape(date.toLocaleString())+'</time>'+
      (description?'<span>'+escape(description)+'</span>':'')+'</summary>'+
      '<div class="journal-history-body journal-rich"></div>'+
      (index?'<button type="button" class="outline" data-restore-version="'+index+'">Restore this version</button>':'')+'</details>';
  });
  dialog(sheetHeader('Version history')+'<div class="journal-history">'+rows[0]+
    (rows.length>1?'<h3>Earlier versions</h3>'+rows.slice(1).join(''):
      '<p class="hint">No earlier versions yet. Saving a change keeps the previous version here.</p>')+'</div>'+formError());
  const host=$('sheet-content').querySelector('.journal-history');
  host.addEventListener('toggle',event=>{
    const row=event.target, preview=row.querySelector('.journal-history-body');
    if(!row.open||!preview||preview.hasChildNodes())return;
    const version=versions[Number(row.dataset.version)], title=version.title??entry.title;
    preview.innerHTML=(title?'<h4>'+escape(title)+'</h4>':'')+
      journalMediaHtml({...entry,...version},entry);
    observeJournalMedia(preview);
  },true);
  host.onclick=event=>{
    const button=event.target.closest('button[data-restore-version]');
    if(!button)return;
    const version=versions[Number(button.dataset.restoreVersion)], draft=journal.pending.get(id);
    if(!draft){restore(button,version);return;}
    dialog(sheetHeader('Restore this version?')+
      '<p>Restoring will discard your unsaved edits. The current saved version will stay in history.</p>'+formError()+
      '<div class="form-actions"><button type="button" class="outline" id="keep-journal-edit">Keep editing</button>'+
      '<button type="button" class="primary" id="confirm-journal-restore">Discard edits and restore</button></div>','keep-journal-edit');
    $('keep-journal-edit').onclick=()=>{
      journalEditingId=id;render();resumeWriting(id);
    };
    $('confirm-journal-restore').onclick=event=>restore(event.currentTarget,version,draft);
  };
  function restore(button,version,discard){
    void work(async()=>{
      await journal.enqueue(async()=>{
        if(!currentSheet(button))return;
        const current=journalSource(id);
        if(current!==entry||journal.pending.get(id)!==discard)
          throw new Error('This entry changed. Reopen version history to review the latest writing.');
        const next=withJournalRevision(current,version);
        if(next!==current)await journal.writeEntry(next);
        if(!currentSheet(button))return;
        if(discard)journal.discardDraft(id);
        journalEditingId='';render();
        sheetReturn=document.querySelector('[data-action=journal-entry-menu]');
        closeSheet();notify('Version restored. Your previous text is in history.');
      });
    });
  }
}

function openTaskNote(id) {
  const task=data.task.get(id);
  if(!task||task.deleted)return;
  const origin=taskReturnPoint($('task-form'));
  dialog(sheetHeader('Write update')+'<p class="plan-title">'+escape(task.title)+'</p>'+
    '<form id="journal-note-form" data-id="'+escape(id)+'"><label>Journal date<input type="date" name="day" required value="'+now()+
    '"></label><label>What happened?<textarea spellcheck="true" id="journal-note-text" name="body" rows="5" maxlength="'+MAX_JOURNAL_BODY+'" required></textarea></label>'+
    formError()+formActions('Save update')+'</form>','journal-note-text');
  $('journal-note-form').taskOrigin=origin;
}

function openJournalTaskComposer(id,title='',reviewTask='') {
  const task=data.task.get(reviewTask), onReview=Boolean(task&&reviewMode);
  const day=onReview?reviewPeriod().first:state.date, kind=reviewMode;
  if(!onReview&&!journal.text(id).trim()&&!data.journal.has(id))return;
  const source=data.journal.get(id);
  dialog(sheetHeader(source?'Create task':'Create follow-up')+'<form id="journal-task-form" data-id="'+escape(id)+'" data-task="'+escape(reviewTask)+
    '" data-new="'+crypto.randomUUID()+'" data-day="'+escape(day)+'" data-kind="'+escape(kind)+'">'+
    (source?'<p class="hint">Linked to '+escape((source.title||journalKind(source))+' · '+longDate(source.day))+'</p>':'')+
    '<label>Task title<input spellcheck="true" id="journal-task-title" name="title" required maxlength="500" value="'+escape(title)+'"></label>'+
    '<div class="form-grid"><label>List<select name="list">'+options(task?.listId||preferences().defaultList)+'</select></label>'+
    '<label>Plan for <span class="hint">(optional)</span><input type="date" name="planned"></label></div>'+
    '<p class="hint">This title can appear on task lists, widgets, and reminders. '+
      (source?.bookOnly?bookTaskHint:'Your journal stays linked inside Kritado.')+'</p>'+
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
      if(!entry)entry=makeJournal(day,{type:kind});
      await write(addJournalTask(entry,origin));
    });
  }
  if(currentSheet(form)){
    sheetReturn=id?$('journal-entries').querySelector('.journal-link-title[data-id="'+CSS.escape(taskId)+'"]'):$('journal-review-title');
    closeSheet();
  }
  notify(id?'Task created and linked':'Follow-up created');
}

const bookTaskHint='This book-only chapter links to the task. The task won’t link back.';
function openJournalTaskPicker(id) {
  if(preferences().home!=='both'||journalEditingId!==id||!journal.editing(id))return;
  dialog(sheetHeader('Link existing task')+'<form id="journal-link-form" data-id="'+escape(id)+'">'+
    (journal.editing(id).bookOnly?'<p class="hint">'+bookTaskHint+'</p>':'')+
    '<label>Find task<input spellcheck="false" autocorrect="off" autocapitalize="none" id="journal-task-query" type="search" name="query" autocomplete="off" maxlength="200"></label>'+
    '<p id="journal-task-picker-count" class="hint" role="status"></p><div id="journal-task-picker" class="journal-results"></div>'+
    formError()+'</form>','journal-task-query');
  renderJournalTaskPicker();
}

function renderJournalTaskPicker() {
  const form=$('journal-link-form');
  if(!form)return;
  const linked=new Set(journal.editing(form.dataset.id)?.taskIds||[]);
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

function closePeriodReview(){
  resetJournalReview();
  render();
  $('period-review').focus();
}

function weeklyHabits(all,first,last) {
  const today=now(), through=last<today?last:today;
  if(first>through)return '';
  const habits=new Map();
  for(const task of all){
    if(!task.habit||task.deleted||task.skipped)continue;
    const id=task.series||task.id;
    if(task.created&&creationDay(task)>through&&!task.completed)continue;
    const day=task.completed?completionDay(task):'';
    if(day>through)continue;
    if(!habits.has(id))habits.set(id,{name:task.title,days:new Set()});
    if(day)habits.get(id).days.add(day);
  }
  if(!habits.size)return '';
  return '<section class="review-habits"><h3>Habits</h3><ul class="detail-list">'+[...habits.values()].map(h=>{
    // The current day is still in progress. Past weeks end on their actual final day.
    let day=through===today&&!h.days.has(today)?shiftDay(today,-1):through, streak=0;
    while(h.days.has(day)){streak++;day=shiftDay(day,-1);}
    const days=[...h.days].filter(d=>d>=first).length;
    return '<li><strong>'+escape(h.name)+'</strong><span>'+days+' of 7 days · '+streak+'-day streak</span></li>';
  }).join('')+'</ul></section>';
}

function renderJournalReview(all=tasks().map(localPlan)) {
  const panel=$('journal-review'), toggle=$('period-review');
  panel.hidden=!reviewMode;
  toggle.setAttribute('aria-expanded',String(Boolean(reviewMode)));
  if(!reviewMode){if(panel.childElementCount)panel.replaceChildren();return;}
  const {first,last}=reviewPeriod();
  const layer=state.calendarLayer, journalOnly=layer==='journal', weekly=reviewMode==='weekly';
  const writing=layer!=='tasks'&&preferences().home!=='tasks';
  const planned=journalOnly?[]:all.filter(t=>scopedActive(t)&&t.planned>=first&&t.planned<=last&&!reviewDismissed.has(t.id))
    .sort((a,b)=>a.planned.localeCompare(b.planned)||planSort(a,b));
  const completed=weekly?all.filter(t=>{
    if(t.deleted||t.skipped||!t.completed)return false;
    const day=completionDay(t);
    return day>=first&&day<=last;
  }).sort((a,b)=>b.completed-a.completed):[];
  const minutes=completed.reduce((sum,t)=>sum+(t.focusMinutes||0),0);
  panel.innerHTML='<button type="button" class="quiet calendar-back" data-action="journal-close-review">Back to calendar</button>'+
    '<div class="journal-review-head"><div><h2 id="journal-review-title" tabindex="-1">'+
    (weekly?'Weekly review':'Daily brief')+'</h2><p class="hint">'+escape(first===last?longDate(first):showDate(first)+' – '+showDate(last))+
    '</p></div>'+(journalOnly?'':'<div class="journal-period" role="group" aria-label="Review period">'+[['daily','Day'],['weekly','Week']].map(([mode,label])=>
      '<button type="button" data-action="journal-review-mode" data-id="'+mode+'" aria-pressed="'+(reviewMode===mode)+'">'+label+'</button>').join('')+
    '</div>')+'</div>'+
    (weekly?'':planner.briefHtml(first,'all',layer))+
    (minutes?'<p class="hint">'+minutes+(minutes===1?' focus minute':' focus minutes')+' on completed tasks</p>':'')+
    (weekly?weeklyHabits(all,first,last):'')+
    (weekly||planned.length?'<div class="journal-review-content">'+
    (weekly?'<section><h3>Completed · '+completed.length+'</h3>'+
    (completed.length?completed.slice(0,reviewLimit).map(t=>'<button type="button" class="quiet journal-review-task" data-action="task" data-id="'+
      escape(t.id)+'">'+escape(t.title)+'</button>').join(''):'<p class="hint">Nothing completed in this period.</p>')+
    '</section>':'')+'<section><h3>Open plans · '+planned.length+'</h3>'+
    (planned.length?planned.slice(0,reviewLimit).map(t=>'<div class="journal-review-row"><button type="button" class="quiet journal-review-task" data-action="task" data-id="'+
      escape(t.id)+'">'+escape(t.title)+'</button>'+(weekly?'<small class="hint">'+escape(showDate(t.planned))+'</small>':
        t.due?'<small class="hint">Due '+escape(showDate(t.due)+(t.dueTime?' · '+formatClock(t.due,t.dueTime):''))+'</small>':'')+
      '<div class="journal-actions">'+
      '<button type="button" class="quiet" data-action="plan-task" data-id="'+escape(t.id)+'">Move plan</button>'+
      '<button type="button" class="quiet" data-action="journal-review-leave" data-id="'+escape(t.id)+'">Leave scheduled</button>'+
      (writing?'<button type="button" class="quiet" data-action="journal-review-follow-up" data-id="'+escape(t.id)+'">Create follow-up</button>':'')+
      '</div></div>').join(''):'<p class="hint">No open plans to review.</p>')+'</section></div>':'')+
    (Math.max(completed.length,planned.length)>reviewLimit?'<button type="button" class="quiet" data-action="journal-review-more">Show more</button>':'')+
    (writing?'<div class="journal-actions"><button type="button" class="quiet journal-write-action" data-action="journal-review-write">'+
      (reviewEntry(first,reviewMode)?'Open reflection':'Write a reflection')+'</button></div>':'');
}

const builtInJournalTemplates={
  daily:['Daily reflection','What happened today?\n\nWhat do I want to remember?\n\nWhat needs a follow-up?'],
  decision:['Decision log','What changed?\n\nWhy did I decide this?\n\nWhat is the next action?'],
  weekly:['Weekly reflection','What moved forward?\n\nWhat kept coming up?\n\nWhat deserves attention next week?'],
  morning:['Morning plan','What matters today?\n\nWhat might get in the way?\n\nMy first small step:'],
  meeting:['Meeting notes','Who was there?\n\nWhat did we decide?\n\nFollow-ups and owners:'],
  memory:['A moment to remember','Where was I? Who was there?\n\nWhat happened?\n\nWhat detail would I like to remember?'],
  gratitude:['Gratitude','Something I appreciated today:\n\nWhy it mattered:\n\nSomeone I want to thank:']
};

const taskStarters=[
  {id:'@starter/meeting',name:'Prepare for a meeting',title:'Prepare for the meeting',notes:'Desired outcome:',steps:['Set the agenda','Review the background','Send the agenda']},
  {id:'@starter/followup',name:'Send a follow-up',title:'Send a follow-up',notes:'Recipient:\n\nWhat we agreed:\n\nNext step:',steps:['Check the details','Send the message']},
  {id:'@starter/review',name:'Review a document',title:'Review the document',notes:'Document link:\n\nFeedback:',steps:['Read the draft','Check outstanding questions','Return feedback']}
].map(template=>({...template,tags:[],steps:template.steps.map(text=>({text,done:false}))}));
function taskTemplate(id){
  const t=data.template.get(id);
  return taskStarters.find(template=>template.id===id)||(t&&!t.prompt&&!t.list?t:null);
}
let libraryCapture=null;
function templateRow(t,summary,use,edit,personal=false){
  const id=' data-id="'+escape(t.id)+'"';
  const action=(name,label,own=false)=>'<button type="button" class="quiet" data-action="'+name+'"'+id+
    (own?' data-personal="true"':'')+' aria-label="'+escape(label+' '+t.name)+'">'+label+'</button>';
  return '<div class="journal-template-row template-row"><div><strong>'+escape(t.name)+'</strong><p class="hint">'+escape(summary)+'</p></div>'+
    '<div class="template-actions">'+action(use,'Use',personal)+'<details class="template-edit"><summary aria-label="Options for '+escape(t.name)+'">'+icon('ellipsis')+'</summary>'+
      action(edit,personal?'Edit':'Customize')+'</details>'+'</div></div>';
}
function templateNavigation(current){
  const home=preferences().home;
  if(home==='journal')return '';
  return (libraryCapture?'<button type="button" class="quiet calendar-back" data-action="template-back-task">Back to task</button>':'')+'<details class="task-disclosure template-categories"><summary>Template library</summary><div class="template-navigation" role="group" aria-label="Template category">'+
    [['tasks','task-templates','Tasks'],['journal','journal-template','Journal'],['lists','list-templates','Lists']].filter(([key])=>key!=='journal'||home==='both').map(([key,action,label])=>
      '<button type="button" class="quiet" data-action="'+action+'" aria-pressed="'+(key===current)+'">'+label+'</button>').join('')+'</div></details>';
}
function templateExamples(content,hasSaved){
  return '<details class="task-disclosure"'+(hasSaved?'':' open')+'><summary>Examples</summary><div class="journal-results">'+content+'</div></details>';
}
function openTaskTemplates(){
  const row=t=>templateRow(t,t.steps?.length?t.steps.length+' checklist '+(t.steps.length===1?'step':'steps'):t.title,'task-use-template','task-template-edit',data.template.has(t.id));
  const saved=[...data.template.values()].filter(t=>!t.list&&!t.prompt);
  dialog(sheetHeader('Task templates')+templateNavigation('tasks')+
    '<button type="button" class="primary" data-action="task-template-edit">New template</button>'+
    '<div class="journal-results">'+saved.map(row).join('')+'</div>'+
    templateExamples(taskStarters.map(row).join(''),saved.length),'sheet-title');
}
function editTaskTemplate(id='',seed=null){
  const t=seed||taskTemplate(id), personal=data.template.has(id);
  if(id&&(!t||t.list))return;
  dialog(sheetHeader(personal?'Edit task template':id?'Customize a copy':'New task template')+'<form id="task-template-form" class="task-fields" data-id="'+escape(personal?id:'')+'">'+
    '<label>Template name<input spellcheck="true" id="task-template-name" name="name" required maxlength="70" value="'+escape(t?.name)+'"></label>'+
    '<label>Task title<input spellcheck="true" name="title" required maxlength="500" value="'+escape(t?.title)+'"></label>'+
    '<label>Notes<textarea spellcheck="true" name="notes" maxlength="40000" rows="3">'+escape(t?.notes)+'</textarea></label>'+
    '<label>Checklist (one step per line)<textarea spellcheck="true" name="steps" rows="3">'+escape((t?.steps||[]).map(step=>step.text).join('\n'))+'</textarea></label>'+
    '<label>Tags<input spellcheck="false" autocorrect="off" autocapitalize="none" name="tags" placeholder="Comma separated" value="'+escape((t?.tags||[]).join(', '))+'"></label>'+
    formError()+(personal?'<div class="secondary-actions"><button type="button" class="quiet danger" data-action="remove-template" data-id="'+escape(id)+'">'+icon('trash-2')+'Delete template</button></div>':'')+
    '<div class="form-actions">'+
    '<button type="button" class="quiet" data-action="task-templates">Cancel</button><button type="submit" class="primary">Save template</button></div></form>','task-template-name');
}
function openJournalTemplates() {
  const builtIns=Object.entries(builtInJournalTemplates).map(([id,[name,body]])=>({id,name,body}));
  const templates=[...data.template.values()].filter(t=>t.prompt);
  const row=(t,personal=false)=>templateRow(t,(personal?t.prompt:t.body).split('\n')[0],'journal-use-template',personal?'journal-template-edit':'journal-template-copy',personal);
  dialog(sheetHeader('Journal templates')+templateNavigation('journal')+
    '<button type="button" class="primary" data-action="journal-template-edit">New template</button>'+
    '<div class="journal-results">'+templates.map(t=>row(t,true)).join('')+'</div>'+
    templateExamples(builtIns.map(t=>row(t)).join(''),templates.length),'sheet-title');
}

function editJournalTemplate(id,seed) {
  const value=id?data.template.get(id):seed;
  if(id&&!value?.prompt)return;
  const body=id?value.prompt:value?.body;
  dialog(sheetHeader(id?'Edit journal template':seed?'Customize a copy':'New journal template')+'<form id="journal-template-form" class="task-fields" data-id="'+escape(id)+'">'+
    '<label>Template name<input spellcheck="true" id="journal-template-name" name="name" required maxlength="60" value="'+escape(value?.name?.slice(0,60))+'"></label>'+
    '<label>Writing prompts<textarea spellcheck="true" name="body" required maxlength="1500" rows="6">'+escape(body)+'</textarea></label>'+
    ((body?.length||0)>1500?'<p class="hint">Shorten these prompts to 1,500 characters before saving.</p>':'')+
    formError()+(id?'<div class="secondary-actions"><button type="button" class="quiet danger" data-action="journal-template-delete" data-id="'+
    escape(id)+'">'+icon('trash-2')+'Delete template</button></div>':'')+'<div class="form-actions"><button type="button" class="quiet" data-action="journal-template">Cancel</button>'+
    '<button type="submit" class="primary">Save template</button></div></form>','journal-template-name');
}

function options(id='') {
  return '<option value=""'+selected(id,'')+'>Inbox</option>'+listsInOrder().map(l=>'<option value="'+escape(l.id)+'"'+selected(id,l.id)+'>'+escape(l.name)+'</option>').join('');
}
function formActions(label){return '<footer class="form-actions"><button type="button" class="outline" data-action="cancel">Cancel</button><button class="primary" type="submit">'+label+'</button></footer>';}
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
function captureFields(title,keys=captureFieldKeys()) {
  const picker=$('capture-plan'), manual=$('capture-plan-override').value==='yes';
  const parsed=resolveCapture(title,$('capture-smart').checked,keys,$('capture-baseline').value,
    picker.defaultValue,manual?picker.value:null);
  const list=$('capture-list');
  parsed.list=$('capture-list-override').value?list.value:parsed.list||list.dataset.fallback;
  for(const field of parsed.fields)if(field.kind==='list'&&!field.literal)field.value=parsed.list;
  return parsed;
}
function captureRows(title) {
  const lines=title.split(/\r?\n/).filter(line=>line.trim());
  if(lines.length>200||lines.some(line=>line.trim().length>500))return null;
  // Chip choices belong to the original line. Identical words at the same
  // positions in later lines must still be recognized independently.
  const dismissed=captureFieldKeys();
  return lines.map((line,i)=>captureFields(line,i?[]:dismissed));
}
function previewCaptureRows(rows){
  const box=$('capture-batch');
  $('sheet-title').textContent=rows?.length>1?'New tasks':'New task';
  box.hidden=Boolean(rows&&rows.length<=1);
  if(box.hidden){box.replaceChildren();return;}
  if(!rows){box.textContent='Use up to 200 lines with at most 500 characters per task.';return;}
  if(!rows.some(task=>task.fields.length)){
    box.textContent='These choices apply to all '+rows.length+' tasks.';
    return;
  }
  const items=rows.map(task=>{
    const section=task.list===$('capture-list').value&&$('capture-section').value?$('capture-section-name').textContent:'';
    const details=[listName(task.list),section,task.planned?showDate(task.planned):'No date',
      task.reminder&&'Reminder · '+reminderLabel(task.reminder,task.planned),task.repeat&&'Repeats '+task.repeat,
      ...task.tags.map(tag=>'#'+tag)];
    return '<li><strong>'+escape(task.title)+'</strong><br>'+escape(details.filter(Boolean).join(' · '))+'</li>';
  }).join('');
  const controls=$('capture-list-override').value||$('capture-plan-override').value;
  box.innerHTML='<ol aria-label="Task details by line">'+items+'</ol>'+
    'Changes below apply to all tasks.'+
    (controls?' <button type="button" class="quiet" data-action="capture-defaults">Use each line’s list and date</button>':'');
}
function capturePreview() {
  const title=$('capture-title').value, rows=captureRows(title);
  const parsed=rows?.length===1?rows[0]:captureFields('');
  rememberDateWord($('capture-title'),parsed);
  // Remember each suppressed token separately. Restoring one chip or choosing
  // a date in the picker must not also restore a reminder or a recurrence.
  if($('capture-plan-override').value==='yes'&&!parsed.planned){
    const skipped=parsed.fields.filter(field=>field.literal).map(field=>field.key);
    $('capture-dismissed').value=JSON.stringify([...new Set([...skipped,...captureFieldKeys()])].slice(0,32));
  }
  const templateId=$('capture-template').value,template=taskTemplate(templateId);
  const templateInfo=$('capture-template-info');
  templateInfo.hidden=!templateId;
  $('capture-clear-template').hidden=!templateId;
  if(templateId&&!template)templateInfo.textContent='This template is no longer available.';
  if(template)templateInfo.textContent=title.trim().includes('\n')?'Templates apply to a single task.':
    'Template · '+[template.name,template.steps?.length?template.steps.length+(template.steps.length===1?' checklist step':' checklist steps'):'',template.notes?'includes notes':''].filter(Boolean).join(' · ');
  const planned=parsed.planned;
  if($('capture-plan-override').value!=='yes')$('capture-plan').value=planned;
  const picker=$('capture-list');
  // The selected option, the visible row and the saved list must agree.
  if(!$('capture-list-override').value)picker.value=parsed.list||picker.dataset.fallback;
  const section=$('capture-section');
  if(section.dataset.list!==picker.value){
    if(section.dataset.list===picker.dataset.fallback)section.dataset.fallback=section.value;
    updateSections(picker.form,picker.value===picker.dataset.fallback?section.dataset.fallback:undefined);
  }
  $('capture-section-name').textContent=section.selectedOptions[0]?.textContent||'No section';
  $('capture-destination').textContent=listName(picker.value);
  $('capture-when').textContent=planned?fmt(planned,{weekday:'short',month:'short',day:'numeric',year:'numeric'}):'No date';
  $('capture-clear-day').hidden=!planned;
  const due=$('capture-due').value;
  $('capture-clear-due').hidden=!due;
  $('capture-deadline').textContent=due?showDate(due):'No date';
  previewCaptureRows(rows);
  const count=rows?.length||0;
  $('capture-form').querySelector('[type=submit]').textContent=count>1?'Add '+count+' tasks':'Add task';
  $('capture-preview').textContent=parsed.title;
  $('capture-preview').hidden=!parsed.fields.length||parsed.title===title.trim();
  refreshChips('capture-chips',quickFieldMarkup(parsed,'capture'));
  const list=title.includes('\n')||parsed.fields.some(field=>field.kind==='list'&&!field.literal)?null:inferredList(parsed.title||title);
  $('suggest-list').hidden=!list||$('capture-list').value===list.id;
  if(list){$('suggest-list').dataset.id=list.id;$('suggest-list').textContent='Use '+list.name;}
}
function sharedDraftFile(value) {
  try{
    const file=typeof value==='string'?JSON.parse(value):value;
    if(!file||typeof file.name!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(file.id)||
        !['image/png','image/jpeg','image/webp','application/pdf'].includes(file.mime))return null;
    return {id:file.id,name:file.name.slice(0,180),mime:file.mime,...(file.staged&&isStream(file)?{staged:true,byteLength:file.byteLength}:{})};
  }catch{return null;}
}
function refreshSharedDraft() {
  const slot=$('capture-file');
  if(!slot)return;
  const file=sharedDraftFile($('capture-shared').value);
  slot.hidden=!file;
  slot.innerHTML=file?'<div class="file-row"><span>'+escape(file.name)+'</span><button type="button" class="quiet" data-action="remove-capture-file">Remove</button></div>':'';
}
async function sharedAttachment(file){
  if(!file.staged&&isAndroid)return {...file,incoming:true};
  const source=file.staged?file:await native('readSharedFile',{id:file.id});
  if(typeof source==='string')return {...file,content:source};
  const staged={...file,...source};
  try{
    const value=await checkStaged(staged,native);
    return {...value,id:file.id,draftFile:staged.id};
  }catch(error){
    if(staged.id!==file.id)await native('draftFileRemove',{id:staged.id}).catch(()=>{});
    throw error;
  }
}
function discardSharedFile(file) {
  if(file?.staged)void native('draftFileRemove',{id:file.id}).catch(()=>{});
  if(isAndroid&&file)void native('discardShared',{id:file.id}).catch(()=>{});
}
function acknowledgeAndroidShare(id){
  if(isAndroid&&id)void native('shareHandled',{id}).then(()=>shareReceipts.delete(id)).catch(()=>{});
}
function releaseShare(key){
  if(!key?.startsWith('share:'))return;
  const id=key.slice(6);
  markReleased(id);
  if(unreadableShares.delete(id))draftButton();
  const file=sharedDraftFile(drafts.get(key)?.snapshot?.values?.sharedFile?.[0]);
  if(isAndroid||file?.staged)discardSharedFile(file);
  if(isAndroid){
    acknowledgeAndroidShare(id);
  }
  else if(isIOS||isWindows)void native('discardShared',{id}).catch(()=>{});
}
const receivedCopies=[];
let activeCopy='';
function nextSharedCopy(){
  if(!state.ready||state.busy||activeCopy||!receivedCopies.length||document.querySelector('dialog[open]')||journalNeedsChoice())return;
  const event=receivedCopies.shift();
  activeCopy=event.id;
  void work(async()=>{
    try{
      await sharing.openReceived(()=>isWindows?native('readSharedCopy',{id:event.id}):event.text);
    }finally{
      if(isWindows)await native('discardSharedCopy',{id:event.id});
      else if(isAndroid)acknowledgeAndroidShare(event.id);
      activeCopy='';
    }
  });
}
function nextCalendarShare(){
  if(reviewingCalendar||state.busy||!state.ready||!calendarShares.length||($('sheet').open&&!welcomeIsOpen()))return;
  const next=calendarShares.shift();
  reviewingCalendar=next;
  void work(async function preview(){
    try{
      await previewCalendarImport(next,()=>reviewingCalendar===next);
      next.releaseOnClose=true;
    }
    catch(error){
      if(reviewingCalendar!==next)return;
      next.releaseOnClose=false;
      dialog(sheetHeader('Could not preview calendar')+'<p role="alert">'+escape(error.message||'The calendar could not be read.')+'</p>'+
        '<div class="form-actions"><button class="outline" id="discard-calendar">Discard</button>'+
        '<button class="primary" id="retry-calendar">Try again</button></div>','retry-calendar');
      $('retry-calendar').onclick=()=>work(preview);
      $('discard-calendar').onclick=()=>{next.releaseOnClose=true;closeSheet();};
    }
  });
}
$('sheet').addEventListener('close',()=>{
  if($('sheet').open)return;
  // A queued close from the previous sheet can arrive during the first digest.
  if(reviewingCalendar&&reviewingCalendar.releaseOnClose===undefined)return;
  // A failed preview is still in the native inbox until reviewed or discarded.
  if(reviewingCalendar?.releaseOnClose&&reviewingCalendar.receipt)releaseShare('share:'+reviewingCalendar.receipt);
  reviewingCalendar=null;nextCalendarShare();nextSharedCopy();
});
function captureDestination(){
  return {list:$('capture-list').value,section:$('capture-section').value,day:$('capture-plan').value};
}
function receiveContent(event,route){
  const file=sharedDraftFile(event.file);
  let content;
  try{
    content=sharedContent({...event,file});
    if(content.calendar===undefined&&!content.title&&!file)throw new Error('The source did not share readable text or a supported file.');
  }catch(error){
    if(isAndroid&&file)discardSharedFile(file);
    else if(event.id)releaseShare('share:'+event.id);
    notify(error.message||'Could not read this share.');return;
  }
  try{
    if(content.calendar!==undefined){
      if(event.id&&(reviewingCalendar?.receipt===event.id||calendarShares.some(item=>item.receipt===event.id)))return;
      if(calendarShares.length>=16)throw new Error('Finish reviewing your shared calendars first.');
      calendarShares.push({name:event.subject||'Shared calendar',text:content.calendar,receipt:event.id});
      if($('sheet').open&&!welcomeIsOpen())notify('Your shared calendar will open when you close this view.');
      nextCalendarShare();
      return;
    }
    const id=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(event.id)?event.id:crypto.randomUUID(), key='share:'+id;
    if(data.task.has(id)||data.journal.has('j:'+id)){discardSharedFile(file);releaseShare(key);return;}
    if(drafts.has(key)){
      if(isAndroid&&event.id){shareReceipts.add(id);void persistDrafts();}
      return;
    }
    const values={title:[content.title],body:[content.body],destination:['task'],sharedFile:[file?JSON.stringify(file):'']};
    const draft={label:content.title||'Shared content',snapshot:{values},at:Date.now()};
    // The native receipt remains recoverable if draft storage is full.
    encodeDrafts(new Map(drafts).set(key,draft));
    if(isAndroid&&event.id===id)shareReceipts.add(id);
    storeDraft(key,draft);
    if(editor||($('sheet').open&&!welcomeIsOpen())){
      if($('draft-list'))openDrafts();
      notify('Shared content is in Drafts.');return;
    }
    openSharedContent(key,null,route);
  }catch(error){notify(error.message||'Could not read this share.');}
}
function openSharedContent(key='share:'+crypto.randomUUID(),picked=null,route={}){
  const values=drafts.get(key)?.snapshot?.values;
  const shared=sharedDraftFile(values?.sharedFile?.[0]), file=shared||picked;
  const heading=file?.mime.startsWith('image/')||values?.reviewed?.[0]==='photo'?'Review screenshot':values?'Review import':'Paste text';
  dialog(sheetHeader(heading)+'<form id="intake-form" class="task-fields">'+
    captureReviewFields(file,installedApp)+
    (data.list.size?'<div data-task-list><label class="review-alert">List<select name="destinationList">'+options(route.list??preferences().defaultList)+'</select></label>'+
      '<label class="review-alert">Section<select name="section"></select></label></div>':'')+
    '<input type="hidden" name="originDay" value="'+escape(route.day)+'">'+
    '<input type="hidden" name="sharedFile" value="'+escape(shared?JSON.stringify(shared):'')+'">'+
    formError()+formActions('Save')+'</form>',file||values?'sheet-title':'intake-body');
  const form=$('intake-form');
  if(form.elements.section)updateSections(form,route.section);
  mountEditor(form,key,'Shared content');
  // Staged originals are referenced by ID so reopening an interrupted review
  // can still attach the image without copying its bytes into the draft.
  if(picked?.staged){
    form.elements.sharedFile.value=JSON.stringify(picked);
    stashEditor();
  }else form.picked=picked;
  form.review=reviewCapture(form,{file,picked,restore:!!values?.reviewed?.[0],tasks,
    active:()=>currentSheet(form)&&editor?.key===key,stash:stashEditor,
    recognize:()=>native('recognizeImage',file.staged?{id:file.id,draft:true}:picked?{content:picked.content,mime:picked.mime}:{id:shared.id})});
}
async function saveSharedContent(form){
  const key=editor.key, f=form.elements;
  const {title,notes,fields,update,attach,calendar}=form.review();
  const file=attach?(form.picked||sharedDraftFile(f.sharedFile.value)):null, attachments=file?[file.id]:[];
  const changes=[];
  if(file){
    const attachment=form.picked||await sharedAttachment(file);
    if(!currentSheet(form)||editor?.key!==key)return;
    changes.push(put('attachment',attachment));
  }
  const task=f.destination.value==='task';
  const id=update?.id||key.slice('share:'.length);
  if(update){
    if(data.task.get(id)!==update||drafts.has('task:'+id))throw Error('Review the existing task and any unsaved edits first.');
    changes.push(put('task',auditEdit(update,{...update,calendarStart:null,calendarAlarms:[],reminder:'',...fields})));
  }
  else if(task){
    const listId=f.destinationList?.value||'';
    if(listId&&!data.list.has(listId))throw Error('This list is unavailable. Choose another list.');
    changes.push(put('task',makeTask(title,{id,listId,section:sectionFor(listId,f.section?.value),notes,attachments,...fields})));
  }
  else{
    const day=now();
    changes.push(put('journal',makeJournal(day,{id:'j:'+id,title,body:notes,attachments,tags:f.destination.value==='note'?['saved-note']:[]})));
  }
  await commit(changes);
  releaseShare(key);finishEditor(key);
  if(currentSheet(form)){
    if(calendar)openCalendarHandoff(id);
    else closeSheet();
  }
  notify(update?'Task rescheduled':task?'Task saved':f.destination.value==='note'?'Note saved in Journal':'Journal entry saved');
  if(task)await requestTaskAlerts([fields]);
}
async function requestTaskAlerts(rows){
  if(!installedApp)return;
  const scheduled=rows.filter(t=>scopedActive(t)&&(t.reminder||t.extraReminders?.length));
  if(scheduled.length)await checkAlertAccess(scheduled);
}
async function checkAlertAccess(tasks){
  const focus=!tasks, saved=focus?'Timer started. ':'Saved. ';
  const previousUndo=focus?null:undo;
  let warning='';
  try{
    const result=await native('notifications',{focus});
    if(result?.status&&result.status!=='enabled')warning=result.message;
    if(!focus&&!warning){
      const {quietStart:start,quietEnd:end,vacationUntil}=preferences();
      for(const task of tasks){
        const plan=localPlan(task);
        for(const at of [plan.reminder,...(plan.extraReminders||[])]){
          if(!at)continue;
          const time=at.slice(11);
          if(vacationUntil&&at.slice(0,10)<=vacationUntil)warning='Reminders are paused. Check Settings → Reminders.';
          else if(start&&end&&(start<end?time>=start&&time<end:start>end&&(time>=start||time<end)))warning='Quiet hours will delay this reminder.';
          if(warning)break;
        }
        if(warning)break;
      }
    }
  }catch{warning='Check notification access in your device settings.';}
  if(warning)notify(saved+warning,previousUndo);
}
function discardCaptureDraft() {
  if(editor?.form.id==='capture-form')discardSharedFile(sharedDraftFile($('capture-shared')?.value));
  if(editor?.form.id==='intake-form')releaseShare(editor.key);
  finishEditor();
}

function expandCapture(){
  const fromDay=state.scope==='all';
  const {title,due,list,literal,fields,baseDay}=inlineSnapshot();
  if(!title&&!due&&list===null){openCapture(fromDay);return;}
  // Move the current draft only after the detailed editor has taken ownership.
  // Never replace a separate draft that was started from New task.
  openCapture(fromDay,{title},'capture:'+crypto.randomUUID());
  if(list!==null){
    $('capture-list').value=data.list.has(list)?list:'';
    $('capture-list-override').value='yes';
  }
  $('capture-due').value=due;
  $('capture-baseline').value=baseDay||now();
  $('capture-smart').checked=preferences().smartCapture&&!literal;
  $('capture-dismissed').value=JSON.stringify(fields);
  capturePreview();
  stashEditor();
  resetInline();
}
function openCapture(onDate=!state.rail&&state.scope==='all'&&(!inCalendar()||state.calendarLayer!=='journal'),draft,key){
  key??=onDate&&inCalendar()?'capture:calendar:'+state.date:
    !state.rail&&state.listSection?sectionDraftKey('capture'):'capture';
  libraryCapture=null;
  const saved=drafts.get(key)?.snapshot, previous=saved?.values;
  // An implicit destination belongs to the draft, even after changing views.
  // Older drafts only recorded the resolved selections.
  const originList=saved?.origin?.list??previous?.list?.[0]??(state.rail?preferences().defaultList:defaultInlineList());
  const list=data.list.has(originList)?originList:'';
  const calendarDay=key.startsWith('capture:calendar:')?key.slice('capture:calendar:'.length):'';
  const day=saved?.origin?.day??previous?.plan?.[0]??(validDay(calendarDay)?calendarDay:onDate?state.date:'');
  const defaultDay=validDay(day)?day:'';
  dialog(sheetHeader('New task')+'<form id="capture-form" class="task-fields">'+
    '<label class="sr-only" for="capture-title">Task title, one task per line</label><textarea spellcheck="true" autofocus id="capture-title" name="title" rows="2" maxlength="15000" placeholder="What needs doing?" required>'+escape(draft?.title||'')+'</textarea>'+
    '<input type="hidden" id="capture-shared" name="sharedFile" value="'+escape(draft?.file?JSON.stringify(draft.file):'')+'"><div id="capture-file" class="capture-file" hidden></div>'+
    '<p id="capture-preview" class="hint" hidden aria-live="polite"></p><div class="capture-chips" id="capture-chips"></div>'+
    '<div id="capture-batch" class="hint" hidden></div>'+
    '<p id="capture-template-info" class="hint" hidden></p><button type="button" id="suggest-list" class="quiet suggestion" data-action="suggest-list" hidden></button>'+
    '<input type="hidden" id="capture-template" value="'+escape(draft?.template)+'">'+
    '<button type="button" class="quiet" id="capture-clear-template" data-action="clear-task-template" hidden>Remove template</button>'+
    '<div class="capture-routing">'+
      '<label class="capture-item">'+icon('folder')+'List<span id="capture-destination" aria-hidden="true"></span>'+icon('chevron-down')+
        '<select id="capture-list" name="list" aria-label="List" data-fallback="'+escape(list||'')+'">'+options(list)+'</select></label>'+
      '<label class="capture-item" hidden>'+icon('list-checks')+'Section<span id="capture-section-name" aria-hidden="true"></span>'+icon('chevron-down')+
        '<select id="capture-section" name="section" aria-label="Section"></select></label>'+
      '<div class="capture-date"><label class="capture-item">'+icon('calendar-days')+'Plan for<span id="capture-when" aria-hidden="true"></span>'+icon('chevron-down')+
        '<input type="date" id="capture-plan" name="plan" value="'+defaultDay+'"></label>'+
        '<button type="button" class="icon" id="capture-clear-day" data-action="clear-capture-day" aria-label="Clear planned date" hidden>'+icon('x')+'</button></div>'+
      '<div class="capture-date"><label id="capture-due-row" class="capture-item">'+icon('calendar-clock')+'Due<span id="capture-deadline" aria-hidden="true"></span>'+icon('chevron-down')+'<input type="date" name="due" id="capture-due"></label>'+
        '<button type="button" class="icon" id="capture-clear-due" data-action="clear-capture-due" aria-label="Clear due date" hidden>'+icon('x')+'</button></div>'+
    '</div><input type="hidden" id="capture-baseline" value="'+now()+'">'+
    '<div class="capture-sources" role="group" aria-label="Start from">'+
      '<button type="button" data-action="task-templates">'+icon('templates')+'Templates</button>'+
      (installedApp?'<button type="button" data-action="capture-image">'+icon('scan')+'Scan screenshot</button>':'')+
      '<button type="button" data-action="capture-content">'+icon('paste')+'Paste text</button>'+
    '</div>'+
    '<details class="task-disclosure"><summary>More options</summary><div class="detail-extra-fields">'+
    '<label class="check-label"><input type="checkbox" id="capture-smart"'+checked(preferences().smartCapture)+'> Recognize dates, repeats, lists, and tags</label>'+
    '<input type="hidden" id="capture-dismissed" value="[]"><input type="hidden" id="capture-list-override" value=""><input type="hidden" id="capture-plan-override" value="">'+
    '<p class="hint">Try “Call tomorrow at 9am @Work #errands” or add one task per line.</p>'+
    (isIOS?'<p class="hint">Use the keyboard microphone to dictate.</p>':!installedApp?'<p class="hint">Install Kritado to dictate a task or open an email or text file.</p>':'')+
    '<div class="capture-extras">'+(installedApp&&!isIOS?'<button type="button" data-action="dictate">'+icon('mic')+'Dictate offline</button>':'')+
    '<button type="button" data-action="capture-link">'+icon('paste')+'Paste link</button>'+(installedApp?'<button type="button" data-action="import-content-file">'+icon('file')+'Open email or text file</button>':'')+'</div></div></details>'+
    formError()+formActions('Add task')+'</form>','capture-title');
  const section=saved?.origin?.section??(!state.rail&&key!=='capture'&&!saved?selectedSection()?.id||'':'');
  $('capture-section').dataset.fallback=section;
  updateSections($('capture-form'),section);
  mountEditor($('capture-form'),key,'New task',Boolean(draft?.title||draft?.file));
  if(!validDay($('capture-baseline').value))$('capture-baseline').value=now();
  if(previous?.list?.[0]&&!data.list.has(previous.list[0])){
    $('capture-list').value='';
    $('capture-list-override').value='yes';
    notify('The original list is unavailable. Review the list before adding.');
  }
  if(previous?.section?.[0]&&!sectionFor($('capture-list').value,previous.section[0]))
    notify('The original section is unavailable. Review the destination before adding.');
  if(previous?.plan?.[0]&&!Object.hasOwn(previous,'capture-plan-override'))$('capture-plan-override').value='yes';
  refreshSharedDraft();capturePreview();
}
function updateSections(form,section) {
  const select=form.elements.section;
  const listId=(form.elements.destinationList||form.elements.list).value;
  // Remember the choice for each list only for the lifetime of this editor.
  const choices=form.sectionChoices??=new Map();
  if(select.dataset.list!==undefined)choices.set(select.dataset.list,select.value);
  section??=choices.get(listId)||'';
  const sections=data.list.get(listId)?.sections||[];
  select.dataset.list=listId;
  select.innerHTML='<option value="">'+unfiledLabel(sections)+'</option>'+sections
    .map(s=>'<option value="'+escape(s.id)+'"'+selected(s.id,section)+'>'+escape(s.name)+'</option>').join('');
  select.closest('label').hidden=select.options.length===1;
}
function webLinks(notes,limit=8) {
  const urls=new Set();
  for(const found of notes.matchAll(/https:\/\/[^\s<>"']+/gi)) {
    try {
      const url=new URL(found[0].replace(/[),.:;!?]+$/,''));
      if(url.protocol==='https:'&&!url.username&&!url.password&&url.href.length<=2048)urls.add(url.href);
    } catch { /* Leave malformed links as plain text. */ }
    if(urls.size===limit)break;
  }
  return urls;
}
function noteLinks(notes) {
  const urls=webLinks(notes);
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
function chooseTaskSection(id){
  const task=data.task.get(id),list=data.list.get(task?.listId);
  if(!list?.sections?.length)return;
  const current=sectionFor(list.id,task.section);
  const choices=[{id:'',name:unfiledLabel(list.sections)},...list.sections];
  dialog(sheetHeader('Move to section',task.title)+'<div class="task-section-choices">'+
    choices.map(s=>'<button type="button" class="quiet" data-action="order-to" data-id="'+escape(id)+'" data-section="'+escape(s.id)+'"'+
      (s.id===current?' disabled aria-current="true"':'')+'>'+escape(s.name)+(s.id===current?icon('check'):'')+'</button>').join('')+'</div>');
}
async function moveListTask(id,destination,menu=false){
  const list=data.list.get(state.scope);
  if(!list||state.mode!=='day'||$('sheet').open)return;
  const plan=planTaskMove(tasks(),list,id,destination,listOrder(list.sort,now()));
  if(!plan)return;
  const {changes,switchSort,section,position}=plan;
  const moved=section!==sectionFor(list.id,data.task.get(id).section);
  if(moved&&drafts.has('task:'+id))throw Error('Save or discard the task draft before moving it to another section.');
  if(switchSort&&!confirm('Switch “'+list.name+'” to Manual order? This keeps your other tasks in their current order and lets you place this task here.'))return;
  const before=changes.map(t=>data.task.get(t.id));
  const updates=changes.map(t=>put('task',t));
  if(switchSort)updates.push(put('list',{...list,sort:'manual'}));
  if(position>state.limit&&(switchSort||list.sort==='manual'))state.limit=position;
  await commit(updates);
  if(state.scope===list.id&&!$('sheet').open){
    const branch=$('agenda-content').querySelector('[data-move-task="'+CSS.escape(id)+'"]');
    const focus=branch?.querySelector(menu?'[data-order] summary':'.task-body');
    if(focus){focus.focus({preventScroll:true});focus.scrollIntoView({block:'nearest'});}
    else if(menu)$('calendar-heading').querySelector('h1')?.focus();
  }
  const label=list.sections?.find(s=>s.id===section)?.name||unfiledLabel(list.sections);
  const message=moved?'Moved to '+label:'Moved to position '+position;
  notify(message+(switchSort?' · Manual order':''),async()=>{
    const live=data.list.get(list.id);
    if(!live||live.sort!==(switchSort?'manual':list.sort)||!sameValue(live.sections,list.sections))
      throw Error('List changed since the move. Order left unchanged.');
    const restored=changes.map((t,i)=>{
      const current=data.task.get(t.id);
      if(!current||['section','rank','parentId','listId','completed','skipped','deleted'].some(key=>current[key]!==t[key]))
        throw Error('Tasks changed since the move. Order left unchanged.');
      return put('task',{...current,rank:before[i].rank,section:before[i].section});
    });
    if(switchSort)restored.push(put('list',{...live,sort:list.sort}));
    await commit(restored);
    notify('Move undone');
  });
}
function taskSearchFields(filter,status,listId) {
  const scopedList=filter?.listId??listId??(!state.rail&&(state.scope==='inbox'||data.list.has(state.scope))?state.scope:'');
  const missing=scopedList&&scopedList!=='inbox'&&!data.list.has(scopedList);
  return '<form id="filter-form" role="search"><label><span class="sr-only">Search tasks</span><input spellcheck="false" autocorrect="off" autocapitalize="none" id="search-field" name="query" type="search" placeholder="Tasks, notes, tags or steps" maxlength="'+(preferences().home==='both'?200:120)+'" autocomplete="off" value="'+escape(filter?.query)+'"></label>'+
    '<h3 class="both-heading">Tasks</h3>'+
    '<details id="search-filters"'+(status!=='all'?' open':'')+'><summary>Filters<span id="search-filter-count"></span></summary><div class="search-filter-fields"><div class="form-grid"><label>List<select name="filterList"><option value="">All lists</option><option value="inbox"'+selected(scopedList,'inbox')+'>Inbox</option>'+
    (missing?'<option value="'+escape(scopedList)+'" selected>List unavailable</option>':'')+
    listsInOrder().map(l=>'<option value="'+escape(l.id)+'"'+selected(scopedList,l.id)+'>'+escape(l.name)+'</option>').join('')+'</select></label>'+
    '<label>Status<select name="filterStatus">'+[['all','All tasks'],['open','Open'],['planned','Planned or due'],['suggested','Suggested for Today'],['waiting','Waiting for reply'],['done','Completed']].map(([id,name])=>'<option value="'+id+'"'+selected(filter?.status||status,id)+'>'+name+'</option>').join('')+
    '</select></label></div><label class="check-label"><input type="checkbox" name="important"'+checked(filter?.important)+'> Important only</label>'+
    '<label>Time available (minutes)<input type="number" id="search-minutes" name="minutes" min="1" max="1440" step="1" placeholder="Any duration" value="'+escape(filter?.minutes)+'"></label>'+
    '<label class="check-label"><input type="checkbox" name="includeUnknown"'+checked(filter?.includeUnknown)+'> Include tasks without estimates</label>'+
    '<button class="quiet clear-search" type="button" data-action="clear-search-filters" hidden>Clear filters</button></div></details>'+formError()+'</form>'+
    '<div class="search-matches"><p id="search-status" class="group-empty" role="status" hidden></p>'+
    '<div id="search-results" class="search-results"></div><section id="search-related" class="search-results" aria-labelledby="search-related-title" hidden>'+
    '<div class="group-head"><h3 id="search-related-title">Related tasks</h3></div><div id="search-related-rows"></div></section>'+
    '<details id="save-search" hidden><summary>'+(filter?'Manage saved search':'Save this search')+'</summary>'+
    '<label>Saved filter name<input spellcheck="true" form="filter-form" name="filterName" maxlength="60" value="'+escape(filter?.name)+'" placeholder="Name this filter"></label>'+
    '<div class="form-actions">'+(filter?'<button type="button" class="quiet danger" data-action="remove-filter" data-id="'+escape(filter.id)+'">Remove filter</button>':'')+
    '<button type="submit" form="filter-form" class="outline">Save filter</button></div></details></div>';
}
function openListTemplate() {
  const list=data.list.get(state.scope);
  const templates=[...data.template.values()].filter(t=>t.list);
  dialog(sheetHeader('List templates')+templateNavigation('lists')+
    (list?'<button type="button" class="outline" data-action="save-list-template" data-id="'+escape(list.id)+'">Save current list as template</button>':'<p class="hint">Choose a template to create a list. To save your own, open List templates from a list’s actions.</p>')+
    '<ul class="detail-list">'+templates.map(t=>'<li><button type="button" class="journal-result" data-action="use-list-template" data-id="'+escape(t.id)+'" title="Create list"><strong>'+escape(t.name)+'</strong></button><div class="settings-controls"><button type="button" class="quiet" data-action="rename-list-template" data-id="'+escape(t.id)+'">Rename</button><button type="button" class="quiet danger" data-action="remove-template" data-id="'+escape(t.id)+'">Delete</button></div></li>').join('')+'</ul>'+
    templateExamples('<button type="button" class="quiet" data-action="starter-list" data-id="grocery">Grocery checklist</button>'+
    '<button type="button" class="quiet" data-action="starter-list" data-id="chores">Weekly chores</button>',templates.length)+formError(),'sheet-title');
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
async function previewTaskFile(isCurrent=()=>true) {
  const file=await native('pick',{purpose:'tasks'});
  if (!file||!isCurrent()) return;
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
  reviewImport(file.name,imported,'import-tasks',
    '<p>'+imported.length+' new tasks · '+duplicates+' duplicates · '+invalid+' invalid rows</p>',[...lists.values()]);
}

async function previewCalendarImport(incoming,isCurrent=()=>true){
  const file=incoming||await native('pick',{purpose:'calendar'});
  if(!file)return;
  const {records,skipped}=readCalendarFile(file.text??from64(file.content));
  const ids=new Set(tasks().map(t=>t.calendarSource).filter(Boolean)), entries=[];
  let duplicates=0, partial=0;
  const encoder=new TextEncoder();
  for(const record of records){
    const digest=await syncDigest(encoder.encode(record.uid));
    const key=Array.from(digest,n=>n.toString(16).padStart(2,'0')).join('');
    if(ids.has(key)){duplicates++;continue;}
    ids.add(key);partial+=Number(record.unsupported);
    entries.push(makeTask(record.task.title,{...record.task,calendarSource:key}));
  }
  if(!isCurrent())return;
  reviewImport(file.name,entries,incoming?undefined:'import-calendar',
    '<p>'+entries.length+(entries.length===1?' new task':' new tasks')+' · '+duplicates+(duplicates===1?' duplicate':' duplicates')+
    ' · '+skipped+(skipped===1?' skipped entry':' skipped entries')+'</p>'+
    (partial?'<p class="hint">'+partial+' entries will import with fewer details. Some recurrence rules, alerts, and calendar fields cannot be preserved.</p>':'')+
    (skipped?'<p class="hint">Entries with unsupported dates, recurrence overrides, or missing required fields were skipped.</p>':''));
}

function reviewImport(name,entries,route,summary,lists=[]){
  const calendar=route!=='import-tasks', noun=calendar?'events':'tasks';
  const optionsId=calendar?'calendar-import-options':'task-import-options';
  dialog(sheetHeader(calendar?'Review calendar import':'Review task import')+'<p><strong>'+escape(name)+'</strong></p>'+summary+
    (entries.length?'<button class="quiet" id="import-select-all">Clear selection</button>'+
      '<div class="bulk-items import-options" id="'+optionsId+'" role="group" aria-label="'+(calendar?'Events':'Tasks')+' to import"></div>'+
      (entries.length>50?'<button class="quiet" id="import-more">Show more '+noun+'</button>':''):'')+
    formError()+'<div class="form-actions"><button class="outline" data-action="close">Cancel</button>'+
    (entries.length?'<button class="primary" data-action="confirm-tasks">Import tasks</button>':'')+'</div>','sheet-title',route);
  if(!entries.length)return;
  const selected=new Set(entries.map(t=>t.id)),newLists=new Map(lists.map(list=>[list.id,list.name]));
  fileDraft={tasks:entries,lists,selected};
  const options=$(optionsId),all=$('import-select-all'),more=$('import-more');
  const confirm=document.querySelector('#sheet [data-action="confirm-tasks"]');
  function details(t){
    const date=t.planned||t.due;
    const time=t.planned?t.plannedTime||(t.due===t.planned?t.dueTime:''):t.dueTime;
    const list=!calendar&&(newLists.has(t.listId)?'New list · '+newLists.get(t.listId):listName(t.listId));
    return [list,date&&longDate(date),formatClock(date,time),t.completed&&'Completed'].filter(Boolean).join(' · ');
  }
  let shown=0;
  function showMore(event){
    const rows=entries.slice(shown,shown+50);
    options.insertAdjacentHTML('beforeend',rows.map(t=>'<label class="check-label bulk-option"><input type="checkbox" value="'+escape(t.id)+'"'+
      (selected.has(t.id)?' checked':'')+'><span>'+escape(t.title)+'<small>'+escape(details(t))+'</small></span></label>').join(''));
    if(event)options.children[shown]?.querySelector('input').focus();
    shown+=rows.length;
    if(more)more.hidden=shown>=entries.length;
  }
  function update(){
    all.textContent=selected.size===entries.length?'Clear selection':'Select all';
    confirm.disabled=!selected.size;
    confirm.textContent='Import '+selected.size+(selected.size===1?' task':' tasks');
  }
  options.onchange=e=>{if(e.target.checked)selected.add(e.target.value);else selected.delete(e.target.value);update();};
  all.onclick=()=>{
    if(selected.size===entries.length)selected.clear();else entries.forEach(t=>selected.add(t.id));
    for(const input of options.querySelectorAll('input'))input.checked=selected.has(input.value);
    update();
  };
  if(more)more.onclick=showMore;
  showMore();update();
}
function openLinkCapture(){
  const {list,day,section}=captureDestination();
  dialog(sheetHeader('Paste link as task')+'<form id="link-form" class="task-fields">'+
    '<label>HTTPS link<input spellcheck="false" autocorrect="off" autocapitalize="none" name="url" type="url" id="link-url" maxlength="2048" required placeholder="https://"></label>'+
    '<label>Task title<input spellcheck="true" name="title" maxlength="500" placeholder="Defaults to the site name"></label>'+
    '<div class="form-grid"><label>List<select name="list">'+options(list)+'</select></label>'+
    '<label>Plan for<input type="date" name="plan" value="'+escape(day)+'"></label></div>'+
    '<label>Section<select name="section"></select></label>'+
    formError()+formActions('Add task')+'</form>','link-url');
  updateSections($('link-form'),section);
}
function openCalendarHandoff(id) {
  const saved=data.task.get(id);
  if(!saved||saved.deleted)return;
  const taskForm=$('task-form');
  if(taskForm?.dataset.id===id&&!taskForm.reportValidity())return;
  calendarTask=taskForm?.dataset.id===id?fieldsFromForm(taskForm,saved):saved;
  dialog(sheetHeader('Add to Calendar')+calendarForm(calendarTask));
  updateEventPreset(calendarTask);
}

function openPlanTask(id, scope='plan') {
  const saved=data.task.get(id);
  if(!saved||!scopedActive(saved))return;
  const t=localPlan(saved);
  const base=scope==='plan'?(t.planned||state.date):(t.due||t.planned||t.reminder?.slice(0,10)||now());
  const order=scope==='plan'?untimedPlans(t).visible:[];
  const index=order.findIndex(x=>x.id===id);
  const repeat=scope!=='plan'&&t.repeat!=='none';
  dialog(sheetHeader(scope==='plan'?'Plan task':'Reschedule repeat')+
    '<p class="plan-title">'+escape(t.title)+'</p><form id="plan-form" class="task-fields" data-id="'+escape(id)+'">'+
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
    const display=localPlan(moved);
    const alerts=[display.reminder,...(display.extraReminders||[])].filter(Boolean);
    target.textContent=(next?'Next occurrence: '+showDate(next.seed)+'. ':'')+
      (alerts.length?'Reminders: '+alerts.map(at=>showDate(at.slice(0,10))+' '+formatClock(at.slice(0,10),at.slice(11))).join(', ')+'.':'');
  }catch(error){target.textContent=error.message;}
}
async function arrangeTask(id,targetId,after) {
  const task=data.task.get(id), target=data.task.get(targetId);
  if(!task||!target||task.id===target.id||task.planned!==state.date||task.plannedTime||!scopedActive(task))return;
  const {all,visible:before}=untimedPlans(task);
  if(!before.some(t=>t.id===targetId))return;
  const ordered=before.filter(t=>t.id!==id);
  ordered.splice(ordered.findIndex(t=>t.id===targetId)+Number(after),0,task);
  if(ordered.every((row,i)=>row.id===before[i].id))return;
  // Ranks are shared across lists and pages. Keep every hidden row in its slot.
  const slots=new Set(before);
  let index=0;
  const changes=all.map((row,i)=>{
    const t=slots.has(row)?ordered[index++]:row;
    return t.agendaRank===i+1&&t.agendaOrderDay===t.planned?null:{...t,agendaOrderDay:t.planned,agendaRank:i+1};
  }).filter(Boolean);
  if(!changes.length)return;
  const originals=new Map(all.map(t=>[t.id,t]));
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
    const current=data.task.get(id),restored=undoTaskChange(previous,moved,current);
    if(!restored){notify('The schedule has changed since this move');return;}
    await commit([put('task',auditEdit(current,restored))]);notify('Reschedule undone');
  });
}
function openTask(id, showJournal=false,trigger,returnPage,recovery) {
  const saved=recovery||data.task.get(id); if(!saved)return;
  const resultsPage=returnPage||keepResults(trigger)||($('sheet').open&&$('task-form')?.dataset.id===id?$('task-form').resultsPage:null);
  const t=localPlan(saved);
  const d=taskDetails(t);
  const repeatLabels={none:'Never',daily:'Daily',weekdays:'Weekdays',weekly:'Weekly',monthly:'Monthly',yearly:'Yearly'};
  const steps=t.steps.map((s,i)=>stepRow(s,i)).join('');
  dialog(sheetHeader(recovery?'Recover task':t.deleted?'Task in Trash':t.completed?'Completed task':'Edit task')+
    '<form id="task-form" class="task-fields" data-id="'+escape(t.id)+'"><label class="sr-only" for="task-title">Task title</label>'+
    (recovery?'<p class="hint">The original task is gone. Review the edits in this draft and save them as a new task.</p>':'')+
    '<textarea spellcheck="true" name="title" id="task-title" rows="1" required maxlength="500">'+escape(t.title)+'</textarea>'+
    (recovery?'':taskJournal(t))+
    '<label>Notes<textarea spellcheck="true" name="notes" rows="2" maxlength="40000" placeholder="Instructions or details">'+escape(t.notes)+'</textarea></label>'+noteLinks(t.notes)+
    '<details id="task-note-format"><summary>Format notes</summary><div class="settings-controls">'+journalFormatButtons(id,'note-format')+'</div><div class="journal-reading" id="note-preview"></div></details>'+
    '<details id="task-checklist" class="task-disclosure"><summary>'+icon('list-checks')+'Checklist</summary><div id="step-rows">'+steps+'</div>'+
    '<button type="button" class="quiet" data-action="step-add">Add step</button></details>'+
    '<details id="task-schedule" class="task-disclosure"><summary>'+icon('calendar-days')+'Schedule <small id="task-schedule-summary"></small></summary><div class="detail-extra-fields">'+
    '<div class="form-grid task-dates"><label>Plan for<input name="planned" type="date" value="'+escape(t.planned)+'"></label>'+
    '<label>Start time<input type="time" name="plannedTime" value="'+escape(d.plannedTime)+'"></label>'+
    '<label>Due<input name="due" type="date" value="'+escape(t.due)+'"></label>'+
    '<label>Due time<input type="time" name="dueTime" value="'+escape(d.dueTime)+'"></label></div>'+
    (!t.deleted?'<div class="settings-controls"><button type="button" class="quiet" data-action="schedule-today">Set plan date to today</button>'+
      (scopedActive(t)?'<button type="button" class="quiet" data-action="plan-task" data-id="'+escape(id)+'">Move plan</button>'+
        '<input type="hidden" name="dailySelection" value="'+escape(t.dailySelection||'')+'">'+
        '<button type="button" class="outline" data-action="toggle-today"></button>':'')+
      '<button type="button" class="outline" data-action="calendar-handoff" data-id="'+escape(id)+'">Add to Calendar</button></div>':'')+
    '<div class="form-grid alert-estimate"><label>Remind me<input name="reminder" type="datetime-local" value="'+escape(t.reminder)+'"></label>'+
    '<label>Estimate (minutes)<input type="number" min="0" max="1440" name="duration" placeholder="Add minutes" value="'+(d.duration||'')+'"></label></div>'+
    '<div id="task-alerts" class="form-grid task-alerts">'+[0,1,2,3].map(i=>'<label>Additional reminder '+(i+1)+'<input name="extraReminder" type="datetime-local" value="'+escape(d.extraReminders[i])+'"></label>').join('')+'</div>'+
    '<button type="button" id="add-task-reminder" class="quiet" aria-controls="task-alerts">Add reminder</button>'+
    '<label>Check back on<input type="date" name="checkBack" value="'+escape(t.checkBack)+'"><small class="hint">Shows in Today from this date. Clear it when you hear back.</small></label>'+
    '<details id="task-repeat"><summary>Repeat</summary><div class="form-grid three"><label>Frequency<select name="repeat">'+
    Object.entries(repeatLabels).map(([k,v])=>'<option value="'+k+'"'+selected(k,t.repeat)+'>'+v+'</option>').join('')+
    '</select></label><label>Every<input name="interval" type="number" min="1" max="99" value="'+t.interval+'"></label>'+
    '<label>Count from<select name="repeatFrom"><option value="schedule"'+selected('schedule',t.repeatFrom)+'>Scheduled date</option><option value="completion"'+selected('completion',t.repeatFrom)+'>Completion</option></select></label></div>'+
    '<fieldset class="repeat-days"><legend>Weekly days</legend>'+DAYS.map((label,i)=>'<label class="check-label"><input type="checkbox" name="repeatDays" value="'+(i+1)+'"'+checked(d.repeatDays.includes(i+1))+'>'+label+'</label>').join('')+'</fieldset>'+
    '<div class="form-grid"><label>Stop after date<input type="date" name="repeatUntil" value="'+escape(d.repeatUntil)+'"></label>'+
    '<label>Maximum occurrences<input type="number" name="repeatCount" min="1" max="1000000" placeholder="No limit" value="'+(d.repeatCount||'')+'"></label></div>'+
    '<label>Missed occurrences<select name="missed"><option value="">Keep each occurrence</option><option value="next"'+selected(d.missed,'next')+'>Advance to today or later</option></select></label>'+
    '<label class="check-label"><input type="checkbox" name="repeatPaused"'+checked(d.repeatPaused)+'> Pause repeat</label>'+
    (t.repeat!=='none'&&scopedActive(t)?'<div class="settings-controls"><button type="button" class="outline" data-action="reschedule-repeat" data-id="'+escape(id)+'">Reschedule repeat</button><button type="button" class="quiet" data-action="skip-occurrence">Skip '+escape(occurrenceLabel(saved)||'current occurrence')+'</button></div>':'')+
    '<p id="repeat-preview" class="hint" aria-live="polite"></p></details>'+

    '</div></details><details class="task-disclosure"><summary>'+icon('folder')+'Organize <small id="task-list-summary"></small></summary><div class="detail-extra-fields">'+
    '<div class="form-grid"><label>List<select name="list">'+options(t.listId)+'</select></label><label>Section<select name="section"></select></label></div>'+
    (d.parentId?'<p id="inherited-section" class="hint" hidden></p><label class="check-label"><input type="checkbox" name="unlinkParent"> Detach from parent</label>':'')+
    '<label>Tags<input spellcheck="false" autocorrect="off" autocapitalize="none" name="tags" maxlength="300" value="'+escape(t.tags.join(', '))+'" placeholder="Comma separated"></label>'+
    (t.tags.length&&!t.deleted?'<div class="task-context">'+t.tags.map(tag=>'<button class="quiet" type="button" data-action="task-tag" data-id="'+escape(tag)+'" aria-label="Search tasks tagged '+escape(tag)+'">'+escape(journalHashtag(tag))+'</button>').join('')+'</div>':'')+
    '<label class="check-label"><input type="checkbox" name="habit"'+checked(d.habit)+'> Track as a habit</label>'+
    '<label class="check-label"><input type="checkbox" name="priority"'+checked(t.priority)+'> Mark important</label>'+
    '<details><summary>Subtasks</summary>'+
    (d.parentId&&data.task.has(d.parentId)?'<p>Subtask of <button type="button" class="quiet" data-action="task" data-id="'+escape(d.parentId)+'">'+escape(data.task.get(d.parentId).title)+'</button></p>':'')+
    '<ul class="detail-list">'+tasks().filter(child=>child.parentId===t.id&&!child.deleted).map(child=>'<li><button type="button" class="quiet" data-action="task" data-id="'+escape(child.id)+'">'+(child.completed?icon('check')+'<span class="sr-only">Completed </span>':'')+escape(child.title)+'</button></li>').join('')+
    '</ul><div id="pending-subtasks"></div><button type="button" class="outline" data-action="subtask-add">Add subtask</button>'+
    '</details>'+
    '</div></details><details class="detail-extra task-disclosure"><summary>'+icon('file')+'Files and task actions</summary><div class="detail-extra-fields">'+
    (installedApp?'<div class="field-group"><div class="field-heading">Attachments <button type="button" class="quiet" data-action="attach">'+icon('plus')+'Attach file</button></div>'+
    '<div class="settings-controls attachment-actions">'+(!isIOS?'<button type="button" class="quiet" data-action="capture-voice">'+icon('mic')+'Record voice note</button>'+
    '<button type="button" class="quiet" data-action="capture-photo">'+icon('camera')+'Take photo</button>':'')+
    '<button type="button" class="quiet" data-action="pick-photo">'+icon('photo')+'Choose photo</button></div><div id="task-files"></div></div>':
    '<p class="hint">Install Kritado to attach files, record voice notes or add events to your calendar.</p><div id="task-files"></div>')+
    notesExportOptions(id)+taskHistory(t)+
    '<div class="task-secondary">'+(t.deleted?'<button type="button" class="quiet" data-action="restore" data-id="'+escape(t.id)+'">Restore task</button><button type="button" class="quiet danger" data-action="purge" data-id="'+escape(t.id)+'">Delete permanently</button>':
      (isWindows?'<button type="button" class="quiet" data-action="enable-task-links">Enable task links on Windows</button>':'')+
      (!isIOS?'<button type="button" class="quiet" data-action="copy-task-link" data-id="'+escape(id)+'">Copy task link</button>':'')+'<button type="button" class="quiet" data-action="template-save">Save as template</button><button type="button" class="quiet" data-action="duplicate">Duplicate</button><button type="button" class="quiet danger" data-action="trash" data-id="'+escape(t.id)+'">Move to Trash</button>')+'</div>'+
    recordStamp('Created',t)+'</div></details>'+formError()+formActions(recovery?'Save as new task':'Save changes')+'</form>','sheet-title');
  const form=$('task-form');
  if(recovery){
    form.recovery=recovery;
    form.querySelectorAll('.task-secondary,.notes-export,[data-action=toggle-today],[data-action=plan-task],[data-action=calendar-handoff],[data-action=skip-occurrence],[data-action=subtask-add],[data-action=capture-photo],[data-action=capture-voice]').forEach(el=>el.remove());
  }
  if(resultsPage){
    form.resultsPage=resultsPage;
    const title=$('sheet-title');
    title.insertAdjacentHTML('beforebegin','<button class="quiet results-back" type="button" data-action="close">'+icon('chevron-left')+escape(resultsPage.activity?'Activity':resultsPage.title)+'</button>');
    title.classList.add('sr-only');
  }
  if(saved.calendarStart&&saved.calendarStart.local===saved.planned+'T'+saved.plannedTime)form.dataset.importedStart='true';
  if(saved.calendarAlarms?.length){
    const raw=[saved.reminder,...saved.extraReminders];
    form.querySelectorAll('[name=reminder],[name=extraReminder]').forEach((input,i)=>{
      const alarm=saved.calendarAlarms.find(a=>a.local===raw[i]);
      if(alarm)input.dataset.importedAlarm=String(alarm.instant);
    });
  }
  const parent=data.task.get(d.parentId);
  const inherited=parent&&scopedActive(parent)&&!t.deleted&&!t.skipped
    ?listSummary(tasks(),data.list).membership.get(parent.id):undefined;
  updateSections(form,d.section);
  mountEditor(form,'task:'+id,t.title);
  const titleField=form.elements.title;
  if(!CSS.supports('field-sizing','content')){
    titleField.addEventListener('input',()=>fitTextField(titleField));
    fitTextField(titleField);
  }
  paintTaskChanges(form);
  $('task-checklist').open=Boolean($('step-rows').children.length);
  const notes=form.elements.notes;
  notes.addEventListener('select',()=>{
    if(notes.selectionStart!==notes.selectionEnd)$('task-note-format').open=true;
  });
  if(showJournal)form.querySelector('.task-journal')?.scrollIntoView({block:'nearest'});
  const alertRows=$('task-alerts'), addReminder=$('add-task-reminder');
  const reminders=[...alertRows.querySelectorAll('input')];
  const dates=reminders.map(input=>input.value).filter(Boolean);
  // Keep the original positions until Save, including when an earlier
  // imported alarm was cleared in a recovered draft.
  for(const input of reminders)input.parentElement.hidden=!input.value;
  alertRows.hidden=!dates.length;
  addReminder.hidden=dates.length===reminders.length;
  addReminder.addEventListener('click',()=>{
    const next=reminders.find(input=>input.parentElement.hidden);
    if(!next)return;
    alertRows.hidden=false;next.parentElement.hidden=false;
    next.focus();
    addReminder.hidden=reminders.every(input=>!input.parentElement.hidden);
  });
  function summarize() {
    const fields=form.elements;
    const labels=[];
    const pick=form.querySelector('[data-action=toggle-today]');
    if(pick){
      const selected=fields.dailySelection.value===now();
      pick.textContent=selected?'Remove from My picks':'Add to My picks';
      pick.setAttribute('aria-pressed',String(selected));
      if(selected)labels.push('My picks today');
    }
    const stamp=(day,time)=>[showDate(day),formatClock(day,time)].filter(Boolean).join(' ');
    if(fields.planned.value)labels.push('Plan '+stamp(fields.planned.value,fields.plannedTime.value));
    if(fields.due.value)labels.push('Due '+stamp(fields.due.value,fields.dueTime.value));
    if(fields.reminder.value)labels.push('Reminder '+stamp(...fields.reminder.value.split('T')));
    if(fields.duration.valueAsNumber>0)labels.push(fields.duration.value+' min');
    const extra=reminders.filter(input=>input.value).length;
    if(extra)labels.push(extra+' additional reminder'+(extra===1?'':'s'));
    if(fields.checkBack.value)labels.push('Check back '+showDate(fields.checkBack.value));
    if(fields.repeat.value!=='none')labels.push(fields.repeatPaused.checked?'Repeat paused':repeatLabels[fields.repeat.value]);
    $('task-schedule-summary').textContent=labels.join(' · ');
    let section=fields.section.value&&fields.section.selectedOptions[0]?.text;
    if(fields.unlinkParent){
      const follows=inherited!==undefined&&parent.listId===fields.list.value&&!fields.unlinkParent.checked;
      const hint=$('inherited-section');
      fields.section.closest('label').hidden=follows||fields.section.options.length===1;
      hint.hidden=!follows;
      if(follows){
        section=sectionName({listId:parent.listId,section:inherited})||unfiledLabel(data.list.get(parent.listId).sections);
        hint.textContent='Section · '+section+' (follows parent task)';
      }
    }
    $('task-list-summary').textContent=[listName(fields.list.value),section,fields.priority.checked?'Important':''].filter(Boolean).join(' · ');
  }
  const validateDates=()=>{
    const f=form.elements;
    f.planned.setCustomValidity(f.plannedTime.value&&!f.planned.value?'Choose a plan date or clear the start time.':'');
    f.due.setCustomValidity(f.dueTime.value&&!f.due.value?'Choose a due date or clear the due time.':'');
  };
  $('task-schedule').addEventListener('input',validateDates);
  $('task-schedule').addEventListener('change',validateDates);
  form.elements.list.addEventListener('change',()=>updateSections(form));
  form.addEventListener('change',summarize);
  validateDates();
  summarize();
  repeatPreview();
}
// Forecasts share the open task's ID. Never treat a preview as an editable occurrence.
function occurrenceLabel(task){
  const t=localPlan(task);
  const day=t.due||t.planned||t.reminder?.slice(0,10)||t.seed;
  return validDay(day)?fmt(day,{weekday:'short',month:'short',day:'numeric',...(day.slice(0,4)!==now().slice(0,4)?{year:'numeric'}:{})}):'';
}
function showRepeatPreview(id,days){
  const task=data.task.get(id);
  if(!task||!scopedActive(task))return;
  const dates=days.split(' ').filter(validDay).map(longDate);
  const current=occurrenceLabel(task);
  dialog(sheetHeader('Repeat preview')+'<div class="task-fields"><h3>'+escape(task.title)+'</h3>'+
    '<p>'+escape(dates.join(' · '))+'</p><p class="hint">'+
    (task.repeatFrom==='completion'?'Dates depend on when you finish the current task. ':'')+
    'You can edit this repeat once it becomes the current task.</p>'+
    '<div class="form-actions"><button type="button" class="quiet" data-action="close">Close</button>'+
    '<button type="button" class="outline" id="edit-current-repeat">Edit current task'+
    (current?' · '+escape(current):'')+'</button></div></div>');
  $('edit-current-repeat').onclick=()=>{
    if(!sameValue(data.task.get(id),task)){
      closeSheet();notify('This repeat changed. Open its preview again.');return;
    }
    openTask(id);
  };
}
function stepRow(s,i){
  return '<div class="step-row"><label class="step-check"><input type="checkbox" aria-label="Complete step '+(i+1)+'"'+checked(s.done)+'></label><input spellcheck="true" type="text" aria-label="Step '+(i+1)+'" maxlength="500" value="'+
  escape(s.text)+'" placeholder="Next step"><button type="button" class="icon" data-action="step-remove" aria-label="Remove step '+(i+1)+'">'+icon('x')+'</button></div>';
}
function fieldsFromForm(form,t){
  const d=new FormData(form);
  const repeatFrom=d.get('repeatFrom')||'schedule';
  // The device can change time zones while an editor or its draft is open.
  const samePlan=form.elements.planned.defaultValue===d.get('planned')&&form.elements.plannedTime.defaultValue===(d.get('plannedTime')||'');
  if(t.calendarStart&&samePlan){d.set('planned',t.planned);d.set('plannedTime',t.plannedTime);}
  const alarms=alarmEdits(t,[form.elements.reminder,...form.querySelectorAll('[name=extraReminder]')]);
  const extra=taskDetails({...t,section:d.get('section'),plannedTime:d.get('planned')?d.get('plannedTime'):'',
    ...(d.get('checkBack')||t.checkBack!==undefined?{checkBack:d.get('checkBack')||''}:{}),
    duration:Number(d.get('duration')),dueTime:d.get('due')?d.get('dueTime'):'',
    parentId:d.has('unlinkParent')?'':t.parentId,...alarms,
    habit:d.has('habit'),repeatDays:d.getAll('repeatDays').map(Number),
    repeatUntil:validDay(d.get('repeatUntil'))?d.get('repeatUntil'):'',repeatCount:Number(d.get('repeatCount')),
    repeatPaused:d.has('repeatPaused'),missed:d.get('missed')});
  const datesChanged=t.due!==d.get('due')||t.planned!==d.get('planned')||t.repeat!==d.get('repeat');
  const scheduleChanged=datesChanged||t.reminder!==alarms.reminder||t.repeatFrom!==repeatFrom||
    (t.interval||1)!==(Number(d.get('interval'))||1)||JSON.stringify(t.extraReminders||[])!==JSON.stringify(extra.extraReminders);
  const pick=d.get('dailySelection');
  return { ...t,...extra,...(pick===''||validDay(pick)?{dailySelection:pick}:{}),...(t.calendarStart&&!samePlan?{calendarStart:null}:{}),occurrenceSchedule:scheduleChanged?null:extra.occurrenceSchedule,
    agendaRank:t.planned===d.get('planned')?extra.agendaRank:0,agendaOrderDay:t.planned===d.get('planned')?extra.agendaOrderDay:'',
    title:d.get('title').replace(/[\r\n]+/g,' ').trim(),listId:d.get('list'),notes:d.get('notes'),planned:d.get('planned'),due:d.get('due'),reminder:alarms.reminder,
    ...(t.calendarAlarms?{calendarAlarms:alarms.calendarAlarms}:{}),
    priority:d.has('priority'),tags:[...new Set(d.get('tags').split(',').map(x=>x.trim().replace(/^#/, '').slice(0,50)).filter(Boolean))].slice(0,30),
    repeat:d.get('repeat'),interval:Math.max(1,Math.min(99, Number(d.get('interval'))||1)),repeatFrom,
    anchor:datesChanged?0:t.anchor,
    steps:[...form.querySelectorAll('.step-row')].map(r=>({done:r.querySelector('[type=checkbox]').checked,text:r.querySelector('[type=text]').value.trim()})).filter(s=>s.text)
  };
}
function repeatPreview(){
  const form=$('task-form');if(!form)return;
  const repeat=$('task-repeat'),frequency=form.elements.repeat.value;
  repeat.querySelector('summary').textContent=frequency==='none'?'Repeat':'Repeat · '+form.elements.repeat.selectedOptions[0].textContent;
  for(const field of repeat.querySelectorAll(':scope > :not(summary,.three),.three > label:not(:first-child)')){
    field.hidden=frequency==='none'||(field.classList.contains('repeat-days')&&frequency!=='weekly');
    for(const input of field.querySelectorAll('input,select'))input.disabled=field.hidden;
  }
  const temp=fieldsFromForm(form,form.recovery||data.task.get(form.dataset.id)),next=nextOccurrence(temp);
  $('repeat-preview').textContent=temp.repeatPaused?'Repeat paused.':next?'Next after completion · '+showDate(next.due||next.planned||next.seed):'No further occurrences.';
}
function showTaskScope(id,section,focusHeading){
  state.listSection=section==null?null:{listId:id,id:section};
  state.scope=id;state.mode='day';state.rail=false;state.limit=50;render();
  window.scrollTo(0,0);
  if(focusHeading)$('calendar-heading').querySelector('h1')?.focus({preventScroll:true});
}
function openNewSection(){
  const list=data.list.get(state.scope);
  if(!list)return;
  if(list.sections?.length>=20){notify('This list already has 20 sections. Manage them in Edit list.');return;}
  dialog(sheetHeader('Add section',list.name)+'<form id="section-form" class="task-fields" data-id="'+escape(list.id)+'">'+
    '<label>Section name<input spellcheck="true" id="section-name" name="sectionName" autocomplete="off" maxlength="60" required autofocus></label>'+
    formError()+formActions('Create section')+'</form>','section-name');
}
function sectionField(s={id:crypto.randomUUID(),name:''}){
  return '<div class="section-edit"><input spellcheck="true" name="sectionName" aria-label="Section name" data-id="'+escape(s.id)+'" maxlength="60" value="'+escape(s.name)+'">'+
    '<button type="button" class="quiet" data-action="section-up" aria-label="Move section up">'+icon('arrow-up')+'</button></div>';
}
function listGroupNames(){
  return listLayout(data.list.values(),preferences().listGroups).root.filter(row=>row.items).map(row=>row.name);
}
async function saveOrganization(form,changes,message){
  if(!changes)return;
  if(!changes.length){closeSheet();return;}
  const restore=organizationUndo(changes,data.list,preferences());
  const open=expandedGroups();
  function restoreExpansion(origins){
    for(const group of $('rail-list-rows').querySelectorAll('.list-group')){
      const name=group.dataset.listGroup;
      group.open=open.has(origins?origins.get(name):name);
    }
    rememberGroupExpansion();
  }
  await commit(changes);
  if(form.groupOrigins)restoreExpansion(form.groupOrigins);
  if(!currentSheet(form))return;
  closeSheet();
  notify(message,async()=>{
    await commit(restore(data.list,preferences()));
    restoreExpansion();
    notify('List changes undone');
  });
}
function openList(id,groupName='') {
  const l=data.list.get(id);
  dialog(sheetHeader(l?'Edit list':'New list')+'<form id="list-form" class="task-fields" data-id="'+escape(id||'')+'"><label>Name<input spellcheck="true" name="name" id="list-name" maxlength="70" required value="'+escape(l?.name||'')+'" placeholder="e.g. Groceries"></label>'+
    (!l?'<button type="button" class="quiet" data-action="list-templates">Browse list templates</button>':'')+
    '<label>Purpose (optional)<input spellcheck="true" name="purpose" maxlength="160" value="'+escape(l?.purpose)+'" placeholder="What belongs on this list?"></label>'+
    '<fieldset class="color-field"><legend>List color</legend><div class="list-colors">'+Object.entries(COLORS).map(([color,label])=>
      '<label class="color-choice"><input type="radio" name="color" value="'+color+'"'+checked(color===normalizeListColor(l?.color))+'>'+
      listDot(color)+'<span>'+label+'</span></label>').join('')+'</div></fieldset>'+
    '<label>Group<input spellcheck="true" name="group" maxlength="50" list="list-groups" autocomplete="off" value="'+escape(l?.group||groupName)+'" placeholder="Choose or type a group"></label>'+
    '<datalist id="list-groups">'+listGroupNames().map(name=>'<option value="'+escape(name)+'"></option>').join('')+'</datalist>'+
    '<fieldset class="list-section-fields"><legend>Sections</legend><div id="list-sections">'+(l?.sections||[]).map(sectionField).join('')+'</div>'+
    '<button type="button" class="quiet" data-action="section-add">'+icon('plus')+'Add section</button><p class="hint">Clear a name to remove its section.</p></fieldset>'+
    '<label>Sort tasks<select name="sort">'+[['priority','Importance, then deadline'],['manual','Manual'],['title','Task title'],['due','Deadline'],['created','Newest first'],['today',"Today’s picks first"]].map(([k,v])=>'<option value="'+k+'"'+selected(l?.sort||'priority',k)+'>'+v+'</option>').join('')+'</select></label>'+
    '<label class="check-label"><input name="favorite" type="checkbox"'+checked(l?.favorite)+'> Pin to the top of Lists</label>'+formError()+
    (l?'<div class="secondary-actions"><button type="button" class="quiet" data-action="duplicate-list" data-id="'+escape(id)+'" title="Copy saved open tasks without reminders">'+icon('folders')+'Duplicate saved list</button><button type="button" class="quiet danger" data-action="list-delete" data-id="'+escape(id)+'">'+icon('trash-2')+'Remove list</button></div>':'')+
    formActions(l?'Save list':'Create list')+'</form>','list-name');
  $('list-form').addEventListener('change',listNotes.tint);
  listNotes.tint();
}
function searchElsewhere(scope){
  if(preferences().home!=='both'||searchBoth())return '';
  return '<button type="button" class="quiet search-elsewhere" data-action="search-elsewhere" data-id="'+scope+'">'+
    'Search '+(scope==='journal'?'Journal':'Tasks')+' instead'+icon('chevron-right')+'</button>';
}
function searchBoth(){return $('search-panels')?.dataset.scope==='both';}
function openSearch(scope,filter=null,status='all',focus='',listId,tag='') {
  clearTimeout(searchTimer);
  const home=preferences().home,combined=home==='both';
  scope=combined?scope??(!state.rail&&(state.scope==='journal'||(inCalendar()&&state.calendarLayer==='journal'))?'journal':'tasks'):home;
  const journalFirst=scope==='journal';
  const scopes=combined?'<div class="search-scopes" role="group" aria-label="Search in">'+
    [['tasks','Tasks'],['journal','Journal'],['both','Both']].map(([id,label])=>'<button type="button" data-action="search-scope" data-id="'+id+'" aria-controls="'+
      (id==='both'?'search-in-tasks search-in-journal':'search-in-'+id)+'" aria-pressed="'+(scope===id)+'">'+label+'</button>').join('')+'</div>':'';
  activeFilter=filter;
  searchQuery=filter?.query||'';
  searchLimit=60;
  dialog(sheetHeader(combined?'Search':journalFirst?'Find journal entries':'Find tasks')+scopes+
    '<div id="search-panels" data-scope="'+scope+'">'+
    (tag?'<button id="search-tag" class="quiet" type="button" data-action="remove-search-tag" data-id="'+escape(tag)+'" aria-label="Remove tag filter '+escape(tag)+'">'+escape(journalHashtag(tag))+icon('x')+'</button>':'')+
    (combined||!journalFirst?'<div id="search-in-tasks"'+(journalFirst?' hidden':'')+'>'+taskSearchFields(filter,status,listId)+'</div>':'')+
    (combined||journalFirst?'<div id="search-in-journal"'+(!journalFirst?' hidden':'')+'>'+journalSearchFields()+'</div>':'')+
    '</div>',focus||(journalFirst?'journal-query':'search-field'));
  if(journalFirst)renderJournalSearch();else renderSearch(searchQuery);
}
function switchSearchScope(button) {
  if(button.getAttribute('aria-pressed')==='true')return;
  const root=$('search-panels'), scope=button.dataset.id;
  const oldInput=root.dataset.scope==='journal'?$('journal-query'):$('search-field');
  const {selectionStart,selectionEnd,value}=oldInput;
  for(const option of button.parentElement.children)option.setAttribute('aria-pressed',String(option===button));
  clearTimeout(searchTimer);
  resetRelatedSearch();
  root.dataset.scope=scope;
  $('search-in-tasks').hidden=scope==='journal';
  $('search-in-journal').hidden=scope==='tasks';
  $('journal-query').parentElement.hidden=scope==='both';
  $('search-field').placeholder=scope==='both'?'Search tasks and journal':'Tasks, notes, tags or steps';
  $('search-field').previousElementSibling.textContent=scope==='both'?'Search tasks and journal':'Search tasks';
  $('journal-query').value=$('search-field').value=searchQuery=value;
  searchLimit=scope==='both'?4:60;
  renderSearch(value);
  renderJournalSearch();
  const input=scope==='journal'?$('journal-query'):$('search-field');
  input.focus({preventScroll:true});
  input.setSelectionRange(selectionStart,selectionEnd);
}
function resetRelatedSearch(){
  clearTimeout(relatedSearchTimer);
  relatedSearchRevision++;
  const section=$('search-related');
  if(section){
    section.hidden=true;
    $('search-related-rows').replaceChildren();
    const message=$('search-status');
    message.hidden=true;
    message.className='group-empty';
  }
}
async function renderSearch(query,returningToRelated=false) {
  const panel=$('search-in-tasks');
  if(!panel||!currentSheet(panel)||panel.hidden)return;
  clearTimeout(searchTimer);
  resetRelatedSearch();
  const fields=$('filter-form').elements, list=fields.filterList.value, status=fields.filterStatus.value, important=fields.important.checked;
  fields.minutes.disabled=status==='done';
  const minutes=fields.minutes.disabled?0:fields.minutes.valueAsNumber||0;
  fields.includeUnknown.disabled=!minutes;
  const count=Number(Boolean(list))+Number(status!=='all')+Number(important)+Number(Boolean(minutes));
  $('filter-form').querySelector('.clear-search').hidden=!count&&fields.minutes.validity.valid;
  $('search-filter-count').textContent=count?[list&&(list==='inbox'?'Inbox':data.list.get(list)?.name||'List unavailable'),
    status!=='all'&&fields.filterStatus.selectedOptions[0].textContent,important&&'Important',minutes&&minutes+' min'].filter(Boolean).join(' · '):'';
  const today=now(), nextWeek=shiftDay(today,7), carry=preferences().carry;
  const accepts=t=>{
    if((!fields.minutes.disabled&&!fields.minutes.validity.valid)||!fitsTime(t,minutes,fields.includeUnknown.checked))return false;
    if(status==='all')return true;
    if(status==='done')return !!t.completed;
    if(!scopedActive(t))return false;
    if(status==='waiting')return Boolean(t.checkBack);
    if(status==='planned')return !!(t.planned||t.due);
    if(status==='suggested')return suggestedForToday(t,today,nextWeek,carry);
    return true;
  };
  const term=query.trim();
  const tag=journalKey($('search-tag')?.dataset.id||'');
  const both=searchBoth(),empty=both&&!term&&!tag;
  $('search-panels').classList.toggle('query-empty',empty);
  if(empty){
    $('search-results').replaceChildren();
    $('save-search').hidden=true;
    return;
  }
  // Typed references such as INV-2042 should only return text matches.
  const findRelated=status!=='done'&&/[a-z]{3}/i.test(term)&&!hasTaskReference(term);
  const revision=relatedSearchRevision;
  const live=()=>revision===relatedSearchRevision&&currentSheet(panel)&&!panel.hidden;
  const found=[], candidates=[], matches=taskMatcher(term,panel.searchText??=taskSearchText());
  let deadline=performance.now()+8,scanned=0,yielded=false;
  for(const saved of data.task.values()){
    if(++scanned%32===0&&performance.now()>=deadline){
      if(!yielded){
        $('search-results').replaceChildren();
        $('save-search').hidden=true;
        yielded=true;
      }
      await new Promise(resolve=>setTimeout(resolve,0));
      if(!live())return;
      deadline=performance.now()+8;
    }
    const task=localPlan(saved);
    if(task.deleted||task.skipped||!accepts(task)||(important&&!task.priority))continue;
    if(list&&(list==='inbox'?Boolean(task.listId):task.listId!==list))continue;
    if(tag&&!task.tags.some(value=>journalKey(value)===tag))continue;
    if(!term||matches(saved,listName(task.listId)))found.push(task);
    else if(findRelated&&!task.completed)candidates.push(task);
  }
  found.sort((a,b)=>Number(!!a.completed)-Number(!!b.completed)||sortTasks(a,b));
  $('save-search').hidden=both||Boolean(tag)||!activeFilter&&(!found.length||!count&&!term);
  $('search-results').innerHTML=found.slice(0,searchLimit).map(t=>row(t,'search')).join('')+
    (found.length>searchLimit?'<button type="button" class="quiet" data-action="more-results">Show more ('+searchLimit+' of '+found.length+')</button>':'');
  const message=$('search-status');
  if(!found.length&&term)$('search-results').innerHTML=searchElsewhere('journal');
  if(!found.length){
    message.textContent=candidates.length?'Finding related tasks…':'No matching tasks.';
    message.hidden=false;
  }
  if(!candidates.length)return;
  const renderRelated=async()=>{
    try{
      const hits=await relatedTasks(term,candidates,live);
      if(!live())return;
      if(hits.length){
        $('search-related-rows').innerHTML=hits.map(({task})=>row(task,'search')).join('');
        $('search-related').hidden=false;
        message.className='sr-only';
        message.textContent=hits.length+(hits.length===1?' related task':' related tasks');
        message.hidden=false;
      }else if(!found.length)message.textContent='No matching tasks.';
    }catch{
      if(live()&&!found.length)message.textContent='No text matches. Related search is unavailable.';
    }
  };
  // A related result needs to exist before its focus can be restored.
  if(returningToRelated)return renderRelated();
  relatedSearchTimer=setTimeout(renderRelated,160);
}
function stopMedia() {
  if (mediaSession?.recorder?.state==='recording') mediaSession.recorder.stop();
  mediaSession?.stream.getTracks().forEach(track=>track.stop());
  clearInterval(mediaSession?.timer);
  const session=mediaSession;
  if(session?.writer&&!session.kept)void session.writing.then(()=>session.writer.discard());
  mediaSession=null;
  stopVoice?.();stopVoice=null;
}
async function saveMedia(blob, name, mime, session) {
  if(!blob?.size&&!session.writer)throw new Error('Nothing was captured. Try again.');
  const attach=session.writer?{...await session.writer.finish(),name,mime}:
    {id:crypto.randomUUID(),name,mime,content:base64Bytes(new Uint8Array(await blob.arrayBuffer()))};
  if(mediaSession!==session){if(session.writer)await session.writer.discard();return;}
  session.kept=true;
  if(session.entryId){
    await addJournalAsset(session.entryId,attach,()=>mediaSession===session);
    if(mediaSession===session)journalFileSheet(session.entryId);
    return;
  }
  openTask(session.task.id,true);
  await stageEditorFile($('task-form'),attach);
}
async function startMedia(kind,entryId='') {
  const form=entryId?$('journal-file-controls'):$('task-form');
  if(!form)return;
  const task=entryId?null:fieldsFromForm(form,data.task.get(form.dataset.id));
  if(task&&!task.title)throw new Error('Enter a task title first.');
  const cancelAction=entryId?'journal-add-file':'task', cancelId=entryId||task.id;
  const audio=kind==='audio';
  if(!navigator.mediaDevices?.getUserMedia||(audio&&!globalThis.MediaRecorder?.isTypeSupported('audio/webm')))throw new Error(audio?'Voice recording isn’t available on this device.':'The camera isn’t available on this device.');
  let stream;
  try{
    stream=await navigator.mediaDevices.getUserMedia(audio?{audio:true}:{video:{width:{ideal:1280,max:1920},height:{ideal:720,max:1080},facingMode:{ideal:'environment'}}});
  }catch{throw new Error('Check that your '+(audio?'microphone':'camera')+' is connected and that Kritado has permission to use it.');}
  if(!form.isConnected || !$('sheet').open){stream.getTracks().forEach(t=>t.stop());return;}
  dialog(sheetHeader(audio?'Record voice note':'Take a photo')+
    (audio?'<p class="hint" id="recording-status" role="timer">Recording · 0:00</p>':'<video class="capture-media" id="camera-preview" autoplay muted playsinline></video>')+
    formError()+'<div class="form-actions"><button class="outline" data-action="'+cancelAction+'" data-id="'+escape(cancelId)+'">Cancel</button><button class="primary" data-action="save-media">'+
    (audio?'Save voice note':'Take and attach photo')+'</button></div>','sheet-title');
  const session=mediaSession={stream,task,entryId,audio,chunks:[],size:0,done:null,writing:Promise.resolve()};
  if(!audio){$('camera-preview').srcObject=stream;return;}
  try{
    const recorder=session.recorder=new MediaRecorder(stream,{mimeType:'audio/webm',audioBitsPerSecond:64000});
    recorder.ondataavailable=e=>{
      if(!e.data.size||mediaSession!==session||session.error)return;
      session.writing=session.writing.then(async()=>{
        if(mediaSession!==session||session.error)return;
        session.size+=e.data.size;
        if(session.size<=MAX_FILE){session.chunks.push(e.data);return;}
        session.writer??=partWriter(native);
        for(const piece of [...session.chunks,e.data]){
          for await(const bytes of piece.stream())await session.writer.write(bytes);
        }
        session.chunks=[];
      }).catch(error=>{
        session.error=error;
        if(recorder.state==='recording')recorder.stop();
        if(mediaSession===session)notify('Recording stopped. '+error.message);
      });
    };
    session.done=new Promise(resolve=>{
      recorder.onstop=()=>{stream.getTracks().forEach(track=>track.stop());resolve(true);};
      recorder.onerror=()=>{stream.getTracks().forEach(track=>track.stop());resolve(false);};
    });
    const started=Date.now();
    recorder.start(2000);
    session.timer=setInterval(()=>{
      const seconds=Math.floor((Date.now()-started)/1000),label=$('recording-status');
      if(label)label.textContent=recorder.state==='recording'?
        'Recording · '+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0'):'Recording stopped';
    },1000);
  }catch(error){stopMedia();throw error;}
}
async function finishMedia() {
  const session=mediaSession;
  if(!session)return;
  if(session.audio){
    if(session.recorder.state==='recording')session.recorder.stop();
    if(!await session.done)throw new Error('Could not finish the recording.');
    await session.writing;
    if(session.error)throw session.error;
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
  const focus=preferences().focus;
  clearInterval(focusInterval);
  dialog(sheetHeader('Focus')+
    '<div class="focus-clock" id="focus-clock">'+(focus?'':'25:00')+'</div>'+
    (focus?'<p class="hint">'+escape(data.task.get(focus.taskId)?.title || (focus.mode==='break'?'Break':'Focus session'))+'</p>'+
      '<button class="primary" data-action="focus-stop">Finish session</button>':
      '<form id="focus-form"><div class="form-grid"><label>Minutes<input name="minutes" type="number" min="1" max="180" value="25" required></label>'+
      '<label>Task<select name="task"><option value="">No task</option>'+tasks().filter(scopedActive).sort(sortTasks).map(t=>
        '<option value="'+escape(t.id)+'"'+selected(t.id,taskId)+'>'+escape(t.title)+'</option>').join('')+'</select></label></div>'+
      '<div class="settings-controls"><button class="primary" type="submit">Start focus</button><button type="button" class="outline" data-action="focus-break">Start 5-minute break</button></div></form>')+
    formError(),'sheet-title');
  if(focus){
    const paint=()=>{
      if(!$('focus-clock')){clearInterval(focusInterval);return;}
      const seconds=Math.max(0,Math.ceil((focus.until-Date.now())/1000));
      $('focus-clock').textContent=seconds?String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0'):'Time’s up';
    };
    paint();focusInterval=setInterval(paint,1000);
  }else{
    const minutes=$('focus-form').elements.minutes;
    minutes.oninput=()=>$('focus-clock').textContent=minutes.validity.valid?String(minutes.valueAsNumber).padStart(2,'0')+':00':'–:––';
  }
}
async function startFocus(mode,minutes,taskId='') {
  const started=Date.now();
  await commit([put('settings',{...preferences(),focus:{mode,taskId,started,until:started+minutes*60000}})]);
  openFocus();
  if(isAndroid||isIOS)await checkAlertAccess();
}
function syncDay() {
  const today=now();
  if(today===state.day)return;
  state.day=today;
  todayFilter='all';
  if(state.followToday&&state.scope==='journal'&&journalNeedsChoice()){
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
  refreshTodayDeadlines();
  if(state.ready&&!state.busy&&carryoverDay!==state.day){
    carryoverDay=state.day;
    if(preferences().carry==='move')void work(applyCarryover);
  }
}

async function applyCarryover() {
  const today=now();
  if(preferences().carry!=='move' || (preferences().vacationUntil && today<=preferences().vacationUntil)) return;
  const moved=tasks().filter(t=>scopedActive(t)&&t.planned&&localPlan(t).planned<today);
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
  if(welcomeStep<0){
    const taskLabel=data.task.size?'Add a task':'Add my first task';
    const journalLabel=data.journal.size?'Write an entry':'Write my first entry';
    dialog(sheetHeader('Welcome to Kritado')+'<div id="welcome-flow">'+homeField(welcomeHome,true)+
      '<div class="welcome-start">'+
      (welcomeHome==='journal'?'':'<button type="button" class="primary" data-action="welcome-task">'+taskLabel+'</button>')+
      (welcomeHome==='tasks'?'':'<button type="button" class="'+(welcomeHome==='journal'?'primary':'quiet')+
        '" data-action="welcome-journal">'+journalLabel+'</button>')+'</div>'+formError()+
      '<footer class="welcome-actions"><button type="button" class="quiet" data-action="welcome-next">Try an example</button><button type="button" class="quiet" data-action="feature-guide">Browse feature guide</button>'+
      '<button type="button" class="quiet" data-action="welcome-finish">Skip guide</button></footer></div>',undefined,'welcome-open');
    return;
  }
  const replay=Boolean(settingsOrigin||$('settings-form'));
  const steps=activeWelcomeSteps(welcomeHome),step=steps[welcomeStep], last=welcomeStep===steps.length-1;
  dialog(sheetHeader(step.title,'Step '+(welcomeStep+1)+' of '+steps.length)+
    '<div id="welcome-flow">'+(welcomeStep===0&&!replay?homeField(welcomeHome,true):'')+'<p class="welcome-instructions">'+escape(step.instructions)+'</p>'+
    '<section class="welcome-example" aria-label="Practice example"><div class="welcome-example-label">'+
    icon(welcomeHome==='journal'||welcomeHome==='both'&&welcomeStep===0?'notebook-pen':'calendar-days')+'<span id="welcome-practice-note">This example won’t change your tasks or journal.</span></div>'+
    '<div id="welcome-result" aria-live="polite">'+welcomeExample(welcomeHome,welcomeStep,welcomeDate,welcomeTried)+'</div>'+
    '<button type="button" id="welcome-try" class="outline" data-action="welcome-try" aria-describedby="welcome-practice-note">'+
    (welcomeTried.has(welcomeStep)?step.returnAction||'Reset example':step.action)+'</button></section>'+
    formError()+'<footer class="welcome-actions"><button type="button" class="quiet" data-action="feature-guide">Browse feature guide</button>'+
    (last||replay?'':'<button type="button" class="quiet welcome-skip" data-action="welcome-finish">Skip guide</button>')+
    (replay&&!welcomeStep?'':'<button type="button" class="outline" data-action="welcome-back">Back</button>')+
    '<button type="button" class="primary" data-action="'+(last?'welcome-finish':'welcome-next')+'">'+
    (last?(replay?'Done':'Start using Kritado'):'Next')+'</button></footer></div>','sheet-title','welcome-open');
}

function openWelcome(practice=false) {
  welcomeStep=practice?0:-1;welcomeHome=$('settings-form')?.elements.home.value||preferences().home;
  welcomeDate=now();
  welcomeTried.clear();
  showWelcome();
}

function finishWelcome(capture='') {
  if(!welcomeIsOpen()||state.busy)return;
  if(settingsOrigin){settingsBack();return;}
  const changed=welcomeHome!==preferences().home;
  const flow=$('welcome-flow');
  const leave=()=>{
    if(!currentSheet(flow))return;
    if(changed||capture){applyHome();render();}
    if(capture==='journal'){startWriting(now());return;}
    if(capture==='task')sheetReturn=$('inline-title');
    closeSheet();
    if(capture==='task')sheetReturn.focus();
  };
  if(preferences().welcomeSeen&&!changed){leave();return;}
  const controls=flow.closest('dialog').querySelectorAll('button,select');
  for(const control of controls)control.disabled=true;
  flow.setAttribute('aria-busy','true');
  void work(async()=>{
    await commit([changedSettings({welcomeSeen:true,...(changed?{home:welcomeHome}:{})})]);
    leave();
  }).finally(()=>{
    flow.removeAttribute('aria-busy');
    for(const control of controls)control.disabled=false;
  });
}

async function browseFeatureGuide(trigger){
  const home=trigger.closest('#welcome-flow')?welcomeHome:($('settings-form')?.elements.home.value||preferences().home);
  const platform=isMac?'mac':isIOS?'ios':isAndroid?'android':isWindows?'windows':'trial';
  const [{openFeatureGuide},sync,todoImport]=await Promise.all([
    import('./feature-guide.js'),
    isIOS?native('oneDriveCapability').catch(()=>false):isAndroid||isWindows,
    isIOS?native('microsoftTodoCapability').catch(()=>false):isAndroid||isWindows
  ]);
  if(trigger.isConnected&&trigger.getClientRects().length&&$('sheet').open){
    openFeatureGuide(trigger,home,platform,{sync,todoImport,assistant:assistantAvailable});
  }
}

function offerWelcome(...launches) {
  const launchedIntoAction=launches.some(launch=>launch?.event&&launch.event!=='resumed');
  if(!launchedIntoAction&&!$('sheet').open&&!drafts.size&&Object.values(data).every(records=>records.size===0))openWelcome();
}

function applyHome(){
  journalReturn=null;journalEntrySource=null;journalEntryId='';journalEditingId='';resetJournalReview();journalView='timeline';
  Object.assign(state,{scope:preferences().home==='journal'?'journal':'all',mode:'day',date:now(),followToday:true,rail:false});
}
function homeField(value,welcome=false){
  return '<label>Home workspace<select name="home"'+(welcome?' aria-describedby="home-explanation"':'')+'>'+(welcome?'<optgroup label="Choose what opens first">':'')+[['both','Tasks + Journal'],['tasks','Tasks'],['journal','Journal']].map(([key,label])=>
    '<option value="'+key+'"'+selected(value,key)+'>'+label+'</option>').join('')+(welcome?'</optgroup>':'')+'</select></label>'+
    (welcome?'<p id="home-explanation" class="hint">Choose what you see when you open Kritado. You can change this in Settings.</p>':'');
}
let syncRenderFrame=0;
const backupSavedActions=new WeakMap();
async function protectJournalDrafts(drop){
  if(!drop.some(row=>row.kind==='attachment'||row.kind==='journal'))return;
  if(!draftsReady)throw Error('Open Drafts to recover your writing before syncing deletions.');
  if(!journal.pending.size)return;
  if(await journal.preserveDraftFiles(drop,native))render();
  if(!await checkpointJournalDrafts()&&!await persistDrafts())throw Error('Sync paused. Save your journal draft before syncing deletions.');
}
function reminderPrivacy(){
  const form=$('settings-form')||settingsOrigin?.form;
  return form?.elements.private.checked??preferences().reminderPrivacy;
}
// Refresh one saved setting while preserving the other pending choices behind Workspace sync.
function refreshSavedSetting(form,name,value){
  const initial=new URLSearchParams(form.dataset.initialValues), field=form.elements[name];
  if(field.type==='checkbox'){
    if(value)initial.set(name,field.value);else initial.delete(name);
    field.checked=value;
  }else{
    if(field.value!==initial.get(name))return;
    initial.set(name,value);
    field.value=value;
  }
  initial.sort();
  form.dataset.initialValues=initial.toString();
  field.dispatchEvent(new Event('change',{bubbles:true}));
}
async function setReminderPrivacy(hidden){
  const form=settingsOrigin?.form;
  if(preferences().reminderPrivacy!==hidden){
    if(state.busy)throw Error('Finish saving before connecting.');
    await persist([changedSettings({reminderPrivacy:hidden})]);
  }
  if(form)refreshSavedSetting(form,'private',hidden);
}
const cloudSync=oneDriveSettings({reminderPrivacy,setReminderPrivacy,beforeDrop:protectJournalDrafts,saveBeforeReset:action=>backupSavedActions.set(backupPassword(false,true),action),dialog:settingsDialog('sync-open'),header:sheetHeader,escape,onApplied:(upsert,drop)=>{
  applyWorkspaceChanges(upsert,drop,(previous,next)=>journal.recordChanged(previous,next));
  if(settingsOrigin?.form&&upsert.some(r=>r.kind==='settings'))
    refreshSavedSetting(settingsOrigin.form,'backupInterval',preferences().backupInterval);
  if(undo)notify('Workspace refreshed');
  missedDirty=true;
  if(!syncRenderFrame)syncRenderFrame=requestAnimationFrame(()=>{syncRenderFrame=0;render();refreshMissed();});
},
  canApply:()=>state.ready&&!state.busy&&!editor&&journal.status(journalEntryId)!=='saving'&&!$('journal-leave').open&&(!$('sheet').open||Boolean($('onedrive-panel')))});
function settingsSection(key,title){
  return '<details class="settings-section" data-panel="'+key+'"><summary data-action="settings-panel"><span>'+title+'</span>'+
    (key==='appearance'?'<small id="settings-appearance-value"></small>':'')+'</summary>';
}
const settingsTrail='<nav id="settings-path" aria-label="Settings location" hidden></nav>';
function settingsNames(form){
  const section=form.querySelector('.settings-section[open]>summary>span');
  const detail=form.querySelector('.settings-detail-current>summary');
  return ['Settings',section?.textContent,detail?.textContent.trim()].filter(Boolean);
}
function showSettingsTrail(ancestors){
  const path=$('settings-path');
  path.hidden=!ancestors.length;
  path.innerHTML=ancestors.map((name,level)=>'<button type="button" class="quiet" data-action="settings-back" data-level="'+level+'"'+
    (level===ancestors.length-1?' id="settings-back"':'')+' aria-label="Back to '+escape(name)+'">'+icon(level?'chevron-right':'chevron-left')+escape(name)+'</button>').join('');
}
function keepSheetPage(trigger){
  const title=$('sheet-title').textContent, scroll=$('sheet').scrollTop;
  const content=document.createDocumentFragment();
  content.append(...$('sheet-content').childNodes);
  return {title,scroll,content,trigger,importDraft};
}
function settingsRouteOrigin(route,nested){
  const form=$('settings-form'), selector='[data-action="'+route+'"]';
  const trigger=form?.contains(document.activeElement)&&document.activeElement.matches(selector)
    ?document.activeElement:[...form?.querySelectorAll(selector)||[]].find(button=>button.getClientRects().length);
  // Keep the live form, including uncommitted choices and its change listeners, until Back.
  if(trigger?.getClientRects().length)return {route,form,names:settingsNames(form),parents:[],...keepSheetPage(trigger)};
  if(settingsOrigin?.route!==route)return null;
  if(nested)settingsOrigin.parents.push(keepSheetPage(
    $('sheet-content').contains(document.activeElement)?document.activeElement:$('sheet-title')));
  else settingsOrigin.parents.length=0;
  return settingsOrigin;
}
function settingsDialog(route){
  return (content,focus,nested)=>dialog(content,focus,route,nested);
}

function refreshAssistantBooks(access){
  // Grants are local. Membership can change independently on another device.
  const grants=access?.enabled?access.connections:[];
  bookGrants=grants.filter(g=>g.bookId);
  const muted=new Set(grants.filter(g=>g.muted).map(g=>g.bookId));
  projectBookIds=[...new Set(grants.map(g=>g.bookId).filter(id=>id&&!muted.has(id)))];
  return projectBookIds;
}
async function assistantAvailability(){
  if(!installedApp)return;
  try{
    const info=await native('assistantInfo');
    isMac=info?.mac===true;
    assistantAvailable=!!info?.available;
    refreshAssistantBooks(assistantAvailable&&info.state?JSON.parse(info.state):null);
  }catch{assistantAvailable=false;refreshAssistantBooks(null);}
}
function assistants(){
  return assistantModule??=import('./assistant-ui.js').then(({assistantPanel})=>assistantPanel({
    data,native,commit,notify,work,refresh:refreshAssistantBooks,carry:()=>preferences().carry!=='hide',
    busy:(undoing,rows)=>!!(journalEditingId||editor||!state.ready||!draftsReady||
      rows.some(r=>r.kind==='journal'?journal.pending.has(r.value.id):r.kind==='task'&&taskInUse(r.value.id,undoing))||
      $('sheet').open&&(!undoing||!$('assistant-panel'))),
    draw:html=>settingsDialog('assistant-access')(sheetHeader('Assistant access')+html,'sheet-title')
  }));
}
async function handleAssistant(event){
  let result={ok:false,error:'busy'};
  if(assistantAvailable&&hostReady&&state.ready&&!state.busy){
    await work(async()=>{
      try{result=await (await assistants()).run(event);}
      catch{result={ok:false,error:'unavailable'};}
    });
  }
  await native('assistantReply',{ticket:event.ticket,result}).catch(()=>{});
}
async function projectBrief(button){
  const content=button.nextElementSibling;
  if(!content.hidden){
    content.hidden=true;content.replaceChildren();button.setAttribute('aria-expanded','false');return;
  }
  const projects=await (await assistants()).projects();
  if(!button.isConnected)return;
  const previews=preferences().journalPreviews;
  content.innerHTML=projects.map(({book,entry})=>'<button class="quiet" data-action="brief-book" data-id="'+escape(book.id)+'">'+
    escape(book.name)+' · '+escape(showDate(entry.day))+'</button>'+
    (previews?'<p class="hint">'+escape(previewSlice(mediaText(entry,()=>null).split('\n\n',1)[0],0,360))+'</p>':'')
  ).join('')||'<p class="hint">No project updates yet.</p>';
  content.hidden=false;button.setAttribute('aria-expanded','true');
}
function openActivity(){
  const home=preferences().home, showTasks=home!=='journal', showJournal=home!=='tasks';
  const today=now();
  const days=activityDays(today,showTasks?data.task.values():[],showJournal?journal.search('',shiftDay(today,-27),today,Infinity):[]);
  const dates=[...days.keys()], weeks=[0,7,14,21].map(i=>dates.slice(i,i+7));
  const counts=weeks.map(week=>week.reduce((total,day)=>{
    total.created+=days.get(day).created.length;total.completed+=days.get(day).completed.length;return total;
  },{created:0,completed:0}));
  const max=Math.max(1,...counts.flatMap(week=>[week.created,week.completed]));
  const journalDays=dates.filter(day=>days.get(day).entries.length);
  const interval=week=>week[0].slice(0,7)===week[6].slice(0,7)
    ?showDate(week[0])+'–'+fmt(week[6],{day:'numeric'}):showDate(week[0])+' – '+showDate(week[6]);
  const linked=showTasks&&showJournal?journalDays.flatMap(day=>days.get(day).entries).filter(entry=>
    entry.taskIds?.some(id=>{const task=data.task.get(id);return task&&!task.deleted;})):[];
  const charts=(showTasks?'<section><h3>Tasks</h3><div class="activity-legend"><span>Created</span><span>Completed</span></div>'+
    weeks.map((week,i)=>'<button class="activity-week" data-week="'+i+'" aria-label="'+escape(interval(week)+', '+counts[i].created+' created, '+counts[i].completed+' completed')+'">'+
      '<span>'+escape(interval(week))+'</span><span class="activity-bars">'+['created','completed'].map(key=>
        '<span><meter class="'+key+'" min="0" max="'+max+'" value="'+counts[i][key]+'"></meter><b>'+counts[i][key]+'</b></span>').join('')+'</span></button>').join('')+'</section>':'')+
    (showJournal?'<section><h3>Journal</h3><p class="hint">'+journalDays.length+' of 28 days with entries</p><div class="activity-days">'+
      dates.slice(0,7).map(day=>'<span aria-hidden="true">'+escape(fmt(day,{weekday:'short'}))+'</span>').join('')+dates.map(day=>{
      const n=days.get(day).entries.length;
      return '<button data-day="'+day+'" class="'+(n?'has-entries':'')+'" aria-label="'+escape(longDate(day)+', '+n+(n===1?' entry':' entries'))+'"'+(n?'':' disabled')+'>'+Number(day.slice(-2))+'</button>';
    }).join('')+'</div></section>':'')+(linked.length?'<button class="quiet activity-linked">Entries with linked tasks · '+linked.length+'</button>':'');
  const draw=settingsDialog('activity');
  const hasActivity=journalDays.length||counts.some(week=>week.created||week.completed);
  const empty=home==='journal'?'Saving an entry adds its date here.':home==='tasks'?'Creating or completing a task adds it here.':
    'Create a task or save a journal entry to see it here.';
  draw(sheetHeader('Activity')+'<div id="activity-report"><p class="hint">Last four weeks · '+escape(showDate(dates[0])+' – '+showDate(dates[27]))+'</p>'+
    (hasActivity?charts:'<p>No activity in this period. '+empty+'</p>')+'</div>');
  $('activity-report').onclick=event=>{
    const button=event.target.closest('button');
    if(!button)return;
    const week=weeks[button.dataset.week], day=button.dataset.day;
    const groups=[];
    if(week){
      for(const [key,title] of [['created','Created'],['completed','Completed']]){
        groups.push({title,rows:week.flatMap(d=>days.get(d)[key]).sort((a,b)=>b[key]-a[key]).map(t=>({kind:'task',id:t.id,label:t.title,detail:listName(t.listId)}))});
      }
    }else{
      const entries=day?days.get(day).entries:linked;
      for(const entry of [...entries].sort((a,b)=>b.day.localeCompare(a.day)||b.created-a.created)){
        const detail=showTasks?(entry.taskIds||[]).map(id=>data.task.get(id)).filter(t=>t&&!t.deleted):[];
        groups.push({title:longDate(entry.day)+' · '+recordClock(entry),rows:[{kind:'journal-view-entry',id:entry.id,label:entry.title||journalKind(entry)},
          ...detail.map(t=>({kind:'task',id:t.id,label:t.title,detail:'Linked task'}))]});
      }
    }
    const title=week?interval(week):day?longDate(day):'Entries with linked tasks';
    draw(sheetHeader(title)+'<div id="activity-details"></div>',null,true);
    let limit=button.activityLimit||50;
    function renderRows(){
      $('activity-details').activitySource={week:button.dataset.week,day,limit};
      let remaining=limit;
      const markup=[];
      for(const group of groups){
        if(!remaining)break;
        const shown=group.rows.slice(0,remaining);
        markup.push('<section><h3>'+escape(group.title)+'</h3>'+(shown.length?shown.map(row=>'<button class="activity-record" data-action="'+row.kind+'" data-id="'+escape(row.id)+'">'+
          '<strong>'+escape(row.label)+'</strong>'+(row.detail?'<span>'+escape(row.detail)+'</span>':'')+'</button>').join(''):'<p class="hint">No tasks in this week.</p>')+'</section>');
        remaining-=shown.length;
      }
      const more=groups.reduce((n,group)=>n+group.rows.length,0)>limit;
      $('activity-details').innerHTML=markup.join('')+(more?'<button class="quiet activity-more">Show more</button>':'');
      if(more)$('activity-details').querySelector('.activity-more').onclick=()=>{limit+=50;renderRows();};
    }
    renderRows();
  };
}
function restoreSettingsPage(){
  const page=settingsOrigin.parents.pop()||settingsOrigin;
  if(page===settingsOrigin)settingsOrigin=null;
  importDraft=page.importDraft;fileDraft=null;
  clearInterval(focusInterval);focusInterval=0;
  $('sheet-content').replaceChildren(page.content);
  $('sheet').classList.remove('welcome-sheet');
  $('sheet').scrollTop=page.scroll;
  applyTheme();
  page.trigger.focus({preventScroll:true});
}
function settingsBack(level){
  if(!$('sheet').open)return false;
  if(level!==undefined){
    // A breadcrumb can skip intermediate pages. Restore each live page through its own Back action.
    let depth=$('settings-path')?.children.length||0;
    while(depth>level){
      if(!settingsBack())break;
      const next=$('settings-path')?.children.length||0;
      if(next>=depth)break;
      depth=next;
    }
    return true;
  }
  if(settingsOrigin){restoreSettingsPage();return true;}
  const choices=$('settings-choices');
  if(choices){
    const trigger=$(choices.dataset.trigger), form=$('settings-form');
    choices.remove();
    form.hidden=false;
    const names=settingsNames(form);
    $('sheet-title').textContent=names.pop();
    showSettingsTrail(names);
    $('sheet').scrollTop=Number(trigger.dataset.scroll)||0;
    trigger.focus({preventScroll:true});
    return true;
  }
  if($('settings-form')?.hasAttribute('data-detail')){showSettingsDetail(null);return true;}
  if($('settings-form')?.dataset.panel){showSettingsPanel(null);return true;}
  return false;
}
function setupSettingsChoices(form){
  for(const [index,select] of [...form.querySelectorAll('label>select')].entries()){
    const label=select.parentElement, title=label.firstChild.textContent.trim();
    const trigger=document.createElement('button'), name=document.createElement('span'), value=document.createElement('span');
    trigger.type='button';
    trigger.id='preference-'+(select.name||index);
    trigger.className='settings-choice-trigger';
    name.textContent=title;
    value.className='preference-value';
    const refresh=()=>{value.textContent=select.selectedOptions[0]?.textContent||'';};
    refresh();
    select.addEventListener('change',refresh);
    trigger.append(name,value);
    label.replaceWith(trigger,select);
    select.hidden=true;
    select.setAttribute('aria-label',title);
    trigger.onclick=()=>{
      const sheet=$('sheet'), choices=document.createElement('div');
      choices.id='settings-choices';
      choices.dataset.trigger=trigger.id;
      choices.setAttribute('role','group');
      choices.setAttribute('aria-labelledby','sheet-title');
      explainSettingsChoice(choices,trigger);
      const list=document.createElement('div');
      list.className='preference-options';
      choices.append(list);
      for(const option of select.options){
        const button=document.createElement('button');
        button.type='button';
        button.textContent=option.textContent;
        button.value=option.value;
        button.disabled=option.disabled;
        button.tabIndex=option.selected?0:-1;
        button.setAttribute('aria-pressed',String(option.selected));
        list.append(button);
      }
      showSettingsTrail(settingsNames(form));
      trigger.dataset.scroll=sheet.scrollTop;
      form.hidden=true;
      form.after(choices);
      $('sheet-title').textContent=title;
      sheet.scrollTop=0;
      choices.querySelector('[aria-pressed=true]')?.focus();
      choices.onclick=e=>{
        const button=e.target.closest('button');
        if(!button||button.disabled)return;
        select.value=button.value;
        select.dispatchEvent(new Event('change',{bubbles:true}));
        settingsBack();
      };
      let prefix='', typedAt=0;
      choices.onkeydown=e=>{
        const buttons=[...choices.querySelectorAll('button:enabled')], current=buttons.indexOf(e.target);
        if(current<0||e.altKey||e.ctrlKey||e.metaKey)return;
        let next;
        if(e.key==='ArrowDown')next=(current+1)%buttons.length;
        else if(e.key==='ArrowUp')next=(current+buttons.length-1)%buttons.length;
        else if(e.key==='Home')next=0;
        else if(e.key==='End')next=buttons.length-1;
        else if(e.key.length===1&&e.key!==' '){
          const now=performance.now(), key=e.key.toLocaleLowerCase();
          prefix=now-typedAt<700?prefix+key:key;
          typedAt=now;
          const index=buttons.findIndex(button=>button.textContent.toLocaleLowerCase().startsWith(prefix));
          if(index<0)return;
          next=index;
        }
        else return;
        e.preventDefault();buttons[current].tabIndex=-1;buttons[next].tabIndex=0;buttons[next].focus();
      };
    };
  }
}
function showSettingsPanel(section){
  const form=$('settings-form'), previous=form.querySelector('.settings-section[open]');
  if(form.hasAttribute('data-detail'))showSettingsDetail(null);
  if(!previous)form.dataset.indexScroll=$('sheet').scrollTop;
  if(previous)previous.open=false;
  if(section){
    section.open=true;
    form.dataset.panel=section.dataset.panel;
    $('sheet-title').textContent=section.querySelector('summary>span').textContent;
  }else{
    delete form.dataset.panel;
    $('sheet-title').textContent='Settings';
  }
  showSettingsTrail(section?['Settings']:[]);
  $('sheet').scrollTop=section?0:Number(form.dataset.indexScroll)||0;
  (section?$('sheet-title'):previous?.querySelector('summary'))?.focus({preventScroll:true});
}
function showSettingsDetail(detail){
  const form=$('settings-form'), previous=form.querySelector('.settings-detail-current');
  if(previous){
    previous.open=false;
    previous.classList.remove('settings-detail-current');
    for(const el of form.querySelectorAll('.settings-detail-path'))el.classList.remove('settings-detail-path');
  }
  form.toggleAttribute('data-detail',!!detail);
  if(detail){
    detail.dataset.scroll=$('sheet').scrollTop;
    detail.open=true;
    detail.classList.add('settings-detail-current');
    for(let el=detail.parentElement;el&&!el.classList.contains('settings-section');el=el.parentElement)el.classList.add('settings-detail-path');
  }
  const names=settingsNames(form);
  $('sheet-title').textContent=names.pop();
  showSettingsTrail(names);
  $('sheet').scrollTop=detail?0:Number(previous?.dataset.scroll)||0;
  (detail?$('sheet-title'):previous?.querySelector('summary'))?.focus({preventScroll:true});
}
function widgetSettings(){
  if(!installedApp)return '';
  const pin=(kind,title)=>isAndroid||isIOS?'<button type="button" class="outline" data-action="pin-capture-widget" id="pin-'+kind+'-widget" data-id="'+kind+'">'+title+'</button>':'';
  return settingsSection('widgets','Widgets')+'<div class="settings-fields">'+
    '<div class="settings-controls" data-task-settings>'+
    (isIOS?'<p>To show a list in a widget, open the list and choose List actions → Task list widget.</p>':
      '<button type="button" class="outline" data-action="widget">Task list widget</button>')+pin('next','Next up widget')+pin('task','Add task widget')+'</div>'+
    '<div class="settings-controls" data-both-settings>'+pin('capture','Quick capture widget')+'</div>'+
    '<div class="settings-controls" data-journal-settings>'+pin('journal','Write journal widget')+
    '<button type="button" class="outline" data-action="sticky-style">Sticky note appearance</button>'+
    '<button type="button" class="outline" data-action="journal-tag-widget">Tag widget</button></div></div></details>';
}
function openSettings() {
  const pref=preferences();
  dialog(settingsTrail+sheetHeader('Settings')+'<form id="settings-form"><h3 class="settings-group">Preferences</h3><div class="settings-home">'+homeField(pref.home)+'</div>'+
    settingsSection('appearance','Appearance')+'<div class="settings-fields"><div class="appearance-preview" role="img" aria-label="Preview of selected and completed tasks and a journal entry">'+
    '<strong>'+icon('circle')+'Water the herbs</strong><s>'+icon('circle-check')+'Plant the basil</s><p>'+icon('book-open')+'Two new leaves this morning.</p></div>'+
    '<fieldset class="color-field"><legend>Color theme <span id="settings-palette-name"></span></legend><div class="palettes">'+
    Object.entries(APP_PALETTES).map(([key,name])=>'<label class="palette-choice" data-palette="'+key+'" title="'+escape(name)+'">'+
      '<input type="radio" name="palette" value="'+key+'"'+checked(key===pref.palette)+'>'+
      '<span class="palette-swatch" aria-hidden="true"></span><span class="sr-only">'+escape(name)+'</span></label>').join('')+'</div></fieldset>'+
    '<label>Display mode<select name="theme"><option value="system"'+selected(pref.theme,'system')+'>System</option>'+
    '<option value="light"'+selected(pref.theme,'light')+'>Light</option><option value="dark"'+selected(pref.theme,'dark')+'>Dark</option></select></label>'+
    '<label>Font<select name="fontFamily">'+Object.entries(UI_FONTS).map(([key,label])=>'<option value="'+key+'"'+selected(normalizeFont(pref.fontFamily),key)+'>'+label+'</option>').join('')+'</select></label>'+
    '<label>Density<select name="density"><option value="comfortable"'+selected(pref.density,'comfortable')+'>Comfortable</option><option value="compact"'+selected(pref.density,'compact')+'>Compact</option></select></label>'+
    '<div class="settings-toggles"><label class="check-label"><input name="highContrast" type="checkbox"'+checked(pref.highContrast)+'> High contrast</label>'+
    '<label class="check-label"><input name="largeText" type="checkbox"'+checked(pref.largeText)+'> Larger text</label>'+
    '<label class="check-label" data-task-settings><input name="calendarListColors" type="checkbox"'+checked(pref.calendarListColors!==false)+'> List colors on calendar</label></div></div></details>'+
    settingsSection('planning','Planning')+'<div class="settings-fields">'+
    '<label>First day of the week<select name="firstDay">'+[['locale','System region'],['mon','Monday'],['sun','Sunday']].map(([k,v])=>
      '<option value="'+k+'"'+selected(pref.firstDay,k)+'>'+v+'</option>').join('')+'</select></label>'+
    '<div class="settings-fields" data-task-settings>'+
    '<label>Completion sound<select name="completionSound"><option value="silent">Silent</option><option value="tap">Soft tap</option><option value="chime">Chime</option></select></label>'+
    (mobileHaptics()?'<label class="check-label"><input name="completionHaptic" type="checkbox"'+checked(feedback.haptic())+'> Light haptic</label>':'')+
    '<label class="check-label"><input name="smartCapture" type="checkbox"'+checked(pref.smartCapture)+'> Recognize fields in new task titles</label>'+
    '<label class="check-label"><input name="keepCaptureText" type="checkbox"'+checked(pref.keepCaptureText)+'> Keep recognized words in the task title</label>'+
    '<label>Default list for Quick Add<select name="defaultList">'+options(pref.defaultList)+'</select></label>'+

    '<label>Unfinished plans<select name="carry">'+[['show','Show in Missed plans'],['hide','Hide on Today'],['move','Move to today automatically']].map(([k,v])=>
      '<option value="'+k+'"'+selected(pref.carry,k)+'>'+v+'</option>').join('')+'</select></label>'+
    '</div></div></details>'+settingsSection('journal','Journal')+'<div class="settings-fields">'+
    '<label class="check-label"><input name="journalPreviews" type="checkbox"'+checked(pref.journalPreviews)+'> Show journal previews</label>'+
    '</div></details><h3 class="settings-group" id="device-group">This device</h3>'+(isMac?'':widgetSettings())+
    settingsSection('reminders','Reminders')+'<div class="settings-fields">'+
    (!installedApp?'<p class="hint">Try the reminder settings here. Install Kritado to receive notifications.</p>':'')+
    '<label class="check-label"><input name="private" type="checkbox"'+checked(pref.reminderPrivacy)+'> Hide task titles in reminder notifications</label>'+
    '<div class="form-grid"><div><label>Quiet hours start<input type="time" name="quietStart" value="'+escape(pref.quietStart)+'"></label></div>'+
    '<div><label>Quiet hours end<input type="time" name="quietEnd" value="'+escape(pref.quietEnd)+'"></label></div></div>'+
    '<label>Pause reminders through<input type="date" name="vacationUntil" value="'+escape(pref.vacationUntil)+'"></label>'+    '<p id="notification-status" class="hint" aria-live="polite"></p><button type="button" class="outline" data-action="notifications">Check reminders</button>'+
    (isIOS?'<p class="hint">Tap an iOS notification to open its task. Complete or reschedule it in Kritado. Reopen the app to queue later reminders when more than 64 are due. iOS does not keep a missed-reminder list.</p>':'')+
    (isWindows?'<button type="button" class="outline" id="after-quit" data-action="reminder-wake" disabled>Reminders after Quit</button>':'')+
    '</div></details><h3 class="settings-group">Workspace data</h3>'+
    '<button type="button" class="settings-route" data-action="activity">Activity</button>'+
    '<button type="button" class="settings-route" data-action="sync-open">Workspace sync</button>'+
    settingsSection('backups','Backups and imports')+'<div class="settings-fields">'+
    '<p class="hint" id="last-backup">'+escape(backupStatus(pref))+'</p>'+
    '<label>Remind me to export<select name="backupInterval">'+[[0,'Off'],[7,'Weekly'],[30,'Every 30 days'],[90,'Every 90 days']].map(([n,label])=>
      '<option value="'+n+'"'+selected(pref.backupInterval,n)+'>'+label+'</option>').join('')+'</select></label>'+
    '<div class="settings-controls">'+
    (installedApp?'<h3 class="settings-group">Protect this workspace</h3><button type="button" class="outline" data-action="protected-backup">Save protected backup</button>':'')+
    '<h3 class="settings-group">Export a readable copy</h3><button type="button" class="outline" data-action="backup">Export readable backup</button>'+
    '<div class="settings-fields" data-task-settings><button type="button" class="outline" data-action="export-csv">Export task CSV</button>'+notesExportOptions()+'</div>'+
    (installedApp?'<h3 class="settings-group">Restore on this device</h3><button type="button" class="outline" data-action="import">Restore backup</button>'+
      '<button type="button" class="outline" data-action="recovery-open">Recovery points</button>':'')+
    '</div><div class="settings-controls" data-task-settings><h3 class="settings-group">Import tasks</h3>'+
    '<button type="button" class="outline" data-action="ms-todo">Microsoft To Do</button>'+
    '<button type="button" class="outline" data-action="import-tasks">Import CSV or text</button>'+
    '<button type="button" class="outline" data-action="import-calendar">Import calendar file</button></div>'+
    '</div></details><h3 class="settings-group">Support</h3>'+settingsSection('help','Help &amp; privacy')+'<div class="settings-fields">'+
    '<div class="settings-controls"><button type="button" class="outline" data-action="welcome-open">Getting started</button><button type="button" class="quiet" data-action="feature-guide">Browse feature guide</button>'+
    '<button type="button" class="outline privacy-link" data-action="privacy">Privacy policy</button></div>'+
    (assistantAvailable?'<button type="button" class="settings-route" data-action="assistant-access">Assistant access</button><p class="hint">Choose what connected tools can read or change on this device.</p>':'')+'</div></details>'+
    formError()+formActions('Save settings')+'</form>','sheet-title');
  const form=$('settings-form');
  form.elements.completionSound.value=feedback.sound();
  form.elements.completionSound.addEventListener('change',event=>{
    void feedback.playSound(feedback.prepareSound(event.target.value)).catch(()=>{});
  });
  for(const detail of form.querySelectorAll('.notes-export'))detail.querySelector('summary').dataset.action='settings-detail';
  setupSettingsChoices(form);
  setupSettingsHelp(form);
  const refreshBackupStatus=()=>{
    form.querySelector('#last-backup').textContent=backupStatus({...preferences(),home:form.elements.home.value,
      backupInterval:Number(form.elements.backupInterval.value)});
  };
  form.elements.backupInterval.addEventListener('change',refreshBackupStatus);
  form.elements.home.addEventListener('change',refreshBackupStatus);
  applyTheme();
  if(!installedApp){
    $('setting-note-ms-todo').textContent='Import a sample list without signing in to Microsoft.';
    $('setting-note-sync-open').textContent='Install Kritado to sync across devices.';
  }
  function updateWorkspaceControls(){
    const home=form.elements.home.value;
    for(const element of form.querySelectorAll('[data-both-settings]'))element.hidden=home!=='both'||isWindows;
    for(const element of form.querySelectorAll('[data-task-settings],[data-panel=reminders]'))element.hidden=home==='journal';
    for(const element of form.querySelectorAll('[data-journal-settings]'))element.hidden=home==='tasks';
    $('device-group').hidden=!installedApp&&home==='journal';
    $('preference-backupInterval').hidden=!installedApp||home==='journal';
    form.querySelector('[data-panel=journal]').hidden=home==='tasks';
    form.querySelector('[data-panel=planning]>summary>span').textContent=home==='journal'?'Calendar':'Planning';
  }
  updateWorkspaceControls();
  form.elements.home.addEventListener('change',updateWorkspaceControls);
  const snapshot=()=>{
    const fields=new URLSearchParams(new FormData(form));
    fields.sort();
    return fields.toString();
  };
  form.dataset.initialValues=snapshot();
  const showPendingChanges=()=>form.toggleAttribute('data-edited',snapshot()!==form.dataset.initialValues);
  form.addEventListener('input',showPendingChanges);
  form.addEventListener('change',showPendingChanges);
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
  dialog(sheetHeader('Privacy policy')+'<article class="privacy-policy" id="policy-content"></article>','sheet-title','privacy');
  $('policy-content').append(content);
}
function shareSelection(form) {
  const focused=form.list.value==='/section', section=focused&&selectedSection();
  const day=state.date, scope=focused?state.scope:form.list.value, completed=form.kind.value==='done';
  const name=section?listName(scope)+' · '+section.name:scope==='deadlines'?'All tasks':scope==='unscheduled'?'Unscheduled':listName(scope);
  const label=attentionLabels[todayFilter]||'Tasks';
  form.list.options[0].textContent=(completed?'Selected day':label)+' · '+showDate(day);
  const title=completed?['Done',...(scope==='all'?[]:[name]),showDate(day)].join(' · '):
    scope==='all'?label+' · '+showDate(day):name;
  const all=tasks().map(localPlan);
  const selected=focused?(section?filterTasks(all):[]):['all','deadlines'].includes(scope)?all:all.filter(task=>scope==='unscheduled'?!task.planned&&!task.due:task.listId===scope);
  const rows=completed?selected.filter(task=>!task.deleted&&task.completed&&completionDay(task)===day).sort(sortTasks):
    openSelection(selected,scope);
  return {title,ids:rows.map(task=>task.id),rows:rows.map(({title,completed})=>({title,completed}))};
}
function openShare() {
  const section=selectedSection();
  const id=state.scope==='inbox'?'':['unscheduled','deadlines'].includes(state.scope)||data.list.has(state.scope)?state.scope:'all';
  dialog(sheetHeader('Share tasks')+
    '<form id="share-form"><div class="form-grid"><label>Include<select name="kind"><option value="tasks">Task list</option><option value="done"'+selected(state.scope,'completed')+'>Completed on this date</option></select></label>'+
    '<label>List<select name="list"><option value="all"'+selected(id,'all')+'>Selected day</option><option value="deadlines"'+selected(id,'deadlines')+'>All tasks</option><option value="unscheduled"'+selected(id,'unscheduled')+'>Unscheduled</option>'+
      (section?'<option value="/section" selected>'+escape(listName(id)+' · '+section.name)+'</option>':'')+options(section?'/section':id)+'</select></label></div>'+
    '<div class="search-scopes" role="group" aria-label="Share format">'+
    (installedApp?['Text','PDF','Image'].map(label=>'<button type="button" data-action="share-format" data-id="'+label.toLowerCase()+'">'+label+'</button>').join(''):'')+
    '<button type="button" class="quiet" data-action="share-list-copy" hidden>Editable copy '+icon('chevron-right')+'</button></div>'+
    '<p class="hint" id="share-description"></p><div id="share-preview" class="share-preview"></div>'+formError()+
    '<label id="image-pages" hidden>Image page<select id="share-image-page"></select></label>'+
    (installedApp?'<div data-format="text" class="form-actions"><button class="outline" type="button" data-action="copy-checklist">Copy text</button><button class="primary" type="button" data-action="share-text">Share text</button></div>'+
      '<div data-format="pdf" class="form-actions"><button class="outline" type="button" data-action="print-checklist">Print / PDF</button>'+
      (isWindows?'<button class="outline" type="button" data-action="save-checklist-pdf">Save PDF</button>':'')+
      '<button class="primary" type="button" data-action="share-pdf">Share PDF</button></div>'+
      '<div data-format="image" class="form-actions"><button class="outline" type="button" data-action="save-checklist-image">Save image</button><button class="primary" type="button" data-action="share-image">Share image</button></div>':
      '<div class="form-actions"><button class="outline" type="button" data-action="print-checklist">Print / PDF</button><button class="primary" type="button" data-action="save-checklist-text">Save text</button></div>')+
    '</form>','sheet-title');
  renderShare();
}
function shareFormat(form,format='text'){
  const count=form.preview.rows.length;
  form.dataset.format=format;
  const editable=form.querySelector('[data-action=share-list-copy]');
  editable.hidden=!count||Boolean(form.list.value&&form.list.value!=='/section'&&!data.list.has(form.list.value));
  editable.parentElement.hidden=editable.hidden&&!installedApp;
  $('share-description').textContent=(format==='image'?'One page at a time. Long titles may be shortened.':'Only titles and checkmarks are included.')+
    (editable.hidden?'':' Choose Editable copy to send a separate list for Kritado.');
  for(const button of form.querySelectorAll('[data-action=share-format]'))button.setAttribute('aria-pressed',String(button.dataset.id===format));
  for(const row of form.querySelectorAll('.form-actions')){
    row.hidden=Boolean(row.dataset.format&&row.dataset.format!==format);
    for(const button of row.querySelectorAll('button'))button.disabled=!count;
  }
  $('image-pages').hidden=format!=='image'||count<=30;
  renderChecklist(form);
}
function renderShare(more=false) {
  const form=$('share-form');if(!form)return;
  if(!more){
    form.preview=shareSelection(form);form.previewLimit=30;
    const count=form.preview.rows.length,pages=Math.ceil(count/30);
    $('share-image-page').innerHTML=pages<2?'':Array.from({length:pages},(_,i)=>
      '<option value="'+i+'">'+(i+1)+' of '+pages+' · Tasks '+(i*30+1)+'–'+Math.min(count,(i+1)*30)+'</option>').join('');
  }
  else form.previewLimit+=30;
  shareFormat(form,form.dataset.format);
}
function renderChecklist(form){
  const {title,rows}=form.preview;
  const image=form.dataset.format==='image',start=image?30*Number($('share-image-page').value):0;
  $('share-preview').innerHTML='<h3>'+escape(title)+'</h3>'+
    (rows.length?rows.slice(start,image?start+30:form.previewLimit).map(t=>'<div>'+icon(t.completed?'circle-check':'circle')+'<span class="sr-only">'+(t.completed?'Completed':'Open')+'</span> '+escape(t.title)+'</div>').join(''):'<p>No tasks for this selection.</p>')+
    (!image&&rows.length>form.previewLimit?'<button type="button" class="quiet" data-action="share-more">Show more ('+form.previewLimit+' of '+rows.length+')</button>':'');
}
async function printChecklist(action='print') {
  const {title,rows}=$('share-form').preview;
  if(!rows.length)throw new Error('Choose a checklist with tasks to print.');
  if(rows.length>1000)throw new Error('Choose a list or day with at most 1,000 tasks to print.');
  const html='<h1>'+escape(title)+'</h1><ul>'+rows.map(task=>
    '<li><span class="print-mark'+(task.completed?' done':'')+'" aria-hidden="true"></span><span>'+escape(task.title)+'</span></li>').join('')+'</ul>';
  await outputDocument(action,html,false,{title,rows});
}

// Android draws the PDF on a native canvas. Extract only the blocks already
// selected for sharing, retaining paragraph breaks and list numbering.
function journalPdfText(article){
  for(const br of article.querySelectorAll('br'))br.replaceWith('\n');
  const [title,date,...blocks]=article.children;
  const lines=blocks.map(block=>{
    if(!block.matches('ul,ol'))return block.textContent;
    return [...block.children].map((item,i)=>(block.matches('ol')?(i+1)+'. ':'• ')+item.textContent).join('\n');
  });
  return {title:title.textContent,date:date.textContent,body:lines.join(blocks.every(b=>b.classList.contains('journal-literal'))?'':'\n\n')};
}

// Hidden print content and offscreen canvas text may be the first use of a
// script. Waiting for fonts.ready alone only covers text already laid out.
async function outputFont(text){
  const family=getComputedStyle(document.documentElement).fontFamily;
  await document.fonts.load('16px '+family,text).catch(()=>{}); // Retain platform fallback.
  await document.fonts.ready;
  return family;
}

async function outputDocument(action,html,journal,list){
  const target=$('print-document');
  target.classList.toggle('journal-print',journal);
  target.innerHTML=html;
  if(action==='print'){
    await outputFont(target.textContent);
    if(installedApp)await native('printChecklist',{journal});
    else window.print();
    return;
  }
  // Only generated PDFs carry the mark. A normal print job stays plain.
  target.classList.toggle('branded-pdf',isWindows);
  try{
    if(isWindows){
      // Load the SVG before WebView2 creates the print-only margin boxes.
      const mark=new Image();
      mark.hidden=true;mark.alt='';mark.src='kritado-mark.svg';
      target.append(mark);
      await mark.decode();
    }
    await outputFont(target.textContent);
    if(action==='save'){
      if(await native('saveChecklistPdf',{journal}))notify(journal?'Journal PDF saved':'Checklist PDF saved');
    }else{
      const payload={journal};
      if(isAndroid)Object.assign(payload,{font:preferences().fontFamily},journal?journalPdfText(target.firstElementChild):
        {title:list.title,rows:list.rows.map(t=>({title:t.title,done:Boolean(t.completed)}))});
      await native('sharePdf',payload);
    }
  }finally{
    target.classList.remove('branded-pdf');
    target.replaceChildren();
  }
}
async function share(asImage,local=false) {
  const {title,rows:items}=$('share-form').preview;
  if(!items.length)throw new Error('Choose a list or day with tasks to share.');
  if(asImage){
    const page=Number($('share-image-page').value)||0,pages=Math.ceil(items.length/30);
    const pageItems=items.slice(page*30,(page+1)*30);
    const font=await outputFont([title,...pageItems.map(t=>t.title)].join(' '));
    const canvas=document.createElement('canvas'), ctx=canvas.getContext('2d');
    canvas.width=960;canvas.height=240+pageItems.length*63;
    const style=getComputedStyle(document.documentElement);
    const background=style.getPropertyValue('--bg').trim(), accent=style.getPropertyValue('--accent').trim();
    const ink=style.getPropertyValue('--ink').trim(), line=style.getPropertyValue('--line').trim();
    ctx.fillStyle=background;ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.fillStyle=accent;ctx.fillRect(0,0,960,14);
    const mark=new Image();
    mark.src='kritado-mark.svg';
    await mark.decode();
    ctx.drawImage(mark,56,42,34,34);
    ctx.fillStyle=ink;ctx.font='700 26px '+font;ctx.fillText('Kritado',103,68);
    if(pages>1){ctx.textAlign='right';ctx.fillText((page+1)+' / '+pages,904,68);ctx.textAlign='left';}
    ctx.fillStyle=ink;ctx.font='700 54px '+font;ctx.fillText(title,56,144,840);
    ctx.font='32px '+font;
    const segmenter=typeof Intl.Segmenter==='function'?new Intl.Segmenter():null;
    for(const [i,t] of pageItems.entries()){
      const y=185+i*63;ctx.fillStyle=line==='currentColor'?ink:line;ctx.fillRect(56,y,848,1);
      ctx.strokeStyle=accent;ctx.lineWidth=2;
      ctx.beginPath();ctx.arc(67,y+34,10,0,Math.PI*2);ctx.stroke();
      if(t.completed){
        ctx.beginPath();ctx.moveTo(62,y+34);ctx.lineTo(66,y+38);ctx.lineTo(73,y+30);ctx.stroke();
      }
      ctx.fillStyle=ink;
      let label=t.title.replace(/\s+/g,' ');
      if(segmenter&&ctx.measureText(label).width>790){
        // Truncate at a grapheme boundary so marks stay with their syllable.
        const cuts=Array.from(segmenter.segment(label),part=>part.index);
        let low=0,high=cuts.length;
        while(low+1<high){
          const mid=(low+high)>>1;
          if(ctx.measureText(label.slice(0,cuts[mid])+'…').width<=790)low=mid;
          else high=mid;
        }
        label=label.slice(0,cuts[low])+'…';
      }
      ctx.fillText(label,101,y+45,790);
    }
    const image={name:'kritado-'+state.date+(pages>1?'-'+(page+1):'')+'.png',base64:canvas.toDataURL('image/png').split(',')[1]};
    if(local){if(await native('export',image))notify('Image saved');}
    else await native(isWindows?'shareChecklist':'shareImage',image);
  } else {
    const text=title+'\n\n'+items.map(t=>(t.completed?'✓ ':'○ ')+t.title.replace(/\s+/g,' ')).join('\n');
    if(!installedApp){await native('export',{name:'tasks.txt',text});return;}
    const result=await native(local?'copyText':isWindows?'shareChecklist':'shareText',{text});if(result)notify(result);
  }
}
const recovery=localRecovery({native,workspace:installedApp?data:null,onFailure:notify,dialog:settingsDialog('recovery-open'),header:sheetHeader,
  preview:(name,rows)=>previewRestore(name,rows,'recovery-open',true),waitForSaves:()=>journal.queue,ready:()=>state.ready&&!state.busy});
function renderBackupDue(){
  const slot=$('backup-slot');
  if(!slot)return;
  const pref=preferences(), today=now(), since=pref.lastBackup||pref.backupSince;
  const due=installedApp&&state.scope==='all'&&!inCalendar()&&state.date===today&&pref.backupInterval&&validDay(since)&&
    daysBetween(since,today)>=pref.backupInterval&&pref.backupDismissed!==today;
  slot.innerHTML=due?'<div class="backup-reminder"><span>Time to save a workspace backup.</span>'+
    '<button class="quiet" data-action="protected-backup">Save protected backup</button><button class="quiet" data-action="dismiss-backup">Tomorrow</button></div>':'';
}
function notesExportOptions(id=''){
  return '<details class="notes-export"><summary>'+(id?'Export saved task':'Export tasks with notes')+'</summary>'+
    '<div class="settings-controls"><label>File format<select'+(id?'':' id="notes-export-format"')+'><option value="txt">Plain text (.txt)</option>'+
    '<option value="md">Markdown (.md)</option></select></label>'+
    '<button type="button" class="outline" data-action="export-notes"'+(id?' data-id="'+escape(id)+'"':'')+'>Save export</button></div></details>';
}
function backupStatus(pref){
  const status=pref.lastBackup?'Last exported '+showDate(pref.lastBackup)+'.':'No backup exported on this device yet.';
  const since=pref.lastBackup||pref.backupSince||now();
  if(!installedApp||!pref.backupInterval||pref.home==='journal'||!validDay(since))return status;
  const today=now(), next=pref.backupDismissed===today?shiftDay(today,1):shiftDay(since,pref.backupInterval);
  return status+' Next reminder '+(next<=today?'today':showDate(next))+'.';
}
function backupPasswordForm(unlock=false,inline=false){
  return '<form id="backup-password"><label>Passphrase<input spellcheck="false" autocorrect="off" autocapitalize="none" name="password" id="backup-passphrase" type="password" maxlength="1024" required autocomplete="'+(unlock?'current-password':'new-password')+'"'+(unlock?'':' minlength="12"')+'></label>'+
    (unlock?'':'<label>Confirm passphrase<input spellcheck="false" autocorrect="off" autocapitalize="none" name="repeat" type="password" required maxlength="1024" autocomplete="new-password"></label><p class="hint">Keep this passphrase somewhere safe. You need it to restore on any device. Kritado cannot recover it.</p>')+
    (inline?'':formError())+formActions(unlock?'Preview restore':'Choose where to save')+'</form>';
}
function backupPassword(unlock=false,reset=false){
  dialog(sheetHeader(unlock?'Unlock backup':'Protect workspace backup')+backupPasswordForm(unlock),'backup-passphrase',
    reset?'sync-open':unlock?'import':'protected-backup',reset);
  return $('backup-password');
}
// Only preparation is cancellable. The system save dialog and the final
// workspace replacement own their own confirmation and completion boundaries.
async function backupProgress(title,current,prepare){
  const panel=document.createElement('dialog');
  panel.id='backup-progress';
  panel.setAttribute('aria-labelledby','backup-progress-title');
  panel.innerHTML='<div class="sheet-body"><h2 id="backup-progress-title">'+escape(title)+'</h2>'+
    '<progress aria-labelledby="backup-progress-title" max="1"></progress>'+
    '<footer class="form-actions"><button type="button" class="quiet">Cancel</button></footer></div>';
  document.body.append(panel);
  const meter=panel.querySelector('progress'),button=panel.querySelector('button');
  let cancelled=false;
  function cancel(){
    cancelled=true;
    button.disabled=true;
    button.textContent='Cancelling…';
  }
  panel.oncancel=e=>{e.preventDefault();cancel();};
  button.onclick=cancel;
  try{
    panel.showModal();
    return await prepare(fraction=>{
      if(fraction!==undefined)meter.value=fraction;
      return !cancelled&&panel.open&&current();
    });
  }catch(error){
    if(cancelled){notify('Cancelled');return null;}
    throw error;
  }finally{panel.close();panel.remove();}
}
async function backup(password=''){
  const originForm=password?$('backup-password'):null;
  await journal.queue;
  const {stream,records,verify}=await backupSnapshot(native,installedApp?data:null);
  const rows=journalBackupRows(records,count=>confirm(count+' journal attachment'+(count===1?' is':'s are')+
    ' missing on this device. Save a recovery copy with all your writing, revisions and available files? Only the copy will omit the missing links. Cancel to sync and try again.'));
  if(!rows)return;
  let result;
  if(stream){
    const active=()=>!originForm||currentSheet(originForm);
    const staged=await backupProgress('Preparing backup',active,progress=>stageBackup(native,password,rows,progress));
    if(!staged)return;
    try{
      if(!active())return;
      verify();
      result=await native('export',{name:'kritado-'+now()+(password?'.kritado':'.json'),assetId:staged.id,draft:true});
    }finally{await native('draftFileRemove',{id:staged.id}).catch(()=>{});}
  }else{
    const value=writeBackup(rows);
    const file=password?{name:'kritado-'+now()+'.kritado',base64:base64Bytes(await protectBackup(value,password))}:
      {name:'kritado-'+now()+'.json',text:value};
    if(originForm&&!currentSheet(originForm))return;
    result=await native('export',file);
  }
  if(result&&rows!==records){
    // A recovery copy must never satisfy the full backup required for a cloud reset.
    notify('Recovery copy saved without missing attachments. Your workspace is unchanged.');return;
  }
  if(result){
    await commit([put('settings',{...preferences(),lastBackup:now(),backupDismissed:''})]);
    if($('last-backup'))$('last-backup').textContent=backupStatus(preferences());
    if(originForm&&currentSheet(originForm)){
      const afterSave=backupSavedActions.get(originForm);
      originForm.reset();
      const details=originForm.closest('details');
      if(details){details.open=false;details.querySelector('summary').focus();}
      else if(!settingsBack())closeSheet();
      if($('last-backup'))$('last-backup').textContent=backupStatus(preferences());
      if(afterSave)await afterSave();
    }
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
async function importBackup(isCurrent){
  const file=await native('pick',{purpose:'backup'});
  if(!file)return;
  if(file.staged)restoreStages.add(file.id);
  if(!isCurrent()){await releaseRestoreStages();return;}
  const bytes=file.staged?null:decode64(file.content);
  async function preview(password='',form){
    const current=()=>form?currentSheet(form):isCurrent();
    let parsed;
    try{
      parsed=file.staged?await backupProgress('Checking backup',current,progress=>readFileBackup(native,file,password,progress)):
        readBackup(password?await unlockBackup(bytes,password):new TextDecoder('utf-8',{fatal:true}).decode(bytes));
    }catch(error){
      if(!form||!current())await releaseRestoreStages();
      throw error;
    }
    if(!parsed){
      await releaseRestoreStages();
      if(form&&current()&&!settingsBack())closeSheet();
      return;
    }
    rememberRestoreFiles(parsed);
    if(form?!currentSheet(form):!isCurrent()){await releaseRestoreStages();return;}
    if(file.staged){
      await native('draftFileRemove',{id:file.id}).catch(()=>{});
      restoreStages.delete(file.id);
    }
    form?.reset();previewRestore(file.name,parsed);
  }
  if(file.staged?await protectedStage(native,file):protectedBackup(bytes)){
    const form=backupPassword(true);
    form.addEventListener('submit',event=>{
      event.preventDefault();event.stopPropagation();
      void work(()=>preview(form.elements.password.value,form));
    });
  }else await preview();
}
function affectedRestoreDrafts(){return drafts.size-retainedOnRestore(drafts).size;}
function previewRestore(name,parsed,route='import',nested=false){
  rememberRestoreFiles(parsed);
  flushDrafts();
  const affected=affectedRestoreDrafts();
  const tasks=parsed.filter(r=>r.kind==='task').length,lists=parsed.filter(r=>r.kind==='list').length;
  const entries=parsed.filter(r=>r.kind==='journal').length;
  const totals=[[tasks,'task'],[lists,'list'],[entries,'journal entry','journal entries'],
    [parsed.filter(r=>r.kind==='book').length,'book'],[parsed.filter(r=>r.kind==='attachment').length,'attachment']];
  dialog(sheetHeader('Restore backup')+'<p><strong>'+escape(name)+'</strong></p><p>'+
    (totals.filter(([count])=>count).map(([count,label,plural])=>count+' '+(count===1?label:plural||label+'s')).join(' · ')||'No tasks or journal entries in this backup.')+'</p>'+
    (tasks||entries?'<button type="button" class="primary" data-action="recover-item">Recover one item</button>':'')+
    '<details><summary>Replace entire workspace</summary><p class="restore-notice">Records on this device will be replaced. Anything missing from the backup will be removed.</p>'+
    (affected?'<p>'+affected+' unsaved editor '+(affected===1?'draft':'drafts')+'. Save or discard before replacing.</p><button type="button" data-action="drafts">Review drafts</button>':'')+
    '<p class="hint">A protected copy contains saved records. Save any drafts you want to include.</p>'+
    '<p class="hint">If cloud sync is connected, sync your pending edits and disconnect this device before replacing the workspace.</p>'+formError()+
    '<details><summary>Save a protected copy of the current workspace</summary>'+backupPasswordForm(false,true)+'</details>'+
    '<div class="form-actions"><button type="button" class="outline danger" data-action="import-confirm"'+(affected?' disabled':'')+'>Replace workspace</button></div></details>','sheet-title',route,nested);
  importDraft=parsed;
}
async function reload(fromHome=false){
  if(fromHome&&assistantModule)await assistantModule.then(service=>service.forget(),()=>{});
  await loadWorkspace();
  // Repair an interval received on an older version without a local reminder date.
  const saved=data.settings.get('preferences');
  if(installedApp&&saved?.backupInterval&&!saved.backupSince&&!saved.lastBackup){
    try{await persist([put('settings',{...saved,backupSince:now()})]);}
    catch{notify('Could not start backup reminders. Check Backups and imports.');}
  }
  await assistantAvailability();
  if(undo)notify('Workspace refreshed');
  journal.rebuild();
  if(fromHome)applyHome();
  state.ready=true;render();
}
function taskInUse(id,removing){
  if(!draftsReady||drafts.has('task:'+id)||editor?.source?.id===id)return true;
  if(!removing)return false;
  if(preferences().focus?.taskId===id)return true;
  for(const {entry,metadata} of journal.pending.values()){
    if((metadata?.taskIds||entry.taskIds)?.includes(id))return true;
  }
  return false;
}
function safeOccurrence(next){
  return !taskInUse(next.id,true)&&disposableOccurrence(next,data.task,data.journal);
}
function confirmCapture(created,fileId){
  const task=created[0], count=created.length;
  const message=count>1?count+' tasks added':task.planned?'Task added for '+(task.planned===now()?'today':showDate(task.planned)):
    'Task added to '+(sectionName(task)||listName(task.listId));
  notify(message,undoCapture(created,fileId));
  // Keep the current filter and scroll position. If creation didn't put a
  // row in sight, give the user a way to verify the result without retyping.
  if(count===1){
    const row=$('workspace').querySelector('[data-action="task"][data-id="'+CSS.escape(task.id)+'"]');
    const rect=row?.getBoundingClientRect();
    if(!state.rail&&rect?.height&&rect.top>=0&&rect.bottom<=($('mobile-inline').getBoundingClientRect().top||innerHeight))return;
  }
  const view=document.createElement('button');
  view.type='button';view.id='capture-view';view.textContent=count>1?'View tasks':'View task';
  view.dataset.action='view-capture';view.taskIds=created.map(t=>t.id);
  $('toast-undo').before(view);
}
function viewCapture(ids){
  const added=ids.map(id=>data.task.get(id)).filter(t=>t&&!t.deleted);
  if(!added.length){notify('These tasks are no longer available.');return;}
  if(added.length===1){openTask(added[0].id);return;}
  dialog(sheetHeader('Added tasks')+'<div class="capture-results">'+added.map(t=>
    '<button type="button" class="quiet" data-action="task" data-id="'+escape(t.id)+'">'+escape(t.title)+
    '<small class="hint">'+escape([listName(t.listId),sectionName(t),t.planned&&showDate(t.planned)].filter(Boolean).join(' · '))+'</small></button>'
  ).join('')+'</div>');
}
function undoCapture(created,fileId){
  // Take a snapshot of the committed values, including normalized metadata.
  const tasks=created.map(t=>structuredClone(data.task.get(t.id)));
  const file=fileId&&structuredClone(data.attachment.get(fileId));
  return async()=>{
    const ids=new Set(tasks.map(t=>t.id)),linked=new Set();
    for(const {parentId,nextId} of data.task.values()){
      if(ids.has(parentId))linked.add(parentId);
      if(ids.has(nextId))linked.add(nextId);
    }
    for(const entry of data.journal.values())for(const id of entry.taskIds||[])if(ids.has(id))linked.add(id);
    const blocked=tasks.find(t=>linked.has(t.id)||taskInUse(t.id,true)||!sameValue(data.task.get(t.id),t));
    if(blocked){
      const current=data.task.get(blocked.id);
      notify('This capture changed or is in use. Nothing was removed.',current?()=>openTask(current.id):null,'Open task');
      return;
    }
    if(fileId&&(!file||!sameValue(file,data.attachment.get(fileId))||assetUsed(fileId,tasks[0].id))){
      notify('The file changed or is in use. Nothing was removed.');return;
    }
    await commit([], [...tasks.map(t=>remove('task',t.id)),...(fileId?[remove('attachment',fileId)]:[])]);
    notify('Capture undone');
  };
}
const completions=taskCompletions(data.task,()=>state.ready&&!state.busy,work,toggleComplete,notify);
async function toggleComplete(id,button){
  const t=data.task.get(id);if(!t||t.deleted||t.skipped)return;
  if(t.completed){
    const next=t.nextId&&data.task.get(t.nextId);
    const day=next?.createdZone?recordedAt(next).slice(0,10):completionDay(t);
    const original=next&&next.created===t.completed&&nextOccurrence(t,day);
    let safe=false;
    if(original){
      original.created=t.completed;
      if(next.createdZone)original.createdZone=next.createdZone;
      else delete original.createdZone;
      safe=safeOccurrence(original);
    }
    const updated={...t,...completionFields(0),nextId:''};
    await commit([put('task',updated)],safe?[remove('task',next.id)]:[]);
    notify('Task reopened');return;
  }
  await advanceTask(t,false,false,button);
}
async function advanceTask(t,skip,fromReminder=false,button,fromWidget){
  const cue=button&&feedback.prepareSound();
  const {after,next}=advanceOccurrence(t,data.task,skip);
  const update=put('task',after);
  if(fromReminder)update.fromReminder=true;
  if(fromWidget)update.fromWidget=fromWidget;
  await persist([update,...(next?[put('task',next)]:[])]);
  if(button){
    const revision=renderRevision;
    feedback.finishCompletion(button,()=>{
      if(renderRevision!==revision)return false;
      render();
      return true;
    },mobileHaptics(),cue);
  }
  else render();
  notify(skip?'Skipped '+(occurrenceLabel(t)||'current occurrence'):next?'Done · next occurrence scheduled':'Task completed',async ()=>{
    const restored=undoTaskChange(t,after,data.task.get(t.id));
    if(!restored){notify('Task changed since completion');return;}
    await commit([put('task',restored)],next&&safeOccurrence(next)?[remove('task',next.id)]:[]);
    notify(skip?'Skip undone':'Completion undone');
  });
}
async function taskTrash(id,restore){
  const t=data.task.get(id);if(!t)return;
  const after={...t,deleted:restore?0:Date.now()};
  await commit([put('task',after)]);closeSheet();
  notify(restore?'Task restored':'Moved to Trash',async()=>{
    const restored=undoTaskChange(t,after,data.task.get(id));
    if(!restored){notify('Task changed since this action');return;}
    await commit([put('task',restored)]);notify('Change undone');
  });
}
function openRepeatCleanup(){
  dialog(sheetHeader('Clean up completed repeats')+
    '<form id="repeat-cleanup-form" class="task-fields"><label>List<select name="list"><option value="*">All lists</option>'+options('*')+'</select></label>'+
    '<label>Series<select name="series"></select></label><label>Completed<select name="age"><option value="90">More than 90 days ago</option><option value="30">More than 30 days ago</option><option value="365">More than a year ago</option><option value="0">Any time</option></select></label>'+
    '<p id="repeat-preview" aria-live="polite"></p><p class="hint">Moving these completions to Trash also removes them from completion totals. You can restore them from Trash.</p>'+formError()+
    '<footer class="form-actions"><button type="button" class="quiet" data-action="repeat-export">Export selection</button><button type="button" class="primary" data-action="repeat-trash">Move to Trash</button></footer></form>');
  updateRepeatPreview(true);
}
function repeatSelection(form){
  const {list,series,age}=form.elements;
  const cutoff=dateOf(shiftDay(now(),-Number(age.value)));
  cutoff.setHours(0,0,0,0);
  return completedRepeats(tasks(),{list:list.value,series:series.value,before:age.value==='0'?Infinity:+cutoff});
}
function updateRepeatPreview(resetSeries){
  const form=$('repeat-cleanup-form');
  if(resetSeries){
    const names=new Map();
    for(const t of completedRepeats(tasks(),{list:form.elements.list.value}))names.set(repeatSeries(t),t.title);
    form.elements.series.innerHTML='<option value="">All repeating tasks</option>'+[...names].sort((a,b)=>a[1].localeCompare(b[1])).map(([id,name])=>'<option value="'+escape(id)+'">'+escape(name)+'</option>').join('');
  }
  const rows=repeatSelection(form);
  form.previewed=new Map(rows.map(t=>[t.id,t.completed]));
  $('repeat-preview').textContent=rows.length?rows.length+' completed '+(rows.length===1?'occurrence':'occurrences')+' selected. '+[...new Set(rows.slice(0,5).map(t=>t.title))].join(' · '):'No completed repeats match.';
  for(const button of form.querySelectorAll('footer button'))button.disabled=!rows.length;
}
async function applyRepeatCleanup(exportOnly){
  const form=$('repeat-cleanup-form');
  if(!form)return;
  const rows=repeatSelection(form);
  if(!rows.length||form.previewed.size!==rows.length||rows.some(t=>form.previewed.get(t.id)!==t.completed)){
    updateRepeatPreview(false);throw Error('The selection changed. Review the updated count before continuing.');
  }
  if(exportOnly){
    const text=taskNotesMarkdown(withVisibleSections(rows),listName,id=>data.attachment.get(id)?.name,sectionName);
    if(await native('export',{name:'kritado-completed-repeats-'+now()+'.md',text}))notify('Completed repeats exported');
    return;
  }
  const stamp=Date.now(), ids=rows.map(t=>t.id);
  await commit(rows.map(t=>put('task',{...t,deleted:stamp})));
  closeSheet();
  notify(rows.length+' moved to Trash',async()=>{
    const current=ids.map(id=>data.task.get(id)).filter(t=>t&&t.deleted===stamp);
    if(current.length)await commit(current.map(t=>put('task',{...t,deleted:0})));
    notify(current.length+' restored');
  });
}
function paintTaskChanges(form){
  const changes=taskChanges(form),task=form.recovery||data.task.get(form.dataset.id);
  $('task-files').innerHTML=taskFileIds(task,changes).map(id=>{
    const staged=changes.files.find(file=>file.id===id), name=staged?.name||data.attachment.get(id)?.name||'Attachment';
    return '<div class="file-row">'+(staged?'<span>'+escape(name)+' · Added to draft</span>':'<button type="button" class="quiet" data-action="attachment-open" data-id="'+escape(id)+'">'+escape(name)+'</button>')+
      '<button type="button" class="quiet" data-action="attachment-remove" data-id="'+escape(id)+'" aria-label="Remove '+escape(name)+'">'+icon('x')+'</button></div>';
  }).join('');
  $('pending-subtasks').innerHTML=changes.children.map(child=>'<div class="file-row"><span>'+escape(child.title)+'</span><button type="button" class="quiet" data-action="remove-pending-child" data-id="'+escape(child.id)+'" aria-label="Remove '+escape(child.title)+'">'+icon('x')+'</button></div>').join('');
}
function taskChangesChanged(form){paintTaskChanges(form);stashEditor();}
async function stageEditorFile(form,file,photo=false){
  await stageTaskFile(form,form.recovery||data.task.get(form.dataset.id),file,{native,photo,current:currentSheet,changed:()=>taskChangesChanged(form)});
}
async function addAttachment(purpose='attachment') {
  const form=$('task-form'), file=await native('pick',{purpose});
  if(!file)return;
  if(!currentSheet(form)){
    if(file.staged)await native('draftFileRemove',{id:file.id});
    return;
  }
  await stageEditorFile(form,file.staged?file:{...file,id:crypto.randomUUID()},purpose==='photo');
}
async function attachmentChoice(id){
  const original=await native('asset',{id});
  const attachment=isStream(original)&&original.mime.startsWith('image/')?await journalReadAsset(id):original;
  if(!attachment)throw new Error('The file could not be found.');
  if(previewAudio(attachment)){
    const taskId=$('task-form')?.dataset.id;
    dialog(sheetHeader(attachment.name)+'<audio class="capture-media" id="voice-preview" controls></audio>'+
      '<footer class="form-actions"><button class="outline" data-action="task" data-id="'+escape(taskId)+'">Back to task</button>'+
      '<button class="primary" data-action="attachment-save" data-id="'+escape(id)+'">Save file</button></footer>','sheet-title');
    stopVoice=attachVoicePlayer($('voice-preview'),attachment,{native});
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
  await native('export',attachmentExport(original));
}

function openBatch(){
  const rows=withVisibleSections(openSelection(filterTasks(tasks().map(localPlan)),state.scope));
  const section=selectedSection();
  const header=sheetHeader('Select tasks',section?listName(state.scope)+' · '+section.name:
    state.scope==='all'?attentionLabels[todayFilter]||scopeTitle():scopeTitle());
  if(!rows.length){dialog(header+'<p class="group-empty">No open tasks here.</p>');return;}
  const date=state.scope==='all'?state.date:now();
  dialog(header+'<form id="bulk-form" class="task-fields"><div class="bulk-items"></div>'+
    '<button type="button" class="quiet" id="bulk-more">Show more tasks</button>'+
    '<div class="form-grid"><label>Change<select name="operation" id="batch-operation"><option value="plan">Plan for a date</option><option value="today">Pick for Today</option><option value="move">Move to list</option><option value="done">Complete</option><option value="trash">Move to Trash</option></select></label>'+
    '<label id="batch-date">Date<input type="date" name="date" value="'+date+'"></label><label id="batch-list" hidden>List<select name="list">'+options('')+'</select></label></div>'+
    formError()+formActions('Apply to selected')+'</form>','sheet-title');
  const form=$('bulk-form'),items=form.querySelector('.bulk-items'),more=$('bulk-more'),submit=form.querySelector('[type=submit]');
  function append(){
    const start=items.childElementCount;
    items.insertAdjacentHTML('beforeend',rows.slice(start,start+100).map(t=>{
      const detail=[state.scope==='all'||secondaryScopes.includes(state.scope)?listName(t.listId):section?'':sectionName(t),
        t.due?'Due '+showDate(t.due):''].filter(Boolean).join(' · ');
      return '<label class="check-label bulk-option"><input type="checkbox" name="task" value="'+escape(t.id)+'"><span>'+escape(t.title)+
        (detail?'<small>'+escape(detail)+'</small>':'')+'</span></label>';
    }).join(''));
    more.hidden=items.childElementCount===rows.length;
    more.textContent='Show more tasks ('+items.childElementCount+' of '+rows.length+')';
    if(start)items.children[start].firstElementChild.focus();
  }
  more.onclick=append;
  append();
  submit.disabled=true;
  items.onchange=()=>{
    const count=items.querySelectorAll('input:checked').length;
    submit.disabled=!count;
    submit.textContent=count?'Apply to selected ('+count+')':'Apply to selected';
  };
}
async function editBatch(form){
  const input=new FormData(form), keys=input.getAll('task'), operation=input.get('operation');
  const selectedTasks=keys.map(id=>data.task.get(id)).filter(t=>t&&scopedActive(t));
  if(!selectedTasks.length)throw new Error('Select at least one task.');
  const destination=input.get('list');
  if(operation==='move'&&destination&&!data.list.has(destination))throw Error('Choose an existing list.');
  const date=input.get('date');if(operation==='plan'&&!validDay(date))throw new Error('Choose a date.');
  const stamp=Date.now(), today=dayKey(new Date(stamp)), nextItems=new Map(), changes=[];
  for(const t of selectedTasks){
    let result;
    if(operation==='plan')result=moveOccurrence(t,date);
    else if(operation==='today')result={...t,dailySelection:today};
    else if(operation==='move')result=t.listId===destination?t:{...t,listId:destination,section:'',rank:0};
    else if(operation==='trash')result={...t,deleted:stamp};
    else if(operation==='done'){
      const next=nextOccurrence(t);
      if(next&&!data.task.has(next.id))nextItems.set(next.id,{...next,created:stamp});
      result={...t,...completionFields(stamp),nextId:next?.id||''};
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
    const restored=[],unused=[];
    for(const [i,before] of selectedTasks.entries()){
      const after=changes[i].value, previous=undoTaskChange(before,after,data.task.get(before.id));
      if(!previous)continue;
      restored.push(put('task',previous));
      const next=nextItems.get(after.nextId);
      if(next&&safeOccurrence(next))unused.push(remove('task',next.id));
    }
    if(restored.length)await commit(restored,unused);
    notify(restored.length===selectedTasks.length?'Bulk change undone':restored.length+' of '+selectedTasks.length+' changes undone');
  });
}

function setDate(key,followToday=false,monthAnchor){
  if(!validDay(key))return;
  if(key!==state.date){
    resetJournalReview();
    journalShowAdded=false;
    journalRollover=false;
  }
  state.date=key;state.monthAnchor=monthAnchor;state.followToday=followToday;state.limit=50;render();
}
function moveDate(direction){
  if(inCalendar()&&state.calendarDetail){setDate(shiftDay(state.date,direction));return;}
  if(state.mode==='month'){
    // A short month clamps the displayed date, not the day the user picked.
    const anchor=state.monthAnchor??dateOf(state.date).getDate();
    setDate(shiftMonth(state.date,direction,anchor),false,anchor);
  }else setDate(shiftDay(state.date,direction*(state.mode==='week'?7:1)));
}
function onAction(e){
  for(const open of document.querySelectorAll('.action-disclosure[open]')){
    if(!open.contains(e.target))open.open=false;
  }
  const b=e.target.closest('[data-action]');if(!b)return;
  if(savingEditor()&&b.closest('#sheet-content'))return;
  if(b.closest('.finishing'))return;
  const {action,id}=b.dataset;
  const stillHere=()=>b.isConnected&&b.getClientRects().length>0&&(!b.closest('dialog')||b.closest('dialog').open);
  if(!state.ready){if(action==='retry') boot();return;}
  if(journalEntryId&&journal.pending.has(journalEntryId)&&!$('sheet').open&&
    !['journal-save','journal-cancel','journal-format','journal-preview','journal-history','journal-insert','journal-back','journal-template','journal-add-file','journal-file',
      'journal-details','journal-link-task','journal-unlink'].includes(action)&&
    guardJournalEdits(()=>onAction(e)))return;
  const disclosure=b.closest('.action-disclosure');
  if(disclosure){
    disclosure.open=false;
    disclosure.querySelector('summary').focus({preventScroll:true});
  }
  if(action.startsWith('sync-')){void cloudSync.action(action,stillHere);return;}
  if(action==='complete'){completions.enqueue(id,b);return;}
  if(action.startsWith('list-note-')){void work(()=>listNotes.handle(b),b.form);return;}
  switch(action){
    case 'add':
      if(!state.rail&&!inCalendar()&&!$('agenda').hidden&&$('inline-form')?.dataset.active==='true')expandCapture();
      else openCapture();
      return;
    case 'expand-capture':expandCapture();return;
    case 'view-capture':viewCapture(b.taskIds);return;
    case 'close':if(settingsOrigin&&b.closest('.form-actions'))settingsBack();else if(welcomeIsOpen())finishWelcome();else closeSheet();return;
    case 'feature-guide':void browseFeatureGuide(b).catch(()=>notify('Could not open the feature guide. Try again.'));return;
    case 'welcome-open':openWelcome(true);return;
    case 'welcome-task':finishWelcome('task');return;
    case 'welcome-journal':finishWelcome('journal');return;
    case 'welcome-finish':finishWelcome();return;
    case 'welcome-back':case 'welcome-next':
      if(welcomeIsOpen()&&!state.busy){
        const next=welcomeStep+(action==='welcome-next'?1:-1);
        if(next>=-1&&next<activeWelcomeSteps(welcomeHome).length){welcomeStep=next;showWelcome();}
      }
      return;
    case 'welcome-try':
      if(welcomeIsOpen()&&!state.busy){
        if(welcomeTried.has(welcomeStep))welcomeTried.delete(welcomeStep);else welcomeTried.add(welcomeStep);
        $('welcome-result').innerHTML=welcomeExample(welcomeHome,welcomeStep,welcomeDate,welcomeTried);
        const step=activeWelcomeSteps(welcomeHome)[welcomeStep];
        $('welcome-try').textContent=welcomeTried.has(welcomeStep)?step.returnAction||'Reset example':step.action;
      }
      return;
    case 'activity':openActivity();return;
    case 'assistant-access':if(assistantAvailable)void work(async()=>{await (await assistants()).show();});return;
    case 'brief-projects':void work(()=>projectBrief(b));return;
    case 'brief-book':{
      const book=data.book.get(id),entry=data.journal.get(b.dataset.entry);
      if(book){
        openJournal();showBook(id);
        if(entry?.bookOnly&&!entry.deleted&&Object.hasOwn(book.entries,entry.id))openJournal(entry.day,entry.id);
      }
      return;
    }
    case 'cancel':if(b.closest('#backup-password')?.closest('details')){
      const details=b.closest('details');b.form.reset();details.open=false;details.querySelector('summary').focus();return;
    }if(settingsOrigin){settingsBack();return;}discardCaptureDraft();closeSheet();return;
    case 'capture-content':openSharedContent(undefined,null,captureDestination());return;
    case 'capture-defaults':
      $('capture-list-override').value='';$('capture-plan-override').value='';
      capturePreview();scheduleDraftSave();$('capture-title').focus();return;
    case 'clear-capture-due':
      $('capture-due').value='';
      $('capture-due').dispatchEvent(new Event('input',{bubbles:true}));
      $('capture-due').focus();return;
    case 'clear-capture-day':
      $('capture-plan').value='';
      $('capture-plan').dispatchEvent(new Event('input',{bubbles:true}));
      $('capture-plan').focus();return;
    case 'capture-image':
      void work(async()=>{
        const source=b.form;
        const file=await native('pick',{purpose:'captureImage'});
        if(!file)return;
        let opened=false;
        try{
          if(!currentSheet(source))return;
          const image=file.staged?{...await checkStaged(file,native),staged:true}:
            checkedAttachment({id:crypto.randomUUID(),name:file.name,mime:file.mime,content:file.content});
          if(!image.mime.startsWith('image/'))throw Error('Choose a PNG, JPEG or WebP screenshot.');
          if(!currentSheet(source))return;
          openSharedContent(undefined,image,captureDestination());
          opened=true;
        }finally{
          if(file.staged&&!opened)discardSharedFile(file);
        }
      });
      return;
    case 'import-content-file':
      void work(async()=>{
        const file=await native('pick',{purpose:'sharedText'});
        if(!file||!currentSheet(b))return;
        const event=sharedTextFile(file.name,from64(file.content));
        const route=captureDestination();
        closeSheet();receiveContent(event,route);
      });
      return;
    case 'remove-capture-file':
      discardSharedFile(sharedDraftFile($('capture-shared').value));$('capture-shared').value='';refreshSharedDraft();flushDrafts();return;
    case 'drafts':openDrafts();return;
    case 'share-retry':
    case 'share-discard':void work(()=>recoverShare(id,action==='share-discard'));return;
    case 'retry-drafts':void work(async()=>{
      if(!draftsReady){if(await openProtectedDrafts())recoverJournalDrafts();}
      else await persistDrafts();
      draftButton();openDrafts();
    });return;
    case 'open-draft':openDraft(id);return;
    case 'discard-draft':
      if(!confirm('Discard this draft?'))return;
      if(id.startsWith('journal:'))journal.discardDraft(id.slice(8));
      else if(id===inlineKey)resetInline();else {
        if(id.startsWith('share:'))releaseShare(id);
        else discardSharedFile(sharedDraftFile(drafts.get(id)?.snapshot?.values?.sharedFile?.[0]));
        storeDraft(id,null);
      }
      openDrafts();return;
    case 'mode':
      if(inCalendar()&&id==='day'){openCalendarDay();return;}
      if(id===state.mode&&!state.calendarDetail)return;
      if(!inCalendar())state.calendarLayer='tasks';
      state.calendarDetail=false;state.mode=id;state.followToday=id==='day'&&state.date===now();
      state.limit=50;render();return;
    case 'share-entry-copy':sharing.shareEntry(journalSource(id),b.dataset.selection||'');return;
    case 'share-list-copy':{
      const {list,preview}=b.form;
      const focused=list.value==='/section', section=focused&&selectedSection();
      if(focused&&!section)return;
      const target=section?{...data.list.get(state.scope),name:section.name,sections:section.id?[section]:[]}:
        list.value?data.list.get(list.value):{name:'Inbox',id:'',sections:[]};
      if(!target)return;
      const rows=preview.ids.map(id=>data.task.get(id)).filter(t=>t&&t.listId===target.id&&!t.deleted&&!t.skipped);
      const {parents,ordered}=orderedList(rows,target);
      sharing.shareList(target,withVisibleSections(ordered),parents);return;
    }
    case 'import-list-copy':sharing.openImport('list');return;
    case 'workspace-today':todayFilter='all';state.mode='day';state.scope='all';state.calendarDetail=false;state.rail=false;setDate(now(),true);window.scrollTo(0,0);return;
    case 'open-calendar':showCalendar();return;
    case 'calendar-write':startWriting();return;
    case 'open-day':openCalendarDay(id);return;
    case 'date':selectCalendarDate(id);return;
    case 'today':if(!inCalendar())state.mode='day';setDate(now(),true);return;
    case 'inline-smart':state.inlineLiteral=!state.inlineLiteral;syncInline();scheduleDraftSave();return;
    case 'inline-field':state.inlineFields=toggleField(state.inlineFields,inlinePreview().parsed.fields[Number(id)]);syncInline();scheduleDraftSave();return;
    case 'capture-field':{
      const field=captureRows($('capture-title').value)?.[0]?.fields[Number(id)];
      if(field?.literal&&!$('capture-plan').value&&['planned','reminder','repeat'].includes(field.kind))$('capture-plan-override').value='';
      $('capture-dismissed').value=JSON.stringify(toggleField(captureFieldKeys(),field));
      capturePreview();scheduleDraftSave();return;
    }
    case 'previous':moveDate(-1);return;
    case 'next':moveDate(1);return;
    case 'toggle-sections':expandSections(b,b.getAttribute('aria-expanded')!=='true');return;
    case 'section-scope':
    case 'scope':{
      if(id==='journal'){openJournal();return;}
      if(id==='trash')trashSource='tasks';
      showTaskScope(id,action==='section-scope'?b.dataset.section:null,state.rail||b.classList.contains('section-back'));
      return;
    }
    case 'start-writing':startWriting();return;
    case 'journal-open':openJournal();return;
    case 'journal-shelf':openJournal();showBook('');return;
    case 'task-tag':openSearch('tasks',null,'all','','',id);return;
    case 'journal-tag': {
      const open=()=>openSearch('journal',null,'all','',undefined,id);
      if(!guardJournalEdits(open))open();
      return;
    }
    case 'journal-view-entry':{
      if(state.scope==='journal'&&id===journalEntryId&&b.closest('#task-form')){
        // The entry is still underneath the task. Dismiss just the sheet,
        // checkpointing any task edits without pushing a second visit.
        closeSheet(false);return;
      }
      const entry=data.journal.get(id)||journal.blank.get(id);
      if(entry&&!entry.deleted&&!entry.bookOnly){
        openJournal(entry.day,id,false,b);
        if(b.dataset.links&&journalEntryId===id)document.querySelector('.journal-linked')?.scrollIntoView({block:'nearest'});
      }
      else notify('This journal entry is unavailable');
      return;
    }
    case 'journal-search':openSearch('journal');return;
    case 'journal-search-more':renderJournalSearch(true);return;
    case 'journal-add-to-book':books.addEntryToBook(id);return;
    case 'trash-source':
      trashSource=id;state.limit=50;render();
      document.querySelector('[data-action="trash-source"][aria-pressed=true]')?.focus({preventScroll:true});return;
    case 'journal-trash':
      if(preferences().home==='both'){
        trashSource='journal';state.scope='trash';state.mode='day';state.rail=false;state.limit=50;
        render();window.scrollTo(0,0);return;
      }
      dialog(sheetHeader('Journal trash')+'<div id="journal-trash-rows" data-limit="50"></div>'+formError());
      renderJournalTrashSheet();return;
    case 'journal-trash-more':
      $('journal-trash-rows').dataset.limit=Number($('journal-trash-rows').dataset.limit)+50;
      renderJournalTrashSheet();return;
    case 'journal-month':browseJournalCalendar(id);return;
    case 'journal-calendar-back':returnToTimeline();return;
    case 'journal-view':
      if(journalView!==id)void work(async()=>{
        journalView=id;libraryLimit=24;
        if(id==='books'){showBook();return;}
        render();
      });
      return;
    case 'journal-clear-filters':libraryGallery=false;libraryMode='all';libraryTag='';libraryLimit=24;renderJournalLibrary();syncBackNavigation();document.querySelector('.journal-tools summary').focus();return;
    case 'journal-gallery':libraryGallery=!libraryGallery;libraryLimit=24;renderJournalLibrary();syncBackNavigation();
      document.querySelector('.journal-tools summary').focus({preventScroll:true});return;
    case 'journal-filter':libraryMode=id;libraryLimit=24;renderJournalLibrary();
      document.querySelector('.journal-tools summary').focus({preventScroll:true});return;
    case 'journal-library-more':libraryLimit+=24;renderJournalLibrary();return;
    case 'journal-details':openJournalDetails(id);return;
    case 'journal-edit':
      switchJournalEditor(id,true);return;
    case 'journal-save':void work(()=>saveJournalEditor(id));return;
    case 'journal-cancel':cancelJournalEdit(id);return;
    case 'journal-history':openJournalHistory(id);return;
    case 'journal-preview':
      dialog(sheetHeader('Preview')+'<div class="journal-rich">'+
        (journal.title(id)?'<h3>'+escape(journal.title(id))+'</h3>':'')+journalMediaHtml(journal.editing(id))+'</div>');return;
    case 'journal-add-file':journalFileSheet(id);return;
    case 'journal-template-edit':editJournalTemplate(id);return;
    case 'journal-template-copy':{
      if(Object.hasOwn(builtInJournalTemplates,id)){
        const [name,body]=builtInJournalTemplates[id];editJournalTemplate('',{name,body});
      }
      return;
    }
    case 'journal-save-template':{
      const entry=journalSource(id);
      editJournalTemplate('',{name:entry.title,body:mediaText(entry,()=>null)});return;
    }
    case 'journal-export':openJournalExport();return;
    case 'journal-template':openJournalTemplates();return;
    case 'journal-use-template':{
      const template=b.dataset.personal?data.template.get(id)?.prompt:
        (Object.hasOwn(builtInJournalTemplates,id)?builtInJournalTemplates[id][1]:null);
      if(!template)return;
      const target=journalEditingId;
      if(target&&journal.editing(target)){
        const insert=()=>{
          if(journalEditingId!==target)return;
          const body=journal.text(target), addition=(body?'\n\n':'')+template;
          if(body.length+addition.length>MAX_JOURNAL_BODY){notify('This template would exceed 40,000 characters.');return;}
          sheetReturn=null;closeSheet();appendWriting(target,addition);
        };
        if(!journal.text(target).trim()){insert();return;}
        dialog(sheetHeader('Insert template?')+'<p>Add the template after your current writing.</p>'+
          '<div class="form-actions"><button class="quiet" data-action="close">Keep writing</button>'+
          '<button class="primary" id="insert-journal-template">Insert into this entry</button></div>','insert-journal-template');
        $('insert-journal-template').onclick=insert;
        return;
      }
      const day=writingDate(), entry=journal.start(day);
      journal.input(entry.id,template);openJournal(day,entry.id,true);return;
    }
    case 'book-focus':books.nav.toggleFocus();return;
    case 'book-read':{
      const entry=data.journal.get(id);
      if(entry&&!entry.deleted&&journalEntrySource?.view==='books'&&Object.hasOwn(data.book.get(books.bookId)?.entries||{},id))openJournal(entry.day,id);
      return;
    }
    case 'review-inbox':reviewInbox({data,commit,work,dialog,sheetHeader});return;
    case 'journal-task-note':openTaskNote(id);return;
    case 'journal-follow-ups':reviewFollowUps(data.journal.get(id),b.dataset.selection,{data,options,defaultList:preferences().defaultList,commit,work,dialog,sheetHeader,closeSheet,notify});return;
    case 'journal-create-task':{
      const title=b.dataset.selection??journalSelection(id);
      delete b.dataset.selection;
      if(b.matches('.journal-selection-task')){
        b.hidden=true;
        window.getSelection()?.removeAllRanges();
        openJournalTaskComposer(id,title.replace(/\r?\n/g,' ').slice(0,500));
      }else if(title.includes('\n'))reviewFollowUps(data.journal.get(id),title,{data,options,defaultList:preferences().defaultList,commit,work,dialog,sheetHeader,closeSheet,notify});
      else openJournalTaskComposer(id,title.slice(0,500));return;
    }
    case 'period-review':
      if(!inCalendar())return;
      reviewMode=state.calendarLayer!=='journal'&&state.mode==='week'&&!state.calendarDetail?'weekly':'daily';
      render();
      window.scrollTo(0,0);
      $('journal-review-title').focus({preventScroll:true});
      return;
    case 'journal-review-mode':
      if(reviewMode!==id){resetJournalReview();reviewMode=id;renderJournalReview();$('journal-review-title').focus();}
      return;
    case 'journal-review-more':reviewLimit+=15;renderJournalReview();$('journal-review-title').focus();return;
    case 'journal-close-review':closePeriodReview();return;
    case 'journal-review-leave':reviewDismissed.add(id);renderJournalReview();$('journal-review-title').focus();return;
    case 'journal-review-write':{
      if(!reviewMode||preferences().home==='tasks'||state.calendarLayer==='tasks')return;
      const day=reviewPeriod().first;
      const existing=reviewEntry(day,reviewMode);
      openJournal(day,(existing||journal.start(day,{type:reviewMode})).id,true);
      return;
    }
    case 'journal-review-follow-up':
      if(reviewMode&&preferences().home==='both')openJournalTaskComposer('', '', id);
      return;
    case 'journal-back':leaveJournal();return;
    case 'journal-added':journalShowAdded=!journalShowAdded;render();return;
    case 'journal-insert':insertCompletedTasks();return;
    case 'tasks-home':setTaskHome(true);return;
    case 'repeat-cleanup':openRepeatCleanup();return;
    case 'more':state.limit+=50;render();return;
    case 'repeat-preview':showRepeatPreview(id,b.dataset.days);return;
    case 'task':openTask(id,Boolean(b.dataset.links),b);return;
    case 'capture-link':openLinkCapture();return;
    case 'plan-task':
      if($('task-form')){
        stashEditor();
        if(drafts.has('task:'+id)){notify('Save your changes before moving the plan.');return;}
      }
      openPlanTask(id);return;
    case 'reschedule-repeat':
      stashEditor();
      if(drafts.has('task:'+id)){announceError(new Error('Save your task edits before rescheduling.'));return;}
      openPlanTask(id,'this');return;
    case 'order-section':chooseTaskSection(id);return;
    case 'more-subtasks':
      childLimits.set(id,(childLimits.get(id)||20)+50);render();return;
    case 'expand-steps':
      if(expandedSteps.has(id))expandedSteps.delete(id);else expandedSteps.add(id);
      render();return;
    case 'calendar-handoff':openCalendarHandoff(id);return;
    case 'group-new':
      dialog(sheetHeader('New group','My lists')+'<form id="group-form" class="task-fields">'+
        '<label>Group name<input spellcheck="true" id="group-name" name="group" maxlength="50" required autocomplete="off" placeholder="Work or Personal"></label>'+
        '<p class="hint">Create an empty group, then add a new list or move existing lists into it.</p>'+
        formError()+formActions('Create group')+'</form>','group-name');
      return;
    case 'group-list-new':openList('',b.dataset.group);return;
    case 'group-edit':case 'lists-organize':
      dialog(sheetHeader('Edit my lists')+'<form id="list-order" class="task-fields">'+
        '<p class="hint">Select a group or list to edit it. Drag to reorder, or drop a list on a group or My lists.</p>'+
        '<div class="order-rows"></div><span class="sr-only" role="status"></span>'+formError()+formActions('Save changes')+'</form>');
      organizeLists($('list-order'),data.list,listColor,preferences(),b.dataset.group);
      return;
    case 'list-new':case 'list-edit':openList(id);return;
    case 'settings':openSettings();return;
    case 'settings-panel':e.preventDefault();showSettingsPanel(b.closest('.settings-section'));return;
    case 'settings-detail':e.preventDefault();showSettingsDetail(b.parentElement);return;
    case 'settings-back':settingsBack(Number(b.dataset.level));return;
    case 'privacy':openPrivacy();return;
    case 'search':openSearch();return;
    case 'search-elsewhere':switchSearchScope($('sheet').querySelector('[data-action=search-scope][data-id="'+id+'"]'));return;
    case 'search-scope':switchSearchScope(b);return;
    case 'remove-search-tag':
      b.remove();renderSearch($('search-field')?.value||'');renderJournalSearch();
      $($('search-panels').dataset.scope==='journal'?'journal-query':'search-field').focus();return;
    case 'clear-search-filters':{
      const fields=b.form.elements, query=fields.query;
      if(b.form.id==='filter-form'){
        fields.filterList.value='';fields.filterStatus.value='all';
        fields.important.checked=fields.includeUnknown.checked=false;
        fields.minutes.value='';searchLimit=searchBoth()?4:60;
        searchQuery=query.value;renderSearch(searchQuery);
      }else{
        fields.from.value=fields.to.value=fields.content.value='';
        renderJournalSearch();
      }
      b.closest('details').open=false;
      (searchBoth()?$('search-field'):query).focus();return;
    }
    case 'suggest-today':planner.open('all');return;
    case 'brief-more':planner.more(id,b);return;
    case 'brief-entry':{
      const entry=data.journal.get(id);
      if(entry&&!entry.deleted&&!entry.bookOnly)openJournal(entry.day,id,false,b);
      else notify('This entry is no longer in the journal.');
      return;
    }
    case 'brief-reflect':{
      if(preferences().home==='tasks'||!validDay(id))return;
      const entry=reviewEntry(id,'daily')||journal.start(id,{type:'daily'});
      openJournal(id,entry.id,true,b);return;
    }
    case 'brief-save':{
      if(preferences().home==='tasks'||!validDay(id))return;
      const scope=$('planning-scope')?planner.filters().listId||'all':'all';
      const body=planner.briefText(id,scope,b.dataset.layer,!b.closest('#brief-content'));
      if(!body)return;
      if(body.length>MAX_JOURNAL_BODY){notify('This brief is too long for one entry. Choose a list in Daily brief and try again.');return;}
      const entry=journal.start(id);
      journal.input(entry.id,body,'Daily brief · '+showDate(id));
      openJournal(id,entry.id,true,b);return;
    }
    case 'today-filter':{
      const previous=todayFilter;
      todayFilter=id===previous?'all':id;
      state.limit=50;
      render();
      if(id==='all')$('today-attention').querySelector('[data-id="'+previous+'"]')?.focus({preventScroll:true});
      return;
    }
    case 'all-suggestions':{
      const {listId,minutes,includeUnknown}=planner.filters();
      openSearch('tasks',null,minutes?'open':'suggested','',listId);
      if(minutes){
        const fields=$('filter-form').elements;
        fields.minutes.value=minutes;
        fields.includeUnknown.checked=includeUnknown;
        renderSearch('');
      }
      return;
    }
    case 'more-results':searchLimit+=60;renderSearch(searchQuery);return;
    case 'apply-filter':openSearch('tasks',preferences().filters.find(f=>f.id===id));return;
    case 'list-templates':openListTemplate();return;
    case 'task-templates':
      if(editor?.form.id==='capture-form')libraryCapture={key:editor.key,onDate:Boolean($('capture-plan').defaultValue)};
      openTaskTemplates();return;
    case 'template-back-task':
      if(libraryCapture)openCapture(libraryCapture.onDate,undefined,libraryCapture.key);
      return;
    case 'task-template-edit':editTaskTemplate(id);return;
    case 'schedule-today':{
      const field=$('task-form').elements.planned;
      field.value=now();field.dispatchEvent(new Event('change',{bubbles:true}));return;
    }
    case 'section-new':openNewSection();return;
    case 'section-add':{
      const rows=$('list-sections');
      if(rows.children.length>=20){notify('Use up to 20 sections.');return;}
      rows.insertAdjacentHTML('beforeend',sectionField());rows.lastElementChild.querySelector('input').focus();return;
    }
    case 'section-up':{
      const row=b.closest('.section-edit');
      if(row.previousElementSibling)row.parentElement.insertBefore(row,row.previousElementSibling);
      (row.previousElementSibling?b:row.querySelector('input')).focus();return;
    }
    case 'clear-task-template':
      $('capture-template').value='';capturePreview();scheduleDraftSave();$('capture-title').focus();return;
    case 'task-use-template':{
      const template=taskTemplate(id);
      if(!template||template.list)return;
      if(!libraryCapture){openCapture(false,{title:template.title,template:id},'capture:'+crypto.randomUUID());return;}
      const {key,onDate}=libraryCapture, values=drafts.get(key)?.snapshot?.values;
      const previousTitle=values?.title?.[0], previousTemplate=taskTemplate(values?.['capture-template']?.[0]);
      if(previousTitle&&previousTitle!==previousTemplate?.title&&!confirm('Replace the title in your draft with this template?'))return;
      openCapture(onDate,undefined,key);
      $('capture-template').value=id;
      $('capture-title').value=template.title;capturePreview();scheduleDraftSave();
      return;
    }
    case 'start-task-focus':
      stashEditor();
      if(drafts.has('task:'+id)){notify('Save your changes before starting focus.');return;}
      openFocus(id);return;
    case 'focus':openFocus(id);return;
    case 'share-format':shareFormat(b.form,id);return;
    case 'share-more':renderShare(true);return;
    case 'share':openShare();return;
    case 'bulk':openBatch();return;
    case 'suggest-list':$('capture-list').value=id;$('capture-list-override').value='yes';capturePreview();scheduleDraftSave();return;
    case 'step-add':{
      const rows=$('step-rows');if(rows.children.length>=200)return;
      rows.insertAdjacentHTML('beforeend',stepRow({text:'',done:false},rows.children.length));
      rows.lastElementChild.querySelector('[type=text]').focus();scheduleDraftSave();return;
    }
    case 'step-remove':{
      const row=b.closest('.step-row'), nextRow=row.nextElementSibling||row.previousElementSibling;
      row.remove();
      Array.from($('step-rows').children).forEach((step,index)=>{
        const position=index+1;
        step.querySelector('[type=checkbox]').setAttribute('aria-label','Complete step '+position);
        step.querySelector('[type=text]').setAttribute('aria-label','Step '+position);
        step.querySelector('[data-action=step-remove]').setAttribute('aria-label','Remove step '+position);
      });
      (nextRow?.querySelector('[data-action=step-remove]')||$('task-checklist').querySelector('[data-action=step-add]')).focus();
      scheduleDraftSave();return;
    }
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
      case 'toggle-today':{
        const field=b.form.elements.dailySelection, today=now();
        const original=editor.source?.dailySelection||'';
        field.value=field.value===today?(original===today?'':original):today;
        field.dispatchEvent(new Event('change',{bubbles:true}));
        scheduleDraftSave();
        break;
      }
      case 'group-today':await commit([put('settings',{...preferences(),todayByList:!groupToday()})]);break;
      case 'plan-up':case 'plan-down':{
        const task=data.task.get(id);
        if(!task)return;
        const plan=untimedPlans(task).visible, down=action==='plan-down';
        const target=plan[plan.findIndex(t=>t.id===id)+(down?1:-1)];
        if(target){
          const form=$('plan-form');
          await arrangeTask(id,target.id,down);
          if(form.isConnected){
            const updated=untimedPlans(task).visible, index=updated.findIndex(t=>t.id===id);
            form.querySelector('[data-action=plan-up]').disabled=index<=0;
            form.querySelector('[data-action=plan-down]').disabled=index<0||index===updated.length-1;
          }
        }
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
      case 'order-up':case 'order-down':
        await moveListTask(id,{direction:action==='order-up'?-1:1},true);break;
      case 'order-to':
        closeSheet();await moveListTask(id,{section:b.dataset.section},true);break;
      case 'purge':{
        const task=data.task.get(id);
        if(!task?.deleted||!confirm('Permanently delete this task and its edit history? This cannot be undone.'))break;
        const others=tasks().filter(t=>t.id!==id);
        const changes=others.filter(t=>t.parentId===id).map(t=>put('task',{...t,parentId:''}));
        const assets=task.attachments.filter(a=>!assetUsed(a,id));
        await commit(changes,[remove('task',id),...assets.map(a=>remove('attachment',a))]);finishEditor('task:'+id);closeSheet();notify('Task permanently deleted');break;
      }
      case 'skip-occurrence':{
        const form=$('task-form'), t=data.task.get(form.dataset.id);
        if(!t||!sameValue(editor?.source,t))throw Error('This repeat changed. Reopen it before skipping.');
        const updated=fieldsFromForm(form,t);
        if(!scopedActive(t)||updated.repeat==='none'||!updated.title)break;
        if(updated.repeatPaused)throw new Error('Resume the repeat before skipping it.');
        stashEditor();if(drafts.has('task:'+t.id))throw Error('Save or cancel your edits before skipping this occurrence.');
        await advanceTask(t,true);finishEditor('task:'+t.id);closeSheet();break;
      }
      case 'restore-edit':{
        const task=data.task.get($('task-form')?.dataset.id), version=task?.history?.[Number(id)];

        if(!version)break;
        const complete=completeHistoryNotes(version);
        if(!confirm(complete?'Restore this title, note and dates in your draft?':'Restore this title and dates in your draft? Your current note stays in place.'))break;
        const {title,planned,due}=version;
        const plannedTime=planned?(version.plannedTime??(planned===task.planned?task.plannedTime||'':'')):'';
        const dueTime=due?(version.dueTime??(due===task.due?task.dueTime||'':'')):'';
        const duration=version.duration??(planned===task.planned?task.duration||0:0);
        const fields=$('task-form').elements;
        const projected=localPlan({...task,planned,plannedTime});
        const restored={title,planned:projected.planned,plannedTime:projected.plannedTime,due,dueTime,duration:duration||''};
        if(complete)restored.notes=version.notes;
        for(const [key,value] of Object.entries(restored))fields[key].value=value;
        fields.planned.dispatchEvent(new Event('change',{bubbles:true}));
        stashEditor();fields.title.focus();notify('Restored in draft. Save changes to keep it.');break;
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
        const changes=taskChanges(form);
        if(changes.children.length>=200)throw Error('Save these subtasks before adding more.');
        changes.children.push({id:crypto.randomUUID(),title});
        taskChangesChanged(form);break;
      }
      case 'remove-filter':{
        await commit([put('settings',{...preferences(),filters:preferences().filters.filter(f=>f.id!==id)})]);closeSheet();break;
      }
      case 'duplicate-list':{
        const source=data.list.get(id);
        if(!source)break;
        const copy={...source,id:crypto.randomUUID(),name:source.name.slice(0,63)+' (copy)'};
        delete copy.railRank;
        delete copy.pinnedEntry;
        delete copy.guidance;
        delete copy.routines;
        delete copy.purpose;
        const open=tasks().filter(t=>t.listId===id&&scopedActive(t));
        const copies=new Map(open.map(t=>[t.id,crypto.randomUUID()]));
        const records=open.map(t=>put('task',makeTask(t.title,{
          id:copies.get(t.id),listId:copy.id,parentId:copies.get(t.parentId)||'',
          notes:t.notes,steps:t.steps,tags:t.tags,attachments:t.attachments,priority:t.priority,
          planned:t.planned,due:t.due,plannedTime:t.plannedTime,dueTime:t.dueTime,duration:t.duration,
          section:t.section,rank:t.rank,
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
        const matching=[...data.template.values()].filter(t=>t.list&&t.name.toLowerCase()===name.toLowerCase());
        if(matching.length>1)throw new Error('Several list templates share that name. Rename one or choose a new name.');
        const existing=matching[0];
        if(existing&&!confirm('Update “'+existing.name+'” with the sections and open tasks from this list?'))break;
        const template=listTemplate({list,items});
        await commit([put('template',{id:existing?.id||crypto.randomUUID(),name,...template})]);openListTemplate();notify(existing?'List template updated':'List template saved');break;
      }
      case 'rename-list-template':{
        const template=data.template.get(id);
        if(!template?.list)break;
        const name=prompt('Template name',template.name)?.trim().slice(0,70);
        if(name){await commit([put('template',{...template,name})]);openListTemplate();}
        break;
      }
      case 'remove-template':{
        const template=data.template.get(id);
        if(template&&confirm('Delete “'+template.name+'”? Existing tasks and lists will stay in your workspace.')){
          await commit([],[remove('template',id)]);
          if(template.list)openListTemplate();else openTaskTemplates();
        }
        break;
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
        const starter=grocery?{list:{sort:'manual',sections:['Produce','Pantry']},items:[]}:
          {list:{group:'Home',sort:'manual'},items:['Clean kitchen','Do laundry','Take out recycling'].map(title=>({title}))};
        await createFromTemplate(grocery?'Groceries':'Weekly chores',starter,!grocery);break;
      }
      case 'widget':case 'pin-capture-widget':{
        if(isIOS&&action==='widget'){
          const list=data.list.get(state.scope);
          if(!list)break;
          const enabled=await native('listWidgetStatus',{id:list.id});
          dialog(sheetHeader('Task list widget',list.name)+'<p>Allow this list to show its name and up to five open task titles on your Home Screen.</p>'+
            '<p>Add Kritado’s Task list widget, then touch and hold it, choose Edit Widget and select this list.</p>'+
            '<button class="outline" data-action="toggle-list-widget" data-id="'+escape(list.id)+'" data-enabled="'+String(!enabled)+'">'+
            (enabled?'Remove from widget choices':'Allow this list')+'</button>'+formError());
          break;
        }
        if(isIOS){
          const title={journal:'Write journal',task:'Add task',next:'Next up',capture:'Quick capture'}[id];
          dialog(sheetHeader('Add a widget')+'<p>Press and hold the Home Screen, open the widget gallery and choose Kritado. Add the '+title+' widget.</p>'+
            (id==='next'?'<p>Allow a list in List actions → Task list widget, then choose it in Edit Widget.</p>':''),'sheet-title','pin-capture-widget');break;
        }
        const message=await native('widget',action==='pin-capture-widget'?{kind:id}:
          isAndroid&&id?{kind:'agenda',source:'list/'+id}:{});
        if(message)notify(message);
        break;
      }
      case 'toggle-list-widget':{
        const enabled=b.dataset.enabled==='true';
        await native('setListWidget',{id,enabled});closeSheet();
        notify(enabled?'List available to widgets':'List removed from widget choices');break;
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
      case 'repeat-export':await applyRepeatCleanup(true);break;
      case 'repeat-trash':await applyRepeatCleanup(false);break;
      case 'restore':await taskTrash(id,true);break;
      case 'list-delete':{
        const list=data.list.get(id);
        const warning=list?.guidance?.length||list?.routines?.length||list?.pinnedEntry||list?.purpose?
          ' Its list notes, checklists and pin will be removed. Journal entries will stay in Journal.':'';
        if(!confirm('Remove this list? Its tasks will move to Inbox.'+warning))break;
        const toMove=tasks().filter(t=>t.listId===id).map(t=>put('task',{...t,listId:'',section:'',rank:0}));
        const pref=preferences(),next=keepGroups(pref,list?.group);
        if(next!==pref||pref.defaultList===id||pref.briefPick?.listId===id){
          if(next.defaultList===id)next.defaultList='';
          if(next.briefPick?.listId===id)delete next.briefPick;
          toMove.push(put('settings',next));
        }
        await commit(toMove,[remove('list',id)]);
        state.scope='inbox';state.mode='day';state.limit=50;render();closeSheet();notify('List removed. Tasks are in Inbox.');break;
      }
      case 'template-save':{
        const form=$('task-form'), t=fieldsFromForm(form,data.task.get(form.dataset.id));
        if(!t.title)throw new Error('Enter a title for the template.');
        const name=prompt('Template name',t.title)?.trim().slice(0,70);if(!name)break;
        await commit([put('template',{id:crypto.randomUUID(),name,title:t.title,notes:t.notes,steps:t.steps.map(s=>({...s,done:false})),tags:t.tags})]);notify('Template saved');break;
      }
      case 'duplicate':{
        const form=$('task-form');
        if(!form.reportValidity())break;
        const t=fieldsFromForm(form,data.task.get(form.dataset.id));
        if(!t.title)throw new Error('Enter a title before duplicating.');
        const copy=duplicateTask(t);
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
      case 'attachment-save':{const a=await native('asset',{id});if(a)await native('export',attachmentExport(a));break;}
      case 'remove-pending-child':
      case 'attachment-remove':{
        const form=$('task-form'),changes=taskChanges(form);
        if(action==='remove-pending-child')changes.children=changes.children.filter(child=>child.id!==id);
        else if(changes.files.some(file=>file.id===id))changes.files=changes.files.filter(file=>file.id!==id);
        else if(!changes.removed.includes(id))changes.removed.push(id);
        taskChangesChanged(form);break;
      }
      case 'print-checklist':await printChecklist();break;
      case 'save-checklist-pdf':await printChecklist('save');break;
      case 'share-pdf':await printChecklist('share');break;
      case 'share-text':await share(false);break;
      case 'share-image':await share(true);break;
      case 'copy-checklist':case 'save-checklist-text':await share(false,true);break;
      case 'save-checklist-image':await share(true,true);break;
      case 'journal-entry-menu':
        await openJournalEntryMenu(id,b.dataset.selection??journalSelection(id));delete b.dataset.selection;break;
      case 'journal-tag-widget':
        showJournalTagWidget(await native('journalWidgetTag'));break;
      case 'journal-tag-enable':
      case 'journal-tag-disable':{
        const tag=action==='journal-tag-enable'?id:'';
        await native('setJournalWidgetTag',{tag});
        if(currentSheet(b))showJournalTagWidget(tag,tag||$('widget-journal-tag')?.value||'');
        break;
      }
      case 'journal-tag-add':notify(await native('widget',{kind:'tag'}));break;
      case 'journal-visibility':{
        const hide=b.dataset.visibility==='books';
        if(hide&&!inBook(id))throw Error('Add this entry to a book first.');
        const updated=journal.setBookOnly(id,hide);
        await commit([put('journal',updated)]);
        if(currentSheet(b))closeSheet();
        notify(hide?'Kept in Books only.':'Shown in your journal.');
        break;
      }
      case 'sticky-style':{
        const style=await native('stickyStyle');
        if(currentSheet(b))dialog(sheetHeader('Sticky note appearance')+feedback.stickyControls(style)+
          '<footer class="form-actions"><button class="primary" data-action="save-sticky-style">Apply to sticky notes</button></footer>'+formError(),'sheet-title','sticky-style');
        break;
      }
      case 'save-sticky-style':
        await feedback.saveStickyStyle();
        if(currentSheet(b)){if(!settingsBack())closeSheet();notify('Sticky notes updated');}
        break;
      case 'journal-sticky':{
        await journal.queue;
        const enabled=isIOS&&await native('stickyNoteStatus',{id});
        await showStickyNote(id,enabled);break;
      }
      case 'journal-pin':{
        journalSource(id);
        if(!isAndroid&&b.dataset.enable==='true')await feedback.saveStickyStyle();
        if(isIOS){
          const enabled=b.dataset.enable==='true';
          await native('setStickyNote',{id,enabled});
          if(currentSheet(b))await showStickyNote(id,enabled);
        }else{
          const message=await native('widget',{kind:'sticky',id});
          if(currentSheet(b))closeSheet();
          if(message)notify(message);
        }
        break;
      }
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
        await addJournalAsset(id,file.staged?file:{...file,id:crypto.randomUUID()},()=>source&&currentSheet(source),photo);
        if(currentSheet(source))resumeWriting(id);
        break;
      }
      case 'journal-capture-photo':await startMedia('photo',id);break;
      case 'journal-record-audio':await startMedia('audio',id);break;
      case 'journal-file':await openJournalAsset(id,b.dataset.entry);break;
      case 'journal-place-file':{
        if(journalEditingId!==b.dataset.entry||!journal.editing(b.dataset.entry)?.attachments?.includes(id))break;
        placeJournalFile(b.dataset.entry,id);resumeWriting(b.dataset.entry);break;
      }
      case 'journal-remove-file':{
        const entryId=b.dataset.entry;
        const ids=journal.editing(entryId)?.attachments||[];
        if(journalEditingId!==entryId||!ids.includes(id))break;
        journal.input(entryId,journal.text(entryId).split('\n').filter(line=>line!==mediaToken(id)).join('\n'));
        changeJournalMetadata(entryId,'attachments',ids.filter(file=>file!==id),
          (journal.pending.get(entryId)?.stagedFiles||[]).filter(file=>file.id!==id));
        await checkpointJournalDrafts();
        if(currentSheet(b))journalFileSheet(entryId);
        break;
      }
      case 'journal-template-delete':
        if(confirm('Delete this template? Existing entries keep their text.')){
          if(data.template.get(id)?.prompt)await commit([],[remove('template',id)]);
          openJournalTemplates();
        }
        break;
      case 'journal-pdf-options':journalPdfOptions(id);break;
      case 'journal-print':await printJournal(id);break;
      case 'journal-share-pdf':await printJournal(id,'share');break;
      case 'journal-save-pdf':await printJournal(id,'save');break;
      case 'journal-link-task':openJournalTaskPicker(id);break;
      case 'journal-unlink':
        changeJournalMetadata(id,'taskIds',(journal.editing(id)?.taskIds||[]).filter(task=>task!==b.dataset.task));
        $('journal-field-'+id)?.focus({preventScroll:true});break;
      case 'journal-delete':case 'journal-restore':case 'journal-purge':{
        const source=journalEntrySource;
        await changeJournalTrash(id,action);
        if(action==='journal-delete'&&currentSheet(b)&&data.journal.get(id)?.deleted){
          // Committing the deletion rerenders the day and clears its entry.
          // Return through the same path as Back, including filters and scroll.
          sheetReturn=null;closeSheet();
          journalEntryId=id;journalEntrySource=source;
          await leaveJournal();
        }
        break;}
      case 'backup':await backup();break;
      case 'protected-backup':backupPassword();break;
      case 'recovery-open':await recovery.show(stillHere);break;
      case 'recovery-schedule':await recovery.schedule($('recovery-cadence').value,stillHere);break;
      case 'recovery-save':await recovery.capture();if(stillHere())await recovery.show(stillHere);notify('Recovery point verified');break;
      case 'recovery-review':await recovery.review(id,stillHere);break;
      case 'recovery-remove':await recovery.confirmRemoval(stillHere);break;
      case 'recovery-erase':await recovery.erase(id,stillHere);break;
      case 'export-notes':{
        const task=id?data.task.get(id):null;
        const rows=id?(task?[task]:[]):tasks().filter(t=>!t.deleted);
        if(!rows.length){notify('There are no saved tasks to export');break;}
        const format=b.closest('.notes-export').querySelector('select').value==='md'?'md':'txt';
        const serialize=format==='md'?taskNotesMarkdown:taskNotesText;
        const text=serialize(withVisibleSections(rows).map(localPlan),listName,a=>data.attachment.get(a)?.name,sectionName);
        b.focus({preventScroll:true});
        if(await native('export',{name:'kritado-'+(id?'task':'tasks')+'-'+now()+'.'+format,text}))notify('Task export saved');
        break;
      }
      case 'export-csv':{
        const rows=tasks().filter(t=>!t.deleted&&!t.skipped).map(localPlan).map(t=>[t.title,t.listId?listName(t.listId):'',t.notes,
          t.planned,t.due,t.dueTime,t.reminder,t.priority?'Yes':'',t.tags.join('; '),t.completed?new Date(t.completed).toISOString():'']);
        if(await native('export',{name:'kritado-tasks-'+now()+'.csv',text:writeTaskCsv(rows)}))notify('Task CSV saved');
        break;
      }
      case 'import':await importBackup(stillHere);break;
      case 'ms-todo':await openMicrosoftImport({dialog:settingsDialog('ms-todo'),sheetHeader,work,currentSheet,isCurrent:stillHere,from64,data,commit,closeSheet,notify,requestTaskAlerts});break;
      case 'import-tasks':await previewTaskFile(stillHere);break;
      case 'import-calendar':
        // Calendar's menu closes before the native picker returns. Its trigger remains visible.
        await previewCalendarImport(null,b.id==='calendar-import'?
          ()=>inCalendar()&&!$('calendar-task-actions').hidden&&!$('sheet').open:stillHere);
        break;
      case 'dismiss-backup':
        await commit([put('settings',{...preferences(),backupDismissed:now()})]);break;
      case 'confirm-tasks':{
        if(!fileDraft)break;
        const draft=fileDraft;
        const selected=draft.tasks.filter(t=>draft.selected.has(t.id));
        if(!selected.length)throw new Error('Select at least one task.');
        const used=new Set(selected.map(t=>t.listId));
        await commit([...draft.lists.filter(l=>used.has(l.id)).map(l=>put('list',l)),...selected.map(t=>put('task',t))]);
        closeSheet();fileDraft=null;notify(selected.length+(selected.length===1?' task imported':' tasks imported'));
        await requestTaskAlerts(selected);break;
      }
      case 'recover-item':{
        const records=importDraft;
        if(!records)break;
        await journal.queue;
        if(!draftsReady&&!await openProtectedDrafts())throw Error('Reopen Kritado before recovering an item so it can check local drafts.');
        if(!currentSheet(b)||importDraft!==records)break;
        const route=settingsOrigin?.route;
        openItemRestore(records,{data,work,dialog:(html,focus)=>dialog(html,focus,route,true),back:settingsBack,
          sheetHeader,closeSheet,notify,readFile:id=>native('asset',{id}),native,assetUsed,
          verify:({kind,value},current,mode)=>{
            if(mode==='replace'&&(drafts.has(kind+':'+value.id)||journal.pending.has(value.id)))throw Error('Save or discard the existing draft first, or keep both copies.');
          },commit});break;
      }
      case 'import-confirm':{
        const records=importDraft;
        if(!records)break;
        await journal.queue;
        if(!draftsReady&&!await openProtectedDrafts())throw new Error('Could not read this device’s drafts. Reopen Kritado and retry the restore.');
        if(!currentSheet(b)||importDraft!==records)break;
        // Serialize replacement with draft checkpoints. A share arriving during the
        // native transaction is checkpointed after the retired edits have been removed.
        const restore=draftWrites.then(async()=>{
          if(affectedRestoreDrafts())throw Error('Save or discard editor drafts before replacing the workspace.');
          const kept=retainedOnRestore(drafts);
          await native('commit',{replace:true,upsert:records,drop:[],drafts:encodeDrafts(kept)});
          journal.blank.clear();journal.pending.clear();changedJournalDrafts.clear();
          clearTimeout(journalDraftTimer);journalDraftTimer=0;
          storageWarning=false;draftButton();
        });
        draftWrites=restore.then(()=>true,()=>false);
        await restore;importDraft=null;
        state.scope='all';await reload(true);missedDirty=true;closeSheet();notify('Backup restored');break;
      }
      case 'reminder-wake':{
        const button=$('after-quit'),enabled=await native('reminderWake',{enabled:button.dataset.enabled!=='true'});
        if(!currentSheet(button))break;
        showWakeSetting(button,enabled);
        $('notification-status').textContent=enabled?'Windows can start Kritado for a reminder while you are signed in. Keep this executable in its current folder.':'Keep Kritado in the notification area to receive reminders.';
        break;
      }
      case 'notifications':{
        const output=$('notification-status');
        if(output)output.textContent='Checking notification access…';
        const result=await native('notifications');
        if(output)output.textContent=result?.message||result;
        break;
      }
    }
  });
}
document.addEventListener('click',event=>cloudSync.afterCommit(()=>onAction(event)));
const dropTarget=e=>e.target.closest(state.mode==='week'?'[data-plan-row], #calendar .date-cell, #calendar .calendar-agenda':'[data-plan-row]');
let markedDrop=null;
function sharedTextFile(name,text){
  const suffix=name.split('.').pop().toLowerCase();
  const formats={eml:'message/rfc822',ics:'text/calendar',txt:'text/plain',md:'text/plain'};
  if(!Object.hasOwn(formats,suffix))throw new Error('Choose an email (.eml), calendar (.ics), or text (.txt or .md) file.');
  return {event:'sharedContent',subject:name,mime:formats[suffix],text};
}
function externalDrop(e){
  return !draggedTask && e.dataTransfer?.types.some(type=>['Files','text/uri-list','text/plain','text/html'].includes(type))&&
    (!e.target.closest('input,textarea,[contenteditable=true]')||e.dataTransfer.types.includes('Files'));
}
document.addEventListener('dragover',e=>{if(externalDrop(e)){e.preventDefault();e.dataTransfer.dropEffect='copy';}});
document.addEventListener('drop',async e=>{
  if(!externalDrop(e))return;
  e.preventDefault();
  try{
    const transfer=e.dataTransfer;
    if(transfer.files.length){
      const file=transfer.files[0];
      if(transfer.files.length!==1||file.size>2*1024*1024)throw new Error('Drop one email, calendar, or text file up to 2 MB.');
      receiveContent(sharedTextFile(file.name,new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())));
    }else{
      const text=transfer.getData('text/plain')||transfer.getData('text/uri-list');
      receiveContent(text?{text}:{mime:'text/html',text:transfer.getData('text/html')});
    }
  }catch(error){notify(error.message||'Could not read this file.');}
});
function clearDrop(){
  markedDrop?.classList.remove('drop-target');
  markedDrop=null;
}
document.addEventListener('dragstart',e=>{
  const handle=e.target.closest('[data-action=plan-task][draggable], [data-calendar-plan][draggable]');
  if(!handle||!planningContext())return;
  draggedTask=handle.dataset.calendarPlan||handle.dataset.id;
  planTargets=new Set(untimedPlans(data.task.get(draggedTask)).visible.map(row=>row.id));
  e.dataTransfer.setData('application/x-kritado-task',draggedTask);
  e.dataTransfer.effectAllowed='move';
});
document.addEventListener('dragover',e=>{
  if(!draggedTask)return;
  const target=dropTarget(e);
  if(!target||target.dataset.planRow===draggedTask||
    (target.dataset.planRow&&!planTargets.has(target.dataset.planRow))){clearDrop();return;}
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
document.addEventListener('dragend',()=>{draggedTask='';planTargets.clear();clearDrop();});
const cancelTaskDrag=enableTaskDrag($('agenda'),(id,destination)=>work(()=>moveListTask(id,destination)));
document.addEventListener('beforeinput',e=>stopOversizeInput(e,e.data??e.dataTransfer?.getData('text/plain')));
document.addEventListener('paste',e=>stopOversizeInput(e,e.clipboardData?.getData('text/plain')));
function journalSelection(id) {
  const field=$('journal-field-'+id);
  if(!field)return '';
  const selection=window.getSelection(), reading=field.closest('.journal-card').querySelector('.journal-reading');
  const excerpt=field.getClientRects().length?field.value.slice(field.selectionStart,field.selectionEnd):
    selection&&reading.contains(selection.anchorNode)&&reading.contains(selection.focusNode)?selection.toString():'';
  return excerpt.trim().slice(0,MAX_JOURNAL_BODY);
}
// Keep the native selection intact until the action has captured it. Never
// offer a task for a draft, for other controls, or in Journal-only mode.
function positionJournalSelection(){
  if(!journalEntryId||journalEditingId)return;
  const button=$('journal-entries').querySelector('.journal-selection-task');
  if(!button)return;
  const selection=window.getSelection();
  if($('sheet').open||selection?.isCollapsed||!selection?.rangeCount||preferences().home!=='both'||
    !journalSelection(journalEntryId)){button.hidden=true;return;}
  const range=selection.getRangeAt(0).getBoundingClientRect();
  const card=button.closest('.journal-card'), box=card.getBoundingClientRect();
  const page=card.querySelector('.journal-page-scroll').getBoundingClientRect();
  if(range.bottom<page.top||range.top>page.bottom){button.hidden=true;return;}
  button.hidden=false;
  const left=Math.min(range.left-box.left,box.width-button.offsetWidth);
  const top=range.bottom+8+button.offsetHeight<=page.bottom?range.bottom+8:range.top-8-button.offsetHeight;
  button.style.left=Math.max(0,left)+'px';
  button.style.top=Math.max(page.top-box.top,top-box.top)+'px';
}
document.addEventListener('selectionchange',positionJournalSelection);
window.addEventListener('resize',positionJournalSelection);
document.addEventListener('pointerdown',e=>{
  if(e.target.closest('.journal-selection-task'))e.preventDefault();
  const b=e.target.closest('[data-action=journal-entry-menu]');
  if(b)b.dataset.selection=journalSelection(b.dataset.id);
});
function previewTaskNotes(){
  if($('task-note-format')?.open)
    $('note-preview').innerHTML=journalBodyHtml($('task-form').elements.notes.value,true);
}
document.addEventListener('toggle',e=>{
  if(e.target.id==='task-note-format')previewTaskNotes();
  if(e.target.matches('.action-disclosure'))syncBackNavigation();
},true);
document.addEventListener('input',e=>{
  const feedback=e.target.form?.querySelector('#form-error');
  if(feedback&&!feedback.hidden){feedback.hidden=true;feedback.textContent='';}
  if(e.target.id==='search-minutes'){searchLimit=searchBoth()?4:60;renderSearch($('search-field').value);}
  if(e.target.name==='notes'&&e.target.form?.id==='task-form')previewTaskNotes();
  if(e.target.matches('.journal-text')){journalInput(e.target);return;}
  if(e.target.dataset.journalTitle){const id=e.target.dataset.journalTitle;journal.input(id,journal.text(id),e.target.value);return;}
  if(e.target.id==='journal-query')renderJournalSearch();
  if(e.target.id==='journal-task-query')renderJournalTaskPicker();
  if(e.target.form===editor?.form)scheduleDraftSave();
  if(e.target.id==='inline-title'){
    inlineBaseDay=editedCaptureDay(e.target,inlineBaseDay);
    state.inlineDraft=e.target.value;if(!state.inlineDraft.trim()){state.inlineLiteral=false;state.inlineFields=[];}
    syncInline();scheduleDraftSave();
  }
  if(e.target.id==='capture-plan')$('capture-plan-override').value='yes';
  if(e.target.id==='capture-title')$('capture-baseline').value=editedCaptureDay(e.target,$('capture-baseline').value);
  if(['capture-title','capture-plan','capture-due'].includes(e.target.id))capturePreview();
  if(e.target.id==='capture-title'&&innerHeight<=540)requestAnimationFrame(()=>{
    if(document.activeElement===e.target&&e.target.getBoundingClientRect().top<$('sheet').getBoundingClientRect().top)
      e.target.scrollIntoView({block:'nearest'});
  });
  if(e.target.id==='search-field'){
    searchQuery=e.target.value;searchLimit=searchBoth()?4:60;
    if(searchBoth())$('journal-query').value=searchQuery;
    resetRelatedSearch();clearTimeout(searchTimer);
    searchTimer=setTimeout(()=>{renderSearch(searchQuery);if(searchBoth())renderJournalSearch();},110);
  }
  if(e.target.form?.id==='task-form'&&/^(repeat|interval|due|planned|reminder|missed)/.test(e.target.name))repeatPreview();
});
document.addEventListener('change',e=>{
  if(e.target.form?.id==='repeat-cleanup-form'){updateRepeatPreview(e.target.name==='list');return;}
  if(e.target.matches('#welcome-flow [name=home]')){welcomeHome=e.target.value;welcomeTried.clear();showWelcome();document.querySelector('#welcome-flow [name=home]').focus();return;}
  if(e.target.id==='journal-date'){
    const day=e.target.value, change=()=>setDate(day,day===now());
    if(guardJournalEdits(change))e.target.value=state.date;else change();
    return;
  }
  if(e.target.id==='journal-tag-filter'){libraryTag=e.target.value;libraryLimit=24;renderJournalLibrary();return;}
  if(e.target.id==='calendar-layer'){
    state.calendarLayer=calendarContent(e.target.value);localStorage.setItem('kritado.calendar.content',state.calendarLayer);
    state.limit=50;render();return;
  }
  if(e.target.form?.id==='journal-export-form'){
    const photos=e.target.form.elements.photos;
    photos.closest('label').hidden=e.target.form.elements.format.value!=='html';
  }
  if(e.target.form?.id==='journal-search-form'&&e.target.name!=='query')renderJournalSearch();
  if(e.target.form?.id==='settings-form'){
    if(e.target.name==='palette'&&e.target.value==='nakshatra'){
      const fonts=e.target.form.elements.fontFamily;fonts.value='tiro';fonts.dispatchEvent(new Event('change',{bubbles:true}));
    }
    applyTheme();
  }
  if(e.target.form?.id==='plan-form')previewPlan();
  if(e.target.form?.id==='event-form'){
    if(e.target.name==='preset')updateEventPreset(calendarTask);
    if(e.target.name==='allDay')updateEventTime();
  }
  if(e.target.form===editor?.form)scheduleDraftSave();
  if(e.target.id==='inline-due'){state.inlineDue=e.target.value;syncInline();scheduleDraftSave();}
  if(e.target.id==='inline-list'){state.inlineList=e.target.value;syncInline();scheduleDraftSave();}
  if(e.target.id==='capture-list')$('capture-list-override').value='yes';
  if(e.target.id==='capture-plan')$('capture-plan-override').value='yes';
  if(e.target.name==='destinationList'||(e.target.form?.id==='link-form'&&e.target.name==='list'))updateSections(e.target.form);
  if(['capture-smart','capture-list','capture-section','capture-plan','capture-due'].includes(e.target.id))capturePreview();
  if(e.target.form?.id==='task-form'){
    if(/^(repeat|interval|due|planned|reminder|missed)/.test(e.target.name))repeatPreview();
  }
  if(e.target.form?.id==='filter-form'&&['filterList','filterStatus','important','minutes','includeUnknown'].includes(e.target.name)){searchLimit=searchBoth()?4:60;renderSearch($('search-field').value);}
  if(e.target.id==='share-image-page'){renderChecklist(e.target.form);$('share-preview').scrollTop=0;}
  else if(e.target.form?.id==='share-form')renderShare();
  if(e.target.id==='batch-operation'){$('batch-date').hidden=e.target.value!=='plan';$('batch-list').hidden=e.target.value!=='move';}
});
const calendarKeySteps={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7};
document.addEventListener('keydown',e=>{
  if(e.defaultPrevented||composing(e))return;
  const inField=e.target.matches('textarea,input,select,[contenteditable]');
  if(e.key==='Escape'&&savingEditor()){e.preventDefault();return;}
  if($('journal-leave').open||$('sync-review')?.open||$('backup-progress')?.open)return;
  if((e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey&&e.key.toLowerCase()==='s'&&journalEditingId&&!$('sheet').open){
    e.preventDefault();
    if(!e.repeat&&journal.pending.has(journalEditingId))void work(()=>saveJournalEditor(journalEditingId,true));
    return;
  }
  if(e.key==='Escape'&&!$('sheet').open&&dismissMenu()){e.preventDefault();return;}
  if(e.target.id==='task-title'&&e.key==='Enter'){
    e.preventDefault();if(!e.repeat)e.target.form.requestSubmit();return;
  }
  // Handle Settings Back before the browser's dialog cancel, which can be non-cancelable.
  if(e.key==='Escape'&&e.target.closest('dialog')===$('sheet')&&
      $('sheet').contains(document.activeElement)&&$('settings-path')&&
      !e.target.matches('select,input[type=date],input[type=time],input[type=datetime-local]')){
    if(e.repeat||settingsBack()){e.preventDefault();return;}
  }
  if(state.rail&&!$('sheet').open&&e.key==='Escape'){
    setTaskHome(false);e.preventDefault();return;
  }
  if(!inField&&!isAndroid&&e.ctrlKey&&!e.altKey&&!e.shiftKey&&e.key.toLowerCase()==='j'&&state.ready&&!$('sheet').open){
    e.preventDefault();if(!e.repeat)openJournal(state.date);return;
  }
  if(e.key==='Escape'&&reviewMode&&!$('sheet').open){e.preventDefault();closePeriodReview();return;}
  if(e.key==='Escape'&&inCalendar()&&state.calendarDetail&&!$('sheet').open){e.preventDefault();showCalendarGrid();return;}
  if(e.key==='Escape'&&!$('journal-calendar-back').hidden&&!$('sheet').open){e.preventDefault();returnToTimeline();return;}
  if(e.key==='Escape'&&state.scope==='journal'&&!$('sheet').open){
    e.preventDefault();
    journalBack();
    return;
  }
  const cell=e.target.closest('#calendar .date-cell');
  if(cell&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.shiftKey){
    const date=cell.dataset.id;
    let next='';
    if(Object.hasOwn(calendarKeySteps,e.key)){
      next=shiftDay(date,calendarKeySteps[e.key]);
    }
    else if(e.key==='Home'||e.key==='End')next=shiftDay(calendarWeekStart(date),e.key==='Home'?0:6);
    if(validDay(next)){
      e.preventDefault();selectCalendarDate(next);return;
    }
  }
  // Control+K edits text on Apple keyboards. Command+K still opens Search.
  if((e.metaKey||(e.ctrlKey&&!(appleKeyboard&&inField)))&&e.key.toLowerCase()==='k'&&!e.altKey&&state.ready&&!$('sheet').open){e.preventDefault();if(!guardJournalEdits(openSearch))openSearch();return;}
  if(e.target.id==='capture-title'&&e.key==='Enter'&&!e.shiftKey){e.preventDefault();$('capture-form').requestSubmit();return;}
  if(e.target.id==='search-field'&&e.key==='Enter'){e.preventDefault();renderSearch(e.target.value);if(searchBoth())renderJournalSearch();return;}
  if(e.key.toLowerCase()==='n'&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!$('sheet').open&&!inField&&state.ready){
    e.preventDefault();
    if(state.scope==='journal'&&(journalView==='books'||bookReader())){
      $('journal-books').querySelector('[data-book-action="'+(books.bookId?'write':'create')+'"]')?.click();return;
    }
    if(guardJournalEdits(()=>startWriting()))return;
    if(inCalendar()&&state.calendarLayer==='journal')startWriting();
    else if(state.scope==='journal')startWriting();else openCapture();
  }
});
document.addEventListener('submit',e=>{
  e.preventDefault();const form=e.target,submitTarget=e.submitter?.value;
  if(form.id==='journal-search-form'){renderJournalSearch();return;}
  syncDay();
  work(async()=>{
    if(form.id==='list-note-form'){await listNotes.save(form);return;}
    if(form.id==='backup-password'){
      const password=form.elements.password.value;
      if(password!==form.elements.repeat.value)throw new Error('The passphrases do not match.');
      await backup(password);return;
    }
    if (form.id === 'inline-form') {
      const raw = new FormData(form).get('title');
      const {title,listId,planned,due,reminder,tags,repeat}=inlinePreview(raw);
      if (!title) throw new Error('Enter a task title.');
      const section=listId===state.scope?selectedSection()?.id||'':'';
      const task=makeTask(title,{listId,section,planned,due,reminder,repeat,tags:[...new Set(tags)]});
      const submittedKey=inlineKey,snapshot=JSON.stringify(inlineSnapshot());
      // A slow write must preserve what was typed while it was in progress.
      await commit([put('task',task)]);
      if(submittedKey===inlineKey){
        if(snapshot===JSON.stringify(inlineSnapshot())){
          resetInline();
          if(isIOS&&!isMac)$('inline-title')?.blur();
          else if(!$('sheet').open)$('inline-title')?.focus({preventScroll:true});
        }
      }else if(snapshot===JSON.stringify(drafts.get(submittedKey)?.inline))storeDraft(submittedKey,null);
      confirmCapture([task]);
      await requestTaskAlerts([task]);
      return;
    }
    if(form.id==='link-form'){
      const formData=new FormData(form), url=httpsLink(formData.get('url'));
      if(!url)throw new Error('Paste an HTTPS link without embedded credentials.');
      const task=makeTask(formData.get('title').trim()||url.hostname,{notes:url.href,listId:formData.get('list'),section:sectionFor(formData.get('list'),formData.get('section')),planned:formData.get('plan')});
      await commit([put('task',task)]);closeSheet();
      notify('Link saved as a task',undoCapture([task]));return;
    }
    if(form.id==='plan-form'){
      const values=new FormData(form);
      await movePlannedTask(form.dataset.id,values.get('day'),values.get('scope')||'plan',values.has('shiftAlerts'));return;
    }
    if(form.id==='journal-export-form'){await exportJournal(form);return;}
    if(form.id==='journal-details-form'){
      const raw=form.elements.tags.value.split(',').map(tag=>tag.trim().replace(/^#+/,'').trim()).filter(Boolean);
      if(raw.some(tag=>tag.length>32))throw Error('Keep each tag to 32 characters or fewer.');
      const distinct=new Map();
      for(const tag of raw)if(!distinct.has(journalKey(tag)))distinct.set(journalKey(tag),tag);
      if(distinct.size>12)throw Error('Use up to 12 tags per entry.');
      changeJournalMetadata(form.dataset.id,'tags',[...distinct.values()]);
      if(currentSheet(form))resumeWriting(form.dataset.id);
      return;
    }
    if(form.id==='task-template-form'){
      const f=new FormData(form), name=f.get('name').trim(), title=f.get('title').trim();
      const lines=f.get('steps').split(/\r?\n/).map(text=>text.trim()).filter(Boolean);
      const tags=[...new Set(f.get('tags').split(',').map(tag=>tag.trim()).filter(Boolean))];
      if(!name||!title)throw new Error('Enter a template name and task title.');
      if(lines.length>200||lines.some(line=>line.length>500))throw new Error('Use up to 200 steps of 500 characters each.');
      if(tags.length>30||tags.some(tag=>tag.length>50))throw new Error('Use up to 30 tags of 50 characters each.');
      await commit([put('template',{id:form.dataset.id||crypto.randomUUID(),name,title,notes:f.get('notes'),steps:lines.map(text=>({text,done:false})),tags})]);
      if(currentSheet(form))openTaskTemplates();
      notify('Template saved');return;
    }
    if(form.id==='journal-template-form'){
      const f=form.elements,name=f.name.value.trim(),prompt=f.body.value;
      if(!name||!prompt.trim()||prompt.length>1500)throw Error('Enter a name and up to 1,500 characters of prompts.');
      if(form.dataset.id&&!data.template.get(form.dataset.id)?.prompt)throw Error('This template was removed.');
      if(!form.dataset.id&&[...data.template.values()].filter(t=>t.prompt).length>=10)throw Error('You can save up to 10 personal journal templates.');
      await commit([put('template',{id:form.dataset.id||crypto.randomUUID(),name,prompt})]);
      if(currentSheet(form))openJournalTemplates();
      return;
    }
    if(form.id==='journal-date-form'){
      const id=form.dataset.id, day=form.elements.day.value;
      if(!validDay(day))throw new Error('Choose a valid entry date.');
      // The commit redraws the old date, which can clear the reader's origin.
      const origin=journalEntrySource;
      await updateJournalEntry(id,entry=>{
        if(entry.day===day)return;
        return commit([put('journal',{...entry,day,updated:Date.now()})]);
      });
      if(currentSheet(form)){
        journalEntryId=id;journalEntrySource=origin;
        openJournal(day,id);
      }
      notify('Entry date saved');return;
    }
    if(form.id==='journal-note-form'){
      const id=form.dataset.id, task=data.task.get(id), day=form.elements.day.value, body=form.elements.body.value;
      if(!task||task.deleted)throw new Error('This task is unavailable.');
      if(!body.trim()||body.length>MAX_JOURNAL_BODY)throw new Error('Enter a note up to 40,000 characters.');
      const entry=makeJournal(day,{body,type:'taskNote',taskIds:[id]});
      await journal.enqueue(()=>{
        return commit([put('journal',entry)]);
      });
      if(currentSheet(form)&&(pendingLaunch.length||!returnToTask(form.taskOrigin)))closeSheet(false);
      notify('Journal update saved');return;
    }
    if(form.id==='journal-link-form'){
      if(!submitTarget)return;
      const id=form.dataset.id;
      const task=data.task.get(submitTarget), entry=journal.editing(id);
      if(!task||task.deleted||!entry||preferences().home!=='both')throw new Error('This task is unavailable.');
      changeJournalMetadata(id,'taskIds',addJournalTask(entry,task.id).taskIds);
      if(currentSheet(form))resumeWriting(id);
      return;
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
      if(f.get('filterList')&&f.get('filterList')!=='inbox'&&!data.list.has(f.get('filterList')))throw Error('This list is unavailable. Choose another list.');
      if(f.get('query').length>120)throw new Error('Shorten the search to 120 characters to save this filter.');
      if(!activeFilter&&filters.length>=20)throw new Error('Remove an existing saved filter first.');
      const next={id:activeFilter?.id||crypto.randomUUID(),name,query:f.get('query'),listId:f.get('filterList'),status:f.get('filterStatus'),important:f.has('important'),
        ...(Number(f.get('minutes'))?{minutes:Number(f.get('minutes')),includeUnknown:f.has('includeUnknown')}:{})};
      await commit([put('settings',{...pref,filters:[...filters.filter(x=>x.id!==next.id),next]})]);openSearch('tasks',next);notify('Filter saved');return;
    }
    if(form.id==='intake-form'){await saveSharedContent(form);return;}
    if(form.id==='capture-form'){
      const editorKey=editor?.key;
      const values=new FormData(form), rows=captureRows(values.get('title'));
      if(!rows)throw new Error('Use up to 200 lines with at most 500 characters per task.');
      if(!rows.length)throw new Error('Enter a task title.');
      const incoming=sharedDraftFile(values.get('sharedFile'));
      if(incoming&&rows.length!==1)throw new Error('Use one title for a task with a shared file.');
      const templateId=$('capture-template').value, template=taskTemplate(templateId);
      if(templateId&&!template)throw Error('This template is unavailable. Choose another template or remove it.');
      if(template&&rows.length!==1)throw Error('Use one title or remove the template before adding several tasks.');
      const created=rows.map(parsed=>{
        const listId=parsed.list,section=listId===values.get('list')?sectionFor(listId,values.get('section')):'';
        return makeTask(parsed.title,{listId,section,planned:parsed.planned,due:values.get('due')||'',repeat:parsed.repeat||'none',reminder:parsed.reminder||'',
          attachments:incoming?[incoming.id]:[],notes:template?.notes||'',steps:template?.steps||[],tags:[...new Set([...(template?.tags||[]),...parsed.tags])].slice(0,30)});
      });
      await commit([...created.map(t=>put('task',t)),...(incoming?[put('attachment',await sharedAttachment(incoming))]:[])]);
      const stillEditing=editor?.form===form;
      finishEditor(editorKey);if(stillEditing)closeSheet();
      confirmCapture(created,incoming?.id);
      await requestTaskAlerts(created);
    }else if(form.id==='task-form'){
      const draftKey=editor?.key;
      if(form.recovery&&data.task.has(draftKey.slice(5)))throw Error('The original task is back. Reopen your draft to review it.');
      const previous=form.recovery||data.task.get(form.dataset.id);
      if(!previous)throw Error('This task was removed. Your draft is still here.');
      if(editor?.source&&editor.source!==previous&&!sameValue(editor.source,previous)){
        stashEditor();openTask(previous.id);notify('Task changed. Review your draft before saving.');return;
      }
      const t=fieldsFromForm(form,previous);
      if(!t.title)throw new Error('Enter a task title.');
      if(t.reminder&&!localMoment(t.reminder))throw new Error('Choose a valid reminder date and time.');
      if(!canParent(t.id,t.parentId,data.task))throw new Error('This task has an invalid parent.');
      const saved=taskEditTransaction(previous,t.listId===previous.listId&&t.section===previous.section?t:{...t,rank:0},taskChanges(form),id=>assetUsed(id,t.id));
      await commit(saved.upsert,saved.drop);
      const stillEditing=editor?.form===form;
      finishEditor(draftKey);if(stillEditing)closeSheet();notify('Task saved');
      if(t.reminder!==previous.reminder||!sameValue(t.extraReminders,previous.extraReminders))await requestTaskAlerts([t]);
    }else if(form.id==='group-form'){
      const name=form.elements.group.value.trim();
      if(!name)throw Error('Enter a group name.');
      if(listGroupNames().includes(name))throw Error('This group already exists.');
      await saveOrganization(form,[put('settings',keepGroups(preferences(),name))],'Group created');
    }else if(form.id==='list-order'){
      await saveOrganization(form,form.listUpdates(preferences()),'Lists saved');
    }else if(form.id==='section-form'){
      const list=data.list.get(form.dataset.id),name=form.elements.sectionName.value.trim();
      if(!list)throw Error('This list no longer exists.');
      if(!name)throw Error('Enter a section name.');
      checkSectionName(name);
      const sections=list.sections||[];
      if(sections.some(s=>s.name===name))throw Error('This list already has a section with that name.');
      const id=crypto.randomUUID();
      const details=listDetails({...list,sections:[...sections,{id,name}]});
      await commit([put('list',{...list,...details})]);
      if(currentSheet(form)){
        closeSheet();
        showTaskScope(list.id,id,true);
        if(!phoneLayout.matches)$('inline-title')?.focus({preventScroll:true});
      }
    }else if(form.id==='list-form'){
      const values=new FormData(form),name=values.get('name').trim();
      if(!name)throw new Error('Enter a list name.');
      const id=form.dataset.id||crypto.randomUUID();
      const sections=[...form.querySelectorAll('[name=sectionName]')].map(input=>({id:input.dataset.id,name:input.value.trim()})).filter(s=>s.name);
      for(const section of sections){
        if(!data.list.get(id)?.sections?.some(s=>s.id===section.id&&s.name===section.name))checkSectionName(section.name);
      }
      if(new Set(sections.map(s=>s.name)).size!==sections.length)throw Error('Give each section a different name.');
      const details=listDetails({group:values.get('group'),sections,sort:values.get('sort')});
      const detached=tasks().filter(t=>t.listId===id&&t.section&&!sections.some(s=>s.id===t.section)).map(t=>put('task',{...t,section:'',rank:0}));
      const color=normalizeListColor(values.get('color'));
      const existing=data.list.get(id);
      if(form.dataset.id&&!existing)throw Error('This list no longer exists.');
      if(existing&&(existing.group||'')!==form.elements.group.defaultValue)throw Error('The group changed on another device. Reopen this list to review it.');
      const pref=preferences(),next=existing?.group===details.group?pref:keepGroups(pref,existing?.group,details.group);
      if(next!==pref)detached.push(put('settings',next));
      const list={...existing,id,name,color,favorite:values.has('favorite'),...details,purpose:values.get('purpose').trim()};
      if(!list.purpose)delete list.purpose;
      await commit([put('list',list),...detached]);
      state.scope=id;state.mode='day';state.rail=false;render();closeSheet();notify('List saved');
    }else if(form.id==='settings-form'){
      const f=new FormData(form), initial=new URLSearchParams(form.dataset.initialValues), pref=preferences(), changes={};
      for(const control of form.elements){
        const name=control.name;
        if(!name||name==='completionSound'||name==='completionHaptic'||f.get(name)===initial.get(name))continue;
        const key=name==='private'?'reminderPrivacy':name;
        changes[key]=control.type==='checkbox'?f.has(name):name==='backupInterval'?Number(f.get(name)):f.get(name);
      }
      // Quiet hours form one interval. Other unedited fields may have changed during OneDrive sync.
      if('quietStart' in changes||'quietEnd' in changes){changes.quietStart=f.get('quietStart');changes.quietEnd=f.get('quietEnd');}
      const {quietStart,quietEnd}={...pref,...changes};
      if(Boolean(quietStart)!==Boolean(quietEnd)){
        showSettingsPanel(form.elements.quietStart.closest('.settings-section'));
        form.elements.quietStart.focus();
        throw new Error('Set both quiet hours times or clear both.');
      }
      if('carry' in changes)carryoverDay='';
      if(changes.backupInterval&&!pref.backupSince)changes.backupSince=now();
      if(Object.keys(changes).length)await commit([changedSettings(changes)]);
      feedback.saveFeedback(form);
      if(pref.home!==preferences().home){applyHome();render();}
      closeSheet();notify('Settings saved');
    }
  },form);
});
function launchBlocked(){
  // A failed save or canceled file picker must not drain the next launch
  // over the editor opened by the previous one.
  return $('journal-leave').open||($('sheet').open&&$('sheet-content').querySelector('form'));
}
function resumeLaunches(){
  while(state.ready&&pendingLaunch.length&&!state.busy&&!launchBlocked()){
    handleLaunch(pendingLaunch.shift(),true);
    if(document.querySelector('dialog[open]'))break;
  }
}
$('sheet').addEventListener('close',()=>{if(!$('sheet').open)resumeLaunches();});
function handleLaunch(event,replaying=false){
  if(isReceipt(event)&&releasedShares.has(event.id))return;
  if(event.event==='refreshError'){notify(event.message||'Saved. Reopen Kritado to refresh the display.');return;}
  if(!replaying&&isReceipt(event)){
    const queued=pendingLaunch.findIndex(item=>isReceipt(item)&&item.id===event.id);
    if(queued>=0){
      if(pendingLaunch[queued].event==='shareError')pendingLaunch[queued]=event;
      return;
    }
  }
  if(!state.ready){
    if(isReceipt(event))pendingLaunch.push(event);
    else state.launch=event;
    return;
  }
  if(event.event==='shareError'){
    const message=event.message||'The shared file could not be read.';
    if(!event.id){notify(message);return;}
    if(drafts.has('share:'+event.id))return;
    unreadableShares.set(event.id,{id:event.id,locked:event.locked,message});
    draftButton();
    if($('draft-list')&&$('sheet').open)openDrafts();
    else notify(message+' Open Drafts to retry.');
    return;
  }
  if(isReceipt(event)&&unreadableShares.delete(event.id))draftButton();
  const opensView=['today','writeJournal','quickAdd','showTask','showJournalEntry','showJournalTag','sharedFile','sharedContent','openWidget','openFocus'].includes(event.event);
  // A replayed Android receipt retries durable draft storage in place. It
  // must not wait on the very import form that is holding the receipt.
  if(!state.busy&&(event.event==='sharedContent'||event.event==='sharedFile')&&event.id&&drafts.has('share:'+event.id)){
    receiveContent(event);return;
  }
  if(opensView&&(state.busy||launchBlocked()||(!replaying&&pendingLaunch.length))){
    pendingLaunch.push(event);
    if(launchBlocked())notify('Finish your edit to open the next item.');
    return;
  }
  if(opensView&&guardJournalEdits(()=>handleLaunch(event,true)))return;
  if(event.event==='sharedCopy'){
    if(!event.id||activeCopy===event.id||receivedCopies.some(copy=>copy.id===event.id))return;
    if(receivedCopies.length>=2){notify('Finish the open copies, then open this file again.');return;}
    receivedCopies.push(event);
    if($('sheet').open)notify('Your shared copy will open when you close this view.');
    if(!guardJournalEdits(nextSharedCopy))nextSharedCopy();
    return;
  }
  if(event.event==='sharedInbox'&&isWindows){
    void native('sharedInbox').then(rows=>rows.forEach(row=>handleLaunch(row))).catch(announceError);return;
  }
  if(event.event==='today'){
    closeSheet();state.mode='day';state.scope='all';state.rail=false;setDate(now(),true);return;
  }
  if(opensView) {
    if(event.event==='writeJournal'){captureJournalToday();return;}
    if(event.event==='showJournalTag'){
      work(async()=>{
        const tag=await native('journalWidgetTag');
        openJournal();
        if(tag){libraryTag=journalKey(tag);renderJournalLibrary();}
        else showJournalTagWidget('');
      });
      return;
    }
    if(event.event==='showJournalEntry'){
      const entry=data.journal.get(event.id);
      if(entry&&!entry.deleted&&!entry.bookOnly)openJournal(entry.day,entry.id);
      else notify('This journal entry is unavailable on this device');
      return;
    }
    if(event.event==='openFocus'){openFocus();return;}
    if(event.event==='openWidget'){
      closeSheet();
      const [type,id]=event.source.split('/');
      state.listSection=null;
      state.scope=type==='list'&&data.list.has(id)?id:'all';state.mode='day';state.rail=false;setDate(now(),true);
      if(type==='filter'){
        const filter=preferences().filters.find(item=>item.id===id);
        if(filter)openSearch('tasks',filter);
      }
      return;
    }
    if(event.event==='quickAdd'){openCapture(false,{title:event.text||''},event.text?'capture:'+crypto.randomUUID():'capture');return;}
    if(event.event==='sharedFile'||event.event==='sharedContent'){receiveContent(event);return;}
  }
  if(event.event==='showTask'){
    if(data.task.has(event.id))openTask(event.id);else notify('This task is unavailable on this device');
    return;
  }
  if(event.event==='resumed'){checkDay();refreshMissed();return;}
  if(event.event==='flushJournal'){flushDrafts();return;}
  if(event.event==='systemBack'){
    if($('write-wait'))return;
    if(savingEditor())return;
    if($('backup-progress')?.open){$('backup-progress').querySelector('button').click();return;}
    if($('feature-guide').open){($('guide-back').hidden?$('guide-close'):$('guide-back')).click();return;}
    if($('sync-review')?.open)$('sync-review').close();
    else if($('journal-leave').open)$('journal-leave-keep').click();
    else if(welcomeIsOpen())finishWelcome();
    else if(settingsBack())return;
    else if($('sheet').open)closeSheet();
    else if(state.rail)setTaskHome(false);
    else if(dismissMenu())return;
    else if(state.listSection){state.listSection=null;render();window.scrollTo(0,0);}
    else if(reviewMode)closePeriodReview();
    else if(inCalendar()&&state.calendarDetail)showCalendarGrid();
    else if(!$('journal-calendar-back').hidden)returnToTimeline();
    else if(state.scope==='journal')journalBack();
    return;
  }
  if(event.event==='workspaceChanged'||event.event==='completeTask'||event.event==='reminderCompletions')void applyNativeChange(event);
}
async function applyNativeChange(event) {
  while(state.busy) await new Promise(resolve=>setTimeout(resolve,50));
  await work(async()=>{
    if(event.event==='workspaceChanged'){await reload();missedDirty=true;cloudSync.schedule();}
    else if(event.event==='reminderCompletions'&&isWindows){
      // The host removes each request atomically with the task and its next occurrence.
      try{
        for(let id; (id=await native('pendingReminderCompletion'));){
          const task=data.task.get(id);
          if(!task||!scopedActive(task))throw Error('Task changed.');
          await advanceTask(task,false,true);
        }
      }catch{notify('Reminder action pending. Reopen Kritado to retry.');}
    }
    else if(event.fromWidget&&isWindows){
      const {id,created,source}=event.fromWidget,task=data.task.get(id);
      if(id!==event.id||!task||!scopedActive(task)||task.created!==created||
        (source.startsWith('list/')&&source.slice(5)!==task.listId))return;
      await advanceTask(task,false,false,null,event.fromWidget);
    }
    else if(scopedActive(data.task.get(event.id)||{deleted:true})) await toggleComplete(event.id);
  });
}
addEventListener('kritado-native',e=>{
  if(e.detail?.event==='assistant'){void handleAssistant(e.detail);return;}
  cloudSync.afterCommit(()=>handleLaunch(e.detail));
});
function flushLocalEditing(){
  flushDrafts();
}
addEventListener('pagehide',flushLocalEditing);
addEventListener('blur',flushLocalEditing);
document.addEventListener('visibilitychange',()=>{if(document.hidden)flushLocalEditing();else {checkDay();refreshMissed();}});
addEventListener('focus',()=>{checkDay();refreshMissed();});
setInterval(()=>{if(!document.hidden){refreshTodayDeadlines();refreshMissed();recovery.tick();}},60000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)recovery.tick();});
async function boot(){
  const shell=document.querySelector('.shell');
  shell.inert=true;shell.setAttribute('aria-busy','true');
  $('startup-status').textContent='Opening your workspace…';
  $('agenda').replaceChildren($('loading-template').content.cloneNode(true));
  try{
    await openProtectedDrafts();
    await reload(true);
    recoverJournalDrafts();
    draftButton();
    if(draftReadFailed)notify('Draft recovery is unavailable. Open Drafts to retry.');
    const launch=await native('ready'), queued=state.launch;
    hostReady=true;state.launch=null;
    if(launch?.event)handleLaunch(launch);
    if(queued)handleLaunch(queued);
    resumeLaunches();
    if(isWindows&&launch?.event!=='sharedInbox'&&queued?.event!=='sharedInbox')handleLaunch({event:'sharedInbox'});
    offerWelcome(launch,queued);
    recovery.tick();
    checkDay();refreshMissed();
  }catch(error){
    $('agenda').innerHTML='<div class="load-error"><h2>Could not open Kritado</h2><p>'+escape(error.message)+'</p><button class="primary" data-action="retry">Try again</button></div>';
    state.ready=false;
  }finally{
    shell.inert=false;shell.removeAttribute('aria-busy');
    $('startup-status').textContent=state.ready?'':'Could not open Kritado. Choose Try again.';
  }
}
boot();
