import {native,isAndroid,isIOS,isWindows} from './native.js';
import {syncTasks,compactSync,pruneDeletedShadows} from './sync.js';
import {androidSignIn,graphDrive,openCloud,compatibleWriter} from './onedrive.js';
import {googleDrive} from './google-drive.js';
import {iCloudDrive} from './icloud.js';
import {oneDriveClientId} from './sync-config.js';
import {chooseWorkspace,resolveConflicts} from './sync-review.js';

const cadenceKey='kritado.sync.cadence';
const reviewKey='kritado.sync.review';
const cadences=new Map([['automatic',15000],['minute',60000],['five',300000],['manual',0]]);

export function oneDriveSettings({dialog,header,escape,canApply,onApplied,saveBeforeReset,beforeDrop,reminderPrivacy,setReminderPrivacy}){
  const mobileAuth=isAndroid||isIOS;
  let available=!isIOS,googleAvailable=false;
  let config=null,session=null,timer=0,dueAt=0,signingIn=false,unreadable=false,busy=false,retryAt=0,status='Sync is off.';
  let applying=null,disconnecting=false,googleSigning=false;
  let cadence=localStorage.getItem(cadenceKey);
  if(!cadences.has(cadence))cadence='automatic';
  let inheritedLink=false,restoredCloud=null,backupReset=false,detachedReset=null;
  const trial=!isAndroid&&!isWindows&&!isIOS;
  let followUp=false,requestTextOnly=false,needsDecision=false;
  const legacy='kritado.onedrive.v1';
  const visible=()=>Boolean(document.querySelector('#sheet[open] #onedrive-panel'));
  // Keep the pause through restarts and failed reviews. Never persist error text or task details.
  function pauseForReview(paused){
    needsDecision=paused;
    const notice=document.querySelector('#sync-attention');
    if(notice)notice.hidden=!paused;
    try{
      if(paused)localStorage.setItem(reviewKey,config.bound.id);
      else localStorage.removeItem(reviewKey);
    }catch{ /* A failed marker write must not change the outcome of a sync. */ }
  }
  function show(text){
    status=text;
    const el=document.querySelector('#onedrive-status');
    if(el)el.textContent=text;
  }
  function stopTimer(){
    clearTimeout(timer);timer=0;dueAt=0;
  }
  function schedule(delay=cadence==='automatic'?1500:cadences.get(cadence)){
    if(!config?.fullWorkspace||config.reset||needsDecision||cadence==='manual'||document.hidden||navigator.onLine===false)return;
    if(busy){followUp=true;return;}
    const when=Math.max(Date.now()+delay,retryAt);
    if(timer&&dueAt<=when)return;
    stopTimer();dueAt=when;
    timer=setTimeout(()=>{stopTimer();void run();},Math.max(0,when-Date.now()));
  }
  function controls(apple,google){
    const button=(name,label,style='outline')=>'<button class="'+style+'" data-action="sync-'+name+'">'+label+'</button>';
    const disconnect=button('disconnect','Disconnect this device','quiet');
    const resetConnection=backupReset?button('backup-reset','Save protected backup and reset connection'):'';
    if(googleSigning)return '<span role="status">Waiting for Google…</span>';
    if(config?.reset)return button('google-reset-resume','Resume clearing Google Drive','primary')+
      button('disconnect','Disconnect locally','quiet');
    if(disconnecting)return button('disconnect','Finish disconnecting','primary');
    if(unreadable)return disconnect+resetConnection;
    if(signingIn&&mobileAuth)return button('cancel','Cancel sign-in');
    if(!config&&localStorage.getItem(legacy))return button('disconnect','Disconnect preview workspace');
    if(inheritedLink&&!isIOS)return button('disconnect','Disconnect incomplete setup');
    if(config&&!config.fullWorkspace)return button('expand','Enable full workspace sync','primary')+disconnect+resetConnection;
    if(config){
      return button('now','Sync now','primary')+
        (config?.fullWorkspace&&!apple?button('clean','Clean up sync history','quiet'):'')+
        (apple?'':button(google?'google':'connect','Sign in again'))+
        (google&&!detachedReset?button('google-reset','Clear Google Drive workspace…','quiet'):'')+
        disconnect+resetConnection;
    }
    return (isIOS&&(!inheritedLink||restoredCloud)?button('icloud',restoredCloud?'Reconnect iCloud':'Connect iCloud','primary'):'')+
      (restoredCloud?'':button('connect','Connect OneDrive'))+
      (googleAvailable&&!isIOS&&!inheritedLink?button('google','Connect Google Drive'):'')+
      (inheritedLink?disconnect:'')+
      (detachedReset&&googleAvailable?button('finish-reset','Finish previous Google Drive cleanup…'):'')+resetConnection;
  }
  function open(){
    if(trial){
      dialog(header('Workspace sync')+'<p>Install Kritado to sync across devices. To save a copy of your demo data, choose Settings → Backups and imports → Export readable backup before leaving this page. The file isn’t encrypted.</p>');
      return;
    }
    if(unreadable||disconnecting){
      dialog(header('Workspace sync')+'<div id="onedrive-panel">'+
        '<p id="onedrive-status" role="status">'+escape(status)+'</p>'+
        '<p class="hint">Your records are still on this device. Save a backup before disconnecting, then reconnect with the same provider and account.</p>'+
        '<div class="settings-controls">'+controls(false,false)+'</div></div>');
      return;
    }
    const apple=config?.provider==='icloud'||Boolean(restoredCloud);
    const google=config?.provider==='google';
    const title='Workspace sync';
    dialog(header(title)+'<div id="onedrive-panel">'+(google?'<p>Your tasks, journal, books and supported files sync to a private app folder in your Google Drive. The folder also holds the recovery key.</p>':apple?
      '<p>Sync this workspace between iPhone and iPad using the same Apple Account. Your sync records and recovery key are stored in your private iCloud database.</p>':
      isIOS&&!config&&!inheritedLink?
      '<p>Use iCloud between iPhone and iPad, or OneDrive to include Windows and Android. Both sync tasks, lists, journals, books, supported files, templates and preferences.</p>'+
      '<p class="hint">Your chosen account holds the encrypted workspace and its recovery key.</p>':
      googleAvailable&&!config?'<p>Choose OneDrive or Google Drive to sync between Windows and Android. Use the same provider and account on both devices. Its app folder holds your encrypted data and recovery key.</p>':
      '<p>Sync tasks, lists, journal entries, books, attachments, templates and preferences to your personal OneDrive. Sign in with the same Microsoft account to restore your workspace.</p>'+
      '<p class="hint">Anyone with access to the OneDrive app folder can recover its contents, including private journal text and files.</p>')+
      (config?.bound?'<p>Workspace files · '+(config.bound.textOnly?'UTF-8 text only':'Supported attachments')+'</p>':
        '<label>Files for a new workspace<select id="onedrive-files" aria-describedby="onedrive-files-help"><option value="all">Include supported attachments</option>'+
        '<option value="text"'+(requestTextOnly?' selected':'')+'>UTF-8 text attachments only</option></select></label>'+
        '<p class="hint" id="onedrive-files-help" data-setting-hint="onedrive-files"></p>')+
      '<p class="hint">Update Kritado on every device before syncing new attachments. Older versions cannot open the new file format.</p>'+
      '<label>Sync on this device<select id="onedrive-cadence" aria-describedby="onedrive-cadence-help">'+
      [['automatic','After changes · check every 15 seconds'],['minute','Every minute'],['five','Every 5 minutes'],['manual','Only when I choose Sync now']]
        .map(([value,label])=>'<option value="'+value+'"'+(value===cadence?' selected':'')+'>'+label+'</option>').join('')+
      '</select></label><p class="hint" id="onedrive-cadence-help" data-setting-hint="onedrive-cadence"></p>'+
      (!config&&reminderPrivacy?'<label class="check-label"><input type="checkbox" id="sync-privacy" aria-describedby="sync-privacy-help"'+
        (reminderPrivacy()?' checked':'')+'> Hide task titles in reminder notifications</label>'+
        '<p class="hint" id="sync-privacy-help">Choose what can appear on this device’s lock screen. Saved when you start connecting. <span aria-live="polite"></span></p>':'')+
      '<p id="onedrive-status" class="hint" role="status">'+escape(status)+'</p><div class="settings-controls">'+
      controls(apple,google)+'</div></div>');
    const privacy=document.querySelector('#sync-privacy');
    if(privacy){
      privacy.disabled=busy;
      const preview=document.querySelector('#sync-privacy-help span');
      privacy.onchange=()=>{preview.textContent='Example alert · '+(privacy.checked?'Task reminder':'Pick up milk');};
      privacy.onchange();
    }
    document.querySelector('#onedrive-cadence').onchange=event=>{
      const value=event.target.value;
      if(!cadences.has(value))return;
      localStorage.setItem(cadenceKey,value);cadence=value;stopTimer();schedule(0);
    };
    const files=document.querySelector('#onedrive-files');
    if(files)files.onchange=()=>{requestTextOnly=files.value==='text';};
  }
  // Keep an interrupted reset ticket in protected storage, separate from active
  // credentials. Disconnecting never silently resumes a remote deletion.
  const save=value=>native('oneDriveSave',{value:value||detachedReset?
    JSON.stringify({...value,...(detachedReset?{detachedReset}:{})}):''});
  async function bind(cloud,next){
    await native('syncRead',{workspace:cloud.workspace,keys:[],names:[]});
    inheritedLink=true;
    try{await save(next);}
    catch{throw Error('Connection setup was interrupted. Disconnect this device before trying again. Your records are safe.');}
    config=next;inheritedLink=false;unreadable=false;
  }
  function commitRecords(data){
    applying=(async()=>{
      if(data.drop.length)await beforeDrop?.(data.drop);
      const result=await native('commit',data);
      onApplied(data.upsert,data.drop);
      return result;
    })().finally(()=>{applying=null;});
    return applying;
  }
  // Queue user actions only during a local database write, never during a network request.
  function afterCommit(action){return applying?applying.then(action,()=>action()):action();}
  async function connect(interactive,provider){
    if(provider==='icloud'||config?.provider==='icloud'){
      const bound=config?.bound||restoredCloud;
      const drive=iCloudDrive(bound);
      const cloud=await openCloud(drive,bound,!bound&&requestTextOnly);
      const {folder,id,keyHash,textOnly}=cloud.bound;
      cloud.workspace='icloud:'+JSON.stringify([folder,id,keyHash,Boolean(textOnly)]);
      const next={provider:'icloud',bound:cloud.bound,fullWorkspace:true};
      await native('syncRead',{workspace:cloud.workspace,keys:[],names:[]});
      inheritedLink=true;restoredCloud=cloud.bound;
      await save(next);
      config=next;inheritedLink=false;restoredCloud=null;session=cloud;drive.bind(cloud.workspace);
      if(visible())open();
      return;
    }
    if(provider==='google'||config?.provider==='google'){
      if(!googleAvailable)throw Error('Google Drive is unavailable in this installation.');
      googleSigning=interactive;
      if(interactive){show('Finish signing in with Google, then return to Kritado.');if(visible())open();}
      try{
        await native('googleDriveAuthorize',{interactive});
        const drive=googleDrive(native,'',localStorage,interactive?chooseWorkspace:null);
        const cloud=await openCloud(drive,config?.bound,!config?.bound&&requestTextOnly);
        if(detachedReset?.generation===cloud.bound.id&&detachedReset.folder===cloud.bound.folder)
          throw Error('Finish the previous Google Drive cleanup before reconnecting this workspace.');
        await bind(cloud,{provider:'google',bound:cloud.bound,fullWorkspace:true});
        if(isWindows&&interactive)await native('googleDriveCommit');
        session=cloud;
      }catch(error){
        if(isWindows&&interactive)await native('googleDriveCancel').catch(()=>{});
        throw error;
      }finally{googleSigning=false;if(visible())open();}
      return;
    }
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
    await bind(cloud,next);session=cloud;
    if(visible())open();
  }
  async function clean(manual){
    const key='kritado.sync.cleanup.'+session.workspace;
    const last=Number(localStorage.getItem(key))||0;
    if(!manual&&Date.now()-last<86400000)return;
    const cursor=Number(localStorage.getItem(key+'.before'))||Infinity;
    const deadline=manual?Infinity:performance.now()+8000;
    const result=await compactSync({...session,canApply:()=>canApply()&&!document.hidden&&navigator.onLine!==false&&
      !followUp&&performance.now()<deadline},cursor,manual);
    localStorage.setItem(key,String(Date.now()));
    if(Number.isFinite(result.next))localStorage.setItem(key+'.before',String(result.next));
    else localStorage.removeItem(key+'.before');
    if(manual)show('Checked '+result.checked+' batches. Removed '+result.removed+' redundant batches.'+
      (result.next?' Choose Clean up again to continue.':''));
  }
  async function run(interactive=false,expand=false,manual=false,cleanup=false,provider){
    if(busy){if(manual||interactive)show('A sync operation is already in progress.');return;}
    if(cleanup&&needsDecision){show('Choose Sync now to review changes before cleaning up sync history.');return;}
    if(unreadable||disconnecting||config?.reset||(!interactive&&!expand&&!config?.fullWorkspace))return;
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
      // Save before sign-in so even the first incoming task uses the chosen privacy level.
      if(interactive&&!config&&setReminderPrivacy){
        const privacy=document.querySelector('#sync-privacy');
        if(!privacy||!visible())return;
        privacy.disabled=true;
        await setReminderPrivacy(privacy.checked);
        if(!visible())return;
      }
      if(interactive||!session||config?.provider==='icloud')await connect(interactive,provider);
      if(cleanup){show('Checking sync history…');await clean(true);return;}
      show('Syncing workspace…');
      const key='kritado.sync.updated.'+session.workspace;
      const cipher=compatibleWriter(session,()=>{
        if(!(interactive||manual||expand)||!confirm('Have you updated Kritado on every device using this workspace? Older versions may not read list notes, groups, list order or large files. Cancel to keep these changes on this device for now.'))return false;
        localStorage.setItem(key,'6');
        return true;
      },localStorage.getItem(key));
      const excluded=await syncTasks({...session,cipher,commitRecords,canApply,onProgress:show,
        resolveConflicts:interactive||manual||expand?resolveConflicts:undefined});
      if(needsDecision)pauseForReview(false);
      retryAt=0;show(excluded?'Other changes synced. “'+excluded+'” stayed on this device. '+(session.textOnly?'This workspace accepts UTF-8 text attachments.':'Replace the file with a supported format to sync it.'):'Synced at '+new Date().toLocaleTimeString());
      if(config?.provider==='icloud')return;
      try{await clean(false);}catch(error){
        if(error.bindingChanged)throw error;
        show('Workspace synced. History cleanup will retry. '+error.message);retryAt=Date.now()+(error.retryAfter||60)*1000;
      }
    }catch(error){
      if(config?.provider==='google'||error.bindingChanged)session=null;
      if(inheritedLink&&visible())open();
      if(error.needsDecision)pauseForReview(true);
      show(error.message);retryAt=error.needsDecision?0:Date.now()+(error.retryAfter||15)*1000;
    }finally{
      const privacy=document.querySelector('#sync-privacy');
      if(privacy)privacy.disabled=false;
      busy=false;schedule(followUp&&cadence==='automatic'?1500:cadences.get(cadence));
    }
  }
  async function clearGoogle(resume){
    if(busy||disconnecting||config?.provider!=='google'||!googleAvailable)return;
    if(detachedReset){show('Disconnect and finish the previous Google Drive cleanup first.');return;}
    if(!resume){
      const bound=config.bound;
      saveBeforeReset(async()=>{
        open();
        if(config?.bound?.id!==bound.id||config.bound.folder!==bound.folder||config.reset)return;
        if(busy){show('Backup saved. Let the current sync finish, then choose Clear Google Drive workspace again.');return;}
        if(!confirm('Permanently clear this workspace from Google Drive? Other devices will stop syncing it. Your local records and protected backup will stay.'))return;
        await clearGoogle(true);
      });
      return;
    }
    busy=true;stopTimer();
    try{
      const drive=googleDrive(native);
      await native('googleDriveAuthorize',{interactive:true});
      if(!config.reset){
        const cloud=await openCloud(drive,config.bound);
        const reset=await drive.prepareReset(cloud.bound);
        const next={...config,reset};
        await save(next);config=next;session=null;pauseForReview(false);
      }
      if(visible())open();
      show('Clearing the Google Drive workspace…');
      while(!await drive.resumeReset(config.reset))show('Removing the remaining files from Google Drive…');
      await save({provider:'google',disconnecting:true});
      await finishDisconnect(false,true);
      if(!disconnecting)show('Google Drive workspace cleared. Your records are on this device.');
    }catch(error){session=null;show(error.message);}finally{
      if(isWindows)await native('googleDriveCancel').catch(()=>{});
      busy=false;if(visible())open();schedule();
    }
  }
  async function finishPreviousReset(){
    if(config||!detachedReset||busy||!googleAvailable||!confirm('Finish permanently clearing the previously selected Google Drive workspace? Sign in to the account where you began. This device’s records will stay.'))return;
    busy=true;
    try{
      const drive=googleDrive(native);
      await native('googleDriveAuthorize',{interactive:true});
      while(!await drive.resumeReset(detachedReset))show('Removing the remaining files from Google Drive…');
      await native('oneDriveSave',{value:''});
      detachedReset=null;show('Previous Google Drive cleanup finished. Sync is off.');
    }finally{
      if(isWindows)await native('googleDriveCancel').catch(()=>{});
      else await native('googleDriveDisconnect').catch(()=>{});
      busy=false;if(visible())open();
    }
  }
  async function finishDisconnect(alreadyUnlinked=false,google=config?.provider==='google'){
    // A persisted, token-free marker makes both local cleanup steps restartable.
    disconnecting=true;config=google?{provider:'google',disconnecting:true}:{disconnecting:true};
    session=null;stopTimer();retryAt=0;pauseForReview(false);
    try{
      if(!alreadyUnlinked)await native('syncDisconnect');
      if(google)await native('googleDriveDisconnect');
      await save(null);
    }catch{
      show('Sync is off. Choose Finish disconnecting to clear the local connection.');
      return;
    }
    config=null;localStorage.removeItem(legacy);inheritedLink=false;restoredCloud=null;unreadable=false;disconnecting=false;backupReset=false;
    show(detachedReset?'Disconnected. Some Google Drive files may remain.':'Sync is off.');
  }
  // Sweep old deleted records in short, restartable passes, even for manual
  // sync. The native CAS also rejects stale work after a workspace change.
  async function sweep(workspace,binding){
    if(!workspace||config?.bound!==binding||disconnecting||config?.reset||document.hidden)return;
    if(!busy&&!applying&&!await pruneDeletedShadows({workspace}).catch(()=>false))return;
    setTimeout(()=>sweep(workspace,binding),500);
  }
  const initialized=(async()=>{
    if(trial)return;
    if(isIOS){available=await native('oneDriveCapability').catch(()=>false);if(!available)return;}
    if(!isIOS)googleAvailable=await native('googleDriveCapability').catch(()=>false)===true;
    const raw=await native('oneDriveRead');
    if(raw){
      const {detachedReset:ticket,...connection}=JSON.parse(raw);
      detachedReset=ticket||null;
      if(Object.keys(connection).length)config=connection;
      if(detachedReset&&!config)show('Disconnected. Some Google Drive files may remain.');
    }
    if(!config){
      const link=await native('syncLinkInfo');
      inheritedLink=Boolean(link);
      if(link&&!isIOS)show('Setup was interrupted. Disconnect this device to unlock restore and reconnect. Local records will stay.');
      if(link?.startsWith('icloud:')){
        const [folder,id,keyHash,textOnly]=JSON.parse(link.slice(7));
        restoredCloud={folder,id,keyHash,textOnly};
        show('Reconnect the original Apple Account to resume iCloud sync.');
      }
    }
    if(config){
      if(config.disconnecting){await finishDisconnect();return;}
      if(config.reset&&config.provider==='google'){show('Google Drive reset is unfinished. Choose Resume clearing Google Drive.');return;}
      if(config.fullWorkspace){
        // Bounded local maintenance works without a network or a usable token.
        // A concurrent edit can defer it safely to the next synchronization.
        const workspace=await native('syncLinkInfo');
        if(workspace)void sweep(workspace,config.bound);
        if(config.bound?.id&&localStorage.getItem(reviewKey)===config.bound.id){
          pauseForReview(true);
          show('Sync paused. Choose Sync now to review changes.');
          return;
        }
      }
      show(config.fullWorkspace?(cadence==='manual'?'Connected. Choose Sync now to check for changes.':'Resuming '+(config.provider==='icloud'?'iCloud':config.provider==='google'?'Google Drive':'OneDrive')+' sync…'):'Review the expanded workspace before resuming sync.');schedule(0);
    }
  })().catch(()=>{unreadable=true;show('Could not read the saved connection. Reopen Kritado to retry.');});
  async function action(name,isCurrent=()=>true){
    await initialized;
    if((name==='sync-open'||name==='sync-review')&&!isCurrent())return;
    if(!available){
      if(name==='sync-open')dialog(header('OneDrive sync','WORKSPACE')+
        '<p>OneDrive sync is unavailable in this iOS build. To move your workspace, export or restore a backup in Settings → Backups and imports.</p>');
      return;
    }
    try{
      if(name==='sync-open'){open();return;}
      if(trial)return;
      if(unreadable&&!['sync-disconnect','sync-backup-reset'].includes(name))return;
      if(busy&&name!=='sync-cancel'){show('Wait for the current operation to finish.');return;}
      if(name==='sync-review'&&needsDecision){
        open();
        await run(false,false,true);
        return;
      }
      if(name==='sync-finish-reset'){await finishPreviousReset();return;}
      if(name==='sync-expand'){await run(false,true);return;}
      if(name==='sync-cancel'&&signingIn&&mobileAuth){await native('oneDriveCancel');return;}
      if(name==='sync-icloud'){
        if(!isIOS||config||(inheritedLink&&!restoredCloud)||unreadable||localStorage.getItem(legacy))return;
        show('Checking iCloud availability…');
        const check=await native('iCloudTransfer',{action:'status'});
        if(check?.failure){show(check.failure);return;}
        if(!visible()||busy||config)return;
        if(!confirm('Connect to your private iCloud workspace? Saved tasks, journals and files on this device will merge with the workspace in your Apple Account.')){show('Sync is off.');return;}
        await run(true,false,false,false,'icloud');return;
      }
      if(name==='sync-google-reset'||name==='sync-google-reset-resume'){
        if(name==='sync-google-reset-resume'&&!config?.reset)return;
        await clearGoogle(Boolean(config?.reset));return;
      }
      if(name==='sync-google'){
        if(!googleAvailable||config&&config.provider!=='google'||inheritedLink||unreadable||busy||config?.reset)return;
        if(!config&&!confirm('Connect to Google Drive and merge the records saved on this device with the workspace in the account you choose? Its app folder will hold your encrypted data and recovery key.'))return;
        session=null;await run(true,false,false,false,'google');return;
      }
      if(name==='sync-connect'){
        if(config?.provider==='google'||inheritedLink&&!isIOS)return;
        if(config?.provider==='icloud'||restoredCloud)return;
        if(!config&&!confirm('Connect this workspace to OneDrive? Anyone with access to the OneDrive app folder can recover your journal, tasks and files.'))return;
        await run(true);return;
      }
      if(name==='sync-now'){await run(false,false,true);return;}
      if(name==='sync-clean'){if(config?.provider!=='icloud')await run(false,false,true,true);return;}
      if(name==='sync-backup-reset'&&isIOS&&backupReset&&!busy){
        const binding=await native('syncLinkInfo');
        saveBeforeReset(async()=>{
          if(busy||!binding||binding!==await native('syncLinkInfo'))return;
          open();
          if(!confirm('Your protected backup was saved. Reset this sync connection? Local records stay here. Pending deletions will no longer reach the previous account.'))return;
          busy=true;
          try{await save({disconnecting:true});await finishDisconnect();}
          catch(error){show(error.message);}
          finally{busy=false;if(visible())open();}
        });
        return;
      }
      if(name==='sync-disconnect'){
        if(!disconnecting&&!confirm(config?.reset?'Disconnect locally and pause cloud deletion? Some files may remain in Google Drive. You can finish clearing them later. Local records stay here.':isIOS?'Disconnect this device from workspace sync? Local records and cloud files are kept.':'Disconnect this device and discard its sync queue? Local records and cloud files are kept. Sync first to publish pending edits.'))return;
        busy=true;
        try{
          if(isIOS&&!disconnecting){
            // SQLite checks the queue and unlinks in one transaction, including widget writes.
            if(!await native('syncDisconnect',{keepPending:true})){
              backupReset=true;show('Saved on this device. Sync pending changes before disconnecting, or save a protected backup to reset the connection.');
              if(visible())open();
              return;
            }
            // With no database binding, iOS also clears leftover credentials on next launch.
          }
          const google=config?.provider==='google'||(!config&&googleAvailable&&(inheritedLink||unreadable));
          if(!isIOS&&!disconnecting){
            const previous=detachedReset;
            if(config?.reset)detachedReset=config.reset;
            try{await save({disconnecting:true,...(google?{provider:'google'}:{})});}
            catch(error){detachedReset=previous;throw error;}
          }
          await finishDisconnect(isIOS&&!disconnecting,google);
        }finally{busy=false;}
        if(visible())open();
      }
    }catch(error){show(error.message);}
  }
  addEventListener('online',()=>schedule(0));
  addEventListener('offline',stopTimer);
  addEventListener('focus',()=>schedule(0));
  addEventListener('kritado-native',event=>{if(event.detail?.event==='resumed')schedule(0);});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stopTimer();else schedule(0);});
  return {action,schedule(){
    if(config?.fullWorkspace&&!config.reset&&!needsDecision&&!unreadable)
      show(cadence==='manual'?'Saved on this device. Choose Sync now to send changes.':'Saved on this device. Waiting to sync.');
    schedule();
  },afterCommit};
}
