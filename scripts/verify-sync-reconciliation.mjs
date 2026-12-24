import test from 'node:test';
import {randomBytes} from 'node:crypto';
import assert from 'node:assert/strict';
import {packedSession,workspace,client,pair,reconnect} from './fixtures/sync-peers.mjs';
const {compactSync,pruneDeletedShadows,decodeBatch,syncTasks}=await import('../app/sync.js');
const {dayKey,makeJournal,makeTask,readBackup,writeBackup}=await import('../app/model.js');
const {graphDrive,openFastCloud}=await import('../app/onedrive.js');
const openCloud=(drive,bound)=>openFastCloud(drive,bound,false,()=>true);
const {withJournalBody}=await import('../app/journal.js');

// Keep the encrypted batch pending across missing or replaced markers, a
// folder switch, and binding changes between attempts or after a Graph PUT.
for(const fault of ['missing','replacement','folder','refresh','network','after'])test('Pending batch survives OneDrive fault '+fault,async()=>{
  const marker='kritado-workspace-v3.bin',objects=new Map();
  let folder='folder',attempts=0,armed=false;
  async function request(command,{url,method,body}){
    if(command==='oneDriveSignIn'){
      assert.equal(fault,'refresh');folder='other';
      return {access_token:'renewed',expires_in:3600};
    }
    assert.equal(command,'oneDriveHttp');
    const ok=data=>({status:200,body:JSON.stringify(data)});
    if(url.includes('select=id,parentReference'))return ok({id:folder,parentReference:{driveId:'drive'}});
    if(url.includes('select=cTag'))return ok({cTag:'tag'});
    if(url.includes('/children?'))return ok({value:[...objects.keys()].map(name=>({name}))});
    const name=url.match(/approot:\/([^:]+):\/content/)[1];
    if(method==='GET')return objects.has(name)?{status:200,body:objects.get(name)}:{status:404};
    assert.equal(method,'PUT');
    if(armed&&name!==marker&&++attempts===1){
      if(fault==='refresh')return {status:401};
      if(fault==='network'){objects.delete(marker);throw Error('Network unreachable');}
      if(fault==='after')objects.delete(marker);
    }
    if(objects.has(name))return {status:409};
    objects.set(name,body);return ok({});
  }
  const drive=()=>graphDrive('test',{brokerAccount:'test',access_token:'fixture',expires_in:3600},()=>{},request);
  const session=await openCloud(drive()),peer=client(session),original=objects.get(marker);
  peer.edit('task/earlier',makeTask('Earlier',{id:'earlier'}));await peer.sync();armed=true;
  peer.edit('task/one',makeTask('One',{id:'one'}));
  if(fault==='missing')objects.delete(marker);
  if(fault==='replacement')objects.set(marker,JSON.stringify({...JSON.parse(original),key:Buffer.alloc(32,2).toString('base64')}));
  if(fault==='folder')folder='other';
  await assert.rejects(peer.sync(),error=>error.bindingChanged===true);
  assert(peer.pending);assert.equal(peer.values.get('task/one').title,'One');
  assert.equal(attempts,['refresh','network','after'].includes(fault)?1:0);
  assert.equal([...objects.keys()].filter(k=>/[.]k(pack|log)$/.test(k)).length,1+Number(fault==='after'));
  if(fault==='after')await assert.rejects(openCloud(drive()),/marker is missing/);
  folder='folder';objects.set(marker,original);
  await assert.rejects(peer.sync(),error=>error.bindingChanged===true);
  await peer.sync(await openCloud(drive(),session.bound));
  assert(!peer.pending);assert.equal(objects.size,3);
});

test('Relist a delta replaced by compaction and stop incomplete first-link reviews',async()=>{
  const cloud=await workspace(),name=await cloud.send(1,[{key:'task/a',fields:{title:'Original'}}]);
  const delta=cloud.physical(name),snapshot=await packedSession(cloud).drive.prepare(await cloud.batches(),[],true);
  let listings=0;
  const drive={...cloud.drive,async *pages(){yield [++listings<3?delta:snapshot.name];},create:assert.fail};
  cloud.files.delete(delta);cloud.files.set(snapshot.name,snapshot.body);
  const joining=client({...cloud,drive});
  joining.edit('task/a',makeTask('Edited locally',{id:'a'}));
  await assert.rejects(joining.sync(),/changed while connecting/);
  assert.equal(joining.seen.size,0);assert.equal(joining.pending,'');
  assert.equal(joining.values.get('task/a').title,'Edited locally');
  const empty=client({...cloud,drive});await empty.sync();
  assert.equal(listings,3);assert.equal(empty.values.get('task/a').title,'Original');
});

test('OneDrive packs retain verified blobs, resume interrupted receipts and respect throttling',async()=>{
  const files=new Map(),sent=new Set(),requests=[],marker='kritado-workspace-v3.bin';
  let throttle=true,throttleManifest=true;
  const request=async(_,d)=>{
    const json=data=>({status:200,body:JSON.stringify(data)});
    if(d.url.includes('select=id,parentReference'))return json({id:'folder',parentReference:{driveId:'drive'},cTag:'n'+files.size});
    if(d.url.includes('/children?'))return json({value:[...files.keys()].map(name=>({name}))});
    const name=d.url.match(/approot:\/([^:]+):\/content/)[1];
    if(d.method==='GET')return files.has(name)?{status:200,body:files.get(name)}:{status:404};
    if(name!==marker){
      requests.push(name);
      if(throttle&&name.endsWith('.kblob'))return {status:429,retryAfter:'39'};
      if(!throttle&&throttleManifest&&/[.]k(pack|log)$/.test(name))return {status:429,retryAfter:'17'};
    }
    if(files.has(name))return {status:409};
    files.set(name,d.body);return json({});
  };
  const connect=bound=>openCloud(graphDrive('test',{access_token:'fixture',expires_in:3600},()=>{},request),bound);
  let session=await connect();
  const source=client(session),ids=Array.from({length:12},(_,i)=>'file'+i);
  for(const id of ids)source.edit('attachment/'+id,{id,name:id+'.txt',mime:'text/plain',content:btoa('Note '+id)});
  source.edit('task/owner',makeTask('Attached',{id:'owner',attachments:ids}));
  let interrupt=true;
  const call=(cmd,d)=>{
    if(cmd==='syncChunk'){
      if(d.body)sent.add(d.name);
      return sent.has(d.name)?'sent':'';
    }
    if(cmd==='commit'&&d.syncTxn.seen&&interrupt&&!throttleManifest){
      interrupt=false;
      source.edit('task/new',makeTask('Concurrent edit',{id:'new'}));
    }
    return source.call(cmd,d);
  };
  await assert.rejects(source.sync({call}),error=>error.retryAfter===39);
  assert.equal(requests.length,1);assert.equal(sent.size,0);
  assert(requests[0].endsWith('.kblob'));
  throttle=false;
  await assert.rejects(source.sync({call}),error=>error.retryAfter===17);
  const retry=JSON.parse(source.pending);
  assert.equal(requests.length,3);assert.equal(sent.size,1);
  assert.equal(retry.name,requests.at(-1));
  assert.equal(source.seen.size,0);
  throttleManifest=false;
  await assert.rejects(source.sync({call}),/stale revision/);
  assert.deepEqual(JSON.parse(source.pending),retry);
  session=await connect(session.bound);
  await source.sync({...session,call});
  assert.equal(requests.filter(n=>n.endsWith('.kblob')).length,2);
  const count=requests.length;await source.sync({...session,call});assert.equal(requests.length,count);
  const reader=client(await connect());await reader.sync();
  assert.deepEqual(reader.values.get('task/owner').attachments,ids);
  assert.equal(reader.values.get('task/new').title,'Concurrent edit');
  for(const id of ids)assert.equal(reader.values.get('attachment/'+id).content,btoa('Note '+id));
});

test('A failed second blob download resumes from the verified first ten frames',async()=>{
  const cloud=await workspace(),writer=client(cloud),reader=client(cloud);
  const content=Buffer.concat([Buffer.from('%PDF-1.4\n'),randomBytes(4*1024*1024),Buffer.from('\n%%EOF')]).toString('base64');
  writer.edit('attachment/long',{id:'long',name:'long.pdf',mime:'application/pdf',content});
  await writer.sync();
  const checkpoints=new Map(),gets=[];
  const call=(cmd,d)=>{
    if(cmd!=='syncChunk')return reader.call(cmd,d);
    if(d.body)checkpoints.set(d.name,d.body);
    return checkpoints.get(d.name);
  };
  const drive={...cloud.drive,parallel:4,createGroup:assert.fail,async get(name){
    if(name.endsWith('.kblob')&&gets.push(name)===2)throw Error('Interrupted');
    return cloud.drive.get(name);
  }};
  await assert.rejects(reader.sync({drive,call}),/Interrupted/);
  assert.equal(reader.seen.size,0);
  assert.equal(checkpoints.size,10);
  await reader.sync({drive,call});
  assert.equal(gets.length,3);assert.equal(gets[2],gets[1]);
  assert.equal(reader.values.get('attachment/long').content,content);
});

test('Parallel OneDrive retries renew once and cannot cross a changed workspace',async()=>{
  const epoch=crypto.randomUUID();
  const items=['a','b','c'].map(letter=>'p-'+epoch+'-'+letter.repeat(64)+'.kblob');
  for(const during of ['refresh','postcheck']){
    let marker='original',refreshes=0,writes=0;
    const drive=graphDrive('',{brokerAccount:'fixture',access_token:'first',expires_in:3600},()=>{},async(cmd,d)=>{
      if(cmd==='oneDriveSignIn'){
        refreshes++;marker='replaced';return {access_token:'second',expires_in:3600};
      }
      if(d.method==='GET')return {status:200,body:d.url.includes('approot?')?
        JSON.stringify({id:'folder',parentReference:{driveId:'drive'}}):marker};
      writes++;
      if(during==='refresh')return {status:401};
      marker='replaced';return {status:201};
    });
    drive.usePacks?.();await drive.identity();drive.bindGeneration(epoch,marker);
    const results=await Promise.allSettled(items.map(name=>drive.create(name,'fixture')));
    assert(results.every(r=>r.status==='rejected'&&r.reason.bindingChanged));
    assert.equal(writes,items.length);
    assert.equal(refreshes,Number(during==='refresh'));
  }
});

test('Waiting files and historical links leave room for 20 ready records per upload',async()=>{
  const cloud=await workspace(),source=client(cloud);
  for(let i=0;i<58;i++)source.edit('attachment/f'+i,{id:'f'+i,name:'f.txt',mime:'text/plain',content:btoa('sample '+i)});
  for(let i=0;i<18;i++)source.edit('journal/j:'+i,makeJournal('2026-12-12',
    {id:'j:'+i,body:'Now',history:[{at:1,body:'Before',attachments:['f57']}]}));
  for(let i=0;i<400;i++)source.edit('task/t'+i,makeTask('Ready',{id:'t'+i}));
  await source.sync();
  const sizes=(await cloud.batches()).map(([,rows])=>rows.filter(row=>row.key.startsWith('task/')).length).filter(Boolean);
  assert.deepEqual(sizes,Array(20).fill(20));
  const [first,second]=cloud.files.keys();
  assert.ok(first.endsWith('.kpack')&&second.endsWith('.kblob'));
  const fresh=client(cloud);await fresh.sync();
  assert.equal(fresh.values.size,476);
  assert.deepEqual(fresh.values.get('journal/j:0').history[0].attachments,['f57']);
});

// Immutable batches are fetched once on a normal first link, whether the
// joining device is empty, contains unrelated work, overlaps or needs review.
test('First link downloads immutable batches once',async()=>{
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
    reads=0;await joining.sync({resolveConflicts:info=>{
      if(info.localOnly){assert.equal(mode,'unrelated');return 'local';}
      assert.equal(mode,'conflicting');return 'cloud';
    }});
    assert.equal(reads,100,mode);assert.equal(joining.values.get('task/item1').title,'item1');
    reads=0;await joining.sync();assert.equal(reads,0);
    for(const name of cloud.files.keys())if(name.includes(joining.actor))cloud.files.delete(name);
  }
});

test('invalid edit revisions cannot enter a checklist, routine, note or section',()=>{
  const actor=crypto.randomUUID(),name='k3-'+actor+'-2.bin';
  for(const checks of [[],[[3,actor]],[[1,'unknown']]]){
    const syncEdits={seen:[[2,actor]],checks};
    assert.throws(()=>decodeBatch(name,[{key:'task/a',fields:{steps:[{text:'A',done:true,syncEdits}]}}]),/Invalid edit revision/);
    const metadata={layout:[1,actor],marks:checks};
    const routines=[{id:'r',title:'Pack',steps:[{text:'Map',done:true}],syncEdits:metadata}];
    const guidance=[{id:'g',text:'Travel',syncEdits:metadata}];
    const sections=[{id:'a',name:'Section a',syncEdits:{...metadata,root:[1,actor],seen:[[2,actor]]}}];
    for(const fields of [{routines},{guidance},{sections}])
      assert.throws(()=>decodeBatch(name,[{key:'list/a',fields}]),/Invalid edit revision/);
  }
});

// Sync the interval, never the other device’s backup history or notification privacy.
test('Backup cadence syncs independently of device history and privacy',async()=>{
  const {cloud,a,b}=await pair(),key='settings/preferences';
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
});

// Connecting with device-only choices cannot synthesize a conflict or overwrite cloud settings.
test('Device preferences do not cause relink conflicts',async()=>{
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
});

// No baseline: a clean disconnect (new actor with existing records) must never
// silently lose the device note, overwrite the cloud copy, or resurrect a deletion.
test('Relinking keeps local and cloud choices distinct',async()=>{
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
  await compactSync({...packedSession(cloud),call:original.call},true);
  const clean=client(cloud);await clean.sync();
  assert(!clean.values.has(key));
  const revive=client(cloud,new Map(fresh.values));
  await revive.sync({resolveConflicts:()=>'local'});await clean.sync();
  assert.equal(clean.values.get(key).notes,'Edited while disconnected');
  const separate=await workspace(),independent=client(separate,new Map(clean.values));
  await independent.sync();
  const elsewhere=client(separate);await elsewhere.sync();
  assert.equal(elsewhere.values.get(key).notes,'Edited while disconnected');
});

// A new packed session uses only the joining device's saved native state.
test('Interrupted first-link decisions cover every page on retry',async()=>{
  for(const count of [19,20,21,39,40,41,60])for(const choice of ['local','cloud']){
    const cloud=await workspace(),writer=client(cloud),copy=client(cloud);
    for(let n=0;n<count;n++){
      const id='item'+n,task=makeTask('Remote '+n,{id});
      writer.edit('task/'+id,task);
      copy.edit('task/'+id,{...task,title:'Local '+n});
    }
    await writer.sync();
    const originals=structuredClone(copy.values),files=new Map(cloud.files),reviews=[];
    const resume=(decision,call=copy.call)=>syncTasks({...packedSession(cloud),call,
      resolveConflicts:info=>{reviews.push(info.count);return decision;}});
    await assert.rejects(resume(choice==='cloud'?'local':'cloud',(command,data)=>{
      if(command==='commit'&&data.syncTxn.clock>0)throw Error('Stopped before final comparison page');
      return copy.call(command,data);
    }),/Stopped before final/);
    assert.equal(copy.call('syncRead',{keys:[],names:[]}).clock,0);
    assert.deepEqual(copy.values,originals);
    assert.deepEqual(cloud.files,files);
    const expected=choice==='local'?originals:structuredClone(writer.values);
    await resume(choice);
    await resume(null);
    assert.deepEqual(reviews,[count,count]);
    const fresh=client(cloud);
    await fresh.sync();await writer.sync();
    for(const peer of [copy,writer,fresh])assert.deepEqual(peer.values,expected);
  }
});

test('A change to an earlier comparison page invalidates the entire review',async()=>{
  const cloud=await workspace(),writer=client(cloud),copy=client(cloud);
  for(let n=0;n<21;n++){
    const id='item'+n,task=makeTask('Remote',{id});
    writer.edit('task/'+id,task);copy.edit('task/'+id,{...task,title:'Local'});
  }
  await writer.sync();
  const before=new Map(cloud.files);
  let key;
  await assert.rejects(copy.sync({resolveConflicts:()=>'cloud',call(command,data){
    const result=copy.call(command,data);
    if(command==='commit'&&!key){
      key=data.syncTxn.shadows[0].key;
      copy.edit(key,{...copy.values.get(key),title:'Edited while comparing'});
    }
    return result;
  }}),/changed while connecting/);
  assert.deepEqual(cloud.files,before);
  assert.equal(copy.values.get(key).title,'Edited while comparing');
  await assert.rejects(copy.sync({resolveConflicts:info=>{assert.equal(info.count,21);return null;}}),e=>e.needsDecision);
  await copy.sync({resolveConflicts:()=>'local'});
  const fresh=client(cloud);await fresh.sync();
  assert.equal(fresh.values.get(key).title,'Edited while comparing');
});

// Nested list differences matter, even when every title is identical. No
// identifiers, task notes or journal writing belong in the preview.
test('Relink previews detect nested changes and omit private text',async()=>{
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
});

// Preserve edits received before the recreation, discard earlier payloads even
// when a retained, older cloud object arrives after the deletion.
test('Recreation keeps later edits and rejects pre-deletion payloads',async()=>{
  const cloud=await workspace(),a=crypto.randomUUID(),key='task/return';
  for(const [clock,fields] of [[6,{notes:'New text'}],[3,null],[1,{title:'First',notes:'Old text'}],[5,{title:'New'}]]){
    await cloud.send(clock,[{key,fields,...(clock===5?{revive:true}:{})}],a);
  }
  const fresh=client(cloud);await fresh.sync();
  assert.equal(fresh.values.get(key).notes,'New text');
  assert.equal(fresh.values.get(key).title,'New');
  assert(!fresh.shadows.get(key).includes('Old text'));
});

// Upgrade untouched legacy deletion metadata offline. A failed transaction
// cannot advance the cursor. A later edit may precede an explicit recreation.
test('Failed deletion upgrades retry from the same cursor',async()=>{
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
});

// A visibility change and an independent edit merge without touching membership.
test('Journal visibility merges independently of book membership',async()=>{
  const cloud=await workspace(),writer=client(cloud),reader=client(cloud);
  const entry=makeJournal('2026-12-12',{body:'First chapter'}),key='journal/'+entry.id;
  const book={id:'b:'+crypto.randomUUID(),name:'Book',entries:{[entry.id]:1024}};
  writer.edit('book/'+book.id,book);writer.edit(key,entry);
  await writer.sync();await reader.sync();
  writer.edit(key,{...entry,bookOnly:true});
  reader.edit(key,withJournalBody(reader.values.get(key),'Edited offline'));
  await reconnect(writer,reader);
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
});

// Hand off project content as ordinary records. Local rights, receipts and ownership
// stay behind. The receiving client may edit the chapter before the next update.
test('Project records sync while assistant permissions stay local',async()=>{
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
});

// A merged book above capacity must leave the overflow recoverable, expose a
// useful correction and let other changes in the same batch be applied.
test('Overflowing books retain recoverable changes and allow other rows',async()=>{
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
});

// A host may enforce an older record limit. The rejected batch stays unseen
// while unrelated changes arrive, including other records from that batch.
test('Older record limits leave failed batches retryable',async()=>{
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
});
