import assert from 'node:assert/strict';
import {Journal,withJournalBody} from '../app/journal.js';
import {makeTask,makeJournal,nextOccurrence,disposableOccurrence,undoTaskChange,readBackup,writeBackup} from '../app/model.js';

const stamp=Date.UTC(2026,10,1), day='2026-11-01';
const entry=makeJournal(day,{created:stamp,updated:stamp,body:'Budget review'});
let edited=entry;
for(let i=1;i<=12;i++)edited=withJournalBody(edited,edited.body+'!',stamp+i*1000,true);
assert.deepEqual(edited.history.map(h=>h.body),['Budget review']);
const resumed=withJournalBody(edited,edited.body+' tomorrow',edited.updated+600000,true);
assert.equal(resumed.history[0].body,edited.body);
const replacement=withJournalBody(resumed,'Discuss the renovation instead',resumed.updated+1,true);
assert.equal(replacement.history[0].body,resumed.body);
const restored=withJournalBody(replacement,replacement.history[0].body,replacement.updated+1);
assert.equal(restored.history[0].body,replacement.body);
assert.equal(withJournalBody(restored,restored.body),restored);

const records=new Map([[entry.id,entry]]);
let release,started;
const writing=new Promise(resolve=>{started=resolve;});
let count=0,failNext=false;
const journal=new Journal(records,async value=>{
  if(!count++){started();await new Promise(resolve=>{release=resolve;});}
  if(failNext){failNext=false;throw Error('Temporary write failure');}
  const before=records.get(value.id);
  records.set(value.id,value);
  journal.recordChanged(before,value);
},()=>{});
journal.rebuild();
journal.input(entry.id,'First edit');const firstWrite=journal.flush(entry.id);
await writing;
journal.input(entry.id,'Second edit');const secondWrite=journal.flush(entry.id);
release();
assert.deepEqual(await Promise.all([firstWrite,secondWrite]),[true,true]);
assert.equal(records.get(entry.id).body,'Second edit');
assert.equal(journal.status(entry.id),'saved');
failNext=true;
journal.input(entry.id,'Retry this edit');
assert.equal(await journal.flushAll(),false);
assert.equal(journal.text(entry.id),'Retry this edit');
assert.equal(await journal.flush(entry.id,true),true);
assert.deepEqual(journal.search('retry').map(row=>row.id),[entry.id]);
journal.recordChanged(records.get(entry.id),null);
assert.equal(journal.byDay.has(day),false);

const task=makeTask('Budget',{repeat:'daily',planned:day,notes:'Original note',steps:[{text:'Draft',done:true}]});
const next=nextOccurrence(task,day);
const done={...task,completed:stamp,nextId:next.id};
const untouched=Object.fromEntries(Object.entries(next).reverse());
untouched.steps=next.steps.map(step=>Object.fromEntries(Object.entries(step).reverse()));
delete untouched.calendarStart;
const tasks=new Map([[next.id,untouched]]),journals=new Map();
assert(disposableOccurrence(next,tasks,journals));
tasks.set(next.id,{...untouched,notes:'Peer edit'});assert(!disposableOccurrence(next,tasks,journals));
tasks.set(next.id,untouched);tasks.set('child',{parentId:next.id});assert(!disposableOccurrence(next,tasks,journals));
tasks.delete('child');journals.set(entry.id,{...entry,taskIds:[next.id],deleted:stamp});
assert(!disposableOccurrence(next,tasks,journals),'A restorable journal still refers to this occurrence.');
assert.deepEqual(undoTaskChange(task,done,{...done,notes:'Peer edit'}),{...task,notes:'Peer edit'});
assert.equal(undoTaskChange(task,done,{...done,completed:stamp+1}),null);
assert.equal(undoTaskChange(task,done,undefined),null);
const rows=[{kind:'task',value:task},{kind:'journal',value:restored}];
const roundTrip=readBackup(writeBackup(rows));
assert.deepEqual(roundTrip[0].value,task);
assert.deepEqual(roundTrip[1].value,restored);
const reserved=JSON.stringify({format:'kritado',version:1,records:[{kind:'list',value:{id:'deadlines',name:'Shadow'}}]});
for(const single of [false,true])assert.throws(()=>readBackup(reserved,single),/reserved list ID/);
console.log('Passed journal checkpointing, overlapping writes and retry, recurrence references, concurrent edits, and backup validation.');
