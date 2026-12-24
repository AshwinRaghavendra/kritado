import assert from 'node:assert/strict';
import test from 'node:test';
import {setTimeout as wait} from 'node:timers/promises';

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
  const {device,objects,faults,requests}=driveFixture(),local=device('');
  const store=new Map([['kritado.sync.cadence','manual']]);
  const status={},target=new EventTarget(),attention={hidden:true},privacy={},preview={};
  globalThis.localStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
  globalThis.addEventListener=target.addEventListener.bind(target);
  globalThis.document=Object.assign(new EventTarget(),{hidden:false,querySelector:s=>s.includes('[open]')?{}:
    s==='#sync-attention'?attention:s==='#sync-privacy-help span'?preview:
    s==='#sync-privacy'&&state.html.includes('id="sync-privacy"')?privacy:
    s==='#onedrive-status'?status:s==='#onedrive-cadence'?{}:null});
  globalThis.confirm=message=>{
    state.prompts.push(message);
    return state.approved&&(!message.includes('Create a new ')||state.seed);
  };
  const state={config:'',binding:null,credential:null,candidate:null,failSave:false,html:'',objects,faults,requests,local,status,
    approved:true,seed:true,prompts:[],storagePending:false,upgrades:[],disconnects:[],store,attention,privacy,preview,peer:device('',null,true)};
  host=async(cmd,d)=>{
    switch(cmd){
      case 'googleDriveCapability':return true;
      case 'storageUpgrade':
        state.upgrades.push(d.apply);
        if(d.apply&&!state.failUpgrade)state.storagePending=false;
        return {needed:state.storagePending};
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
      case 'workspaceRows':return local.call('load').map(({kind,value})=>[kind,JSON.stringify(value)]);
      case 'googleDriveRequest':return local.service(cmd,d);
      default:return local.call(cmd,d);
    }
  };
  state.start=async(options={})=>{
    const ui=oneDriveSettings({dialog:html=>{state.html=html;},header:()=>'',escape:s=>s,
      canApply:()=>true,onApplied(){},saveBeforeReset:action=>{state.backedUp=action;},...options});
    state.schedule=ui.schedule;
    state.incomplete=ui.incompleteDownload;
    await ui.action('sync-open');
    return name=>ui.action('sync-'+name);
  };
  return state;
}

function previousWorkspace(){
  const s=fixture();
  s.binding=crypto.randomUUID();
  s.config=JSON.stringify({provider:'google',fullWorkspace:true,bound:{folder:'google-tester',id:s.binding}});
  s.objects.push({name:'kritado-workspace-v2.bin',id:crypto.randomUUID(),body:'original marker'},
    {name:'g-'+s.binding+'-k3-'+crypto.randomUUID()+'-1.bin',id:crypto.randomUUID(),body:'original batch'});
  return s;
}

test('an older connection stays paused until protected backup, explicit update and verified local storage',async()=>{
  const s=previousWorkspace(),original=s.config,files=structuredClone(s.objects);
  s.storagePending=true;
  s.local.edit(makeTask('Only here',{id:'local'}));
  const act=await s.start();
  assert.match(s.html,/Sync is paused/);
  assert.match(s.html,/Back up and update storage/);
  assert.doesNotMatch(s.html,/Sync now|Connect Google Drive/);
  s.schedule();await act('now');await act('google');await act('disconnect');
  assert.deepEqual(s.requests,[]);assert.deepEqual(s.disconnects,[]);
  assert.deepEqual(s.upgrades,[false]);assert.equal(s.config,original);
  await act('upgrade');
  assert.equal(typeof s.backedUp,'function');
  assert.deepEqual(s.upgrades,[false]);assert.equal(s.config,original);
  s.approved=false;await s.backedUp();
  assert.match(s.prompts.at(-1),/protected backup.*disconnect/i);
  assert.deepEqual(s.upgrades,[false]);assert.equal(s.config,original);
  s.approved=true;s.failUpgrade=true;
  await act('upgrade');await s.backedUp();
  assert.match(s.status.textContent,/verification/);
  assert.deepEqual(s.disconnects,[]);assert.equal(s.config,original);
  s.failUpgrade=false;
  await act('upgrade');await s.backedUp();
  assert.deepEqual(s.upgrades,[false,true,true]);
  assert.deepEqual(s.disconnects,['syncDisconnect','googleDriveDisconnect']);
  assert.equal(s.binding,null);assert.equal(s.config,'');
  assert.equal(s.local.values.get('task/local').title,'Only here');
  assert.deepEqual(s.requests,[]);
  assert.deepEqual(s.objects,files);
  s.seed=false;await act('google');
  assert.match(s.prompts.at(-1),/older workspace.*Create a new Google Drive workspace/i);
  assert.equal(s.config,'');assert.equal(s.binding,null);assert.deepEqual(s.objects,files);
  s.seed=true;await act('google');
  assert.equal(JSON.parse(s.config).bound.protocol,7);
  assert.notEqual(s.binding,JSON.parse(original).bound.id);
  assert.deepEqual(s.objects.slice(0,files.length),files);
  assert.ok(s.objects.some(file=>file.name.endsWith('.kpack')));
  await s.peer.sync();
  assert.equal(s.peer.values.get('task/local').title,'Only here');
});

test('a stale protected backup callback cannot migrate a different local binding',async()=>{
  const s=previousWorkspace(),original=s.config;
  s.storagePending=true;
  const act=await s.start();
  await act('upgrade');
  s.binding=crypto.randomUUID();
  await s.backedUp();
  assert.deepEqual(s.upgrades,[false]);assert.deepEqual(s.disconnects,[]);
  assert.equal(s.config,original);assert.deepEqual(s.prompts,[]);
});

test('an unfinished older Drive reset stays separate through migration, restart and a new seed',async()=>{
  const s=previousWorkspace(),files=structuredClone(s.objects);
  const reset={folder:'google-tester',generation:s.binding,markerId:files[0].id};
  const original=s.config=JSON.stringify({...JSON.parse(s.config),reset});
  s.local.edit(makeTask('Saved before migration',{id:'old'}));
  const act=await s.start();
  assert.match(s.html,/Google Drive cleanup is paused/);
  await act('google-reset-resume');assert.deepEqual(s.requests,[]);
  s.failSave=true;await act('upgrade');await s.backedUp();
  assert.equal(s.config,original);assert.deepEqual(s.disconnects,[]);
  s.failSave=false;await act('upgrade');await s.backedUp();
  assert.match(s.prompts.at(-1),/cleanup will stay paused/);
  assert.deepEqual(JSON.parse(s.config),{detachedReset:reset});
  assert.deepEqual(s.requests,[]);
  const resumed=await s.start();
  assert.match(s.html,/Finish previous Google Drive cleanup/);
  s.approved=false;await resumed('finish-reset');assert.deepEqual(s.requests,[]);
  s.approved=true;await resumed('google');
  assert.equal(JSON.parse(s.config).bound.protocol,7);
  assert.deepEqual(JSON.parse(s.config).detachedReset,reset);
  assert.equal(s.requests.includes('remove'),false);
  assert.deepEqual(s.objects.slice(0,files.length),files);
});

for(const mode of ['automatic','manual','paused'])test('a storage-only update keeps the existing '+mode+' connection',async t=>{
  const s=fixture(),connect=await s.start();
  await connect('google');
  const linked=s.binding,requestCount=s.requests.length;
  s.storagePending=true;
  s.store.set('kritado.sync.cadence',mode==='manual'?'manual':'automatic');
  if(mode==='paused')s.store.set('kritado.sync.review',linked);
  const act=await s.start();
  t.after(()=>{document.hidden=true;document.dispatchEvent(new Event('visibilitychange'));});
  assert.match(s.html,/Back up and update storage/);
  await act('upgrade');await s.backedUp();
  assert.equal(s.binding,linked);assert.deepEqual(s.disconnects,[]);
  assert.equal(JSON.parse(s.config).bound.protocol,7);
  if(mode==='automatic'){
    const deadline=performance.now()+3000;
    while(!/Synced at/.test(s.status.textContent)&&performance.now()<deadline)await wait(5);
    assert.match(s.status.textContent,/Synced at/);
    assert.ok(s.requests.length>requestCount);
  }else{
    await wait(10);
    assert.match(s.status.textContent,mode==='manual'?/Connected.*Sync now/:/Sync paused.*review/);
    assert.equal(s.requests.length,requestCount);
  }
});

for(const starter of [false,true])test('an older cloud workspace cannot be seeded by '+(starter?'a starter list alone':'an empty device'),async()=>{
  const s=previousWorkspace(),files=structuredClone(s.objects);
  s.binding=null;s.config='';
  if(starter){
    s.local.values.set('list/inbox',{id:'inbox',name:'Inbox'});
    s.local.values.set('journal/blank',{id:'blank',body:''});
    s.local.values.set('task/deleted',{id:'deleted',title:'In Trash',deleted:42});
  }
  const act=await s.start();
  assert.match(s.html,/Settings → Backups and imports → Restore backup/);
  assert.match(s.html,/\.kritado file and enter its passphrase/);
  await act('google');
  assert.match(s.status.textContent,/device with all your data/);
  assert.equal(s.prompts.some(message=>message.includes('Create a new ')),false);
  assert.deepEqual(s.objects,files);assert.equal(s.config,'');assert.equal(s.binding,null);
});

for(const [kind,value] of [['journal',{body:'Saved text'}],['book',{name:'My book'}]]){
  test('a saved '+kind+' can seed an older workspace only with confirmation',async()=>{
    const s=previousWorkspace(),files=structuredClone(s.objects);
    s.binding=null;s.config='';s.seed=false;
    s.local.values.set(kind+'/saved',{id:'saved',...value});
    const act=await s.start();await act('google');
    assert.match(s.prompts.at(-1),/Create a new Google Drive workspace/);
    assert.deepEqual(s.objects,files);assert.equal(s.config,'');
  });
}

test('editing defers incoming changes but sends committed edits without reporting Synced',async()=>{
  const s=fixture();
  let editing=true;
  const act=await s.start({canApply:()=>!editing});
  await act('google');
  assert.equal(s.binding,null);
  s.local.edit(makeTask('Before first sync',{id:'existing'}));
  editing=false;await act('google');
  await s.peer.sync();
  s.peer.edit(makeTask('From peer',{id:'remote'}));await s.peer.sync();
  editing=true;
  s.local.edit(makeTask('Committed',{id:'saved'}));s.schedule();
  await act('now');
  assert.match(s.status.textContent,/Saved changes sent/);
  assert.doesNotMatch(s.status.textContent,/Synced/);
  assert.equal(s.local.values.has('task/remote'),false);
  await s.peer.sync();
  assert.equal(s.peer.values.get('task/saved').title,'Committed');
  editing=false;await act('now');
  assert.match(s.status.textContent,/Synced at/);
  assert.equal(s.local.values.get('task/remote').title,'From peer');
});

for(const pending of [true,false])test('unreadable connection recovery with storage pending = '+pending,async()=>{
  const s=fixture();s.config='incomplete';s.storagePending=pending;
  const act=await s.start();
  assert.match(s.html,/Disconnect this device/);
  assert.doesNotMatch(s.html,/Sync now|Sign in again|Connect OneDrive|Connect Google Drive|Back up and update storage/);
  await act('connect');await act('google');
  assert.equal(s.config,'incomplete');assert.equal(s.candidate,null);
  await act('disconnect');assert.equal(s.config,'');
  if(pending){
    assert.match(s.html,/Back up and update storage/);
    assert.deepEqual(s.upgrades,[false]);
    await act('upgrade');await s.backedUp();
    assert.deepEqual(s.upgrades,[false,true]);
  }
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

test('an interrupted download cannot authorize clearing the cloud, including after restart',async()=>{
  const s=fixture();
  let interrupted=true;
  const act=await s.start({onApplied(){if(interrupted)throw Error('Interrupted after local commit');}});
  await act('google');
  await s.peer.sync();
  s.peer.edit(makeTask('From cloud',{id:'remote'}));await s.peer.sync();
  await act('now');
  assert.match(s.status.textContent,/Interrupted after local commit/);
  assert(s.incomplete());
  const files=structuredClone(s.objects);
  const retry=await s.start();
  await retry('google-reset');
  assert.match(s.status.textContent,/Finish syncing/);
  assert(!s.backedUp);
  assert.deepEqual(s.objects,files);
  interrupted=false;
  await retry('now');
  assert.equal(s.incomplete(),false);
  assert.equal(s.local.values.get('task/remote').title,'From cloud');
  await retry('google-reset');
  assert.equal(typeof s.backedUp,'function');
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
  assert.equal(s.attention.hidden,false);
  assert.equal(s.store.get('kritado.sync.issue'),'error:'+JSON.parse(saved).bound.id);
  s.faults.account='tester';s.attention.hidden=true;
  const reconnect=await s.start();
  assert.equal(s.attention.hidden,false,'Pending error should survive restart');
  await reconnect('google');
  assert.equal(s.attention.hidden,true);
  assert.equal(s.store.has('kritado.sync.issue'),false);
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
  s.faults.failRemove=s.objects.find(f=>f.name.endsWith('.kpack')).name;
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
  s.faults.failRemove=s.objects.find(f=>f.name.endsWith('.kpack')).name;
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
