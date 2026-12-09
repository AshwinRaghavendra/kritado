import {checkedAttachment} from './sync-files.js';
import {makeTask} from './model.js';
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
  const task=auditEdit(previous,{...edited,attachments});
  const upsert=changes.files.map(file=>({kind:'attachment',value:{...file,draftFile:file.id}}));
  for(const child of changes.children){
    upsert.push({kind:'task',value:makeTask(child.title,{id:child.id,parentId:task.id,listId:task.listId,section:task.section})});
  }
  upsert.push({kind:'task',value:task});
  const drop=(previous.attachments||[]).filter(id=>!attachments.includes(id)&&!usedElsewhere(id)).map(id=>({kind:'attachment',id}));
  return {upsert,drop};
}
