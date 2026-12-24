import {makeJournal,validDay} from './model.js';
import {journalHistory,MAX_JOURNAL_BODY,validBookId} from './phase1.js';

// Older builds kept drafts in the WebView. It is only read for one-time migration.
const key='kritado.drafts.v1', limit=900000;
export function parseDrafts(raw) {
  if(raw===null)return new Map();
  if(typeof raw!=='string'||raw.length>limit)throw new Error('Invalid draft storage.');
  const entries=JSON.parse(raw);
  if(!Array.isArray(entries))throw new Error('Invalid draft storage.');
  return new Map(entries.filter(entry=>Array.isArray(entry)&&typeof entry[0]==='string'&&
    entry[0].length<=(/^(inline|capture):section:/.test(entry[0])?177:120)&&entry[1]&&typeof entry[1].label==='string'));
}

export function removeRetiredTaskFields(drafts) {
  let changed=false;
  for(const [key,draft] of drafts){
    const values=draft.snapshot?.values;
    if(!key.startsWith('task:')||!values)continue;
    if(Object.hasOwn(draft.snapshot,'fields')){delete draft.snapshot.fields;changed=true;}
    for(const field of ['latitude','longitude','radius','grocery','aisle']){
      if(Object.hasOwn(values,field)){delete values[field];changed=true;}
    }
  }
  return changed;
}

export function loadDrafts() {
  return parseDrafts(localStorage.getItem(key));
}

export function encodeDrafts(drafts) {
  const contents=JSON.stringify([...drafts]);
  if(contents.length>limit)throw new Error('Draft storage is full. Save or discard a draft before quitting.');
  return contents;
}

// Drafts of edits to replaced records cannot be applied to a different workspace.
// Unsubmitted captures and incoming shares still belong to the person using this device.
export function retainedOnRestore(drafts){
  return new Map([...drafts].filter(([key])=>!key.startsWith('task:')&&!key.startsWith('journal:')));
}

export function clearLocalDrafts() {
  localStorage.removeItem(key);
}

// Keep only the fields needed to recover an edit and detect conflicting changes.
// File payloads remain in the platform's protected staging store until Save.
export function journalDraftSnapshot(pending) {
  const {id,day,type,created,updated,createdZone,body,title,formatted,tags,taskIds,attachments,bookOnly,targetBookId}=pending.entry;
  return {
    entry:{id,day,type,created,updated,createdZone,body,title,formatted,tags,taskIds,attachments,bookOnly,targetBookId},
    wasSaved:pending.wasSaved,body:pending.body,title:pending.title,formatted:pending.formatted,
    metadata:pending.metadata,stagedFiles:pending.stagedFiles,
    // Undo can match the old baseline while still differing from a synced edit.
    ...(Array.isArray(pending.conflicts)&&pending.conflicts.length?
      {conflicts:['body','title','formatted'].filter(key=>pending.conflicts.includes(key))}:{}),
    // Only a pending remote deletion needs its own bounded copy of history.
    ...(Array.isArray(pending.preservedHistory)?{preservedHistory:journalHistory(pending.preservedHistory)}:{})
  };
}

export function readJournalDraft(key,draft) {
  const value=draft?.journal,entry=value?.entry;
  if(!entry||typeof entry.id!=='string'||!/^j:[A-Za-z0-9_-]{1,98}$/.test(entry.id)||
    key!=='journal:'+entry.id||!validDay(entry.day)||typeof value.wasSaved!=='boolean'||
    typeof value.body!=='string'||value.body.length>MAX_JOURNAL_BODY||typeof value.title!=='string'||value.title.length>160||
    typeof value.formatted!=='boolean'||typeof entry.body!=='string'||entry.body.length>MAX_JOURNAL_BODY)return null;
  try {
    const metadata=value.metadata||{};
    for(const [key,items] of Object.entries(metadata)){
      if(key==='day'&&typeof items==='string'&&validDay(items))continue;
      const limits={tags:12,attachments:Infinity,taskIds:50}, max=Object.hasOwn(limits,key)?limits[key]:0;
      if(!max||!Array.isArray(items)||items.length>max||items.some(item=>typeof item!=='string'||
        (key==='tags'?item.length>32:!/^[A-Za-z0-9:_-]{1,100}$/.test(item))))return null;
    }
    if(value.stagedFiles&&(!Array.isArray(value.stagedFiles)||
      value.stagedFiles.some(file=>!file||typeof file.name!=='string'||file.name.length>255||typeof file.mime!=='string'||
        file.mime.length>255||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(file.id))))return null;
    const snapshot=journalDraftSnapshot(value);
    snapshot.entry=makeJournal(entry.day,{...snapshot.entry,createdZone:entry.createdZone??null});
    if(entry.targetBookId!==undefined){
      if(value.wasSaved||!snapshot.entry.bookOnly||!validBookId(entry.targetBookId))return null;
      snapshot.entry.targetBookId=entry.targetBookId;
    }
    return snapshot;
  } catch {return null;}
}

export function readEditor(form) {
  const values={};
  for(const control of form.querySelectorAll('input, textarea, select')) {
    const field=control.name||control.id;
    if(!field||control.closest('#step-rows'))continue;
    if(control.type==='radio'&&!control.checked)continue;
    const fixed=control.dataset.importedAlarm&&control.value===control.defaultValue;
    (values[field] ??= []).push(fixed?{instant:Number(control.dataset.importedAlarm)}:control.type==='checkbox'?control.checked:control.value);
  }
  const steps=[...form.querySelectorAll('.step-row')].map(row=>({
    text:row.querySelector('[type=text]').value,done:row.querySelector('[type=checkbox]').checked
  }));

  // An untouched fixed-instant plan is projected again where the draft reopens.
  if(form.dataset.importedStart&&form.elements.planned.value===form.elements.planned.defaultValue&&
    form.elements.plannedTime.value===form.elements.plannedTime.defaultValue){
    delete values.planned;delete values.plannedTime;
  }
  if(form.id==='capture-form'){
    return {values,steps,origin:{list:form.elements.list.dataset.fallback,day:form.elements.plan.defaultValue,
      section:form.elements.section?.dataset.fallback||''}};
  }
  const changes=form.taskChanges;
  return changes&&(changes.files.length||changes.removed.length||changes.children.length)
    ?{values,steps,changes:structuredClone(changes)}:{values,steps};
}

// Recover only changed fields. A date and its time, and a list and its
// section, must stay together. Attachment and subtask changes are operations
// against the current record, never a replacement snapshot.
const groups=[['planned','plannedTime'],['due','dueTime'],['list','section'],['notes','notesFormatted'],
  ['repeat','repeatFrom','repeatDays','repeatUntil','repeatCount','repeatPaused','interval','missed']];
const same=(left,right)=>JSON.stringify(left)===JSON.stringify(right);

export function taskDraft(base,edited){
  const original={values:{}}, values={};
  const changed=new Set(Object.keys(edited.values).filter(key=>!same(edited.values[key],base.values[key])));
  for(const fields of groups)if(fields.some(key=>changed.has(key)))for(const key of fields)changed.add(key);
  for(const key of changed){
    if(Object.hasOwn(edited.values,key))values[key]=edited.values[key];
    if(Object.hasOwn(base.values,key))original.values[key]=base.values[key];
  }
  const snapshot={values,original};
  if(!same(base.steps,edited.steps)){snapshot.steps=edited.steps;original.steps=base.steps;}
  if(edited.changes)snapshot.changes=edited.changes;
  return snapshot;
}

export function taskDraftConflicts(current,draft){
  // Older full snapshots have no base. Require a choice for every difference.
  const original=draft.original;
  const conflicts=Object.keys(draft.values).filter(key=>
    !same(current.values[key],draft.values[key])&&(!original||!same(current.values[key],original.values[key])));
  if(draft.steps&&!same(current.steps,draft.steps)&&!same(current.steps,original?.steps))conflicts.push('steps');
  for(const fields of groups)if(fields.some(key=>conflicts.includes(key))){
    for(const key of fields)if(Object.hasOwn(draft.values,key)&&!conflicts.includes(key))conflicts.push(key);
  }
  return conflicts;
}

export function writeEditor(form, draft, updateSections) {
  const {values}=draft, positions={};
  for(const control of form.querySelectorAll('input, textarea, select')) {
    const field=control.name||control.id;
    if(!field||control.closest('#step-rows'))continue;
    if(control.type==='radio'){
      if(typeof values[field]?.[0]==='string')control.checked=values[field][0]===control.value;
      continue;
    }
    const index=positions[field]??0;
    positions[field]=index+1;
    const value=values[field]?.[index];
    if(control.type==='checkbox'&&typeof value==='boolean')control.checked=value;
    else if(typeof value==='string'){
      if(control.tagName!=='SELECT'||[...control.options].some(option=>option.value===value))control.value=value;
      if((field==='list'||field==='destinationList')&&form.elements.section)updateSections(form);
    }
  }
}
