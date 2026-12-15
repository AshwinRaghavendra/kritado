import {$,escape,icon,now,formatClock} from './ui.js';
import {showDate,localPlan} from './model.js';
import {completionDay} from './record-time.js';
import {fitsTime,sortTasks} from './agenda.js';
import {overview,suggestions,undatedChoices} from './planning.js';
function taskRow(task,reason='',actions=false){
  const id=escape(task.id);
  const meta=[reason,task.duration>0?task.duration+' min':''].filter(Boolean).join(' · ');
  return '<div class="planning-row"><button type="button" class="planning-title" data-action="task" data-id="'+id+'">'+
    escape(task.title)+'</button>'+(meta?'<small>'+escape(meta)+'</small>':'')+
    (actions?'<div class="planning-actions"><button type="button" class="outline" data-action="planner-pick" data-id="'+id+'">'+icon('plus')+'Pick for Today</button>'+
      '<button type="button" class="quiet" data-action="planner-dismiss" data-id="'+id+'">Not today</button></div>':'')+'</div>';
}
function dueLabel(task,today){
  const date=task.due===today?'Due today':(task.due<today?'Overdue since ':'Due ')+showDate(task.due);
  return date+(task.dueTime?' · '+formatClock(task.due,task.dueTime):'');
}
function progress(facts,today,daySelection){
  // Use the same disjoint groups as Today, regardless of the active count or time filter.
  const {open,day}=daySelection(facts.open,today);
  const done=facts.completed.filter(task=>completionDay(task)===today).length, total=open.length+done;
  const estimated=open.filter(task=>task.duration>0);
  const mins=estimated.reduce((sum,t)=>sum+t.duration,0), remaining=open.length-estimated.length;
  const duration=[mins>=60?Math.floor(mins/60)+'h':'',mins%60?mins%60+'m':''].filter(Boolean).join(' ');
  const summary=[duration&&duration+' estimated',remaining?remaining+' without estimates':'',
    day.missed.length?day.missed.length+(day.missed.length===1?' missed plan':' missed plans'):''].filter(Boolean);
  return (total?'<div class="agenda-completion"><span>'+done+' of '+total+' done</span>'+
    '<progress max="'+total+'" value="'+done+'" aria-label="Tasks completed today"></progress></div>':
    '<span>No tasks for today</span>')+(summary.length?'<small>'+summary.join(' · ')+'</small>':'');
}
export function createPlanningPanel({tasks,lists,calendarWeekStart,preferences,dialog,sheetHeader,daySelection}){
  let undo=null;
  const limits=new Map();
  const expanded=new Set();
  const active=()=>$('sheet').open&&!!$('planning-facts');
  function rowsHtml(key,rows,renderRow){
    const limit=limits.get(key)||10;
    return rows.slice(0,limit).map(renderRow).join('')+
      (rows.length>limit?'<button class="quiet" type="button" data-more="'+key+'">Show more</button>':'');
  }
  function group(key,label,rows,renderRow){
    if(!rows.length)return '';
    return '<details class="planning-group" data-group="'+key+'"'+(expanded.has(key)?' open':'')+'><summary>'+
      escape(label)+' <span>'+rows.length+'</span></summary>'+rowsHtml(key,rows,renderRow)+'</details>';
  }
  function filters(){
    const scope=$('planning-scope').value;
    return {listId:scope==='all'?'':scope,minutes:$('planning-minutes').valueAsNumber||0,includeUnknown:$('planning-unknown').checked};
  }
  function refresh(){
    if(!active())return;
    const {listId,minutes,includeUnknown}=filters(), today=now();
    const all=tasks().filter(t=>!listId||(listId==='inbox'?!t.listId:t.listId===listId)).map(localPlan);
    const facts=overview(all,today,calendarWeekStart(today));
    $('planning-progress').innerHTML=progress(facts,today,daySelection);
    $('planning-unknown').parentElement.hidden=!minutes;
    const target=$('planning-facts');
    for(const element of target.querySelectorAll('details')) {
      if(element.open)expanded.add(element.dataset.group);else expanded.delete(element.dataset.group);
    }
    if(!$('planning-minutes').validity.valid){
      target.innerHTML='<p class="hint">Enter 1 to 1,440 whole minutes or leave the field blank.</p>';
      return;
    }
    if(minutes){
      const matches=facts.open.filter(t=>fitsTime(t,minutes,includeUnknown)&&t.dismissedDay!==today).sort(sortTasks);
      target.innerHTML='<h3 tabindex="-1">'+matches.length+(matches.length===1?' matching task':' matching tasks')+'</h3>'+
        rowsHtml('matches',matches,t=>{
          const picked=t.dailySelection===today;
          const meta=[picked?'Picked for today':'',t.due?dueLabel(t,today):'',t.planned?'Planned '+showDate(t.planned):'',
            t.duration?'':'No estimate'].filter(Boolean);
          return taskRow(t,meta.join(' · '),!picked);
        })+'<button type="button" class="quiet" data-action="all-suggestions">Open in Search</button>';
      return;
    }
    const choices=suggestions(facts,today,preferences().carry);
    const reasons={deadline:t=>dueLabel(t,today),important:()=>'Starred · no scheduled date',unfinished:t=>'Unfinished plan from '+showDate(t.planned)};
    const backlog=undatedChoices(facts.open,today).filter(t=>!choices.some(c=>c.task.id===t.id));
    const conflict=facts.deadlines.find(t=>t.planned&&t.planned>t.due);
    target.innerHTML=(conflict?'<p class="hint">'+escape('“'+conflict.title+'” is due '+showDate(conflict.due)+' and planned for '+showDate(conflict.planned)+'.')+'</p>':'')+
      (choices.length?choices.map(({task,reason})=>taskRow(task,reasons[reason](task),true)).join(''):
        '<p class="hint">No more suggestions for today.</p>')+
      group('undated','Browse undated work',backlog,t=>taskRow(t,'',true))+
      group('picks','Today’s picks',facts.picks,t=>taskRow(t))+
      group('deadlines','Overdue and next 7 days',facts.deadlines,t=>taskRow(t,dueLabel(t,today)))+
      group('completed','Completed this week',facts.completed,t=>taskRow(t))+
      '<button type="button" class="quiet" data-action="all-suggestions">Find more tasks</button>';
  }
  function feedback(message,undoAction=null){
    if(!active())return;
    undo=undoAction;
    $('planning-status').textContent=message+' ';
    if(undo){const b=document.createElement('button');b.type='button';b.className='quiet';b.dataset.action='planner-undo';b.textContent='Undo';$('planning-status').append(b);}
  }
  function open(scope){
    undo=null;limits.clear();expanded.clear();
    const options=[['all','All lists'],['inbox','Inbox'],...lists().map(l=>[l.id,l.name])];
    dialog(sheetHeader('Plan today',showDate(now()))+
      '<div class="planning-panel"><div class="planning-summary"><div id="planning-progress"></div>'+
      '<button type="button" class="quiet" data-action="focus">'+(preferences().focus?'View timer':'Focus')+'</button></div>'+
      '<div class="form-grid"><label>List<select id="planning-scope">'+options.map(([id,name])=>
        '<option value="'+escape(id)+'"'+(id===scope?' selected':'')+'>'+escape(name)+'</option>').join('')+'</select></label>'+
      '<label>Minutes available<input type="number" id="planning-minutes" min="1" max="1440" placeholder="Any"></label></div>'+
      '<label class="check-label" hidden><input type="checkbox" id="planning-unknown"> Include tasks without estimates</label>'+
      '<div id="planning-status" role="status"></div><div id="planning-facts"></div></div>');
    refresh();
    $('planning-scope').onchange=$('planning-unknown').onchange=$('planning-minutes').oninput=()=>{limits.clear();refresh();};
    $('planning-facts').onclick=e=>{
      const more=e.target.closest('[data-more]');
      if(more){
        const key=more.dataset.more,limit=limits.get(key)||10;
        limits.set(key,limit+25);refresh();
        const group=$('planning-facts').querySelector('[data-group="'+key+'"]')||$('planning-facts');
        group.querySelectorAll('.planning-title')[limit]?.focus();
      }
    };
  }
  return {open,refresh,feedback,filters,async undo(){const action=undo;undo=null;if(active()&&action)await action();}};
}
