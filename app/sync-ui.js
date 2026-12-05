import {native,isAndroid,isIOS} from './native.js';
import {syncTasks,compactSync} from './sync.js';
import {androidSignIn,graphDrive,openCloud} from './onedrive.js';
import {oneDriveClientId} from './sync-config.js';

const cadenceKey='kritado.sync.cadence';
const cadences=new Map([['automatic',15000],['minute',60000],['five',300000],['manual',0]]);

export function oneDriveSettings({dialog,header,escape,canApply,onApplied}){
  const mobileAuth=isAndroid||isIOS;
  let available=!isIOS;
  let config=null,session=null,timer=0,dueAt=0,signingIn=false,unreadable=false,busy=false,retryAt=0,status='Sync is off.';
  let applying=null,disconnecting=false;
  let cadence=localStorage.getItem(cadenceKey);
  if(!cadences.has(cadence))cadence='automatic';
  let inheritedLink=false;
  let followUp=false,requestTextOnly=false;
  const legacy='kritado.onedrive.v1';
  const visible=()=>Boolean(document.querySelector('#sheet[open] #onedrive-panel'));
  function show(text){
    status=text;
    const el=document.querySelector('#onedrive-status');
    if(el)el.textContent=text;
  }
  function stopTimer(){
    clearTimeout(timer);timer=0;dueAt=0;
  }
  function schedule(delay=cadence==='automatic'?1500:cadences.get(cadence)){
    if(!config?.fullWorkspace||cadence==='manual'||document.hidden||navigator.onLine===false)return;
    if(busy){followUp=true;return;}
    const when=Math.max(Date.now()+delay,retryAt);
    if(timer&&dueAt<=when)return;
    stopTimer();dueAt=when;
    timer=setTimeout(()=>{stopTimer();void run();},Math.max(0,when-Date.now()));
  }
  function open(){
    const old=localStorage.getItem(legacy);
    dialog(header('OneDrive sync','WORKSPACE')+'<div id="onedrive-panel"><p>Sync tasks, lists, journal entries, books, attachments, templates and preferences to your personal OneDrive. Sign in with the same Microsoft account to restore your workspace.</p>'+
      '<p class="hint">Anyone with access to the OneDrive app folder can recover its contents, including private journal text and files.</p>'+
      (config?.bound?'<p>Workspace files · '+(config.bound.textOnly?'UTF-8 text only':'Supported attachments')+'</p>':
        '<label>Files for a new workspace<select id="onedrive-files" aria-describedby="onedrive-files-help"><option value="all">Include supported attachments</option>'+
        '<option value="text"'+(requestTextOnly?' selected':'')+'>UTF-8 text attachments only</option></select></label>'+
        '<p class="hint" id="onedrive-files-help" data-setting-hint="onedrive-files"></p>')+
      '<label>Sync on this device<select id="onedrive-cadence" aria-describedby="onedrive-cadence-help">'+
      [['automatic','After changes · check every 15 seconds'],['minute','Every minute'],['five','Every 5 minutes'],['manual','Only when I choose Sync now']]
        .map(([value,label])=>'<option value="'+value+'"'+(value===cadence?' selected':'')+'>'+label+'</option>').join('')+
      '</select></label><p class="hint" id="onedrive-cadence-help" data-setting-hint="onedrive-cadence"></p>'+
      '<p id="onedrive-status" class="hint" role="status">'+escape(status)+'</p><div class="settings-controls">'+
      (disconnecting?'<button class="primary" data-action="sync-disconnect">Finish disconnecting</button>':signingIn&&mobileAuth?'<button class="outline" data-action="sync-cancel">Cancel sign-in</button>':old&&!config?'<button class="outline" data-action="sync-disconnect">Disconnect preview workspace</button>':
      config&&!config.fullWorkspace?'<button class="primary" data-action="sync-expand">Enable full workspace sync</button><button class="quiet" data-action="sync-disconnect">Disconnect this device</button>':
      (config||unreadable)?'<button class="primary" data-action="sync-now">Sync now</button>'+(config?.fullWorkspace?'<button class="quiet" data-action="sync-clean">Clean up sync history</button>':'')+'<button class="outline" data-action="sync-connect">Sign in again</button><button class="quiet" data-action="sync-disconnect">Disconnect this device</button>':
      '<button class="primary" data-action="sync-connect">Connect OneDrive</button>'+(inheritedLink?'<button class="quiet" data-action="sync-disconnect">Disconnect this device</button>':''))+'</div></div>');
    document.querySelector('#onedrive-cadence').onchange=event=>{
      const value=event.target.value;
      if(!cadences.has(value))return;
      localStorage.setItem(cadenceKey,value);cadence=value;stopTimer();schedule(0);
    };
    const files=document.querySelector('#onedrive-files');
    if(files)files.onchange=()=>{requestTextOnly=files.value==='text';};
  }
  const save=value=>native('oneDriveSave',{value:JSON.stringify(value)});
  function commitRecords(data){
    applying=native('commit',data).then(()=>onApplied(data.upsert,data.drop)).finally(()=>{applying=null;});
    return applying;
  }
  // Queue user actions only during a local database write, never during a network request.
  function afterCommit(action){return applying?applying.then(action,()=>action()):action();}
  async function connect(interactive){
    let tokens;
    if(!interactive)tokens=config;
    else{
      show('Choose your personal Microsoft account…');
      signingIn=true;if(visible())open();
      try{tokens=mobileAuth?await androidSignIn(oneDriveClientId):await native('oneDriveSignIn',{interactive:true});}
      finally{signingIn=false;if(visible())open();}
    }
    const next={...config};
    if(tokens.brokerAccount)next.brokerAccount=tokens.brokerAccount;
    if(tokens.refresh_token)next.refresh_token=tokens.refresh_token;
    const drive=graphDrive(oneDriveClientId,tokens,async refresh=>{
      next.refresh_token=refresh;
      if(config===next||(!interactive&&config)){await save(next);config=next;}
    });
    const cloud=await openCloud(drive,config?.bound,!config?.bound&&requestTextOnly);
    next.bound=cloud.bound;next.fullWorkspace=true;
    await native('syncRead',{workspace:cloud.workspace,keys:[],names:[]});
    await save(next);
    config=next;session=cloud;unreadable=false;
    if(visible())open();
  }
  async function clean(manual){
    const key='kritado.sync.cleanup.'+session.workspace;
    const last=Number(localStorage.getItem(key))||0;
    if(!manual&&Date.now()-last<86400000)return;
    const cursor=Number(localStorage.getItem(key+'.before'))||Infinity;
    localStorage.setItem(key,String(Date.now()));
    const deadline=manual?Infinity:performance.now()+8000;
    const result=await compactSync({...session,canApply:()=>canApply()&&!document.hidden&&navigator.onLine!==false&&
      !followUp&&performance.now()<deadline},cursor,manual);
    if(Number.isFinite(result.next))localStorage.setItem(key+'.before',String(result.next));
    else localStorage.removeItem(key+'.before');
    if(manual)show('Checked '+result.checked+' batches. Removed '+result.removed+' redundant batches.'+
      (result.next?' Choose Clean up again to continue.':''));
  }
  async function run(interactive=false,expand=false,manual=false,cleanup=false){
    if(busy||disconnecting||(!interactive&&!expand&&!config?.fullWorkspace))return;
    if(navigator.onLine===false){show('Changes are saved on this device. Reconnect to sync.');return;}
    if(!interactive&&!expand&&Date.now()<retryAt){
      if(manual)show('Try syncing again in '+Math.ceil((retryAt-Date.now())/1000)+' seconds.');
      schedule(0);return;
    }
    if(!interactive&&(!canApply()||document.hidden)){
      if(manual)show('Finish editing and try Sync now again.');
      schedule(5000);return;
    }
    stopTimer();busy=true;followUp=false;
    try{
      if(interactive||!session)await connect(interactive);
      if(cleanup){show('Checking sync history…');await clean(true);return;}
      show('Syncing workspace…');
      const excluded=await syncTasks({...session,commitRecords,canApply,onProgress:show});
      retryAt=0;show(excluded?'Other changes synced. “'+excluded+'” stayed on this device. '+(session.textOnly?'This workspace accepts UTF-8 text attachments.':'Replace the file with a supported format to sync it.'):'Synced at '+new Date().toLocaleTimeString());
      try{await clean(false);}catch(error){show('Workspace synced. History cleanup will retry. '+error.message);retryAt=Date.now()+(error.retryAfter||60)*1000;}
    }catch(error){
      show(error.message);retryAt=Date.now()+(error.retryAfter||15)*1000;
    }finally{
      busy=false;schedule(followUp&&cadence==='automatic'?1500:cadences.get(cadence));
    }
  }
  async function finishDisconnect(){
    // A persisted, token-free marker makes both local cleanup steps restartable.
    disconnecting=true;config=null;session=null;stopTimer();retryAt=0;
    try{
      await native('syncDisconnect');
      await native('oneDriveSave',{value:''});
    }catch{
      show('Sync is off. Choose Finish disconnecting to clear the local connection.');
      return;
    }
    localStorage.removeItem(legacy);inheritedLink=false;unreadable=false;disconnecting=false;show('Sync is off.');
  }
  const initialized=(async()=>{
    if(isIOS){available=await native('oneDriveCapability').catch(()=>false);if(!available)return;}
    const raw=await native('oneDriveRead');
    if(!raw&&isIOS)inheritedLink=await native('syncLinked');
    if(raw){
      config=JSON.parse(raw);
      if(config.disconnecting){await finishDisconnect();return;}
      show(config.fullWorkspace?(cadence==='manual'?'Connected. Choose Sync now to check for changes.':'Resuming OneDrive sync…'):'Review the expanded workspace before resuming sync.');schedule(0);
    }
  })().catch(()=>{unreadable=true;show('The saved Microsoft connection could not be opened. Sign in again.');});
  async function action(name,isCurrent=()=>true){
    await initialized;
    if(name==='sync-open'&&!isCurrent())return;
    if(!available){
      if(name==='sync-open')dialog(header('OneDrive sync','WORKSPACE')+
        '<p>OneDrive sync is unavailable in this iOS build. To move your workspace, export or restore a backup in Settings → Backups and imports.</p>');
      return;
    }
    try{
      if(name==='sync-open'){open();return;}
      if(name==='sync-expand'){await run(false,true);return;}
      if(name==='sync-cancel'&&signingIn&&mobileAuth){await native('oneDriveCancel');return;}
      if(name==='sync-connect'){
        if(!config&&!confirm('Connect this workspace to OneDrive? Anyone with access to the OneDrive app folder can recover your journal, tasks and files.'))return;
        await run(true);return;
      }
      if(name==='sync-now'){await run(false,false,true);return;}
      if(name==='sync-clean'){await run(false,false,true,true);return;}
      if(name==='sync-disconnect'){
        if(busy){show('Wait for the current operation to finish.');return;}
        if(!disconnecting&&!confirm('Disconnect this device and discard its sync queue? Local tasks and OneDrive files are kept. Sync first to publish pending edits.'))return;
        busy=true;
        try{
          if(!disconnecting)await save({disconnecting:true});
          await finishDisconnect();if(visible())open();
        }finally{busy=false;}
      }
    }catch(error){show(error.message);}
  }
  addEventListener('online',()=>schedule(0));
  addEventListener('offline',stopTimer);
  addEventListener('focus',()=>schedule(0));
  addEventListener('kritado-native',event=>{if(event.detail?.event==='resumed')schedule(0);});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stopTimer();else schedule(0);});
  return {action,schedule,afterCommit};
}
