// Local fixtures only. Run with node scripts/verify-sync-boundaries.mjs.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {setTimeout as wait} from 'node:timers/promises';

let reply;
let incoming=false,commitReached,commitReply,remainingRead,remainingReply,throttle=0;
let connection,failDisconnect=false;
const confirmed=new Set();
const transport=[];
globalThis.chrome={webview:{
  addEventListener(_,callback){reply=callback;},
  postMessage({id,command,data}){
    transport.push(command);
    let value;
    if(command==='googleDriveCapability')value=false;
    else if(command==='storageUpgrade')value={needed:false};
    else if(command==='syncLinkInfo')value=null;
    else if(command==='oneDriveRead')value=connection;
    else if(command==='oneDriveSave')connection=data.value;
    else if(command==='oneDriveSignIn')value={access_token:'fixture',expires_in:3600};
    else if(command==='oneDriveHttp'){
      const url=new URL(data.url);
      if(throttle)value={status:throttle,retryAfter:'45',body:''};
      else if(incoming&&url.pathname.endsWith('/children')){
        value={status:200,body:JSON.stringify({value:[firstPack,laterPack].map(({name})=>({name}))})};
      }else if(incoming&&url.pathname.endsWith('/'+firstPack.name+':/content')){
        value={status:200,body:firstPack.body};
      }else if(incoming&&url.pathname.endsWith('/'+laterPack.name+':/content')){
        remainingReply=()=>reply({data:{id,ok:true,value:{status:200,body:laterPack.body}}});
        remainingRead();return;
      }else{
        const body=url.pathname.endsWith('/children')?{value:[]}:url.pathname.endsWith(':/content')?marker:folder;
        value={status:200,body:JSON.stringify(body)};
      }
    }else if(command==='syncRead')value={actor,rev:0,clock:0,rows:data.keys.map(key=>({key,value:null})),dirty:[],seen:data.names.filter(n=>confirmed.has(n))};
    else if(command==='commit'){
      confirmed.add(data.syncTxn.seen);
      if(data.syncTxn.seen===name){commitReply=()=>reply({data:{id,ok:true}});commitReached();return;}
    }else if(command==='syncDisconnect'&&failDisconnect){
      failDisconnect=false;
      queueMicrotask(()=>reply({data:{id,ok:false,error:'Disk unavailable'}}));return;
    }else assert.equal(command,'syncDisconnect');
    queueMicrotask(()=>reply({data:{id,ok:true,value}}));
  }
}};
const {graphDrive,openFastCloud}=await import('../app/onedrive.js');
const {checkedAttachment,attachmentExport,uploadFile,downloadFile}=await import('../app/sync-files.js');
const {batchCipher,bytes64,decodeBatch,syncTasks}=await import('../app/sync.js');
const {oneDriveSettings}=await import('../app/sync-ui.js');
const {packedSession}=await import('../app/sync-pack.js');
const actor=crypto.randomUUID(),name='k3-'+actor+'-1.bin';
const marker={format:'kritado-sync-7',id:crypto.randomUUID(),key:Buffer.alloc(32,9).toString('base64')};
const folder={id:'a!9',parentReference:{driveId:'drive'},cTag:'fixture'};
connection=JSON.stringify({fullWorkspace:true,brokerAccount:'fixture',bound:{id:marker.id,protocol:7,
  folder:folder.parentReference.driveId+'/'+folder.id,keyHash:createHash('sha256').update(Buffer.from(marker.key,'base64')).digest('base64')}});
const cipher=await batchCipher(marker.key,marker.id);
const task={key:'task/one',fields:{notes:'Résumé 📘'}};

test('Batch envelopes are bound to their filename and use canonical encoding',async()=>{
  const envelope=await cipher.seal(name,[task]);
  assert.deepEqual(await cipher.open(name,envelope),[task]);
  await assert.rejects(cipher.open('k3-'+actor+'-2.bin',envelope));
  assert.throws(()=>bytes64('ZE=='));
});

test('Batch decoding rejects unknown fields and drops retired properties',()=>{
  for(const change of [
    {key:'task/one',fields:{unrecognized:'value'}},
    {key:'settings/preferences',fields:{reminderPrivacy:true}},
    {key:'task/constructor',fields:null},
    {key:'list/deadlines',fields:{name:'Reserved'}},
    {key:'journal/j:one',fields:{body:'notes'},bodyAt:0},
    {key:'journal/j:one',fields:{bookOnly:'true'}},
    {key:'task/one',fields:null,revive:true},
    {key:'attachment/one',fields:{file:{chars:4,parts:['misc.txt']}}}
  ])assert.throws(()=>decodeBatch(name,[change]));
  const changes=[{key:'task/two',fields:{steps:[{text:'Read',done:false,extra:true}]}}];
  const legacy=[{key:'journal/j:one',fields:{mood:3,place:'Home',favorite:true,trackers:[],tags:['garden']}}];
  const oldTasks=[{key:'task/one',fields:{grocery:'2',aisle:'A4',fields:[],notes:'Keep'}},
    {key:'list/one',fields:{grocery:true,favorite:true}}];
  decodeBatch(name,oldTasks);
  assert.deepEqual(oldTasks.map(c=>c.fields),[{notes:'Keep'},{favorite:true}]);
  decodeBatch(name,legacy);
  assert.deepEqual(legacy[0].fields,{tags:['garden']});
  assert.throws(()=>decodeBatch(name,[{key:'journal/j:one',fields:{mood:3,unknown:true}}]));
  decodeBatch(name,changes);
  assert.deepEqual(changes[0].fields.steps,[{text:'Read',done:false}]);
});
const key='asset',asset=(name,mime,bytes)=>({id:key,name,mime,content:Buffer.from(bytes).toString('base64')});

test('Attachment validation and export names preserve safe content',async()=>{
  assert.equal(checkedAttachment(asset('field.md','application/octet-stream','Café')).mime,'text/plain');
  assert.equal(checkedAttachment(asset('readme.txt','text/plain','Hello')).name,'readme.txt');
  for(const [name,mime,out] of [
    ['café.txt','text/plain','café.txt'],['archived.dat','application/octet-stream','kritado-attachment.bin'],
    ['bad-preview.png','image/png','kritado-attachment.bin'],['budget\u2066.txt','text/plain','kritado-attachment.bin']
  ]){
    const original=asset(name,mime,'Quarterly notes');
    assert.deepEqual(attachmentExport(original),{name:out,base64:original.content});
  }
  assert.throws(()=>attachmentExport({name:'old.dat',content:'incomplete'}),/encoding/);
  assert.equal(checkedAttachment(asset('sample.pdf','application/pdf','%PDF-1.7\n%%EOF')).mime,'application/pdf');
  for(const bad of [asset('demo.js','text/plain','hello'),asset('note.txt','text/plain',[0xc0,0xaf]),
    asset('note.txt','text/plain',[0]),asset('report.pdf','application/pdf','hello'),asset('CON.txt','text/plain','hi'),
    asset('photo.png','image/png','photo'),asset('wrong.png','text/markdown','hello')]){
    assert.throws(()=>checkedAttachment(bad));
    await assert.rejects(uploadFile(key,{call:async command=>{assert.equal(command,'asset');return bad;},
      drive:{create(){assert.fail('Unsupported file reached upload');}}}),{name:'Error',message:/unsupported attachment/});
  }
});
const validName='k3-'+actor+'-2.bin';

test('Invalid batches remain retryable while independent changes commit',async()=>{
  const savedNames=[];
  let rescan=false;
  await assert.rejects(syncTasks({workspace:marker.id,cipher,drive:{
    async *pages(){yield ['unrelated.txt',name,validName];},retryListing(){rescan=true;},
    async get(file){
      if(file===validName)return cipher.seal(file,[{key:'task/two',fields:{title:'Accepted task'}}]);
      assert.equal(file,name);return cipher.seal(name,[{key:'task/one',fields:{unknown:'v'}}]);
    }
  },call:async(command,data)=>{
    if(command==='commit'){
      savedNames.push(data.syncTxn.seen);assert.equal(data.upsert[0].value.title,'Accepted task');
    }
    return {dirty:[],rows:(data.keys||[]).map(key=>({key,value:null})),seen:[],clock:0,rev:0,actor};
  }}),/Could not verify/);
  assert.deepEqual(savedNames,[validName]);assert(rescan);
});

function reader(){
  const seen=new Set(), records=[];
  return {seen,records,async call(command,data){
    if(command==='commit'){seen.add(data.syncTxn.seen);records.push(...data.upsert);return;}
    if(command==='syncChunk')return null;
    assert.equal(command,'syncRead');
    return {dirty:[],pending:'',clock:0,rev:0,actor,seen:data.names.filter(n=>seen.has(n)),
      rows:data.keys.map(key=>({key,value:null}))};
  }};
}
const taskEnvelope=await cipher.seal(validName,[{key:'task/two',fields:{title:'Later task'}}]);
const packed=packedSession({workspace:marker.id,cipher,drive:{}}).drive;
const firstPack=await packed.prepare([[name,[{key:'task/one',fields:{title:'First task'}}]]],[],true);
const laterPack=await packed.prepare([[validName,[{key:'task/two',fields:{title:'Later task'}}]]],[],false);

test('Missing listed batches retry even when the folder tag is unchanged',async()=>{
  const recovered=reader();
  let listings=0,available=false;
  const recoveringDrive=graphDrive('',{access_token:'fixture',expires_in:3600},()=>{},async(_,d)=>{
    const path=new URL(d.url).pathname;
    if(path.endsWith('/children')){
      listings++;return {status:200,body:JSON.stringify({value:[{name:laterPack.name}]})};
    }
    if(path.endsWith(':/content'))return {status:available?200:404,body:available?laterPack.body:''};
    return {status:200,body:JSON.stringify(folder)};
  });
  recoveringDrive.usePacks?.();await recoveringDrive.identity();
  const recovery={...packedSession({workspace:marker.id,cipher,drive:recoveringDrive}),call:recovered.call};
  await assert.rejects(syncTasks(recovery),/Sync incomplete/);assert.equal(recovered.seen.size,0);
  assert.equal(listings,2,'Retry a missing listed batch once before reporting incomplete.');
  available=true;
  await syncTasks(recovery);await syncTasks(recovery);
  assert.equal(listings,3);assert.deepEqual([...recovered.seen],[validName]);
});

for(const [filename,textOnly,reason] of [['agenda.pdf',true,/refused/],['agenda.txt',false,/metadata is invalid/]])test('Invalid '+filename+' leaves independent tasks available',async()=>{
  const result=reader(),inspected=[],manifest={chars:4,parts:['file3-'+'0'.repeat(64)+'.bin']};
  const bad=await cipher.seal(name,[{key:'attachment/one',fields:{name:filename,mime:'application/pdf',file:manifest}}]);
  let retried=false;
  const isolation={workspace:marker.id,cipher,textOnly,call:result.call,drive:{
    async *pages(){yield [name,validName];},retryListing(){retried=true;},
    async get(n){inspected.push(n);return n===name?bad:taskEnvelope;}
  }};
  await assert.rejects(syncTasks(isolation),reason);
  assert.deepEqual(inspected,[name,validName]);
  assert.deepEqual([...result.seen],[validName]);assert.equal(result.records[0].value.title,'Later task');assert(retried);
});
const filename='file3-'+createHash('sha256').update('abc').digest('hex')+'.bin';

test('Missing chunks and quota failures leave affected attachments retryable',async()=>{
  const partial=reader();
  const attachmentEnvelope=await cipher.seal(name,[{key:'attachment/file',fields:{name:'agenda.txt',mime:'text/plain',file:{chars:4,parts:[filename]}}}]);
  const cloudFiles=new Map([[name,attachmentEnvelope],[validName,taskEnvelope]]);
  let retryCalls=0;
  const partialSync={workspace:marker.id,cipher,call:partial.call,drive:{
    async *pages(){yield [...cloudFiles.keys()];},get:async n=>cloudFiles.get(n)??null,retryListing(){retryCalls++;}
  }};
  await assert.rejects(syncTasks(partialSync),/chunk is missing/);
  assert.equal(retryCalls,1);assert.deepEqual([...partial.seen],[validName]);
  assert.deepEqual(partial.records.map(r=>r.kind),['task']);
  cloudFiles.set(filename,await cipher.seal(filename,'YWJj'));
  await syncTasks(partialSync);
  const limited=reader();
  const quotaTest={...partialSync,call:limited.call,commitRecords:txn=>{
    if(txn.upsert.some(row=>row.kind==='attachment'))throw Error('Workspace attachment storage is full.');
    return limited.call('commit',txn);
  }};
  await assert.rejects(syncTasks(quotaTest),/agenda.txt/);
  assert.ok(limited.seen.has(validName)&&!limited.seen.has(name));
  await syncTasks({...quotaTest,commitRecords:txn=>limited.call('commit',txn)});
  assert.ok(limited.seen.has(name));
  assert.deepEqual([...partial.seen],[validName,name]);
  assert.deepEqual(partial.records.at(-1).value,{id:'file',name:'agenda.txt',mime:'text/plain',content:'YWJj'});
});

test('Graph rejects unrelated pages, filenames and invalid workspace markers',async()=>{
  const sent=[];
  const drive=graphDrive('fixture',{access_token:'test',expires_in:3600},()=>{},async(_,data)=>{
    const url=new URL(data.url);sent.push(url.pathname);
    if(url.pathname.endsWith('/approot'))return {status:200,body:JSON.stringify(folder)};
    const page=sent.length===2?{value:[],'@odata.nextLink':'https://graph.microsoft.com/v1.0/drives/drive/items/a%219/children?p=2'}:
      {value:[],'@odata.nextLink':'https://graph.microsoft.com/v1.0/me/drive/items/different/children'};
    return {status:200,body:JSON.stringify(page)};
  });
  await drive.identity();
  await assert.rejects(async()=>{for await(const _ of drive.pages());},/Invalid OneDrive page/);
  assert.equal(sent.length,3);
  await assert.rejects(drive.create('arbitrary.txt','value'),/Invalid OneDrive filename/);
  await assert.rejects(openFastCloud({identity:async()=> 'drive/folder',get:async()=>JSON.stringify({...marker,key:'broken'})}),/Invalid OneDrive workspace/);
});

function textWorkspace(){
  const remote=new Map();
  const strictFolder={identity:async()=>'fixture/strict',get:async n=>remote.get(n)??null,
    async *pages(){yield [...remote.keys()];},create:async(n,body)=>{assert(!remote.has(n));remote.set(n,body);}};
  return {strictFolder,remote};
}

test('Only an explicit reseed opens a new generation beside a legacy workspace',async()=>{
  const {strictFolder,remote}=textWorkspace(),markerName='kritado-workspace-v2.bin';
  const legacy=JSON.stringify({...marker,format:'kritado-sync-text-5'});
  remote.set(markerName,legacy);
  await assert.rejects(openFastCloud(strictFolder,null,true),/cancelled/);
  assert.equal(remote.size,1);
  const current=await openFastCloud(strictFolder,null,true,({legacy})=>legacy);
  assert.equal(current.bound.protocol,7);
  assert.equal(current.bound.textOnly,true);
  assert.equal(remote.get(markerName),legacy);
  assert.equal(remote.size,2);
  await assert.rejects(openFastCloud(strictFolder,{...current.bound,textOnly:false}),/policy changed/);
  assert.deepEqual((await openFastCloud(strictFolder,current.bound)).bound,current.bound);
});

test('Text-only sync preserves UTF-8 and enforces media policy and recovery keys on reconnect',async()=>{
  const {strictFolder,remote}=textWorkspace(),markerName='kritado-workspace-v3.bin';
  const first=await openFastCloud(strictFolder,null,true,()=>true),second=await openFastCloud(strictFolder);
  const header=JSON.parse(remote.get(markerName));
  const context={...first,onProgress(){},call:async cmd=>cmd==='asset'?asset('sample.pdf','application/pdf','%PDF-1.7\n%%EOF'):null};
  await assert.rejects(uploadFile(key,context),/unsupported attachment/);
  assert.equal(remote.size,1);
  const parts=first.drive.parts(async()=>null);
  const textManifest=await uploadFile(key,{...context,parts,call:async cmd=>cmd==='asset'?asset('entry.md','text/plain','Café ☕'):null});
  await parts.flush();await parts.drain();
  await first.drive.publish(await first.drive.prepare([[name,[{key:'attachment/'+key,fields:textManifest}]]],parts.blobs,true));
  const received=await downloadFile(key,textManifest,{...context,...second,call:async()=>null});
  assert.equal(Buffer.from(received.content,'base64').toString(),'Café ☕');
  await assert.rejects(downloadFile(key,{...textManifest,name:'doc.pdf',mime:'application/pdf'},{...context,drive:{get(){assert.fail('Received binary content in text-only workspace');}}}),/refused/);

  // Reopening without a key hash must verify authenticated metadata first.
  remote.set(markerName,JSON.stringify({...header,format:'kritado-sync-7'}));
  await assert.rejects(openFastCloud(strictFolder,second.bound),/policy changed/);
  await assert.rejects(openFastCloud(strictFolder,null,true),/workspace allows media/);
  const replacement={...header,key:Buffer.alloc(32,7).toString('base64')};
  remote.set(markerName,JSON.stringify(replacement));
  await assert.rejects(openFastCloud(strictFolder,second.bound),/recovery key/);
  const legacyBound={...second.bound};delete legacyBound.keyHash;
  await assert.rejects(openFastCloud(strictFolder,legacyBound),/recovery key/);
  await assert.rejects(openFastCloud(strictFolder),/recovery key/);
  remote.set(markerName,JSON.stringify(header));
  assert.deepEqual((await openFastCloud(strictFolder,legacyBound)).bound,second.bound);
  const delta=i=>'d-'+header.id+'-'+actor+'-'+i+'.klog';
  const restoringFolder={...strictFolder,async *pages(){yield [delta(1),...remote.keys()];},
    get:n=>n===delta(1)?'damaged':strictFolder.get(n)};
  assert.deepEqual((await openFastCloud(restoringFolder)).bound,second.bound);
  const vanished={...strictFolder,async *pages(){yield [delta(1)];}};
  await assert.rejects(openFastCloud(vanished),/files changed/);
  let verificationReads=0;
  const unavailable={...strictFolder,
    async *pages(){yield Array.from({length:24},(_,i)=>delta(i+1));},
    async get(n){if(n===markerName)return remote.get(n);verificationReads++;return null;}
  };
  await assert.rejects(openFastCloud(unavailable),/download limit/);
  assert.equal(verificationReads,16);
});

test('Sync scheduling, editing during incoming commits and interrupted disconnect',async t=>{
  const wall=Date.now;
  const globals=['localStorage','document','navigator','addEventListener','confirm','setTimeout','clearTimeout'];
  const descriptors=globals.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]);
  t.after(()=>{
    Date.now=wall;
    for(const [key,descriptor] of descriptors){
      if(descriptor)Object.defineProperty(globalThis,key,descriptor);
      else delete globalThis[key];
    }
  });
  const store=new Map(),listeners=new EventTarget();
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{onLine:true}});
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)
  }});
  store.set('kritado.sync.cadence','manual');
  const form={},status={};
  globalThis.document=Object.assign(new EventTarget(),{hidden:false,
    querySelector:id=>id==='#onedrive-cadence'?form:id==='#onedrive-status'?status:null});
  globalThis.addEventListener=listeners.addEventListener.bind(listeners);
  const jobs=new Map();
  let clock=2*86400000,sequence=0;
  Date.now=()=>clock;
  globalThis.setTimeout=(fn,ms)=>{jobs.set(++sequence,{at:clock+ms,fn});return sequence;};
  globalThis.clearTimeout=id=>jobs.delete(id);
  const change=value=>form.onchange({target:{value}});
  const delays=()=>[...jobs.values()].map(j=>j.at-clock);
  async function advance(ms,expectedDelay){
    clock+=ms;
    const ready=[...jobs].filter(([,job])=>job.at<=clock);
    for(const [id,job] of ready){jobs.delete(id);job.fn();}
    // Wait for sync to reschedule after WebCrypto completes, independent of machine speed.
    const deadline=performance.now()+5000;
    while(!delays().includes(expectedDelay)&&performance.now()<deadline)await wait(1);
    assert.deepEqual(delays(),[expectedDelay]);
  }
  const visibleRows=[];
  const panel=oneDriveSettings({dialog(){},header(){return '';},escape:s=>s,canApply:()=>true,onApplied:(rows,drop)=>{
    assert.deepEqual(drop,[]);visibleRows.push(...rows.map(r=>r.value.title));
  }});
  await panel.action('sync-open');assert.equal(jobs.size,0);
  panel.schedule();listeners.dispatchEvent(new Event('focus'));assert.equal(jobs.size,0);
  await panel.action('sync-now');assert.match(status.textContent,/Synced/);assert.equal(jobs.size,0);
  change('automatic');assert.equal(store.get('kritado.sync.cadence'),'automatic');
  await advance(0,2000);
  panel.schedule();clock+=50;panel.schedule();assert.deepEqual(delays(),[150]);
  await advance(150,2000);
  panel.schedule(true);assert.deepEqual(delays(),[500]);
  await advance(500,2000);
  await advance(30000,5000);
  await advance(90000,15000);
  document.hidden=true;document.dispatchEvent(new Event('visibilitychange'));panel.schedule();assert.equal(jobs.size,0);
  document.hidden=false;document.dispatchEvent(new Event('visibilitychange'));await advance(0,2000);
  navigator.onLine=false;listeners.dispatchEvent(new Event('offline'));panel.schedule();assert.equal(jobs.size,0);
  navigator.onLine=true;listeners.dispatchEvent(new Event('online'));await advance(0,2000);
  for(const statusCode of [429,503]){
    throttle=statusCode;
    await advance(delays()[0],45000);
    panel.schedule();listeners.dispatchEvent(new Event('focus'));assert.deepEqual(delays(),[45000]);
    const beforeRetry=transport.length;
    await panel.action('sync-now');assert.equal(transport.length,beforeRetry);
    throttle=0;
    await advance(45000,5000);
  }
  change('minute');await advance(0,60000);
  change('five');await advance(0,300000);
  change('manual');assert.equal(jobs.size,0);assert(transport.includes('oneDriveHttp'));
  incoming=true;folder.cTag='added';
  const writing=new Promise(resolve=>{commitReached=resolve;});
  const waitingForNetwork=new Promise(resolve=>{remainingRead=resolve;});
  const syncing=panel.action('sync-now');
  await writing;
  let editorOpened=false;
  const editor=panel.afterCommit(()=>{assert.deepEqual(visibleRows,['First task']);editorOpened=true;});
  assert.equal(editorOpened,false);commitReply();
  await editor;await waitingForNetwork;
  assert.equal(editorOpened,true);
  assert.equal(panel.afterCommit(()=>visibleRows.length),1);
  remainingReply();await syncing;
  assert.deepEqual(visibleRows,['First task','Later task']);assert.equal(jobs.size,0);
  globalThis.confirm=()=>true;
  failDisconnect=true;
  await panel.action('sync-disconnect');
  assert.deepEqual(JSON.parse(connection),{disconnecting:true});
  assert.match(status.textContent,/Finish disconnecting/);
  const before=transport.length;
  await panel.action('sync-connect');assert.equal(transport.length,before);
  const restarted=oneDriveSettings({dialog(){},header(){return '';},escape:s=>s,canApply:()=>true,onApplied(){assert.fail();}});
  await restarted.action('sync-open');
  assert.deepEqual(transport.slice(before),['googleDriveCapability','storageUpgrade','oneDriveRead','syncDisconnect','oneDriveSave']);
  assert.equal(connection,'');assert.equal(jobs.size,0);assert.equal(status.textContent,'Sync is off.');
});
