import {$,escape,formError} from './ui.js';
import {makeTask} from './model.js';
import {MAX_JOURNAL_TASKS} from './phase1.js';

export function followUpRecords(entry,items,lists){
  if(!entry||entry.deleted)throw Error('This entry is no longer available.');
  const linked=entry.taskIds||[];
  if(!items.length)throw Error('Choose at least one line.');
  if(items.length+linked.length>MAX_JOURNAL_TASKS)throw Error('An entry can link up to '+MAX_JOURNAL_TASKS+' tasks. Choose fewer lines.');
  const tasks=items.map(({title,listId})=>{
    title=title.trim();
    if(!title||title.length>500)throw Error('Each task needs a title of 1 to 500 characters.');
    if(listId&&(!lists.has(listId)||lists.get(listId).deleted))throw Error('Choose an existing list.');
    return makeTask(title,{listId});
  });
  return [...tasks.map(value=>({kind:'task',value})),{kind:'journal',value:{...entry,taskIds:[...linked,...tasks.map(t=>t.id)],updated:Date.now()}}];
}

export function reviewFollowUps(entry,selection,{data,options,defaultList,commit,work,dialog,sheetHeader,closeSheet,notify}){
  if(!entry||entry.deleted)return;
  const source=entry.body;
  dialog(sheetHeader('Create follow-ups',entry.title||entry.day)+'<form id="follow-up-lines">'+
    '<label>Action lines<textarea spellcheck="true" name="lines" rows="7" required maxlength="40000"></textarea></label>'+
    '<p class="hint">Keep one action per line. Edits here leave your journal text intact.</p>'+formError()+
    '<footer class="form-actions"><button class="primary">Review tasks</button></footer></form>','sheet-title');
  const lines=$('follow-up-lines');
  lines.elements.lines.value=selection||source;
  lines.onsubmit=e=>{
    e.preventDefault();e.stopPropagation();
    void work(async()=>{
      const titles=lines.elements.lines.value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
      if(!titles.length||titles.length>MAX_JOURNAL_TASKS)throw Error('Keep between 1 and '+MAX_JOURNAL_TASKS+' action lines.');
      const choices=options(defaultList);
      dialog(sheetHeader('Review follow-ups',entry.title||entry.day)+'<form id="follow-up-review">'+
        (entry.bookOnly?'<p class="hint">Task titles can appear on widgets and reminders. This chapter links to the tasks, but stays hidden from them.</p>':'')+
        titles.map((title,i)=>
        '<fieldset class="follow-up-row"><legend>Task '+(i+1)+'</legend><label class="check-label"><input type="checkbox" name="include" checked> Include</label>'+
        '<label>Title<input spellcheck="true" name="title" value="'+escape(title)+'"></label><label>List<select name="list">'+choices+'</select></label></fieldset>').join('')+
        formError()+'<footer class="form-actions"><button class="quiet" data-action="close" type="button">Cancel</button><button class="primary">Create linked tasks</button></footer></form>','sheet-title');
      const form=$('follow-up-review');
      form.onsubmit=event=>{
        event.preventDefault();event.stopPropagation();
        void work(async()=>{
          const current=data.journal.get(entry.id);
          if(!current||current.body!==source)throw Error('This entry changed. Reopen it and select the action lines again.');
          const items=[...form.querySelectorAll('fieldset')].filter(row=>row.elements.include.checked)
            .map(row=>({title:row.elements.title.value,listId:row.elements.list.value}));
          await commit(followUpRecords(current,items,data.list));
          closeSheet();notify(items.length===1?'Follow-up created':items.length+' follow-ups created');
        });
      };
    });
  };
}
