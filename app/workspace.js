import {limitTaskHistory} from './phase1.js';
import {native, isAndroid} from './native.js';
import {checkedAttachment} from './sync-files.js';

export const data = { task:new Map(),list:new Map(),template:new Map(),attachment:new Map(),settings:new Map(),journal:new Map() };

export async function loadWorkspace() {
  const records=await native('load');
  for(const map of Object.values(data))map.clear();
  for(const {kind,value} of records)if(Object.hasOwn(data,kind))data[kind].set(value.id,value);
}

export async function commitWorkspace(updates,drop,journalChanged) {
  const upsert=updates.map(row=>{
    if(row.kind==='task')return {...row,value:limitTaskHistory(row.value)};
    if(row.kind==='attachment'&&!row.value.incoming)return {...row,value:checkedAttachment(row.value)};
    return row;
  });
  const affected = new Set([...upsert.filter(r=>r.kind==='task').map(r=>r.value.id),...drop.filter(r=>r.kind==='task').map(r=>r.id)]);
  const checks = isAndroid ? [...affected].map(id=>{
    const task=data.task.get(id);
    return task?{id,completed:task.completed,deleted:task.deleted,skipped:task.skipped||0}:{id,absent:true};
  }) : [];
  await native('commit',{upsert,drop,checks});
  applyWorkspaceChanges(upsert,drop,journalChanged);
}

export function applyWorkspaceChanges(upsert,drop,journalChanged) {
  for (const {kind,id} of drop) {
    if(kind==='journal')journalChanged(data.journal.get(id),null);
    data[kind].delete(id);
  }
  for (const {kind,value} of upsert) {
    if (kind === 'attachment') {
      const {content,incoming,...meta} = value;
      data.attachment.set(value.id,meta);
    } else {
      if(kind==='journal')journalChanged(data.journal.get(value.id),value);
      data[kind].set(value.id,value);
    }
  }
}
