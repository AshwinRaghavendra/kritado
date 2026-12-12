import {checkedAttachment} from './sync-files.js';
import {makeTask,localPlan} from './model.js';
import {auditEdit} from './phase1.js';

export function taskChanges(form){
  return form.taskChanges??={files:[],removed:[],children:[]};
}

export function taskFileIds(task,changes){
  return [...new Set([...(task.attachments||[]).filter(id=>!changes.removed.includes(id)),...changes.files.map(file=>file.id)])];
}

export async function stageTaskFile(form,task,asset,{native,current,changed}){
  const file=checkedAttachment(asset), changes=taskChanges(form);
  if(taskFileIds(task,changes).length>=25)throw Error('This task already has 25 files.');
  await native('draftFilePut',{id:file.id,content:file.content});
  if(!current(form)){
    await native('draftFileRemove',{id:file.id});
    return;
  }
  changes.files.push({id:file.id,name:file.name,mime:file.mime});
  changed();
}

export function taskEditTransaction(previous,edited,changes,usedElsewhere){
  const attachments=taskFileIds(previous,changes);
  if(attachments.length>25)throw Error('Keep up to 25 attachments on this task.');
  const task=auditEdit(previous,{...edited,attachments});
  const upsert=changes.files.map(file=>({kind:'attachment',value:{...file,draftFile:file.id}}));
  for(const child of changes.children){
    upsert.push({kind:'task',value:makeTask(child.title,{id:child.id,parentId:task.id,listId:task.listId,section:task.section})});
  }
  upsert.push({kind:'task',value:task});
  const drop=(previous.attachments||[]).filter(id=>!attachments.includes(id)&&!usedElsewhere(id)).map(id=>({kind:'attachment',id}));
  return {upsert,drop};
}

export function duplicateTask(task){
  const t=localPlan(task);
  return makeTask(t.title,{
    listId:t.listId,section:t.section,parentId:t.parentId,notes:t.notes,tags:[...t.tags],
    steps:t.steps.map(({text})=>({text,done:false})),attachments:[...t.attachments],priority:t.priority,
    planned:t.planned,plannedTime:t.plannedTime,due:t.due,dueTime:t.dueTime,duration:t.duration,
    reminder:t.reminder,extraReminders:[...t.extraReminders],checkBack:t.checkBack,habit:t.habit,
    repeat:t.repeat,interval:t.interval,repeatFrom:t.repeatFrom,repeatDays:[...t.repeatDays],
    repeatCount:t.repeatCount,repeatUntil:t.repeatUntil,repeatPaused:t.repeatPaused,missed:t.missed
  });
}

// Preserve each imported alarm until the user changes that particular input.
export function alarmEdits(task,inputs){
  const keep=[];
  const times=inputs.map((input,index)=>{
    const raw=index?task.extraReminders?.[index-1]:task.reminder;
    const alarm=task.calendarAlarms?.find(item=>item.local===raw);
    if(!alarm||input.value!==input.defaultValue)return input.value;
    if(!keep.includes(alarm))keep.push(alarm);
    return raw;
  });
  return {reminder:times[0],extraReminders:times.slice(1).filter(Boolean),
    ...(task.calendarAlarms?{calendarAlarms:keep.length?keep:null}:{})};
}
