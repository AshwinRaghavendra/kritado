// Isolated native stores and in-memory providers exercise the real format 7 pipeline.
import test from 'node:test';
import assert from 'node:assert/strict';
import {workspace,client,reverseDrive} from './fixtures/sync-peers.mjs';
import {syncStore} from './fixtures/sync-store.mjs';
const {driveFixture}=await import('./fixtures/drive.mjs');
const {graphDrive,openFastCloud}=await import('../app/onedrive.js');
const {iCloudDrive}=await import('../app/icloud.js');
const {packedSession,metadataName,blobName}=await import('../app/sync-pack.js');
const {compactSync,syncTasks}=await import('../app/sync.js');
const {makeTask}=await import('../app/model.js');
const {duplicateTask}=await import('../app/task-editor.js');
const {partBytes}=await import('../app/file-parts.js');

function attach(store){
  const id=crypto.randomUUID(),content=Buffer.from('a'.repeat(partBytes)+'last frame').toString('base64');
  const file={id,name:'receipt.txt',mime:'text/plain',content};
  store.edit('attachment/'+id,file);
  store.edit('task/bill',makeTask('Pay bill',{id:'bill',attachments:[id]}));
  return file;
}
function restored(peer,file,task='task/bill'){
  assert.deepEqual(peer.values.get(task)?.attachments,[file.id]);
  assert.ok(peer.values.get('attachment/'+file.id)?.content===file.content,'both frames round-trip');
}
const names=(cloud,pattern)=>[...cloud.files.keys()].filter(n=>pattern.test(n));

test('long files rebuild bounded groups from each index page, including repeated frames',async()=>{
  const workspace=crypto.randomUUID(),objects=new Map(),receipts=new Map();
  const session=()=>packedSession({workspace,drive:{
    create:async(name,body)=>{objects.set(name,body);},
    get:async name=>objects.get(name)??null
  }}).drive;
  const writer=session().parts(async(_,{name,body})=>{
    if(body)receipts.set(name,body);
    return receipts.get(name);
  });
  const name=i=>'file3-'+i.toString(16).padStart(64,'0')+'.bin';
  const body=i=>'K4.'+Buffer.alloc(32,i).toString('base64');
  const page=Array.from({length:256},(_,i)=>name(i%21));
  for(let i=0;i<page.length;i++)await writer.add(page[i],body(i%21),null,'stream');
  await writer.add(name(50),body(50),null,'index');
  await writer.add(name(0),body(0),null,'stream');
  await writer.add(name(51),body(51),null,'index');
  await writer.flush();await writer.drain();
  assert.equal(objects.size,6);
  assert.deepEqual(writer.blobs,[]);
  const reader=session(),groups=await reader.streamLocations(page);
  assert.equal(await reader.get(name(50)),body(50));
  for(const [i,key] of page.entries())assert.equal(await reader.get(key,groups.get(key)),body(i%21));
  assert.equal(await reader.get(name(51)),body(51));
  assert.equal(await reader.get(name(0)),body(0));
});

test('Native groups release temporary files and record only confirmed uploads',async()=>{
  const workspace=crypto.randomUUID(),key='fixture',digest='a'.repeat(64);
  const frame={id:crypto.randomUUID(),index:0,length:9,digest};
  const name='file3-'+digest+'.bin',drops=[];
  let sent=false,attempts=0;
  async function io(command,data){
    switch(command){
      case 'syncChunk':
        if(data.body)sent=true;
        return sent;
      case 'syncBlobPack':
        assert.deepEqual(data,{key,workspace,frames:[frame]});
        return {body:'stream:upload',size:42};
      case 'syncBlobRead':
        assert.deepEqual(data,{key,workspace,body:'stream:download',keys:[digest],...frame});
        return true;
      case 'syncBlobDrop':drops.push(data.body);return;
      default:assert.fail('Unexpected bridge call '+command);
    }
  }
  const store={
    async create(path,body,verify,pack){
      assert.match(path,blobName);
      assert.equal(body,'stream:upload');
      assert.equal(pack.size,42);
      if(!attempts++)throw Error('Disconnected');
    },
    async get(path,unused,stream){
      assert.match(path,blobName);
      assert.equal(stream,true);
      return 'stream:download';
    }
  };
  const {drive}=packedSession({workspace,drive:store},io,key);
  async function upload(){
    const writer=drive.parts(io);
    await writer.add(name,frame,null);
    await writer.flush();
    await writer.drain();
  }
  await assert.rejects(upload(),/Disconnected/);
  assert.equal(sent,false);
  assert.deepEqual(drops,['stream:upload']);
  await upload();
  await upload();
  assert.equal(attempts,2);
  assert.equal(await drive.stageFrame(name,null,frame),true);
  await drive.finish(true);
  assert.deepEqual(drops,['stream:upload','stream:upload','stream:download']);
});

async function oneDrivePeer(objects,values){
  const drive=graphDrive('',{access_token:'fixture',expires_in:3600},()=>{},async(command,{url,method,body})=>{
    assert.equal(command,'oneDriveHttp');
    const path=new URL(url).pathname;
    if(path.endsWith('/children')){
      const value=[...objects.keys()].map(name=>({name}));
      return {status:200,body:JSON.stringify({value})};
    }
    if(path.endsWith('/approot')){
      const folder={id:'a!9',parentReference:{driveId:'drive'},cTag:String(objects.size)};
      return {status:200,body:JSON.stringify(folder)};
    }
    const name=path.split('/').at(-2).slice(0,-1);
    if(method==='GET')return {status:objects.has(name)?200:404,body:objects.get(name)||''};
    assert.equal(method,'PUT');
    assert.equal(new URL(url).searchParams.get('@microsoft.graph.conflictBehavior'),'fail');
    if(objects.has(name))return {status:409,body:''};
    objects.set(name,body);
    return {status:201,body:'{}'};
  });
  return client(await openFastCloud(drive,null,false,()=>true),values);
}
test('OneDrive requires consent for local-only tasks before a second device joins a populated generation',async()=>{
  const objects=new Map(),first=await oneDrivePeer(objects);
  first.edit('task/cloud',makeTask('Cloud',{id:'cloud'}));await first.sync();
  const before=new Map(objects),old=await oneDrivePeer(objects);
  for(let i=0;i<21;i++)old.edit('task/old'+i,makeTask('Previous work '+i,{id:'old'+i}));
  const decisions=[];
  const review=choice=>async request=>{
    decisions.push(request);
    assert.equal(request.localOnly,true);
    assert.equal(request.count,21);
    assert.equal(request.preview.length,5);
    assert.deepEqual(objects,before);
    return choice;
  };
  await assert.rejects(old.sync({resolveConflicts:review(null)}),e=>e.needsDecision);
  assert.deepEqual(objects,before);
  assert.equal(old.values.size,21);
  assert.equal(old.shadows.size,0);
  assert.equal(old.pending,'');
  await old.sync({resolveConflicts:review('local')});
  assert.equal(decisions.length,2);
  assert.deepEqual(decisions[0],decisions[1]);
  await first.sync();
  for(const peer of [first,old]){
    assert.equal(peer.values.get('task/cloud')?.title,'Cloud');
    for(let i=0;i<21;i++)assert.equal(peer.values.get('task/old'+i)?.title,'Previous work '+i);
  }
});

test('OneDrive rejoins an identical local copy without a prompt or duplicate publication',async()=>{
  const objects=new Map(),first=await oneDrivePeer(objects);
  first.edit('task/cloud',makeTask('Cloud',{id:'cloud'}));await first.sync();
  const before=new Map(objects),copy=await oneDrivePeer(objects,structuredClone(first.values));
  await copy.sync({resolveConflicts:()=>assert.fail('identical tasks need no decision')});
  assert.deepEqual(copy.values,first.values);
  assert.deepEqual(objects,before);
  assert.deepEqual(copy.call('syncRead',{keys:[],names:[]}).dirty,[]);
});

test('Packed sync publishes independent text before files, then resumes after a server failure',async()=>{
  const cloud=await workspace(),sender=syncStore(),file=attach(sender);
  // Put the independent task beyond the first page of native dirty keys.
  for(let i=0;i<20;i++){
    const id=crypto.randomUUID();
    sender.edit('attachment/'+id,{...file,id,content:btoa('file '+i)});
  }
  sender.edit('task/note',makeTask('Read first',{id:'note'}));
  const interrupted={...cloud.drive,async create(name,...args){
    if(blobName.test(name))throw Error('Upload unavailable');
    return cloud.drive.create(name,...args);
  }};
  await assert.rejects(syncTasks({...packedSession({...cloud,drive:interrupted}),call:sender.call}),/Upload unavailable/);
  const reader=client(packedSession(cloud));
  await reader.sync();
  assert.equal(reader.values.get('task/note')?.title,'Read first');
  assert.equal(reader.values.get('task/bill')?.attachments?.length||0,0);
  await syncTasks({...packedSession(cloud),call:sender.call});
  await reader.sync();
  restored(reader,file);
  assert.equal(reader.records().filter(r=>r.kind==='attachment').length,21);
  assert.ok(names(cloud,blobName).length<21,'small frames shared physical objects');
});

test('A duplicated task survives removal of the original and newest-first restore of compound blobs',async()=>{
  const cloud=await workspace(),a=client(packedSession(cloud)),file=attach(a);
  await a.sync();
  const b=client(packedSession(cloud));
  await b.sync();
  const copy=duplicateTask(b.values.get('task/bill')),key='task/'+copy.id;
  b.edit(key,copy);
  a.edit('task/bill',{...a.values.get('task/bill'),attachments:[]});
  a.edit('attachment/'+file.id,null);
  await a.sync();await b.sync();
  const [id]=b.values.get(key).attachments;
  assert.ok(id&&id!==file.id);
  const fresh=client(packedSession({...cloud,drive:reverseDrive(cloud)}));
  await fresh.sync();
  restored(fresh,{...file,id},key);
  assert.deepEqual(fresh.values.get('task/bill')?.attachments,[]);
  assert.ok(!fresh.values.has('attachment/'+file.id));
});

test('Google Drive lost acknowledgment retries the durable pack without another metadata object',async()=>{
  const f=driveFixture(),writer=f.device(f.prefix,null,true);
  writer.edit(makeTask('First',{id:'a'}));await writer.sync();
  writer.edit(makeTask('Retry',{id:'b'}));f.faults.lost=true;
  await assert.rejects(writer.sync(),/Acknowledgment lost/);
  const pending=()=>writer.call('syncRead',{keys:[],names:[]}).pending;
  assert.ok(pending());
  const writes=f.writes.slice();
  await writer.sync();
  assert.equal(pending(),'');
  assert.deepEqual(f.writes,writes);
  const fresh=f.device(f.prefix,null,true);
  await fresh.sync();
  assert.equal(fresh.values.get('task/b')?.title,'Retry');
});

test('Google Drive accepts two identical copies of a packed blob under separate provider IDs',async()=>{
  const f=driveFixture(),sender=syncStore(),file=attach(sender);
  await f.device(f.prefix,null,true).sync({call:sender.call});
  const original=f.objects.find(o=>o.name.endsWith('.kblob'));
  assert.ok(original);
  const duplicate={...original,id:crypto.randomUUID()};
  f.objects.push(duplicate);f.events.push({file:duplicate});
  const fresh=f.device(f.prefix,null,true);
  await fresh.sync();
  restored(fresh,file);
});

async function applePeer(objects){
  let cursor=null;
  const drive=iCloudDrive(null,async(command,data)=>{
    if(command==='iCloudCursor'){
      if(data.token!==undefined)cursor=data.token;
      return cursor;
    }
    assert.equal(command,'iCloudTransfer');
    switch(data.action){
      case 'identity':return 'apple-fixture';
      case 'get':return objects.get(data.name)??null;
      case 'create':
        if(objects.has(data.name))return false;
        objects.set(data.name,data.body);return true;
      case 'page':{
        const start=Number(data.token),end=Math.min(start+2,objects.size);
        return {names:[...objects.keys()].slice(start,end),next:String(end),more:end<objects.size};
      }
      default:assert.fail('Unexpected iCloud operation');
    }
  });
  const session=await openFastCloud(drive,null,false,()=>true);
  drive.bind(session.workspace);
  return {peer:client(session),cursor:()=>cursor};
}
test('iCloud retries missing and truncated packed data without advancing the cursor or linking partial files',async()=>{
  const objects=new Map(),writer=await applePeer(objects),file=attach(writer.peer);
  await writer.peer.sync();
  const name=[...objects.keys()].find(n=>blobName.test(n)),body=objects.get(name);
  assert.ok(body);
  const {peer,cursor}=await applePeer(objects);
  for(const bad of [null,body.slice(0,-4)]){
    objects.set(name,bad);
    await assert.rejects(peer.sync());
    assert.equal(cursor(),null);
    assert.ok(!peer.values.has('attachment/'+file.id));
    assert.ok(!peer.values.get('task/bill')?.attachments?.length);
  }
  objects.set(name,body);
  await peer.sync();
  assert.equal(cursor(),String(objects.size));
  restored(peer,file);
});

test('Packed sync ignores other epochs and rejects a listed pack containing a different writer',async()=>{
  const cloud=await workspace(),writer=client(packedSession(cloud));
  writer.edit('task/a',makeTask('Valid',{id:'a'}));await writer.sync();
  const [name]=names(cloud,metadataName),body=cloud.files.get(name);
  assert.ok(name.startsWith('s-'+cloud.workspace+'-'+writer.actor+'-'));
  cloud.files.set(name.replace(cloud.workspace,crypto.randomUUID()),'foreign data');
  const logical='k3-'+crypto.randomUUID()+'-1.bin';
  cloud.files.set(name,await cloud.cipher.seal(name,{entries:[[logical,[{key:'task/a',fields:{title:'Invalid'}}]]],blobs:[]}));
  const reader=client(packedSession(cloud));
  await assert.rejects(reader.sync(),/damaged/);
  assert.equal(reader.values.size,0);
  assert.equal(reader.seen.size,0);
  cloud.files.set(name,body);
  await reader.sync();
  assert.equal(reader.values.get('task/a')?.title,'Valid');
});

test('Unchanged dirty rows accept native null and omitted idle receipts without creating extra packs',async()=>{
  const cloud=await workspace(),writer=client(packedSession(cloud));
  writer.edit('task/a',makeTask('Unchanged',{id:'a'}));await writer.sync();
  const before=names(cloud,metadataName);
  for(const omit of [false,true]){
    writer.edit('task/a',writer.values.get('task/a'));
    await writer.sync({call(command,data){
      if(command==='commit')assert.equal(typeof data.syncTxn.pending,'string');
      const result=writer.call(command,data);
      if(command==='syncRead'&&!result.pending){
        if(omit)delete result.pending;
        else result.pending=null;
      }
      return result;
    }});
    assert.deepEqual(writer.call('syncRead',{keys:[],names:[]}).dirty,[]);
    assert.deepEqual(names(cloud,metadataName),before);
  }
});

test('Retrying interrupted pack compaction preserves other authors and all covered changes',async()=>{
  const cloud=await workspace(),writer=client(packedSession(cloud)),other=client(packedSession(cloud));
  for(const id of ['seed','a','b','c']){
    writer.edit('task/'+id,makeTask(id,{id}));await writer.sync();
  }
  await other.sync();
  other.edit('task/peer',makeTask('peer',{id:'peer'}));await other.sync();
  const peerName=names(cloud,metadataName).find(n=>n.includes(other.actor)),peerBody=cloud.files.get(peerName);
  assert.ok(peerName.startsWith('d-'));
  let attempts=0;
  const drive={...cloud.drive,async removeBatch(name,etag){
    assert.ok(name.startsWith('d-'+cloud.workspace+'-'+writer.actor+'-'));
    assert.equal(etag,'"rev"');
    if(++attempts===2)throw Error('Interrupted retirement');
    return cloud.drive.removeBatch(name,etag);
  }};
  const compact=()=>compactSync({...packedSession({...cloud,drive}),call:writer.call},true);
  await assert.rejects(compact(),/Interrupted retirement/);
  // The replacement must cover every receipt. A valid snapshot ending at
  // the same logical clock but covering only the last delta is insufficient.
  const delta=names(cloud,/^d-/).findLast(n=>n.includes(writer.actor));
  const snapshot=delta.replace(/^d-/,'s-').replace(/\.klog$/,'.kpack');
  const complete=cloud.files.get(snapshot);
  assert.ok(complete);
  const last=await cloud.cipher.open(delta,cloud.files.get(delta));
  cloud.files.set(snapshot,await cloud.cipher.seal(snapshot,last));
  await assert.rejects(compact(),/damaged/);
  assert.equal(attempts,2);
  cloud.files.set(snapshot,complete);
  await compact();
  assert.equal(cloud.files.get(peerName),peerBody);
  assert.deepEqual(names(cloud,/^d-/),[peerName]);
  const reader=client(packedSession(cloud));
  await reader.sync();
  for(const id of ['seed','a','b','c','peer'])assert.equal(reader.values.get('task/'+id)?.title,id);
});
