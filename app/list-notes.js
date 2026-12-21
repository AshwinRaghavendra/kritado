import {$,escape,formError,icon,fmt,now,composing} from './ui.js';
import {listExtras} from './phase1.js';
import {normalizeListColor} from './model.js';

const landscape='<svg class="list-pin-art" focusable="false" viewBox="0 0 275 122" fill="none" aria-hidden="true"><circle cx="161" cy="59" r="33" fill="var(--pin-sun)" opacity=".94"/><g stroke="currentColor" stroke-width=".8" opacity=".6"><path d="M92 31h35m-25 5h36m36 36h68M9 63h51m-31-5h40"/></g><path d="M0 88 Q19 79 36 80 C81 88 97 36 138 64 S206 94 275 42 V122H0Z" fill="currentColor" opacity=".14"/><path d="M0 111 C49 71 95 103 146 79 S191 55 222 65 Q241 71 275 50V123H0Z" fill="currentColor" opacity=".25"/><path d="M0 118 C33 101 77 90 123 93 S224 110 275 61V123H0Z" fill="currentColor" opacity=".3"/><path d="M70 110 C145 93 177 116 209 99S256 84 275 86V123H70Z" fill="currentColor" opacity=".31"/><g fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M84 38q5-2 9 3 3-6 9-7m-26 16q4-1 6 2 2-5 6-6m32-28q5 0 7 4 3-6 8-6"/></g><g fill="currentColor"><path d="M221 122c-26-31-7-63 7-79-11 19-28 48-4 79ZM213 103c-17-5-26-17-27-28 15 4 26 14 27 28Zm-2-14c6-18 23-22 28-22-6 16-21 22-28 22Zm-1-14c-13-8-12-17-13-23 10 6 14 14 13 23Zm8-13c6-14 17-16 26-19-6 13-16 17-26 19Zm3 52c0-14 16-21 21-22-2 15-14 20-21 22Zm2-62c-5-15 6-24 11-29 1 11-3 20-11 29Z" opacity=".83"/></g></svg>';
const available=entry=>entry&&!entry.deleted&&!entry.bookOnly;
const stamp=entry=>fmt(entry.day,{month:'short',day:'numeric',year:'numeric'});
const matches=(pick,list,kind,id)=>pick?.listId===list.id&&pick.kind===kind&&pick.id===id;
const action=(name,label,id='',content=escape(label),extra='')=>
  '<button type="button" data-action="list-note-'+name+'" data-id="'+escape(id)+'" aria-label="'+escape(label)+'" '+extra+'>'+content+'</button>';
const editButton=(name,id,label)=>action(name,label,id,icon('square-pen'),'class="icon" title="'+escape(label)+'"');
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const id=()=>crypto.randomUUID();

// Reuse progress when a checklist is reordered, even with repeated lines.
export function routineSteps(text,previous=[]){
  const byText=new Map();
  for(const step of previous){
    if(!byText.has(step.text))byText.set(step.text,[]);
    byText.get(step.text).push(step.done);
  }
  return text.split(/\r?\n/).map(line=>line.trim()).filter(Boolean).map(text=>({text,done:byText.get(text)?.shift()??false}));
}

export function createListNotes({data,state,preferences,listsInOrder,put,commit,notify,dialog,sheetHeader,closeSheet,formActions,showTaskScope,excerpt}){
  const collapsed=new Set(),folded=new Set(),compactPins=new Set();
  let editing;
  function tint(){
    const root=document.documentElement;
    const choice=$('sheet').open&&$('list-form')?.querySelector('[name=color]:checked');
    const list=data.list.get(state.scope);
    if(!choice&&!list){root.style.removeProperty('--list-tint');delete root.dataset.tint;return;}
    const color=normalizeListColor(choice?.value||list?.color);
    root.style.setProperty('--list-tint','var(--list-'+(color==='indigo'?'blue':color)+',var(--accent))');
    root.dataset.tint=color;
  }
  function pinned(list){
    const entry=data.journal.get(list.pinnedEntry);
    return preferences().home==='both'&&available(entry)?entry:null;
  }
  function pinImpact(ids,restore=false){
    const entries=new Set(ids);
    const pinnedLists=[...data.list.values()].filter(l=>!l.deleted&&entries.has(l.pinnedEntry));
    if(!pinnedLists.length)return '';
    const brief=pinnedLists.some(l=>matches(preferences().briefPick,l,'pin',l.pinnedEntry));
    const names=pinnedLists.slice(0,3).map(l=>l.name).join(', ')+(pinnedLists.length>3?' and '+(pinnedLists.length-3)+' more':'');
    return (restore?'Restores':'Hides')+(pinnedLists.length===1?' the pin':' pins')+' on '+names+
      (brief?' and in Daily brief':'')+'.';
  }
  function pinHtml(list){
    const entry=pinned(list);
    if(!entry)return '';
    const previews=preferences().journalPreviews;
    const book=previews&&[...data.book.values()].find(b=>!b.deleted&&Object.hasOwn(b.entries||{},entry.id));
    const text=previews?excerpt(entry):'';
    const chosen=matches(preferences().briefPick,list,'pin',entry.id);
    const compact=text&&compactPins.has(list.id);
    return '<div class="list-pin'+(compact?' compact':'')+'"><button class="pin-open" data-action="journal-view-entry" data-id="'+escape(entry.id)+'">'+
      landscape+'<span class="pin-source">'+icon('pin')+escape(previews?(book?.name||'Journal')+' · '+stamp(entry):'Journal')+
      (chosen?' · Daily brief':'')+'</span><strong dir="auto">'+escape(previews?entry.title||'Journal entry':'Pinned journal entry')+'</strong>'+
      (text&&!compact?'<span dir="auto" class="pin-excerpt">'+escape(text)+'</span>':'')+'</button>'+
      editButton('pin',list.id,'Manage pinned entry')+
      (text?action('fold-pin',compact?'Show pinned excerpt':'Hide pinned excerpt',list.id,
        icon(compact?'chevron-down':'chevron-up'),'class="icon pin-fold" aria-expanded="'+!compact+'"'):'')+'</div>';
  }
  function header(list){
    if(!list)return '';
    const rows=list.guidance||[],open=!collapsed.has(list.id);
    return (list.purpose?'<p class="list-purpose" dir="auto">'+escape(list.purpose)+'</p>':'')+pinHtml(list)+
      (rows.length?'<section class="list-lines" aria-label="Keep in mind"><div class="note-row">'+
      action('fold','Keep in mind',list.id,icon(open?'chevron-down':'chevron-right')+'Keep in mind'+(open?'':' · '+rows.length),'aria-expanded="'+open+'"')+
      action('line','Add reminder line','',icon('plus'),'class="icon"')+'</div>'+
      (open?rows.map(line=>action('line','Edit reminder · '+line.text,line.id,'<span dir="auto">'+escape(line.text)+'</span>'+
        (matches(preferences().briefPick,list,'line',line.id)?'<small>'+icon('sun')+'Daily brief</small>':''),'class="note-line"')).join(''):'')+'</section>':'');
  }
  function checklists(list){
    return (list?.routines||[]).map(r=>{
      const done=r.steps.filter(s=>s.done).length,open=!folded.has(r.id);
      return '<section class="list-routine" aria-label="Reusable checklist"><div class="note-row">'+
        action('fold-routine',r.title,r.id,icon(open?'chevron-down':'chevron-right')+'<span dir="auto">'+escape(r.title)+'</span><small>'+done+' / '+r.steps.length+'</small>','aria-expanded="'+open+'"')+
        (done?action('reset','Reset checklist',r.id,'Reset','class="quiet"'):'')+editButton('routine',r.id,'Edit checklist')+'</div>'+
        (open?r.steps.map((step,i)=>action('step',step.text,r.id,'<span class="routine-check">'+(step.done?icon('check'):'')+'</span><span dir="auto">'+escape(step.text)+'</span>',
          'role="checkbox" aria-checked="'+step.done+'" data-step="'+i+'" class="routine-step"')).join(''):'')+'</section>';
    }).join('');
  }
  function brief({day,home,scope}){
    const pick=preferences().briefPick,list=data.list.get(pick?.listId);
    if(!pick||!list||list.deleted||day!==now()||pick.hiddenDay===day||home==='journal'||scope!=='all'&&scope!==list.id)return '';
    const entry=pick.kind==='pin'&&home==='both'&&list.pinnedEntry===pick.id&&pinned(list);
    const line=pick.kind==='line'&&list.guidance?.find(row=>row.id===pick.id);
    if(!entry&&!line)return '';
    const text=line?line.text:preferences().journalPreviews?entry.title||excerpt(entry)||'Journal entry':'Pinned journal entry';
    return '<aside class="brief-note">'+action('visit','Open list · '+list.name,list.id,'<small>'+icon('sun')+escape(list.name)+'</small><span dir="auto">'+escape(text)+'</span>')+
      action('skip','Not today',pick.id,'Not today','class="quiet"')+'</aside>';
  }
  function manage(list){
    dialog(sheetHeader('List notes & checklists',list.name)+'<div class="list-notes-menu">'+
      (preferences().home==='both'?action('pin',list.pinnedEntry?'Manage pinned entry':'Pin journal entry',list.id):'')+
      action('line','Add to Keep in mind')+action('routine','New reusable checklist')+'</div>');
  }
  function choice(list,kind,key){
    const current=preferences().briefPick,selected=matches(current,list,kind,key);
    return '<label class="check-label"><input type="checkbox" name="brief"'+(selected?' checked':'')+'> Show in Daily brief</label>'+
      '<p class="hint">'+(current&&!selected?'Replaces your current Daily brief pick.':'One item across all lists. You can skip it for a day.')+'</p>';
  }
  function form(title,list,field,row,body,focus,submit,remove='Remove'){
    editing={listId:list.id,field,row,pick:preferences().briefPick};
    dialog(sheetHeader(title,list.name)+'<form id="list-note-form" class="task-fields">'+body+formError()+
      (row?action('remove',remove,'',escape(remove),'class="quiet danger"'):'')+(submit?formActions(submit):'')+'</form>',focus);
  }
  function editLine(list,key){
    const row=list.guidance?.find(g=>g.id===key);
    form('Keep in mind',list,'guidance',row,'<label>Reminder<input spellcheck="true" name="line" required maxlength="300" id="note-line" value="'+escape(row?.text)+'"></label>'+
      '<p class="hint">Stays on this list without a due date, alert or checkbox.</p>'+choice(list,'line',key),'note-line',row?'Save':'Add');
  }
  function editRoutine(list,key){
    const row=list.routines?.find(r=>r.id===key);
    form(row?'Edit checklist':'New reusable checklist',list,'routines',row,
      '<label>Name<input spellcheck="true" name="title" id="routine-title" maxlength="100" required value="'+escape(row?.title)+'"></label>'+
      '<label>Items, one per line<textarea spellcheck="true" name="steps" rows="7" required>'+escape(row?.steps.map(s=>s.text).join('\n'))+'</textarea></label>'+
      '<p class="hint">Reset to reuse. Checks stay separate from task progress.</p>','routine-title',row?'Save checklist':'Create checklist');
  }
  function pin(list,entry){
    if(preferences().home!=='both')return;
    const current=pinned(list),selected=entry||current;
    const original=data.journal.get(list.pinnedEntry);
    const hidden=original?.bookOnly&&!original.deleted;
    const same=selected&&selected.id===list.pinnedEntry;
    form(list.pinnedEntry?'Pinned journal entry':'Pin journal entry',list,'pinnedEntry',list.pinnedEntry,
      (selected?'<p class="pin-choice"><strong>'+escape(selected.title||'Journal entry')+'</strong> · '+escape(stamp(selected))+'</p>'+
        '<input type="hidden" name="entry" value="'+escape(selected.id)+'">'+choice(list,'pin',selected.id):
        hidden?'<p class="hint">This pin is hidden while its entry is book only. Open the chapter and choose Entry options → Show in journal to restore it.</p>'+
          '<button type="button" class="quiet" data-action="journal-shelf">Open Books</button>':
          list.pinnedEntry?'<p class="hint">The original entry is unavailable.</p>':'')+
      (selected?action('picker','Choose another entry',list.id):pickerHtml())+
      '<p class="hint">Opens the saved original. Removing a pin keeps the entry in Journal.'+
      (!preferences().journalPreviews?' Journal previews are off.':'')+'</p>',
      selected?'sheet-title':'note-find',!selected?'':same?'Save':list.pinnedEntry?'Replace pin':'Pin entry','Unpin');
    if(!selected)filterEntries(list);
  }
  function pickerHtml(){
    return '<label>Find a journal entry<input spellcheck="false" autocorrect="off" autocapitalize="none" type="search" id="note-find" placeholder="Search by title or date"></label><div id="pin-entries" class="list-notes-menu"></div>';
  }
  function filterEntries(list){
    const entries=[...data.journal.values()].filter(available).sort((a,b)=>b.day.localeCompare(a.day)||b.created-a.created);
    const input=$('note-find');
    let limit=60;
    function filter(){
      const query=input.value.toLocaleLowerCase().trim();
      const results=entries.filter(e=>!query||(e.day+' '+(e.title||'')+' '+stamp(e)).toLocaleLowerCase().includes(query));
      $('pin-entries').innerHTML=results.slice(0,limit).map(e=>action('choose',(e.title||'Journal entry')+' · '+stamp(e),e.id,
        '<span>'+escape(e.title||'Journal entry')+'</span><small>'+escape(stamp(e))+'</small>','data-list="'+escape(list.id)+'"')).join('')+
        (!results.length?'<p class="hint">No matching journal entries. Books-only entries stay in Books.</p>':
          results.length>limit?'<button type="button" id="pin-more">Show more entries</button>':'');
      $('pin-more')?.addEventListener('click',()=>{
        const start=limit;limit+=60;filter();$('pin-entries').children[start]?.focus();
      });
    }
    input.addEventListener('input',()=>{limit=60;filter();});
    input.addEventListener('keydown',event=>{
      if(event.key==='Enter'&&!composing(event)){event.preventDefault();$('pin-entries').querySelector('button')?.focus();}
    });
    filter();
  }
  function chooseList(entry){
    const lists=listsInOrder().filter(l=>!l.deleted);
    dialog(sheetHeader('Pin to list',entry.title||stamp(entry))+'<div class="list-notes-menu">'+
      (lists.length?lists.map(list=>action('destination',list.name,list.id,'<span>'+escape(list.name)+'</span>'+
       (list.pinnedEntry?'<small>'+(list.pinnedEntry===entry.id?'Pinned here':'Replace pin')+'</small>':''),'data-entry="'+escape(entry.id)+'"')).join(''):
       '<p class="hint">Create a list in Tasks first.</p>')+'</div>');
  }
  function getList(key){
    const list=data.list.get(key);
    if(!list||list.deleted)throw Error('This list is no longer available.');
    return list;
  }
  function changes(list,field,value,pick){
    const copy={...list};
    if(value?.length)copy[field]=value;else delete copy[field];
    const records=[put('list',Object.assign(copy,listExtras(copy)))];
    const pref=preferences();
    if(!equal(pref.briefPick,pick)){
      if(pick)pref.briefPick=pick;else delete pref.briefPick;
      records.push(put('settings',pref));
    }
    return records;
  }
  async function update(list,field,value,pick,message){
    const before=preferences().briefPick;
    const records=changes(list,field,value,pick);
    await commit(records);
    if($('list-note-form')&&$('sheet').open)closeSheet(false);
    if(message)notify(message,async()=>{
      const current=getList(list.id),active=preferences().briefPick;
      if(!equal(current[field],records[0].value[field])||!equal(before,pick)&&!equal(pick,active))
        throw Error('This item changed again. Review the latest version.');
      await commit(changes(current,field,list[field],equal(before,pick)?active:before));
      notify('Change undone');
    });
  }
  async function save(form,remove=false){
    const {listId,field,row}=editing,list=getList(listId),values=new FormData(form);
    const isPin=field==='pinnedEntry',lines=field==='guidance';
    const rows=list[field]||[];
    const current=isPin?list[field]:row&&rows.find(item=>item.id===row.id);
    if(!equal(current,row)||field!=='routines'&&!equal(editing.pick,preferences().briefPick))
      throw Error('The list changed. Close this editor and try again.');
    const key=isPin?values.get('entry'):row?.id||id();
    let value,pick=preferences().briefPick;
    if(isPin){
      if(!remove&&(!available(data.journal.get(key))||preferences().home!=='both'))throw Error('Choose a visible journal entry.');
      value=remove?undefined:key;
    }else if(remove)value=rows.filter(item=>item.id!==key);
    else{
      const next=lines?{id:key,text:values.get('line').trim()}:
        {id:key,title:values.get('title').trim(),steps:routineSteps(values.get('steps'),row?.steps)};
      value=row?rows.map(item=>item.id===key?next:item):[...rows,next];
      if(lines)collapsed.delete(list.id);else folded.delete(key);
    }
    if(isPin||lines){
      const kind=isPin?'pin':'line',previous=isPin?row:key;
      if(!remove&&values.has('brief')){
        if(!matches(pick,list,kind,key))pick={listId,kind,id:key};
      }else if(matches(pick,list,kind,previous))pick=undefined;
    }
    await update(list,field,value,pick,remove?(isPin?'Entry unpinned':lines?'Reminder removed':'Checklist removed'):
      isPin?'Entry pinned':lines?'Reminder saved':'Checklist saved');
  }
  async function handle(button){
    const {action,id:key,entry,list:listId,step}=button.dataset;
    switch(action.slice('list-note-'.length)){
      case 'visit':getList(key);closeSheet(false);showTaskScope(key,null,true);return;
      case 'skip':{
        const pref=preferences();
        if(pref.briefPick?.id!==key)return;
        await commit([put('settings',{...pref,briefPick:{...pref.briefPick,hiddenDay:now()}})]);
        button.closest('.brief-note')?.remove();
        notify('Hidden until tomorrow');return;
      }
      case 'from-entry':if(available(data.journal.get(key))&&preferences().home==='both')chooseList(data.journal.get(key));return;
      case 'destination':if(available(data.journal.get(entry)))pin(getList(key),data.journal.get(entry));return;
      case 'choose':if(available(data.journal.get(key)))pin(getList(listId),data.journal.get(key));return;
      case 'picker':{
        const list=getList(key);
        dialog(sheetHeader('Choose an entry',list.name)+pickerHtml(),'note-find');
        filterEntries(list);return;
      }
      case 'pin':pin(getList(key));return;
      case 'remove':await save($('list-note-form'),true);return;
      case 'manage':manage(getList(state.scope));return;
      case 'line':editLine(getList(state.scope),key);return;
      case 'routine':editRoutine(getList(state.scope),key);return;
      case 'fold':case 'fold-pin':case 'fold-routine':{
        const store=action.endsWith('routine')?folded:action.endsWith('pin')?compactPins:collapsed;
        if(store.has(key))store.delete(key);else store.add(key);
        const list=getList(state.scope);
        const host=$(store===folded?'list-checklists':'list-header');
        host.innerHTML=store===folded?checklists(list):header(list);
        host.querySelector('[data-action="'+button.dataset.action+'"][data-id="'+CSS.escape(key)+'"]')?.focus({preventScroll:true});
        break;
      }
      case 'step':case 'reset':{
        const list=getList(state.scope),reset=step===undefined;
        const routines=list.routines.map(r=>r.id!==key?r:{...r,
          steps:r.steps.map((s,i)=>reset?{...s,done:false}:i===Number(step)?{...s,done:!s.done}:s)});
        await update(list,'routines',routines,preferences().briefPick,reset?'Checklist reset':'');
        break;
      }
    }
    const selector='[data-action="'+CSS.escape(action)+'"][data-id="'+CSS.escape(key)+'"]'+(step!==undefined?'[data-step="'+CSS.escape(step)+'"]':'');
    document.querySelector(selector)?.focus({preventScroll:true});
  }
  return {header,checklists,tint,handle,save,brief,pinImpact};
}
