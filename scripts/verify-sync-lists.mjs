import test from 'node:test';
import assert from 'node:assert/strict';
import {packedSession,workspace,client,pair,reverseDrive,reconnect,replayNewestFirst,bothOrders} from './fixtures/sync-peers.mjs';
const {compactSync}=await import('../app/sync.js');
const {makeTask,readBackup,writeBackup}=await import('../app/model.js');
const {listSummary,scopedActive}=await import('../app/agenda.js');

const section=id=>({id,name:'Section '+id});
bothOrders('Section additions, renames and order survive restore and relink',async reverse=>{
  const {cloud,a,b}=await pair(),key='list/work';
  a.edit(key,{id:'work',name:'Work',sections:[]});await a.sync();await b.sync();
  for(const [peer,id] of [[a,'a'],[b,'b']]){
    peer.edit(key,{...peer.values.get(key),sections:[section(id),section(id+'2')]});
    peer.edit('task/'+id,makeTask('Task '+id,{id,listId:'work',section:id}));
  }
  await reconnect(a,b,reverse);
  const expected=(a.actor<b.actor?['a','a2','b','b2']:['b','b2','a','a2']).map(section);
  const fresh=await replayNewestFirst(cloud);
  for(const peer of [a,b,fresh]){
    assert.deepEqual(peer.values.get(key).sections,expected);
    const restored=readBackup(writeBackup(peer.records()));
    assert.deepEqual(restored.find(r=>r.kind==='list').value.sections,expected);
    for(const id of ['a','b'])assert.equal(restored.find(r=>r.value.id===id).value.section,id);
    const relink=client(cloud,new Map(restored.map(r=>[r.kind+'/'+r.value.id,r.value])));
    await relink.sync({drive:reverseDrive(cloud)});
    assert.deepEqual(relink.values.get(key).sections,expected);
  }
  // A rename preserves the other writer's additions, a later move and
  // deletion keep their exact order even when replayed before the additions.
  const renamed=expected.map(s=>s.id==='a'?{...s,name:'Renamed'}:s);
  a.edit(key,{...a.values.get(key),sections:renamed});
  b.edit(key,{...b.values.get(key),sections:[...expected,section('c')]});
  await reconnect(a,b,reverse);
  assert.deepEqual(a.values.get(key).sections,[...renamed,section('c')]);
  const moved=[section('c'),...renamed.filter(s=>s.id!=='b2')];
  a.edit(key,{...a.values.get(key),sections:moved});await a.sync();await b.sync();
  await compactSync({...packedSession(cloud),call:a.call},true);
  const newest=await replayNewestFirst(cloud);
  for(const peer of [a,b,newest])assert.deepEqual(peer.values.get(key).sections,moved);
});

// A legacy writer could omit the initial empty section array.
test('Legacy empty sections accept new sections',async()=>{
  const {cloud,a,b}=await pair(),key='list/legacy';
  await cloud.send(1,[{key,fields:{name:'Legacy'}}]);await a.sync();await b.sync();
  a.edit(key,{...a.values.get(key),sections:[section('a')]});
  b.edit(key,{...b.values.get(key),sections:[section('b')]});
  await reconnect(a,b,true);
  assert.deepEqual(a.values.get(key).sections.map(s=>s.id).sort(),['a','b']);
  assert.deepEqual(a.values.get(key),b.values.get(key));
});
// Incompatible edits stay pending until a reviewed choice covers both
// branches. A clear must remain a valid empty array for pre-metadata readers.
const baseSections=['a','b','c'].map(section);
const renamedA=[{id:'a',name:'Renamed'},...baseSections.slice(1)];
const full=Array.from({length:19},(_,i)=>section('s'+i));
for(const [scenario,initial,left,right,choice] of [
  ['divergent renames',baseSections,renamedA,[{id:'a',name:'Other'},...baseSections.slice(1)],'cloud'],
  ['deletion and rename',baseSections,baseSections.slice(1),renamedA,'local'],
  ['clear and rename',baseSections,[],renamedA,'cloud'],
  ['concurrent reorder',baseSections,baseSections.slice().reverse(),[baseSections[1],baseSections[0],baseSections[2]],'local'],
  ['capacity overflow',full,[...full,section('x')],[...full,section('y')],'cloud']
])test('Section review resolves '+scenario,async()=>{
  const {cloud,a,b}=await pair(),key='list/work';
  a.edit(key,{id:'work',name:'Work',sections:initial});await a.sync();await b.sync();
  a.edit(key,{...a.values.get(key),sections:left});b.edit(key,{...b.values.get(key),sections:right});
  await a.sync();
  await assert.rejects(b.sync(),error=>error.needsDecision&&/list/.test(error.message));
  assert.deepEqual(b.values.get(key).sections,right);
  let reviews=0;
  await b.sync({resolveConflicts:({sections})=>{
    reviews++;assert.deepEqual(sections,{title:'Work',local:right,cloud:left});return choice;
  }});
  assert.equal(reviews,1);await a.sync();
  const forward=client(cloud),reverse=client(cloud);await forward.sync();await reverse.sync({drive:reverseDrive(cloud)});
  for(const peer of [a,b,forward,reverse])assert.deepEqual(peer.values.get(key).sections,choice==='local'?right:left);
  const restored=client(cloud,new Map(forward.values));
  await restored.sync({resolveConflicts:()=>assert.fail('The completed review also covers a later relink')});
});

// A confirmed list removal is different from a list yet to be downloaded.
bothOrders('Confirmed list removal survives an interrupted commit',async reverse=>{
  const {cloud,a,b}=await pair(),key='task/towel';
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
});
test('A late list download preserves its tasks',async()=>{
  const cloud=await workspace(),peer=client(cloud),key='task/arrived';
  await cloud.send(2,[{key,fields:{title:'Arrived first',listId:'late',section:'red',rank:17}}]);
  await peer.sync();
  assert.equal(peer.values.get(key).listId,'late');
  await cloud.send(1,[{key:'list/late',fields:{name:'Later list',sections:[{id:'red',name:'Red'}]}}]);
  await peer.sync();
  assert.equal(peer.values.get(key).section,'red');assert.equal(peer.values.get(key).rank,17);
});

// Reordering is independent of task sorting, concurrent list renames and backup restore.
test('List order survives renames, task sorting and backup',async()=>{
  const cloud=await workspace(),first=client(cloud),second=client(cloud);
  first.edit('list/a',{id:'a',name:'Garden',group:'Home',sort:'manual'});
  first.edit('list/b',{id:'b',name:'Work'});
  await first.sync();await second.sync();
  first.edit('list/a',{...first.values.get('list/a'),railRank:2});
  first.edit('list/b',{...first.values.get('list/b'),railRank:1});
  second.edit('list/a',{...second.values.get('list/a'),name:'Balcony'});
  await reconnect(first,second);
  for(const replica of [first,second]){
    const records=readBackup(writeBackup(replica.records()));
    const {orderedLists}=await import('../app/list-order.js');
    const rows=orderedLists(records.filter(r=>r.kind==='list').map(r=>r.value));
    assert.deepEqual(rows.map(row=>row.name),['Work','Balcony']);
    assert.equal(rows[1].railRank,2);
    assert.equal(rows[1].sort,'manual');
    assert.equal(rows[1].group,'Home');
  }
});

// Group order, including an empty group, must survive backup and converge
// without overwriting other preferences. Removing the final group clears it.
test('Empty groups and group order survive backup and sync',async()=>{
  const {cloud,a,b}=await pair(),key='settings/preferences';
  a.edit(key,{id:'preferences',theme:'light'});
  await a.sync();await b.sync();
  const listGroups=[{name:'Projects',railRank:1},{name:'Empty',railRank:3}];
  a.edit(key,{...a.values.get(key),listGroups});
  a.edit('list/a',{id:'a',name:'House',group:'Projects',railRank:2});
  b.edit(key,{...b.values.get(key),theme:'dark'});
  await reconnect(a,b);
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
});

// Private list fields are optional. Removing a pin and clearing the brief
// on one device must not roll back a checklist edit from the other.
test('Clearing a pinned entry and brief preserves concurrent routine checks',async()=>{
  const {cloud,a,b}=await pair(),key='settings/preferences';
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
  await reconnect(b,a);
  for(const replica of [a,b]){
    for(const field of ['purpose','pinnedEntry','guidance'])assert(!Object.hasOwn(replica.values.get('list/a'),field));
    assert(!Object.hasOwn(replica.values.get(key),'briefPick'));
    assert(replica.values.get('list/a').routines[0].steps[0].done);
  }
});

// Reusable lists keep duplicate labels and per-step edits separate. Start with
// both an empty reminder section and an existing, unannotated list snapshot.
bothOrders('Routine checks and guidance survive concurrent edits, reset and stale replay',async reverse=>{
  const {cloud,a,b}=await pair(),key='list/trip';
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
  await reconnect(a,b,reverse);
  const stale=await replayNewestFirst(cloud);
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
  const again=await replayNewestFirst(cloud);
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
  await compactSync({...packedSession(cloud),call:a.call},true);
  for(const device of [a,b,stale,await replayNewestFirst(cloud)]){
    assert.deepEqual(device.values.get(key).routines,changed.routines);
    assert(!Object.hasOwn(device.values.get(key),'guidance'));
  }
});

// Two individually valid lists may overflow after offline additions. Keep
// pending reminders through a local edit, including at the UTF-8 byte limit.
for(const bytes of [false,true])test('Pending guidance survives '+(bytes?'byte':'row')+' limit overflow',async()=>{
  const {cloud,a,b}=await pair(),key='list/camp';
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
});
