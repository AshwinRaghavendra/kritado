import {$,escape,formError,longDate,formatClock} from './ui.js';
import {isAndroid,isIOS,isWindows,native} from './native.js';
import {androidSignIn} from './onedrive.js';
import {oneDriveClientId} from './sync-config.js';
import {syncDigest} from './sync-crypto.js';
import {parseMicrosoftSnapshot,planMicrosoftImport,readMicrosoftTodos} from './ms-todo.js';

const reviewDate=(day,time)=>[longDate(day),formatClock(day,time)].filter(Boolean).join(' · ');

export async function openMicrosoftImport({dialog,sheetHeader,work,currentSheet,isCurrent,from64,data,commit,closeSheet,notify,requestTaskAlerts}){
  const live=isWindows||isAndroid||(isIOS&&await native('microsoftTodoCapability').catch(()=>false));
  const trial=!isWindows&&!isAndroid&&!isIOS;
  if(!isCurrent())return;
  dialog(sheetHeader('Import Microsoft To Do')+
    '<p>Copy personal lists and tasks into Kritado. You can review them before importing.</p>'+
    (live?'<button class="primary" id="ms-todo-account">Read from Microsoft</button><p class="hint">Microsoft will ask for permission to read your tasks. OneDrive sync has its own sign-in.</p>':'')+
    (trial?'<button class="primary" id="ms-todo-example">Preview a sample import</button><p class="hint">Try selecting and importing a sample list in this tab. Install Kritado to open your own JSON export or use Microsoft sign-in on supported devices.</p>':
      '<button class="outline" id="ms-todo-file">Open To Do JSON</button><p class="hint">Choose a snapshot saved by Kritado or a JSON export from MS To Do Alternative.</p>')+
    '<p id="ms-todo-status" role="status"></p>'+formError(),'sheet-title');
  const status=$('ms-todo-status');
  function checkActive(){if(!currentSheet(status))throw Error('Import cancelled.');}
  if(trial)$('ms-todo-example').onclick=()=>work(()=>review({format:'kritado-microsoft-todo-1',lists:[{
    id:'sample-weekend',displayName:'Weekend plans',tasks:[
      {id:'sample-market',title:'Visit the farmers market',status:'notStarted',checklistItems:[{displayName:'Bring a shopping bag',isChecked:false}]},
      {id:'sample-route',title:'Choose a walking route',status:'completed',completedDateTime:{dateTime:'2026-11-28T12:00:00',timeZone:'UTC'}}
    ]}]},false));
  else $('ms-todo-file').onclick=()=>work(async()=>{
    const file=await native('pick',{purpose:'microsoftTodo'});
    if(!file||!currentSheet(status))return;
    status.textContent='Reading snapshot…';
    await review(parseMicrosoftSnapshot(from64(file.content)),false);
  });
  if(live)$('ms-todo-account').onclick=()=>work(async()=>{
    status.textContent='Waiting for Microsoft sign-in…';
    try{
      const token=(isWindows?await native('microsoftTodoSignIn'):await androidSignIn(oneDriveClientId,native,true)).access_token;
      checkActive();
      if(!token)throw Error('Microsoft sign-in did not return access to tasks.');
      status.textContent='Reading lists…';
      const source=await readMicrosoftTodos(url=>{
        checkActive();
        return native('microsoftTodoRead',{url,token});
      },name=>{status.textContent='Reading '+name+'…';});
      if(currentSheet(status))await review(source,true);
    }finally{if(currentSheet(status))status.textContent='';}
  });
  async function review(source,downloaded){
    const groups=await planMicrosoftImport(source,data,syncDigest);
    if(!currentSheet(status))return;
    dialog(sheetHeader('Review Microsoft To Do')+
      '<p>Select the lists to copy. Existing tasks keep their local edits. Enabled reminders use this device’s local clock after import.</p>'+
      '<p class="hint">Files, source links, sharing permissions, list groups and My Day membership are outside this import.</p>'+
      (source.format==='ms-todo-alternative-1'?'<p class="hint">This export has no source IDs, original timestamps, reminders or repeat rules. New copies get their creation time on this device.</p>':'')+
      '<div id="ms-todo-lists"></div><p id="ms-todo-count" role="status"></p>'+
      (downloaded?'<button class="quiet" id="ms-todo-save">Save readable source snapshot</button><p class="hint">Anyone with this JSON file can read the task data.</p>':'')+
      formError()+'<div class="form-actions"><button class="quiet" data-action="close">Cancel</button><button class="primary" id="ms-todo-apply">Import selected lists</button></div>','sheet-title',true);
    const listArea=$('ms-todo-lists'),apply=$('ms-todo-apply');
    const chosen=new Set(groups),allowedCopies=new Set();
    for(const group of groups){
      const section=document.createElement('section'),issues=group.rows.filter(row=>row.warnings.length);
      const count=group.rows.filter(row=>row.task&&!row.possibleMove).length;
      section.innerHTML='<label class="check-label"><input type="checkbox" checked> <span>'+escape(group.list.name)+'</span></label>'+
        '<p class="hint">'+count+' new · '+group.skipped+' already imported'+(issues.length?' · '+issues.length+' to review':'')+
        (group.shortName?' · list name shortened':'')+'</p><details><summary>Review tasks</summary><ul class="detail-list"></ul></details>';
      listArea.append(section);
      section.querySelector('input').onchange=event=>{if(event.target.checked)chosen.add(group);else chosen.delete(group);refresh();};
      // Show losses and identity conflicts first. Render long lists a page at a time.
      const ordered=issues.concat(group.rows.filter(row=>!row.warnings.length));
      const details=section.querySelector('details'),ul=section.querySelector('ul');
      let shown=0;
      function next(){
        details.querySelector('button')?.remove();
        for(const row of ordered.slice(shown,shown+40)){
          const li=document.createElement('li');
          const t=row.task;
          const display=t?[t.planned&&'Planned '+reviewDate(t.planned,t.plannedTime),t.due&&'Due '+reviewDate(t.due,t.dueTime),
            t.reminder&&'Reminder '+reviewDate(...t.reminder.split('T')),
            t.repeat!=='none'&&'Repeats '+t.repeat,t.completed&&'Completed',t.steps.length&&t.steps.length+(t.steps.length===1?' step':' steps')].filter(Boolean):[];
          li.innerHTML='<strong>'+escape(t?.title||row.title)+'</strong>'+
            (display.length?'<p class="hint">'+escape(display.join(' · '))+'</p>':'')+
            (row.warnings.length?'<p class="import-warning">'+escape((t?'':'Skipped · ')+row.warnings.join(' · '))+'</p>':'')+
            (row.possibleMove?'<label class="check-label"><input type="checkbox"> Import a separate copy</label>':'');
          if(row.possibleMove)li.querySelector('input').onchange=event=>{if(event.target.checked)allowedCopies.add(row);else allowedCopies.delete(row);refresh();};
          ul.append(li);
        }
        shown=Math.min(ordered.length,shown+40);
        if(shown<ordered.length){
          const more=document.createElement('button');more.className='quiet';more.textContent='Show more tasks';more.onclick=next;details.append(more);
        }
      }
      if(!ordered.length)details.hidden=true;else details.addEventListener('toggle',()=>{if(details.open&&!shown)next();});
    }
    function selected(){
      const updates=[];
      for(const group of groups){
        if(!chosen.has(group))continue;
        if(!data.list.has(group.list.id))updates.push({kind:'list',value:group.list});
        for(const row of group.rows)if(row.task&&!data.task.has(row.task.id)&&(!row.possibleMove||allowedCopies.has(row)))updates.push({kind:'task',value:row.task});
      }
      return updates;
    }
    function refresh(){
      const records=selected(),tasks=records.filter(r=>r.kind==='task').length;
      const lists=records.length-tasks;
      $('ms-todo-count').textContent=tasks+' new '+(tasks===1?'task':'tasks')+' · '+lists+' new '+(lists===1?'list':'lists');
      apply.disabled=!records.length;
    }
    if(downloaded)$('ms-todo-save').onclick=()=>work(async()=>{
      if(await native('export',{name:'microsoft-todo-snapshot.json',text:JSON.stringify(source)}))notify('Microsoft To Do snapshot saved');
    });
    apply.onclick=()=>work(async()=>{
      const records=selected();
      if(!records.length){refresh();return;}
      const count=records.filter(r=>r.kind==='task').length;
      await commit(records);closeSheet();notify('Imported '+count+' Microsoft To Do '+(count===1?'task':'tasks'));
      await requestTaskAlerts(records.filter(r=>r.kind==='task').map(r=>r.value));
    });
    refresh();
  }
}
