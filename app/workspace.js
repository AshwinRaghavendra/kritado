import {bookRecord,limitTaskHistory,currentRecord} from './phase1.js';
import {native, isAndroid} from './native.js';
import {checkedAttachment} from './sync-files.js';
import {migrateBookReferences,bookMigrationBatches,migrateJournalTemplates} from './model.js';

export const data = { task:new Map(),list:new Map(),template:new Map(),attachment:new Map(),settings:new Map(),journal:new Map(),book:new Map() };

// Only writes to these two maps invalidate the task and calendar projections.
export let taskRevision=0;

export async function loadWorkspace() {
  const records=await native('load');
  for(const row of records)row.value=currentRecord(row.kind,row.value);
  const prompts=migrateJournalTemplates(records);
  if(prompts.length)await native('commit',{upsert:prompts,drop:[]});
  const migrated=migrateBookReferences(records);
  for(const upsert of bookMigrationBatches(migrated))await native('commit',{upsert,drop:[]});
  taskRevision++;
  for(const map of Object.values(data))map.clear();
  for(const {kind,value} of records)if(Object.hasOwn(data,kind))data[kind].set(value.id,value);
  for(const {kind,value} of migrated)data[kind].set(value.id,value);
  for(const {kind,value} of prompts)data[kind].set(value.id,value);
}

export async function commitWorkspace(updates,drop,journalChanged,assistant) {
  const upsert=updates.map(row=>{
    const value=currentRecord(row.kind,row.value);
    if(value!==row.value)row={...row,value};
    if(row.kind==='task')return {...row,value:limitTaskHistory(row.value)};
    if(row.kind==='book')return {...row,value:bookRecord(row.value)};
    if(row.kind==='attachment'&&Object.hasOwn(row.value,'draftFile')){
      const {id,draftFile,incoming,content}=row.value;
      if((draftFile!==id&&(!Number.isSafeInteger(row.value.byteLength)||row.value.byteLength<=0))||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(draftFile)||
        incoming!==undefined||content!==undefined)throw new Error('Invalid staged attachment.');
    }else if(row.kind==='attachment'&&!row.value.incoming)return {...row,value:checkedAttachment(row.value)};
    return row;
  });
  const affected = new Set([...upsert.filter(r=>r.kind==='task').map(r=>r.value.id),...drop.filter(r=>r.kind==='task').map(r=>r.id)]);
  const checks = isAndroid ? [...affected].map(id=>{
    const task=data.task.get(id);
    return task?{id,completed:task.completed,deleted:task.deleted,skipped:task.skipped||0}:{id,absent:true};
  }) : [];
  await native('commit',{upsert,drop,checks,...assistant});
  applyWorkspaceChanges(upsert,drop,journalChanged);
}

export function applyWorkspaceChanges(upsert,drop,journalChanged) {
  const affectsTasks=({kind})=>kind==='task'||kind==='list';
  if(upsert.some(affectsTasks)||drop.some(affectsTasks))taskRevision++;
  for (const {kind,id} of drop) {
    if(kind==='journal')journalChanged(data.journal.get(id),null);
    data[kind].delete(id);
  }
  for (const {kind,value} of upsert) {
    if (kind === 'attachment') {
      const {content,incoming,draftFile,...meta} = value;
      data.attachment.set(value.id,meta);
    } else {
      if(kind==='journal')journalChanged(data.journal.get(value.id),value);
      data[kind].set(value.id,value);
    }
  }
}
