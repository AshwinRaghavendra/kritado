// Local fixtures only. Run with node scripts/verify-sync-boundaries.mjs.
import assert from 'node:assert/strict';

let reply;
const transport=[];
globalThis.chrome={webview:{
  addEventListener(_,callback){reply=callback;},
  postMessage({id,command,data}){
    transport.push(command);
    let value;
    if(command==='oneDriveRead')value=JSON.stringify({fullWorkspace:true,brokerAccount:'fixture'});
    else if(command==='oneDriveSignIn')value={access_token:'fixture',expires_in:3600};
    else if(command==='oneDriveHttp'){
      const url=new URL(data.url);
      const body=url.pathname.endsWith('/children')?{value:[]}:url.pathname.endsWith(':/content')?marker:folder;
      value={status:200,body:JSON.stringify(body)};
    }else if(command==='syncRead')value={actor,rev:0,clock:0,rows:[],dirty:[],seen:[]};
    else assert.equal(command,'oneDriveSave');
    queueMicrotask(()=>reply({data:{id,ok:true,value}}));
  }
}};
const {graphDrive,openCloud}=await import('../app/onedrive.js');
const {checkedAttachment,uploadFile,downloadFile}=await import('../app/sync-files.js');
const {batchCipher,bytes64,decodeBatch,syncTasks}=await import('../app/sync.js');
const {oneDriveSettings}=await import('../app/sync-ui.js');
const actor=crypto.randomUUID(),name='k3-'+actor+'-1.bin';
const marker={format:'kritado-sync-2',id:crypto.randomUUID(),key:Buffer.alloc(32,9).toString('base64')};
const folder={id:'a!9',parentReference:{driveId:'drive'},cTag:'fixture'};
const cipher=await batchCipher(marker.key,marker.id);
const task={key:'task/one',fields:{notes:'Résumé 📘'}};
const envelope=await cipher.seal(name,[task]);
assert.deepEqual(await cipher.open(name,envelope),[task]);
await assert.rejects(cipher.open('k3-'+actor+'-2.bin',envelope));
assert.throws(()=>bytes64('ZE=='));
for(const change of [
  {key:'task/one',fields:{unrecognized:'value'}},
  {key:'settings/preferences',fields:{reminderPrivacy:true}},
  {key:'task/constructor',fields:null},
  {key:'journal/j:one',fields:{body:'notes'},bodyAt:0},
  {key:'task/one',fields:null,revive:true},
  {key:'attachment/one',fields:{file:{chars:4,parts:['misc.txt']}}}
])assert.throws(()=>decodeBatch(name,[change]));
const changes=[{key:'task/two',fields:{steps:[{text:'Read',done:false,extra:true}]}}];
decodeBatch(name,changes);
assert.deepEqual(changes[0].fields.steps,[{text:'Read',done:false}]);
const key='asset',asset=(name,mime,bytes)=>({id:key,name,mime,content:Buffer.from(bytes).toString('base64')});
assert.equal(checkedAttachment(asset('field.md','application/octet-stream','Café')).mime,'text/plain');
assert.equal(checkedAttachment(asset('readme.txt','text/plain','Hello')).name,'readme.txt');
assert.equal(checkedAttachment(asset('sample.pdf','application/pdf','%PDF-1.7\n%%EOF')).mime,'application/pdf');
for(const bad of [asset('demo.js','text/plain','hello'),asset('note.txt','text/plain',[0xc0,0xaf]),
  asset('note.txt','text/plain',[0]),asset('report.pdf','application/pdf','hello'),asset('CON.txt','text/plain','hi'),
  asset('photo.png','image/png','photo'),asset('wrong.png','text/markdown','hello')]){
  assert.throws(()=>checkedAttachment(bad));
  await assert.rejects(uploadFile(key,{call:async command=>{assert.equal(command,'asset');return bad;},
    drive:{create(){assert.fail('Unsupported file reached upload');}}}),{name:'Error',message:/unsupported attachment/});
}
const validName='k3-'+actor+'-2.bin',savedNames=[];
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

// A listed batch may briefly return 404 even though the folder tag stays unchanged.
// A rejected attachment must remain unseen while independent tasks continue to apply.
function reader(){
  const seen=new Set(), records=[];
  return {seen,records,async call(command,data){
    if(command==='commit'){seen.add(data.syncTxn.seen);records.push(...data.upsert);return;}
    assert.equal(command,'syncRead');
    return {dirty:[],pending:'',clock:0,rev:0,actor,seen:data.names.filter(n=>seen.has(n)),
      rows:data.keys.map(key=>({key,value:null}))};
  }};
}
const recovered=reader(), taskEnvelope=await cipher.seal(validName,[{key:'task/two',fields:{title:'Later task'}}]);
let listings=0,available=false;
const recoveringDrive=graphDrive('',{access_token:'fixture',expires_in:3600},()=>{},async(_,d)=>{
  const path=new URL(d.url).pathname;
  if(path.endsWith('/children')){
    listings++;return {status:200,body:JSON.stringify({value:[{name:validName}]})};
  }
  if(path.endsWith(':/content'))return {status:available?200:404,body:available?taskEnvelope:''};
  return {status:200,body:JSON.stringify(folder)};
});
await recoveringDrive.identity();
const recovery={workspace:marker.id,cipher,drive:recoveringDrive,call:recovered.call};
await syncTasks(recovery);assert.equal(recovered.seen.size,0);
available=true;
await syncTasks(recovery);await syncTasks(recovery);
assert.equal(listings,2);assert.deepEqual([...recovered.seen],[validName]);

for(const [filename,textOnly,reason] of [['agenda.pdf',true,/refused/],['agenda.txt',false,/metadata is invalid/]]){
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
}
let sent=[];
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
await assert.rejects(openCloud({identity:async()=> 'drive/folder',get:async()=>JSON.stringify({...marker,key:'broken'})}),/Invalid OneDrive workspace/);

const remote=new Map();
const strictFolder={identity:async()=>'fixture/strict',get:async n=>remote.get(n)??null,
  async *pages(){yield [...remote.keys()];},create:async(n,body)=>{assert(!remote.has(n));remote.set(n,body);}};
const first=await openCloud(strictFolder,null,true),second=await openCloud(strictFolder);
assert(first.textOnly&&second.bound.textOnly);
const markerName='kritado-workspace-v2.bin',header=JSON.parse(remote.get(markerName));
assert.equal(header.format,'kritado-sync-text-1');
const context={...first,onProgress(){},call:async cmd=>cmd==='asset'?asset('sample.pdf','application/pdf','%PDF-1.7\n%%EOF'):null};
await assert.rejects(uploadFile(key,context),/unsupported attachment/);
assert.equal(remote.size,1);
const textManifest=await uploadFile(key,{...context,call:async cmd=>cmd==='asset'?asset('entry.md','text/plain','Café ☕'):null});
const received=await downloadFile(key,textManifest,{...context,...second,call:async()=>null});
assert.equal(Buffer.from(received.content,'base64').toString(),'Café ☕');
await assert.rejects(downloadFile(key,{...textManifest,name:'doc.pdf',mime:'application/pdf'},{...context,drive:{get(){assert.fail('Received binary content in text-only workspace');}}}),/refused/);
remote.set(markerName,JSON.stringify({...header,format:'kritado-sync-2'}));
await assert.rejects(openCloud(strictFolder,second.bound),/policy changed/);
await assert.rejects(openCloud(strictFolder,null,true),/workspace allows media/);

// Exercise the settings form, native RPC adapter and timers together with a controlled clock.
const store=new Map(),listeners=new EventTarget();
globalThis.localStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
store.set('kritado.sync.cadence','manual');
const form={},status={};
globalThis.document=Object.assign(new EventTarget(),{hidden:false,
  querySelector:id=>id==='#onedrive-cadence'?form:id==='#onedrive-status'?status:null});
globalThis.addEventListener=listeners.addEventListener.bind(listeners);
const jobs=new Map(),wall=Date.now;
const originalTimer=globalThis.setTimeout,originalClear=globalThis.clearTimeout;
let clock=2*86400000,sequence=0;
Date.now=()=>clock;
globalThis.setTimeout=(fn,ms)=>{jobs.set(++sequence,{at:clock+ms,fn});return sequence;};
globalThis.clearTimeout=id=>jobs.delete(id);
const change=value=>form.onchange({target:{value}});
async function advance(ms){
  clock+=ms;
  const ready=[...jobs].filter(([,job])=>job.at<=clock);
  for(const [id,job] of ready){jobs.delete(id);job.fn();}
  // WebCrypto completions arrive as native callbacks.
  for(let i=0;i<100;i++)await new Promise(resolve=>setImmediate(resolve));
}
try{
  const panel=oneDriveSettings({dialog(){},header(){return '';},escape:s=>s,canApply:()=>true,reload:async()=>{}});
  await panel.action('sync-open');assert.equal(jobs.size,0);
  panel.schedule();listeners.dispatchEvent(new Event('focus'));assert.equal(jobs.size,0);
  await panel.action('sync-now');assert.match(status.textContent,/Synced/);assert.equal(jobs.size,0);
  change('automatic');assert.equal(store.get('kritado.sync.cadence'),'automatic');
  await advance(0);assert.deepEqual([...jobs.values()].map(j=>j.at-clock),[15000]);
  panel.schedule();clock+=500;panel.schedule();assert.deepEqual([...jobs.values()].map(j=>j.at-clock),[1000]);
  await advance(1000);assert.deepEqual([...jobs.values()].map(j=>j.at-clock),[15000]);
  document.hidden=true;document.dispatchEvent(new Event('visibilitychange'));panel.schedule();assert.equal(jobs.size,0);
  document.hidden=false;document.dispatchEvent(new Event('visibilitychange'));await advance(0);
  change('minute');await advance(0);assert.deepEqual([...jobs.values()].map(j=>j.at-clock),[60000]);
  change('five');await advance(0);assert.deepEqual([...jobs.values()].map(j=>j.at-clock),[300000]);
  change('manual');assert.equal(jobs.size,0);assert(transport.includes('oneDriveHttp'));
}finally{
  Date.now=wall;globalThis.setTimeout=originalTimer;globalThis.clearTimeout=originalClear;
}
console.log('Sync checks passed for file admission, field schemas, authenticated envelopes, Graph pagination and all four foreground schedules.');
