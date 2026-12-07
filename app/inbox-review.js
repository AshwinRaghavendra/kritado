import {$,escape,formError,now} from './ui.js';
import {scopedActive} from './agenda.js';
import {undoTaskChange} from './model.js';

export function reviewInbox({data,commit,work,dialog,sheetHeader}){
  const eligible=t=>t&&scopedActive(t)&&!t.listId;
  const queue=[...data.task.values()].filter(eligible).sort((a,b)=>a.created-b.created||a.id.localeCompare(b.id)).map(t=>t.id);
  let index=0,last=null;
  function show(){
    while(index<queue.length&&!eligible(data.task.get(queue[index])))index++;
    const task=data.task.get(queue[index]);
    const lists=[...data.list.values()].filter(l=>!l.deleted).sort((a,b)=>a.name.localeCompare(b.name));
    const choices=lists.map(l=>'<option value="'+escape(l.id)+'">'+escape(l.name)+'</option>').join('');
    dialog(sheetHeader('Review Inbox',task?(index+1)+' of '+queue.length:'Inbox')+
      '<section id="inbox-review">'+(task?'<h3>'+escape(task.title)+'</h3>'+
        (task.notes?'<p class="hint">'+escape(task.notes.slice(0,240))+'</p>':'')+
        (lists.length?'<label>Move to list<select id="review-list"><option value="">Choose a list</option>'+choices+'</select></label>':'')+
        '<div class="settings-controls">'+(lists.length?'<button class="outline" data-review="file">File task</button>':'')+
        '<button class="outline" data-review="today">'+(task.dailySelection===now()?'Keep in Today':'Pick for Today')+'</button>'+
        '<button class="quiet" data-review="later">Leave for later</button></div>':'<p>No more tasks to review.</p>')+formError()+
        '<footer class="form-actions">'+(last?'<button class="quiet" data-review="undo">Undo last decision</button>':'')+
        '<button class="primary" data-action="close">'+(task?'Stop review':'Done')+'</button></footer></section>','sheet-title');
    $('inbox-review').onclick=e=>{
      const action=e.target.closest('[data-review]')?.dataset.review;
      if(!action)return;
      void work(async()=>{
        if(action==='undo'&&last){
          if(last.after){
            const restored=undoTaskChange(last.before,last.after,data.task.get(last.before.id));
            if(!restored)throw Error('This task changed. Reopen it to review the latest version.');
            await commit([{kind:'task',value:restored}]);
          }
          index=last.index;last=null;
        }else if(task){
          const before=data.task.get(task.id);
          if(!eligible(before)){index++;show();return;}
          let after=null;
          if(action==='file'){
            const list=data.list.get($('review-list').value);
            if(!list||list.deleted)throw Error('Choose an existing list.');
            after={...before,listId:list.id,section:'',rank:0,parentId:''};
          }else if(action==='today'&&before.dailySelection!==now())after={...before,dailySelection:now()};
          if(after)await commit([{kind:'task',value:after}]);
          last={index,before,after};index++;
        }
        show();
      });
    };
  }
  show();
}
