import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

const platform=process.argv[2];
const port=['windows','android'].includes(platform)?Number(process.env.KRITADO_VERIFY_PORT||(platform==='windows'?9323:9324)):0;
if(!port)throw new Error('Specify windows or android. Connect only to an isolated debug build.');
const persistOnly=process.argv.includes('--persistence');
const marker='Smoke test grocery list';
const url='http://127.0.0.1:'+port+'/json/list';
let target;
for(let i=0;i<30;i++){
  try{target=(await(await fetch(url)).json()).find(t=>t.url==='https://kritado.local/index.html');if(target)break;}catch{}
  await delay(400);
}
if(!target)throw new Error('The Kritado webview is not reachable on port '+port);
const ws=new WebSocket(target.webSocketDebuggerUrl.replace('localhost','127.0.0.1'));
await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true});});
let count=0;
const pending=new Map();
const exceptions=[];
ws.addEventListener('message',event=>{
  const msg=JSON.parse(event.data);
  if(msg.method==='Runtime.exceptionThrown')exceptions.push(msg.params.exceptionDetails);
  if(!msg.id||!pending.has(msg.id))return;
  const {resolve,reject,timeout}=pending.get(msg.id);clearTimeout(timeout);
  pending.delete(msg.id);
  if(msg.error)reject(new Error(msg.error.message));else resolve(msg.result);
});
function send(method,params={}){
  return new Promise((resolve,reject)=>{
    const budget=method==='Runtime.evaluate'&&(process.argv.length===3||process.argv.includes('--journal180-perf'))?150000:30000;
    const id=++count, timeout=setTimeout(()=>{pending.delete(id);reject(new Error(method+' timed out'));},budget);
    pending.set(id,{resolve,reject,timeout});ws.send(JSON.stringify({id,method,params}));
  });
}
function evaluate(fn,...args){
  return send('Runtime.evaluate',{expression:'('+fn.toString()+')('+args.map(a=>JSON.stringify(a)).join(',')+')',awaitPromise:true,returnByValue:true}).then(result=>{
    if(result.exceptionDetails)throw new Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text);
    return result.result.value;
  });
}
async function waitFor(selector){
  for(let i=0;i<40;i++){
    if(await evaluate(s=>!!document.querySelector(s),selector))return;
    await delay(120);
  }
  throw new Error('Missing element '+selector+' · '+await evaluate(()=>document.querySelector('#agenda')?.innerText));
}
const click=selector=>evaluate(s=>{const el=document.querySelector(s);if(!el)throw Error('Missing '+s);el.click();},selector);
const fill=(selector,value)=>evaluate((s,v)=>{const el=document.querySelector(s);if(!el)throw Error('Missing '+s);el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}));},selector,value);
const text=selector=>evaluate(s=>document.querySelector(s)?.innerText||'',selector);
const call=(command,data={})=>evaluate(async(c,d)=>(await import('/native.js')).native(c,d),command,data);
const submit=async id=>{await evaluate(id=>document.getElementById(id).requestSubmit(),id);await waitFor('#sheet:not([open])');};
const openSettings=async()=>{
  await evaluate(()=>{
    const trigger=[...document.querySelectorAll('[data-action=settings]')].find(el=>el.getClientRects().length);
    if(!trigger)throw Error('Settings is not reachable');
    trigger.click();
  });
  await waitFor('#settings-form');
};
async function openSettingsPanel(name){
  const panel='#settings-form .settings-section[data-panel='+name+']';
  await evaluate(selector=>{
    const summary=document.querySelector(selector+'>summary');
    if(!summary?.getClientRects().length)throw Error('Settings destination is not visible: '+selector);
    summary.click();
  },panel);
  await waitFor(panel+'[open]');
}
const screenshot=async name=>{
  const png=await send('Page.captureScreenshot',{format:'png'});
  await writeFile('.build/'+platform+'-'+name+'.png',Buffer.from(png.data,'base64'));
};

try{
  await send('Runtime.enable');
  await waitFor('#calendar-heading h1');
  if(process.argv.includes('--native-review')){
    const moduleZone=await evaluate(async()=>(await import('/windows-zones.js')).windowsZones.get('Nepal Standard Time'));
    assert.equal(moduleZone,'Asia/Katmandu');
    // Start the Windows test host with --today to exercise its shell launch path.
    assert.equal(await call('ready'),null,'A consumed startup action must not replay.');
    const task=await evaluate(async()=>(await import('/model.js')).makeTask('Native workspace validation'));
    const row={kind:'task',value:task};
    try{
      await call('commit',{upsert:[row],drop:[]});
      for(const invalid of [{drop:[]},{upsert:{},drop:[]}]){
        await assert.rejects(call('commit',{replace:true,...invalid}));
      }
      assert((await call('load')).some(r=>r.kind==='task'&&r.value.id===task.id),'Rejected replacement must preserve stored records.');
    }finally{
      await call('commit',{upsert:[],drop:[{kind:'task',id:task.id}]});
    }
    if(platform==='windows'){
      const {join}=await import('node:path');
      const {mkdir}=await import('node:fs/promises');
      const {execFileSync}=await import('node:child_process');
      assert(process.env.KRITADO_TEST_PROFILE,'Use a disposable Windows profile.');
      const folder=join(process.env.KRITADO_TEST_PROFILE,'incoming-shares');
      const intact=crypto.randomUUID(),damaged=crypto.randomUUID();
      await mkdir(folder,{recursive:true});
      try{
        const sample=JSON.stringify({event:'sharedContent',id:intact,subject:'Review sample',text:'One intact draft'});
        const encoded=execFileSync('powershell.exe',['-NoProfile','-Command',[
          'Add-Type -AssemblyName System.Security',
          '$bytes=[Text.Encoding]::UTF8.GetBytes($env:KRITADO_SAMPLE)',
          '$context=[Text.Encoding]::UTF8.GetBytes("Kritado workspace v1")',
          '[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect($bytes,$context,"CurrentUser"))'
        ].join(';')],{env:{...process.env,KRITADO_SAMPLE:sample},encoding:'utf8',windowsHide:true}).trim();
        await writeFile(join(folder,damaged+'.share'),'');
        await writeFile(join(folder,intact+'.share'),encoded);
        const pending=await call('sharedInbox');
        assert(pending.some(row=>row.event==='shareError'));
        assert(pending.some(row=>row.id===intact&&row.text==='One intact draft'));
      }finally{
        for(const id of [intact,damaged])await call('discardShared',{id});
      }
    }
    console.log(platform+': Rendered workspace, bundled time zones, one-shot activation and rejected workspace replacements passed.');
  }else if(process.argv.includes('--ms-todo-android')){
    assert.equal(platform,'android');assert.equal(process.env.KRITADO_TEST_DEVICE,'emulator-5554');
    const {execFileSync}=await import('node:child_process'),{join}=await import('node:path');
    const adb=join(process.env.ANDROID_HOME,'platform-tools','adb.exe'),file=process.env.KRITADO_TEST_PICKER_FILE;
    assert.match(file,/^kritado-sample-[a-f0-9]{32}\.json$/);
    const shell=(...args)=>execFileSync(adb,['-s',process.env.KRITADO_TEST_DEVICE,'shell',...args],{encoding:'utf8',windowsHide:true});
    assert.equal(shell('pm','list','packages','-e','app.kritado.planner').trim(),'package:app.kritado.planner.test');
    if(await evaluate(()=>!!document.querySelector('#sheet[open] #welcome-flow'))){
      await click('[data-action=welcome-finish]');await waitFor('#sheet:not([open])');
    }
    const connected=await evaluate(async()=>{
      const {native}=await import('/native.js');
      const rows=await native('load');
      window.importBaseline=new Map(rows.map(r=>[r.kind+'/'+r.value.id,JSON.stringify(r.value)]));
      return Boolean(await native('oneDriveRead'));
    });
    async function pickSample(){
      await openSettings();await openSettingsPanel('backups');await click('[data-action=ms-todo]');await waitFor('#ms-todo-file');
      await click('#ms-todo-file');
      let searched=false,typed=false,tapped=false,openedRoots=false;
      for(let i=0;i<16;i++){
        await delay(250);
        const capture='/data/local/tmp/'+file+'.xml';
        shell('uiautomator','dump',capture);
        let xml='';
        try{xml=shell('cat',capture);}catch{}finally{shell('rm','-f',capture);}
        const nodes=[...xml.matchAll(/<node\b[^>]+>/g)].map(m=>m[0]);
        // Confine taps to the system document picker. Filenames other than the
        // synthetic fixture stay inside this process and are never printed.
        const docs=nodes.filter(n=>/package="(?:com\.google\.android\.documentsui|com\.android\.documentsui)"/.test(n));
        const tap=node=>{
          const box=/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(node);
          shell('input','tap',String(Math.floor((+box[1]+ +box[3])/2)),String(Math.floor((+box[2]+ +box[4])/2)));
        };
        const target=docs.find(n=>n.includes('text="'+file+'"')||n.includes('content-desc="'+file+'"'));
        if(target){tap(target);tapped=true;break;}
        if(!searched){
          const search=docs.find(n=>/content-desc="Search"|resource-id="[^"]+:id\/option_menu_search"/.test(n));
          if(search){tap(search);searched=true;continue;}
        }else if(!typed&&docs.some(n=>n.includes('class="android.widget.EditText"'))){
          shell('input','text',file);shell('input','keyevent','KEYCODE_ENTER');typed=true;continue;
        }
        if(!searched&&!openedRoots){
          const roots=docs.find(n=>n.includes('content-desc="Show roots"'));
          if(roots){tap(roots);openedRoots=true;continue;}
        }
        if(openedRoots){const download=docs.find(n=>n.includes('text="Downloads"'));if(download)tap(download);}
      }
      assert(tapped,'The system picker did not show the exact synthetic fixture.');
      await waitFor('#ms-todo-apply');
    }
    const inventory=()=>evaluate(async()=>{
      const rows=await (await import('/native.js')).native('load');
      const keys=new Map(rows.map(r=>[r.kind+'/'+r.value.id,r.value]));
      const unchanged=[...window.importBaseline].every(([key,old])=>JSON.stringify(keys.get(key))===old);
      return {unchanged,added:rows.length-window.importBaseline.size};
    });
    await pickSample();
    assert.deepEqual(await inventory(),{unchanged:true,added:0});
    const reviewed=await evaluate(()=>[...document.querySelectorAll('#ms-todo-lists section')].map(s=>s.querySelector('label').textContent.trim()));
    assert.deepEqual(reviewed,['My Day','Groceries','Personal Projects']);
    await click('#sheet [data-action=close]');await waitFor('#sheet:not([open])');
    assert.deepEqual(await inventory(),{unchanged:true,added:0});
    if(connected){
      console.log('Android system picker and cancellation passed. Existing debug workspace has a Microsoft sync connection. Left all source and local records unchanged.');
    }else{
      await pickSample();
      // The tester explicitly selected this synthetic sample. Confirm any
      // ambiguous rows by handoff, as required on workspaces with previous imports.
      await evaluate(()=>{
        for(const d of document.querySelectorAll('#ms-todo-lists details'))d.open=true;
      });
      await delay(180);
      await evaluate(()=>{for(const box of document.querySelectorAll('#ms-todo-lists li input:not(:checked)'))box.click();});
      const counts=await text('#ms-todo-count'),parts=/^(\d+) new tasks? · (\d+) new lists?$/.exec(counts);
      assert(parts);const tasks=Number(parts[1]),lists=Number(parts[2]);
      if(tasks+lists){await click('#ms-todo-apply');await waitFor('#sheet:not([open])');}
      else{await click('#sheet [data-action=close]');await waitFor('#sheet:not([open])');}
      assert.deepEqual(await inventory(),{unchanged:true,added:tasks+lists});
      await pickSample();
      const skipped=await evaluate(()=>[...document.querySelectorAll('#ms-todo-lists section p.hint')].reduce((n,p)=>n+Number(/(\d+) already imported/.exec(p.textContent)?.[1]||0),0));
      assert.equal(skipped,18);assert.equal(await text('#ms-todo-count'),'0 new tasks · 0 new lists');
      await click('#sheet [data-action=close]');await waitFor('#sheet:not([open])');
      console.log('Android actual document picker passed: '+tasks+' new tasks, '+lists+' new lists, '+skipped+' left unchanged on a repeat import. Every pre-existing native record matched its baseline.');
    }
  }else if(process.argv.includes('--switcher')){
    assert.equal(platform,'windows');
    assert(process.env.KRITADO_TEST_PROFILE,'Use an isolated Windows profile');
    if(await evaluate(()=>!!document.querySelector('#sheet[open] #welcome-flow'))){
      await click('[data-action=welcome-finish]');await waitFor('#sheet:not([open])');
    }
    const times={};
    times.seed=await evaluate(async()=>{
      const {native}=await import('/native.js'), {makeTask}=await import('/model.js');
      const existing=await native('load');
      if(existing.some(r=>r.kind==='task'||r.kind==='list'))throw Error('This test needs an empty workspace.');
      const upsert=[], start=performance.now();
      const list='switcher-list';
      upsert.push({kind:'list',value:{id:list,name:'Switcher fixtures',color:'blue',sort:'title',sections:[]}});
      function task(id,title,fields){upsert.push({kind:'task',value:makeTask(title,{id,listId:list,...fields})});}
      task('parent','Parent',{});task('child','Child',{parentId:'parent'});task('leaf','Leaf',{parentId:'child'});
      task('important','Important later',{priority:true,due:'2090-01-03'});task('early','Early',{listId:'',due:'2090-01-01'});
      task('closing','Closing',{due:'2090-01-01',dueTime:'16:00'});
      for(let s=0;s<3;s++){
        const series='repeat-'+s;
        for(let n=0;n<1825;n++)task(series+':'+n,'Daily '+s,{series,repeat:'daily',occurrence:n,completed:Date.UTC(2015,0,1+n),nextId:series+':'+(n+1),notes:n===111?'History needle':''});
        task(series+':1825','Daily '+s,{series,repeat:'daily',occurrence:1825});
      }
      await native('commit',{upsert,drop:[]});return Math.round(performance.now()-start);
    });
    let start=Date.now();await send('Page.reload');await waitFor('[data-action=scope][data-id=switcher-list]');
    times.reload=Date.now()-start;
    times.nativeLoads=[];
    for(let i=0;i<3;i++)times.nativeLoads.push(await evaluate(async()=>{
      const {native}=await import('/native.js'),start=performance.now();
      await native('load');return Math.round(performance.now()-start);
    }));
    const navigate=id=>click('[data-action=scope][data-id="'+id+'"]');
    const count=id=>evaluate(id=>document.querySelectorAll('#agenda [data-action=task][data-id="'+id+'"]').length,id);
    const expand=id=>click('#agenda [data-action=expand-steps][data-id="'+id+'"]');
    await navigate('switcher-list');assert.equal(await count('child'),0);
    await expand('parent');assert.equal(await count('child'),1);assert.equal(await count('leaf'),0);
    await expand('child');assert.equal(await count('leaf'),1);
    await expand('parent');assert.equal(await count('leaf'),0);assert.equal(await count('child'),0);
    assert(await evaluate(async()=>{
      const {listHierarchy}=await import('/agenda.js');
      const rows=[{id:'a',parentId:'b'},{id:'b',parentId:'a'},{id:'moved',parentId:'a',listId:'elsewhere'},
        {id:'closed',completed:1},{id:'visible',parentId:'closed'},{id:'orphan',parentId:'unknown'}];
      const {parents}=listHierarchy(rows);
      return parents.size===1&&(parents.get('a')==='b'||parents.get('b')==='a');
    }));
    await click('[data-action=search]');await waitFor('#search-field');start=Date.now();
    await fill('#search-field','History needle');await waitFor('#search-results [data-action=task][data-id="repeat-0:111"]');
    times.search=Date.now()-start;await click('#sheet [data-action=close]');
    await navigate('deadlines');assert.deepEqual(await evaluate(()=>[...document.querySelectorAll('#agenda .task-body')].slice(0,3).map(b=>b.dataset.id)),['early','closing','important']);
    await navigate('completed');await click('[data-action=repeat-cleanup]');await waitFor('#repeat-preview');
    assert.match(await text('#repeat-preview'),/5475 completed/);
    const chooseSeries=value=>evaluate(value=>{
      const field=document.querySelector('#repeat-cleanup-form [name=series]');field.value=value;field.dispatchEvent(new Event('change',{bubbles:true}));
    },value);
    await chooseSeries('repeat-0');assert.match(await text('#repeat-preview'),/1825 completed/);
    await click('[data-action=repeat-trash]');await waitFor('#sheet:not([open])');
    assert.match(await text('#toast-text'),/1825 moved/);
    await click('#toast-undo');
    await waitFor('#toast-undo[hidden]');
    await click('[data-action=repeat-cleanup]');assert.match(await text('#repeat-preview'),/5475 completed/);
    start=Date.now();await click('[data-action=repeat-trash]');
    for(let i=0;i<240&&await evaluate(()=>document.getElementById('sheet').open);i++)await delay(100);
    await waitFor('#sheet:not([open])');times.cleanup=Date.now()-start;
    assert.match(await text('#toast-text'),/5475 moved/);
    await send('Page.reload');await waitFor('[data-action=scope][data-id=switcher-list]');
    const state=await evaluate(async()=>{
      const rows=(await (await import('/native.js')).native('load')).filter(r=>r.kind==='task').map(r=>r.value);
      return [rows.filter(t=>t.deleted&&t.completed).length,rows.filter(t=>t.series&&!t.deleted&&!t.completed).length];
    });
    assert.deepEqual(state,[5475,3]);await navigate('trash');
    const restore='#agenda [data-action=restore]';await waitFor(restore);await click(restore);
    await navigate('completed');await waitFor('#agenda .task-body');
    assert.equal(await evaluate(()=>document.querySelectorAll('#agenda .task-row.completed').length),1);
    await navigate('switcher-list');start=Date.now();
    await click('#agenda [data-action=complete][data-id="repeat-2:1825"]');
    await waitFor('#agenda .task-body[data-id="repeat-2:1826"]');times.nextOccurrence=Date.now()-start;
    assert.equal(exceptions.length,0);
    console.log('Windows switcher acceptance passed: nested collapse, deadlines, bulk cleanup, undo, restart, restore and 3 live successors.',times);
  }else if(process.argv.includes('--recurring-undo')){
    assert.equal(platform,'windows');assert(process.env.KRITADO_TEST_PROFILE);
    assert(!(await call('load')).some(r=>r.kind==='task'),'Use a fresh test profile.');
    if(await evaluate(()=>!!document.querySelector('#sheet[open] #welcome-flow')))await click('[data-action=welcome-finish]');
    const fixture=await evaluate(async()=>{
      const {makeTask,dayKey}=await import('/model.js'),{native}=await import('/native.js');
      const task=makeTask('Reopen my daily task',{repeat:'daily',planned:dayKey()});
      await native('commit',{upsert:[{kind:'task',value:task}],drop:[]});
      return task;
    });
    const successor=fixture.id+':1', complete='#agenda [data-action=complete][data-id="'+fixture.id+'"]';
    const openScope=async name=>{
      const selector='[data-action=scope][data-id="'+name+'"]';await waitFor(selector);await click(selector);await waitFor(complete);
    };
    const state=async(completed,hasNext)=>{
      for(let i=0;i<50;i++){
        const rows=await call('load'),task=rows.find(r=>r.kind==='task'&&r.value.id===fixture.id)?.value;
        if(task&&Boolean(task.completed)===completed&&rows.some(r=>r.kind==='task'&&r.value.id===successor)===hasNext)return;
        await delay(100);
      }
      throw Error('Expected durable completion and successor state did not arrive.');
    };
    await send('Page.reload');await openScope('inbox');await click(complete);await state(true,true);
    await openScope('completed');await click(complete);await state(false,false);
    await openScope('inbox');await click(complete);await state(true,true);
    await evaluate(async id=>{
      const {makeJournal,dayKey}=await import('/model.js'),{native}=await import('/native.js');
      await native('commit',{upsert:[{kind:'journal',value:makeJournal(dayKey(),{body:'Keep this link',taskIds:[id]})}],drop:[]});
    },successor);
    await send('Page.reload');await openScope('completed');await click(complete);await state(false,true);
    assert((await call('load')).some(r=>r.kind==='journal'&&r.value.taskIds?.includes(successor)));
    console.log('Windows reopens a recurring task, removes its untouched successor and preserves a journal-linked successor after restart.');
  }else if(process.argv.includes('--ms-todo')){
    assert.equal(platform,'windows');assert(process.env.KRITADO_TEST_PROFILE,'Use a fresh isolated test profile.');
    if(await evaluate(()=>!!document.querySelector('#sheet[open] #welcome-flow'))){
      await click('[data-action=welcome-finish]');await waitFor('#sheet:not([open])');
    }
    const file={exportedFrom:'Microsoft To Do',exportedAt:'2026-03-03T12:00:00Z',lists:[
      {name:'Copied list',tasks:[{title:'Test note',notes:'Body',dueDate:'2026-04-04',completed:true,subtasks:[{title:'First step',completed:true}]}]},
      {name:'Unchecked list',tasks:[{title:'Skip me',completed:false,subtasks:[]}]}
    ]};
    const asset=crypto.randomUUID();
    const bytes=Buffer.from(JSON.stringify(file));
    await call('commit',{upsert:[{kind:'attachment',value:{id:asset,name:'source.json',mime:'application/json',content:bytes.toString('base64'),size:bytes.length}}],drop:[]});
    const counts=async()=>(await call('load')).filter(r=>r.kind==='task'||r.kind==='list').length;
    assert.equal(await counts(),0);
    async function openPreview(){
      await openSettings();await openSettingsPanel('backups');
      await click('[data-action=ms-todo]');await waitFor('#ms-todo-file');
      assert(await evaluate(()=>!!document.getElementById('ms-todo-account')));
      // The native file dialog is the sole substituted boundary. Native asset
      // reads return the same file payload; all workspace writes go to SQLite.
      await evaluate(id=>{
        const host=chrome.webview,post=host.postMessage;
        host.postMessage=function(msg,...rest){
          if(msg.command==='pick'){
            host.postMessage=post;return post.call(this,{...msg,command:'asset',data:{id}});
          }
          return post.call(this,msg,...rest);
        };
        document.getElementById('ms-todo-file').click();
      },asset);
      await waitFor('#ms-todo-apply');
    }
    await openPreview();assert.equal(await counts(),0);
    await click('#sheet [data-action=close]');await waitFor('#sheet:not([open])');assert.equal(await counts(),0);
    await openPreview();await click('#ms-todo-lists section:nth-child(2) input');
    assert.match(await text('#ms-todo-count'),/1 new task · 1 new list/);
    await click('#ms-todo-apply');await waitFor('#sheet:not([open])');
    assert.equal(await counts(),2);
    const task=(await call('load')).find(row=>row.kind==='task').value;
    assert.equal(task.title,'Test note');assert.equal(task.notes,'Body');assert.equal(task.due,'2026-04-04');
    assert.equal(task.completed,Date.parse(file.exportedAt));assert.deepEqual(task.steps,[{text:'First step',done:true}]);
    await openPreview();assert.match(await text('#ms-todo-lists'),/1 already imported/);
    await click('#sheet [data-action=close]');await waitFor('#sheet:not([open])');assert.equal(await counts(),2);
    assert.equal(exceptions.length,0);
    await call('quitTestHost');
    console.log('Windows Microsoft To Do UI passed with a synthetic file, review, cancellation, selection, native persistence and repeat import.');
  }else if(process.argv.includes('--recovery')){
    const points=()=>call('recovery',{action:'list'});
    const existing=await points();
    if(platform==='windows')assert.deepEqual(existing,[], 'Use a fresh dedicated Windows test profile.');
    else for(const id of existing){
      const rows=JSON.parse(await call('recovery',{action:'read',id})).records;
      assert(rows.length===3&&rows.some(r=>r.kind==='task'&&r.value.title==='Recovery test'&&r.value.notes==='Version one')&&
        rows.some(r=>r.kind==='journal'&&r.value.title==='Field notes'&&['Two','Three','Four','Five'].includes(r.value.body))&&
        rows.some(r=>r.kind==='attachment'&&r.value.content==='TG9jYWwgZGF0YQ=='),
        'Use an isolated Android test installation with only recovery test fixtures.');
    }
    if(await evaluate(()=>!!document.querySelector('#sheet[open] #welcome-flow'))){
      await click('[data-action=welcome-finish]');await waitFor('#sheet:not([open])');
    }
    const fixture=await evaluate(async()=>{
      const {makeTask,makeJournal,dayKey}=await import('/model.js'),id=crypto.randomUUID();
      return [ {kind:'task',value:makeTask('Recovery test',{notes:'Version one'})},
        {kind:'journal',value:makeJournal(dayKey(),{title:'Field notes',body:'Original journal',attachments:[id]})},
        {kind:'attachment',value:{id,name:'note.txt',mime:'text/plain',content:'TG9jYWwgZGF0YQ=='}} ];
    });
    const encode=rows=>evaluate(async rows=>(await import('/model.js')).writeBackup(rows,false),rows);
    const nativeSave=async rows=>call('recovery',{action:'save',text:await encode(rows)});
    const read=async id=>JSON.parse(await call('recovery',{action:'read',id})).records;
    const wantedJournal=fixture[1].value;
    if(platform==='windows'){
      assert(process.env.KRITADO_TEST_PROFILE,'Use a fresh dedicated Windows profile before testing restore.');
      assert(!(await call('all')).some(r=>r.kind!=='settings'),'This test replaces only synthetic workspace data.');
      await call('commit',{upsert:fixture,drop:[]});
      await openSettings();await openSettingsPanel('backups');await click('[data-action=recovery-open]');
      await waitFor('#recovery-cadence');await evaluate(()=>{document.querySelector('#recovery-cadence').value='1';});
      await click('[data-action=recovery-schedule]');await waitFor('[data-action=recovery-review]');
      const first=(await points())[0];
      await click('[data-action=recovery-save]');
      for(let i=0;i<80&&await text('#toast-text')!=='Recovery point verified';i++)await delay(100);
      assert.equal(await text('#toast-text'),'Recovery point verified');
      assert.deepEqual(await points(),[first]);
      await call('commit',{upsert:[{kind:'journal',value:{...wantedJournal,body:'Changed after capture'}}],drop:[]});
      await click('[data-action=recovery-review]');await waitFor('[data-action=import-confirm]');
      assert.match(await text('#sheet-content'),/1 task and 0 lists/);
      assert((await call('all')).some(row=>row.value.body==='Changed after capture'));
      // Cancel in the interval between the user's confirmation and the last journal write.
      await evaluate(async()=>{
        const {Journal}=await import('/journal.js'), flush=Journal.prototype.flushAll;
        let resume;
        Journal.prototype.flushAll=()=>new Promise(resolve=>{resume=resolve;});
        try{
          document.querySelector('[data-action=import-confirm]').click();
          if(!resume)throw Error('Restore did not wait for journal writes.');
          document.querySelector('#sheet').close();
          resume(true);
          await new Promise(resolve=>setTimeout(resolve,0));
        }finally{Journal.prototype.flushAll=flush;}
      });
      await waitFor('#sheet:not([open])');
      assert((await call('all')).some(row=>row.value.body==='Changed after capture'),'Cancelled restore changed the workspace.');
      await openSettings();await openSettingsPanel('backups');await click('[data-action=recovery-open]');
      await waitFor('[data-action=recovery-review]');await click('[data-action=recovery-review]');await waitFor('[data-action=import-confirm]');
      await click('[data-action=import-confirm]');await waitFor('#sheet:not([open])');
      const restored=await call('all');
      assert(restored.some(row=>row.value.body==='Original journal'));
      assert(restored.some(row=>row.value.content===fixture[2].value.content));
      assert.deepEqual(await points(),[first]);
      await evaluate(()=>localStorage.setItem('kritado.recovery.checked','0'));
      await call('commit',{upsert:[{kind:'journal',value:{...wantedJournal,body:'Due while closed'}}],drop:[]});
      await send('Page.reload');
      for(let i=0;i<70;i++){await delay(100);try{if((await points()).length===2)break;}catch{}}
      const afterRestart=await points();
      assert.equal(afterRestart.length,2);
      assert((await read(afterRestart[0])).some(row=>row.value.body==='Due while closed'));
    }
    const ids=[];
    for(const version of ['Two','Three','Four','Five']){
      const rows=[fixture[0],{kind:'journal',value:{...wantedJournal,body:version}},fixture[2]];
      const id=await nativeSave(rows);
      assert.equal(await nativeSave(rows),id);
      assert.equal((await read(id)).find(row=>row.kind==='journal').value.body,version);
      ids.unshift(id);
    }
    assert.deepEqual(await points(),ids.slice(0,3));
    if(platform==='windows'){
      const {join}=await import('node:path');
      const {mkdir,rmdir,readFile,writeFile}=await import('node:fs/promises');
      const dir=join(process.env.KRITADO_TEST_PROFILE,'recovery'),stage=join(dir,'pending.tmp');
      await mkdir(stage);
      try{
        await assert.rejects(nativeSave([fixture[0],{kind:'journal',value:{...wantedJournal,body:'Blocked write'}},fixture[2]]));
      }finally{await rmdir(stage);}
      assert.deepEqual(await points(),ids.slice(0,3));
      const path=join(dir,ids[1]+'.point'),original=await readFile(path);
      assert(!original.includes(Buffer.from(wantedJournal.title)),'Windows recovery file must protect the journal title.');
      const damaged=Buffer.from(original);damaged[damaged.length-1]^=1;
      await writeFile(path,damaged);
      try{await assert.rejects(call('recovery',{action:'read',id:ids[1]}));}
      finally{await writeFile(path,original);}
      assert.equal((await read(ids[0])).find(row=>row.kind==='journal').value.body,'Five');
    }
    await assert.rejects(call('recovery',{action:'save',text:''}));
    await assert.rejects(call('recovery',{action:'read',id:ids[3]}));
    assert.deepEqual(await points(),ids.slice(0,3));
    assert((await read(ids[0])).some(row=>row.value.body==='Five'));
    const earlier=[fixture[0],{kind:'journal',value:{...wantedJournal,body:'Four'}},fixture[2]];
    await nativeSave(earlier);
    assert.equal((await points()).length,3);
    assert.deepEqual((await Promise.all((await points()).map(read))).map(rows=>rows.find(r=>r.kind==='journal').value.body),['Four','Five','Three']);
    await assert.rejects(call('recovery',{action:'erase',expected:'stale'}));
    const versions=await points();
    await openSettings();await openSettingsPanel('backups');await click('[data-action=recovery-open]');await waitFor('#recovery-cadence');
    await evaluate(()=>{document.getElementById('recovery-cadence').value='0';});
    await click('[data-action=recovery-schedule]');assert.deepEqual(await points(),versions);
    await click('[data-action=recovery-remove]');await waitFor('[data-action=recovery-erase]');
    await click('[data-action=recovery-open]');await waitFor('#recovery-cadence');
    assert.deepEqual(await points(),versions);
    await click('[data-action=recovery-remove]');await waitFor('[data-action=recovery-erase]');
    await click('[data-action=recovery-erase]');await waitFor('#recovery-cadence');
    assert.deepEqual(await points(),[]);assert.equal(await evaluate(()=>document.getElementById('recovery-cadence').value),'0');
    console.log(platform+': recovery file verification, duplicate suppression, three-version rotation and failed-save preservation passed.'+
      (platform==='windows'?' Scheduled capture, offline catch-up and actual journal/attachment restoration passed.':''));
  }else if(process.argv.includes('--journal-tag')){
    if(await evaluate(()=>!!document.querySelector('#sheet[open] #welcome-flow'))){
      await click('[data-action=welcome-finish]');await waitFor('#sheet:not([open])');
    }
    assert.equal(await call('journalWidgetTag'),'', 'Use a test profile with no active tag widget.');
    const {tag,entries}=await evaluate(async()=>{
      const {makeJournal}=await import('/model.js');
      const tag='Travel '+Date.now();
      return {tag,entries:['First','Second','Third','Fourth','','Unrelated'].map((title,i)=>
        makeJournal('2026-10-0'+(i+1),{title,body:'Private detail '+i,tags:[i===5?'QA personal':i===0?tag.toUpperCase():tag]}))};
    });
    const write=values=>call('commit',{upsert:values.map(value=>({kind:'journal',value})),drop:[]});
    const reload=async()=>{
      await evaluate(()=>{window.oldJournalTagPage=true;});await send('Page.reload');
      for(let i=0;i<80;i++){
        try{if(await evaluate(()=>!window.oldJournalTagPage&&!!document.querySelector('#calendar-heading h1')))return;}
        catch(error){if(!/context|navigat/i.test(error.message))throw error;}
        await delay(100);
      }
      throw Error('Journal tag fixture reload timed out.');
    };
    const launch=()=>evaluate(()=>dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'showJournalTag'}})));
    const timelineIds=()=>evaluate(()=>[...document.querySelectorAll('#journal-library-rows [data-action=journal-view-entry]')].map(button=>button.dataset.id));
    try{
      await write(entries.slice(0,4).concat(entries[5]));await reload();
      await launch();await waitFor('#widget-journal-tag');
      await evaluate(tag=>{
        const field=document.querySelector('#widget-journal-tag');
        field.value=[...field.options].find(option=>option.value.toLowerCase()===tag.toLowerCase()).value;
        field.dispatchEvent(new Event('change',{bubbles:true}));
      },tag);
      assert.equal(await text('[aria-label="Widget preview"]'),'2026-10-04 · Fourth\n2026-10-03 · Third\n2026-10-02 · Second');
      await click('[data-action=journal-tag-enable]');await waitFor('#sheet [data-action=journal-tag-disable]');
      assert.equal((await call('journalWidgetTag')).toLowerCase(),tag.toLowerCase());
      await write([entries[4],{...entries[3],tags:[]},{...entries[2],deleted:Date.now()}]);
      await reload();await launch();await waitFor('#journal-active-filters:not([hidden])');
      assert.deepEqual(await timelineIds(),[entries[4].id,entries[1].id,entries[0].id]);
      await click('[data-action=journal-tag-widget]');await waitFor('#sheet [data-action=journal-tag-disable]');
      assert.equal(await text('[aria-label="Widget preview"]'),'2026-10-05\n2026-10-02 · Second\n2026-10-01 · First');
      assert(!/Private detail|Unrelated/.test(await text('#sheet-content')));
      await click('[data-action=journal-tag-disable]');await waitFor('#sheet [data-action=journal-tag-enable]');
      assert.equal(await call('journalWidgetTag'),'');
      await click('#sheet [data-action=close]');await launch();await waitFor('#widget-journal-tag');
      assert.equal(exceptions.length,0);
      console.log(platform+': tag widget preview, explicit opt-in, future entries, retag, trash, filtered open and revoke passed.');
    }finally{
      await call('setJournalWidgetTag',{tag:''});
      await call('commit',{upsert:[],drop:entries.map(entry=>({kind:'journal',id:entry.id}))});
    }
  }else if(process.argv.includes('--journal-sticky')){
    if(await evaluate(()=>!!document.querySelector('#sheet[open] #welcome-flow'))){
      await click('[data-action=welcome-finish]');await waitFor('#sheet:not([open])');
    }
    const fixtures=await evaluate(async()=>{
      const {native}=await import('/native.js'),{makeJournal,dayKey,shiftDay}=await import('/model.js');
      const key=crypto.randomUUID(),today=dayKey(),day=shiftDay(today,-2);
      const photo={id:key+'-photo',name:'Photo.png',mime:'image/png',content:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9z8AAAAASUVORK5CYII='};
      const voice={id:key+'-voice',name:'Memo.webm',mime:'audio/webm',content:'GkXfo4E='};
      const entries=[makeJournal(day,{title:key,body:'https://example.org/agenda',attachments:[photo.id]}),
        makeJournal(today,{title:key,body:'Voice memo',attachments:[voice.id]}),
        makeJournal(today,{title:key,body:'https://invalid:pass@example.org',deleted:0})];
      const upsert=[...entries.map(value=>({kind:'journal',value})),...[photo,voice].map(value=>({kind:'attachment',value}))];
      await native('commit',{upsert,drop:[]});
      return {key,entries,today,drop:upsert.map(row=>({kind:row.kind,id:row.value.id}))};
    });
    const [first,second]=fixtures.entries;
    const field=id=>'.journal-text[data-journal-id="'+id+'"]';
    const launch=id=>evaluate(id=>dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'showJournalEntry',id}})),id);
    const reload=async()=>{
      await evaluate(()=>{window.kritadoVerificationReload=true;});
      await send('Page.reload');
      for(let i=0;i<100;i++){
        try {
          if(await evaluate(()=>!window.kritadoVerificationReload&&Boolean(document.querySelector('#calendar-heading h1'))))return;
        }catch(error){
          if(!/context|navigat/i.test(error.message))throw error;
        }
        await delay(100);
      }
      throw Error('The reloaded journal test workspace did not become ready.');
    };
    try{
      await reload();await launch(first.id);await waitFor(field(first.id));
      await click('.journal-card .editor-disclosure summary');
      await click('.journal-card [data-action=journal-sticky]');await waitFor('#sheet[open] [data-action=journal-pin]');
      assert.match(await text('#sheet-content'),platform==='windows'?/visible on your desktop/:/visible on your Home Screen/);
      if(platform==='windows')await click('[data-action=journal-pin]');
      else await click('#sheet [data-action=close]');
      await waitFor('#sheet:not([open])');
      await launch(second.id);await waitFor(field(second.id));
      await launch('j:missing-'+fixtures.key);
      assert(await evaluate(s=>Boolean(document.querySelector(s)),field(second.id)));
      await click('#journal-back');await click('[data-action=journal-search]');await fill('#journal-query',fixtures.key);
      const select=async(type,expected)=>{
        const ids=await evaluate(type=>{
          const select=document.querySelector('#journal-search-form [name=content]');
          select.value=type;select.dispatchEvent(new Event('change',{bubbles:true}));
          return [...document.querySelectorAll('#journal-search-results button')].map(button=>button.dataset.id);
        },type);
        assert.deepEqual(ids,expected);
      };
      await select('photo',[first.id]);await select('recording',[second.id]);await select('link',[first.id]);
      await fill('#journal-search-form [name=from]',fixtures.today);await select('link',[]);
      await call('commit',{upsert:[{kind:'journal',value:{...first,day:fixtures.today,body:'Edited after pinning'}}],drop:[]});
      await reload();await launch(first.id);await waitFor(field(first.id));
      assert.equal(await evaluate(s=>document.querySelector(s).value,field(first.id)),'Edited after pinning');
      await call('commit',{upsert:[{kind:'journal',value:{...first,deleted:Date.now()}}],drop:[]});
      await reload();await launch(second.id);await waitFor(field(second.id));await launch(first.id);
      assert(await evaluate(s=>Boolean(document.querySelector(s)),field(second.id)));
      assert.equal(exceptions.length,0);
      console.log(platform+': sticky-note consent, exact entry navigation, moved and trashed entries, and journal content filters passed.');
    }finally{await call('commit',{upsert:[],drop:fixtures.drop});}
  }else if(process.argv.includes('--templates-widgets')){
    if(await evaluate(()=>!!document.querySelector('#sheet[open] #welcome-flow'))){
      await click('[data-action=welcome-finish]');await waitFor('#sheet:not([open])');
    }
    const label='Template QA '+Date.now();
    const inspect=async(kind,predicate)=>(await call('load')).filter(row=>row.kind===kind).map(row=>row.value).find(predicate);
    const library=async()=>{await openSettings();await click('#settings-form [data-action=templates]');await click('.template-navigation [data-action=task-templates]');};
    await library();
    await click('[data-action=task-use-template][data-id="@starter/meeting"]');await waitFor('#capture-title');
    assert.equal(await evaluate(()=>document.getElementById('capture-template').value),'@starter/meeting');
    await fill('#capture-title',label+' meeting');
    await submit('capture-form');
    const meeting=await inspect('task',row=>row.title===label+' meeting');
    assert.equal(meeting.notes,'Desired outcome:');assert.equal(meeting.steps.length,3);
    assert(meeting.steps.every(step=>!step.done));
    await library();await click('[data-action=task-template-edit]');
    await fill('#task-template-name',label);await fill('#task-template-form [name=title]',label+' custom task');
    await fill('#task-template-form [name=steps]','First\nSecond');
    await fill('#task-template-form [name=notes]','Original');await fill('#task-template-form [name=tags]','review, work');
    await evaluate(()=>document.getElementById('task-template-form').requestSubmit());
    await waitFor('.journal-template-row [data-action=task-template-edit]');
    const custom=await inspect('template',row=>row.name===label);
    await click('[data-action=task-use-template][data-id="'+custom.id+'"]');await submit('capture-form');
    await library();await click('[data-action=task-template-edit][data-id="'+custom.id+'"]');
    await fill('#task-template-form [name=notes]','Edited prompts');
    await evaluate(()=>document.getElementById('task-template-form').requestSubmit());await waitFor('.template-navigation');
    const copy=await inspect('task',row=>row.title===label+' custom task');
    assert.equal(copy.notes,'Original');assert.deepEqual(copy.tags,['review','work']);
    assert.equal((await inspect('template',row=>row.id===custom.id)).notes,'Edited prompts');
    await click('.template-navigation [data-action=journal-template]');
    assert.equal(await evaluate(()=>document.querySelectorAll('[data-action=journal-use-template]:not([data-personal])').length),7);
    await click('[data-action=journal-use-template][data-id=morning]');
    await waitFor('#journal-pane.editing-entry .journal-text');
    const prompt=await evaluate(()=>document.querySelector('.journal-text').value);
    assert.match(prompt,/What matters today/);
    const launch=event=>evaluate(event=>dispatchEvent(new CustomEvent('kritado-native',{detail:{event}})),event);
    await launch('quickAdd');await waitFor('#sheet[open] #capture-title');
    await launch('writeJournal');await waitFor('#sheet:not([open])');await waitFor('#journal-pane.editing-entry .journal-text');
    assert.equal(await evaluate(()=>document.querySelector('.journal-text').value),'');
    assert.equal(exceptions.length,0,exceptions.map(x=>x.text).join('\n'));
    console.log(platform+': starter task and journal templates, custom template edits, independent task copies, and both widget launch destinations passed.');
  }else if(process.argv.includes('--calendar-intake-time')){
    if(await evaluate(()=>!!document.querySelector('#sheet[open] #welcome-flow'))){
      await click('[data-action=welcome-finish]');await waitFor('#sheet:not([open])');
    }
    const uid=crypto.randomUUID();
    try{
      await send('Emulation.setTimezoneOverride',{timezoneId:'America/Vancouver'});
      const rows=Array.from({length:52},(_,i)=>['BEGIN:VEVENT','UID:'+uid+'-'+i,'SUMMARY:Invite '+i,
        'DTSTART:20251102T093000Z','END:VEVENT'].join('\r\n'));
      const ics=['BEGIN:VCALENDAR','VERSION:2.0',...rows,'END:VCALENDAR'].join('\r\n');
      await evaluate(text=>dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'sharedContent',mime:'text/calendar',text}})),ics);
      await waitFor('#calendar-import-options input');
      await click('#calendar-select-every');assert(await evaluate(()=>document.querySelector('[data-action=confirm-tasks]').disabled));
      await click('#calendar-more-events');await click('#calendar-import-options label:last-child input');
      assert.equal(await text('[data-action=confirm-tasks]'),'Import 1 task');
      await click('[data-action=confirm-tasks]');await waitFor('#sheet:not([open])');
      const imported=(await call('load')).filter(r=>r.value.title==='Invite 51').at(-1)?.value;
      assert(imported?.calendarSource);assert.equal(imported.plannedTime,'01:30');assert.equal(imported.createdZone.name,'America/Vancouver');
      assert.equal(imported.calendarStart.instant,Date.parse('2025-11-02T09:30:00Z'));
      const open=()=>evaluate(id=>dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'showTask',id}})),imported.id);
      await open();await waitFor('#task-form');
      await fill('#task-form textarea[name=notes]','Saved draft before travelling');
      await click('#sheet [data-action=close]');await waitFor('#sheet:not([open])');
      await send('Emulation.setTimezoneOverride',{timezoneId:'Asia/Kathmandu'});
      await open();await waitFor('#task-form');
      assert.equal(await evaluate(()=>document.querySelector('#task-form [name=plannedTime]').value),'15:15');
      assert.equal(await evaluate(()=>document.querySelector('#task-form [name=notes]').value),'Saved draft before travelling');
      await fill('#task-form textarea[name=notes]','Preserve the meeting instant');
      await send('Emulation.setTimezoneOverride',{timezoneId:'UTC'});
      await submit('task-form');
      const task=(await call('load')).find(r=>r.value.id===imported.id).value;
      assert.deepEqual(task.calendarStart,imported.calendarStart);assert.equal(task.plannedTime,'01:30');
      await send('Emulation.setTimezoneOverride',{timezoneId:'Asia/Kathmandu'});
      await open();await click('#task-form [data-action=calendar-handoff]');await waitFor('#event-form');
      assert.equal(await evaluate(()=>document.querySelector('#event-form [name=time]').value),'15:15');
      await click('#sheet [data-action=close]');await waitFor('#sheet:not([open])');
      assert.equal(exceptions.length,0,exceptions.map(x=>x.text).join('\n'));
      console.log(platform+': selected one event from 52, saved across time-zone travel, and reopened its device calendar handoff at the correct local time.');
    }finally{await send('Emulation.setTimezoneOverride',{timezoneId:''});}
  }else if(process.argv.includes('--sharing-integrations')){
    const launch=event=>evaluate(event=>dispatchEvent(new CustomEvent('kritado-native',{detail:event})),event);
    if(await evaluate(()=>!!document.querySelector('#sheet[open] #welcome-flow'))){
      await click('[data-action=welcome-finish]');await waitFor('#sheet:not([open])');
    }
    if(process.argv.includes('--received-intent')){
      await waitFor('#sheet[open] #intake-form');
      assert.equal(await evaluate(()=>document.querySelector('#intake-form [name=title]').value),'KritadoShareQA');
      assert.equal(await evaluate(()=>document.querySelector('#intake-form [name=body]').value),'SharedViaAndroid');
      await submit('intake-form');
    }
    const key=Date.now().toString(16),title='Share review '+key;
    for(const mode of ['task','journal','note']){
      const receipt=crypto.randomUUID();
      const mail='Subject: '+title+'\r\nContent-Type: multipart/alternative; boundary="A"\r\n\r\n--A\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\nFirst line\r\nCaf=C3=A9\r\n--A--';
      const event={event:'sharedContent',mime:'message/rfc822',text:mail,id:receipt};
      await launch(event);await waitFor('#sheet[open] #intake-form');
      assert.equal(await evaluate(()=>document.querySelector('#intake-form [name=title]').value),title);
      await fill('#intake-form [name=destination]',mode);
      await submit('intake-form');
      // A host may replay its pending inbox after an interruption between commit and acknowledgement.
      await launch(event);
      const item=(await call('load')).find(r=>r.value.id===(mode==='task'?receipt:'j:'+receipt))?.value;
      assert(item);assert.equal(item.title,title);
      assert.equal(mode==='task'?item.notes:item.body,'First line\nCafé');
      if(mode==='note')assert(item.tags.includes('saved-note'));
      assert.equal(await evaluate(()=>document.querySelector('#sheet').open),false);
    }
    const calendar='BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:'+key+'@example.test\r\nDTSTART;VALUE=DATE:20261210\r\nSUMMARY:Calendar '+key+'\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n';
    const drop=()=>evaluate(text=>{
      const dt=new DataTransfer();dt.items.add(new File([text],'Invited.ics',{type:'text/calendar'}));
      document.body.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));
    },calendar);
    await drop();await waitFor('#sheet[open] [data-action=confirm-tasks]');
    assert.match(await text('#sheet'),/1 new tasks/);await click('[data-action=confirm-tasks]');await waitFor('#sheet:not([open])');
    await drop();await waitFor('#sheet[open]');assert.match(await text('#sheet'),/0 new tasks · 1 duplicates/);
    await click('#sheet-header [data-action=close],#sheet .sheet-header [data-action=close]');await waitFor('#sheet:not([open])');
    const converted=await evaluate(async()=>(await import('/handoff.js')).sharedContent({mime:'text/html',text:'<p>Quarterly &amp; annual</p><p>Second line</p>'}));
    assert.equal(converted.body,'Quarterly & annual\nSecond line');
    assert.equal(exceptions.length,0,exceptions.map(x=>x.text).join('\n'));
    console.log(platform+': shared email → task, journal, note; UTF-8 decoding; safe HTML; idempotent replay; dropped calendar review/import and duplicate detection passed.');
  }else if(process.argv.includes('--focused-views')){
    if(await evaluate(()=>!!document.querySelector('#sheet[open] #welcome-flow'))){
      await click('[data-action=welcome-finish]');await waitFor('#sheet:not([open])');
    }
    const fixture=await evaluate(async()=>{
      const {makeTask,makeJournal,dayKey,shiftDay}=await import('/model.js');
      const {native}=await import('/native.js');
      const day=dayKey(), other=shiftDay(day,1), list=crypto.randomUUID();
      const task=makeTask('Visit the studio',{planned:day,listId:list});
      const alarm=makeTask('Call at noon',{reminder:day+'T12:00',extraReminders:[day+'T14:00']});
      const overdue=makeTask('Review the earlier deadline',{due:shiftDay(day,-1)});
      const pick=makeTask('Prepare for today’s meeting',{dailySelection:day});
      const unrelated=makeTask('Tomorrow only',{planned:other});
      const first=makeJournal(day,{title:'Morning note',created:1000});
      const last=makeJournal(day,{title:'Evening note',created:2000});
      const records=[{kind:'list',value:{id:list,name:'Studio',color:'indigo'}},
        ...[task,alarm,overdue,pick,unrelated].map(value=>({kind:'task',value})),...[last,first].map(value=>({kind:'journal',value}))];
      await native('commit',{upsert:records,drop:[]});
      return {day,list,task:task.id,alarm:alarm.id,alarmTitle:alarm.title,overdue:overdue.id,overdueTitle:overdue.title,pick:pick.id,pickTitle:pick.title,unrelated:unrelated.id,first:first.id,last:last.id,
        drop:records.map(({kind,value})=>({kind,id:value.id}))};
    });
    const selector=(action,id)=>'[data-action="'+action+'"][data-id="'+id+'"]';
    const visible=selector=>evaluate(s=>[...document.querySelectorAll(s)].some(el=>el.getClientRects().length),selector);
    const activate=selector=>evaluate(s=>{
      const element=[...document.querySelectorAll(s)].find(el=>el.getClientRects().length);
      if(!element)throw Error('No visible control: '+s);
      element.click();
    },selector);
    const navigate=async selector=>{
      if(!await visible(selector))await activate('button[aria-controls=rail]');
      await activate(selector);
    };
    const agendaMenu=async action=>{
      const button='#agenda [data-action='+action+']';
      if(!await visible(button))await activate('#agenda .action-disclosure summary');
      await activate(button);
    };
    try{
      await send('Page.reload');await waitFor(selector('scope',fixture.list));
      await navigate(selector('scope',fixture.list));
      assert(await evaluate(()=>document.documentElement.classList.contains('focused-list')&&document.querySelector('#calendar').hidden));
      await waitFor('#agenda '+selector('task',fixture.task));
      const guides=await evaluate(sel=>{
        const rect=element=>element.getBoundingClientRect();
        const task=document.querySelector(sel).querySelector('.task-title');
        const input=document.querySelector('#inline-title'), mark=rect(task.closest('.task-row').querySelector('.check span'));
        return {heading:rect(document.querySelector('#calendar-heading h1')).left,title:rect(task).left,
          capture:rect(input).left+parseFloat(getComputedStyle(input).paddingInlineStart),
          firstLine:rect(task).top+parseFloat(getComputedStyle(task).lineHeight)/2,check:mark.top+mark.height/2,
          stage:rect(document.querySelector('.stage')).right,tools:rect(document.querySelector('.top-actions')).right};
      },'#agenda '+selector('task',fixture.task));
      assert(Math.abs(guides.title-guides.capture)<1&&Math.abs(guides.stage-guides.tools)<1&&
        Math.abs(guides.check-guides.firstLine)<1.5,JSON.stringify(guides));
      assert.equal(await evaluate(s=>!!document.querySelector('#agenda '+s),selector('task',fixture.alarm)),false);
      await click('#agenda '+selector('task',fixture.task));await waitFor('#sheet[open].task-editor');
      const bounds=await evaluate(()=>{
        const box=document.querySelector('#sheet').getBoundingClientRect();
        return {left:box.left,top:box.top,right:box.right,bottom:box.bottom,width:innerWidth,height:innerHeight};
      });
      assert(Math.abs(bounds.left)<1&&Math.abs(bounds.top)<1&&Math.abs(bounds.right-bounds.width)<1&&
        Math.abs(bounds.bottom-bounds.height)<1,JSON.stringify(bounds));
      await click('#sheet [data-action=close]');
      const draftTitle='Draft for Studio '+fixture.list;
      await fill('#inline-title',draftTitle);
      await navigate('[data-action=workspace-today]');
      assert(Math.abs(guides.heading-await evaluate(()=>document.querySelector('#calendar-heading h1').getBoundingClientRect().left))<1);
      assert.equal(await evaluate(()=>document.querySelector('#inline-title').value),'');
      await waitFor('#drafts-button:not([hidden])');await activate('#drafts-button');
      await evaluate(label=>{
        const draft=[...document.querySelectorAll('#sheet li')].find(item=>item.querySelector('strong')?.textContent===label);
        if(!draft)throw Error('List draft unavailable');
        draft.querySelector('[data-action=open-draft]').click();
      },draftTitle);
      await waitFor('#sheet:not([open])');
      assert.equal(await text('#calendar-heading h1'),'Studio');
      assert.equal(await evaluate(()=>document.querySelector('#inline-title').value),draftTitle);
      await fill('#inline-title','');await navigate('[data-action=workspace-today]');
      await waitFor('#agenda '+selector('task',fixture.overdue));await waitFor('#agenda '+selector('task',fixture.alarm));
      await navigate('[data-action=open-calendar]');
      await click(selector('date',fixture.day));await waitFor('#calendar-day-heading');
      await waitFor('#agenda '+selector('task',fixture.alarm));
      await waitFor('#agenda '+selector('task',fixture.pick));
      assert.equal(await evaluate(s=>!!document.querySelector('#agenda '+s),selector('task',fixture.unrelated)),false);
      assert.equal(await evaluate(s=>!!document.querySelector('#agenda '+s),selector('task',fixture.overdue)),false);
      await agendaMenu('share');await waitFor('#share-form');
      const shared=await evaluate(()=>document.querySelector('#share-form').preview.rows.map(row=>row.title));
      assert.equal(shared.filter(title=>title===fixture.alarmTitle).length,1);
      assert(shared.includes(fixture.pickTitle)&&!shared.includes(fixture.overdueTitle));
      await click('#sheet [data-action=close]');
      await agendaMenu('bulk');await waitFor('#bulk-form');
      const choices=await evaluate(()=>Array.from(document.querySelectorAll('#bulk-form [name=task]'),input=>input.value));
      assert.equal(choices.filter(id=>id===fixture.alarm).length,1);
      assert(choices.includes(fixture.pick)&&!choices.includes(fixture.overdue)&&!choices.includes(fixture.unrelated));
      await click('#sheet [data-action=close]');
      const date=await text('#calendar-heading .heading-date');
      await click(selector('calendar-layer','journal'));
      const ids=await evaluate(()=>[...document.querySelectorAll('#calendar-journal .journal-timeline-entry')].map(b=>b.dataset.id));
      assert(ids.includes(fixture.first)&&ids.indexOf(fixture.first)<ids.indexOf(fixture.last));
      assert(await evaluate(()=>document.querySelector('#agenda').hidden));
      await click('#calendar-journal '+selector('journal-view-entry',fixture.first));await waitFor('#journal-heading');
      await click('[data-action=journal-back]');await waitFor('#calendar-journal:not([hidden])');
      assert.equal(await text('#calendar-heading .heading-date'),date);
      await click(selector('calendar-layer','tasks'));assert.equal(await text('#calendar-heading .heading-date'),date);
      await click('[data-action=calendar-grid]');await waitFor('.month-grid');
      assert.equal(await evaluate(()=>!!document.querySelector('.journal-marker')),false);
      await click(selector('calendar-layer','journal'));await waitFor(selector('date',fixture.day)+' .journal-marker');
      assert.equal(await evaluate(()=>!!document.querySelector('#calendar .marker.plan')),false);
      await navigate('[data-action=journal-open], [data-action=scope][data-id=journal]');
      await waitFor('#journal-library:not([hidden]) '+selector('journal-view-entry',fixture.last));
      const timeline=await evaluate(()=>Array.from(document.querySelectorAll('#journal-library .journal-timeline-entry'),button=>button.dataset.id));
      assert(timeline.includes(fixture.first)&&timeline.indexOf(fixture.last)<timeline.indexOf(fixture.first));
      await activate('#journal-library '+selector('journal-view-entry',fixture.first));
      await waitFor('.journal-text[data-journal-id="'+fixture.first+'"]');
      assert.equal(await evaluate(()=>document.querySelectorAll('#journal-entries .journal-card').length),1);
      await activate('#journal-back');
      await waitFor('#journal-library:not([hidden])');
      assert.equal(exceptions.length,0);
      console.log(platform+': list isolation, draft recovery, full-screen editing, matching day/share/bulk membership, journal ordering and return navigation passed.');
    }finally{await call('commit',{upsert:[],drop:fixture.drop});}
  }else if(process.argv.includes('--navigation')){
    const original=(await call('load')).find(row=>row.kind==='settings'&&row.value.id==='preferences');
    const prefix='nav-'+Date.now(), filterId=prefix+'-filter';
    const lists=Array.from({length:24},(_,index)=>({kind:'list',value:{
      id:prefix+'-'+index,name:'Navigation fixture '+index,group:'Navigation group',favorite:index===0,color:'indigo'
    }}));
    const scope=id=>'#rail [data-action="scope"][data-id="'+id+'"]';
    const pinned=scope(lists[0].value.id), grouped=scope(lists[1].value.id);
    const opener='.mobile-nav [data-action=toggle-rail]';
    const settings='#rail [data-action=settings]';
    const journal='#rail [data-action=journal-open],#rail [data-action=scope][data-id=journal]';
    const calendar='#rail [data-action=open-calendar],#rail [data-action=journal-month]';
    const visible=selector=>evaluate(s=>Array.from(document.querySelectorAll(s)).some(el=>
      el.getClientRects().length&&!el.closest('details:not([open])')),selector);
    const group=async(selector,open)=>{
      await evaluate((s,open)=>{
        const details=document.querySelector(s)?.closest('details');
        if(!details)throw Error('Missing navigation group for '+s);
        if(details.open!==open)details.querySelector('summary').click();
      },selector,open);
    };
    const size=width=>send('Emulation.setDeviceMetricsOverride',{width,height:680,deviceScaleFactor:1,mobile:false});
    const chooseHome=async home=>{
      await click(await visible(settings)?settings:'.mobile-settings');
      await waitFor('#settings-form');
      await fill('#settings-form [name=home]',home);
      await submit('settings-form');
      await waitFor('html[data-home='+home+']');
    };
    const filter='#rail [data-action=apply-filter][data-id="'+filterId+'"]';
    try{
      await call('commit',{upsert:[...lists,{kind:'settings',value:{...original?.value,id:'preferences',
        home:'both',welcomeSeen:true,carry:'show',filters:[{id:filterId,name:'Navigation filter',status:'open'}]}}],drop:[]});
      await size(1150);await send('Page.reload');await waitFor(pinned);
      assert(await visible(pinned),'Pinned list is directly accessible');
      assert.equal(await evaluate(s=>document.querySelectorAll(s).length,pinned),1);
      assert(!await visible(grouped),'Named groups start folded');
      assert(await evaluate(s=>document.querySelector(s).closest('details').querySelector('summary').textContent.includes('Navigation group'),grouped));
      await group(grouped,true);assert(await visible(grouped));
      await click(pinned);
      assert.equal(await text('#calendar-heading h1'),lists[0].value.name);
      for(const dest of ['#rail [data-action=workspace-today]',scope('inbox'),calendar,journal,grouped]){
        assert(await visible(dest),'Missing desktop destination in a named list: '+dest);
      }
      const footer=await evaluate(selector=>{
        const control=document.querySelector(selector), before=control.getBoundingClientRect();
        const scroll=document.querySelector('#rail-collections');
        if(!scroll)throw Error('Expected a scrolling collection');
        scroll.scrollTop=scroll.scrollHeight;
        const after=control.getBoundingClientRect(),distance=scroll.scrollTop;
        scroll.scrollTop=0;
        return distance>0&&before.top===after.top&&after.bottom<=innerHeight&&after.top>=0;
      },settings);
      assert(footer,'Settings stays in the viewport with many lists');
      assert(!await visible(scope('trash'))&&!await visible(filter),'Secondary groups start collapsed');
      await group(filter,true);await click(filter);await waitFor('#filter-form');
      assert.equal(await evaluate(()=>document.querySelector('#filter-form [name=filterName]').value),'Navigation filter');
      await click('#sheet [data-action=close]');
      await group(scope('trash'),true);
      for(const id of ['unscheduled','completed','trash'])assert(await visible(scope(id)));
      await group(scope('trash'),false);
      await chooseHome('tasks');
      assert(!await visible(journal),'Task-only navigation omits Journal');
      await chooseHome('journal');
      assert(await visible(journal)&&await visible(calendar)&&!await visible(scope('inbox')),'Journal home has Journal and Calendar');
      await size(320);
      assert(!await visible(opener)&&await visible('.mobile-nav .nav-journal'),'Journal-only phone navigation');
      await chooseHome('both');
      await click(opener);await waitFor('#rail.open');
      assert(!await visible('#rail [data-action=workspace-today]')&&!await visible(calendar)&&!await visible(journal),
        'The Lists drawer avoids duplicating primary phone destinations');
      await group(grouped,true);
      assert(await visible(scope('inbox'))&&await visible(grouped));
      assert(await evaluate(()=>{
        document.querySelector('#workspace .search-open').focus();
        return !!document.activeElement.closest('#rail');
      }),'Background controls cannot take focus while the drawer is open');
      await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
      await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
      await waitFor('#rail:not(.open)');
      assert(await evaluate(s=>document.activeElement.matches(s),opener),'Escape returns focus to Lists');
      await click(opener);await click(grouped);await waitFor('#rail:not(.open)');
      assert.equal(await text('#calendar-heading h1'),lists[1].value.name);
      assert(await evaluate(s=>{
        const button=document.querySelector(s);
        return button.getAttribute('aria-expanded')==='false'&&
          (button.getAttribute('aria-pressed')==='true'||button.getAttribute('aria-current')==='page');
      },opener),'The closed Lists tab marks the active workspace');
      await click(opener);
      await evaluate(()=>dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'systemBack'}})));
      await waitFor('#rail:not(.open)');
      assert(await evaluate(s=>document.activeElement.matches(s),opener),'System Back returns focus to Lists');
      await click(opener);await group(filter,true);await click(filter);await waitFor('#filter-form');
      assert(await evaluate(()=>!document.querySelector('#rail').classList.contains('open')));
      await click('#sheet [data-action=close]');await waitFor('#sheet:not([open])');
      await click(opener);await click('#rail [data-action=list-new]');await waitFor('#list-form');
      assert(await evaluate(()=>!document.querySelector('#rail').classList.contains('open')));
      await click('#sheet [data-action=close]');await waitFor('#sheet:not([open])');
      await click(opener);await waitFor('#rail.open');await size(1150);
      await waitFor('#rail:not(.open)');
      assert(await evaluate(()=>!document.querySelector('#workspace').inert),'Desktop resize re-enables the workspace');
      await click('#rail [data-action=workspace-today]');
      assert.equal(await text('#calendar-heading h1'),'Today');
      assert.equal(exceptions.length,0,exceptions.map(e=>e.exception?.description||e.text).join('\n'));
      console.log(platform+': desktop destinations, pinned and grouped lists, scrolling, secondary navigation, mobile drawer focus and home modes passed.');
    }finally{
      await send('Emulation.clearDeviceMetricsOverride');
      const drop=lists.map(row=>({kind:row.kind,id:row.value.id}));
      if(!original)drop.push({kind:'settings',id:'preferences'});
      await call('commit',{upsert:original?[original]:[],drop});await send('Page.reload');
    }
  }else if(process.argv.includes('--widget-focus')){
    const records=await call('load');
    const original=records.find(row=>row.kind==='settings'&&row.value.id==='preferences');
    const settings=original?.value||{id:'preferences'};
    const widgetIds=async(showOverdue=true)=>{
      const preview=async(limit)=>(await call('widgetPreview',{source:'today',showOverdue,limit})).rows.map(row=>row.id);
      const visible=await preview(3);
      if(platform!=='android')return visible;
      // The real three-row surface can already be full of higher-priority existing tasks.
      const eligible=await preview(256);
      assert.deepEqual(visible,eligible.slice(0,3));
      return eligible;
    };
    const fixture=await evaluate(async()=>{
      const {makeTask,dayKey,shiftDay}=await import('/model.js');
      const day=dayKey();
      return {base:makeTask('Today widget verification',{priority:true,created:1}),day,prior:shiftDay(day,-1),next:shiftDay(day,1),
        week:shiftDay(day,7),later:shiftDay(day,8),list:crypto.randomUUID()};
    });
    const check=async(fields,carry,expected)=>{
      const task={...fixture.base,...fields};
      await call('commit',{upsert:[{kind:'settings',value:{...settings,carry}},{kind:'task',value:task}],drop:[]});
      assert.equal((await widgetIds()).filter(id=>id===task.id).length,expected?1:0,
        'Today widget membership for '+JSON.stringify({fields,carry}));
    };
    try{
      await check({reminder:fixture.day+'T23:59'},'hide',true);
      await check({extraReminders:[fixture.day+'T23:58',fixture.day+'T23:59']},'hide',true);
      await check({planned:fixture.prior},'show',true);
      await check({planned:fixture.prior},'hide',false);
      await check({due:fixture.prior},'hide',true);
      await check({due:fixture.prior,dailySelection:fixture.day,planned:fixture.day},'show',true);
      assert(!(await widgetIds(false)).includes(fixture.base.id));
      assert((await widgetIds()).includes(fixture.base.id));
      await check({due:fixture.day},'show',true);
      assert((await call('widgetPreview',{source:'today',showOverdue:false})).rows.some(row=>row.id===fixture.base.id));
      await check({reminder:fixture.next+'T23:59'},'show',false);
      for(const field of ['completed','deleted','skipped'])await check({reminder:fixture.day+'T23:59',[field]:Date.now()},'show',false);
      const filters=['planned','suggested'].map(status=>({id:fixture.list+'-'+status,name:'QA '+status,status,listId:fixture.list}));
      await call('commit',{upsert:[{kind:'settings',value:{...settings,filters:[...filters,...(settings.filters||[])]}},
        {kind:'list',value:{id:fixture.list,name:'Widget filters QA'}}],drop:[]});
      const cases=[
        [{},false,true],[{planned:fixture.prior},true,true],[{planned:fixture.day},true,false],
        [{due:fixture.week},true,true],[{due:fixture.later},true,false],[{due:fixture.later,priority:true},true,true],
        [{dailySelection:fixture.day},false,false],[{completed:Date.now(),due:fixture.day},false,false]
      ];
      for(const [fields,planned,suggested] of cases){
        const task={...fixture.base,listId:fixture.list,priority:false,...fields};
        await call('commit',{upsert:[{kind:'task',value:task}],drop:[]});
        for(const [index,include] of [planned,suggested].entries()){
          const preview=await call('widgetPreview',{source:'filter/'+filters[index].id});
          assert.equal(preview.source,'filter/'+filters[index].id);
          assert.deepEqual(preview.rows.map(row=>row.id),include?[task.id]:[],filters[index].status+' '+JSON.stringify(fields));
        }
      }
    }finally{
      const drop=[{kind:'task',id:fixture.base.id},{kind:'list',id:fixture.list}];
      if(!original)drop.push({kind:'settings',id:'preferences'});
      await call('commit',{upsert:original?[original]:[],drop});
    }
    console.log(platform+': Today and saved-filter widget membership passed, including reminder dates, carry preferences and the seven-day suggestion cutoff.');
  }else if(process.argv.includes('--planning')){
    if(await evaluate(()=>!!document.querySelector('#welcome-flow')))await click('[data-action=welcome-finish]');
    const fixture=await evaluate(async()=>{
      const {makeTask,dayKey,shiftDay}=await import('/model.js'),{data}=await import('/workspace.js');
      const id=crypto.randomUUID(),today=dayKey();
      data.list.set(id,{id,name:'Planning verification'});
      const rows=[makeTask('Book the car service',{listId:id,priority:true}),makeTask('File <report>',{listId:id,due:today}),
        makeTask('Get signatures',{listId:id,due:today,planned:shiftDay(today,1)}),makeTask('Buy groceries',{listId:id,planned:shiftDay(today,-1)})];
      const {native}=await import('/native.js');
      await native('commit',{upsert:rows.map(value=>({kind:'task',value})),drop:[]});
      rows.forEach(t=>data.task.set(t.id,t));
      return {id,star:rows[0].id,today,ids:rows.map(t=>t.id)};
    });
    const scope=async()=>evaluate(id=>{const select=document.querySelector('#planning-scope');select.value=id;select.dispatchEvent(new Event('change'));},fixture.id);
    const modelLoads=()=>evaluate(()=>performance.getEntriesByType('resource').filter(r=>r.name.endsWith('/potion.js')).length);
    const setting=async enabled=>{
      await openSettings();await openSettingsPanel('planning');
      await evaluate(enabled=>{document.querySelector('[name=planningAI]').checked=enabled;},enabled);
      await submit('settings-form');
    };
    const match=async()=>{
      await fill('#planning-query','vehicle maintenance');
      await evaluate(()=>document.querySelector('#planning-match').requestSubmit());
      await waitFor('#planning-results .planning-title');
      assert.equal(await text('#planning-results .planning-title'),'Book the car service');
    };
    const close=()=>click('#sheet [data-action=close]');
    assert.equal(await modelLoads(),0);
    await click('[data-action=overview]');await scope();
    assert.equal(await evaluate(()=>!!document.querySelector('#planning-match')),false);
    const facts=await text('#planning-facts');
    assert.match(facts,/Get signatures/);
    assert.equal(await text('[data-group=deadlines] summary span'),'2');
    await click('[data-switch-plan]');
    const star='[data-id="'+fixture.star+'"]';
    await click('[data-action=planner-dismiss]'+star);await waitFor('[data-action=planner-undo]');
    assert.equal(await evaluate(s=>!!document.querySelector('[data-action=planner-dismiss]'+s),star),false);
    await click('[data-action=planner-undo]');await waitFor('[data-action=planner-pick]'+star);
    await click('[data-action=planner-pick]'+star);await waitFor('[data-action=planner-undo]');
    assert.equal(await evaluate(async id=>(await import('/workspace.js')).data.task.get(id).dailySelection,fixture.star),fixture.today);
    await click('[data-action=planner-undo]');await waitFor('[data-action=planner-pick]'+star);
    assert.equal(await modelLoads(),0);await close();
    await setting(true);await click('[data-action=overview]');await scope();
    assert.equal(await text('#planning-facts'),facts);await match();
    await screenshot('overview-planning');await click('[data-switch-plan]');await match();
    await screenshot('suggestions-planning');await close();
    await send('Page.reload');await waitFor('[data-action=overview]');await click('[data-action=overview]');await waitFor('#planning-match');
    await close();await setting(false);
    await send('Page.reload');await waitFor('[data-action=overview]');await click('[data-action=overview]');
    assert.equal(await evaluate(()=>!!document.querySelector('#planning-match')),false);
    assert.equal(await modelLoads(),0);await close();
    await call('commit',{upsert:[],drop:fixture.ids.map(id=>({kind:'task',id}))});
    console.log(platform+': planning counts, conflict, dismiss, undo, Today, semantic match on both panels, restart and default-off loading passed.');
  }else if(process.argv.includes('--journal-shortcut')){
    await waitFor('#journal-heading');assert.equal(await evaluate(()=>document.activeElement?.matches('.journal-text')),true);
    const initial=await call('load'), field=await evaluate(()=>document.activeElement.dataset.journalId);
    const before=initial.filter(row=>row.kind==='journal');
    const launch=()=>evaluate(()=>dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'writeJournal'}})));
    await launch();
    assert.equal(await evaluate(()=>document.activeElement.dataset.journalId),field);
    assert.equal((await call('load')).filter(row=>row.kind==='journal').length,before.length);
    const body='Shortcut verification '+Date.now();
    await fill('[data-journal-id="'+field+'"]',body);
    await launch();
    assert.equal(await evaluate(()=>document.activeElement.value),body);
    await openSettings();await click('#sheet [data-action=close]');
    await waitFor('#sheet:not([open])');await delay(300);
    assert((await call('load')).some(row=>row.kind==='journal'&&row.value.id===field&&row.value.body===body));
    await evaluate(()=>dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'quickAdd'}})));
    const draftTitle='Unfinished task capture '+Date.now();
    await waitFor('#capture-form');await fill('#capture-title',draftTitle);
    await launch();await waitFor('#journal-heading');assert.equal(await evaluate(()=>document.activeElement?.matches('.journal-text')),true);
    assert.equal(await evaluate(()=>document.activeElement.value),'');
    await click('[data-action=drafts]');assert((await text('#sheet-content')).includes(draftTitle));
    await click('#sheet [data-action=close]');
    console.log(platform+': journal shortcut focus, repeated activation, empty-entry suppression, autosave and task draft preservation passed.');
  }else if(process.argv.includes('--quiet-reminder-test')){
    assert.equal(platform,'windows');
    assert(process.env.KRITADO_TEST_PROFILE,'Use a fresh, isolated test profile.');
    assert.notEqual(process.env.KRITADO_TEST_REMINDERS,'1');
    assert.equal((await call('all')).length,0,'Use a fresh, isolated test profile.');
    const {DatabaseSync}=await import('node:sqlite');
    const {join}=await import('node:path');
    const db=new DatabaseSync(join(process.env.KRITADO_TEST_PROFILE,'kritado.sqlite3'),{readOnly:true});
    const task=await evaluate(async()=>{
      const {makeTask,dayKey}=await import('/model.js');
      const date=new Date(Date.now()-60000);
      return makeTask('Call at noon',{reminder:dayKey(date)+'T'+date.toTimeString().slice(0,5)});
    });
    try{
      await call('commit',{upsert:[{kind:'task',value:task}],drop:[]});
      assert(db.prepare('SELECT 1 FROM alarms WHERE taskId=? AND at=?').get(task.id,task.reminder));
      // A commit rearms the Windows delivery timer for one second.
      await delay(3500);
      assert.equal(db.prepare('SELECT 1 FROM delivered WHERE token=?').get(task.id+'|'+task.reminder),undefined);
      console.log('Windows QA reminder remained scheduled and undelivered.');
    }finally{
      db.close();
      await call('commit',{upsert:[],drop:[{kind:'task',id:task.id}]});
    }
  }else if(process.argv.includes('--arm-wake-test')){
    assert.equal(platform,'windows');
    assert.equal((await call('all')).length,0,'Use a fresh isolated Windows test profile.');
    await waitFor('#welcome-flow');await click('[data-action=welcome-finish]');await waitFor('#sheet:not([open])');
    const task=await evaluate(async()=>{
      const {makeTask,dayKey}=await import('/model.js');
      const date=new Date(Date.now()+65000);
      const time=String(date.getHours()).padStart(2,'0')+':'+String(date.getMinutes()).padStart(2,'0');
      return makeTask('Disposable reminder wake check',{reminder:dayKey(date)+'T'+time});
    });
    await call('commit',{upsert:[{kind:'task',value:task}],drop:[]});
    await openSettings();await openSettingsPanel('reminders');await waitFor('#after-quit:not([disabled])');await click('#after-quit');
    await waitFor('#after-quit[data-enabled="true"]');
    console.log(JSON.stringify({id:task.id,at:task.reminder,enabled:await call('reminderWakeStatus')}));
    await call('quitTestHost');
  }else if(process.argv.includes('--audit')){
    if(await evaluate(()=>!!document.querySelector('#sheet[open] [data-action=welcome-finish]'))){
      await click('[data-action=welcome-finish]');await waitFor('#sheet:not([open])');
    }
    if(await evaluate(()=>document.getElementById('sheet').open))await click('#sheet [data-action=close]');
    const key='audit-'+crypto.randomUUID(),other=key+'-other';
    const nativeCommit=(upsert,drop=[])=>call('commit',{upsert,drop});
    const task=(title,id,listId,extra={})=>({kind:'task',value:{...template,id,title,listId,...extra}});
    const {template,today}=await evaluate(async()=>{const m=await import('/model.js');return {template:m.makeTask('Template'),today:m.dayKey()};});
    const list=(id,name)=>({kind:'list',value:{id,name,color:'royal',sort:'priority',sections:[]}});
    const fixtures=[list(key,'Work '+key),list(other,'Personal '+key),task('Inbox '+key,key+'-in',''),
      task('Work open '+key,key+'-open',key,{planned:today}),
      task('Work done '+key,key+'-done',key,{completed:Date.now()}),
      task('Personal done '+key,key+'-private',other,{completed:Date.now()})];
    await nativeCommit(fixtures);
    const refresh=()=>evaluate(()=>dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'workspaceChanged'}})));
    await refresh();await waitFor('[data-action=scope][data-id="'+key+'"]');
    async function shareFrom(scope){
      await click('[data-action=scope][data-id="'+scope+'"]');await click('[data-action=share]');await waitFor('#share-form');
    }
    const close=()=>click('#sheet [data-action=close]');
    await shareFrom('inbox');
    assert.equal(await evaluate(()=>document.getElementById('share-form').elements.list.value),'');
    while(!(await text('#share-preview')).includes('Inbox '+key) && await evaluate(()=>!!document.querySelector('[data-action=share-more]')))await click('[data-action=share-more]');
    assert((await text('#share-preview')).includes('Inbox '+key));
    assert(!(await text('#share-preview')).includes('Work open '+key));await close();
    await shareFrom('unscheduled');assert.equal(await evaluate(()=>document.getElementById('share-form').elements.list.value),'unscheduled');await close();
    await shareFrom(key);
    await evaluate(()=>{const kind=document.querySelector('#share-form [name=kind]');kind.value='done';kind.dispatchEvent(new Event('change',{bubbles:true}));});
    assert((await text('#share-preview')).includes('Work done '+key));assert(!(await text('#share-preview')).includes('Personal done '+key));
    // An external edit after preview must not change what the user sends.
    await nativeCommit([task('Changed after preview '+key,key+'-done',key,{completed:Date.now()})]);await refresh();
    for(let i=0;i<50;i++){
      if(await evaluate(async key=>(await import('/workspace.js')).data.task.get(key+'-done')?.title==='Changed after preview '+key,key))break;
      await delay(100);
    }
    await evaluate(()=>{
      window.auditCopy=null;
      const host=window.chrome?.webview||MessagePort.prototype, original=host.postMessage;
      host.postMessage=function(value,...rest){
        const req=typeof value==='string'?JSON.parse(value):value;
        if(req.command==='copyText'){host.postMessage=original;window.auditCopy=req.data.text;throw Error('Test intercepted local clipboard');}
        return original.call(this,value,...rest);
      };
    });
    await click('[data-action=copy-checklist]');
    for(let i=0;i<40 && !await evaluate(()=>typeof window.auditCopy==='string');i++)await delay(100);
    const copied=await evaluate(()=>window.auditCopy);
    assert.equal(typeof copied,'string','Copy must use the reviewed preview');assert(copied.includes('Work done '+key));assert(!copied.includes('Personal done '+key)&&!copied.includes('Changed after preview'));await close();
    await shareFrom('completed');assert.equal(await evaluate(()=>document.getElementById('share-form').elements.kind.value),'done');await close();
    const exportLimits=await evaluate(async()=>{
      const {joinJournalExport}=await import('/handoff.js');
      let rejected=false;try{joinJournalExport(['日','é'],'\n',5);}catch(e){rejected=e.message.includes('too large');}
      return {exact:joinJournalExport(['日','é'],'\n',6),rejected};
    });
    assert.deepEqual(exportLimits,{exact:'日\né',rejected:true});
    const imported=await evaluate(async()=>{
      const {readTaskFile,listTemplate}=await import('/phase1.js');
      const template=rows=>listTemplate({list:{},items:rows.map(([key,parentKey])=>({title:'Example',key,parentKey}))});
      const rejected=rows=>{try{template(rows);return false;}catch{return true;}};
      return {notes:readTaskFile('Title,Notes\nExample,"  indented\n  detail\n"',true)[0].notes,
        duplicate:rejected([['a',''],['a','']]),cycle:rejected([['a','b'],['b','a']]),
        parents:template([['a','missing'],['b','a'],['','']]).items.map(t=>t.parentKey)};
    });
    assert.deepEqual(imported,{notes:'  indented\n  detail\n',duplicate:true,cycle:true,parents:['','a','']});
    await click('[data-action=scope][data-id="'+key+'"]');
    await click('#agenda [data-action=complete][data-id="'+key+'-open"]');
    await waitFor('#toast-undo:not([hidden])');
    const completed=(await call('load')).find(row=>row.value.id===key+'-open');
    assert(completed.value.completed);
    completed.value.title='Edited outside the app '+key;
    await nativeCommit([completed]);await refresh();await waitFor('#toast-undo[hidden]');
    assert.equal((await call('load')).find(row=>row.value.id===completed.value.id).value.title,completed.value.title);
    if(platform==='android'){
      const conflict=task('Native creation',key+'-collision',''),sibling=task('Sibling',key+'-sibling','');
      await nativeCommit([conflict]); // Deliberately outside the WebView cache.
      await assert.rejects(()=>evaluate(async(records)=>{
        await (await import('/workspace.js')).commitWorkspace(records,[],()=>{});
      },[sibling,task('Stale creation',conflict.value.id,'')]),/changed outside/);
      const saved=await call('load');assert.equal(saved.find(r=>r.value.id===conflict.value.id).value.title,'Native creation');
      assert(!saved.some(r=>r.value.id===sibling.value.id));
      await nativeCommit([], [{kind:'task',id:conflict.value.id}]);
    }
    await nativeCommit([],fixtures.map(({kind,value})=>({kind,id:value.id})));await refresh();
    console.log(platform+': share scope and preview, UTF-8 export limits, CSV notes, template validation and task concurrency checks passed.');
  }else if(process.argv.includes('--voice-note')){
    // Requires an isolated profile with microphone permission and a virtual or test audio input.
    const key=crypto.randomUUID();
    const {task,entry}=await evaluate(async key=>{
      const {makeTask,makeJournal,dayKey}=await import('/model.js'),{native}=await import('/native.js');
      const task=makeTask('Voice fixture',{planned:dayKey()}), entry=makeJournal(dayKey(),{id:'j:'+key,body:'Voice fixture'});
      await native('commit',{upsert:[{kind:'task',value:task},{kind:'journal',value:entry}],drop:[]});
      dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'workspaceChanged'}}));return {task:task.id,entry:entry.id};
    },key);
    const record=async action=>{
      await click(action);await waitFor('#recording-status');await delay(1200);
      await click('[data-action=save-media]');await waitFor('#sheet:not(:has(#recording-status))');
    };
    await click('[data-action=workspace-today]');const target='[data-action=task][data-id="'+task+'"]';
    await waitFor(target);await click(target);await waitFor('#task-form');
    await click('#task-form .detail-extra > summary');await record('[data-action=capture-voice]');
    await waitFor('#task-form');await click('#sheet [data-action=close]');
    await click('[data-action=journal-open]');const attach='[data-action=journal-add-file][data-id="'+entry+'"]';
    await click('#journal-library [data-action=journal-view-entry][data-id="'+entry+'"]');
    await waitFor(attach);await click(attach);await record('[data-action=journal-record-audio]');
    const durations=await evaluate(async(task,entry)=>{
      const {native}=await import('/native.js'),rows=await native('all');
      const audio=new AudioContext();
      try{
        const lengths=[];
        for(const id of [task,entry]){
          const assets=rows.find(r=>r.value.id===id).value.attachments;
          const file=rows.find(r=>r.kind==='attachment'&&assets.includes(r.value.id)).value;
          if(file.mime!=='audio/webm')throw Error('Unexpected voice attachment format');
          const raw=Uint8Array.from(atob(file.content),v=>v.charCodeAt(0));
          lengths.push((await audio.decodeAudioData(raw.buffer)).duration);
        }
        return lengths;
      }finally{await audio.close();}
    },task,entry);
    assert(durations.every(seconds=>seconds>0.5&&seconds<60));
    console.log(platform+': saved and decoded task and journal voice notes ('+durations.map(n=>n.toFixed(2)).join(', ')+' seconds).');
  }else if(process.argv.includes('--closeout')){
    if(await evaluate(()=>!!document.querySelector('#sheet[open] [data-action=welcome-finish]'))){
      await click('[data-action=welcome-finish]');await waitFor('#sheet:not([open])');
    }
    await click('[data-action=workspace-today]');
    const key='audit-'+Date.now(), list=key+'-list', child=key+'-child';
    const scenario=await evaluate(async(key,list,child)=>{
      const m=await import('/model.js'), {native}=await import('/native.js');
      const today=m.dayKey(), later=m.shiftDay(today,3);
      const rows=[
        {kind:'list',value:{id:list,name:key,color:'royal',sort:'created',sections:['Work']}},
        ...[m.makeTask('Plan '+key,{id:key,listId:list,section:'Work',notes:'<b>literal</b>',priority:true,
          planned:later,repeat:'weekly',dailySelection:today,created:1}),
        m.makeTask('Check '+key,{id:child,listId:list,parentId:key,section:'Work',created:2}),
        m.makeTask('Finished '+key,{id:key+'-done',listId:list,completed:Date.now()})].map(value=>({kind:'task',value}))
      ];
      await native('commit',{upsert:rows,drop:[]});
      dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'workspaceChanged'}}));
      const input='Call every week tomorrow #office';
      const parsed=m.quickCapture(input,[],[],today);
      const keep=m.quickCapture(input,[],[parsed.fields.find(f=>f.kind==='repeat').key],today);
      return {title:parsed.title,repeat:parsed.repeat,planned:parsed.planned,tomorrow:m.shiftDay(today,1),
        literal:keep.title,unchanged:m.quickCapture('Read every day stories',[],[],today).title};
    },key,list,child);
    assert.equal(scenario.repeat,'weekly');assert.equal(scenario.title,'Call');assert.equal(scenario.planned,scenario.tomorrow);
    assert.equal(scenario.literal,'Call every week');assert.equal(scenario.unchanged,'Read every day stories');
    const action=(name,id)=>'[data-action="'+name+'"][data-id="'+id+'"]';
    await waitFor(action('scope',list));
    await click('[data-action=suggest-today]');await click('[data-action=all-suggestions]');await waitFor('#filter-form');
    await fill('#search-field',key);await delay(220);
    const results=()=>evaluate(()=>Array.from(document.querySelectorAll('#search-results [data-action=task]'),el=>el.dataset.id));
    assert.deepEqual(await results(),[child]);
    await evaluate(()=>{const s=document.querySelector('[name=filterStatus]');s.value='planned';s.dispatchEvent(new Event('change',{bubbles:true}));});
    assert.deepEqual(await results(),[key]);
    await click('#sheet [data-action=close]');await click(action('scope',list));
    const order=()=>evaluate(()=>Array.from(document.querySelectorAll('#agenda [data-action=task]'),el=>el.dataset.id));
    assert((await order()).indexOf(child)<(await order()).indexOf(key));
    await click(action('list-edit',list));await fill('[name=sort]','today');await submit('list-form');
    assert((await order()).indexOf(key)<(await order()).indexOf(child));
    await click(action('list-edit',list));await click(action('duplicate-list',list));await waitFor('#sheet:not([open])');
    const rows=await call('load');
    const copy=rows.find(r=>r.kind==='list'&&r.value.name===key+' (copy)').value;
    const copies=rows.filter(r=>r.kind==='task'&&r.value.listId===copy.id).map(r=>r.value);
    assert.equal(copy.sort,'today');assert.equal(copies.length,2);
    const parent=copies.find(t=>t.title==='Plan '+key);
    assert.equal(parent.dailySelection,'');assert.equal(parent.repeat,'weekly');assert.equal(parent.notes,'<b>literal</b>');
    assert.equal(copies.find(t=>t.title==='Check '+key).parentId,parent.id);
    await click(action('task',parent.id));await click('#task-note-format summary');
    await evaluate(()=>document.querySelector('#task-form [name=notes]').select());
    await click('[data-action=note-format][data-style=bold]');await waitFor('#note-preview strong');
    assert.equal(await text('#note-preview strong'),'<b>literal</b>');
    assert.equal(await evaluate(()=>!!document.querySelector('#note-preview b')),false);
    await submit('task-form');
    await fill('#inline-title','Water '+key+' every day');await waitFor('#inline-chips button');
    await evaluate(()=>document.getElementById('inline-form').requestSubmit());
    await waitFor('#inline-form[data-active=false]');
    const saved=(await call('load')).find(r=>r.kind==='task'&&r.value.title==='Water '+key)?.value;
    assert.equal(saved.repeat,'daily');assert(saved.planned);
    await openSettings();
    const original=await evaluate(()=>{const f=document.getElementById('settings-form');return [f.elements.smartCapture.checked,f.elements.keepCaptureText.checked];});
    async function setRecognition(enabled,keep){
      await openSettingsPanel('planning');
      await evaluate((on,keep)=>{const f=document.getElementById('settings-form');f.elements.smartCapture.checked=on;f.elements.keepCaptureText.checked=keep;},enabled,keep);
      await submit('settings-form');
    }
    async function capture(value){
      await click('[data-action=add]');await waitFor('#capture-title');
      await fill('#capture-title',value);await submit('capture-form');
      return (await call('load')).find(r=>r.kind==='task'&&r.value.title===value)?.value;
    }
    await setRecognition(false,false);
    const literal=await capture('Literal '+key+' every month tomorrow');
    assert.equal(literal.repeat,'none');assert.equal(literal.planned,'');
    await openSettings();await setRecognition(true,true);
    const retained=await capture('Retained '+key+' every month tomorrow');
    assert.equal(retained.repeat,'monthly');assert.equal(retained.planned,scenario.tomorrow);
    await openSettings();await setRecognition(...original);

    assert.equal((await call('load')).find(r=>r.kind==='task'&&r.value.id===parent.id).value.notes,'**<b>literal</b>**');
    assert.equal(exceptions.length,0);
    console.log(platform+': smart lists, Today suggestions, task order, independent list copy, safe notes and recurring capture passed.');
  }else if(process.argv.includes('--device-first')){
    const choose=async home=>{
      await openSettings();
      await evaluate(home=>{const el=document.querySelector('#settings-form [name=home]');el.value=home;el.dispatchEvent(new Event('change',{bubbles:true}));},home);
      await submit('settings-form');
    };
    if(await evaluate(()=>!!document.querySelector('#sheet[open] #welcome-flow'))){await click('[data-action=welcome-finish]');await waitFor('#sheet:not([open])');}
    const before=(await call('all')).filter(r=>r.kind!=='settings');
    await choose('journal');await waitFor('html.journal-home');
    assert.equal(await evaluate(()=>document.querySelector('.search-open').getAttribute('aria-label')),'Find entries');
    await click('.search-open');await waitFor('#journal-search-form');await click('#sheet [data-action=close]');
    await send('Page.reload');await waitFor('html.journal-home');
    await evaluate(()=>window.dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'quickAdd'}})));
    await waitFor('#capture-form');await click('#sheet [data-action=close]');
    assert.equal(await evaluate(()=>document.querySelector('#journal-context').getClientRects().length),0);
    await choose('tasks');await waitFor('html[data-home=tasks]');assert(await evaluate(()=>document.querySelector('#journal-pane').hidden));
    await choose('both');await waitFor('html[data-home=both] .nav-journal');
    assert.deepEqual((await call('all')).filter(r=>r.kind!=='settings'),before);
    const report=await evaluate(async()=>{
      const {protectBackup,protectedBackup,unlockBackup,base64Bytes}=await import('/backup.js');
      const {readBackup,makeTask,makeJournal,dayKey}=await import('/model.js');
      const records=[{kind:'task',value:makeTask('Test café')},{kind:'journal',value:{...makeJournal(dayKey()),body:'Private journal body'}}];
      const original=JSON.stringify({format:'kritado',version:1,records});
      const pass='fixture-only phrase for this check';
      const sealed=await protectBackup(original,pass);
      const roundTrip=readBackup(await unlockBackup(sealed,pass));
      let wrong=false,tampered=false;
      try{await unlockBackup(sealed,'wrong passphrase');}catch{wrong=true;}
      sealed[sealed.length-1]^=1;
      try{await unlockBackup(sealed,pass);}catch{tampered=true;}
      return {equal:JSON.stringify(roundTrip)===JSON.stringify(readBackup(original)),protected:protectedBackup(sealed),wrong,tampered,length:atob(base64Bytes(sealed)).length===sealed.length};
    });
    assert(Object.values(report).every(Boolean),JSON.stringify(report));
    await openSettings();await openSettingsPanel('backups');await click('#settings-form [data-action=protected-backup]');await waitFor('#backup-password');
    await fill('#backup-passphrase','fixture-only passphrase');await fill('#backup-password [name=repeat]','fixture-only mismatch');
    await evaluate(()=>document.querySelector('#backup-password').requestSubmit());await delay(180);
    assert.match(await text('#sheet-content'),/passphrases do not match/);
    await click('#sheet [data-action=close]');
    console.log(platform+': home modes, journal cold start, direct Quick Add, isolation of records, backup auth, tampering and compatible restore passed.');
  }else if(process.argv.includes('--welcome-shortcut')){
    await waitFor('#sheet[open] #capture-form');
    assert.equal(await evaluate(()=>!!document.querySelector('#sheet[open] #welcome-flow')),false);
    assert((await call('all')).every(record=>!['task','journal'].includes(record.kind)));
    console.log(platform+': fresh Quick Add launch opened capture directly.');
  }else if(process.argv.includes('--welcome')){
    const action=name=>'#sheet[open] [data-action="'+name+'"]';
    await waitFor('#sheet[open] #welcome-flow');
    const original=await call('all');
    assert.equal(original.length,0,'Use a fresh, isolated test workspace for the welcome guide.');
    assert.match(await text('#sheet-title'),/Welcome to Kritado/);
    await click(action('welcome-try'));
    assert.match(await text('#welcome-result'),/Pick up bread[\s\S]*Planned · Tomorrow/);
    await click(action('welcome-next'));
    const before=await evaluate(()=>[...document.querySelectorAll('.welcome-dates dd')].map(el=>el.textContent));
    await click(action('welcome-try'));
    const after=await evaluate(()=>[...document.querySelectorAll('.welcome-dates dd')].map(el=>el.textContent));
    assert.deepEqual([before[0],after[0]],['Today','Tomorrow']);
    assert.deepEqual(before.slice(1),after.slice(1));
    await click(action('welcome-back'));
    assert.match(await text('#welcome-result'),/Planned · Tomorrow/);
    await click(action('welcome-next'));
    assert.match(await text('#welcome-result'),/Tomorrow/);
    await click(action('welcome-next'));
    await click(action('welcome-try'));
    assert.match(await text('#welcome-result'),/Confirm the minimum order[\s\S]*Journal reference · Why the draft slipped/);
    for(const width of [320,1200]){
      await send('Emulation.setDeviceMetricsOverride',{width,height:700,deviceScaleFactor:1,mobile:false});
      const fits=await evaluate(()=>{
        const root=document.documentElement, sheet=document.querySelector('#sheet'), button=document.querySelector('#welcome-try');
        root.dataset.text='large';
        root.dataset.theme='dark';
        return root.scrollWidth<=innerWidth&&sheet.scrollWidth<=sheet.clientWidth+1&&button.getBoundingClientRect().height>=48;
      });
      assert(fits,'The guide overflowed or controls were too small at '+width+' px.');
      await screenshot('welcome-'+width);
    }
    await send('Emulation.clearDeviceMetricsOverride');
    assert.deepEqual(await call('all'),original);
    await click(action('welcome-finish'));
    await waitFor('#sheet:not([open])');
    const rows=await call('all');
    assert.equal(rows.length,1);
    assert(rows[0].kind==='settings'&&rows[0].value.welcomeSeen===true);
    await send('Page.reload',{ignoreCache:true});
    await delay(350);
    await waitFor('#inline-form');
    await delay(250);
    assert.equal(await evaluate(()=>!!document.querySelector('#sheet[open] #welcome-flow')),false);
    await openSettings();await openSettingsPanel('help');
    await click(action('welcome-open'));
    assert.match(await text('#sheet-title'),/Welcome to Kritado/);
    assert.doesNotMatch(await text('#welcome-result'),/Planned · Tomorrow/);
    await evaluate(()=>dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'systemBack'}})));
    await waitFor('#sheet:not([open])');
    assert.equal(exceptions.length,0,exceptions.map(e=>e.exception?.description||e.text).join('\n'));
    console.log(platform+': welcome examples, 320 and 1200 px layouts, no sample records, restart, and replay passed.');
  }else if(process.argv.includes('--platform-parity')){
    const brand=await evaluate(async()=>{
      const image=new Image();
      image.src='kritado-mark.svg';await image.decode();
      const canvas=document.createElement('canvas');canvas.width=256;canvas.height=256;
      const context=canvas.getContext('2d');context.drawImage(image,0,0,256,256);
      const pixel=(x,y)=>[...context.getImageData(x,y,1,1).data];
      const header=[...document.querySelectorAll('.brand-mark')].map(mark=>getComputedStyle(mark).backgroundImage);
      return {header,background:pixel(128,12),cover:pixel(75,95),check:pixel(108,116),page:pixel(70,173),gap:pixel(70,165)};
    });
    assert.equal(brand.header.length,2);
    assert(brand.header.every(value=>value.includes('/kritado-mark.svg')));
    assert.deepEqual(brand.background,[35,72,181,255]);
    assert.deepEqual(brand.cover,[242,202,112,255]);
    assert.deepEqual(brand.check,brand.background);
    assert.deepEqual(brand.page,brand.cover);
    assert.deepEqual(brand.gap,brand.background);
    const token='parity-task-'+Date.now();
    const launch=async event=>evaluate(event=>dispatchEvent(new CustomEvent('kritado-native',{detail:event})),event);
    await evaluate(async id=>{
      const {makeTask,dayKey}=await import('/model.js'),{native}=await import('/native.js');
      await native('commit',{upsert:[{kind:'task',value:makeTask('Platform handoff fixture',{id,planned:dayKey()})}],drop:[]});
      dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'workspaceChanged'}}));
    },token);
    await click('[data-action=workspace-today]');
    await waitFor('[data-action=task][data-id="'+token+'"]');
    await click('[data-action=task][data-id="'+token+'"]');
    await waitFor('#task-form');
    assert.equal(await evaluate(()=>document.querySelector('#task-form [data-action=pick-photo]').textContent),'Choose photo');
    await click('#task-form [data-action=calendar-handoff]');
    assert.deepEqual(await evaluate(()=>[...document.querySelectorAll('#event-form [type=submit]')].map(b=>b.textContent)),['Save calendar file','Open Calendar']);
    const recordNative=async()=>{
      await evaluate(()=>{
        const host=window.chrome?.webview||MessagePort.prototype;
        const original=host.postMessage;
        window.pendingParityRequest=null;
        host.postMessage=function(value,...rest){
          const data=typeof value==='string'?JSON.parse(value):value;
          if(['calendarEvent','copyText','export'].includes(data?.command)){
            host.postMessage=original;
            window.pendingParityRequest=data;
            throw new Error('Intercepted for parity verification');
          }
          return original.call(this,value,...rest);
        };
      });
    };
    const request=async()=>{
      for(let i=0;i<40;i++){
        const found=await evaluate(()=>window.pendingParityRequest);
        if(found)return found;
        await delay(100);
      }
      throw Error('Missing native parity request');
    };
    await recordNative();
    await click('#event-form [value=calendar]');
    const calendar=await request();
    assert.equal(calendar.command,'calendarEvent');
    assert.match(calendar.data.name,/\.ics$/);
    assert.match(calendar.data.text,/SUMMARY:Platform handoff fixture/);
    await click('#sheet [data-action=close]');
    await click('[data-action=share]');
    const labels=await evaluate(()=>Array.from(document.querySelectorAll('#share-form .form-actions button'),b=>b.textContent));
    assert.deepEqual(labels,['Print / PDF','Share PDF','Copy text','Save image','Share text','Share image']);
    await recordNative();await click('[data-action=copy-checklist]');
    const copy=await request();
    assert.equal(copy.command,'copyText');
    assert.match(copy.data.text,/Platform handoff fixture/);
    await recordNative();await click('[data-action=save-checklist-image]');
    const saved=await request();
    assert.equal(saved.command,'export');
    assert.match(saved.data.name,/\.png$/);
    assert.match(saved.data.base64,/^iVBORw0KGgo/);
    await launch({event:'systemBack'});
    await waitFor('#sheet:not([open])');
    await openSettings();await openSettingsPanel('tools');
    assert.equal(await evaluate(()=>document.querySelector('#settings-form [data-action=widget]').textContent),'Task widget');
    await click('#settings-back');
    await launch({event:'systemBack'});
    await waitFor('#sheet:not([open])');
    await click('[data-action=journal-open]');
    await waitFor('#journal-pane:not([hidden])');
    try{
      for(const width of [320,1200]){
        await send('Emulation.setDeviceMetricsOverride',{width,height:850,deviceScaleFactor:1,mobile:false});
        const sizing=await evaluate(()=>({width:innerWidth,fit:document.documentElement.scrollWidth<=innerWidth,
          browsing:!document.querySelector('#journal-library').hidden,editors:document.querySelectorAll('#journal-pane .journal-card').length}));
        assert.equal(sizing.width,width);
        assert.equal(sizing.fit,true);
        assert(sizing.browsing&&sizing.editors===0);
      }
    }finally{await send('Emulation.clearDeviceMetricsOverride');}
    await launch({event:'systemBack'});await waitFor('#journal-pane[hidden]');
    assert.equal(exceptions.length,0,exceptions.map(e=>e.exception?.description||e.text).join('\n'));
    console.log(platform+': shared controls, clipboard, image save, calendar request, Back, and focused Journal browsing on phone and desktop layouts passed.');
  }else if(process.argv.includes('--journal180-layout')){
    await click('[data-action=workspace-today]');
    await click('[data-action=journal-open]');
    await click('.journal-write-now');
    await waitFor('#journal-pane:not([hidden]) .journal-text');
    await send('Emulation.setDeviceMetricsOverride',{width:320,height:700,deviceScaleFactor:1,mobile:false});
    try{
      const results=await evaluate(()=>{
        const root=document.documentElement, field=document.querySelector('.journal-text'), button=document.querySelector('[data-action=journal-insert]');
        root.dataset.text='large';root.dataset.contrast='high';
        const cases=[];
        for(const palette of ['royal','indigo','clay','plum','graphite'])for(const theme of ['light','dark']){
          root.dataset.palette=palette;root.dataset.theme=theme;
          const bounds=field.getBoundingClientRect();
          cases.push({palette,theme,label:!!field.labels[0]?.textContent,fit:root.scrollWidth<=innerWidth&&bounds.left>=0&&bounds.right<=innerWidth,
            touch:button.getBoundingClientRect().height>=48});
        }
        return cases;
      });
      assert(results.every(r=>r.fit&&r.label&&r.touch),JSON.stringify(results));
      await screenshot('journal-320');
      console.log(platform+': Journal fits 320px with larger text across all palettes, light and dark, and exposes a field label and 48px action.');
    }finally{await send('Emulation.clearDeviceMetricsOverride');}
  }else if(process.argv.includes('--journal180-perf')){
    const fixture=await evaluate(async()=>{
      const {makeTask,makeJournal,dayKey,shiftDay}=await import('/model.js');
      const {native}=await import('/native.js');
      const now=dayKey();
      const tasks=Array.from({length:10015},(_,i)=>({kind:'task',value:makeTask('Archived task '+i,
        {id:'journal-perf-task-'+i,planned:shiftDay(now,-(i%900)),completed:Date.now()-i*3700000})}));
      const entries=Array.from({length:1095},(_,i)=>({kind:'journal',value:makeJournal(shiftDay(now,-i),
        {id:'j:perf-'+i,body:'Dated writing. '.repeat(147).slice(0,2048)})}));
      window.kritadoPerfFixture={upsert:[...tasks,...entries],drop:[],replace:true};
      return (await native('load')).length;
    });
    assert(fixture<100,'Use an isolated performance workspace.');
    const importMs=await evaluate(async()=>{
      const {native}=await import('/native.js');
      const start=performance.now();
      await native('commit',window.kritadoPerfFixture);
      delete window.kritadoPerfFixture;
      return Math.round(performance.now()-start);
    });
    const measured=await evaluate(async()=>{
      const {native}=await import('/native.js'), {makeJournal,dayKey}=await import('/model.js');
      const start=performance.now();const rows=await native('load');const loadMs=Math.round(performance.now()-start);
      const timings=[], journal=makeJournal(dayKey(),{id:'j:max-save'});
      for(let i=0;i<20;i++){
        const at=performance.now();
        await native('commit',{upsert:[{kind:'journal',value:{...journal,body:String(i%10).repeat(40000)}}],drop:[]});
        timings.push(performance.now()-at);
      }
      timings.sort((a,b)=>a-b);
      await native('commit',{upsert:[],drop:[{kind:'journal',id:journal.id}]});
      return {tasks:rows.filter(r=>r.kind==='task').length,entries:rows.filter(r=>r.kind==='journal').length,loadMs,saveP95Ms:Math.round(timings[18])};
    });
    assert.equal(measured.tasks,10015);assert.equal(measured.entries,1095);
    console.log(platform+': journal benchmark '+JSON.stringify({importMs,...measured}));
  }else if(process.argv.includes('--journal190')){
    const action=(name,id)=>'[data-action="'+name+'"]'+(id?'[data-id="'+id+'"]':'');
    const choose=(selector,value)=>evaluate((s,v)=>{
      const el=document.querySelector(s);el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));
    },selector,value);
    const wait=async(predicate,message)=>{
      for(let i=0;i<60;i++){if(await predicate())return;await delay(100);}
      throw new Error(message);
    };
    const reload=()=>evaluate(()=>dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'workspaceChanged'}})));
    const row=(kind,id)=>call('load').then(rows=>rows.find(r=>r.kind===kind&&r.value.id===id)?.value);
    const today=await evaluate(async()=>(await import('/model.js')).dayKey());
    const prior=(Number(today.slice(0,4))-1)+today.slice(4);
    const leaf='Library-trail-'+Date.now(), photoId=leaf+'-photo', entryId='j:'+leaf, oldId='j:'+leaf+'-old';
    const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9z8AAAAASUVORK5CYII=';
    const drops=[{kind:'journal',id:entryId},{kind:'journal',id:oldId},{kind:'attachment',id:photoId}];
    const fixtures=await evaluate(async(args)=>{
      const {makeJournal,validDay,shiftDay}=await import('/model.js'),{native}=await import('/native.js');
      const [today,prior,entryId,oldId,photoId,png]=args;
      const current=makeJournal(today,{id:entryId,body:'A memory with literal <script> and **stars**.',attachments:[photoId]});
      const earlier=makeJournal(validDay(prior)?prior:shiftDay(today,-366),{id:oldId,body:'Earlier years',favorite:true});
      const attachment={id:photoId,name:'Trail photo.png',mime:'image/png',content:png};
      const settings=(await native('load')).find(r=>r.kind==='settings')?.value||{id:'preferences'};
      const previous=[{kind:'settings',value:settings}];
      await native('commit',{upsert:[{kind:'journal',value:current},{kind:'journal',value:earlier},{kind:'attachment',value:attachment}],drop:[]});
      return {sameDate:earlier.day===prior,previous};
    },[today,prior,entryId,oldId,photoId,png]);
    const field='.journal-text[data-journal-id="'+entryId+'"]', title='Day at the river', tag='Kayaking';
    const openEntry=()=>click('#journal-library '+action('journal-view-entry',entryId));
    const close=()=>click('#sheet[open] '+action('close'));
    try{
      await reload();await click(action('workspace-today'));await click(action('journal-open'));await openEntry();await waitFor(field);
      await fill('.journal-title-field[data-journal-title="'+entryId+'"]',title);
      await wait(()=>row('journal',entryId).then(entry=>entry?.title===title),'Entry title did not autosave.');
      await click(action('journal-reading',entryId));
      assert(await evaluate(id=>document.querySelector('[data-id="'+id+'"] .journal-reading').innerHTML.includes('**stars**'),entryId));
      assert(await evaluate(expected=>{
        const card=document.querySelector('.journal-card'), heading=card.querySelector('.journal-read-title');
        return heading.textContent===expected&&heading.checkVisibility()&&!card.querySelector('.journal-title-field').checkVisibility()&&
          !card.querySelector('.journal-editor-tools details').checkVisibility();
      },title),'Reading presents the entry title and text together.');
      await click(action('journal-reading',entryId));
      await fill(field,'Hello the river <script>');
      await evaluate(s=>{document.querySelector(s).setSelectionRange(0,5);},field);
      await click(action('journal-format',entryId)+'[data-style=bold]');
      await wait(()=>row('journal',entryId).then(entry=>entry?.formatted&&entry.body.startsWith('**Hello**')),'Bold did not save.');
      await click(action('journal-reading',entryId));
      const format=await evaluate(id=>document.querySelector('[data-id="'+id+'"] .journal-reading').innerHTML,entryId);
      assert(format.includes('<strong>Hello</strong>')&&format.includes('&lt;script&gt;')&&!format.includes('<script>'));
      await click(action('journal-details',entryId));
      await fill('#journal-details-form [name=tags]',tag+', kayaking');
      await fill('#journal-details-form [name=place]','West shore');
      await choose('#journal-details-form [name=mood]','4');
      await click('#journal-details-form [name=favorite]');
      await click('#journal-details-form details summary');
      assert.equal(await evaluate(()=>document.querySelectorAll('.journal-tracker-row:not([hidden])').length),1);
      await fill('#journal-details-form [name=tracker]','Distance');
      await fill('#journal-details-form [name=value]','3 km');
      await click(action('journal-add-tracker'));
      assert(await evaluate(()=>document.querySelectorAll('.journal-tracker-row:not([hidden])').length===2&&
        document.activeElement===document.querySelectorAll('.journal-tracker-row [name=tracker]')[1]));
      await submit('journal-details-form');
      const saved=await row('journal',entryId);
      assert.deepEqual(saved.tags,[tag]);
      assert.deepEqual([saved.place,saved.mood,saved.favorite,saved.trackers[0].value],['West shore',4,true,'3 km']);
      await click('#journal-back');
      await click('.journal-views '+action('journal-month'));
      await waitFor('#calendar:not([hidden]) .month-grid');
      assert(await evaluate((s)=>!!document.querySelector(s+' .journal-marker'),action('date',today)));
      await click(action('date',today));
      await click('#calendar-journal '+action('journal-view-entry',entryId));
      await click('#journal-back');await click(action('journal-open'));
      await waitFor('#journal-library:not([hidden]) '+action('journal-view-entry',entryId));
      await click(action('journal-filter','favorites'));
      assert((await text('#journal-library-rows')).includes(title));
      await choose('#journal-tag-filter','kayaking');
      assert((await text('#journal-library-rows')).includes(title));
      assert(!(await text('#journal-library-rows')).includes('Earlier years'));
      await choose('#journal-tag-filter','');
      await click(action('journal-filter','memories'));
      assert(!(await text('#journal-library-rows')).includes(title));
      if(fixtures.sameDate)await waitFor('#journal-library '+action('journal-view-entry',oldId));
      await click(action('journal-filter','all'));
      await send('Emulation.setDeviceMetricsOverride',{width:320,height:700,deviceScaleFactor:1,mobile:false});
      try{
        await screenshot('journal-timeline-320');
        assert(await evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Timeline overflowed at 320px');
      }finally{await send('Emulation.clearDeviceMetricsOverride');}
      await click(action('journal-view','gallery'));
      await waitFor('#journal-library '+action('journal-file',photoId));
      await wait(()=>evaluate(id=>Boolean(document.querySelector('#journal-library [data-photo="'+id+'"] img')?.getAttribute('src')),photoId),
        'Visible photo did not load in the gallery.');
      await click('#journal-library '+action('journal-file',photoId));
      await waitFor('#sheet[open] .attachment-preview');
      await close();
      await openEntry();await waitFor(field);await click('#journal-back');
      await click(action('journal-search'));await fill('#journal-query','West shore');
      await waitFor('#journal-search-results '+action('journal-view-entry',entryId));
      await close();
      await click('.journal-write-now');
      await click(action('journal-template'));await click(action('journal-template-edit'));
      await fill('#journal-template-form [name=name]','A trip report');
      await fill('#journal-template-form [name=body]','Write the route '+leaf);
      await evaluate(()=>document.querySelector('#journal-template-form').requestSubmit());
      await waitFor('#sheet[open] [data-action=journal-use-template]');
      const template=(await row('settings','preferences')).journalTemplates.find(item=>item.body.includes(leaf));
      await click(action('journal-use-template',template.id));
      await wait(()=>call('load').then(rows=>rows.some(r=>r.kind==='journal'&&r.value.body===template.body)),'Custom template did not create writing.');
      const copied=(await call('load')).find(r=>r.kind==='journal'&&r.value.body===template.body);
      drops.push({kind:'journal',id:copied.value.id});
      await click('#journal-back');
      await click(action('journal-export'));await choose('#journal-export-form [name=format]','html');
      await click('#journal-export-form [name=photos]');
      await evaluate(()=>{
        const host=window.chrome?.webview||MessagePort.prototype, original=host.postMessage;
        window.journalExport=null;
        host.postMessage=function(value,...rest){
          const request=typeof value==='string'?JSON.parse(value):value;
          if(request?.command==='export'){window.journalExport=request.data;host.postMessage=original;throw new Error('Export intercepted for verification');}
          return original.call(this,value,...rest);
        };
        document.querySelector('#journal-export-form').requestSubmit();
      });
      await wait(()=>evaluate(()=>Boolean(window.journalExport)),'HTML did not reach the native picker.');
      const exportFile=await evaluate(()=>window.journalExport);
      assert(exportFile.name.endsWith('.html')&&exportFile.text.includes('data:image/png;base64,')&&
        exportFile.text.includes('<strong>Hello</strong>')&&exportFile.text.includes('&lt;script&gt;')&&exportFile.text.includes('3 km'));
      await close();
      const valid=await evaluate(async(args)=>{
        const [id,photoId]=args,{native}=await import('/native.js'),{readBackup}=await import('/model.js');
        const data=await native('all'), encoded=records=>JSON.stringify({format:'kritado',version:1,records});
        const records=readBackup(encoded(data)), entry=records.find(r=>r.kind==='journal'&&r.value.id===id)?.value;
        let rejected=false;
        try{readBackup(encoded(data.filter(r=>r.kind!=='attachment'||r.value.id!==photoId)));}catch(error){rejected=error.message.includes('journal attachment');}
        return rejected&&entry.favorite&&entry.formatted&&entry.attachments.includes(photoId)&&entry.trackers[0].name==='Distance';
      },[entryId,photoId]);
      assert(valid);
      await click(action('journal-open'));await openEntry();await waitFor(field);
      await send('Emulation.setDeviceMetricsOverride',{width:1200,height:840,deviceScaleFactor:1,mobile:false});
      try{
        await evaluate(()=>{document.activeElement.blur();window.scrollTo(0,0);});
        await screenshot('journal-day-1200');
      }finally{await send('Emulation.clearDeviceMetricsOverride');}
      await click('#journal-entries '+action('journal-file',photoId));
      await waitFor('#sheet[open] '+action('journal-remove-file',photoId));
      await evaluate(()=>{window.confirm=()=>true;});
      await click('#sheet[open] '+action('journal-remove-file',photoId));
      await wait(async()=>!await row('attachment',photoId),'An unreferenced attachment was not removed.');
      assert(!(await row('journal',entryId)).attachments.length);
      assert.equal(exceptions.length,0,exceptions.map(e=>e.exception?.description||e.text).join('\n'));
      console.log(platform+': journal calendar, title and details, safe formatting, timeline, gallery, templates, HTML export, and media backup passed.');
    }finally{
      await call('commit',{upsert:fixtures.previous,drop:drops});
      await reload();
    }
  }else if(process.argv.includes('--journal181')){
    const action=(name,id)=>'[data-action="'+name+'"]'+(id?'[data-id="'+id+'"]':'');
    const wait=async(predicate,message)=>{
      for(let i=0;i<65;i++){if(await predicate())return;await delay(100);}
      throw new Error(message);
    };
    const view=()=>call('load');
    const reload=()=>evaluate(()=>dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'workspaceChanged'}})));
    const choose=async(selector,value)=>evaluate((s,v)=>{
      const el=document.querySelector(s);el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));
    },selector,value);
    const marker='Source <script> fixture '+Date.now(), line='Confirm supplier minimum';
    const fixture=await evaluate(async(marker,line)=>{
      const {native}=await import('/native.js'),{makeJournal,makeTask,shiftDay,dayKey}=await import('/model.js');
      const today=dayKey(), next=shiftDay(today,1), due=shiftDay(today,4), reminder=due+'T12:05';
      const origin=makeTask('Send pricing draft',{planned:today,due,reminder});
      const entry=makeJournal(today,{body:marker+'\n'+line});
      const outside=makeJournal(shiftDay(today,-1),{body:'Out of range '+marker});
      const tasks=[origin,...Array.from({length:20},(_,i)=>makeTask('Agenda fixture '+i,{planned:today}))];
      await native('commit',{upsert:[...tasks.map(value=>({kind:'task',value})),...([entry,outside].map(value=>({kind:'journal',value})))],drop:[]});
      return {origin,entry,outside,today,next,tasks:tasks.map(t=>t.id)};
    },marker,line);
    const {origin,entry,today,next}=fixture, drops=[...fixture.tasks.map(id=>({kind:'task',id})),{kind:'journal',id:entry.id},{kind:'journal',id:fixture.outside.id}];
    const row=(kind,id)=>view().then(rows=>rows.find(r=>r.kind===kind&&r.value.id===id)?.value);
    const field='.journal-text[data-journal-id="'+entry.id+'"]';
    const menu=async()=>{await waitFor(action('journal-entry-menu',entry.id));await click(action('journal-entry-menu',entry.id));await waitFor('#sheet[open] #journal-date-form');};
    const close=async()=>{await click('#sheet '+action('close'));await waitFor('#sheet:not([open])');};
    try{
      await reload();
      await click(action('workspace-today'));
      await waitFor('#agenda '+action('task',origin.id));
      assert(await evaluate(()=>document.querySelector('#agenda').firstElementChild.id==='inline-slot'));
      assert(!((await text('#agenda')).includes(marker)));
      await click(action('journal-open'));
      await click(action('journal-search'));
      await fill('#journal-query',marker);
      await choose('#journal-search-form [name=from]',today);
      await choose('#journal-search-form [name=to]',today);
      assert.match(await text('#journal-search-count'),/^1 entry$/);
      assert(!(await text('#journal-search-results')).includes(marker));
      await click('#journal-search-results '+action('journal-view-entry',entry.id));
      await waitFor(field);
      await wait(()=>evaluate(s=>document.activeElement===document.querySelector(s),field),'Search did not focus the source entry.');
      await evaluate((s,line)=>{
        const field=document.querySelector(s),index=field.value.indexOf(line);field.setSelectionRange(index,index+line.length);
      },field,line);
      await click(action('journal-create-task',entry.id));await waitFor('#journal-task-form');
      assert.equal(await evaluate(()=>document.querySelector('#journal-task-title').value),line);
      await click('#journal-task-form '+action('cancel'));
      assert(!(await view()).some(r=>r.kind==='task'&&r.value.title===line));
      await click(action('journal-create-task',entry.id));await waitFor('#journal-task-form');
      await fill('#journal-task-title',line);
      await choose('#journal-task-form [name=planned]',next);
      await evaluate(()=>{
        const host=window.chrome?.webview||MessagePort.prototype, original=host.postMessage;
        host.postMessage=function(value,...rest){
          const request=typeof value==='string'?JSON.parse(value):value;
          if(request?.command==='commit'&&request.data.upsert.some(row=>row.kind==='journal')&&request.data.upsert.some(row=>row.kind==='task')){
            host.postMessage=original;
            throw new Error('Synthetic follow-up write failure');
          }
          return original.call(this,value,...rest);
        };
        document.querySelector('#journal-task-form').requestSubmit();
      });
      await waitFor('#journal-task-form #form-error:not([hidden])');
      assert(!(await view()).some(r=>r.kind==='task'&&r.value.title===line));
      assert(!(await row('journal',entry.id)).taskIds?.length);
      await submit('journal-task-form');
      const created=(await view()).filter(r=>r.kind==='task'&&r.value.title===line);
      if(created[0])drops.push({kind:'task',id:created[0].value.id});
      assert.equal(created.length,1);
      const taskId=created[0].value.id;
      assert.deepEqual((await row('journal',entry.id)).taskIds,[taskId]);
      await click('.journal-linked '+action('task',taskId));await waitFor('#task-form');
      await click('#task-form details:has(>div>.task-journal)>summary');
      assert((await text('.task-journal summary')).includes('(1)'));
      await click('.task-journal summary');
      await click('#task-form '+action('journal-view-entry',entry.id));await waitFor(field);
      await menu();
      await click(action('journal-link-task',entry.id));
      await fill('#journal-task-query',origin.title);
      await click('#journal-task-picker button[value="'+origin.id+'"]');
      await wait(()=>row('journal',entry.id).then(e=>e.taskIds.includes(origin.id)),'Existing task was not linked.');
      await waitFor('#sheet:not([open])');
      await fill(field,'Edited '+marker);
      await wait(()=>row('journal',entry.id).then(e=>e.body==='Edited '+marker),'Edited entry did not save.');
      await menu();
      await click('#sheet .journal-history summary');
      await click('#sheet .journal-history details summary');
      await click(action('journal-restore-text',entry.id));
      await wait(()=>row('journal',entry.id).then(e=>e.body===entry.body),'History restore did not restore the earlier text.');
      await waitFor('#sheet:not([open])');
      await menu();
      await choose('#journal-date-form [name=day]',next);
      await submit('journal-date-form');
      assert.equal((await row('journal',entry.id)).day,next);
      assert.deepEqual((await row('journal',entry.id)).taskIds,[taskId,origin.id]);
      await wait(()=>evaluate(day=>document.querySelector('#journal-date')?.value===day,next),'Moving the entry did not open its new date.');
      assert.equal(await evaluate(()=>document.querySelector('#journal-date').value),next);
      await menu();
      await click('#sheet '+action('journal-delete',entry.id));await waitFor('#sheet:not([open])');
      assert((await row('journal',entry.id)).deleted>0);
      await click(action('scope','trash'));
      await click(action('journal-restore',entry.id));
      await wait(()=>row('journal',entry.id).then(e=>!e.deleted),'Could not restore linked source.');
      await click(action('workspace-today'));
      await click(action('task',origin.id));await waitFor('#task-form');
      await click('.task-journal summary');
      await click(action('journal-task-note',origin.id));
      await fill('#journal-note-text','Private task note '+marker);
      await evaluate(()=>document.querySelector('#journal-note-form').requestSubmit());
      await waitFor('#task-form');
      const note=(await view()).find(r=>r.kind==='journal'&&r.value.type==='taskNote'&&r.value.taskIds.includes(origin.id));
      assert(note);
      drops.push({kind:'journal',id:note.value.id});
      await close();
      await click(action('journal-open'));await click(action('journal-view','day'));
      await click(action('journal-review'));
      await waitFor('#journal-review:not([hidden]) '+action('plan-task',origin.id));
      await click('#journal-review '+action('plan-task',origin.id));
      await choose('#plan-form [name=day]',next);
      await submit('plan-form');
      const moved=await row('task',origin.id);
      assert.deepEqual([moved.planned,moved.due,moved.reminder],[next,origin.due,origin.reminder]);
      await click(action('journal-review-mode','weekly'));
      assert.match(await text('#journal-review-title'),/Weekly review/);
      await click(action('journal-review-mode','daily'));
      const reviewId=fixture.tasks[1], reviewTitle='Review follow-up '+marker;
      await click(action('journal-review-follow-up',reviewId));
      await fill('#journal-task-title',reviewTitle);
      await submit('journal-task-form');
      const review=(await view()).find(r=>r.kind==='journal'&&r.value.type==='daily'&&r.value.taskIds?.includes(reviewId));
      assert(review);
      drops.push({kind:'journal',id:review.value.id});
      drops.push({kind:'task',id:review.value.taskIds.find(id=>id!==reviewId)});
      await click(action('journal-review-leave',reviewId));
      assert.equal((await row('task',reviewId)).planned,today);
      await send('Emulation.setDeviceMetricsOverride',{width:320,height:700,deviceScaleFactor:1,mobile:false});
      try{
        await screenshot('journal-review-320');
        const sizing=await evaluate(()=>({width:innerWidth,content:document.documentElement.scrollWidth}));
        assert(sizing.content<=sizing.width,'Review overflowed at 320px: '+JSON.stringify(sizing));
      }finally{await send('Emulation.clearDeviceMetricsOverride');}
      assert(await evaluate(()=>!document.querySelector('.journal-layout').checkVisibility()));
      await click(action('journal-close-review'));
      assert(await evaluate(()=>document.querySelector('.journal-layout').checkVisibility()&&document.querySelector('#journal-review').hidden));
      const exports=[];
      for(const format of ['txt','md']){
        await click(action('journal-export'));
        await choose('#journal-export-form [name=to]',next);
        await choose('#journal-export-form [name=format]',format);
        if(format==='md')await click('#journal-export-form [name=logNotes]');
        await evaluate(()=>{
          const host=window.chrome?.webview||MessagePort.prototype, original=host.postMessage;
          window.journalExport=null;
          host.postMessage=function(value,...rest){
            const request=typeof value==='string'?JSON.parse(value):value;
            if(request?.command==='export'){window.journalExport=request.data;host.postMessage=original;throw new Error('Export intercepted for verification');}
            return original.call(this,value,...rest);
          };
          document.querySelector('#journal-export-form').requestSubmit();
        });
        await wait(()=>evaluate(()=>Boolean(window.journalExport)),'Export did not reach the native picker.');
        exports.push(await evaluate(()=>window.journalExport));
        await close();
      }
      assert(exports[0].name.endsWith('.txt')&&exports[1].name.endsWith('.md'));
      assert(exports[0].text.includes(marker)&&!exports[0].text.includes('Private task note')&&!exports[0].text.includes('Out of range'));
      assert(exports[1].text.includes('Private task note')&&exports[1].text.includes('&lt;script&gt;')&&!exports[1].text.includes('<script>'));
      await click('.journal-write-now');
      await click(action('journal-template'));
      await click(action('journal-use-template','decision'));
      await wait(()=>view().then(rows=>rows.some(r=>r.kind==='journal'&&r.value.day===today&&r.value.body.startsWith('What changed?'))),'Template did not create a dated entry.');
      const template=(await view()).find(r=>r.kind==='journal'&&r.value.day===today&&r.value.body.startsWith('What changed?'));
      drops.push({kind:'journal',id:template.value.id});
      const measured=await evaluate(async()=>{
        const {Journal}=await import('/journal.js'),{makeJournal,shiftDay,dayKey,readBackup}=await import('/model.js');
        const {native}=await import('/native.js'),records=new Map();
        const stored=await native('all');
        const valid=readBackup(JSON.stringify({format:'kritado',version:1,records:stored}));
        const links=record=>JSON.stringify(record.value.taskIds||[]);
        const same=stored.filter(r=>r.kind==='journal').every(r=>links(r)===links(valid.find(v=>v.kind===r.kind&&v.value.id===r.value.id)));
        for(let i=0;i<1095;i++){const row=makeJournal(shiftDay(dayKey(),-i),{body:'x'.repeat(2048)+(i===1000?'needle':'')});records.set(row.id,row);}
        const journal=new Journal(records,()=>{},()=>{});journal.rebuild();
        const start=performance.now(), matches=journal.search('needle');
        return {same,matches:matches.length,ms:performance.now()-start};
      });
      assert(measured.same&&measured.matches===1&&measured.ms<150,JSON.stringify(measured));
      assert.equal(exceptions.length,0,exceptions.map(e=>e.exception?.description||e.text).join('\n'));
      console.log(platform+': journal follow-through, recovery, private search, exports, daily and weekly review, and backup fields passed. Search: '+measured.ms.toFixed(1)+' ms.');
    }finally{
      await call('commit',{upsert:[],drop:drops});
      await reload();
    }
  }else if(process.argv.includes('--journal-trash')){
    const fixture=await evaluate(async()=>{
      const {native}=await import('/native.js'),{makeTask,makeJournal,dayKey}=await import('/model.js');
      const original=(await native('load')).find(r=>r.kind==='settings'&&r.value.id==='preferences');
      const settings={kind:'settings',value:{...original?.value,id:'preferences',home:'journal',welcomeSeen:true}};
      const deleted=Date.now(),task=makeTask('Private deleted task '+crypto.randomUUID(),{deleted});
      const entries=Array.from({length:51},(_,i)=>makeJournal(dayKey(),{title:'Fixture '+i,deleted:deleted-i}));
      const records=[{kind:'task',value:task},...entries.map(value=>({kind:'journal',value}))];
      await native('commit',{upsert:[settings,...records],drop:[]});
      return {original,task:task.title,first:entries[0].id,last:entries[50].id,drop:records.map(r=>({kind:r.kind,id:r.value.id}))};
    });
    try{
      await send('Page.reload');await waitFor('html[data-home=journal] #journal-library:not([hidden])');
      await click('.journal-tools summary');await click('.journal-tools [data-action=journal-trash]');await waitFor('#sheet[open] #journal-trash-rows');
      assert(!(await text('#journal-trash-rows')).includes(fixture.task));
      await click('#sheet [data-action=journal-trash-more]');
      await waitFor('#sheet [data-id="'+fixture.last+'"]');
      await click('#sheet [data-action=journal-restore][data-id="'+fixture.first+'"]');
      await waitFor('#journal-library [data-action=journal-view-entry][data-id="'+fixture.first+'"]');
      await evaluate(()=>window.confirm=()=>false);
      await click('#sheet [data-action=journal-purge][data-id="'+fixture.last+'"]');
      assert((await call('load')).some(r=>r.kind==='journal'&&r.value.id===fixture.last));
      await evaluate(()=>window.confirm=()=>true);
      await click('#sheet [data-action=journal-purge][data-id="'+fixture.last+'"]');
      for(let attempt=0;attempt<30&&(await call('load')).some(r=>r.kind==='journal'&&r.value.id===fixture.last);attempt++)await delay(50);
      assert(!(await call('load')).some(r=>r.kind==='journal'&&r.value.id===fixture.last));
      await click('#sheet [data-action=close]');await waitFor('#sheet:not([open])');
      assert(await evaluate(()=>!document.querySelector('#journal-library').hidden&&document.documentElement.dataset.home==='journal'));
      assert.equal(exceptions.length,0);
      console.log(platform+': Journal-only Trash pagination, task isolation, restore, confirmed deletion and return passed.');
    }finally{
      await call('commit',{upsert:fixture.original?[fixture.original]:[],drop:fixture.original?fixture.drop:[...fixture.drop,{kind:'settings',id:'preferences'}]});
    }
  }else if(process.argv.includes('--journal180')){
    if(await evaluate(()=>Boolean(document.querySelector('#sheet[open] #welcome-flow')))){
      await click('[data-action=welcome-finish]');await waitFor('#sheet:not([open])');
    }
    const day='2024-02-29', marker='kritado-journal-privacy-fixture';
    const suffix=Date.now();
    const fields='.journal-text';
    const action=(name,id)=>'[data-action="'+name+'"]'+(id?'[data-id="'+id+'"]':'');
    const state=()=>call('load');
    const entries=async()=>(await state()).filter(r=>r.kind==='journal').map(r=>r.value);
    const wait=async(predicate,message)=>{
      for(let i=0;i<55;i++){if(await predicate())return;await delay(100);}
      throw new Error(message);
    };
    const chooseDay=async value=>evaluate(v=>{
      const field=document.querySelector('#journal-date');field.value=v;field.dispatchEvent(new Event('change',{bubbles:true}));
    },value);
    const open=async()=>{
      await click(action('scope','journal'));
      await waitFor('#journal-library:not([hidden])');
      await click(action('journal-view','day'));await chooseDay(day);
    };
    const entry=async id=>(await entries()).find(e=>e.id===id);
    const status=()=>text('#journal-entries .journal-status');
    const keyboard=(key,ctrl=false)=>evaluate((key,ctrl)=>document.activeElement.dispatchEvent(
      new KeyboardEvent('keydown',{key,ctrlKey:ctrl,bubbles:true,cancelable:true})),key,ctrl);
    const previous=(await state()).filter(r=>(r.kind==='task'&&/^journal-task-\d+(?:-next|-deleted)?$/.test(r.value.id))||
      (r.kind==='journal'&&r.value.day===day&&r.value.body===marker));
    if(previous.length)await call('commit',{upsert:[],drop:previous.map(r=>({kind:r.kind,id:r.value.id}))});
    const before=(await entries()).filter(e=>e.day===day).length;
    const done='journal-task-'+suffix;
    await evaluate(async(day,done)=>{
      const {makeTask,shiftDay}=await import('/model.js'), {native}=await import('/native.js');
      const when=(date,time)=>new Date(date+'T'+time).getTime();
      const make=(title,id,completed,extra)=>({kind:'task',value:makeTask(title,{id,completed,
        created:when(day,'08:00'),...extra})});
      await native('commit',{upsert:[
        make('Literal <b> title #1',done,when(day,'23:55'),{focusMinutes:42}),
        make('Following midnight',done+'-next',when(shiftDay(day,1),'00:05')),
        make('Deleted completion',done+'-deleted',when(day,'09:00'),{deleted:Date.now()})
      ],drop:[]});
      dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'workspaceChanged'}}));
    },day,done);
    if(platform==='windows'){
      await keyboard('j',true);await waitFor('#journal-heading');await chooseDay(day);
    }else await open();
    await wait(()=>evaluate(id=>!!document.querySelector('#journal-context [data-id="'+id+'"]'),done),'Your day did not load.');
    assert.equal((await entries()).filter(e=>e.day===day).length,before);
    await click('.journal-day-tasks>summary');
    assert.match(await text('#journal-context'),/Focus 42 min/);
    const preview=await evaluate(()=>document.querySelector('#journal-context').innerHTML);
    assert(!preview.includes('<b> title')&&!preview.includes('Deleted completion'));
    assert(!await evaluate(id=>!![...document.querySelectorAll('#journal-context .journal-reopen')].find(b=>b.dataset.id===id+'-next'),done));
    await click('#journal-context '+action('task',done));
    await waitFor('#task-form');
    await click('#sheet '+action('close'));
    assert(await evaluate(()=>!document.querySelector('#journal-pane').hidden));
    await click('#journal-day-timeline '+action('start-writing'));
    const id=await evaluate(()=>document.querySelector('.journal-text').dataset.journalId);
    const original=marker+'\nLine two <script>\nPrivate third line';
    await fill(fields,original);
    assert.match(await status(),/Saving/);
    await wait(async()=>(await entry(id))?.body===original,'Journal debounce did not save.');
    await wait(async()=>/Saved on this device/.test(await status()),'Missing saved announcement.');
    await click(action('journal-insert'));
    await wait(async()=>(await entry(id))?.body.includes('- Literal <b> title #1'),'Completed task snapshot did not save.');
    const snapshot=(await entry(id)).body;
    assert(snapshot.includes(original));

    await evaluate(platform=>{
      const host=platform==='windows'?window.chrome.webview:MessagePort.prototype;
      const original=host.postMessage;
      host.postMessage=function(message,...args){
        let data=typeof message==='string'?JSON.parse(message):message;
        if(data?.command==='commit'&&data.data.upsert.some(row=>row.kind==='journal')){
          host.postMessage=original;
          throw new Error('Synthetic journal write failure');
        }
        return original.call(this,message,...args);
      };
    },platform);
    const latest=snapshot+'\nDraft through failure';
    await fill(fields,latest);
    await wait(async()=>/Not saved/.test(await status()),'Missing write failure announcement.');
    assert.equal(await evaluate(()=>document.querySelector('.journal-text').value),latest);
    assert.equal((await entry(id)).body,snapshot);
    await click(action('journal-retry',id));
    await wait(async()=>(await entry(id))?.body===latest,'Retry did not persist the entry.');

    await fill(fields,latest+'\nFlushed before leaving');
    await click('#journal-back');await waitFor('#journal-day-timeline:not([hidden])');
    await chooseDay('2024-03-01');
    await wait(async()=>(await entry(id))?.body.endsWith('Flushed before leaving'),'Changing dates lost the pending journal edit.');
    await chooseDay(day);
    const saved=await entry(id);
    const deleteEntry=async()=>{
      await click('#journal-day-timeline '+action('journal-view-entry',id));
      await click(action('journal-entry-menu',id));await waitFor('#sheet[open] #journal-date-form');
      await click('#sheet '+action('journal-delete',id));await waitFor('#sheet:not([open])');
    };
    assert.equal(saved.day,day);
    await click(action('journal-back'));
    await click(action('open-calendar'));
    await click(action('previous'));
    await evaluate(day=>{
      const model=document.querySelector('[data-action=workspace-today]');
      model.click();document.querySelector('[data-action=journal-open]').click();
      document.querySelector('[data-action=journal-view][data-id=day]').click();
      const field=document.querySelector('#journal-date');field.value=day;field.dispatchEvent(new Event('change',{bubbles:true}));
    },day);
    await deleteEntry();
    await wait(async()=>Boolean((await entry(id))?.deleted),'Delete did not move the entry to Trash.');
    await click(action('undo'));
    await wait(async()=>(await entry(id))?.deleted===0,'Undo did not restore the entry.');
    await deleteEntry();
    await wait(async()=>Boolean((await entry(id))?.deleted),'Second delete did not move the entry.');
    await click(action('scope','trash'));
    await click(action('journal-restore',id));
    await wait(async()=>(await entry(id))?.deleted===0,'Restore from Trash failed.');
    await open();
    await deleteEntry();
    await wait(async()=>Boolean((await entry(id))?.deleted),'Trash fixture was not deleted.');
    await click(action('scope','trash'));
    await evaluate(()=>window.confirm=()=>false);
    await click(action('journal-purge',id));
    assert(await entry(id));
    await evaluate(()=>window.confirm=()=>true);
    await click(action('journal-purge',id));
    await wait(async()=>!(await entry(id)),'Confirmed deletion did not remove the record.');

    await open();await click('#journal-day-timeline '+action('start-writing'));
    await fill(fields,marker);
    await wait(async()=>(await entries()).some(e=>e.body===marker),'Persistent fixture was not written.');
    const persisted=(await entries()).find(e=>e.body===marker);
    await evaluate(()=>document.querySelector('.journal-text').focus());
    await keyboard('Escape');
    assert(await evaluate(()=>document.activeElement.id==='journal-back'&&document.activeElement.getClientRects().length>0));
    await keyboard('Escape');await waitFor('#journal-day-timeline:not([hidden])');
    await keyboard('Escape');await waitFor('#journal-pane[hidden]');
    await click(action('workspace-today'));
    await click(action('journal-open'));
    await chooseDay(day);
    await evaluate(()=>{
      const back=document.querySelector('[data-action=journal-back]');
      back.click();
    });

    await click(action('scope','journal'));
    await chooseDay(day);
    const validation=await evaluate(async(saved)=>{
      const {readBackup,writeBackup,makeJournal}=await import('/model.js');
      const pack=values=>JSON.stringify({format:'kritado',version:1,records:values.map(value=>({kind:'journal',value}))});
      const reject=values=>{try{readBackup(pack(values));return false;}catch{return true;}};
      const legacy=readBackup('{"format":"kritado","version":1,"records":[]}');
      const restored=readBackup(pack([saved]))[0].value;
      const exact=Object.keys(saved).every(field=>JSON.stringify(saved[field])===JSON.stringify(restored[field]));
      const roundTrip=readBackup(writeBackup([{kind:'journal',value:saved}]));
      const tooMany=Array.from({length:20001},(_,i)=>({kind:'journal',value:{...saved,id:'j:cap'+i}}));
      let exportRejected=false;
      try{writeBackup(tooMany);}catch(error){exportRejected=/too many journal entries/.test(error.message);}
      return {exportRoundTrip:roundTrip[0].value.body===saved.body,exportRejected,exact,old:legacy.length===0,day:reject([{...saved,day:'2023-02-29'}]),
        size:reject([{...saved,body:'x'.repeat(40001)}]),dup:reject([saved,saved]),
        cap:reject(tooMany.map(row=>row.value))};
    },persisted);
    assert(Object.values(validation).every(Boolean),JSON.stringify(validation));
    assert((await call('all')).some(r=>r.kind==='journal'&&r.value.id===persisted.id));
    assert(!(await call('widgetPreview',{source:'today'})).rows.some(row=>row.id===persisted.id));
    const privacy=await evaluate(async marker=>{
      const {native}=await import('/native.js'), {makeJournal,dayKey}=await import('/model.js');
      const records=await native('load');
      const pref=records.find(r=>r.kind==='settings')?.value||{id:'preferences'};
      const today=dayKey(), row=makeJournal(today,{body:marker+'\nSECOND_LINE\nHIDDEN_THIRD_LINE'});
      await native('commit',{upsert:[{kind:'journal',value:row},{kind:'settings',value:{...pref,reminderPrivacy:true,journalPreviews:true}}],drop:[]});
      dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'workspaceChanged'}}));
      return {row,pref,today};
    },marker+'-today');
    await click(action('workspace-today'));
    assert(!(await text('#agenda')).includes('SECOND_LINE'));
    await click(action('open-calendar'));
    await click(action('calendar-layer','journal'));
    const dateCell=action('date',privacy.today);
    await waitFor(dateCell+' .journal-marker');
    assert.match(await evaluate(s=>document.querySelector(s).getAttribute('aria-label'),dateCell),/journal entry/);
    assert.match(await text('.calendar-legend'),/Journal entry/);
    await click(dateCell);
    await wait(async()=>/SECOND_LINE/.test(await text('#calendar-journal')),'Missing calendar journal preview.');
    await call('commit',{upsert:[{kind:'settings',value:{...privacy.pref,reminderPrivacy:false,journalPreviews:false}}],drop:[]});
    await evaluate(()=>dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'workspaceChanged'}})));
    await wait(async()=>!(await text('#calendar-journal')).includes('SECOND_LINE'),'Privacy did not hide the journal preview.');
    await click(action('workspace-today'));
    await call('commit',{upsert:[{kind:'settings',value:privacy.pref}],drop:[{kind:'journal',id:privacy.row.id}]});
    const roundtrip=await evaluate(async id=>{
      const {native}=await import('/native.js'), {readBackup}=await import('/model.js');
      const {taskNotesText,taskNotesMarkdown}=await import('/handoff.js');
      const records=readBackup(JSON.stringify({format:'kritado',version:1,records:await native('all')}));
      const journal=records.find(r=>r.kind==='journal'&&r.value.id===id).value;
      const legacy=records.filter(r=>r.kind!=='journal');
      await native('commit',{replace:true,upsert:legacy,drop:[]});
      const oldRestored=(await native('load')).every(r=>r.kind!=='journal');
      await native('commit',{replace:true,upsert:records,drop:[]});
      const loaded=await native('all');
      const restored=loaded.find(r=>r.kind==='journal'&&r.value.id===id)?.value;
      const tasks=loaded.filter(r=>r.kind==='task').map(r=>r.value);
      const text=[taskNotesText(tasks,()=> '',()=>''),taskNotesMarkdown(tasks,()=> '',()=> '')];
      return {oldRestored,journal,restored,privateJournal:text.every(value=>!value.includes(journal.body))};
    },persisted.id);
    assert(roundtrip.oldRestored&&roundtrip.privateJournal);
    assert.deepEqual(roundtrip.restored,roundtrip.journal);
    await evaluate(()=>dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'workspaceChanged'}})));
    assert.equal(exceptions.length,0,exceptions.map(e=>e.exception?.description||e.text).join('\n'));
    console.log(platform+': journal autosave, recovery and retry, date flush, task context and insertion, backup validation, and Trash passed.');
  }else if(process.argv.includes('--fit160')){
    const byId=async id=>(await call('load')).find(row=>row.kind==='task'&&row.value.id===id)?.value;
    const waitValue=async predicate=>{
      for(let i=0;i<35;i++){if(await predicate())return;await delay(100);}
      throw new Error('Timed out waiting for '+predicate);
    };
    const close=async()=>{await click('#sheet [data-action=close]');await waitFor('#sheet:not([open])');};
    const action=(name,id)=>'[data-action="'+name+'"][data-id="'+id+'"]';
    const suffix=Date.now(), first='pick-'+suffix, old='expired-'+suffix, recurring='repeat-'+suffix, child='child-'+suffix;
    const dates=await evaluate(async(first,old,recurring,child)=>{
      const m=await import('/model.js'), {native}=await import('/native.js');
      const today=m.dayKey(), tomorrow=m.shiftDay(today,1), yesterday=m.shiftDay(today,-1);
      const fixtures=[
        m.makeTask('Pick a future task',{id:first,planned:tomorrow,due:tomorrow}),
        m.makeTask('Expired Today pick',{id:old,dailySelection:yesterday}),
        m.makeTask('Repeat with a Today pick',{id:recurring,planned:today,repeat:'daily',dailySelection:today}),
        m.makeTask('Review pick details',{id:child,parentId:first,due:tomorrow,planned:tomorrow})
      ];
      await native('commit',{drop:[],upsert:fixtures.map(value=>({kind:'task',value}))});
      dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'workspaceChanged'}}));
      return {today,tomorrow};
    },first,old,recurring,child);
    await click('[data-action=workspace-today]');
    const group='[data-action=group-today]';
    if(await evaluate(s=>document.querySelector(s).getAttribute('aria-pressed')==='true',group)){
      await click(group);
      await waitValue(async()=>await evaluate(s=>document.querySelector(s).getAttribute('aria-pressed')==='false',group));
    }
    await waitFor(action('task',recurring));
    assert.equal(await evaluate(id=>!!document.querySelector('[data-action=task][data-id="'+id+'"]'),old),false);
    await click('[data-action=scope][data-id=inbox]');
    await click(action('task',first));
    await click(action('toggle-today',first));
    await waitValue(async()=>(await byId(first)).dailySelection===dates.today);
    const picked=await byId(first);
    assert.equal(picked.planned,dates.tomorrow);
    assert.equal(picked.due,dates.tomorrow);
    await close();
    await click('[data-action=workspace-today]');
    await waitFor(action('task',first));
    assert.match(await evaluate(s=>document.querySelector(s).closest('.agenda-group').querySelector('h3').textContent,action('task',first)),/Today's picks/);
    assert.equal(await evaluate(s=>document.querySelectorAll(s).length,action('task',first)),1);
    const progress=await text('.agenda-completion span');
    const expand=action('expand-steps',first);
    const inlineChild=action('complete',child)+'[data-inline-parent="'+first+'"]';
    assert(!(await evaluate(s=>document.querySelector(s)!=null,inlineChild)));
    await click(expand);
    await waitFor(inlineChild);
    assert.equal(await evaluate(s=>document.querySelector(s).getAttribute('aria-expanded'),expand),'true');
    assert.equal(await text('.agenda-completion span'),progress);
    await evaluate(s=>document.querySelector(s).focus(),inlineChild);
    await click(inlineChild);
    await waitValue(async()=>Boolean((await byId(child)).completed));
    assert.equal((await byId(child)).due,dates.tomorrow);
    assert.equal(await evaluate(s=>document.activeElement.matches(s),inlineChild),true);
    assert.match(await evaluate(s=>document.querySelector(s).getAttribute('aria-label'),inlineChild),/^Reopen/);
    await click('[data-action=undo]');
    await waitValue(async()=>!(await byId(child)).completed);
    await click(expand);
    assert(!(await evaluate(s=>document.querySelector(s)!=null,inlineChild)));
    const widget=await call('widgetPreview',{source:'today'});
    assert(widget.rows.some(row=>row.id===first));
    assert(!widget.rows.some(row=>row.id===old));
    await click('[data-action=share]');
    assert.match(await text('#share-preview'),/Pick a future task/);
    await close();
    await click(action('complete',recurring));
    await waitValue(async()=>(await byId(recurring+':1'))?.planned===dates.tomorrow);
    assert.equal((await byId(recurring+':1')).dailySelection,'');
    assert.equal(await evaluate(s=>document.querySelectorAll(s).length,action('task',recurring+':1')),0);

    await click(action('task',first));
    await click(action('toggle-today',first));
    await waitValue(async()=>(await byId(first)).dailySelection==='');
    await close();
    await click('[data-action=undo]');
    await waitValue(async()=>(await byId(first)).dailySelection===dates.today);
    await click('[data-action=scope][data-id=inbox]');
    await click('[data-action=bulk]');
    await click('#bulk-form input[value="'+old+'"]');
    await fill('#batch-operation','today');
    await submit('bulk-form');
    await waitValue(async()=>(await byId(old)).dailySelection===dates.today);
    assert.equal((await byId(old)).planned,'');
    await click('[data-action=undo]');
    await waitValue(async()=>(await byId(old)).dailySelection!==dates.today);

    await click('[data-action=open-calendar]');
    await waitFor('.month-grid .date-cell.chosen');
    const original=await evaluate(()=>{
      const date=document.querySelector('#calendar .date-cell.chosen');
      date.focus();return date.dataset.id;
    });
    const press=async(key,windowsVirtualKeyCode)=>{
      await send('Input.dispatchKeyEvent',{type:'keyDown',key,code:key,windowsVirtualKeyCode});
      await send('Input.dispatchKeyEvent',{type:'keyUp',key,code:key,windowsVirtualKeyCode});
    };
    await press('ArrowRight',39);
    const selected=await evaluate(async start=>{
      const {shiftDay}=await import('/model.js');
      return {actual:document.activeElement.dataset.id,expected:shiftDay(start,1),tab:document.activeElement.tabIndex,
        tabStops:document.querySelectorAll('#calendar .date-cell[tabindex="0"]').length};
    },original);
    assert.equal(selected.actual,selected.expected);
    assert.equal(selected.tab,0);
    assert.equal(selected.tabStops,1);
    await press('Home',36);
    const pos=await evaluate(()=>Array.from(document.querySelectorAll('#calendar .date-cell')).indexOf(document.activeElement));
    assert(pos>=0&&pos%7===0);
    await press('End',35);
    const last=await evaluate(()=>Array.from(document.querySelectorAll('#calendar .date-cell')).indexOf(document.activeElement));
    assert(last>=0&&last%7===6);
    await openSettings();await openSettingsPanel('help');
    await click('[data-action=privacy]');
    assert.match(await text('#policy-content'),/Kritado does not collect personal information/);
    assert.doesNotMatch(await text('#policy-content'),/arrival reminder/i);
    assert.equal(await evaluate(()=>document.querySelectorAll('#policy-content h1').length),0);
    await close();
    assert.equal(exceptions.length,0,exceptions.map(e=>e.exception?.description||e.text).join('\n'));
    console.log(platform+': Today picks, inline subtasks, Undo, recurrence, widget and share parity, calendar keyboard navigation, and the bundled privacy policy passed.');
  }else if(process.argv.includes('--appearance150')){
    if(await evaluate(()=>!!document.querySelector('#sheet[open] #welcome-flow'))){await click('[data-action=welcome-finish]');await waitFor('#sheet:not([open])');}
    const dataset=()=>evaluate(()=>({
      palette:document.documentElement.dataset.palette,
      theme:document.documentElement.dataset.theme,
      font:document.documentElement.dataset.font,
      text:document.documentElement.dataset.text
    }));
    const prefs=async()=>(await call('load')).find(row=>row.kind==='settings')?.value||{};
    const change=(selector,value)=>evaluate((s,v)=>{
      const input=document.querySelector(s);input.value=v;input.dispatchEvent(new Event('change',{bubbles:true}));
    },selector,value);
    const choose=key=>click('#settings-form label:has(input[name=palette][value='+key+'])');
    const settings=async()=>{await openSettings();await openSettingsPanel('appearance');};
    const visible=selector=>evaluate(s=>!!document.querySelector(s)?.checkVisibility(),selector);
    const focused=selector=>evaluate(s=>{
      const target=document.querySelector(s);
      return !!target?.checkVisibility()&&document.activeElement===target;
    },selector);
    const back=async name=>{
      await click('#settings-back');
      const summary='#settings-form .settings-section[data-panel='+name+']>summary';
      assert(await focused(summary),'Focus returns to the visible '+name+' destination');
    };
    const close=async()=>{
      await click('#sheet [data-action=close]');
      await waitFor('#sheet:not([open])');
    };
    const initial=await dataset(), storedInitial=await prefs();
    await openSettings();
    const pages={planning:'[name=planningAI]',reminders:'[name=quietStart]',journal:'[name=journalPreviews]',
      tools:'[data-action=focus]',backups:'[data-action=protected-backup]',help:'[data-action=privacy]'};
    assert(await visible('#preference-home'));
    assert(await visible('#settings-form [data-action=sync-open]'));
    assert(!await visible('#preference-fontFamily'),'Appearance fields start behind their destination');
    const saveButton='#settings-form .form-actions [type=submit]', cancelButton='#settings-form .form-actions [data-action=cancel]';
    const home=await evaluate(()=>document.querySelector('#settings-form [name=home]').value);
    assert(!await visible(saveButton)&&!await visible(cancelButton),'Clean settings index has a single close action');
    await change('#settings-form [name=home]',home==='tasks'?'both':'tasks');
    assert(await visible(saveButton)&&await visible(cancelButton),'Unsaved home choice exposes Save and Cancel');
    await change('#settings-form [name=home]',home);
    assert(!await visible(saveButton)&&!await visible(cancelButton),'Restoring the saved home choice hides redundant actions');
    for(const [name,control] of Object.entries(pages)){
      await openSettingsPanel(name);
      assert(await visible('#settings-form '+control),name+' exposes its settings');
      assert(await visible(saveButton)&&await visible(cancelButton),name+' keeps Save and Cancel reachable');
      assert(!await visible('#preference-home')&&!await visible('#settings-form [data-action=sync-open]'),
        'Root settings stay outside the open panel');
      await back(name);
    }
    await openSettingsPanel('planning');
    const centered=async()=>assert(await evaluate(()=>{
      const r=document.getElementById('sheet').getBoundingClientRect();
      const body=document.getElementById('sheet-content').getBoundingClientRect();
      return Math.abs(r.left+r.width/2-innerWidth/2)<2 && Math.abs(r.top+r.height/2-innerHeight/2)<2 &&
        Math.abs(body.height-r.height)<3;
    }),'Preference menu is centered in the visible viewport');
    await click('#preference-carry');
    await centered();
    const originalCarry=await evaluate(()=>document.querySelector('#settings-choices [aria-pressed=true]').value);
    assert(await focused('#settings-choices [aria-pressed=true]'),'Current choice receives focus');
    await send('Input.dispatchKeyEvent',{type:'keyDown',key:'End',code:'End',windowsVirtualKeyCode:35});
    assert(await focused('#settings-choices button:last-child'));
    await send('Input.dispatchKeyEvent',{type:'keyUp',key:'End',code:'End',windowsVirtualKeyCode:35});
    await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    assert(await focused('#preference-carry'));
    assert.equal(await evaluate(()=>document.querySelector('[name=carry]').value),originalCarry);
    await click('#preference-carry');
    await click('#settings-choices button[value=hide]');
    assert(await focused('#preference-carry'));
    assert.match(await text('#preference-carry'),/Hide on Today/);
    assert.equal(await evaluate(()=>document.querySelector('[name=carry]').value),'hide');
    await back('planning');
    await openSettingsPanel('reminders');
    await change('[name=quietStart]','22:30');await change('[name=quietEnd]','');
    await back('reminders');
    await click('#settings-form button[type=submit]');
    await waitFor('.settings-section[data-panel=reminders][open]');
    assert(await focused('.settings-section[data-panel=reminders] [name=quietStart]'));
    assert.match(await text('#form-error'),/both quiet hours/);
    await click('#settings-form [data-action=cancel]');await waitFor('#sheet:not([open])');
    await openSettings();
    const appearanceSummary='#settings-form .settings-section[data-panel=appearance]>summary';
    await evaluate(s=>document.querySelector(s).focus(),appearanceSummary);
    await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',text:'\r',windowsVirtualKeyCode:13});
    await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
    await waitFor('.settings-section[data-panel=appearance][open]');
    const controls=await evaluate(()=>{
      const form=document.querySelector('#settings-form');
      return {themes:form.querySelectorAll('[name=palette]').length,fonts:form.elements.fontFamily.length,separateAccent:!!form.elements.accent};
    });
    assert(controls.themes>0&&controls.themes<=8);
    assert(controls.fonts>0&&controls.fonts<=8);
    assert.equal(controls.separateAccent,false);
    await choose('clay');await change('#settings-form [name=theme]','dark');
    assert.equal(await text('#settings-palette-name'),'Clay');
    assert(await evaluate(()=>[...document.querySelectorAll('#settings-form [name=palette]')]
      .every(input=>input.labels[0]?.textContent.trim()&&input.labels[0].querySelector('.palette-swatch'))));
    await change('[name=fontFamily]','atkinson');
    const inspectFont=()=>evaluate(async()=>{
      const family=getComputedStyle(document.body).fontFamily.split(',')[0].replaceAll('"','').trim();
      const faces=await document.fonts.load('16px "'+family+'"','Kritado');
      return {family,embedded:faces.length>0&&faces.every(f=>f.status==='loaded')};
    });
    assert.deepEqual(await inspectFont(),{family:'Atkinson Hyperlegible Next',embedded:true});
    await back('appearance');await openSettingsPanel('help');
    await click('.settings-reference>summary');
    await click('#settings-help details summary');
    assert.match(await text('#settings-help'),/Ubuntu Sans/);
    assert.equal(await evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()),'#ffc0a5');
    assert.equal((await dataset()).palette,'clay');
    assert.equal((await dataset()).theme,'dark');
    assert.equal((await prefs()).palette,storedInitial.palette);
    await back('help');await openSettingsPanel('appearance');
    assert.equal(await evaluate(()=>document.querySelector('#settings-form [name=fontFamily]').value),'atkinson');
    await click('#settings-form [data-action=cancel]');await waitFor('#sheet:not([open])');
    assert.deepEqual(await dataset(),initial);

    await settings();await choose('royal');await change('#settings-form [name=theme]','light');
    await click('#preference-fontFamily');
    await click('#settings-choices button[value=noto]');
    if(await evaluate(()=>!document.querySelector('[name=calendarListColors]').checked))await click('[name=calendarListColors]');
    await submit('settings-form');
    assert.equal((await prefs()).palette,'royal');
    await send('Page.reload');
    await waitFor('#inline-title');
    assert.equal((await dataset()).palette,'royal');
    assert.equal((await dataset()).theme,'light');
    assert.equal(await evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()),'#2348b5');
    assert.equal((await dataset()).font,'noto');
    assert.deepEqual(await inspectFont(),{family:'Noto Serif',embedded:true});
    await settings();
    await evaluate(()=>document.querySelector('#settings-form input[name=palette]:checked').focus());
    await send('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
    await send('Input.dispatchKeyEvent',{type:'keyUp',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
    assert.equal((await dataset()).palette,'clay');
    await close();
    assert.equal((await dataset()).palette,'royal');
    const restored=await evaluate(async(pref)=>{
      const {readBackup}=await import('/model.js');
      const restore=value=>readBackup(JSON.stringify({format:'kritado',version:1,records:[{kind:'settings',value:{id:'preferences',...value}}]}))[0].value;
      const upgraded=restore({...pref,accent:'burgundy'}), legacy=restore({palette:'pine',fontFamily:'unknown'});
      return [upgraded.palette, 'accent' in upgraded, upgraded.fontFamily,legacy.palette,legacy.fontFamily,restore({}).calendarListColors,restore({calendarListColors:false}).calendarListColors];
    },await prefs());
    assert.deepEqual(restored,['royal',false,'noto','indigo','ubuntu',true,false]);

    const contrast=await evaluate(async()=>{
      const theme=document.documentElement;
      const previous={...theme.dataset};
      const luminance=hex=>{
        const digits=hex.slice(1);
        const channels=digits.length===3?[...digits].map(digit=>digit+digit):digits.match(/../g);
        const values=channels.map(value=>parseInt(value,16)/255)
          .map(value=>value<=.04045?value/12.92:((value+.055)/1.055)**2.4);
        return .2126*values[0]+.7152*values[1]+.0722*values[2];
      };
      const {APP_PALETTES}=await import('/phase1.js'), failures=[];
      for(const palette of Object.keys(APP_PALETTES)){
        for(const mode of ['light','dark']){
          theme.dataset.palette=palette;theme.dataset.theme=mode;theme.dataset.contrast='normal';
          const css=getComputedStyle(theme);
          for(const [ink,background] of [
            ['ink','bg'],['muted','bg'],['muted','surface'],['ink','rail'],['accent','bg'],
            ['accent','selected'],['on-accent','accent'],['on-accent','accent-hover'],['gold','bg'],['gold','hover'],['danger','danger-bg']
          ]){
            const colors=[ink,background].map(key=>luminance(css.getPropertyValue('--'+key).trim())).sort((a,b)=>b-a);
            const ratio=(colors[0]+.05)/(colors[1]+.05);
            if(!(ratio>=4.5))failures.push({palette,mode,ink,background,ratio});
          }
        }
      }
      Object.assign(theme.dataset,previous);
      return failures;
    });
    assert.deepEqual(contrast,[]);

    await click('[data-action=list-new]');
    const name='Release prep';
    const previousLists=new Set((await call('load')).filter(row=>row.kind==='list').map(row=>row.value.id));
    await fill('#list-name',name);
    await click('#list-form [name=color][value=brick]');
    await submit('list-form');
    const list=(await call('load')).find(row=>row.kind==='list'&&row.value.name===name&&!previousLists.has(row.value.id)).value;
    assert.equal(list.color,'brick');
    const today=await evaluate(async(listId)=>{
      const m=await import('/model.js'), {native}=await import('/native.js');
      const planned=m.dayKey();
      const fixtures=[
        m.makeTask('Review printed checklist',{listId,planned,due:planned,duration:20,priority:true}),
        m.makeTask('Pack the beta build',{listId,planned,duration:45}),
        m.makeTask('Record the release notes',{listId,planned,completed:Date.now()})
      ];
      await native('commit',{drop:[],upsert:fixtures.map(value=>({kind:'task',value}))});
      dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'workspaceChanged'}}));
      return planned;
    },list.id);
    await click('[data-action=open-calendar]');
    await click('[data-action=mode][data-id=week]');
    const day='.date-cell[data-id="'+today+'"]';
    await waitFor(day+' .marker.plan.brick');
    await click(day);
    assert.equal(await text('.agenda-completion span'),'1 of 3 done');
    await click('[data-action=calendar-grid]');
    assert(await evaluate(s=>document.querySelector(s).getAttribute('aria-label').includes('1 due'),day));
    await evaluate(()=>document.querySelector('#toast').hidden=true);
    await screenshot('appearance-week');
    await settings();
    await click('[name=calendarListColors]');
    await submit('settings-form');
    assert.equal((await prefs()).calendarListColors,false);
    assert(await evaluate(s=>!document.querySelector(s+' .marker.plan.brick')&&!!document.querySelector(s+' .marker.plan'),day));
    await evaluate(()=>dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'today'}})));
    await settings();await choose('plum');await change('#settings-form [name=theme]','dark');
    await screenshot('appearance-settings');
    if(await evaluate(()=>!document.querySelector('[name=largeText]').checked))await click('#settings-form [name=largeText]');
    await send('Emulation.setDeviceMetricsOverride',{width:320,height:690,deviceScaleFactor:1,mobile:true});
    try{
      assert(await evaluate(()=>{
        const sheet=document.querySelector('#sheet'), panel=document.querySelector('#sheet-content');
        return document.documentElement.dataset.text==='large'&&
          sheet.getBoundingClientRect().width<=window.innerWidth&&panel.scrollWidth<=panel.clientWidth+1;
      }));
      await screenshot('appearance-settings-phone');
      await click('#preference-fontFamily');
      await centered();
      await screenshot('preference-choices-phone');
      await evaluate(()=>dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'systemBack'}})));
      assert(await focused('#preference-fontFamily'),'System Back dismisses only the choice menu');
      await evaluate(()=>dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'systemBack'}})));
      assert(await focused(appearanceSummary),'System Back restores focus to Appearance');
      await screenshot('settings-index-phone');
      await openSettingsPanel('planning');
      await evaluate(()=>{
        const list=document.querySelector('#settings-form [name=defaultList]');
        for(let i=0;i<60;i++)list.add(new Option('Example list '+i, 'qa-list-'+i));
        list.add(new Option('Z'.repeat(70),'qa-long'));
      });
      await click('#preference-defaultList');
      await send('Input.dispatchKeyEvent',{type:'keyDown',key:'End',code:'End',windowsVirtualKeyCode:35});
      assert(await evaluate(()=>{
        const menu=document.getElementById('settings-choices'), end=menu.lastElementChild;
        return document.activeElement===end && menu.scrollHeight>menu.clientHeight &&
          menu.scrollWidth<=menu.clientWidth+1 && end.getBoundingClientRect().bottom<=menu.getBoundingClientRect().bottom+1;
      }),'Long list names wrap and keyboard navigation reveals the final choice');
      await click('#settings-back');
      assert(await focused('#preference-defaultList'));
    }finally{await send('Emulation.clearDeviceMetricsOverride');}
    await close();
    assert.deepEqual(await dataset(),{palette:'royal',theme:'light',font:'noto',text:initial.text});
    await settings();await change('[name=fontFamily]','ubuntu');await submit('settings-form');
    assert.deepEqual(await inspectFont(),{family:'Ubuntu Sans',embedded:true});
    await click('[data-action=open-calendar]');
    await waitFor('.month-grid');
    const typography=await evaluate(async()=>{
      await document.fonts.ready;
      const family=getComputedStyle(document.body).fontFamily;
      const heading=getComputedStyle(document.querySelector('#calendar-heading h1'));
      return {family,headingFamily:heading.fontFamily,headingWeight:heading.fontWeight,
        loaded:[...document.fonts].filter(face=>face.status==='loaded').map(face=>face.family)};
    });
    assert.match(typography.family,/Ubuntu Sans/);
    assert.equal(typography.headingFamily,typography.family);
    assert.equal(typography.headingWeight,'560');
    assert(typography.loaded.some(font=>font.includes('Ubuntu Sans')));
    await send('Emulation.setDeviceMetricsOverride',{width:320,height:690,deviceScaleFactor:1,mobile:true});
    try{
      assert(await evaluate(()=>{
        const textSize=document.documentElement.dataset.text;
        document.documentElement.dataset.text='large';
        const heading=document.querySelector('#calendar-heading'), title=heading.querySelector('h1'), tools=heading.querySelector('.calendar-paging');
        const titleBox=title.getBoundingClientRect(), toolsBox=tools.getBoundingClientRect();
        document.documentElement.dataset.text=textSize;
        return titleBox.right<=window.innerWidth&&toolsBox.right<=window.innerWidth&&
          (titleBox.bottom<=toolsBox.top||titleBox.right<=toolsBox.left);
      }));
    }finally{await send('Emulation.clearDeviceMetricsOverride');}
    await screenshot('month-typography');
    assert.equal(exceptions.length,0,exceptions.map(e=>e.exception?.description||e.text).join('\n'));
    console.log(platform+': Settings categories, keyboard and Back, hidden-field validation, preview and cancel, persistence, palette contrast, and 320px dark appearance passed.');
  }else if(process.argv.includes('--followup140')){
    const model=await evaluate(async()=>{
      const m=await import('/model.js'), h=await import('/handoff.js');
      const original=m.makeTask('Monthly bill',{id:'month-end',repeat:'monthly',planned:'2027-01-30',due:'2027-01-31',
        reminder:'2027-01-30T12:00',extraReminders:['2027-01-31T08:00'],habit:true});
      const moved=m.moveOccurrence(original,'2027-02-03','this',true,'2027-01-31');
      const plan=m.moveOccurrence(original,'2027-02-09','plan',false,'2027-01-31');
      const series=m.moveOccurrence(moved,'2027-02-05','series',false,'2027-02-03');
      const restored=m.readBackup(JSON.stringify({format:'kritado',version:1,records:[{kind:'task',value:moved}]}))[0].value;
      let collision=false, malformed=false;
      try{m.moveOccurrence(original,'2027-02-28','this',false,'2027-01-31');}catch{collision=true;}
      try{h.readCalendarFile('BEGIN:VCALENDAR\nBEGIN:VEVENT\nEND:VCALENDAR');}catch{malformed=true;}
      const imported=h.readCalendarFile([
        'BEGIN:VCALENDAR','VERSION:2.0','BEGIN:VEVENT','UID:meeting-id','SUMMARY:Review\\, plan',
        'DESCRIPTION:Before\\nAfter','DTSTART:20270111T090000','DTEND:20270111T094500',
        'RRULE:FREQ=WEEKLY;COUNT=3;BYDAY=MO','BEGIN:VALARM','ACTION:DISPLAY','TRIGGER:-PT15M','END:VALARM','END:VEVENT',
        'BEGIN:VTODO','UID:todo-id','SUMMARY:File the papers','DUE;VALUE=DATE:20270131','END:VTODO',
        'BEGIN:VEVENT','UID:unmappable','SUMMARY:Month end','DTSTART;VALUE=DATE:20270131','RRULE:FREQ=MONTHLY','END:VEVENT',
        'BEGIN:VEVENT','UID:time-zone','SUMMARY:Meeting','DTSTART;TZID=America/New_York:20270111T090000','END:VEVENT',
        'BEGIN:VEVENT','UID:invalid','SUMMARY:Broken date','DTSTART:20270230T090000','END:VEVENT','END:VCALENDAR'
      ].join('\r\n'));
      const utc=h.readCalendarFile('BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:time-zone\nSUMMARY:Meeting\nDTSTART:20270111T140000Z\nEND:VEVENT\nEND:VCALENDAR').records[0].task;
      return {moved,plan,next:m.nextOccurrence(restored,'2027-02-03'),series:m.nextOccurrence(series,'2027-02-05'),
        collision,malformed,imported,utc,unsafe:h.httpsLink('https://user:password@example.test')===null};
    });
    assert.equal(model.moved.due,'2027-02-03');
    assert.deepEqual(model.moved.extraReminders,['2027-02-03T08:00']);
    assert.equal(model.plan.due,'2027-01-31');
    assert.equal(model.plan.reminder,'2027-01-30T12:00');
    assert.equal(model.next.due,'2027-02-28');
    assert.equal(model.next.reminder,'2027-02-27T12:00');
    assert(model.next.habit&&model.next.occurrenceSchedule===null);
    assert.equal(model.series.due,'2027-03-05');
    assert(model.collision&&model.malformed&&model.unsafe);
    assert.equal(model.imported.skipped,1);
    assert.equal(model.imported.records[0].task.title,'Review, plan');
    assert.equal(model.imported.records[0].task.duration,45);
    assert.equal(model.imported.records[0].task.reminder,'2027-01-11T08:45');
    assert.deepEqual(model.imported.records[0].task.repeatDays,[1]);
    assert.equal(model.imported.records[1].task.due,'2027-01-31');
    assert(model.imported.records[2].unsupported&&!model.imported.records[2].task.repeat);
    assert.equal(model.imported.records[3].task.planned,model.utc.planned);
    assert.equal(model.imported.records[3].task.plannedTime,model.utc.plannedTime);

    await evaluate(()=>dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'today'}})));
    const putMinutes=label=>{
      const found=label.match(/(?:(\d+)h)?\s*(?:(\d+)m)? estimated/);
      return found?Number(found[1]||0)*60+Number(found[2]||0):0;
    };
    const originalMinutes=putMinutes(await text('.agenda-estimate'));
    const prefix='follow-'+Date.now(), alpha=prefix+'-alpha', beta=prefix+'-beta', list=prefix+'-list';
    const dates=await evaluate(async(prefix,alpha,beta,list)=>{
      const m=await import('/model.js'), p=await import('/phase1.js'), {native}=await import('/native.js');
      const today=m.dayKey(), next=m.shiftDay(today,1), due=m.shiftDay(today,8);
      await native('commit',{drop:[],upsert:[
        {kind:'list',value:{id:list,name:'Field work '+prefix,color:'royal',...p.listDetails({})}},
        {kind:'task',value:m.makeTask('Alpha '+prefix,{id:alpha,listId:list,planned:today,due:today,duration:20,steps:[{text:'One step',done:false}]})},
        {kind:'task',value:m.makeTask('Beta '+prefix,{id:beta,listId:list,planned:today,due,duration:45,created:Date.now()+2})}
      ]});
      dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'workspaceChanged'}}));
      return {today,next,due};
    },prefix,alpha,beta,list);
    const get=async id=>(await call('load')).find(r=>r.value.id===id)?.value;
    const check=async fn=>{
      for(let i=0;i<35;i++){if(await fn())return;await delay(100);}
      throw new Error('Timed out waiting for '+fn);
    };
    const action=(name,id)=>'[data-action="'+name+'"][data-id="'+id+'"]';
    await evaluate(()=>dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'today'}})));
    await waitFor(action('plan-task',beta));
    const group='[data-action="group-today"]';
    if(await evaluate(s=>document.querySelector(s).getAttribute('aria-pressed')==='false',group))await click(group);
    await check(async()=>await evaluate(s=>document.querySelector(s).getAttribute('aria-pressed')==='true',group));
    assert.equal(await evaluate(id=>document.querySelectorAll('[data-plan-row="'+id+'"]').length,alpha),1);
    assert.equal(putMinutes(await text('.agenda-estimate')),originalMinutes+65);
    assert.match(await evaluate(id=>document.querySelector('[data-plan-row="'+id+'"]').closest('.agenda-group').querySelector('h3').innerText,alpha),/Field work/);
    await click(action('plan-task',beta));
    await click(action('plan-up',beta));
    await check(async()=>(await get(beta)).agendaRank===1);
    await click('[data-action=close]');
    await click(action('expand-steps',alpha));
    await click(action('toggle-step',alpha+':0'));
    await check(async()=>(await get(alpha)).steps[0].done);
    await click('[data-action=undo]');
    await check(async()=>!(await get(alpha)).steps[0].done);
    await click(action('plan-task',beta));
    await fill('#plan-form [name=day]',dates.next);
    await submit('plan-form');
    assert.equal((await get(beta)).planned,dates.next);
    assert.equal((await get(beta)).due,dates.due);
    await click('[data-action=undo]');
    await check(async()=>(await get(beta)).planned===dates.today);
    await click(action('task',beta));
    await fill('#task-form [name=planned]','');
    await fill('#task-form [name=due]','');
    await fill('#task-form [name=duration]','35');
    await submit('task-form');
    assert.equal((await get(beta)).duration,35);
    assert.equal((await get(beta)).planned,'');
    await evaluate(()=>dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'quickAdd'}})));
    await click('[data-action=capture-link]');
    await fill('#link-form [name=url]','https://example.test/reference?section=4');
    await fill('#link-form [name=title]','Reference '+prefix);
    await submit('link-form');
    assert((await call('load')).some(r=>r.value.title==='Reference '+prefix&&r.value.notes==='https://example.test/reference?section=4'));
    await screenshot('phase1-followup-today');
    assert.equal(exceptions.length,0,exceptions.map(e=>e.exception?.description||e.text).join('\n'));
    console.log(platform+': list grouping, planning order, moves and Undo, inline steps, independent estimates, link capture, recurrence and calendar parser cases passed.');
  }else if(process.argv.includes('--handoffs130')){
    const token='handoff-'+Date.now(), listId=token+'-list';
    const model=await evaluate(async token=>{
      const m=await import('/model.js'),h=await import('/handoff.js'), date=m.dayKey(), later=m.shiftDay(date,2);
      const t=m.makeTask('Test, event; 🚀',{id:token,planned:date,plannedTime:'15:30',duration:45,
        due:later,reminder:date+'T09:15',extraReminders:[later+'T16:00'],notes:'first\nBEGIN:VEVENT\n'+ '🚀'.repeat(90)});
      const details=h.eventDetails(t,{title:t.title,date,time:'15:30',length:45,notes:true,alert:'15'});
      const ics=h.calendarFile(details,Date.UTC(2026,0,1));
      const allDay=h.calendarFile(h.eventDetails(t,{title:t.title,date,allDay:true}));
      return {date,later,choices:h.calendarChoices(t),duration:details.end-details.start,
        allDayStart:allDay.includes('DTSTART;VALUE=DATE:'+date.replaceAll('-','')),
        allDayEnd:allDay.includes('DTEND;VALUE=DATE:'+m.shiftDay(date,1).replaceAll('-','')),
        notesAbsent:!allDay.includes('DESCRIPTION:'),
        alarm:ics.includes('TRIGGER:-PT15M'),escaped:ics.includes('SUMMARY:Test\\, event\\;')&&ics.includes('first\\nBEGIN:VEVENT'),
        uid:ics.includes('UID:'+token+'@kritado.local'),
        folded:ics.split('\r\n').some(l=>l.startsWith(' '))&&ics.split('\r\n').every(l=>new TextEncoder().encode(l).length<=75),
        singleEvent:(ics.match(/^BEGIN:VEVENT$/gm)||[]).length===1};
    },token);
    assert.equal(model.duration,45*60000);
    assert.deepEqual(model.choices.map(c=>c.key),['plan','due','reminder','reminder-1','custom']);
    assert(model.allDayStart&&model.allDayEnd&&model.notesAbsent&&model.alarm&&model.escaped&&model.uid&&model.folded&&model.singleEvent);
    const waitUntil=async(fn)=>{for(let i=0;i<45;i++){const result=await fn();if(result)return result;await delay(100);}throw Error('Expected state did not arrive.');};
    await delay(200);
    await evaluate(async (token,listId,model)=>{
      const m=await import('/model.js'),n=await import('/native.js');
      await n.native('commit',{upsert:[{kind:'list',value:{id:listId,name:'Print '+token,color:'royal'}},
        {kind:'task',value:m.makeTask('Calendar sample '+token,{id:token,listId,planned:model.date,plannedTime:'15:30',duration:45,
          due:model.later,reminder:model.date+'T09:15',notes:'Hidden notes '+token})},
        {kind:'task',value:m.makeTask('Checklist <literal> '+token,{id:token+'-second',listId,planned:model.date,due:model.date})}],drop:[]});
      window.old130=true;location.reload();
    },token,listId,model);
    await waitUntil(()=>evaluate(()=>!window.old130&&Boolean(document.querySelector('#calendar-heading h1'))));
    await evaluate(id=>dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'showTask',id}})),token);
    await waitFor('#task-form');
    await click('[data-action=calendar-handoff]');
    await waitFor('#event-form');
    const preset=await evaluate(()=>{const a=new FormData(document.querySelector('#event-form'));return [a.get('date'),a.get('time'),a.get('eventDuration'),a.has('notes')];});
    assert.deepEqual(preset,[model.date,'15:30','45',false]);
    const due=await evaluate(()=>{
      const select=document.querySelector('#event-form [name=preset]');select.value='due';select.dispatchEvent(new Event('change',{bubbles:true}));
      const a=new FormData(document.querySelector('#event-form'));return [a.get('date'),a.has('allDay'),a.has('time')];
    });
    assert.deepEqual(due,[model.later,true,false]);
    const reminder=await evaluate(()=>{
      const select=document.querySelector('#event-form [name=preset]');select.value='reminder';select.dispatchEvent(new Event('change',{bubbles:true}));
      const a=new FormData(document.querySelector('#event-form'));return [a.get('time'),a.get('alert')];
    });
    assert.deepEqual(reminder,['09:15','0']);
    assert.equal(await evaluate(()=>[...document.querySelectorAll('#event-form button')].some(b=>b.value==='calendar')),true);
    if(process.argv.includes('--calendar-ui')){
      await click('#event-form button[value=calendar]');
      await delay(500);
    }else{
      await click('#sheet [data-action=close]');
      await click('[data-action=scope][data-id="'+listId+'"]');
      await click('[data-action=share]');
      if(process.argv.includes('--image-pages')){
        await click('#sheet [data-action=close]');
        await evaluate(async listId=>{
          const {makeTask}=await import('/model.js'),{native}=await import('/native.js');
          const upsert=Array.from({length:29},(_,i)=>({kind:'task',value:makeTask('Image item '+i,{listId,created:Date.now()+i})}));
          await native('commit',{upsert,drop:[]});location.reload();
        },listId);
        await waitFor('[data-action=scope][data-id="'+listId+'"]');
        await click('[data-action=scope][data-id="'+listId+'"]');await click('[data-action=share]');
        await waitFor('#share-image-page option[value="1"]');
        await evaluate(()=>{
          const picker=document.querySelector('#share-image-page');
          picker.value='1';picker.dispatchEvent(new Event('change',{bubbles:true}));
          const canvas=CanvasRenderingContext2D.prototype,paint=canvas.fillText,labels=[];
          canvas.fillText=function(label,...args){labels.push(label);return paint.call(this,label,...args);};
          const host=window.chrome?.webview||MessagePort.prototype,post=host.postMessage;
          host.postMessage=function(value,...rest){
            const d=typeof value==='string'?JSON.parse(value):value;
            if(d.command!=='export')return post.call(this,value,...rest);
            host.postMessage=post;canvas.fillText=paint;
            window.pageImage={labels,name:d.data.name,header:d.data.base64.slice(0,44)};
            throw Error('Captured PNG from isolated QA');
          };
        });
        await click('[data-action=save-checklist-image]');
        const image=await waitUntil(()=>evaluate(()=>window.pageImage));
        assert.match(image.name,/-2\.png$/);assert(image.labels.includes('2 / 2')&&image.labels.includes('Image item 28'));
        assert(!image.labels.includes('Image item 27'));assert.equal(Buffer.from(image.header,'base64').readUInt32BE(20),303);
        console.log(platform+': page two of a 31-task list rendered the final task in a separately named PNG.');
      }
      if(process.argv.includes('--share-pdf-ui')){
        await click('[data-action=share-pdf]');
        await delay(1500);
        const error=await text('#form-error');
        assert(!error,error);
        assert.equal(await evaluate(()=>document.querySelectorAll('#print-document li').length),2);
      }
      if(process.argv.includes('--print-ui')||process.argv.includes('--pdf-file')){
        if(process.argv.includes('--pdf-file'))await evaluate(()=>{
          const action=document.querySelector('[data-action=print-checklist]');
          action.dataset.action='save-checklist-pdf';action.click();action.dataset.action='print-checklist';
        });
        else await click('[data-action=print-checklist]');
        if(process.argv.includes('--pdf-file'))await waitUntil(()=>evaluate(()=>document.querySelector('#toast-text')?.textContent==='Checklist PDF saved'));
        const printed=await evaluate(()=>[...document.querySelectorAll('#print-document li')].map(row=>row.textContent));
        assert.equal(printed.length,2);
        assert(printed.some(item=>item.includes('Checklist <literal>')));
        assert(printed.every(item=>!item.includes('Hidden notes')));
      }
    }
    assert.equal(exceptions.length,0,exceptions.map(e=>e.exception?.description||e.text).join('\n'));
    console.log(platform+': calendar dates, privacy, UTF-8 iCalendar export, editor presets and checklist selection passed.');
  }else if(process.argv.includes('--upstream120')){
    await click('[data-action=workspace-today]');
    const id='review-'+Date.now(), group='Travel'+id.slice(-6), listId=id+'-list', filterId=id+'-filter';
    const dates=await evaluate(async()=>{
      const m=await import('/model.js'),today=m.dayKey();
      return {today,tomorrow:m.shiftDay(today,1),later:m.shiftDay(today,5),old:m.shiftDay(today,-9),oldest:m.shiftDay(today,-12)};
    });
    const waitUntil=async(fn)=>{for(let i=0;i<45;i++){const result=await fn();if(result)return result;await delay(100);}throw Error('Expected state did not arrive.');};
    await delay(200);
    const parser=await evaluate(async(group,listId,dates)=>{
      const m=await import('/model.js'), input='Call tomorrow at 9am @'+group+' #errands';
      const first=m.quickCapture(input,[{id:listId,name:group}],[],dates.today);
      const withoutTime=m.quickCapture(input,[{id:listId,name:group}],[first.fields.find(f=>f.kind==='reminder').key],dates.today);
      const daily=m.makeTask('Daily',{id:'check-forecast',planned:dates.today,repeat:'daily',repeatCount:3});
      const paused=m.repeatForecast([{...daily,repeatPaused:true}],dates.today,dates.later,dates.today);
      const forecasts=m.repeatForecast([daily,{...daily,id:'completion-relative',repeatFrom:'completion'}],dates.today,dates.later,dates.today);
      return {first,withoutTime,paused:paused.size,forecasts:[...forecasts]};
    },group,listId,dates);
    assert.equal(parser.first.title,'Call');assert.equal(parser.first.list,listId);
    assert.deepEqual(parser.first.tags,['errands']);
    assert.equal(parser.first.planned,dates.tomorrow);assert.equal(parser.first.reminder,dates.tomorrow+'T09:00');
    assert.equal(parser.withoutTime.title,'Call at 9am');assert.equal(parser.withoutTime.reminder,undefined);
    assert.equal(parser.withoutTime.list,listId);assert.equal(parser.paused,0);
    assert.equal(parser.forecasts.length,2);
    assert(parser.forecasts[0][1].some(item=>item.tentative));
    await evaluate(async (id,group,listId,filterId,dates)=>{
      const m=await import('/model.js'), n=await import('/native.js');
      const prior=(await n.native('load')).find(r=>r.kind==='settings')?.value||{id:'preferences',theme:'system'};
      const filter={id:filterId,name:'Important repairs',query:'cafe repar',listId,status:'all',important:true};
      const entries=[
        m.makeTask('Missed alert '+id,{id:id+'-missed',reminder:dates.old+'T09:00',extraReminders:[dates.oldest+'T08:00']}),
        m.makeTask('Tentative repeat '+id,{id:id+'-repeat',planned:dates.today,repeat:'daily',repeatFrom:'completion',repeatCount:3}),
        m.makeTask('Café repair '+id,{id:id+'-open',listId,priority:true}),
        m.makeTask('Café repair done '+id,{id:id+'-done',listId,priority:true,completed:Date.now()}),
        m.makeTask('Café repair ignored '+id,{id:id+'-ignored',listId})
      ].map(value=>({kind:'task',value}));
      entries.push({kind:'list',value:{id:listId,name:group,color:'royal'}},{kind:'settings',value:{...prior,id:'preferences',carry:'show',filters:[filter]}});
      await n.native('commit',{upsert:entries,drop:[]});
      dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'workspaceChanged'}}));
    },id,group,listId,filterId,dates);
    await waitFor('.missed-reminders');
    const missed=await call('missedReminders');
    assert.deepEqual(missed.find(r=>r.id===id+'-missed'),{id:id+'-missed',title:'Missed alert '+id,at:dates.old+'T09:00',count:2});
    const selectedFilter=await call('widgetPreview',{source:'filter/'+filterId});
    assert.deepEqual(selectedFilter,{source:'filter/'+filterId,rows:[{id:id+'-open',completed:false},{id:id+'-done',completed:true}]});
    const selectedList=await call('widgetPreview',{source:'list/'+listId});
    assert.deepEqual(selectedList.rows.map(r=>r.id),[id+'-open',id+'-ignored']);
    assert.equal((await call('widgetPreview',{source:'filter/'+id+'-missing'})).source,'today');

    await fill('#inline-title','Call '+id+' tomorrow at 9am @'+group+' #errands');
    assert.equal(await evaluate(()=>document.querySelectorAll('#inline-chips button').length),4);
    await evaluate(()=>[...document.querySelectorAll('#inline-chips button')].find(e=>e.getAttribute('aria-label')?.includes('at 9am')).click());
    assert.equal(await evaluate(()=>document.querySelector('#inline-chips [aria-pressed=false]')?.textContent.includes('Reminder')),true);
    await screenshot('120-capture');
    await evaluate(()=>document.querySelector('#inline-form').requestSubmit());
    await waitUntil(()=>evaluate(()=>document.querySelector('#inline-title')?.value===''));
    const saved=(await call('load')).find(r=>r.value.title==='Call '+id+' at 9am').value;
    assert.equal(saved.listId,listId);assert.equal(saved.planned,dates.tomorrow);assert.equal(saved.reminder,'');
    assert.deepEqual(saved.tags,['errands']);
    await click('[data-action=open-calendar]');
    if(!await evaluate(day=>Boolean(document.querySelector('.date-cell[data-id="'+day+'"]')),dates.tomorrow))await click('[data-action=next]');
    await click('.date-cell[data-id="'+dates.tomorrow+'"]');
    assert.match(await text('.forecast'),/Tentative · after completion/);
    assert.equal((await call('load')).filter(r=>r.value.title==='Tentative repeat '+id).length,1);
    await screenshot('120-repeat');
    await click('[data-action=workspace-today]');
    await click('.missed-reminders summary');
    await click('[data-action=dismiss-missed][data-id="'+id+'-missed"]');
    await waitUntil(()=>evaluate(id=>!document.querySelector('[data-action=dismiss-missed][data-id="'+id+'"]'),id+'-missed'));
    await evaluate(()=>{window.old120=true;location.reload();});
    await waitUntil(()=>evaluate(()=>!window.old120&&Boolean(document.querySelector('#calendar-heading h1'))));
    await delay(350);
    assert(!(await call('missedReminders')).some(row=>row.id===id+'-missed'));
    assert.equal(exceptions.length,0,exceptions.map(e=>e.exception?.description||e.text).join('\n'));
    console.log(platform+': widgets, missed reminder grouping and durable dismissal, capture fields, and repeat forecasts passed.');
  }else if(process.argv.includes('--patch111')){
    if(await evaluate(()=>!!document.querySelector('#sheet[open] #welcome-flow'))){
      await click('[data-action=welcome-finish]');await waitFor('#sheet:not([open])');
    }
    const uid=String(Date.now());
    const prefix='Patch '+uid;
    const key='patch-'+uid, listId=key+'-list';
    const normalize=async()=>await evaluate(async()=>{
      const m=await import('/model.js');return {day:m.dayKey(), next:m.shiftDay(m.dayKey(),1), later:m.shiftDay(m.dayKey(),4)};
    });
    const initial=await normalize();
    const oldNote='  '+ 'Old note. '.repeat(700)+'  ';
    await evaluate(async (key,listId,prefix,initial,oldNote)=>{
      const m=await import('/model.js');
      const task=m.makeTask(prefix+' original',{id:key,notes:oldNote,planned:initial.day,plannedTime:'14:15',duration:30,
        due:initial.later,dueTime:'16:45',history:[{at:Date.now()-10000,title:prefix+' older',notes:'x'.repeat(4000),planned:"",due:""}]});
      const {native}=await import('/native.js');
      await native('commit',{upsert:[{kind:'task',value:task},{kind:'list',value:{id:listId,name:prefix+' list',color:'royal'}}],drop:[]});
      return task;
    },key,listId,prefix,initial,oldNote);
    const record=async id=>(await call('load')).find(r=>r.value.id===id)?.value;
    const launch=(event,id=null,body=undefined)=>evaluate((event,id,body)=>dispatchEvent(new CustomEvent('kritado-native',{detail:{event,id,text:body}})),event,id,body);
    const close=async()=>{await click('#sheet [data-action=close]');await waitFor('#sheet:not([open])');};
    const control=async(s,v)=>evaluate((s,v)=>{const el=document.querySelector(s);el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));},s,v);
    const value=s=>evaluate(s=>document.querySelector(s)?.value,s);
    const matchesTask=title=>evaluate(async title=>(await (await import('/native.js')).native('load')).find(r=>r.kind==='task'&&r.value.title===title)?.value,title);
    const waitUntil=async(fn)=>{for(let i=0;i<35;i++){const result=await fn();if(result)return result;await delay(100);}throw new Error('State change did not arrive');};
    const reloadPage=async()=>{
      await evaluate(()=>{window.patch111OldPage=true;location.reload();});
      await waitUntil(()=>evaluate(()=>!window.patch111OldPage&&Boolean(document.querySelector('#calendar-heading h1'))));
    };
    await reloadPage();
    await launch('showTask',key);await waitFor('#task-form');
    await fill('#task-form [name=notes]',prefix+' edited');
    await fill('#task-form [name=plannedTime]','15:20');
    await submit('task-form');
    const edited=await record(key);
    assert.equal(edited.history[0].notes,oldNote);
    assert.equal(edited.history[0].plannedTime,'14:15');
    const restored=await evaluate(async id=>{
      const n=await import('/native.js'),m=await import('/model.js');
      const records=await n.native('all');
      return m.readBackup(JSON.stringify({format:'kritado',version:1,records})).find(r=>r.value.id===id).value.history;
    },key);
    assert.equal(restored[0].notes,oldNote);
    assert.equal(restored[1].notesComplete,false);
    await launch('showTask',key);
    await evaluate(()=>{
      const form=document.querySelector('#task-form');
      form.querySelector('.detail-extra').open=true;
      [...form.querySelectorAll('summary')].find(e=>e.textContent==='Recent edits').parentElement.open=true;
    });
    assert.match(await text('[data-action=restore-edit][data-id="1"]'),/Restore title and dates/);
    assert.match(await text('[data-action=copy-history][data-id="1"]'),/Copy partial note/);
    await evaluate(()=>{globalThis.confirm=()=>true;});
    await click('[data-action=restore-edit][data-id="0"]');
    await waitUntil(async()=>((await value('#task-form [name=notes]'))===oldNote));
    assert.equal((await record(key)).plannedTime,'14:15');
    await click('[data-action=restore-edit][data-id="2"]');
    await waitUntil(async()=>((await value('#task-title'))===prefix+' older'));
    assert.equal((await record(key)).notes,oldNote);
    console.log(platform+': history restore finished');
    // A Quick Add launch and an incoming share both preserve the previous editor.
    await fill('#task-title',prefix+' draft task');
    await click('[data-action=step-add]');await fill('#step-rows input[type=text]',prefix+' draft step');
    await launch('quickAdd');await waitFor('#capture-form');
    await fill('#capture-title',prefix+' saved composer');
    await launch('quickAdd',null,prefix+' incoming share');
    assert.equal(await value('#capture-title'),prefix+' incoming share');
    await close();
    await reloadPage();
    await launch('showTask',key);await waitFor('#task-form');
    assert.equal(await value('#task-title'),prefix+' draft task');
    assert.equal(await value('#step-rows input[type=text]'),prefix+' draft step');
    await click('#task-form [data-action=cancel]');await waitFor('#sheet:not([open])');
    await launch('showTask',key);
    assert.equal(await value('#task-title'),prefix+' older');
    await close();
    await launch('quickAdd');assert.equal(await value('#capture-title'),prefix+' saved composer');await close();
    await click('#drafts-button');
    assert.match(await text('#sheet-content'),new RegExp(prefix+' incoming share'));
    await close();
    console.log(platform+': draft recovery finished');
    // Text recognition, literal correction, and explicit due/list choices use normal submission.
    await click('[data-action=workspace-today]');
    await fill('#inline-title',prefix+' call tomorrow at 9am');
    assert.match(await text('#inline-date-label'),/Remind at/);
    await control('#inline-list',listId);
    await control('#inline-due',initial.later);
    await evaluate(()=>document.querySelector('#inline-form').requestSubmit());
    await waitUntil(async()=>((await value('#inline-title'))===''));await delay(200);
    const scheduled=await matchesTask(prefix+' call');
    assert.equal(scheduled.planned,initial.next);assert.equal(scheduled.due,initial.later);
    assert.equal(scheduled.listId,listId);assert.equal(scheduled.reminder,initial.next+'T09:00');
    await fill('#inline-title',prefix+' literal tomorrow');
    await click('#inline-smart-toggle');
    await evaluate(()=>document.querySelector('#inline-form').requestSubmit());
    await waitUntil(async()=>((await value('#inline-title'))===''));await delay(200);
    const literal=await matchesTask(prefix+' literal tomorrow');
    assert.equal(literal.planned,initial.day);assert.equal(literal.reminder,'');
    console.log(platform+': inline capture finished');
    // Simulate the clock crossing midnight while the app remains open.
    await openSettings();await openSettingsPanel('planning');await control('[name=carry]','move');await submit('settings-form');
    await evaluate(()=>{
      const RealDate=Date;
      window.shiftClock=days=>{
        const offset=new RealDate();offset.setDate(offset.getDate()+days);
        const shift=offset.getTime()-RealDate.now();
        window.Date=class extends RealDate{
          constructor(...args){super(...(args.length?args:[RealDate.now()+shift]));}
          static now(){return RealDate.now()+shift;}
        };
        dispatchEvent(new Event('focus'));
      };
      shiftClock(1);
    });
    assert.match(await text('#calendar-heading h1'),/^Today$/);
    await waitUntil(async()=>((await record(literal.id))?.planned===initial.next));
    assert.equal((await record(literal.id)).planned,initial.next);
    assert.equal((await record(scheduled.id)).due,initial.later);
    await fill('#inline-title',prefix+' after midnight');
    await evaluate(()=>document.querySelector('#inline-form').requestSubmit());
    await waitUntil(async()=>((await value('#inline-title'))===''));
    assert.equal((await matchesTask(prefix+' after midnight')).planned,initial.next);
    await click('[data-action=open-calendar]');
    await click('.date-cell[data-id="'+initial.later+'"]');
    await evaluate(()=>shiftClock(2));
    await click('[data-action=calendar-grid]');
    assert.equal(await evaluate(()=>document.querySelector('.date-cell.chosen')?.dataset.id),initial.later);
    await evaluate(()=>shiftClock(0));
    assert.equal(exceptions.length,0,exceptions.map(e=>e.exception?.description||e.text).join('\n'));
    console.log(platform+': full and partial history, interrupted and restarted drafts, inline options and date rollover passed.');
  }else if(process.argv.includes('--phase1')){
    const model=await evaluate(async()=>{
      const m=await import('/model.js'), p=await import('/phase1.js');
      const parent=m.makeTask('Parent',{id:'parent'}), child=m.makeTask('Child',{id:'child',parentId:'parent'});
      const date=m.makeTask('Contract',{planned:'2026-11-16',due:'2026-11-16',dueTime:'15:20',repeat:'weekly',
        repeatDays:[1,3],repeatUntil:'2026-11-18',extraReminders:['2026-11-16T15:00'],location:{latitude:12.9,longitude:77.6,radius:250}});
      function load(records){return m.readBackup(JSON.stringify({format:'kritado',version:1,records:records.map(value=>({kind:'task',value}))}));}
      const next=m.nextOccurrence(date,'2026-11-16');
      let cycleRejected=false,invalidCsv=false;
      try{load([{...parent,parentId:'child'},child]);}catch{cycleRejected=true;}
      try{p.readTaskFile('Title,Notes\n"Untagged","broken\n',true);}catch{invalidCsv=true;}
      return {next,stop:m.nextOccurrence(next,'2026-11-18'),restored:load([date])[0].value,
        csv:p.readTaskFile('\uFEFFTitle,List,Notes\r\n"Pay, then call",Home,"First line\nSecond ""line"""\r\n',true)[0],
        imageRejected:!p.canPreviewImage('image/png',btoa('<svg></svg>')),
        sanitized:p.writeTaskCsv([[' =1+2','ok']]).includes("' =1+2"),cycleRejected,invalidCsv};
    });
    assert.equal(model.next.due,'2026-11-18');
    assert.deepEqual(model.next.extraReminders,['2026-11-18T15:00']);
    assert.equal(model.stop,null);
    assert.equal(model.restored.dueTime,'15:20');
    assert(!Object.hasOwn(model.restored,'location'));
    assert.equal(model.csv.title,'Pay, then call');
    assert.equal(model.csv.notes,'First line\nSecond "line"');
    assert(model.cycleRejected&&model.invalidCsv&&model.sanitized&&model.imageRejected);
    await assert.rejects(()=>call('openLink',{url:'file:///example-test.txt'}),/valid HTTPS link/);
    const pick=(selector,value)=>evaluate((s,v)=>{const input=document.querySelector(s);input.value=v;input.dispatchEvent(new Event('change',{bubbles:true}));},selector,value);
    const suffix=Date.now(), listName='Field tests '+suffix;
    const closed=()=>waitFor('#sheet:not([open])');
    await click('[data-action=list-new]');
    await fill('#list-name',listName);
    await fill('[name=group]','Work');
    await fill('[name=sections]','Next\nLater');
    await pick('[name=sort]','manual');await submit('list-form');
    const list=(await call('load')).find(r=>r.kind==='list'&&r.value.name===listName).value;
    assert.deepEqual(list.sections,['Next','Later']);assert.equal(list.group,'Work');
    const titles=['Alpha '+suffix,'Bravo '+suffix];
    for(const title of titles){
      await fill('#inline-title',title);
      await evaluate(()=>document.getElementById('inline-form').requestSubmit());
      for(let attempt=0;attempt<30;attempt++){
        if((await text('#agenda')).includes(title))break;
        await delay(100);
      }
    }
    const taskOf=async title=>(await call('load')).find(r=>r.kind==='task'&&r.value.title===title)?.value;
    const alpha=await taskOf(titles[0]), bravo=await taskOf(titles[1]);
    assert(alpha&&bravo);
    await click('[data-action=order-up][data-id="'+bravo.id+'"]');
    await delay(250);
    assert.equal((await taskOf(titles[1])).rank,1);
    await click('[data-action=task][data-id="'+alpha.id+'"]');
    await pick('#task-form select[name=section]','Next');
    await fill('#task-form [name=due]','2026-12-01');
    await fill('#task-form [name=dueTime]','15:20');
    await fill('#task-form [name=notes]','Literal <strong>note</strong>');
    await submit('task-form');
    const saved=await taskOf(titles[0]);
    assert.equal(saved.section,'Next');
    assert.equal(saved.dueTime,'15:20');
    assert.equal(saved.history[0].title,titles[0]);
    await click('[data-action=search]');
    await fill('#search-field',titles[1]);
    await fill('[name=filterName]','My filter '+suffix);
    await evaluate(()=>document.querySelector('#filter-form').requestSubmit());
    await waitFor('#filter-form [data-action=remove-filter]');
    await click('[data-action=close]');await closed();
    const mobileLists=await evaluate(()=>!!document.querySelector('.mobile-nav [data-action=toggle-rail]').getClientRects().length);
    if(mobileLists)await click('.mobile-nav [data-action=toggle-rail]');
    await waitFor('#rail-filters:not([hidden])');
    if(!await evaluate(()=>document.querySelector('#rail-filters').open))await click('#rail-filters > summary');
    assert.match(await text('#rail-filters'),new RegExp('My filter '+suffix));
    if(mobileLists)await click('#rail .drawer-close');
    await openSettings();await openSettingsPanel('tools');
    await click('[data-action=focus]');
    await fill('#focus-form [name=minutes]','1');
    await evaluate(()=>document.querySelector('#focus-form').requestSubmit());
    await waitFor('[data-action=focus-stop]');
    assert((await call('load')).find(r=>r.kind==='settings').value.focus.until>await evaluate(()=>Date.now()));
    await click('[data-action=focus-stop]');
    await waitFor('#focus-form');
    await click('[data-action=close]');await closed();
    await click('[data-action=task][data-id="'+alpha.id+'"]');
    await screenshot('phase1-task-details');
    await click('[data-action=close]');
    assert.equal(exceptions.length,0,exceptions.map(e=>e.exception?.description||e.text).join('\n'));
    console.log(platform+': Phase 1 task/list editing, order, filters, timer, recurrence, portable fields and input safety passed.');
  }else if(persistOnly){
    const records=await call('load');
    assert(records.some(r=>r.kind==='task'&&r.value.title===marker),'The pre-restart task should survive');
    assert(records.filter(r=>r.kind==='task').length>=9);
    console.log(platform+': SQLite data survived process restart.');
    // UI-only checks against the isolated fixture used in the v1 smoke test.
    const redesign = process.argv.includes('--redesign');
    if (redesign) {
      assert.match(await text('h1'), /^Today$/);
      assert(await evaluate(() => document.getElementById('calendar').hidden));
      assert(await evaluate(() => document.querySelector('#agenda .task-row').getBoundingClientRect().top < innerHeight * 0.56));
      assert(await evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      const localDay=await evaluate(async()=>(await import('/model.js')).dayKey());
      const add=(suffix)=>'Redesign inline check '+suffix+' '+Date.now();
      const planned=add('planned');
      await fill('#inline-title',planned);
      await evaluate(()=>document.getElementById('inline-form').requestSubmit());
      await waitFor('#toast-undo:not([hidden])');
      const row=(await call('load')).find(r=>r.kind==='task'&&r.value.title===planned);
      assert.equal(row.value.planned,localDay);
      assert.equal(row.value.due,'');
      await click('#toast-undo');await waitFor('#toast-undo[hidden]');
      await click('[data-action=scope][data-id=inbox]');
      const unplanned=add('inbox');
      await fill('#inline-title',unplanned);
      await evaluate(()=>document.getElementById('inline-form').requestSubmit());
      await waitFor('#toast-undo:not([hidden])');
      const inboxRow=(await call('load')).find(r=>r.kind==='task'&&r.value.title===unplanned);
      assert.equal(inboxRow.value.planned,'');
      assert.equal(inboxRow.value.listId,'');
      await click('#toast-undo');await waitFor('#toast-undo[hidden]');
      await click('[data-action=workspace-today]');
      assert.match(await text('h1'),/^Today$/);
      assert(await evaluate(()=>document.getElementById('calendar').hidden&&!document.querySelector('#calendar .date-cell')));
      await delay(4400);
      await screenshot('redesign-today');
      await click('[data-action=open-calendar]');
      assert(await evaluate(()=>document.querySelectorAll('.month-cell').length>=28));
      assert.equal(await evaluate(()=>document.querySelector('.date-cell.chosen').dataset.id),localDay);
      await screenshot('redesign-calendar');
      await click('[data-action=workspace-today]');
      await click('#agenda [data-action=task]');
      assert(await evaluate(()=>document.getElementById('sheet').classList.contains('task-editor')));
      assert(await evaluate(()=>document.getElementById('task-form').scrollWidth<=document.getElementById('task-form').clientWidth));
      assert(await evaluate(()=>{const rect=document.querySelector('#task-form [type=submit]').getBoundingClientRect();return rect.top>=0&&rect.bottom<=innerHeight+1;}),'Save stays in view');
      await screenshot('redesign-detail');
      await click('[data-action=close]');
      await openSettings();await openSettingsPanel('appearance');
      await evaluate(()=>{document.querySelector('#settings-form [name=theme]').value='dark';});
      await submit('settings-form');
      assert.equal(await evaluate(()=>document.documentElement.dataset.theme),'dark');
      await delay(4400);
      await screenshot('redesign-dark');
      await openSettings();await openSettingsPanel('appearance');
      await evaluate(()=>{document.querySelector('#settings-form [name=theme]').value='system';});
      await submit('settings-form');
      assert.equal(exceptions.length,0,exceptions.map(e=>e.exception?.description||e.text).join('\n'));
      console.log(platform+': preserved tasks, inline dated and undated capture, undo, compact Today, Month, detail panel, and dark mode passed.');
    } else {
      const active=(await call('load')).find(r=>r.kind==='task'&&r.value.title==='Prepare next week');
      assert(active);
      const today=await evaluate(async()=>(await import('/model.js')).dayKey());
      await click('[data-action=scope][data-id=unscheduled]');
      await click('[data-action=bulk]');
      await click('#bulk-form input[name=task][value="'+active.value.id+'"]');
      await fill('#bulk-form [name=date]',today);
      await submit('bulk-form');
      let recordsAfter=await call('load');
      assert.equal(recordsAfter.find(r=>r.value.id===active.value.id).value.planned,today);
      assert.equal(recordsAfter.find(r=>r.value.id===active.value.id).value.due,'');
      await click('#toast-undo');
      await waitFor('#toast-undo[hidden]');
      assert.equal((await call('load')).find(r=>r.value.id===active.value.id).value.planned,'');
      await click('[data-action=workspace-today]');
      await click('[data-action=share]');
      assert.match(await text('#share-preview'),/Review the project brief/);
      assert(!/Check yogurt/.test(await text('#share-preview')));
      await click('[data-action=close]');
      const reminder=await evaluate(async()=>{
        const {native}=await import('/native.js');
        const {makeTask,dayKey}=await import('/model.js');const current=new Date();
        const reminder=dayKey(current)+'T'+[current.getHours(),current.getMinutes()].map(n=>String(n).padStart(2,'0')).join(':');
        const task=makeTask('Kritado verification reminder',{id:'reminder-verification',reminder});
        await native('commit',{upsert:[{kind:'task',value:task}],drop:[]});return reminder;
      });
      console.log(platform+': bulk replan and undo preserve the due date, and sharing omits private notes.');
      console.log(platform+': reminder due at '+reminder);
      await screenshot('today');
      await click('[data-action=open-calendar]');await screenshot('month');
      await click('[data-action=add]');await waitFor('#capture-title');await screenshot('capture');await click('[data-action=close]');
    }
  }else{
    assert.equal(await evaluate(()=>window.isSecureContext),true);
    const initial=await call('load');
    assert.equal(initial.length,0,'Use only a fresh, isolated test workspace');
    // Normal capture, navigation, and search.
    const day=await evaluate(async()=>(await import('/model.js')).dayKey());
    await click('[data-action=add]');await fill('#capture-title',marker+'\nPrepare next week');
    await submit('capture-form');
    await click('[data-action=scope][data-id=unscheduled]');
    assert.match(await text('#agenda'),/Smoke test grocery list/);
    await click('[data-action=search]');await fill('#search-field','grocary');await waitFor('#search-results .task-row');
    assert.match(await text('#search-results'),/Smoke test grocery list/);await click('[data-action=close]');
    await click('[data-action=open-calendar]');
    assert(await evaluate(()=>document.querySelectorAll('.month-cell').length>=28));
    assert.equal(await evaluate(()=>document.querySelector('.date-cell.chosen').dataset.id),day);
    await click('[data-action=mode][data-id=week]');
    assert.equal(await evaluate(()=>document.querySelector('.date-cell.chosen').dataset.id),day);
    await click('[data-action=today]');
    // A deliberate recurrence edit and completion, followed by undo and a second completion.
    const base=(await call('load')).find(r=>r.value.title===marker).value;
    await click('[data-action=scope][data-id=unscheduled]');
    await click('#agenda [data-action=task][data-id="'+base.id+'"]');
    await fill('#task-form [name=planned]',day);await fill('#task-form [name=due]',day);
    await fill('#task-form [name=repeat]','daily');await fill('#task-form [name=notes]','Check yogurt and peaches.');
    await click('[data-action=step-add]');await fill('#step-rows [type=text]','Bring a bag');
    await submit('task-form');
    await click('[data-action=workspace-today]');
    await click('#agenda [data-action=complete][data-id="'+base.id+'"]');await waitFor('#toast-undo:not([hidden])');
    let rows=await call('load');
    assert(rows.find(r=>r.value.id===base.id).value.completed>0);
    assert.equal(rows.filter(r=>r.value.id===base.id+':1').length,1);
    await click('#toast-undo');await waitFor('#toast-undo[hidden]');
    rows=await call('load');
    assert(!rows.find(r=>r.value.id===base.id).value.completed);
    assert(!rows.find(r=>r.value.id===base.id+':1'));
    await click('#agenda [data-action=complete][data-id="'+base.id+'"]');await waitFor('#toast-undo:not([hidden])');
    // Verify transaction rollback after a deliberately invalid second write.
    const bad=await evaluate(async()=>{
      const {native}=await import('/native.js');
      try{await native('commit',{upsert:[{kind:'list',value:{id:'rollback-list',name:'Rollback'}},{kind:'invalid',value:{id:'bad'}}],drop:[]});return false;}
      catch{return !(await native('load')).some(r=>r.value.id==='rollback-list');}
    });
    assert(bad,'A failing write should roll back the entire transaction');
    // A complete backup including a file larger than Android's CursorWindow.
    const content=Buffer.alloc(2*1024*1024,223).toString('base64');
    await call('commit',{upsert:[{kind:'attachment',value:{id:'binary-smoke',name:'fixture.bin',mime:'application/octet-stream',content}}],drop:[]});
    assert.equal((await call('asset',{id:'binary-smoke'})).content,content);
    assert(!(await call('load')).find(r=>r.value.id==='binary-smoke').value.content);
    const backup=await call('all');
    assert.equal(backup.find(r=>r.value.id==='binary-smoke').value.content,content);
    assert(await evaluate(async records=>{
      const {readBackup}=await import('/model.js');
      const good=readBackup(JSON.stringify({format:'kritado',version:1,records}));
      const earlier={format:'previous-app-name',version:1,records};
      const compatible=readBackup(JSON.stringify({...earlier,exported:new Date().toISOString()}));
      const rejects=value=>{try{readBackup(JSON.stringify(value));return false;}catch{return true;}};
      return good.length===records.length&&compatible.length===records.length&&
        rejects(earlier)&&rejects({format:'kritado',version:1,records:[records[0],records[0]]});
    },backup));
    assert.equal(await evaluate(async()=>{try{await fetch('https://example.com');return false;}catch{return true;}}),true);
    // Add realistic fictional data for layout review, then capture the real native webviews.
    const demo=await evaluate(async day=>{
      const {makeTask,shiftDay}=await import('/model.js');
      const lists=[['home','Home','ochre'],['work','Work','royal'],['errands','Errands','brick'],['studio','Studio','ocean']];
      const records=lists.map(([id,name,color])=>({kind:'list',value:{id,name,color,favorite:true}}));
      const examples=[
        ['Review the project brief','work',day,day,false,0],
        ['Pick up groceries','errands',day,'',false,0],
        ['Water the balcony plants','home',day,'',false,0],
        ['Book the dentist','home','',shiftDay(day,-2),true,0],
        ['Send the revised outline','work','',day,false,0],
        ['Check the watering schedule','studio',day,'',false,Date.now()],
        ['Prepare Monday’s handover','work',shiftDay(day,3),'',false,0]
      ];
      for(const [title,listId,planned,due,priority,completed] of examples)records.push({kind:'task',value:makeTask(title,{listId,planned,due,priority,completed})});
      const {native}=await import('/native.js');await native('commit',{upsert:records,drop:[]});return records.length;
    },day);
    assert(demo>=10);
    await send('Page.reload');await waitFor('#calendar-heading h1');
    await screenshot('today');await click('[data-action=open-calendar]');await screenshot('month');
    await click('[data-action=add]');await waitFor('#capture-title');await screenshot('capture');await click('[data-action=close]');
    // Benchmark one durable transaction and loading a large, realistic archive.
    const measurement=await evaluate(async day=>{
      const {native}=await import('/native.js');const {makeTask,shiftDay}=await import('/model.js');
      const records=Array.from({length:10000},(_,i)=>({kind:'task',value:makeTask('Archived task '+i,{id:'performance-'+i, planned:shiftDay(day,-(i%900)),completed:Date.now()-i*3700000})}));
      let start=performance.now();await native('commit',{upsert:records,drop:[]});const importMs=Math.round(performance.now()-start);
      start=performance.now();const loaded=await native('load');const loadMs=Math.round(performance.now()-start);
      const task=makeTask('Performance save',{id:'performance-save'});
      const saves=[];
      for(let i=0;i<20;i++){
        const start=performance.now();await native('commit',{upsert:[{kind:'task',value:{...task,priority:!!(i%2)}}],drop:[]});
        saves.push(performance.now()-start);
      }
      await native('commit',{upsert:[],drop:[...records.map(r=>({kind:r.kind,id:r.value.id})),{kind:'task',id:task.id}]});
      saves.sort((a,b)=>a-b);
      return {records:loaded.length,importMs,loadMs,saveP95Ms:Math.round(saves[18])};
    },day);
    assert(measurement.records>=10000);
    console.log(platform+': '+JSON.stringify(measurement));
    const reminders=platform==='android';
    if(reminders){
      const stamp=await evaluate(async()=>{
        const {dayKey,makeTask}=await import('/model.js');const {native}=await import('/native.js');
        const now=new Date(), minute=[now.getHours(),now.getMinutes()].map(n=>String(n).padStart(2,'0')).join(':');
        const task=makeTask('Kritado smoke reminder',{id:'smoke-reminder',reminder:dayKey(now)+'T'+minute});
        await native('commit',{upsert:[{kind:'task',value:task}],drop:[]});return task.reminder;
      });
      console.log('Android reminder scheduled for '+stamp);
    }
    assert.equal(exceptions.length,0,exceptions.map(e=>e.exception?.description||e.text).join('\n'));
    console.log(platform+': capture, search, Calendar modes, recurrence/undo, backup validation, rollback, offline boundary, and visual snapshots passed.');
  }
}finally{ws.close();}
