import {native,isAndroid,isIOS} from './native.js';
import {syncTasks} from './sync.js';
import {androidSignIn,graphDrive,openCloud} from './onedrive.js';
import {oneDriveClientId} from './sync-config.js';

export function oneDriveSettings({dialog,header,escape,canApply,reload}){
  if(isIOS)return {action(name){
    if(name==='sync-open')dialog(header('OneDrive sync','WORKSPACE')+
      '<p>OneDrive sync is unavailable on iOS. Tasks, journal entries, and files are saved on this device.</p>'+
      '<p>To move this workspace, use Settings → Backups and imports to export or restore a backup.</p>');
  },schedule(){}};
  let config=null,session=null,timer=0,signingIn=false,unreadable=false,refreshNeeded=false,busy=false,retryAt=0,status='Sync is off.';
  const legacy='kritado.onedrive.v1';
  const visible=()=>Boolean(document.querySelector('#onedrive-panel'));
  function show(text){
    status=text;
    const el=document.querySelector('#onedrive-status');
    if(el)el.textContent=text;
  }
  function schedule(delay=1500){
    clearTimeout(timer);
    if(config?.fullWorkspace&&!document.hidden)timer=setTimeout(run,Math.max(delay,retryAt-Date.now()));
  }
  function open(){
    const old=localStorage.getItem(legacy);
    dialog(header('OneDrive sync','WORKSPACE')+'<div id="onedrive-panel"><p>Sync tasks, lists, journal entries, attachments, templates and preferences to your personal OneDrive. Sign in with the same Microsoft account to restore your workspace.</p>'+
      '<p class="hint">Anyone with access to the OneDrive app folder can recover its contents, including private journal text and files.</p>'+
      '<p id="onedrive-status" class="hint" role="status">'+escape(status)+'</p><div class="settings-controls">'+
      (signingIn&&isAndroid?'<button class="outline" data-action="sync-cancel">Cancel sign-in</button>':old&&!config?'<button class="outline" data-action="sync-disconnect">Disconnect preview workspace</button>':
      config&&!config.fullWorkspace?'<button class="primary" data-action="sync-expand">Enable full workspace sync</button><button class="quiet" data-action="sync-disconnect">Disconnect this device</button>':
      (config||unreadable)?'<button class="primary" data-action="sync-now">Sync now</button><button class="outline" data-action="sync-connect">Sign in again</button><button class="quiet" data-action="sync-disconnect">Disconnect this device</button>':
      '<button class="primary" data-action="sync-connect">Connect OneDrive</button>')+'</div></div>');
  }
  const save=value=>native('oneDriveSave',{value:JSON.stringify(value)});
  async function connect(interactive){
    let tokens;
    if(!interactive)tokens=config;
    else{
      show('Choose your personal Microsoft account…');
      signingIn=true;if(visible())open();
      try{tokens=isAndroid?await androidSignIn(oneDriveClientId):await native('oneDriveSignIn',{interactive:true});}
      finally{signingIn=false;if(visible())open();}
    }
    const next={...config};
    if(tokens.brokerAccount)next.brokerAccount=tokens.brokerAccount;
    if(tokens.refresh_token)next.refresh_token=tokens.refresh_token;
    const drive=graphDrive(oneDriveClientId,tokens,async refresh=>{
      next.refresh_token=refresh;
      if(config===next||(!interactive&&config)){await save(next);config=next;}
    });
    const cloud=await openCloud(drive,config?.bound);
    next.bound=cloud.bound;next.fullWorkspace=true;
    await native('syncRead',{workspace:cloud.workspace,keys:[],names:[]});
    await save(next);
    config=next;session=cloud;unreadable=false;
    if(visible())open();
  }
  async function run(interactive=false,expand=false){
    if(busy||(!interactive&&!expand&&!config?.fullWorkspace))return;
    if(!interactive&&(!canApply()||document.hidden)){schedule(5000);return;}
    busy=true;
    try{
      if(interactive||!session)await connect(interactive);
      show('Syncing workspace…');
      await syncTasks({...session,canApply,onProgress:show,onApplied:()=>{refreshNeeded=true;}});
      retryAt=0;show('Synced at '+new Date().toLocaleTimeString());
    }catch(error){
      show(error.message);retryAt=Date.now()+(error.retryAfter||15)*1000;
    }finally{
      try{
        if(refreshNeeded&&canApply()){await reload();refreshNeeded=false;}
      }catch(error){show(error.message);}
      busy=false;schedule(refreshNeeded?1500:60000);
    }
  }
  const initialized=native('oneDriveRead').then(raw=>{
    if(raw){config=JSON.parse(raw);show(config.fullWorkspace?'Resuming OneDrive sync…':'Review the expanded workspace before resuming sync.');schedule(0);}
  }).catch(()=>{unreadable=true;show('The saved Microsoft connection could not be opened. Sign in again.');});
  async function action(name){
    await initialized;
    try{
      if(name==='sync-open'){open();return;}
      if(name==='sync-expand'){await run(false,true);return;}
      if(name==='sync-cancel'&&signingIn&&isAndroid){await native('oneDriveCancel');return;}
      if(name==='sync-connect'){await run(true);return;}
      if(name==='sync-now'){await run();return;}
      if(name==='sync-disconnect'){
        if(busy){show('Wait for the current operation to finish.');return;}
        if(!confirm('Disconnect this device and discard its sync queue? Local tasks and OneDrive files are kept. Sync first to publish pending edits.'))return;
        busy=true;
        try{
          await native('syncDisconnect');
          await native('oneDriveSave',{value:''});
          config=null;session=null;unreadable=false;clearTimeout(timer);localStorage.removeItem(legacy);
          show('Sync is off.');open();
        }finally{busy=false;}
      }
    }catch(error){show(error.message);}
  }
  addEventListener('online',()=>{retryAt=0;schedule(0);});
  addEventListener('focus',()=>schedule());
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)schedule();});
  return {action,schedule};
}
