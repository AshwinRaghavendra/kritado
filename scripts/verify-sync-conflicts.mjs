import test from 'node:test';
import assert from 'node:assert/strict';
import {packedSession,workspace,client,pair,reverseDrive,reconnect,replayNewestFirst,bothOrders} from './fixtures/sync-peers.mjs';
const {compactSync}=await import('../app/sync.js');
const {makeJournal,makeTask,readBackup,writeBackup,advanceOccurrence,calendarIndex,disposableOccurrence}=await import('../app/model.js');
const {completedRepeats,scopedActive}=await import('../app/agenda.js');
const {auditEdit}=await import('../app/phase1.js');
const {withJournalBody,withJournalRevision}=await import('../app/journal.js');
const {protectBackup,unlockBackup}=await import('../app/backup.js');

test('visual notes and legacy plain text retain their interpretation on a second device',async()=>{
  const {a,b}=await pair(),key='task/review';
  const literal=makeTask('Review',{id:'review',notes:'2026. Roadmap\nC++ and C++'});
  a.edit(key,literal);await a.sync();await b.sync();
  assert.equal(b.values.get(key).notes,literal.notes);
  assert(!b.values.get(key).notesFormatted);
  const formatted=auditEdit(literal,{...literal,notesFormatted:true,notes:'**Read** [the plan](https://example.org/)'});
  a.edit(key,formatted);await a.sync();await b.sync();
  assert.equal(b.values.get(key).notesFormatted,true);
  assert.equal(b.values.get(key).notes,formatted.notes);
  assert.equal(b.values.get(key).history[0].notes,literal.notes);
});

// Force both outcomes to win, regardless of reconnect order. A fresh copy
// must be able to reopen the occurrence and remove its untouched successor.
for(const skipWins of [false,true])bothOrders((skipWins?'Skipping':'Completing')+' a repeat creates one successor',async reverse=>{
  const {cloud,a,b}=await pair(),key='task/weekly';
  const task=makeTask('Water plants',{id:'weekly',repeat:'weekly',planned:'2026-12-21'});
  a.edit(key,task);await a.sync();await b.sync();
  const winner=skipWins?b:a;
  winner.edit('task/other',makeTask('Advance clock',{id:'other'}));await winner.sync();
  const stamp=Date.UTC(2026,11,21,12),actions=[];
  for(const [index,peer] of [a,b].entries()){
    const action=advanceOccurrence(peer.values.get(key),new Map(),index===1,stamp+index*60000);
    actions.push(action);
    peer.edit(key,action.after);peer.edit('task/'+action.next.id,action.next);
  }
  await reconnect(a,b,reverse);
  const fresh=await replayNewestFirst(cloud);
  const {after,next}=actions[Number(skipWins)];
  for(const peer of [a,b,fresh]){
    const current=peer.values.get(key),nextRows=peer.records().filter(r=>r.value.series===task.id);
    assert.equal(nextRows.length,1);assert.equal(nextRows[0].value.created,next.created);
    assert.equal(current.nextId,next.id);
    assert.equal(current.completed,after.completed);assert.equal(current.skipped,after.skipped);
    assert.equal(current.completedLocal??null,after.completedLocal);
    assert.equal(calendarIndex([current]).size,Number(!skipWins));
    assert.equal(completedRepeats([current]).length,Number(!skipWins));
    const restored=readBackup(writeBackup(peer.records()));
    assert(disposableOccurrence(next,new Map(restored.map(r=>[r.value.id,r.value])),new Map()));
  }
  fresh.edit(key,{...fresh.values.get(key),completed:0,skipped:0,completedLocal:null,nextId:''});
  fresh.edit('task/'+next.id,null);await fresh.sync();await a.sync();await b.sync();
  for(const peer of [a,b,fresh]){
    assert(scopedActive(peer.values.get(key)));
    assert(!peer.values.get(key).nextId&&!peer.values.has('task/'+next.id));
  }
});

// Place exactly one side of the action on the initial 20-key page. The
// successor sorts before the parent at occurrence 10.
for(const index of [0,9])test('Repeat across a page boundary at occurrence '+(index+1),async()=>{
  const cloud=await workspace(),peer=client(cloud);
  const task=makeTask('Weekly',{id:index?'weekly:9':'weekly',series:index?'weekly':'',occurrence:index,
    repeat:'weekly',planned:'2026-12-21'});
  const key='task/'+task.id;
  peer.edit(key,task);await peer.sync();
  for(let i=0;i<19;i++)peer.edit('task/a'+i,makeTask('Earlier '+i,{id:'a'+i}));
  const {after,next}=advanceOccurrence(task,new Map());
  peer.edit(key,after);peer.edit('task/'+next.id,next);await peer.sync();
  const batches=(await cloud.batches()).map(([,changes])=>changes);
  const decision=batches.find(changes=>changes.some(c=>c.key===key&&c.fields.completed));
  assert(decision.some(c=>c.key==='task/'+next.id&&c.fields.created===after.completed));
});

// Older versions published sparse outcomes. Replay and already-acknowledged
// mixed state must converge even when the older completion arrives last.
test('Sparse repeat outcomes converge on upgrade',async()=>{
  const cloud=await workspace(),key='task/legacy',actor=crypto.randomUUID();
  const completed=Date.UTC(2026,11,21,10),skipped=completed+60000,nextId='legacy:1';
  const fields={completed,completedLocal:new Date(completed).toISOString(),nextId};
  await cloud.send(1,[{key,fields:{title:'Earlier task',repeat:'weekly'}}],actor);
  await cloud.send(2,[{key,fields}],actor);
  await cloud.send(3,[{key,fields:{skipped,nextId}}],actor);
  const upgrade=client(cloud),fresh=client(cloud);
  const value=makeTask('Earlier task',{id:'legacy',repeat:'weekly',...fields,skipped});
  const shadow=JSON.stringify({values:{...fields,skipped,title:value.title},stamps:{completed:[2,actor],skipped:[3,actor]}});
  upgrade.call('commit',{upsert:[{kind:'task',value}],drop:[],syncTxn:{rev:0,clock:3,pending:'',shadows:[{key,shadow}]}});
  for(const [name] of await cloud.batches())upgrade.seen.add(name);
  await upgrade.sync();await fresh.sync({drive:reverseDrive(cloud)});
  for(const peer of [fresh,upgrade]){
    const current=peer.values.get(key);
    assert.equal(current.skipped,skipped);assert.equal(current.completed,0);
    assert(!current.completedLocal);assert.equal(current.nextId,nextId);
  }
});

// Independent checks, including duplicate labels and unchecking, must survive
// either reconnect order. Competing text remains usable without sync metadata.
bothOrders('Independent checklist changes survive duplicate labels and concurrent edits',async reverse=>{
  const {cloud,a,b}=await pair(),t='task/bag',j='journal/j:hike';
  const steps=['Map','Lunch','Map'].map((text,i)=>({text,done:i===2}));
  a.edit(t,makeTask('Pack',{id:'bag',notes:'Original',steps}));
  a.edit(j,makeJournal('2026-12-12',{id:'j:hike',title:'Plan',body:'Start'}));
  await a.sync();await b.sync();
  // The two devices need not have the same latest clock.
  a.edit('task/other',makeTask('Other',{id:'other'}));await a.sync();
  for(const [i,device] of [a,b].entries()){
    const before=device.values.get(t);
    device.edit(t,auditEdit(before,{...before,notes:'Note '+i,title:'Trip '+i,
      steps:steps.map((s,index)=>index%2===i?{...s,done:!s.done}:s)}));
    const prior=device.values.get(j);
    device.edit(j,withJournalRevision(prior,{title:'Title '+i,body:reverse?'Story '+i:prior.body}));
  }
  await reconnect(a,b,reverse);
  for(const device of [a,b])await compactSync({...packedSession(cloud),call:device.call},true);
  const cold=await replayNewestFirst(cloud);
  const password='Offline sync fixture';
  const protectedCopy=await protectBackup(writeBackup(cold.records()),password);
  const restoredRows=readBackup(await unlockBackup(protectedCopy,password));
  const rebound=client(cloud,new Map(restoredRows.map(({kind,value})=>[kind+'/'+value.id,value])));
  await rebound.sync({resolveConflicts:()=>assert.fail('An identical restored copy should rejoin without a prompt')});
  for(const device of [a,b,cold,rebound]){
    const raw=writeBackup(device.records());
    assert(!raw.includes('syncEdits'));
    const restored=readBackup(raw);
    const task=restored.find(row=>row.value.id==='bag').value;
    assert.deepEqual(task.steps.map(step=>step.done),[true,true,false]);
    const entry=restored.find(row=>row.value.id==='j:hike').value;
    for(const i of [0,1]){
      assert([task,...task.history].some(v=>v.notes==='Note '+i&&v.title==='Trip '+i&&v.notesComplete!==false));
      assert([entry,...entry.history].some(v=>v.title==='Title '+i&&v.body===(reverse?'Story '+i:'Start')));
    }
    assert.deepEqual(device.values.get(t),a.values.get(t));
    assert.deepEqual(device.values.get(j),a.values.get(j));
  }
  // A normal save after convergence must resolve the branches, preserving
  // the explicit checkpoints and propagating an ordinary new layout.
  const before=a.values.get(t);
  a.edit(t,auditEdit(before,{...before,notes:'Final',steps:before.steps.slice(1)}));
  await a.sync();await b.sync();await cold.sync();
  for(const device of [a,b,cold]){
    const task=device.values.get(t);
    assert.equal(task.notes,'Final');assert.equal(task.steps.length,2);
    for(const i of [0,1])assert.equal(task.history.filter(v=>v.notes==='Note '+i).length,1);
  }
});

// Independent offline edits are not ordinary undo history. Even when A fills
// both history budgets, B must be recoverable on either peer and from backup.
bothOrders('Full history preserves concurrent offline changes on both devices',async reverse=>{
  const {cloud,a,b}=await pair(),task='task/packing';
  const cases=[19999,20000,20001,6,7,8],expected=new Map();
  const date='2026-12-18';
  a.edit(task,makeTask('Pack',{id:'packing',notes:'Started',due:date,dueTime:'17:30',duration:20}));
  for(const n of cases){
    const id='j:cap'+n;
    a.edit('journal/'+id,makeJournal(date,{id,title:'Harbor',bookOnly:true,body:'Original'}));
  }
  await a.sync();await b.sync();
  a.edit('task/other',makeTask('Advance clock',{id:'other'}));await a.sync();
  for(const n of cases){
    const key='journal/j:cap'+n,large=n>8;
    const body=large?'🌊'+'B'.repeat(n-2):'B';
    expected.set(key,body);
    b.edit(key,withJournalBody(b.values.get(key),body));
    for(let i=1;i<=(large?3:n);i++){
      const text=large&&i<3?('A'+i).padEnd(30000,'日'):'A'+i;
      a.edit(key,withJournalBody(a.values.get(key),text));
    }
  }
  const old=a.values.get(task);
  a.edit(task,auditEdit(old,{...old,title:'New packing list',notes:'Offline A',due:'',dueTime:'',duration:0}));
  b.edit(task,auditEdit(old,{...old,notes:'Offline B'}));
  await reconnect(a,b,reverse);
  const cold=await replayNewestFirst(cloud);
  const password='Synthetic history check';
  const backup=await protectBackup(writeBackup(cold.records()),password);
  const restored=readBackup(await unlockBackup(backup,password));
  for(const rows of [a.records(),b.records(),cold.records(),restored]){
    const records=new Map(rows.map(({kind,value})=>[kind+'/'+value.id,value]));
    for(const [key,body] of expected){
      const entry=records.get(key);
      assert(entry.bookOnly);
      assert.match(entry.body,/^A[3678]$/);
      assert.equal(entry.history.filter(h=>h.body===body&&h.title==='Harbor').length,1,key);
      assert(entry.history.length<=6&&entry.history.reduce((n,h)=>n+h.body.length,0)<=80000);
    }
    const version=records.get(task).history.find(h=>h.notes==='Offline B');
    assert.deepEqual([version.title,version.due,version.dueTime,version.duration],['Pack',date,'17:30',20]);
    assert(!JSON.stringify(rows).includes('syncEdits'));
  }
});

// Build 58 sent a note-only delta with the previous details in its checkpoint.
// Its title and schedule must travel with the note in either replay order.
test('Legacy note deltas retain the matching title and schedule',async()=>{
  const cloud=await workspace(),a=client(cloud),key='task/packing';
  const task=makeTask('Pack',{id:'packing',notes:'Initial',due:'2026-12-17',dueTime:'15:00',duration:10});
  a.edit(key,task);await a.sync();
  a.edit('task/other',makeTask('Other',{id:'other'}));await a.sync();
  a.edit(key,auditEdit(task,{...task,title:'Changed',notes:'A',due:'',dueTime:'',duration:0}));
  await a.sync();
  const {history}=auditEdit(task,{...task,notes:'B'});
  await cloud.send(2,[{key,fields:{notes:'B',history}}]);
  for(const order of [[...cloud.files.keys()],[...cloud.files.keys()].reverse()]){
    const reader=client(cloud);
    await reader.sync({drive:{...cloud.drive,async *pages(){yield order.map(n=>n.startsWith('k3-')?cloud.physical(n):n);}}});
    const saved=reader.values.get(key),copy=saved.history.find(v=>v.notes==='B');
    assert.equal(saved.title,'Changed');
    assert.deepEqual([copy.title,copy.due,copy.dueTime,copy.duration],['Pack',task.due,'15:00',10]);
  }
});

// An upgraded installation has already seen the batches. Restore only the
// omitted fork, without uploading anything or reviving an expired checkpoint.
test('Upgrade recovers only missing text forks',async()=>{
  const cloud=await workspace(),reader=client(cloud),actor=crypto.randomUUID();
  const draft='B'.repeat(20001),history=[{at:4,body:'x'.repeat(30000)},{at:3,body:'y'.repeat(30000)}];
  const shadows=[],upsert=[];
  for(const id of ['j:fork','j:ordinary']){
    const value=makeJournal('2026-12-17',{id,body:'Current',history,bookOnly:true});
    const values={...value,history:[...history,{at:1,body:id==='j:fork'?'Start':'Different'}]};
    const versions=[{actor,clock:3,at:5,body:value.body},{actor:reader.actor,clock:2,at:2,body:draft},
      {actor:reader.actor,clock:1,at:1,body:'Start'}];
    upsert.push({kind:'journal',value});
    shadows.push({key:'journal/'+id,shadow:JSON.stringify({values,versions,stamps:{body:[3,actor]}})});
  }
  reader.call('commit',{upsert,drop:[],syncTxn:{rev:0,clock:3,pending:'',shadows}});
  await reader.sync();await reader.sync();
  assert.equal(cloud.files.size,0);
  const secret='Upgrade fixture';
  const restored=readBackup(await unlockBackup(await protectBackup(writeBackup(reader.records()),secret),secret));
  const entry=restored.find(r=>r.value.id==='j:fork').value;
  assert(entry.bookOnly&&entry.body==='Current');
  assert.equal(entry.history.filter(v=>v.body===draft).length,1);
  assert.deepEqual(reader.values.get('journal/j:ordinary').history,history);
});

// Seven competing alternatives cannot all fit. Leave the offending batch
// retryable while still allowing unrelated rows and later resolutions through.
test('Excess text alternatives remain retryable without blocking other records',async()=>{
  const cloud=await workspace(),key='journal/j:full',reader=client(cloud);
  const source=crypto.randomUUID();
  await cloud.send(1,[{key,fields:{day:'2026-12-18',type:'entry',created:1,deleted:0,updated:1,body:'Base'},bodyAt:1}],source);
  const seen=[[1,source]],context={title:'',formatted:false,attachments:[]};
  const change=(body,at,seen)=>({key,bodyAt:at,fields:{body,updated:at,
    history:[{syncEdits:{body:{seen,at,context},unchanged:true}}]}});
  let last;
  for(let i=0;i<8;i++){
    const actor=crypto.randomUUID(),version=[i+2,actor];
    last=await cloud.send(version[0],[change('Edit '+i,i+2,[seen[0],version])],actor);
    seen.push(version);
  }
  await cloud.send(10,[{key:'list/independent',fields:{name:'Other changes'}}]);
  await assert.rejects(reader.sync(),/Competing edits/);
  assert(!reader.seen.has(last));
  assert.equal(reader.values.get(key).history.length,6);
  assert.equal(reader.values.get('list/independent').name,'Other changes');
  const resolver=crypto.randomUUID();
  await cloud.send(11,[change('Resolved',11,[...seen,[11,resolver]])],resolver);
  await reader.sync();
  assert(reader.seen.has(last));
  assert.equal(reader.values.get(key).body,'Resolved');
});

// A legacy snapshot can arrive before or after a current annotated edit.
// Earlier unannotated predecessors must stay covered, even on reverse replay.
for(const reverseTie of [false,true])test('Legacy and annotated edits converge with '+(reverseTie?'descending':'ascending')+' writer IDs',async()=>{
  const cloud=await workspace(),actor=n=>'00000000-0000-4000-a000-00000000000'+n;
  const steps=(x,y)=>[{text:'Map',done:x},{text:'Lunch',done:y}],key='task/bag';
  const a=actor(reverseTie?2:3),b=actor(reverseTie?3:2),source=actor(1),seen=[[1,source],[2,a]];
  const original=await cloud.send(1,[{key,fields:{title:'Pack',notes:'Original',steps:steps(false,false)}}],source);
  const modern=await cloud.send(2,[{key,fields:{notes:'Modern',
    history:[{syncEdits:{notes:{seen,at:3},unchanged:true}}],
    steps:[{...steps(true,false)[0],syncEdits:{seen,checks:[[2,a],[1,source]]}},steps(true,false)[1]]}}],a);
  const old=await cloud.send(2,[{key,fields:{notes:'Legacy',steps:steps(false,true)}}],b);
  let expected;
  for(const order of [[original,old,modern],[original,modern,old],[modern,old,original],[old,modern,original]]){
    const reader=client(cloud);
    await reader.sync({drive:{...cloud.drive,async *pages(){yield order.map(n=>n.startsWith('k3-')?cloud.physical(n):n);}}});
    const task=reader.values.get(key);
    assert.deepEqual(task.steps,steps(true,true));
    assert.deepEqual([task,...task.history].map(t=>t.notes).sort(),['Legacy','Modern']);
    expected??=task;assert.deepEqual(task,expected);
  }
  const renamed=await cloud.send(3,[{key,fields:{steps:[{text:'Compass',done:true}]}}],b);
  for(const order of [[original,modern,renamed],[original,renamed,modern]]){
    const reader=client(cloud);
    await assert.rejects(reader.sync({drive:{...cloud.drive,async *pages(){yield order.map(n=>n.startsWith('k3-')?cloud.physical(n):n);}}}),e=>e.needsDecision);
  }
});

// A matching final label alone cannot establish identity when two devices
// changed the layout independently. Never silently drop a check.
test('Concurrent checklist layouts require review even when labels match',async()=>{
  const {cloud,a,b}=await pair(),key='task/pack';
  const original=['Map','Lunch'].map(text=>({text,done:false}));
  a.edit(key,makeTask('Pack',{id:'pack',steps:original}));await a.sync();await b.sync();
  for(const [i,device] of [a,b].entries()){
    const steps=['Tickets','Lunch'].map((text,k)=>({text,done:k===i}));
    device.edit(key,{...device.values.get(key),steps});
  }
  await a.sync();
  await assert.rejects(b.sync(),e=>e.needsDecision&&/checklist/.test(e.message));
});

// After a conflict, a title-only save must not invent a title/notes pair.
// A concurrently renamed journal keeps the body the writer actually saw.
test('Concurrent renames preserve the actual task notes and journal body',async()=>{
  const {cloud,a,b}=await pair(),key='task/pack',journal='journal/j:week';
  a.edit(key,makeTask('Pack',{id:'pack',notes:'Start'}));
  a.edit(journal,makeJournal('2026-12-12',{id:'j:week',title:'Start',body:'Initial body'}));
  await a.sync();await b.sync();
  a.edit('task/extra',makeTask('Extra',{id:'extra'}));await a.sync();
  for(const [i,device] of [a,b].entries()){
    const task=device.values.get(key),entry=device.values.get(journal);
    device.edit(key,auditEdit(task,{...task,title:'Title '+i,notes:'Text '+i}));
    device.edit(journal,withJournalRevision(entry,{title:'Heading '+i,body:i?entry.body:'Edited body'}));
  }
  await reconnect(a,b);
  const task=a.values.get(key);
  a.edit(key,auditEdit(task,{...task,title:'Later'}));await a.sync();await b.sync();
  const fresh=client(cloud);await fresh.sync();
  for(const reader of [a,b,fresh]){
    const saved=reader.values.get(key);
    assert.deepEqual(saved,a.values.get(key));
    assert.deepEqual(saved.history.filter(v=>v.notes==='Text 1').map(v=>v.title),['Title 1']);
    assert.equal(reader.values.get(journal).history.find(v=>v.title==='Heading 1').body,'Initial body');
  }
});

// A structural conflict must never attach an offline check to the wrong
// item. One decision covers all previously seen versions, even on cold replay.
for(const names of [['Rename','Lunch'],['Lunch','Map'],[],['Map']])test('Checklist review preserves identity for '+JSON.stringify(names),async()=>{
  const {cloud,a,b}=await pair(),key='task/pack';
  const list=labels=>labels.map(text=>({text,done:false}));
  const original=list(['Map','Lunch']);
  a.edit(key,makeTask('Pack',{id:'pack',steps:original}));await a.sync();await b.sync();
  const changed=list(names),checked=[{...original[0],done:true},original[1]];
  a.edit(key,{...a.values.get(key),steps:changed});
  b.edit(key,{...b.values.get(key),steps:checked});
  await a.sync();
  await assert.rejects(b.sync(),e=>e.needsDecision&&/checklist/.test(e.message));
  const count=cloud.files.size;
  await assert.rejects(b.sync({resolveConflicts:()=>null}),e=>e.needsDecision);
  assert.equal(cloud.files.size,count);assert.deepEqual(b.values.get(key).steps,checked);
  const keepLocal=names[0]==='Lunch';
  let decisions=0;
  await b.sync({resolveConflicts:({checklist})=>{
    decisions++;
    assert.deepEqual(checklist,{title:'Pack',local:checked,cloud:changed});
    return keepLocal?'local':'cloud';
  }});
  assert.equal(decisions,1);
  const fresh=client(cloud);await a.sync();await fresh.sync();
  // CloudKit's first incomplete page can precede the decision on another page.
  const paged=client(cloud);
  await paged.sync({drive:{...cloud.drive,service:'iCloud',async *pages(){for(const n of cloud.files.keys())yield [n];}}});
  for(const reader of [a,b,fresh,paged])assert.deepEqual(reader.values.get(key).steps,keepLocal?checked:changed);
});

// Both versions fit the shared text limit, yet the serialized record exceeds
// 240,000 UTF-8 bytes. A fresh reader and backup must keep both complete.
test('Both large UTF-8 versions survive restore',async()=>{
  const cloud=await workspace(),source=client(cloud),receiver=client(cloud);
  const earlier=makeTask('Read',{id:'read',notes:'ख'.repeat(40000)});
  const current=auditEdit(earlier,{...earlier,notes:'क'.repeat(40000)});
  const encoded=JSON.stringify(current);
  assert(encoded.length<240000&&Buffer.byteLength(encoded)>240000);
  source.edit('task/read',current);
  await source.sync();await receiver.sync();
  const restored=readBackup(writeBackup(receiver.records()))[0].value;
  for(const actual of [receiver.values.get('task/read'),restored]){
    assert(actual.notes===current.notes);
    assert(actual.history[0].notes===earlier.notes);
    assert.equal(actual.history[0].notesComplete,true);
  }
});
