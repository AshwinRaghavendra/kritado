import {stageAttachment} from './sync-files.js';
import {makeTask,localPlan,moveOccurrence,undoTaskChange} from './model.js';
import {auditEdit} from './phase1.js';

// Keep distinct checkbox taps in order. A second tap on a pending row
// isn't an undo. A changed row must be reviewed before it can be toggled.
export function taskCompletions(tasks,available,work,toggle,notify){
  const pending=new Map();
  function drain(){
    if(!available()||!pending.size)return;
    const [id,{task,button}]=pending.entries().next().value;
    void work(async()=>{
      try{
        if(tasks.get(id)!==task){notify('This task changed. Check it before trying again.');return;}
        await toggle(id,button);
      }finally{
        pending.delete(id);
        button.removeAttribute('aria-busy');
      }
    });
  }
  function enqueue(id,button){
    const task=tasks.get(id);
    if(!task||task.deleted||task.skipped||pending.has(id))return;
    button.setAttribute('aria-busy','true');
    pending.set(id,{task,button});
    drain();
  }
  return {enqueue,drain};
}

export function taskChanges(form){
  return form.taskChanges??={files:[],removed:[],children:[]};
}

export function taskFileIds(task,changes){
  return [...new Set([...(task.attachments||[]).filter(id=>!changes.removed.includes(id)),...changes.files.map(file=>file.id)])];
}

export async function stageTaskFile(form,task,asset,{native,current,changed,photo=false}){
  const changes=taskChanges(form),file=await stageAttachment(asset,native,photo);
  if(!current(form)){
    await native('draftFileRemove',{id:file.id});
    return;
  }
  changes.files.push(file);
  changed();
}

// Previews use moveOccurrence directly. Every committed reschedule keeps
// the same bounded history as an edit made in the full task form.
export function planTask(task,day,scope='plan',shiftAlerts=false){
  const moved=moveOccurrence(task,day,scope,shiftAlerts);
  return moved===task?task:auditEdit(task,moved);
}

export function undoPlan(before,after,current){
  // History can include a newer, unrelated edit. Keep that history and add
  // the schedule being undone only when the affected fields are still safe.
  const restored=undoTaskChange({...before,history:after.history},after,current);
  return restored&&auditEdit(current,restored);
}

export function taskEditTransaction(previous,edited,changes,usedElsewhere){
  const attachments=taskFileIds(previous,changes);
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
    listId:t.listId,section:t.section,parentId:t.parentId,notes:t.notes,...(t.notesFormatted?{notesFormatted:true}:{}),tags:[...t.tags],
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
