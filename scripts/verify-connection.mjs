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
  const status={},target=new EventTarget();
  globalThis.localStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
  globalThis.addEventListener=target.addEventListener.bind(target);
  globalThis.document=Object.assign(new EventTarget(),{hidden:false,querySelector:s=>s.includes('[open]')?{}:
    s==='#onedrive-status'?status:s==='#onedrive-cadence'?{}:null});
  globalThis.confirm=()=>true;
  const state={config:'',binding:null,credential:null,candidate:null,failSave:false,html:'',objects,faults,local,status};
  host=async(cmd,d)=>{
    switch(cmd){
      case 'googleDriveCapability':return true;
      case 'googleDriveAuthorize':if(d.interactive)state.candidate=faults.account;return true;
      case 'googleDriveCommit':state.credential=state.candidate;state.candidate=null;return true;
      case 'googleDriveCancel':state.candidate=null;return true;
      case 'googleDriveDisconnect':state.credential=null;state.candidate=null;return true;
      case 'oneDriveRead':return state.config;
      case 'oneDriveSave':
        if(state.failSave)throw Error('Simulated save failure');
        state.config=d.value;return true;
      case 'syncLinkInfo':return state.binding;
      case 'syncRead':state.binding=d.workspace;return local.call(cmd,d);
      case 'syncDisconnect':state.binding=null;return true;
      case 'workspaceRows':return [...local.values.values()].map(value=>['task',JSON.stringify(value)]);
      case 'googleDriveRequest':return local.service(cmd,d);
      default:return local.call(cmd,d);
    }
  };
  state.start=async()=>{
    const ui=oneDriveSettings({dialog:html=>{state.html=html;},header:()=>'',escape:s=>s,
      canApply:()=>true,onApplied(){},saveBeforeReset:action=>{state.backedUp=action;}});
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
