import {escape,icon,formatClock} from './ui.js';
import {displayText} from './journal-format.js';
import {localPlan,calendarIndex,showDate} from './model.js';
import {completionDay} from './record-time.js';
import {isOverdue,listSummary,scopedActive} from './agenda.js';

// Views share one projection of the saved task rows. Changing timezone can move
// imported appointments to another date even when the workspace didn't change.
export function createAgendaSource(data) {
  let snapshot;
  return revision=>{
    const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
    if(!snapshot||snapshot.revision!==revision||snapshot.zone!==zone){
      const all=Array.from(data.task.values(),localPlan);
      let calendar;
      snapshot={revision,zone,all,summary:listSummary(all,data.list),
        get calendar(){return calendar??=calendarIndex(all,true);}
      };
    }
    return snapshot;
  };
}

function orderControl(t,index,count,sections){
  if(count<2&&!sections)return '';
  const id=escape(t.id);
  return '<details class="action-disclosure order" data-order="'+id+'"><summary aria-label="Move '+escape(t.title)+'" title="Move task">'+
    icon('ellipsis')+'</summary><div class="action-items">'+
    (count>1?'<button data-action="order-up" data-id="'+id+'"'+(index===0?' disabled':'')+'>Move up</button>'+
      '<button data-action="order-down" data-id="'+id+'"'+(index===count-1?' disabled':'')+'>Move down</button>':'')+
    (sections?'<button data-action="order-section" data-id="'+id+'">Move to section…</button>':'')+'</div></details>';
}
export const repeatLabels={none:'Never',daily:'Daily',weekdays:'Weekdays',weekly:'Weekly',monthly:'Monthly',yearly:'Yearly'};
export function frequencyLabel(frequency,interval,paused){
  const unit={daily:'days',weekdays:'weekdays',weekly:'weeks',monthly:'months',yearly:'years'}[frequency];
  const text=unit&&interval>1?'Every '+interval+' '+unit:repeatLabels[frequency];
  return paused?'Paused · '+text:text;
}

export function moreRows(label,next){
  return next?'<button class="quiet more" data-action="more" data-next-task="'+escape(next.id)+
    '" aria-label="Show more · '+escape(label)+'">Show more</button>':'';
}

// Preserve an open move menu, focused row and scroll position on unrelated updates.
const markup=new WeakMap();
export function updateRows(host,html){
  if(markup.get(host)===html&&!host.querySelector('.finishing'))return;
  host.innerHTML=html;
  markup.set(host,html);
}

export function taskRows({state,data,tree,expandedSteps,childLimits,grouped,today,todayFilter,time,listColor,listDot,isWindows}){
  const childrenByParent=new Map(), histories=new Map();
  let agendaChildren;
  function indexChildren(tasks,shown){
    for(const task of tasks){
      if(!task.parentId||task.deleted||task.skipped)continue;
      if(!childrenByParent.has(task.parentId))childrenByParent.set(task.parentId,[]);
      childrenByParent.get(task.parentId).push(task);
    }
    agendaChildren=new Set(shown.map(task=>task.id));
  }

  function row(t, context='', children=[], inTree=false, move='') {
    const inlineChild=context==='subtask';
    const parentAttribute=inlineChild?' data-inline-parent="'+escape(t.parentId)+'"':'';
    const list=data.list.get(t.listId);
    const meta=[];
    if(list&&state.scope!==t.listId&&!(context==='agenda'&&grouped)) meta.push('<span class="task-list">'+listDot(listColor(t.listId))+escape(list.name)+'</span>');
    const todayRow=context==='agenda'&&state.scope==='all'&&state.date===today&&state.mode==='day';
    const late=isOverdue(t,today,time);
    const groupedDue=todayRow&&!grouped&&t.due===state.date&&!late;
    if(groupedDue&&t.dueTime)meta.push('<span>Due '+escape(formatClock(t.due,t.dueTime))+'</span>');
    if(t.due&&!t.completed&&!groupedDue) meta.push('<span class="'+(late?'late':'')+'">'+(late?'Overdue · ':'Due ')+escape(showDate(t.due)+(t.dueTime?' · '+formatClock(t.due,t.dueTime):''))+'</span>');
    const showPlan=t.planned&&(context!=='agenda'||t.planned!==state.date);
    if(!t.completed&&(showPlan||t.plannedTime)){
      const day=showPlan?(context==='agenda'&&t.planned<state.date?'Missed plan · ':'Plan ')+showDate(t.planned):'';
      const time=t.plannedTime?formatClock(t.planned,t.plannedTime,t.duration):t.duration?t.duration+' min':'';
      meta.push('<span>'+escape([day,time].filter(Boolean).join(' · '))+'</span>');
    }
    else if(t.duration&&!t.completed) meta.push('<span>'+t.duration+' min</span>');
    if(t.checkBack&&scopedActive(t))meta.push('<span>Waiting for reply · Check back '+escape(showDate(t.checkBack))+'</span>');
    if(t.habit&&!t.completed) meta.push('<span>Habit</span>');
    if(t.dailySelection&&t.dailySelection===today&&scopedActive(t)&&(context!=='agenda'||grouped||t.due&&t.due<=today))
      meta.push('<span class="today-pick">In Today</span>');
    if(!inlineChild&&t.parentId&&data.task.has(t.parentId)) meta.push('<span>Subtask of '+escape(data.task.get(t.parentId).title)+'</span>');
    if(t.steps.length&&!scopedActive(t)) meta.push('<span>'+t.steps.filter(s=>s.done).length+'/'+t.steps.length+(t.steps.length===1?' step':' steps')+'</span>');
    if(t.repeat!=='none')meta.push('<span class="task-frequency"><span aria-hidden="true">↻</span> '+escape(frequencyLabel(t.repeat,t.interval,t.repeatPaused))+'</span>');
    if(t.skipped) meta.push('<span>Skipped</span>');
    if(t.completed) meta.push('<span>Done '+escape(showDate(completionDay(t)))+'</span>');
    if(t.tags.length&&!todayRow) meta.push('<span>'+escape(t.tags.slice(0,2).map(tag=>'#'+tag).join(' '))+'</span>');
    const active=scopedActive(t), showDetails=active&&(!inlineChild||inTree)&&context!=='search'&&(t.steps.length||children.length);
    const planning=active&&context==='agenda';
    const expanded=showDetails&&expandedSteps.has(t.id);
    // In Today, a subtask may already own a row under a different deadline or list.
    const nested=expanded&&!inTree&&agendaChildren?
      children.filter(child=>todayFilter==='all'&&!agendaChildren.has(child.id)):children;
    const detailCount=t.steps.length+children.length;
    const doneCount=t.steps.filter(step=>step.done).length+children.filter(child=>child.completed).length;
    const detailKind=children.length?(t.steps.length?'steps and subtasks':children.length===1?'subtask':'subtasks'):t.steps.length===1?'step':'steps';
    return '<article class="task-row '+(t.completed?'completed':'')+(context==='manual'?' manual':'')+(inlineChild?' inline-subtask':'')+'"'+
      (planning?' data-plan-row="'+escape(t.id)+'"':'')+'>'+
      '<button class="check" data-action="'+(t.deleted?'restore':t.skipped?'task':'complete')+'" data-id="'+escape(t.id)+'" aria-label="'+
      escape((t.deleted?'Restore ':t.skipped?'Open skipped task ':t.completed?'Reopen ':'Complete ')+t.title)+'"'+parentAttribute+'><span aria-hidden="true">'+
      (t.deleted?icon('undo-2'):t.completed?icon('check'):'')+'</span></button>'+
      '<button class="task-body" data-action="task" data-id="'+escape(t.id)+'"'+parentAttribute+
      (t.repeat!=='none'?' aria-keyshortcuts="Shift+Enter"':'')+' title="Open task details'+(move?' · Hold to drag':'')+(t.repeat!=='none'?' · Shift+Enter for repeat details':'')+'">'+
      '<span class="sr-only">Open task details for </span><span class="task-title">'+escape(displayText(t.title))+(showDetails?icon('chevron-right'):'')+'</span>'+
      (meta.length?'<span class="task-meta">'+meta.join('')+'</span>':'')+'</button>'+
      (showDetails?'<button class="quiet step-toggle" data-action="expand-steps" data-id="'+escape(t.id)+'" aria-expanded="'+Boolean(expanded)+
        '" aria-label="'+escape((expanded?'Hide ':'Show ')+detailKind+' for '+t.title+', '+doneCount+' of '+detailCount+' done')+'">'+
        '<span>'+doneCount+'/'+detailCount+' '+detailKind+icon('chevron-down')+'</span></button>':'')+
      move+(planning?'<button class="icon plan-handle" data-action="plan-task" data-id="'+escape(t.id)+'"'+
        (isWindows?' draggable="true"':'')+' aria-label="Plan '+escape(t.title)+'" title="Plan task">'+icon('calendar-clock')+'</button>':'')+
      (!inlineChild&&!t.deleted?'<button class="icon star '+(t.priority?'starred':'')+'" data-action="star" data-id="'+escape(t.id)+'" aria-label="'+
      (t.priority?'Remove importance from ':'Mark important · ')+escape(t.title)+'" aria-pressed="'+t.priority+'">'+icon('star')+'</button>':'')+'</article>'+
      (expanded?'<div class="agenda-steps" role="group" aria-label="'+escape(detailKind+' for '+t.title)+'">'+t.steps.map((step,i)=>
        '<button class="quiet agenda-step" data-action="toggle-step" data-id="'+escape(t.id)+':'+i+'" aria-pressed="'+step.done+
        '"><span class="agenda-step-mark" aria-hidden="true">'+icon(step.done?'check':'circle')+'</span>'+escape(displayText(step.text))+'</button>').join('')+
        (inTree?'':nested.slice(0,20).map(child=>row(child,'subtask')).join(''))+
        (!inTree&&children.length>Math.min(nested.length,20)?'<button class="quiet" data-action="task" data-id="'+escape(t.id)+'">See all '+children.length+' subtasks</button>':'')+
        '</div>':'');
  }

  function treeRows(root,context,index,count){
    const html=[], pending=[{task:root,depth:0}];
    const move=context?orderControl(root,index,count,data.list.get(root.listId)?.sections?.length):'';
    while(pending.length){
      const next=pending.pop();
      if(typeof next==='string'){html.push(next);continue;}
      const {task,depth}=next, children=tree.children.get(task.id)||[];
      const item=row(task,depth?'subtask':context,children,true,depth?'':move);
      html.push(depth?'<div class="task-depth depth-'+Math.min(3,depth)+'">'+item+'</div>':item);
      if(!expandedSteps.has(task.id)||!children.length)continue;
      const limit=childLimits.get(task.id)||20;
      if(children.length>limit)pending.push('<button class="quiet" data-action="more-subtasks" data-id="'+escape(task.id)+
        '" data-next-task="'+escape(children[limit].id)+'" aria-label="Show more subtasks of '+escape(task.title)+'">Show more subtasks ('+(children.length-limit)+')</button>');
      for(let i=Math.min(limit,children.length)-1;i>=0;i--)pending.push({task:children[i],depth:depth+1});
    }
    return move?'<div data-move-task="'+escape(root.id)+'">'+html.join('')+'</div>':html.join('');
  }

  function section(label,rows,empty,accent='',context='',color='',count=rows.length,sectionId) {
    const slice=rows.slice(0,state.limit);
    const destination=sectionId===undefined?'':' data-task-section="'+escape(sectionId)+'"';
    return '<div class="agenda-group"'+destination+'><div class="group-head">'+listDot(color)+'<h3>'+escape(label)+'</h3>'+
      (count?'<span class="group-count '+accent+'">'+count+'</span>':'')+
      (sectionId?'<button class="quiet manage-section" data-action="manage-section" data-id="'+escape(sectionId)+'" aria-label="Manage section · '+escape(label)+'">Manage section</button>':'')+'</div>'+
      (rows.length?slice.map((t,i)=>tree?treeRows(t,context,i,rows.length):row(t,context,childrenByParent.get(t.id))).join(''):'<p class="group-empty">'+escape(empty)+'</p>')+
      moreRows(label,rows[slice.length])+'</div>';
  }

  function history(label,rows){
    if(!rows.length)return '';
    if(rows.length<=3)return section(label,rows,'');
    const key=[state.scope,state.listSection?.id??'*',state.date,label].join('/');
    histories.set(key,()=>rows.slice(0,state.limit).map(t=>tree?treeRows(t,''):row(t)).join('')+moreRows(label,rows[state.limit]));
    return '<details class="agenda-history" data-history="'+escape(key)+'"><summary>'+
      escape(label)+' <span class="group-count">'+rows.length+'</span></summary><div></div></details>';
  }

  // Keep closed history out of the DOM until requested. Reopening the same group
  // uses the latest rows, including updates that arrived while it was closed.
  function mount(host,html){
    const expanded=new Set([...host.querySelectorAll('details[data-history][open]')].map(el=>el.dataset.history));
    const focused=document.activeElement.closest('summary')?.parentElement.dataset.history;
    updateRows(host,html);
    for(const details of host.querySelectorAll('details[data-history]')){
      const key=details.dataset.history;
      details.open=expanded.has(key);
      details.ontoggle=()=>{
        if(details.isConnected)updateRows(details.lastElementChild,details.open?histories.get(key)():'');
      };
      details.ontoggle();
      if(focused===key)details.firstElementChild.focus({preventScroll:true});
    }
  }
  return {row,section,history,indexChildren,mount};
}

// When a check moves the row into another group, keep focus close to the
// original position. Prefer the next task in this group, then the previous one.
export function taskFocusTarget(control,root,tasks){
  const {action,id,nextTask}=control.dataset;
  if(nextTask)return ()=>root.querySelector('.task-body[data-id="'+CSS.escape(nextTask)+'"]');
  if(action!=='complete'||!id||!tasks.has(id))return;
  const completed=Boolean(control.closest('.completed'));
  if(completed===Boolean(tasks.get(id).completed))return;
  const group=control.closest('.agenda-group,.stream-group,.agenda-history,.selected-agenda')||root;
  const buttons=[...group.querySelectorAll('[data-action=complete]')];
  const index=buttons.indexOf(control);
  const neighbor=buttons[index+1]||buttons[index-1];
  if(neighbor)return ()=>root.querySelector('[data-action=complete][data-id="'+CSS.escape(neighbor.dataset.id)+'"]');
}
