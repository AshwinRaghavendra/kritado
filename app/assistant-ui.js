import schema from './assistant-schema.js';
import {createAssistants,accessState,ordinary,removeGrant,listFor,projectEntries} from './assistant.js';
import {$,escape,fmt,previewSlice} from './ui.js';

const action=(key,label,id='',style='quiet')=>'<button type="button" class="'+style+'" data-assistant="'+key+'" data-key="'+escape(id)+'">'+escape(label)+'</button>';
const note=text=>'<p class="hint">'+escape(text)+'</p>';
const toggle=(name,label,hint)=>'<div><label class="check-label"><input type="checkbox" name="'+name+'"> '+label+'</label>'+note(hint)+'</div>';
const choose=(name,label,items,hint)=>'<div><label>'+label+'<select name="'+name+'"><option value="">No access</option>'+
  items.map(item=>'<option value="'+escape(item.id)+'">'+escape(item.name)+'</option>').join('')+'</select></label>'+note(hint)+'</div>';
const formats=['Codex','Claude Code','Claude Desktop','VS Code','Cursor','Hermes','CLI'];
function clientConfig({command,mac},grant,format){
  const {id}=grant;
  const args=['mcp','--connection',id], name='kritado-'+id.slice(0,8);
  const server={command,args}, quote=JSON.stringify;
  if(format==='Codex')return '[mcp_servers.'+name+']\ncommand = '+quote(command)+'\nargs = '+quote(args);
  if(format==='Claude Code'||format==='CLI'){
    const exe="'"+command.replaceAll("'",mac?"'\\''":"''")+"'";
    const check=grant.listId?'tasks today':grant.bookId?'projects list':'books list';
    return format==='CLI'?(mac?'':'& ')+exe+' '+check+' --connection '+id+' --json':
      'claude mcp add --transport stdio --scope user '+name+' -- '+exe+' '+args.join(' ');
  }
  if(format==='Hermes')return 'mcp_servers:\n  '+name+':\n    command: '+quote(command)+'\n    args: '+quote(args);
  const group=format==='VS Code'?'servers':'mcpServers';
  return JSON.stringify({[group]:{[name]:format==='VS Code'?{type:'stdio',...server}:server}},null,2);
}
function permissionForm(data,info){
  const recipient=info.systemId==='android-system'
    ?'Apps authorized by Android to use AppFunctions':info.system||'The program you pair';
  const lists=[{id:'inbox',name:'Inbox'},...[...data.list.values()].filter(l=>listFor(data,l.id))];
  const books=[...data.book.values()];
  const entries=[...data.journal.values()].filter(ordinary).sort((a,b)=>b.updated-a.updated)
    .map(e=>({id:e.id,name:e.day+' · '+(e.title||previewSlice(e.body,0,60)||'Untitled')}));
  return '<form id="assistant-permissions" class="assistant-panel">'+
    (info.system?note('This permission applies to '+info.system+' on this device.'):
      '<div><label>Connection name<input spellcheck="false" autocorrect="off" autocapitalize="none" required name="label" maxlength="48" placeholder="e.g. Codex"></label>'+note('Shown on updates and in recent changes. Use a different name for each client.')+'</div>')+
    choose('listId','Task list',lists,'Read tasks, notes and steps in this list.')+
    '<div data-if="listId" hidden>'+toggle('add','Add tasks','Create tasks in this list, including reminders you request.')+
    toggle('edit','Plan and complete','Reschedule plans and complete tasks, including repeating ones.')+'</div>'+
    (books.length?choose('bookId','Project book',books,'Read all book-only entries here, including future ones synced from other devices. Ordinary entries stay private.')+
      '<div data-if="bookId" hidden>'+toggle('log','Save updates','Keep short updates in a daily book-only chapter.')+
      choose('requestsListId','Questions for me',lists,'Create a task here for each new question. This grants no other access to the list.')+
      toggle('muted','Hide from Daily brief','Leave this book out of the optional project summary.')+'</div>':
      note('To share project updates, first create a book in Journal.'))+
    '<details><summary>Personal journal</summary><div class="assistant-panel">'+
    toggle('capture','Add entries','Save new writing without reading your journal.')+
    toggle('search','Search titles','Return matching titles and dates from your personal timeline.')+
    choose('entryId','Read one entry',entries,'Share the current text and future edits of this entry only.')+
    (books.length?'<div data-if="entryId" hidden>'+choose('filingBookId','File this entry',books,'Allow adding the selected entry to this book. It stays in your timeline.')+'</div>':'')+
    '</div></details>'+note(recipient+' may send the task or journal content you share to a third-party AI provider. Allowed changes take effect without asking each time. Disconnect here to stop access.')+
    '<div class="form-actions">'+action('cancel','Cancel')+'<button class="primary" type="submit" data-assistant="connect">Connect</button></div></form>';
}
function describe(g,data){
  const tasks=g.listId&&listFor(data,g.listId);
  const labels=[];
  if(g.listId)labels.push('Tasks · '+(tasks?.name||'Unavailable')+' ('+['read',g.add&&'add',g.edit&&'plan and complete'].filter(Boolean).join(', ')+')');
  if(g.bookId)labels.push('Book · '+(data.book.get(g.bookId)?.name||'Unavailable')+(g.log?' (read and update)':' (read)')+(g.muted?' · hidden in brief':''));
  if(g.requestsListId)labels.push('Questions → '+(listFor(data,g.requestsListId)?.name||'Unavailable'));
  if(g.capture)labels.push('Add journal entries');
  if(g.search)labels.push('Search personal titles');
  if(g.entryId){
    const entry=data.journal.get(g.entryId);
    labels.push('Read · '+(ordinary(entry)?entry.title||entry.day:'Unavailable'));
    if(g.filingBookId)labels.push('File in · '+(data.book.get(g.filingBookId)?.name||'Unavailable'));
  }
  return labels.map(note).join('');
}

// Resolve labels only while showing this panel. Receipts never store extra content.
const changeLabels={add_task:'Added task',plan_task:'Planned task',complete_task:'Completed task',
  create_journal_entry:'Added entry',add_entry_to_book:'Filed entry',log_update:'Project update',raise_for_human:'Question'};
const changedAt=new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit'});
function receiptItem(data,grant,receipt){
  const {tool,id}=receipt;
  let label,route,bookId='';
  if(tool==='log_update'||tool==='add_entry_to_book'||tool==='create_journal_entry'){
    const entry=data.journal.get(id);
    if(!entry||entry.deleted)return;
    const date=fmt(entry.day,{month:'short',day:'numeric',year:'numeric'});
    const book=data.book.get(tool==='log_update'?grant?.bookId:grant?.filingBookId);
    if(tool!=='create_journal_entry'&&book&&Object.hasOwn(book.entries,id)){
      label=book.name+' · '+date;
      if(entry.bookOnly){route='brief-book';bookId=book.id;}
    }else label='Journal · '+date;
    if(!route&&ordinary(entry))route='journal-view-entry';
  }else{
    const task=data.task.get(id);
    if(task&&!task.deleted&&!task.skipped){label=task.title;route='task';}
  }
  if(!route)return;
  return {label,open:'<button type="button" class="quiet" data-action="'+route+
    '" data-id="'+escape(bookId||id)+'"'+(bookId?' data-entry="'+escape(id)+'"':'')+
    ' aria-label="Open '+escape(label)+'">Open</button>'};
}

export function assistantPanel({data,native,commit,busy,carry,draw,work,notify,refresh}){
  const service=createAssistants({schema,data,native,commit,busy,carry});
  const read=()=>native('assistantInfo');
  async function save(state){
    await native('assistantConfigure',{state:JSON.stringify(state)});
    refresh(state);
  }
  async function show(keepHistory=false){
    const info=await read(),state=accessState(info);
    if(!info.available||!$('sheet').open)return;
    const connected=state.connections.length>0, canAdd=info.system?!connected:state.connections.length<12;
    const connections=state.connections.map(g=>'<section><h3>'+escape(g.label)+'</h3>'+describe(g,data)+
      (!info.system?action('config','Set up client',g.id):'')+action('remove','Disconnect',g.id)+'</section>').join('');
    const changes=state.receipts.map(r=>{
      const g=state.connections.find(c=>c.id===r.connectionId);
      const item=receiptItem(data,g,r), change=changeLabels[r.tool]||'Change';
      return '<li><strong>'+escape(item?.label||change)+'</strong>'+
        note([g?.label,item&&change,changedAt.format(r.at)].filter(Boolean).join(' · '))+(item?.open||'')+
        (r.undone?'Undone':service.canUndo(r)?action('undo','Undo',service.keyFor(r)):'')+'</li>';
    }).join('');
    draw('<div id="assistant-panel" class="assistant-panel">'+
      '<div>'+note('Only connected clients can use the lists and entries you select on this device. A client may send that content to its provider.')+
      note((info.system?'Keep Kritado open and unlocked for '+info.system+'.':'Keep Kritado open. Confirm the first connection in the app.')+' Close settings before making changes.')+
      (info.pathTooLong?note('The Mac home path is too long for assistant access. Use a Mac account with a shorter home path.'+(connected?' You can still disconnect here.':'')):
        info.offline?note('The Mac bridge is unavailable. Unlock your Mac and reopen Kritado. You can still disconnect here.'):'')+'</div>'+
      (changes?'<details'+(keepHistory?' open':'')+'><summary>Recent changes · '+state.receipts.length+'</summary>'+note('Up to 100 changes from the last seven days. Undo is available for recent changes in this session.')+
        '<ul>'+changes+'</ul></details>':'')+
      connections+(canAdd?action(connected?'add':'enable',connected?'Another connection':'Choose access','','primary'):'')+
      (connected?action('disable','Turn off all access')+note('Disconnects clients and clears recent changes on this device. Your tasks and entries stay in Kritado.'):'')+
      '<div id="assistant-detail" hidden></div></div>');
    const panel=$('assistant-panel'),detail=$('assistant-detail');
    function showDetail(html){
      for(const child of panel.children)child.hidden=child!==detail;
      detail.innerHTML=html;
      detail.querySelector('input,select,button')?.focus();
    }
    panel.addEventListener('click',event=>{
      const button=event.target.closest('[data-assistant]');
      if(!button)return;
      const {assistant:key,key:id}=button.dataset;
      if(key==='connect')return;
      if(key==='enable'||key==='add'){
        showDetail(permissionForm(data,info));
        const form=$('assistant-permissions');
        form.onchange=()=>{
          for(const block of form.querySelectorAll('[data-if]'))block.hidden=!form.elements[block.dataset.if].value;
        };
        form.onsubmit=event=>{
          event.preventDefault();
          const f=form.elements, label=info.system||f.label.value.trim();
          if(/[\p{Cc}\p{Cf}\u2028\u2029]/u.test(label)){
            notify('Use a name without hidden characters or line breaks.');return;
          }
          if(!label||state.connections.some(g=>g.label===label)){
            notify('Choose a unique connection name.');return;
          }
          const grant={id:info.systemId||crypto.randomUUID(),label,listId:f.listId.value,
            capture:f.capture.checked,search:f.search.checked,entryId:f.entryId.value,bookId:f.bookId?.value||''};
          if(grant.listId)Object.assign(grant,{add:f.add.checked,edit:f.edit.checked});
          if(grant.bookId)Object.assign(grant,{log:f.log.checked,requestsListId:f.requestsListId.value,muted:f.muted.checked});
          if(grant.entryId)grant.filingBookId=f.filingBookId?.value||'';
          if(!grant.listId&&!grant.bookId&&!grant.entryId&&!grant.search&&!grant.capture){notify('Choose at least one permission.');return;}
          void work(async()=>{
            const latest=accessState(await read());
            if(JSON.stringify(state.connections)!==JSON.stringify(latest.connections))return show();
            await save({...latest,enabled:true,connections:[...latest.connections,grant]});
            await show();
          });
        };
        return;
      }
      if(key==='config'){
        showDetail('<div class="assistant-panel"><label>Client<select id="assistant-format">'+formats.map(name=>'<option>'+name+'</option>').join('')+'</select></label>'+
          (info.mac?'<p id="mac-client-hint" class="hint"></p>':note('Use your personal config. Run command examples in PowerShell. Never commit this to a shared project.'))+
          '<textarea spellcheck="false" autocorrect="off" autocapitalize="none" id="assistant-config" rows="7" readonly aria-label="Client configuration"></textarea>'+
          '<div class="form-actions">'+action('cancel','Back')+action('copy','Copy','','primary')+'</div></div>');
        const select=$('assistant-format');
        select.onchange=()=>{
          $('assistant-config').value=clientConfig(info,state.connections.find(g=>g.id===id),select.value);
          if(info.mac)$('mac-client-hint').textContent=(select.value==='Codex'?
            'Add this to your personal ~/.codex/config.toml. Start a new Codex session.':
            select.value==='CLI'||select.value==='Claude Code'?'Run in Terminal. Use a separate connection for each program.':
            'Add this to your private user configuration. This client is untested.')+
            ' Close Settings and keep Kritado visible. Confirm the program path on the first request.';
        };
        select.onchange();return;
      }
      void work(async()=>{
        if(key==='copy'){
          await native('copyText',{text:$('assistant-config').value});notify('Copied');return;
        }
        if(key==='disable'||key==='remove'){
          const latest=accessState(await read());
          await save(key==='disable'?accessState(null):removeGrant(latest,id));
          service.forget(key==='remove'?id:undefined);
        }
        if(key==='undo'){
          try{await service.revert(id);notify('Change undone');}
          catch{notify('This item changed or is in use. Nothing was undone.');}
        }
        await show(key==='undo');
      });
    });
  }
  async function projects(){
    const ids=refresh(accessState(await read()));
    const books=ids.map(id=>data.book.get(id)).filter(Boolean);
    return books.map(book=>({book,entry:projectEntries(data,book)[0]})).filter(r=>r.entry);
  }
  return {...service,show,projects};
}
