import schema from './assistant-schema.js';
import {createAssistants,accessState,ordinary,removeGrant,listFor,projectEntries,listIds,bookIds} from './assistant.js';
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
    const check=listIds(grant).length?'tasks today':bookIds(grant).length?'projects list':'books list';
    return format==='CLI'?(mac?'':'& ')+exe+' '+check+' --connection '+id+' --json':
      'claude mcp add --transport stdio --scope user '+name+' -- '+exe+' '+args.join(' ');
  }
  if(format==='Hermes')return 'mcp_servers:\n  '+name+':\n    command: '+quote(command)+'\n    args: '+quote(args);
  const group=format==='VS Code'?'servers':'mcpServers';
  return JSON.stringify({[group]:{[name]:format==='VS Code'?{type:'stdio',...server}:server}},null,2);
}
function scopePicker(name,title,items,hint){
  return '<fieldset class="assistant-scope" data-scope-name="'+name+'">'+
    '<legend>'+title+'</legend><div class="scope-tools">'+
    '<span role="status"></span><button type="button" class="quiet" data-select>Select all</button>'+
    '<button type="button" class="quiet" data-clear>Clear</button></div>'+
    (items.length>6?'<input type="search" aria-label="Filter '+title.toLowerCase()+'" placeholder="Filter '+title.toLowerCase()+'">':'')+
    '<div class="scope-items">'+items.map(item=>'<label class="check-label"><input name="'+name+'" type="checkbox" value="'+escape(item.id)+'"'+(item.unavailable?' data-unavailable':'')+'>'+
    '<span>'+escape(item.name)+'</span></label>').join('')+'</div>'+
    '<p class="hint" data-empty hidden>No matches</p>'+note(hint)+'</fieldset>';
}

function permissionForm(data,info,existing){
  const recipient=info.systemId==='android-system'
    ?'Apps authorized by Android to use AppFunctions':info.system||'The program you pair';
  const lists=[{id:'inbox',name:'Inbox'},...[...data.list.values()].filter(l=>listFor(data,l.id))
    .map(l=>({id:l.id,name:l.group?l.group+' / '+l.name:l.name}))];
  // Keep missing selections on unrelated edits. Dropping one could silently
  // make the last remaining list the destination for unqualified requests.
  const missing=listIds(existing||{}).filter(id=>!listFor(data,id)).map(id=>({
    id,unavailable:true,name:id===existing.defaultListId?'Unavailable list (default)':'Unavailable list'
  }));
  const books=[...data.book.values()];
  const entries=[...data.journal.values()].filter(ordinary).sort((a,b)=>b.updated-a.updated)
    .map(e=>({id:e.id,name:e.day+' · '+(e.title||previewSlice(e.body,0,60)||'Untitled')}));
  return '<form id="assistant-permissions" class="assistant-panel">'+
    (existing?'<div><h3>'+escape(existing.label)+'</h3>'+note('Saving changes updates access immediately for this connection.')+'</div>':
      info.system?note('Access applies to '+info.system+' on this device.'):
      '<label>Connection name<input spellcheck="false" autocorrect="off" autocapitalize="none" required name="label" maxlength="48" placeholder="e.g. Codex"></label>')+
    note('Choose one or more. Select all includes only current lists or books. New ones stay private.')+
    scopePicker('listIds','Task lists',[...lists,...missing],'Read tasks, notes and checklist steps in the selected lists.')+
    (missing.length?note('Unavailable lists cannot receive tasks. Uncheck to remove them. If one list remains, new tasks go there.'):'')+
    '<div data-if="listIds" hidden>'+toggle('add','Add tasks','Create tasks and requested reminders in these lists.')+
    '<label data-default hidden>Default list for new tasks<select name="defaultListId"></select></label>'+
    toggle('edit','Plan and complete','Reschedule and complete tasks, including repeating ones.')+'</div>'+
    (books.length?scopePicker('bookIds','Project books',books,'Read current and future book-only chapters in these books. Personal timeline entries stay private.')+
      '<div data-if="bookIds" hidden>'+toggle('log','Save updates','Write updates to a daily book-only chapter in each selected project.')+
      choose('requestsListId','Questions for me',lists,'Create follow-up tasks here for any selected project. This alone grants no read access.')+
      toggle('muted','Hide from Daily brief','Exclude these books from Project updates.')+'</div>':
      note('Create a book in Journal to share project updates.'))+
    '<details'+(existing&&(existing.capture||existing.search||existing.entryId)?' open':'')+'><summary>Personal journal</summary><div class="assistant-panel">'+
    toggle('capture','Add entries','Save new writing without reading your journal.')+
    toggle('search','Search titles','Return matching titles and dates from your personal timeline.')+
    choose('entryId','Read one entry',entries,'Share the current text and future edits of this entry only.')+
    (books.length?'<div data-if="entryId" hidden>'+choose('filingBookId','File this entry',books,'Allow adding the selected entry to this book. It stays in your timeline.')+'</div>':'')+
    '</div></details>'+note(recipient+' may send shared content to a third-party AI provider. Allowed changes take effect without asking each time. Disconnect here to stop access.')+
    '<div class="form-actions">'+action('cancel','Cancel')+'<button class="primary" type="submit" data-assistant="connect">'+
    (existing?'Save changes':'Connect')+'</button></div></form>';
}

function prepareScopes(form,info,grant={}){
  const f=form.elements;
  for(const name of ['capture','search','add','edit','log','muted'])if(f[name])f[name].checked=grant[name]===true;
  for(const name of ['entryId','filingBookId','requestsListId'])if(f[name])f[name].value=grant[name]||'';
  const picks=name=>[...form.querySelectorAll('input[name="'+name+'"]:checked')];
  function update(){
    for(const scope of form.querySelectorAll('.assistant-scope')){
      const name=scope.dataset.scopeName;
      const count=picks(name).length;
      scope.querySelector('[role=status]').textContent=count+' of '+scope.querySelectorAll('input[type=checkbox]').length+' selected';
      scope.querySelector('[data-clear]').disabled=!count;
      const options=form.querySelector('[data-if="'+name+'"]');
      options.hidden=!count;
      if(!count)for(const input of options.querySelectorAll('input,select')){
        if(input.type==='checkbox')input.checked=false;
        else input.value='';
      }
    }
    const selected=picks('listIds');
    const needsDefault=selected.length>1&&f.add.checked;
    const dest=f.defaultListId, prior=dest.value;
    dest.parentElement.hidden=!needsDefault;
    dest.required=needsDefault&&info.systemId==='ios-system';
    dest.replaceChildren(new Option(dest.required?'Choose a list for Siri':'Require a list each time',''));
    if(needsDefault)for(const item of selected){
      if(!item.hasAttribute('data-unavailable')||item.value===grant.defaultListId)
        dest.add(new Option(item.parentElement.textContent,item.value));
    }
    dest.value=selected.some(item=>item.value===prior)?prior:'';
    if(f.filingBookId)form.querySelector('[data-if="entryId"]').hidden=!f.entryId.value;
  }
  for(const scope of form.querySelectorAll('.assistant-scope')){
    const selected=new Set(scope.dataset.scopeName==='listIds'?listIds(grant):bookIds(grant));
    const items=[...scope.querySelectorAll('input[type=checkbox]')];
    for(const item of items)item.checked=selected.has(item.value);
    const search=scope.querySelector('input[type=search]'),select=scope.querySelector('[data-select]');
    if(search){
      // Return in a filter must never submit a permission change.
      search.onkeydown=event=>{if(event.key==='Enter'&&!event.isComposing)event.preventDefault();};
      search.oninput=()=>{
        const term=search.value.trim().toLowerCase();
        for(const item of items)item.parentElement.hidden=!item.parentElement.textContent.toLowerCase().includes(term);
        select.textContent=term?'Select matches':'Select all';
        select.disabled=!items.some(item=>!item.parentElement.hidden);
        scope.querySelector('[data-empty]').hidden=!select.disabled;
      };
    }
    select.onclick=()=>{
      for(const item of items)if(!item.parentElement.hidden&&!item.hasAttribute('data-unavailable'))item.checked=true;
      update();
    };
    scope.querySelector('[data-clear]').onclick=()=>{
      for(const item of items)item.checked=false;
      update();
    };
  }
  form.onchange=event=>{
    if(event.target===f.entryId&&f.filingBookId)f.filingBookId.value='';
    update();
  };
  update();
  if(grant.defaultListId&&picks('listIds').some(item=>item.value===grant.defaultListId))f.defaultListId.value=grant.defaultListId;
}
function describe(g,data){
  const tasks=listIds(g).map(id=>listFor(data,id)?.name||'Unavailable');
  const books=bookIds(g).map(id=>data.book.get(id)?.name||'Unavailable');
  const labels=[],details=[];
  function names(items,kind){
    if(items.length<=6)return items.join(', ');
    details.push('<details><summary>View '+kind+'</summary>'+note(items.join(', '))+'</details>');
    return items.length+' '+kind;
  }
  if(tasks.length)labels.push('Tasks · '+names(tasks,'lists')+' ('+['read',g.add&&'add',g.edit&&'plan and complete'].filter(Boolean).join(', ')+')');
  if(g.add&&g.defaultListId)labels.push('New tasks → '+(listFor(data,g.defaultListId)?.name||'Unavailable'));
  if(books.length)labels.push('Books · '+names(books,'books')+(g.log?' (read and update)':' (read)')+(g.muted?' · hidden in brief':''));
  if(g.requestsListId)labels.push('Questions → '+(listFor(data,g.requestsListId)?.name||'Unavailable'));
  if(g.capture)labels.push('Add journal entries');
  if(g.search)labels.push('Search personal titles');
  if(g.entryId){
    const entry=data.journal.get(g.entryId);
    labels.push('Read · '+(ordinary(entry)?entry.title||entry.day:'Unavailable'));
    if(g.filingBookId)labels.push('File in · '+(data.book.get(g.filingBookId)?.name||'Unavailable'));
  }
  return labels.map(note).join('')+details.join('');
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
    const book=data.book.get(receipt.bookId||(tool==='log_update'?grant?.bookId:grant?.filingBookId));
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
    const serialized=JSON.stringify(state);
    if(serialized.length>1024*1024)throw Error('Too many shared items. Choose fewer lists or books.');
    await native('assistantConfigure',{state:serialized});
    refresh(state);
  }
  async function show(keepHistory=false){
    const info=await read(),state=accessState(info);
    if(!info.available||!$('sheet').open)return;
    const connected=state.connections.length>0, canAdd=info.system?!connected:state.connections.length<12;
    const connections=state.connections.map(g=>'<section><h3>'+escape(g.label)+'</h3>'+describe(g,data)+
      action('edit','Edit access',g.id,'outline')+(!info.system?action('config','Set up client',g.id):'')+action('remove','Disconnect',g.id)+'</section>').join('');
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
      if(key==='enable'||key==='add'||key==='edit'){
        const existing=state.connections.find(g=>g.id===id);
        if(key==='edit'&&!existing)return;
        showDetail(permissionForm(data,info,existing));
        const form=$('assistant-permissions');
        prepareScopes(form,info,existing);
        form.onsubmit=event=>{
          event.preventDefault();
          const f=form.elements, label=existing?.label||info.system||f.label.value.trim();
          if(/[\p{Cc}\p{Cf}\u2028\u2029]/u.test(label)){
            notify('Use a name without hidden characters or line breaks.');return;
          }
          if(!label||state.connections.some(g=>g.label===label&&g.id!==id)){
            notify('Choose a unique connection name.');return;
          }
          const values=new FormData(form);
          const grant={id:existing?.id||info.systemId||crypto.randomUUID(),label,
            listIds:values.getAll('listIds'),bookIds:values.getAll('bookIds'),
            capture:f.capture.checked,search:f.search.checked,entryId:f.entryId.value};
          if(grant.listIds.length){
            Object.assign(grant,{add:f.add.checked,edit:f.edit.checked});
            if(grant.add&&grant.listIds.length>1&&f.defaultListId.value)grant.defaultListId=f.defaultListId.value;
          }
          if(grant.bookIds.length)Object.assign(grant,{log:f.log.checked,requestsListId:f.requestsListId.value,muted:f.muted.checked});
          if(grant.entryId)grant.filingBookId=f.filingBookId?.value||'';
          if(!grant.listIds.length&&!grant.bookIds.length&&!grant.entryId&&!grant.search&&!grant.capture){
            notify(existing?'Keep at least one permission or disconnect this client.':'Choose at least one permission.');return;
          }
          void work(async()=>{
            const latest=accessState(await read());
            if(JSON.stringify(state.connections)!==JSON.stringify(latest.connections))return show();
            const connections=existing?latest.connections.map(g=>g.id===id?grant:g):[...latest.connections,grant];
            const shared=new Set(connections.flatMap(bookIds));
            const heads=Object.fromEntries(Object.entries(latest.heads||{}).filter(([key])=>shared.has(key)));
            // Snapshot the old destination before replacing a legacy grant.
            const receipts=latest.receipts.map(r=>{
              if(!existing||r.connectionId!==id||r.bookId)return r;
              const bookId=r.tool==='log_update'?existing.bookId:r.tool==='add_entry_to_book'?existing.filingBookId:null;
              return bookId?{...r,bookId}:r;
            });
            await save({...latest,enabled:true,connections,heads,receipts});
            await show();
          },form);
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
