import assert from 'node:assert/strict';
import test from 'node:test';

// Exercise the UI through the same request / reply protocol as a Windows host.
// Recreating the panel loses all JS state except the native and local stores.
let receive,host;
globalThis.chrome={webview:{
  addEventListener(_,fn){receive=fn;},
  postMessage({id,command,data}){
    host(command,data).then(value=>receive({data:{id,value,ok:true}}),
      error=>receive({data:{id,ok:false,error:error.message}}));
  }
}};
const {driveFixture}=await import('./fixtures/drive.mjs');
const {oneDriveSettings}=await import('../app/sync-ui.js');
const {makeTask}=await import('../app/model.js');

function fixture(){
  const {device,objects,faults}=driveFixture(),local=device('');
  const store=new Map([['kritado.sync.cadence','manual']]);
  const status={},target=new EventTarget(),attention={hidden:true},privacy={},preview={};
  globalThis.localStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
  globalThis.addEventListener=target.addEventListener.bind(target);
  globalThis.document=Object.assign(new EventTarget(),{hidden:false,querySelector:s=>s.includes('[open]')?{}:
    s==='#sync-attention'?attention:s==='#sync-privacy-help span'?preview:
    s==='#sync-privacy'&&state.html.includes('id="sync-privacy"')?privacy:
    s==='#onedrive-status'?status:s==='#onedrive-cadence'?{}:null});
  globalThis.confirm=()=>state.approved;
  const state={config:'',binding:null,credential:null,candidate:null,failSave:false,html:'',objects,faults,local,status,
    approved:true,disconnects:[],store,attention,privacy,preview,peer:device('')};
  host=async(cmd,d)=>{
    switch(cmd){
      case 'googleDriveCapability':return true;
      case 'googleDriveAuthorize':if(d.interactive)state.candidate=faults.account;return true;
      case 'googleDriveCommit':state.credential=state.candidate;state.candidate=null;return true;
      case 'googleDriveCancel':state.candidate=null;return true;
      case 'googleDriveDisconnect':state.disconnects.push(cmd);state.credential=null;state.candidate=null;return true;
      case 'oneDriveRead':return state.config;
      case 'oneDriveSave':
        if(state.failSave)throw Error('Simulated save failure');
        state.config=d.value;return true;
      case 'syncLinkInfo':return state.binding;
      case 'syncRead':state.binding=d.workspace;return local.call(cmd,d);
      case 'syncDisconnect':state.disconnects.push(cmd);state.binding=null;return true;
      case 'workspaceRows':return [...local.values.values()].map(value=>['task',JSON.stringify(value)]);
      case 'googleDriveRequest':return local.service(cmd,d);
      default:return local.call(cmd,d);
    }
  };
  state.start=async(options={})=>{
    const ui=oneDriveSettings({dialog:html=>{state.html=html;},header:()=>'',escape:s=>s,
      canApply:()=>true,onApplied(){},saveBeforeReset:action=>{state.backedUp=action;},...options});
    await ui.action('sync-open');
    return name=>ui.action('sync-'+name);
  };
  return state;
}

test('an unreadable connection offers local recovery without guessing a provider',async()=>{
  const s=fixture();s.config='incomplete';
  const act=await s.start();
  assert.match(s.html,/Disconnect this device/);
  assert.doesNotMatch(s.html,/Sync now|Sign in again|Connect OneDrive|Connect Google Drive/);
  await act('connect');await act('google');
  assert.equal(s.config,'incomplete');assert.equal(s.candidate,null);
  await act('disconnect');assert.equal(s.config,'');
  assert.match(s.html,/Connect Google Drive/);
});

test('a new device previews reminder privacy and saves it before sign-in or any incoming changes',async()=>{
  const s=fixture();
  let hidden=false,fail=true;
  const act=await s.start({reminderPrivacy:()=>hidden,setReminderPrivacy:async value=>{
    assert.equal(s.candidate,null);
    if(fail)throw Error('Could not save privacy');
    hidden=value;
  }});
  assert.match(s.preview.textContent,/Pick up milk/);
  s.privacy.checked=true;s.privacy.onchange();
  assert.match(s.preview.textContent,/Task reminder/);
  await act('google');
  assert.match(s.status.textContent,/Could not save privacy/);
  assert.equal(s.config,'');assert.equal(s.binding,null);assert.equal(s.objects.length,0);
  assert.equal(s.privacy.disabled,false);
  fail=false;await act('google');
  assert.equal(hidden,true);assert.ok(s.binding);
  assert.doesNotMatch(s.html,/id="sync-privacy"/);
  await act('disconnect');
  assert.match(s.html,/id="sync-privacy"[^>]* checked/);
  assert.equal(s.privacy.disabled,false);
});

async function pausedChecklist(){
  const s=fixture(),act=await s.start(),key='task/pack';
  const steps=['Map','Lunch'].map(text=>({text,done:false}));
  s.local.edit(makeTask('Pack',{id:'pack',steps}));
  await act('google');await s.peer.sync();
  for(const [i,device] of [s.peer,s.local].entries()){
    device.edit({...device.values.get(key),steps:['Tickets','Lunch'].map((text,k)=>({text,done:k===i}))});
  }
  await s.peer.sync();
  // A decision cannot be taken while another review owns the dialog.
  document.getElementById=id=>id==='sync-review'?{}:null;
  await act('now');
  assert.match(s.status.textContent,/Sync paused.*checklist/);
  assert.equal(s.attention.hidden,false);
  assert.equal(s.store.get('kritado.sync.review'),JSON.parse(s.config).bound.id);
  return s;
}

test('a pending decision survives restart, a deferred review and a failed retry until the checklist converges',async()=>{
  const s=await pausedChecklist();
  s.attention.hidden=true;
  const act=await s.start();
  assert.equal(s.attention.hidden,false);
  assert.match(s.status.textContent,/Sync paused/);
  await act('review');
  assert.match(s.status.textContent,/checklist/);
  s.local.setOffline(true);await act('review');
  assert.equal(s.attention.hidden,false);
  await act('clean');
  assert.match(s.status.textContent,/review changes/);
  s.local.setOffline(false);
  await s.peer.sync({resolveConflicts:()=> 'local'});
  const retry=await s.start();
  await retry('review');
  assert.match(s.status.textContent,/Synced at/);
  assert.equal(s.attention.hidden,true);
  assert.equal(s.store.has('kritado.sync.review'),false);
  assert.deepEqual(s.local.values.get('task/pack').steps,s.peer.values.get('task/pack').steps);
});

test('disconnect clears a deferred decision and its notice without removing local edits',async()=>{
  const s=await pausedChecklist(),act=await s.start();
  await act('disconnect');
  assert.equal(s.attention.hidden,true);
  assert.equal(s.store.has('kritado.sync.review'),false);
  assert.equal(s.status.textContent,'Sync is off.');
  assert.equal(s.local.values.get('task/pack').steps[1].done,true);
});

test('an interrupted disconnect clears stale review state on restart',async()=>{
  const s=fixture();
  s.config=JSON.stringify({provider:'google',disconnecting:true});
  s.store.set('kritado.sync.review',crypto.randomUUID());
  await s.start();
  assert.equal(s.store.has('kritado.sync.review'),false);
  assert.equal(s.attention.hidden,true);
  assert.equal(s.config,'');
  assert.equal(s.status.textContent,'Sync is off.');
});

test('wrong-account reauthorization leaves the working credential and saved workspace unchanged',async()=>{
  const s=fixture(),act=await s.start();
  await act('google');
  const saved=s.config,active=s.binding;
  assert.equal(s.credential,'tester');
  s.faults.account='different';
  await act('google');
  assert.match(s.status.textContent,/originally connected/);
  assert.equal(s.config,saved);assert.equal(s.binding,active);
  assert.equal(s.candidate,null);assert.equal(s.credential,'tester');
});

test('interrupted first sign-in exposes recovery immediately and after reboot',async()=>{
  const s=fixture(),act=await s.start();
  s.failSave=true;await act('google');
  assert.match(s.html,/Disconnect incomplete setup/);
  assert.ok(s.binding);assert.equal(s.config,'');
  assert.equal(s.credential,null);assert.equal(s.candidate,null);
  const before=structuredClone(s.objects);
  s.failSave=false;
  const reboot=await s.start();
  assert.match(s.html,/Disconnect incomplete setup/);
  await reboot('disconnect');
  assert.equal(s.binding,null);assert.equal(s.config,'');
  assert.deepEqual(s.objects,before);
  await reboot('google');
  assert.ok(s.binding);assert.equal(s.credential,'tester');
});

test('an unavailable account cannot trap a local workspace in a pending reset',async()=>{
  const s=fixture(),act=await s.start();
  s.local.edit(makeTask('Local records stay',{id:'local'}));
  await act('google');
  s.faults.failRemove=s.objects.find(f=>f.name.includes('k3-')).name;
  await act('google-reset');await s.backedUp();
  assert.ok(JSON.parse(s.config).reset);
  const before=structuredClone(s.objects);
  s.faults.account='different';
  await act('disconnect');
  assert.equal(s.binding,null);assert.equal(s.credential,null);
  assert.ok(JSON.parse(s.config).detachedReset);
  assert.deepEqual(s.objects,before);
  const restarted=await s.start();
  assert.match(s.html,/Finish previous Google Drive cleanup/);
  await restarted('finish-reset');
  assert.deepEqual(s.objects,before);
  assert.ok(JSON.parse(s.config).detachedReset);
  s.faults.account='tester';await restarted('finish-reset');
  assert.equal(s.objects.length,0);assert.equal(s.config,'');
  assert.equal(s.local.values.get('task/local').title,'Local records stay');
});

test('Drive reset requires a backup and confirmation, then resumes once after restart',async()=>{
  const s=fixture(),act=await s.start();
  assert.match(s.html,/Connect Google Drive/);
  s.approved=false;
  await act('google');
  assert.equal(s.config,'');
  assert.equal(s.objects.length,0);

  s.approved=true;
  s.local.edit(makeTask('Stay on this device',{id:'local'}));
  await act('google');
  assert.equal(JSON.parse(s.config).provider,'google');
  const unrelated={name:'unrelated.txt',id:crypto.randomUUID(),body:'opaque'};
  s.objects.push(unrelated);
  const before=structuredClone(s.objects);
  await act('google-reset-resume');
  assert.deepEqual(s.objects,before);
  await act('google-reset');
  assert.deepEqual(s.objects,before);
  s.approved=false;
  await s.backedUp();
  assert.deepEqual(s.objects,before);
  assert(!JSON.parse(s.config).reset);

  s.approved=true;
  s.faults.failRemove=s.objects.find(f=>f.name.includes('k3-')).name;
  await act('google-reset');
  await s.backedUp();
  assert.ok(JSON.parse(s.config).reset);
  assert.match(s.status.textContent,/Interrupted deletion/);
  const restart=await s.start();
  assert.match(s.html,/Resume clearing Google Drive/);
  const interrupted=structuredClone(s.objects);
  await restart('now');
  assert.deepEqual(s.objects,interrupted);
  await restart('google-reset-resume');
  assert.equal(s.config,'');
  assert.deepEqual(s.disconnects.sort(),['googleDriveDisconnect','syncDisconnect']);
  assert.equal(s.binding,null);
  assert.equal(s.credential,null);
  assert.equal(s.local.values.get('task/local').title,'Stay on this device');
  assert.deepEqual(s.objects,[unrelated]);
});
