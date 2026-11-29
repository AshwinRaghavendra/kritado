// Run with two dedicated, isolated test builds (Windows 9323, Android 9324).
// The in-memory Graph transport accepts only the same app-folder requests as the live path.
import assert from 'node:assert/strict';
import {exerciseWorkspace,exerciseExcludedFile} from './verify-workspace-sync.mjs';
import {exerciseRepeatCleanup} from './verify-repeat-cleanup-sync.mjs';
import {setTimeout as delay} from 'node:timers/promises';

const repeatCleanup=process.argv.includes('--repeat-cleanup');
if(repeatCleanup&&['--live','--paired','--file-policy'].some(flag=>process.argv.includes(flag)))
  throw Error('Repeat cleanup uses two isolated test profiles and the offline Graph fixture.');

async function client(port){
  let loopback='127.0.0.1';
  const list=()=>fetch('http://'+loopback+':'+port+'/json/list',{signal:AbortSignal.timeout(5000)});
  let response;
  try{response=await list();}catch{loopback='[::1]';response=await list();}
  const targets=await response.json();
  const target=targets.find(t=>t.url==='https://kritado.local/index.html');
  if(!target)throw Error('Start the isolated test build on '+port);
  const socketURL=new URL(target.webSocketDebuggerUrl);
  socketURL.hostname=loopback;socketURL.port=String(port);
  const ws=new WebSocket(socketURL);
  await new Promise((ok,no)=>{ws.onopen=ok;ws.onerror=no;});
  let sequence=0;
  const pending=new Map();
  ws.onmessage=({data})=>{
    const message=JSON.parse(data),finish=pending.get(message.id);
    if(finish){pending.delete(message.id);finish(message);}
  };
  const run=(fn,...args)=>new Promise((ok,no)=>{
    const id=++sequence,timeout=setTimeout(()=>{pending.delete(id);no(Error('WebView timed out on '+port));},1500000);
    pending.set(id,message=>{
      clearTimeout(timeout);
      const error=message.error||message.result?.exceptionDetails;
      if(error)no(Error(error.exception?.description||error.text||error.message));else ok(message.result.result.value);
    });
    ws.send(JSON.stringify({id,method:'Runtime.evaluate',params:{expression:'('+fn.toString()+')(...'+JSON.stringify(args)+')',returnByValue:true,awaitPromise:true}}));
  });
  return {run,close:()=>ws.close()};
}
const windows=await client(Number(process.env.KRITADO_WINDOWS_QA_PORT||9323)),android=await client(Number(process.env.KRITADO_ANDROID_QA_PORT||9324));
const devices=[windows,android],runId=process.env.KRITADO_QA_RUN_ID||crypto.randomUUID(),live=process.argv.includes('--live');
if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(runId))throw Error('Invalid QA run ID.');
if(live)console.log('Isolated OneDrive QA prefix qa-'+runId+'-');
let files=[];
const restorePort=Number(process.env.KRITADO_RESTORE_QA_PORT)||0;
const expectedTasks=new Map();

async function init(device){
  await device.run(async live=>{
    const {native}=await import('/native.js');
    await native('widgetPreview',{source:'today'}); // Debug builds only.
    if(localStorage.getItem('kritado.onedrive.v1')||await native('oneDriveRead'))throw Error('Connected workspace detected. Use --paired only with explicit approval for two QA tasks.');
    const rows=await native('load');
    if(live){
      const {settingsDetails}=await import('/phase1.js');
      const defaults={id:'preferences',theme:'system',density:'comfortable',defaultList:'',reminderPrivacy:false,...settingsDetails({})};
      if(rows.some(r=>r.kind!=='settings'||Object.entries(r.value).some(([k,v])=>
        k==='welcomeSeen'?typeof v!=='boolean':JSON.stringify(v)!==JSON.stringify(defaults[k]))))
        throw Error('The live check requires an isolated installation with only default settings.');
    }
    if(rows.some(r=>r.kind!=='settings'&&!/^(j:)?syncqa-/.test(r.value.id)))throw Error('Use a dedicated empty test workspace.');
    if(!live){
      const demo=JSON.stringify({test:'synthetic vault check'});
      await native('oneDriveSave',{value:demo});
      try{if(await native('oneDriveRead')!==demo)throw Error('The OS-protected connection did not round-trip.');}
      finally{await native('oneDriveSave',{value:''});}
    }
    await native('syncDisconnect'); // Only this dedicated fixture's sync metadata.
    document.querySelector('#sheet[open] [data-action=welcome-finish]')?.click();
  },live);
  if(device===android){
    await device.run(async()=>{
      const {androidSignIn}=await import('/onedrive.js'),{oneDriveClientId}=await import('/sync-config.js');
      let challenge='',exchanges=0;
      await androidSignIn(oneDriveClientId,async(command,data)=>{
        if(command==='oneDriveSignIn'){
          const url=new URL(data.url);
          challenge=url.searchParams.get('code_challenge');
          if(url.searchParams.get('code_challenge_method')!=='S256'||url.searchParams.get('state')!==data.state)
            throw Error('Missing PKCE or state.');
          return {code:'test-return',state:data.state};
        }
        const form=new URLSearchParams(data.body);
        const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(form.get('code_verifier'))));
        const encoded=btoa(String.fromCharCode(...digest)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
        if(encoded!==challenge||form.get('code')!=='test-return')throw Error('PKCE verifier did not match.');
        exchanges++;
        return {body:JSON.stringify({access_token:'test',refresh_token:'test'})};
      });
      let rejected=false;
      try{await androidSignIn(oneDriveClientId,async command=>{
        if(command==='oneDriveHttp')exchanges++;
        return {code:'test-return',state:'unrelated'};
      });}catch{rejected=true;}
      if(!rejected||exchanges!==1)throw Error('An unrelated sign-in callback reached token exchange.');
    });
  }
  if(live){
    console.log('Opening the QA account on '+(device===android?'Android.':'Windows.'));
    await device.run(async()=>{
      const {native,isAndroid}=await import('/native.js');
      const {androidSignIn}=await import('/onedrive.js');
      const {oneDriveClientId}=await import('/sync-config.js');
      if(!isAndroid&&!window.qaToken){
        try{window.qaToken=await native('oneDriveResumeTestAccount');}catch{/* Fall back to the Microsoft picker. */}
      }
      window.qaToken??=isAndroid?await androidSignIn(oneDriveClientId):await native('oneDriveSignIn',{interactive:true});
    });
  }
  await device.run(async (id,live)=>{
    const {graphDrive,openCloud}=await import('/onedrive.js'),{syncTasks}=await import('/sync.js');
    window.qaFiles=new Map();window.qaOffline=false;
    const request=async(command,d)=>{
      if(command!=='oneDriveHttp')return (await import('/native.js')).native(command,d);
      if(window.qaOffline)throw Error('Test device offline');
      const url=new URL(d.url),path=url.pathname;
      if(path.includes('/file3-')){
        if(d.method==='GET'&&window.qaFileReads)window.qaFileReads.push(path);
        if(window.qaFailFile?.method===d.method&&--qaFailFile.remaining===0){
          window.qaFailFile=null;throw Error('Transfer interrupted');
        }
      }
      if(live){
        const prefix='qa-'+id+'-';
        if(path.includes('/approot:/'))url.pathname=path.replace('/approot:/','/approot:/'+prefix);
        const r=await (await import('/native.js')).native('oneDriveHttp',{...d,url:url.href});
        if(r.status===200&&path.endsWith('/children')){
          const page=JSON.parse(r.body);
          page.value=page.value.filter(item=>item.name.startsWith(prefix)).map(item=>({name:item.name.slice(prefix.length)}));
          return {...r,body:JSON.stringify(page)};
        }
        if(window.qaInterrupt&&d.method==='PUT'&&r.status>=200&&r.status<300){window.qaInterrupt=false;throw Error('Upload acknowledgement lost');}
        return r;
      }
      if(path.endsWith('/approot'))return {status:200,body:JSON.stringify({id:'folder',parentReference:{driveId:'drive'},cTag:'fixture-'+qaFiles.size})};
      if(path.endsWith('/children'))return {status:200,body:JSON.stringify({value:[...qaFiles.keys()].reverse().map(name=>({name}))})};
      const name=path.match(/approot:\/([^/]+):\/content$/)?.[1];if(!name)throw Error('Unexpected Graph operation.');
      if(d.method==='GET'&&window.qaDamaged&&name.startsWith('file3-')){
        window.qaDamaged=false;return {status:200,body:'AAAA'};
      }
      if(d.method==='GET')return {status:qaFiles.has(name)?200:404,body:qaFiles.get(name)||''};
      if(d.method!=='PUT'||url.searchParams.get('@microsoft.graph.conflictBehavior')!=='fail')throw Error('Unsafe Graph write.');
      if(qaFiles.has(name))return {status:409,body:''};
      qaFiles.set(name,d.body);
      if(window.qaInterrupt){window.qaInterrupt=false;throw Error('Upload acknowledgement lost');}
      return {status:201,body:'{}'};
    };
    const client=(await import('/sync-config.js')).oneDriveClientId;
    const drive=graphDrive(client,live?window.qaToken:{access_token:'synthetic',refresh_token:'synthetic',expires_in:3600},()=>{},request);
    delete window.qaToken;
    window.qaSync=async incoming=>{
      window.qaFiles=new Map(incoming);
      try{
        window.qaCloud??=await openCloud(drive);
        const excluded=await syncTasks({...qaCloud,async commitRecords(data){
          await request('commit',data);dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'workspaceChanged'}}));
        }});
        return {files:[...qaFiles],excluded};
      }catch(e){return {files:[...qaFiles],error:e.message};}
    };
    window.qaCloud=null;
  },runId,live);
}
async function sync(device,expected){
  const result=await device.run(incoming=>qaSync(incoming),files);
  files=result.files;
  if(expected)assert.match(result.error||'',expected);else assert.equal(result.error,undefined);
  return result.excluded;
}
async function seed(id){
  await windows.run(async id=>{
    const {native}=await import('/native.js'),{makeTask,dayKey}=await import('/model.js');
    await native('commit',{upsert:[{kind:'task',value:makeTask('Offline integration '+id,{id,notes:'Original note',planned:dayKey()})}],drop:[]});
    dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'workspaceChanged'}}));
  },id);
  await sync(windows);await sync(android);await delay(350);
}
async function edit(device,id,complete){
  await device.run(async(id,complete)=>{
    document.querySelector('[data-action=workspace-today]').click();
    const wait=async selector=>{for(let i=0;i<100;i++){const el=document.querySelector(selector);if(el)return el;await new Promise(ok=>setTimeout(ok,80));}throw Error('Missing '+selector);};
    const button=await wait('#agenda [data-action='+(complete?'complete':'task')+'][data-id="'+id+'"]');button.click();
    if(!complete){
      const form=await wait('#task-form');form.elements.notes.value='Edited offline on Windows '+id;
      form.elements.notes.dispatchEvent(new Event('input',{bubbles:true}));form.requestSubmit();
    }
    const {native}=await import('/native.js');
    for(let i=0;i<100;i++){
      const task=(await native('load')).find(r=>r.kind==='task'&&r.value.id===id)?.value;
      if(complete?task?.completed:task?.notes.includes('Edited offline'))return;
      await new Promise(ok=>setTimeout(ok,80));
    }
    throw Error('Local edit was not saved.');
  },id,complete);
}
async function panel(device){
  await device.run(async()=>{
    if(document.querySelector('#onedrive-panel'))return;
    const wait=async selector=>{for(let i=0;i<80;i++){const el=document.querySelector(selector);if(el)return el;await new Promise(ok=>setTimeout(ok,100));}throw Error('Missing '+selector);};
    document.querySelector('#sheet[open] [data-action=close]')?.click();
    (await wait('[data-action=settings]')).click();
    (await wait('[data-action=sync-open]')).click();
    await wait('#onedrive-status');
  });
}
async function network(device,offline){
  await device.run(offline=>{
    if(!window.qaRestoreNetwork){
      const target=window.chrome?.webview||MessagePort.prototype,original=target.postMessage;
      target.postMessage=function(raw,...rest){
        const message=typeof raw==='string'?JSON.parse(raw):raw;
        if(window.qaOffline&&message.command==='oneDriveHttp')throw Error('QA transport offline');
        return original.call(this,raw,...rest);
      };
      window.qaRestoreNetwork=()=>{target.postMessage=original;delete window.qaRestoreNetwork;delete window.qaOffline;};
    }
    window.qaOffline=offline;
  },offline);
}
async function round(device,offline=false){
  await panel(device);
  await device.run(async offline=>{
    const button=document.querySelector('[data-action=sync-now]');
    if(!button)throw Error('Connect OneDrive sync on both devices before starting the test.');
    const status=()=>document.querySelector('#onedrive-status')?.textContent||'';
    for(let i=0;i<150&&status().startsWith('Syncing');i++)await new Promise(ok=>setTimeout(ok,200));
    button.click();
    for(let i=0;i<300;i++){
      await new Promise(ok=>setTimeout(ok,200));
      const text=status();
      if(offline?text.includes('QA transport offline'):text.startsWith('Synced at'))return;
      if(!text.startsWith('Syncing')&&!text.includes('Preparing sync'))throw Error(text||'Missing sync status.');
    }
    throw Error('Timed out waiting for OneDrive.');
  },offline);
}
async function pairedTest(){
  for(const device of devices){
    await panel(device);
    await device.run(async()=>{
      await (await import('/native.js')).native('widgetPreview',{source:'today'});
      if(!document.querySelector('[data-action=sync-now]'))throw Error('Connect both Windows and Android to OneDrive first.');
    });
  }
  for(const first of devices){
    const order=first===windows?'Windows first':'Android first',second=first===windows?android:windows,id='syncqa-'+crypto.randomUUID();
    await windows.run(async(id,order)=>{
      const {makeTask,dayKey}=await import('/model.js'),{native}=await import('/native.js');
      const task=makeTask('QA OneDrive · '+order,{id,notes:'Original QA note',planned:dayKey()});
      await native('commit',{upsert:[{kind:'task',value:task}],drop:[]});
      dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'workspaceChanged'}}));
    },id,order);
    await round(windows);
    const lookup=device=>device.run(async id=>{
      const task=(await (await import('/native.js')).native('load')).find(r=>r.kind==='task'&&r.value.id===id)?.value;
      return task?{notes:task.notes,completed:task.completed}:null;
    },id);
    for(let i=0;i<10;i++){await round(android);if(await lookup(android))break;await delay(1000);}
    assert.equal((await lookup(android))?.notes,'Original QA note');
    for(const device of devices){
      await network(device,true);
      await device.run(()=>document.querySelector('#sheet [data-action=close]').click());
    }
    await edit(windows,id,false);await edit(android,id,true);
    assert.equal((await lookup(windows)).completed,0);
    assert.equal((await lookup(android)).notes,'Original QA note');
    for(const device of devices)await round(device,true);
    await network(first,false);await round(first);
    await network(second,false);await round(second);
    for(let i=0;i<10;i++){
      await round(first);await round(second);
      const w=await lookup(windows),a=await lookup(android);
      if(w?.completed&&a?.completed&&w.notes===a.notes)break;
      await delay(1000);
    }
    const w=await lookup(windows),a=await lookup(android);
    assert.equal(w.notes,'Edited offline on Windows '+id);assert(w.completed>0);assert.deepEqual(w,a);
    console.log(order+': verified live personal OneDrive convergence through the signed-in Windows and Android apps.');
  }
}
try{
  if(process.argv.includes('--paired')){
    await pairedTest();
  }else if(repeatCleanup){
    for(const device of devices)await init(device);
    await exerciseRepeatCleanup(windows,android,sync,runId);
  }else if(process.argv.includes('--file-policy')&&!live){
    for(const device of devices)await init(device);
    await exerciseExcludedFile(windows,android,sync,runId);
  }else{
  for(const device of devices)await init(device);
  for(const first of devices){
    const id='syncqa-'+crypto.randomUUID();
    await seed(id);
    for(const device of devices)await device.run(()=>{window.qaOffline=true;});
    await edit(windows,id,false);await edit(android,id,true);
    for(const device of devices){await sync(device,/offline/);await device.run(()=>{window.qaOffline=false;});}
    await first.run(()=>{window.qaInterrupt=true;});await sync(first,/acknowledgement lost/);await sync(first);
    const second=first===windows?android:windows;
    await sync(second);await sync(first);await sync(second);
    const states=[];
    for(const device of devices){
      states.push(await device.run(async id=>{
        const rows=await (await import('/native.js')).native('load');
        return rows.filter(r=>r.kind==='task'&&r.value.id===id).map(r=>[r.value.notes,r.value.completed]);
      },id));
    }
    assert.deepEqual(states[0],states[1]);assert.equal(states[0].length,1);
    assert.equal(states[0][0][0],'Edited offline on Windows '+id);assert(states[0][0][1]>0);
    expectedTasks.set(id,states[0][0]);
    assert(files.every(([,body])=>!body.includes('Edited offline')));
    console.log((first===windows?'Windows':'Android')+' first: offline note and completion converged after lost upload acknowledgement and repeated sync.');
  }
  const workspaceCheck=await exerciseWorkspace(windows,android,sync,runId,live);
  if(restorePort){
    const fresh=await client(restorePort);
    try{
      if(await fresh.run(async()=>(await (await import('/native.js')).native('load')).some(r=>r.kind==='task'||r.kind==='list')))
        throw Error('The recovery check needs an empty installation.');
      await init(fresh);await sync(fresh);
      for(const [id,expected] of expectedTasks){
        const actual=await fresh.run(async id=>{
          const task=(await (await import('/native.js')).native('load')).find(r=>r.kind==='task'&&r.value.id===id)?.value;
          return task&&[task.notes,task.completed];
        },id);
        assert.deepEqual(actual,expected);
      }
      await workspaceCheck.checkRestore(fresh);
      console.log('Fresh installation recovered the entire workspace and both edited notes and completion timestamps using only the account folder.');
    }finally{fresh.close();}
  }
  await workspaceCheck.checkDeletion();
  if(!live)await exerciseExcludedFile(windows,android,sync,runId);
  }
}finally{
  for(const device of devices){
    try{await device.run(()=>{window.qaRestoreNetwork?.();delete window.qaSync;delete window.qaCloud;delete window.qaCode;delete window.qaToken;});}finally{device.close();}
  }
}
