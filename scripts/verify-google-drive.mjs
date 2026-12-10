import assert from 'node:assert/strict';
import {googleDrive} from '../app/google-drive.js';
let receive,bridge;
globalThis.chrome={webview:{
  addEventListener(_,callback){receive=callback;},
  postMessage({id,command,data}){
    Promise.resolve().then(()=>bridge(command,data)).then(
      value=>receive({data:{id,ok:true,value}}),error=>receive({data:{id,ok:false,error:error.message}}));
  }
}};
const {openCloud}=await import('../app/onedrive.js');
const {syncTasks,compactSync}=await import('../app/sync.js');
const {makeTask}=await import('../app/model.js');
const objects=[],events=[],writes=[],prefix='qa-'+crypto.randomUUID()+'-';
let lost=false,expire=false,account='tester',failRemove='',beforeCreate=null;
function device(namespace=prefix){
  const reservations=new Map(),actor=crypto.randomUUID(),seen=new Set(),values=new Map(),shadows=new Map(),dirty=new Set();
  let pending='',clock=0,offline=false;
  const service=async(command,d)=>{
    assert.equal(command,'googleDriveRequest');
    if(offline)throw Error('offline');
    const result=(value,status=200)=>({status,body:JSON.stringify(value)});
    switch(d.op){
      case 'identity':return result({user:{permissionId:account}});
      case 'reserve':return result({ids:[crypto.randomUUID()]});
      case 'list':{
        const matches=objects.filter(f=>!d.name||d.name===f.name),start=Number(d.token)||0,end=start+4;
        return result({files:matches.slice(start,end),nextPageToken:end<matches.length?String(end):undefined});
      }
      case 'read':{
        const file=objects.find(f=>f.id===d.id);
        return file?{status:200,body:file.body}:result({},404);
      }
      case 'remove':{
        if(d.name===failRemove){failRemove='';throw Error('Interrupted deletion');}
        const index=objects.findIndex(f=>f.id===d.id);
        if(index<0)return result({},404);
        assert.equal(objects[index].name,d.name);
        objects.splice(index,1);events.push({removed:true});
        return result(null,204);
      }
      case 'start':return result({startPageToken:String(events.length)});
      case 'changes':
        if(expire){expire=false;return result({},410);}
        return result({changes:events.slice(Number(d.token)),newStartPageToken:String(events.length)});
      case 'create':
        assert.ok(d.name.startsWith(namespace));assert.ok(!objects.some(f=>f.id===d.id));
        if(beforeCreate){const hook=beforeCreate;beforeCreate=null;await hook();}
        objects.push({name:d.name,id:d.id,body:d.body});events.push({file:objects.at(-1)});writes.push(d.name);
        if(lost){lost=false;throw Error('Acknowledgment lost');}
        return result({id:d.id},201);
      default:throw Error('Unexpected Drive operation');
    }
  };
  const drive=googleDrive(service,namespace,{getItem:k=>reservations.get(k),setItem:(k,v)=>reservations.set(k,v),removeItem:k=>reservations.delete(k)});
  const call=async(cmd,d)=>{
    if(cmd==='load')return [...values.values()].map(value=>({kind:'task',value}));
    if(cmd==='syncRead')return {actor,clock,rev:0,pending,dirty:[...dirty],seen:d.names.filter(n=>seen.has(n)),rows:[...new Set([...d.keys,...dirty])].map(key=>({key,value:values.get(key),shadow:shadows.get(key)}))};
    assert.equal(cmd,'commit');const t=d.syncTxn;clock=t.clock;pending=t.pending;if(t.seen)seen.add(t.seen);
    for(const r of t.shadows){shadows.set(r.key,r.shadow);dirty.delete(r.key);}
    for(const r of d.upsert)values.set(r.kind+'/'+r.value.id,r.value);
  };
  let cloud;
  return {drive,values,service,call,get bound(){return cloud.bound;},
    async sync(){cloud??=await openCloud(drive);await syncTasks({...cloud,call});},
    clean(){return compactSync({...cloud,call},Infinity,true);},
    edit(t){values.set('task/'+t.id,t);dirty.add('task/'+t.id);},setOffline(value){offline=value;}};
}
const windows=device(),android=device(),id='appointment',key='task/'+id;
windows.edit(makeTask('Confirm appointment',{id,notes:'Original'}));
await windows.sync();await android.sync();
assert.equal(android.values.get(key).notes,'Original');
windows.setOffline(true);
windows.edit({...windows.values.get(key),notes:'Morning appointment'});
await assert.rejects(windows.sync(),/offline/);
android.edit({...android.values.get(key),completed:1771000000000});await android.sync();
assert.equal(android.values.get(key).notes,'Original');assert.equal(windows.values.get(key).completed,0);
windows.setOffline(false);lost=true;await assert.rejects(windows.sync(),/Acknowledgment lost/);
expire=true;await windows.sync();await android.sync();
for(const d of [windows,android]){
  assert.equal(d.values.get(key).notes,'Morning appointment');assert.equal(d.values.get(key).completed,1771000000000);
}
assert.equal(writes.length,new Set(writes).size);
assert.ok(objects.every(f=>!f.body.includes('appointment')));
const marker=objects.find(f=>f.name.endsWith('kritado-workspace-v2.bin'));
objects.push({...marker,id:crypto.randomUUID()});
await assert.rejects(windows.sync(),/Conflicting Google Drive files/);
objects.pop();

// Keep an offline replica behind while the writer supersedes and prunes batches.
android.setOffline(true);
for(let i=1;i<=6;i++){
  windows.edit({...windows.values.get(key),notes:'Revision '+i});
  await windows.sync();
}
android.edit({...android.values.get(key),priority:true});
assert((await windows.clean()).removed>=4);
const restored=device();await restored.sync();
assert.equal(restored.values.get(key).notes,'Revision 6');
assert.equal(restored.values.get(key).completed,1771000000000);
android.setOffline(false);await android.sync();await windows.sync();await restored.sync();
assert.deepEqual(android.values.get(key),windows.values.get(key));
assert.deepEqual(restored.values.get(key),windows.values.get(key));
assert.equal(windows.values.get(key).priority,true);

const ticket=await windows.drive.prepareReset(windows.bound);
const stem=prefix+'g-'+ticket.generation+'-';
const chunk=stem+'file3-'+'a'.repeat(64)+'.bin';
const others=['qa-'+crypto.randomUUID()+'-g-'+ticket.generation+'-'+chunk.slice(stem.length),
  prefix+'g-'+crypto.randomUUID()+'-'+chunk.slice(stem.length),stem+'unrelated.txt'];
const extraChunks=Array.from({length:102},(_,i)=>stem+'file3-'+i.toString(16).padStart(64,'0')+'.bin');
for(const name of [chunk,...extraChunks,...others])objects.push({name,id:crypto.randomUUID(),body:'opaque'});
const beforeReset=structuredClone(objects);
account='other-account';
await assert.rejects(windows.drive.resumeReset(ticket),/Google account/);
assert.deepEqual(objects,beforeReset);account='tester';
failRemove=chunk;
await assert.rejects(windows.drive.resumeReset(ticket),/Interrupted deletion/);
assert(!objects.some(f=>f.id===ticket.markerId));
assert.equal(windows.values.get(key).notes,'Revision 6');
android.edit({...android.values.get(key),notes:'Keep offline edit'});
await assert.rejects(android.sync(),/workspace changed or was cleared/);
assert.equal(android.values.get(key).notes,'Keep offline edit');

assert.equal(await windows.drive.resumeReset(ticket),false);
assert(objects.some(f=>f.name.startsWith(stem)&&f.name.endsWith('.bin')));
while(!await windows.drive.resumeReset(ticket)){}
assert.deepEqual(objects.map(f=>f.name),others);
// A replacement workspace may exist by the time yesterday's reset is retried.
const unrelatedGeneration=objects.splice(1,1)[0];
const replacement=device();replacement.edit(makeTask('New workspace',{id:'new'}));await replacement.sync();
objects.push(unrelatedGeneration);
const afterReset=structuredClone(objects);
assert(await windows.drive.resumeReset(ticket));
assert.deepEqual(objects,afterReset);
await assert.rejects(android.sync(),/workspace changed or was cleared/);
assert.deepEqual(objects,afterReset);

// A writer already past its preflight when the marker disappears cleans up its own late upload.
const secondTicket=await replacement.drive.prepareReset(replacement.bound);
const racing=device();await racing.sync();
racing.edit({...racing.values.get('task/new'),notes:'Unsynced locally'});
beforeCreate=async()=>{while(!await replacement.drive.resumeReset(secondTicket)){}};
await assert.rejects(racing.sync(),/reset while this device was uploading/);
assert.equal(racing.values.get('task/new').notes,'Unsynced locally');
assert.deepEqual(objects.map(f=>f.name).sort(),others.slice().sort());
console.log('Verified Google Drive offline merge, idempotent upload, compaction, restore, isolated reset and stale writers.');

// Drive the Settings actions through the native request/reply boundary, including restart.
const local=device('');
const node=new EventTarget(),dataStore=new Map([['kritado.sync.cadence','manual']]),status={},cadence={};
globalThis.addEventListener=node.addEventListener.bind(node);
globalThis.localStorage={getItem:k=>dataStore.get(k)??null,setItem:(k,v)=>dataStore.set(k,v),removeItem:k=>dataStore.delete(k)};
globalThis.document=Object.assign(new EventTarget(),{hidden:false,querySelector:s=>s.includes('[open]')?{}:
  s==='#onedrive-status'?status:s==='#onedrive-cadence'?cadence:null});
let saved='',approved=true,afterBackup=null,html='',unlinkCount=0,cleared=0,interrupt=false;
globalThis.confirm=()=>approved;
bridge=async(cmd,d)=>{
  switch(cmd){
    case 'googleDriveCapability':case 'googleDriveAuthorize':return true;
    case 'oneDriveRead':return saved;
    case 'oneDriveSave':saved=d.value;return true;
    case 'workspaceRows':return [...local.values.values()].map(value=>['task',JSON.stringify(value)]);
    case 'googleDriveRequest':
      if(interrupt&&d.op==='remove'&&d.name.startsWith('g-')){
        interrupt=false;throw Error('Offline during reset');
      }
      return local.service(cmd,d);
    case 'googleDriveDisconnect':cleared++;return true;
    case 'syncDisconnect':unlinkCount++;return true;
    default:return local.call(cmd,d);
  }
};
const {oneDriveSettings}=await import('../app/sync-ui.js');
const settings=()=>oneDriveSettings({dialog:markup=>{html=markup;},header:()=>'',escape:s=>s,canApply:()=>true,
  onApplied(){},saveBeforeReset:action=>{afterBackup=action;}});
let panel=settings();await panel.action('sync-open');
assert.match(html,/Connect Google Drive/);
approved=false;await panel.action('sync-google');assert.equal(saved,'');
approved=true;local.edit(makeTask('Stay on this device',{id:'local'}));
await panel.action('sync-google');assert.equal(JSON.parse(saved).provider,'google');
const cloudBefore=structuredClone(objects);
await panel.action('sync-google-reset-resume');assert.deepEqual(objects,cloudBefore);
await panel.action('sync-google-reset');assert.deepEqual(objects,cloudBefore);
approved=false;await afterBackup();assert.deepEqual(objects,cloudBefore);
assert(!JSON.parse(saved).reset);
approved=true;interrupt=true;await panel.action('sync-google-reset');await afterBackup();
assert(JSON.parse(saved).reset);assert.match(status.textContent,/Offline during reset/);
panel=settings();await panel.action('sync-open');assert.match(html,/Resume clearing Google Drive/);
const interrupted=structuredClone(objects);
await panel.action('sync-now');assert.deepEqual(objects,interrupted);
await panel.action('sync-google-reset-resume');
assert.equal(saved,'');assert.equal(unlinkCount,1);assert.equal(cleared,1);
assert.equal(local.values.get('task/local').title,'Stay on this device');
assert.deepEqual(objects.map(f=>f.name).sort(),others.slice().sort());
console.log('Verified Settings requires a saved backup and confirmation, and recovers an interrupted reset after restart.');
