// Offline protocol fixture. No platform bridge, accounts, disk writes or real content.
import assert from 'node:assert/strict';
globalThis.chrome??={webview:{addEventListener(){}}};
const {batchCipher,syncTasks,compactSync,pruneDeletedShadows,decodeBatch}=await import('../app/sync.js');
const {dayKey,makeJournal,makeTask,readBackup,writeBackup,MAX_FILE,advanceOccurrence,calendarIndex,disposableOccurrence}=await import('../app/model.js');
const {duplicateTask}=await import('../app/task-editor.js');
const {completedRepeats,listSummary,scopedActive}=await import('../app/agenda.js');
const {partBytes}=await import('../app/file-parts.js');
const {stageBackup,readFileBackup}=await import('../app/file-backup.js');
const {auditEdit}=await import('../app/phase1.js');
const {withJournalBody,withJournalRevision}=await import('../app/journal.js');
const {protectBackup,unlockBackup}=await import('../app/backup.js');

async function workspace(textOnly=false){
  const workspace=crypto.randomUUID(),cipher=await batchCipher(Buffer.alloc(32,7).toString('base64'),workspace);
  const files=new Map();
  async function send(clock,changes,actor=crypto.randomUUID()){
    const name='k3-'+actor+'-'+clock+'.bin';
    files.set(name,await cipher.seal(name,changes));
    return name;
  }
  const drive={
    async *pages(_,versions){yield [...files.keys()].map(name=>versions?{name,etag:'"rev"'}:name);},
    async get(name){return files.get(name)??null;},
    async create(name,body,verify){
      if(files.has(name))assert(files.get(name)===body||await verify(files.get(name)));
      else files.set(name,body);
    },
    async removeBatch(name){return files.delete(name);}
  };
  return {workspace,cipher,drive,files,textOnly,send};
}
function client(cloud,values=new Map()){
  const actor=crypto.randomUUID(),shadows=new Map(),dirty=new Set(values.keys()),seen=new Set(),excluded=new Set();
  let rev=0,clock=0,pending='';
  const records=()=>Array.from(values,([key,value])=>({kind:key.split('/')[0],value}));
  function call(command,d){
    if(command==='load')return records();
    if(command==='asset')return values.get('attachment/'+d.id);
    if(command==='syncChunk')return null;
    if(command==='syncRead'){
      const keys=[...dirty].filter(key=>!excluded.has(key.slice(11))).sort().slice(0,20);
      const rows=[...new Set([...keys,...d.keys])].map(key=>{
        const value=values.get(key);
        const links=[...(value?.attachments||[]),...(value?.history||[]).flatMap(v=>v.attachments||[])];
        return {key,value,shadow:shadows.get(key),blockedLinks:links.filter(id=>excluded.has(id))};
      });
      return {actor,clock,rev,pending,dirty:keys,rows,seen:d.names.filter(n=>seen.has(n))};
    }
    assert.equal(command,'commit');
    const t=d.syncTxn;
    assert.equal(t.rev,rev);
    rev++;clock=t.clock;pending=t.pending;
    if(t.seen)seen.add(t.seen);
    if(t.blocked)excluded.add(t.blocked.slice(11));
    for(const {key,shadow} of t.shadows){shadows.set(key,shadow);if(!t.keepDirty)dirty.delete(key);}
    for(const {kind,value} of d.upsert)values.set(kind+'/'+value.id,value);
    for(const {kind,id} of d.drop)values.delete(kind+'/'+id);
  }
  return {actor,values,seen,shadows,records,call,
    sync:(opts={})=>syncTasks({...cloud,call,...opts}),
    edit(key,value){rev++;dirty.add(key);if(value)values.set(key,value);else values.delete(key);}
  };
}

const reverseDrive=cloud=>({...cloud.drive,async *pages(){yield [...cloud.files.keys()].reverse();}});
async function reconnect(a,b,reverse){
  const [first,second]=reverse?[b,a]:[a,b];
  await first.sync();await second.sync();await first.sync();
}

// A task copy is still offline when the original's last known owner removes
// the file. The deleting writer can compact its own earlier manifest.
for(const reverse of [false,true]){
  const cloud=await workspace(),a=client(cloud),b=client(cloud),stale=client(cloud);
  const files=['receipt','warranty'].map(name=>({id:crypto.randomUUID(),name:name+'.txt',mime:'text/plain',content:btoa(name)}));
  for(const file of files)b.edit('attachment/'+file.id,file);
  const task=makeTask('Pay bill',{id:'bill',attachments:files.map(f=>f.id)});
  b.edit('task/bill',task);
  await b.sync();await a.sync();await stale.sync();
  const copy=duplicateTask(a.values.get('task/bill')),key='task/'+copy.id;
  a.edit(key,copy);
  b.edit('task/bill',{...task,attachments:[]});
  for(const file of files)b.edit('attachment/'+file.id,null);
  const create=cloud.drive.create;
  cloud.drive.create=(name,...args)=>{
    assert(!name.startsWith('file3-'),'a copy uses the verified chunks');
    return create(name,...args);
  };
  if(!reverse){
    await assert.rejects(a.sync({drive:{...cloud.drive,create(){throw Error('Interrupted');}}}),/Interrupted/);
    readBackup(writeBackup(a.records()));
  }
  await reconnect(a,b,reverse);
  await compactSync({...cloud,call:b.call},Infinity,true);
  const fresh=client(cloud);await fresh.sync({drive:reverseDrive(cloud)});await stale.sync();
  const ids=a.values.get(key).attachments;
  assert.equal(ids.length,2);
  assert(ids.every(id=>!task.attachments.includes(id)));
  for(const peer of [a,b,stale,fresh]){
    assert.deepEqual(peer.values.get(key).attachments,ids);
    assert.deepEqual(peer.values.get('task/bill').attachments,[]);
    const restored=readBackup(writeBackup(peer.records()));
    assert.equal(restored.filter(r=>r.kind==='attachment').length,2);
    for(const [index,id] of ids.entries()){
      assert.deepEqual(restored.find(r=>r.value.id===id).value,{...files[index],id});
    }
  }
}

// Simulate the native promotion of staged parts in the commit transaction.
function streamingClient(cloud){
  const peer=client(cloud),files=new Map(),drafts=new Map();
  async function call(command,d){
    if(command==='filePart')return (d.draft?drafts:files).get(d.id)?.[d.index];
    if(command==='stagePart'){
      if(!drafts.has(d.id))drafts.set(d.id,[]);
      const parts=drafts.get(d.id);
      assert.equal(d.index,parts.length);parts.push(d.content);return;
    }
    if(command==='draftFileRemove')return drafts.delete(d.id);
    if(command==='commit'){
      const upsert=d.upsert.map(row=>{
        if(!row.value.draftFile)return row;
        const {draftFile,...value}=row.value;
        assert(drafts.has(draftFile));
        files.set(value.id,drafts.get(draftFile));drafts.delete(draftFile);
        return {...row,value};
      });
      for(const row of d.drop)if(row.kind==='attachment')files.delete(row.id);
      return peer.call(command,{...d,upsert});
    }
    return peer.call(command,d);
  }
  return {...peer,files,drafts,call,sync:opts=>peer.sync({call,...opts})};
}
{
  const cloud=await workspace(),a=streamingClient(cloud),b=streamingClient(cloud);
  const file={id:crypto.randomUUID(),name:'Report.txt',mime:'text/plain',byteLength:MAX_FILE+13};
  const parts=Array.from({length:Math.ceil(file.byteLength/partBytes)},(_,i)=>
    Buffer.alloc(Math.min(partBytes,file.byteLength-i*partBytes),65+i).toString('base64'));
  const task=makeTask('Review',{id:'review',attachments:[file.id]});
  b.files.set(file.id,parts);b.edit('attachment/'+file.id,file);b.edit('task/review',task);
  await b.sync();await a.sync();
  const copy=duplicateTask(a.values.get('task/review'));
  a.edit('task/'+copy.id,copy);
  b.edit('task/review',{...task,attachments:[]});b.edit('attachment/'+file.id,null);b.files.delete(file.id);
  await b.sync();
  await assert.rejects(a.sync({commitRecords(){throw Error('Rejected commit');}}),/Rejected commit/);
  assert.equal(a.drafts.size,0);assert.deepEqual(a.files.get(file.id),parts);
  await a.sync();await b.sync();
  const fresh=streamingClient(cloud);await fresh.sync({drive:reverseDrive(cloud)});
  const [id]=a.values.get('task/'+copy.id).attachments;
  assert(id&&id!==file.id);
  for(const peer of [a,b,fresh]){
    assert(!peer.files.has(file.id));assert.deepEqual(peer.files.get(id),parts);
    assert.deepEqual(peer.values.get('task/'+copy.id).attachments,[id]);
  }
  const backup=await stageBackup(fresh.call,'',fresh.records());
  const restored=await readFileBackup(fresh.call,backup);
  assert.deepEqual(restored.find(r=>r.value.id===copy.id).value.attachments,[id]);
  assert.deepEqual(fresh.drafts.get(restored.find(r=>r.value.id===id).value.draftFile),parts);
}

// A confirmed list removal is different from a list yet to be downloaded.
for(const reverse of [false,true]){
  const cloud=await workspace(),a=client(cloud),b=client(cloud),key='task/towel';
  const list={id:'chores',name:'Chores',sections:[{id:'laundry',name:'Laundry'}]};
  a.edit('list/chores',list);await a.sync();await b.sync();
  a.edit(key,makeTask('Wash towel',{id:'towel',listId:list.id,section:'laundry',rank:300}));
  b.edit('list/chores',null);
  await reconnect(a,b,reverse);
  const fresh=client(cloud);
  await assert.rejects(fresh.sync({drive:reverseDrive(cloud),commitRecords:data=>{
    if(data.upsert.some(r=>r.kind==='task'&&!r.value.listId))throw Error('Paused during repair');
    fresh.call('commit',data);
  }}),/Paused during repair/);
  await fresh.sync();
  for(const peer of [a,b,fresh]){
    const value=peer.values.get(key);
    assert(!peer.values.has('list/chores'));
    assert.deepEqual([value.listId,value.section,value.rank],['','',0]);
    assert(scopedActive(value)&&!value.listId);
    assert.equal(listSummary([value],new Map()).counts.get(''),1);
    assert.deepEqual(readBackup(writeBackup(peer.records()))[0].value,value);
  }
  a.edit(key,{...a.values.get(key),notes:'Updated after filing'});
  await a.sync();await b.sync();
  assert.deepEqual(b.values.get(key),a.values.get(key));
  const rows=readBackup(writeBackup(a.records()));
  const restored=client(cloud,new Map(rows.map(r=>[r.kind+'/'+r.value.id,r.value])));
  await restored.sync({resolveConflicts:()=>assert.fail('A restored Inbox task must agree with the deleted cloud list')});
}
{
  const cloud=await workspace(),peer=client(cloud),key='task/arrived';
  await cloud.send(2,[{key,fields:{title:'Arrived first',listId:'late',section:'red',rank:17}}]);
  await peer.sync();
  assert.equal(peer.values.get(key).listId,'late');
  await cloud.send(1,[{key:'list/late',fields:{name:'Later list',sections:[{id:'red',name:'Red'}]}}]);
  await peer.sync();
  assert.equal(peer.values.get(key).section,'red');assert.equal(peer.values.get(key).rank,17);
}

// Force both outcomes to win, regardless of reconnect order. A fresh copy
// must be able to reopen the occurrence and remove its untouched successor.
for(const skipWins of [false,true])for(const reverse of [false,true]){
  const cloud=await workspace(),a=client(cloud),b=client(cloud),key='task/weekly';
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
  const fresh=client(cloud);await fresh.sync({drive:reverseDrive(cloud)});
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
}

// Place exactly one side of the action on the initial 20-key page. The
// successor sorts before the parent at occurrence 10.
for(const index of [0,9]){
  const cloud=await workspace(),peer=client(cloud);
  const task=makeTask('Weekly',{id:index?'weekly:9':'weekly',series:index?'weekly':'',occurrence:index,
    repeat:'weekly',planned:'2026-12-21'});
  const key='task/'+task.id;
  peer.edit(key,task);await peer.sync();
  for(let i=0;i<19;i++)peer.edit('task/a'+i,makeTask('Earlier '+i,{id:'a'+i}));
  const {after,next}=advanceOccurrence(task,new Map());
  peer.edit(key,after);peer.edit('task/'+next.id,next);await peer.sync();
  const batches=await Promise.all([...cloud.files].map(([name,body])=>cloud.cipher.open(name,body)));
  const decision=batches.find(changes=>changes.some(c=>c.key===key&&c.fields.completed));
  assert(decision.some(c=>c.key==='task/'+next.id&&c.fields.created===after.completed));
}

// Older versions published sparse outcomes. Replay and already-acknowledged
// mixed state must converge even when the older completion arrives last.
{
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
  for(const name of cloud.files.keys())upgrade.seen.add(name);
  await upgrade.sync();await fresh.sync({drive:reverseDrive(cloud)});
  for(const peer of [fresh,upgrade]){
    const current=peer.values.get(key);
    assert.equal(current.skipped,skipped);assert.equal(current.completed,0);
    assert(!current.completedLocal);assert.equal(current.nextId,nextId);
  }
}

// Independent checks, including duplicate labels and unchecking, must survive
// either reconnect order. Competing text remains usable without sync metadata.
for(const reverse of [false,true]){
  const cloud=await workspace(),a=client(cloud),b=client(cloud),t='task/bag',j='journal/j:hike';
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
  const [first,last]=reverse?[b,a]:[a,b];
  await first.sync();await last.sync();await first.sync();
  for(const device of [a,b])await compactSync({...cloud,call:device.call},Infinity,true);
  const cold=client(cloud);
  await cold.sync({drive:{...cloud.drive,async *pages(){yield [...cloud.files.keys()].reverse();}}});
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
}

// Independent offline edits are not ordinary undo history. Even when A fills
// both history budgets, B must be recoverable on either peer and from backup.
for(const reverse of [false,true]){
  const cloud=await workspace(),a=client(cloud),b=client(cloud),task='task/packing';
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
  const [first,last]=reverse?[b,a]:[a,b];
  await first.sync();await last.sync();await first.sync();
  const cold=client(cloud);
  await cold.sync({drive:{...cloud.drive,async *pages(){yield [...cloud.files.keys()].reverse();}}});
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
}

// Build 58 sent a note-only delta with the previous details in its checkpoint.
// Its title and schedule must travel with the note in either replay order.
{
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
    await reader.sync({drive:{...cloud.drive,async *pages(){yield order;}}});
    const saved=reader.values.get(key),copy=saved.history.find(v=>v.notes==='B');
    assert.equal(saved.title,'Changed');
    assert.deepEqual([copy.title,copy.due,copy.dueTime,copy.duration],['Pack',task.due,'15:00',10]);
  }
}

// An upgraded installation has already seen the batches. Restore only the
// omitted fork, without uploading anything or reviving an expired checkpoint.
{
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
}

// Seven competing alternatives cannot all fit. Leave the offending batch
// retryable while still allowing unrelated rows and later resolutions through.
{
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
}

// A legacy snapshot can arrive before or after a current annotated edit.
// Earlier unannotated predecessors must stay covered, even on reverse replay.
for(const reverseTie of [false,true]){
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
    await reader.sync({drive:{...cloud.drive,async *pages(){yield order;}}});
    const task=reader.values.get(key);
    assert.deepEqual(task.steps,steps(true,true));
    assert.deepEqual([task,...task.history].map(t=>t.notes).sort(),['Legacy','Modern']);
    expected??=task;assert.deepEqual(task,expected);
  }
  const renamed=await cloud.send(3,[{key,fields:{steps:[{text:'Compass',done:true}]}}],b);
  for(const order of [[original,modern,renamed],[original,renamed,modern]]){
    const reader=client(cloud);
    await assert.rejects(reader.sync({drive:{...cloud.drive,async *pages(){yield order;}}}),e=>e.needsDecision);
  }
}

// A matching final label alone cannot establish identity when two devices
// changed the layout independently. Never silently drop a check.
{
  const cloud=await workspace(),a=client(cloud),b=client(cloud),key='task/pack';
  const original=['Map','Lunch'].map(text=>({text,done:false}));
  a.edit(key,makeTask('Pack',{id:'pack',steps:original}));await a.sync();await b.sync();
  for(const [i,device] of [a,b].entries()){
    const steps=['Tickets','Lunch'].map((text,k)=>({text,done:k===i}));
    device.edit(key,{...device.values.get(key),steps});
  }
  await a.sync();
  await assert.rejects(b.sync(),e=>e.needsDecision&&/checklist/.test(e.message));
}

// After a conflict, a title-only save must not invent a title/notes pair.
// A concurrently renamed journal keeps the body the writer actually saw.
{
  const cloud=await workspace(),a=client(cloud),b=client(cloud),key='task/pack',journal='journal/j:week';
  a.edit(key,makeTask('Pack',{id:'pack',notes:'Start'}));
  a.edit(journal,makeJournal('2026-12-12',{id:'j:week',title:'Start',body:'Initial body'}));
  await a.sync();await b.sync();
  a.edit('task/extra',makeTask('Extra',{id:'extra'}));await a.sync();
  for(const [i,device] of [a,b].entries()){
    const task=device.values.get(key),entry=device.values.get(journal);
    device.edit(key,auditEdit(task,{...task,title:'Title '+i,notes:'Text '+i}));
    device.edit(journal,withJournalRevision(entry,{title:'Heading '+i,body:i?entry.body:'Edited body'}));
  }
  await a.sync();await b.sync();await a.sync();
  const task=a.values.get(key);
  a.edit(key,auditEdit(task,{...task,title:'Later'}));await a.sync();await b.sync();
  const fresh=client(cloud);await fresh.sync();
  for(const reader of [a,b,fresh]){
    const saved=reader.values.get(key);
    assert.deepEqual(saved,a.values.get(key));
    assert.deepEqual(saved.history.filter(v=>v.notes==='Text 1').map(v=>v.title),['Title 1']);
    assert.equal(reader.values.get(journal).history.find(v=>v.title==='Heading 1').body,'Initial body');
  }
}

// A structural conflict must never attach an offline check to the wrong
// item. One decision covers all previously seen versions, even on cold replay.
for(const names of [['Rename','Lunch'],['Lunch','Map'],[],['Map']]){
  const cloud=await workspace(),a=client(cloud),b=client(cloud),key='task/pack';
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
}

// Immutable batches are fetched once on a normal first link, whether the
// joining device is empty, contains unrelated work, overlaps or needs review.
{
  const cloud=await workspace(),writer=client(cloud);
  for(let n=0;n<100;n++){
    const id='item'+n;
    writer.edit('task/'+id,makeTask(id,{id}));await writer.sync();
  }
  let reads=0;
  const get=cloud.drive.get;cloud.drive.get=name=>{reads++;return get(name);};
  for(const mode of ['blank','unrelated','matching','conflicting']){
    const joining=client(cloud);
    if(mode==='unrelated')joining.edit('task/other',makeTask('Other',{id:'other'}));
    if(mode==='matching'||mode==='conflicting'){
      const key='task/item1',row=writer.values.get(key);
      joining.edit(key,mode==='matching'?row:{...row,title:'Changed'});
    }
    if(mode==='conflicting')await assert.rejects(joining.sync(),e=>e.needsDecision);
    reads=0;await joining.sync({resolveConflicts:()=>{assert.equal(mode,'conflicting');return 'cloud';}});
    assert.equal(reads,100,mode);assert.equal(joining.values.get('task/item1').title,'item1');
    reads=0;await joining.sync();assert.equal(reads,0);
    for(const name of cloud.files.keys())if(name.startsWith('k3-'+joining.actor+'-'))cloud.files.delete(name);
  }
  const actor=crypto.randomUUID(),name='k3-'+actor+'-2.bin';
  for(const checks of [[],[[3,actor]],[[1,'unknown']]]){
    const syncEdits={seen:[[2,actor]],checks};
    assert.throws(()=>decodeBatch(name,[{key:'task/a',fields:{steps:[{text:'A',done:true,syncEdits}]}}]),/Invalid edit revision/);
    const metadata={layout:[1,actor],marks:checks};
    const routines=[{id:'r',title:'Pack',steps:[{text:'Map',done:true}],syncEdits:metadata}];
    const guidance=[{id:'g',text:'Travel',syncEdits:metadata}];
    for(const fields of [{routines},{guidance}])
      assert.throws(()=>decodeBatch(name,[{key:'list/a',fields}]),/Invalid edit revision/);
  }
}

// Reordering is independent of task sorting, concurrent list renames and backup restore.
{
  const cloud=await workspace(),first=client(cloud),second=client(cloud);
  first.edit('list/a',{id:'a',name:'Garden',group:'Home',sort:'manual'});
  first.edit('list/b',{id:'b',name:'Work'});
  await first.sync();await second.sync();
  first.edit('list/a',{...first.values.get('list/a'),railRank:2});
  first.edit('list/b',{...first.values.get('list/b'),railRank:1});
  second.edit('list/a',{...second.values.get('list/a'),name:'Balcony'});
  await first.sync();await second.sync();await first.sync();
  for(const replica of [first,second]){
    const records=readBackup(writeBackup(replica.records()));
    const {orderedLists}=await import('../app/list-order.js');
    const rows=orderedLists(records.filter(r=>r.kind==='list').map(r=>r.value));
    assert.deepEqual(rows.map(row=>row.name),['Work','Balcony']);
    assert.equal(rows[1].railRank,2);
    assert.equal(rows[1].sort,'manual');
    assert.equal(rows[1].group,'Home');
  }
}

// Sync the interval, never the other device’s backup history or notification privacy.
{
  const cloud=await workspace(),a=client(cloud),b=client(cloud),key='settings/preferences';
  const local={backupSince:'2018-01-01',lastBackup:'2018-03-01',backupDismissed:'2018-05-01',reminderPrivacy:true};
  a.edit(key,{id:'preferences',backupInterval:7,...local});
  await a.sync();
  const before=dayKey();
  await b.sync();
  const received=b.values.get(key);
  assert.equal(received.backupInterval,7);
  assert([before,dayKey()].includes(received.backupSince));
  for(const key of ['lastBackup','backupDismissed','reminderPrivacy'])assert.equal(Object.hasOwn(received,key),false);
  b.edit(key,{...received,backupSince:'2019-01-01',lastBackup:'2019-05-01',reminderPrivacy:false});
  await b.sync();await a.sync();
  a.edit(key,{...a.values.get(key),backupInterval:30});
  await a.sync();await b.sync();
  for(const [name,value] of Object.entries(local))assert.equal(a.values.get(key)[name],value);
  assert.equal(b.values.get(key).backupInterval,30);
  assert.equal(b.values.get(key).lastBackup,'2019-05-01');
  assert.equal(b.values.get(key).backupSince,'2019-01-01');
  assert.equal(b.values.get(key).reminderPrivacy,false);
}

// Connecting with device-only choices cannot synthesize a conflict or overwrite cloud settings.
{
  const cloud=await workspace(),source=client(cloud),key='settings/preferences';
  source.edit(key,{id:'preferences',theme:'dark',backupInterval:7});
  await source.sync();
  const files=cloud.files.size,deviceOnly={id:'preferences',welcomeSeen:true,reminderPrivacy:true};
  const fresh=client(cloud,new Map([[key,deviceOnly]]));
  await fresh.sync();
  const received=fresh.values.get(key);
  assert.equal(received.theme,'dark');assert.equal(received.backupInterval,7);
  assert.ok(received.backupSince);
  assert.equal(received.welcomeSeen,true);assert.equal(received.reminderPrivacy,true);
  assert.equal(cloud.files.size,files);
  for(const theme of ['system','light']){
    const explicit=client(cloud,new Map([[key,{...deviceOnly,theme}]]));
    await assert.rejects(explicit.sync(),e=>e.needsDecision===true);
    assert.equal(explicit.values.get(key).theme,theme);
    assert.equal(cloud.files.size,files);
  }
}

// Group order, including an empty group, must survive backup and converge
// without overwriting other preferences. Removing the final group clears it.
{
  const cloud=await workspace(),a=client(cloud),b=client(cloud),key='settings/preferences';
  a.edit(key,{id:'preferences',theme:'light'});
  await a.sync();await b.sync();
  const listGroups=[{name:'Projects',railRank:1},{name:'Empty',railRank:3}];
  a.edit(key,{...a.values.get(key),listGroups});
  a.edit('list/a',{id:'a',name:'House',group:'Projects',railRank:2});
  b.edit(key,{...b.values.get(key),theme:'dark'});
  await a.sync();await b.sync();await a.sync();
  for(const replica of [a,b]){
    const records=readBackup(writeBackup(replica.records()));
    const settings=records.find(r=>r.kind==='settings').value;
    assert.deepEqual(settings.listGroups,listGroups);
    assert.equal(settings.theme,'dark');
    assert.equal(records.find(r=>r.kind==='list').value.group,'Projects');
  }
  const next={...a.values.get(key)};
  delete next.listGroups;
  a.edit(key,next);a.edit('list/a',{...a.values.get('list/a'),group:''});
  await a.sync();await b.sync();
  assert(!Object.hasOwn(b.values.get(key),'listGroups'));
  assert.equal(b.values.get('list/a').group,'');
}

  // Private list fields are optional. Removing a pin and clearing the brief
  // on one device must not roll back a checklist edit from the other.
  {
    const cloud=await workspace(),a=client(cloud),b=client(cloud),key='settings/preferences';
    const pick={listId:'a',kind:'pin',id:'j:ideas'};
    const list={id:'a',name:'House',purpose:'Plan ahead',pinnedEntry:pick.id,guidance:[{id:'g',text:'Call first'}],
      routines:[{id:'r',title:'Leaving',steps:[{text:'Lights',done:false}]}]};
    a.edit('list/a',list);
    a.edit(key,{id:'preferences',briefPick:pick});
    await a.sync();await b.sync();
    assert.deepEqual(b.values.get(key).briefPick,pick);
    const backup=readBackup(writeBackup(b.records())).find(r=>r.kind==='list').value;
    for(const field of ['purpose','pinnedEntry','guidance','routines'])assert.deepEqual(backup[field],list[field]);
    const next={...a.values.get('list/a')},prefs={...a.values.get(key)};
    delete next.pinnedEntry;delete next.purpose;delete next.guidance;delete prefs.briefPick;
    a.edit('list/a',next);a.edit(key,prefs);
    const other=structuredClone(b.values.get('list/a'));
    other.routines[0].steps[0].done=true;b.edit('list/a',other);
    await b.sync();await a.sync();await b.sync();
    for(const replica of [a,b]){
      for(const field of ['purpose','pinnedEntry','guidance'])assert(!Object.hasOwn(replica.values.get('list/a'),field));
      assert(!Object.hasOwn(replica.values.get(key),'briefPick'));
      assert(replica.values.get('list/a').routines[0].steps[0].done);
    }
  }

// Reusable lists keep duplicate labels and per-step edits separate. Start with
// both an empty reminder section and an existing, unannotated list snapshot.
for(const reverse of [false,true]){
  const cloud=await workspace(),a=client(cloud),b=client(cloud),key='list/trip';
  const list={id:'trip',name:'Trip',routines:[
    {id:'bag',title:'Pack',steps:[{text:'Map',done:false},{text:'Map',done:false}]},
    {id:'house',title:'Leave',steps:[{text:'Lights',done:true}]}
  ]};
  const original=reverse?[{id:'z',text:'First'},{id:'a',text:'Second'}]:[];
  if(reverse)list.guidance=original;
  await cloud.send(1,[{key,fields:{name:list.name,routines:list.routines,...(reverse?{guidance:original}:{})}}]);
  await a.sync();await b.sync();
  a.edit('task/other',makeTask('Other',{id:'other'}));await a.sync();
  const lines=[{id:'rain',text:'Umbrella'},{id:'sun',text:'Sun hat'}];
  for(const [index,device] of [a,b].entries()){
    const local=structuredClone(device.values.get(key));
    local.routines[0].steps[index].done=true;
    if(index===1)local.routines[1].steps[0].done=false;
    local.guidance=[...original,lines[index]];
    device.edit(key,local);
  }
  const [first,last]=reverse?[b,a]:[a,b];
  await first.sync();await last.sync();await first.sync();
  async function fresh(){
    const reader=client(cloud);
    await reader.sync({drive:{...cloud.drive,async *pages(){yield [...cloud.files.keys()].reverse();}}});
    return reader;
  }
  const stale=await fresh();
  for(const device of [a,b,stale]){
    const current=device.values.get(key);
    assert.deepEqual(current.routines.flatMap(row=>row.steps.map(s=>s.done)),[true,true,false]);
    assert.deepEqual(current.guidance,[...original,lines[1],lines[0]]);
    const raw=writeBackup(device.records());
    assert(!raw.includes('syncEdits'));
    const restored=readBackup(raw).find(row=>row.kind==='list').value;
    assert.deepEqual(restored.routines,current.routines);
    assert.deepEqual(restored.guidance,current.guidance);
  }
  const reset=structuredClone(a.values.get(key));
  reset.routines[0].steps.forEach(s=>s.done=false);
  reset.guidance=reset.guidance.filter(line=>line.id!=='rain');
  a.edit(key,reset);await a.sync();await b.sync();
  const again=await fresh();
  for(const reader of [b,again]){
    assert.deepEqual(reader.values.get(key).routines,reset.routines);
    assert.deepEqual(reader.values.get(key).guidance,reset.guidance);
  }
  // A later clock on a stale client must not apply checks to a changed
  // checklist or restore removed lines. Check compacted reverse replay too.
  const changed=structuredClone(a.values.get(key));
  changed.routines[0].steps=[{text:'Ticket',done:false}];
  delete changed.guidance;
  a.edit(key,changed);await a.sync();
  for(let i=0;i<3;i++){
    stale.edit('task/other',makeTask('Other '+i,{id:'other'}));await stale.sync({drive:{...cloud.drive,async *pages(){}}});
  }
  const late=structuredClone(stale.values.get(key));
  late.routines[0].steps[1].done=false;
  late.guidance.push({id:'late',text:'Old layout'});
  stale.edit(key,late);await stale.sync();await a.sync();await b.sync();
  await compactSync({...cloud,call:a.call},Infinity,true);
  for(const device of [a,b,stale,await fresh()]){
    assert.deepEqual(device.values.get(key).routines,changed.routines);
    assert(!Object.hasOwn(device.values.get(key),'guidance'));
  }
}

// Two individually valid lists may overflow after offline additions. Keep
// pending reminders through a local edit, including at the UTF-8 byte limit.
for(const bytes of [false,true]){
  const cloud=await workspace(),a=client(cloud),b=client(cloud),key='list/camp';
  const line=id=>({id,text:bytes?'अ'.repeat(300):'Line '+id});
  const guidance=Array.from({length:bytes?2:99},(_,i)=>line('l'+i));
  const list={id:'camp',name:'Camp',guidance};
  if(bytes)list.routines=['r','s'].map(id=>({id,title:'Travel',
    steps:Array.from({length:179},()=>({text:'x'.repeat(300),done:false}))}));
  a.edit(key,list);await a.sync();await b.sync();
  a.edit(key,{...list,guidance:[...guidance,line('first')]});
  b.edit(key,{...list,guidance:[...guidance,line('second')]});
  b.edit('task/unrelated',makeTask('Unaffected',{id:'unrelated'}));
  await a.sync();
  for(const device of [b,a,client(cloud)]){
    await assert.rejects(device.sync(),/1 pending Keep in mind line/);
    assert.equal(device.values.get('task/unrelated').title,'Unaffected');
    const backup=readBackup(writeBackup(device.records())).find(r=>r.kind==='list').value;
    assert.equal(backup.guidance.length,guidance.length+1);
    assert.deepEqual(backup.guidance,b.values.get(key).guidance);
  }
  const current=a.values.get(key);
  a.edit(key,{...current,guidance:current.guidance.slice(1)});
  await a.sync();
  const expected=new Set([...guidance.slice(1).map(row=>row.id),'first','second']);
  for(const device of [a,b,client(cloud)]){
    await device.sync();
    const backup=readBackup(writeBackup(device.records())).find(r=>r.kind==='list').value;
    assert.deepEqual(new Set(backup.guidance.map(row=>row.id)),expected);
  }
}

// Both versions fit the shared text limit, yet the serialized record exceeds
// 240,000 UTF-8 bytes. A fresh reader and backup must keep both complete.
{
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
}

// No baseline: a clean disconnect (new actor with existing records) must never
// silently lose the device note, overwrite the cloud copy, or resurrect a deletion.
{
  const cloud=await workspace(),original=client(cloud),key='task/call';
  original.edit(key,makeTask('Call',{id:'call',notes:'Original'}));await original.sync();
  original.edit(key,{...original.values.get(key),notes:'Second version'});await original.sync();
  const rejoin=client(cloud,new Map(original.values)),before=cloud.files.size;
  rejoin.edit(key,{...rejoin.values.get(key),notes:'Edited while disconnected'});
  await assert.rejects(rejoin.sync(),/resolve differences/);
  await assert.rejects(rejoin.sync({resolveConflicts:()=>null}),/resolve differences/);
  await assert.rejects(rejoin.sync(),error=>error.needsDecision);
  assert.equal(rejoin.values.get(key).notes,'Edited while disconnected');
  assert.equal(cloud.files.size,before);
  await rejoin.sync({resolveConflicts:stats=>{
    assert.deepEqual(stats,{count:1,deleted:0,preview:['Task · Call']});return 'local';
  }});
  const fresh=client(cloud);
  await fresh.sync();await original.sync();
  assert.equal(original.values.get(key).notes,'Edited while disconnected');
  assert.deepEqual(original.values.get(key),fresh.values.get(key));
  const stale=client(cloud,new Map(fresh.values));
  stale.edit(key,{...stale.values.get(key),notes:'Discard this copy'});
  await stale.sync({resolveConflicts:()=>'cloud'});
  assert.equal(stale.values.get(key).notes,'Edited while disconnected');
  original.edit(key,null);await original.sync();
  const marker=JSON.parse(original.shadows.get(key));
  assert(marker.gone);assert.deepEqual(marker.values,{});assert.deepEqual(marker.stamps,{});
  const orphan=client(cloud,new Map(fresh.values));
  await assert.rejects(orphan.sync(),/resolve differences/);
  await orphan.sync({resolveConflicts:stats=>{assert.equal(stats.deleted,1);return 'cloud';}});
  assert(!orphan.values.has(key));
  await compactSync({...cloud,call:original.call},Infinity,true);
  const clean=client(cloud);await clean.sync();
  assert(!clean.values.has(key));
  const revive=client(cloud,new Map(fresh.values));
  await revive.sync({resolveConflicts:()=>'local'});await clean.sync();
  assert.equal(clean.values.get(key).notes,'Edited while disconnected');
  const separate=await workspace(),independent=client(separate,new Map(clean.values));
  await independent.sync();
  const elsewhere=client(separate);await elsewhere.sync();
  assert.equal(elsewhere.values.get(key).notes,'Edited while disconnected');
}

// Nested list differences matter, even when every title is identical. No
// identifiers, task notes or journal writing belong in the preview.
{
  const cloud=await workspace(),writer=client(cloud);
  for(let i=0;i<7;i++){
    const id='private-id-'+i;
    writer.edit('list/'+id,{id,name:'Project '+i,sections:[{id:'one',name:'Review'}]});
  }
  await writer.sync();
  const replica=client(cloud,new Map(writer.values));
  for(const [key,list] of replica.values)replica.edit(key,{...list,sections:[{id:'one',name:'Ready'}]});
  await assert.rejects(replica.sync({resolveConflicts:({count,preview})=>{
    assert.equal(count,7);assert.equal(preview.length,5);
    assert(preview.every(label=>/^List · Project \d$/.test(label)));
    replica.edit('list/private-id-0',{id:'private-id-0',name:'Changed during review'});
    return 'cloud';
  }}),/changed while connecting/);
  assert.equal(replica.values.get('list/private-id-0').name,'Changed during review');
}

// Preserve edits received before the recreation, discard earlier payloads even
// when a retained, older cloud object arrives after the deletion.
{
  const cloud=await workspace(),a=crypto.randomUUID(),key='task/return';
  for(const [clock,fields] of [[6,{notes:'New text'}],[3,null],[1,{title:'First',notes:'Old text'}],[5,{title:'New'}]]){
    await cloud.send(clock,[{key,fields,...(clock===5?{revive:true}:{})}],a);
  }
  const fresh=client(cloud);await fresh.sync();
  assert.equal(fresh.values.get(key).notes,'New text');
  assert.equal(fresh.values.get(key).title,'New');
  assert(!fresh.shadows.get(key).includes('Old text'));
}

// Upgrade untouched legacy deletion metadata offline. A failed transaction
// cannot advance the cursor. A later edit may precede an explicit recreation.
{
  const actor=crypto.randomUUID(),workspace=crypto.randomUUID(),key='journal/j:old';
  const data=new Map(),storage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)};
  let reads=0,attempts=0;
  const shadow=JSON.stringify({gone:true,existence:[3,actor],values:{body:'Retired',title:'Later'},
    stamps:{body:[1,actor],title:[4,actor]},links:{photo:[1,actor,true,0]},
    versions:[{clock:1,actor,at:1,body:'Retired'}]});
  const call=(command,d)=>{
    if(command==='syncRead'){
      reads++;assert.equal(d.workspace,workspace);assert(Object.hasOwn(d,'cleanupAfter'));
      const cleanup=d.cleanupAfter?{rows:[],after:null}:{rows:[{key,shadow}],after:key};
      return {actor,rev:3,clock:10,pending:'queued',cleanup};
    }
    assert.equal(command,'commit');
    const t=d.syncTxn;
    assert.equal(t.cleanupActor,actor);assert.equal(t.rev,3);assert.equal(t.pending,'queued');assert(t.keepDirty);
    assert(!t.shadows[0].shadow.includes('Retired'));assert(!t.shadows[0].shadow.includes('photo'));
    assert.equal(JSON.parse(t.shadows[0].shadow).values.title,'Later');
    if(!attempts++)throw Error('Connection changed');
  };
  const options={workspace,storage,call};
  await assert.rejects(pruneDeletedShadows(options),/Connection changed/);
  assert.equal(data.size,0);
  assert(await pruneDeletedShadows(options));
  assert(!await pruneDeletedShadows(options));
  assert(!await pruneDeletedShadows(options));
  assert.equal(reads,3);assert.equal(attempts,2);
}

// A visibility change and an independent edit merge without touching membership.
{
  const cloud=await workspace(),writer=client(cloud),reader=client(cloud);
  const entry=makeJournal('2026-12-12',{body:'First chapter'}),key='journal/'+entry.id;
  const book={id:'b:'+crypto.randomUUID(),name:'Book',entries:{[entry.id]:1024}};
  writer.edit('book/'+book.id,book);writer.edit(key,entry);
  await writer.sync();await reader.sync();
  writer.edit(key,{...entry,bookOnly:true});
  reader.edit(key,withJournalBody(reader.values.get(key),'Edited offline'));
  await writer.sync();await reader.sync();await writer.sync();
  for(const replica of [reader,writer]){
    assert.equal(replica.values.get(key).bookOnly,true);
    assert.equal(replica.values.get(key).body,'Edited offline');
    assert.deepEqual(replica.values.get('book/'+book.id).entries,book.entries);
  }
  const personal={...reader.values.get(key)};delete personal.bookOnly;
  reader.edit(key,personal);await reader.sync();await writer.sync();
  assert(!Object.hasOwn(writer.values.get(key),'bookOnly'));
  const fresh=client(cloud);await fresh.sync();
  assert(!Object.hasOwn(fresh.values.get(key),'bookOnly'));
  assert.equal(fresh.values.get(key).body,personal.body);
}

// Hand off project content as ordinary records. Local rights, receipts and ownership
// stay behind. The receiving client may edit the chapter before the next update.
{
  const {readFileSync}=await import('node:fs');
  const {createAssistants}=await import('../app/assistant.js');
  const schema=JSON.parse(readFileSync(new URL('../assistant/tools.json',import.meta.url)));
  const cloud=await workspace(),desktop=client(cloud),phone=client(cloud);
  const projectId='b:'+crypto.randomUUID(),connectionId=crypto.randomUUID();
  desktop.edit('book/'+projectId,{id:projectId,name:'Workshop',entries:{}});
  let state=JSON.stringify({enabled:true,connections:[{id:connectionId,label:'Editor',bookId:projectId,log:true,requestsListId:'inbox'}]});
  async function run(tool,fields){
    const data={book:new Map(),journal:new Map(),task:new Map()};
    for(const {kind,value} of desktop.records())data[kind].set(value.id,value);
    const service=createAssistants({data,schema,native:async()=>({available:true,state}),
      commit:async(rows,drop,extra)=>{
        assert(!drop.length);
        for(const {kind,value} of rows)desktop.edit(kind+'/'+value.id,value);
        state=extra.assistantState;
      }});
    const result=await service.run({connectionId,ticket:crypto.randomUUID(),
      request:{tool,args:{projectId,requestId:crypto.randomUUID(),...fields}}});
    assert(result.ok,result.error);
    return result.id;
  }
  const first=await run('log_update',{status:'progress',summary:'Ready for review 🌲'});
  const issue={issueKey:'cover',title:'Choose a cover'};
  const task=await run('raise_for_human',issue);
  await desktop.sync();await phone.sync();
  const restored=readBackup(writeBackup(phone.records()));
  assert.deepEqual(restored.map(r=>r.kind).sort(),['book','journal','task']);
  assert(!JSON.stringify(restored).includes(connectionId));
  const chapter=phone.values.get('journal/'+first);
  assert(chapter.bookOnly&&chapter.body.includes('🌲'));
  assert(Object.hasOwn(phone.values.get('book/'+projectId).entries,first));
  phone.edit('journal/'+first,withJournalBody(chapter,'Edited on the phone'));
  phone.edit('task/'+task,{...phone.values.get('task/'+task),completed:Date.now()});
  await phone.sync();await desktop.sync();
  assert.equal(await run('raise_for_human',issue),task);
  const second=await run('log_update',{status:'done',summary:'Approved'});
  assert.notEqual(first,second);
  await desktop.sync();await phone.sync();
  assert.equal(phone.values.get('journal/'+first).body,'Edited on the phone');
  assert(phone.values.get('journal/'+second).bookOnly);
  assert(phone.values.get('task/'+task).completed);
  assert.equal(phone.records().filter(r=>r.kind==='task').length,1);
}

// Omitted media must never invalidate a backup or erase the original revision.
{
  const cloud=await workspace(true),writer=client(cloud),reader=client(cloud),key='journal/j:entry';
  const photo=crypto.randomUUID(),text='words';
  const pdf={id:photo,name:'receipt.pdf',mime:'application/pdf',content:btoa('%PDF-1.7\n%%EOF')};
  const note={id:text,name:'list.txt',mime:'text/plain',content:btoa('A short list')};
  writer.edit('attachment/'+photo,pdf);writer.edit('attachment/'+text,note);
  const original=makeJournal('2026-12-12',{id:'j:entry',attachments:[photo,text],body:'Saved\n[[file:'+photo+']]\n[[file:words]]'});
  const updated=withJournalBody(original,'Today\n[[file:'+photo+']]\n[[file:words]]');
  writer.edit(key,updated);await writer.sync();await reader.sync();
  assert.deepEqual(writer.values.get(key),updated);
  assert(!JSON.stringify(reader.values.get(key)).includes(photo));
  assert(reader.values.get(key).body.includes('[[file:words]]'));
  assert.deepEqual(reader.values.get(key).history[0].attachments,[text]);
  const rejoined=client(cloud,new Map(writer.values));
  await rejoined.sync();
  assert.deepEqual(rejoined.values.get(key),updated);
  const raw=writeBackup(reader.records());
  const password='Only used in an offline fixture';
  const encrypted=await protectBackup(raw,password);
  assert.deepEqual(readBackup(await unlockBackup(encrypted,password)),readBackup(raw));
  reader.edit(key,{...reader.values.get(key),title:'New title'});await reader.sync();await writer.sync();
  assert.equal(writer.values.get(key).body,updated.body);
  assert.deepEqual(writer.values.get(key).history,updated.history);
  assert.deepEqual(writer.values.get('attachment/'+photo),pdf);
  const revised=withJournalBody(writer.values.get(key),'Without a photo');
  writer.edit(key,{...revised,attachments:[text]});await writer.sync();await reader.sync();
  assert(!JSON.stringify(reader.values.get(key)).includes(photo));
  readBackup(writeBackup(reader.records()));
  // A legacy writer left an ID in a checkpoint even though the file never synced.
  const fields={...updated,attachments:[text]};delete fields.id;
  await cloud.send(100,[{key,fields:{body:fields.body,history:fields.history},bodyAt:updated.updated}]);
  await reader.sync();
  assert(!JSON.stringify(reader.values.get(key)).includes(photo));
  readBackup(writeBackup(reader.records()));
}

// A merged book above capacity must leave the overflow recoverable, expose a
// useful correction and let other changes in the same batch be applied.
{
  const cloud=await workspace(),device=client(cloud),id='b:'+crypto.randomUUID(),key='book/'+id;
  const entries=Object.fromEntries(Array.from({length:1899},(_,i)=>['j:id'+i,i]));
  device.edit(key,{id,name:'Readings',entries});await device.sync();
  device.edit(key,{id,name:'Readings',entries:{...entries,'j:here':1900}});await device.sync();
  const batch=await cloud.send(2,[{key,fields:{},members:{'j:there':1901}},{key:'task/other',fields:{title:'Unrelated'}}]);
  await assert.rejects(device.sync(),/1900/);
  assert(!device.seen.has(batch));
  assert.equal(device.values.get('task/other').title,'Unrelated');
  const keep={...device.values.get(key).entries};delete keep['j:id0'];
  device.edit(key,{...device.values.get(key),entries:keep});await device.sync();
  assert(device.seen.has(batch));
  assert.equal(device.values.get(key).entries['j:there'],1901);
  assert.equal(device.values.get(key).entries['j:here'],1900);
  assert.equal(Object.keys(device.values.get(key).entries).length,1900);
  const fresh=client(cloud);await fresh.sync();
  assert.deepEqual(fresh.values.get(key).entries,device.values.get(key).entries);
}

// A host may enforce an older record limit. The rejected batch stays unseen
// while unrelated changes arrive, including other records from that batch.
{
  const cloud=await workspace(),device=client(cloud);
  const batch=await cloud.send(1,[{key:'task/full',fields:{title:'Large',notes:'Too large'}},
    {key:'task/other',fields:{title:'Another record'}}]);
  await cloud.send(2,[{key:'task/later',fields:{title:'Later'}}]);
  const options={commitRecords:txn=>{
    if(txn.upsert.some(r=>r.value.notes==='Too large'))throw Error('Record exceeds the size limit.');
    return device.call('commit',txn);
  }};
  await assert.rejects(device.sync(options),/size limit/);
  assert.equal(device.values.get('task/other').title,'Another record');
  assert.equal(device.values.get('task/later').title,'Later');
  assert(!device.seen.has(batch));
  await cloud.send(3,[{key:'task/full',fields:{notes:'Corrected'}}]);
  await device.sync(options);
  assert.equal(device.values.get('task/full').notes,'Corrected');
  assert(device.seen.has(batch));
}
console.log('Verified task copies with inline and streamed files, deleted lists, repeat decisions, offline checklists, Keep in mind lines, text recovery, first-link reads, relink decisions, deletion ordering, journal history and book overflow.');
