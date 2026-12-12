import assert from 'node:assert/strict';

let receive,bridge;
globalThis.chrome={webview:{
  addEventListener(_,callback){receive=callback;},
  postMessage({id,command,data}){
    Promise.resolve().then(()=>bridge(command,data)).then(
      value=>receive({data:{id,ok:true,value}}),error=>receive({data:{id,ok:false,error:error.message}}));
  }
}};
const {driveFixture}=await import('./fixtures/drive.mjs');
const {makeTask}=await import('../app/model.js');
const {device,objects,writes,prefix,faults}=driveFixture();
const windows=device(),android=device(),id='appointment',key='task/'+id;
windows.edit(makeTask('Confirm appointment',{id,notes:'Original'}));
await windows.sync();await android.sync();
assert.equal(android.values.get(key).notes,'Original');
windows.setOffline(true);
windows.edit({...windows.values.get(key),notes:'Morning appointment'});
await assert.rejects(windows.sync(),/offline/);
android.edit({...android.values.get(key),completed:1771000000000});await android.sync();
assert.equal(android.values.get(key).notes,'Original');assert.equal(windows.values.get(key).completed,0);
windows.setOffline(false);faults.lost=true;await assert.rejects(windows.sync(),/Acknowledgment lost/);
faults.expire=true;await windows.sync();await android.sync();
for(const d of [windows,android]){
  assert.equal(d.values.get(key).notes,'Morning appointment');assert.equal(d.values.get(key).completed,1771000000000);
}
assert.equal(writes.length,new Set(writes).size);
assert.ok(objects.every(f=>!f.body.includes('appointment')));
const marker=objects.find(f=>f.name.endsWith('kritado-workspace-v2.bin'));
objects.push({...marker,id:crypto.randomUUID()});
await windows.sync(); // Identical marker copies are safe.
assert.equal(windows.values.get(key).notes,'Morning appointment');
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
faults.account='other-account';
await assert.rejects(windows.drive.resumeReset(ticket),/Google account/);
assert.deepEqual(objects,beforeReset);faults.account='tester';
faults.failRemove=chunk;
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
faults.beforeCreate=async()=>{while(!await replacement.drive.resumeReset(secondTicket)){}};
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
    case 'syncLinkInfo':return null;
    case 'googleDriveCommit':case 'googleDriveCancel':return true;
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
