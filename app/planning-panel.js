import {$,escape,icon,now} from './ui.js';
import {showDate} from './model.js';
import {overview,suggestions,undatedChoices} from './planning.js';
function taskRow(task,reason='',actions=false){
  const id=escape(task.id);
  return '<div class="planning-row"><button type="button" class="planning-title" data-action="task" data-id="'+id+'">'+
    escape(task.title)+'</button>'+(reason?'<small>'+escape(reason)+'</small>':'')+
    (actions?'<div class="planning-actions"><button type="button" class="outline" data-action="planner-pick" data-id="'+id+'">'+icon('plus')+'Pick for Today</button>'+
      '<button type="button" class="quiet" data-action="planner-dismiss" data-id="'+id+'">Not today</button></div>':'')+'</div>';
}
function dueLabel(task,today){
  const date=task.due===today?'Due today':(task.due<today?'Overdue since ':'Due ')+showDate(task.due);
  return date+(task.dueTime?' · '+task.dueTime:'');
}
export function createPlanningPanel({tasks,lists,calendarWeekStart,preferences,dialog,sheetHeader}){
  let mode,scope,facts,undo=null;
  const limits=new Map();
  const expanded=new Set();
  const active=()=>$('sheet').open&&!!$('planning-facts');
  function group(key,label,rows,renderRow){
    if(!rows.length)return '';
    const limit=limits.get(key)||10;
    return '<details class="planning-group" data-group="'+key+'"'+(expanded.has(key)?' open':'')+'><summary>'+
      escape(label)+' <span>'+rows.length+'</span></summary>'+rows.slice(0,limit).map(renderRow).join('')+
      (rows.length>limit?'<button class="quiet" type="button" data-more="'+key+'">Show more</button>':'')+'</details>';
  }
  function refresh(){
    if(!active())return;
    const today=now(),all=tasks().filter(t=>scope==='all'||(scope==='inbox'?!t.listId:t.listId===scope));
    facts=overview(all,today,calendarWeekStart(today));
    const target=$('planning-facts');
    for(const element of target.querySelectorAll('details')) {
      if(element.open)expanded.add(element.dataset.group);else expanded.delete(element.dataset.group);
    }
    if(mode==='overview'){
      const conflict=facts.deadlines.find(t=>t.planned&&t.planned>t.due);
      const urgent=facts.deadlines.filter(t=>t.due<=today).length;
      let lead=urgent?urgent+' '+(urgent===1?'deadline needs':'deadlines need')+' attention today.':
        facts.picks.length?'You have '+facts.picks.length+' '+(facts.picks.length===1?'pick':'picks')+' for today.':
        facts.open.length?'You have room to choose your next task.':'No open tasks here.';
      if(conflict)lead='“'+conflict.title+'” is due '+showDate(conflict.due)+' and planned for '+showDate(conflict.planned)+'.';
      target.innerHTML='<p class="planning-lead">'+escape(lead)+'</p>'+
        group('picks','Today’s picks',facts.picks,t=>taskRow(t))+
        group('deadlines','Overdue and due in the next 7 days',facts.deadlines,t=>taskRow(t,dueLabel(t,today)))+
        group('important','Important and unscheduled',facts.important,t=>taskRow(t))+
        group('inbox','In the Inbox',facts.inbox,t=>taskRow(t))+
        group('completed','Completed this week',facts.completed,t=>taskRow(t))+
        '<button class="outline" type="button" data-switch-plan>Choose tasks for Today</button>';
    }else{
      const choices=suggestions(facts,today,preferences().carry);
      const reasons={deadline:t=>dueLabel(t,today),important:()=>'Starred · no scheduled date',unfinished:t=>'Unfinished plan from '+showDate(t.planned)};
      const backlog=undatedChoices(facts.open,today).filter(t=>!choices.some(c=>c.task.id===t.id));
      target.innerHTML=(choices.length?choices.map(({task,reason})=>taskRow(task,reasons[reason](task),true)).join(''):
        '<p class="planning-lead">No deadline, starred task, or missed plan to suggest.</p>')+
        group('undated','Browse undated work',backlog,t=>taskRow(t,'',true))+
        '<button type="button" class="quiet" data-action="all-suggestions">Open full suggestions search</button>';
    }
  }
  function feedback(message,undoAction=null){
    if(!active())return;
    undo=undoAction;
    $('planning-status').textContent=message+' ';
    if(undo){const b=document.createElement('button');b.type='button';b.className='quiet';b.dataset.action='planner-undo';b.textContent='Undo';$('planning-status').append(b);}
  }
  function open(which,initial){
    mode=which;scope=initial;undo=null;limits.clear();expanded.clear();
    const options=[['all','All lists'],['inbox','Inbox'],...lists().map(l=>[l.id,l.name])];
    dialog(sheetHeader(mode==='overview'?'Overview':'Suggestions',showDate(now()))+
      '<div class="planning-panel"><label>List<select id="planning-scope">'+options.map(([id,name])=>
        '<option value="'+escape(id)+'"'+(id===scope?' selected':'')+'>'+escape(name)+'</option>').join('')+'</select></label>'+
      '<div id="planning-status" role="status"></div><div id="planning-facts"></div></div>');
    refresh();
    $('planning-scope').onchange=e=>open(mode,e.target.value);
    $('planning-facts').onclick=e=>{
      const more=e.target.closest('[data-more]');
      if(more){const key=more.dataset.more;limits.set(key,(limits.get(key)||10)+25);refresh();$('planning-facts').querySelector('[data-group="'+key+'"] summary')?.focus();}
      if(e.target.closest('[data-switch-plan]'))open('suggestions',scope);
    };
  }
  return {open,refresh,feedback,async undo(){const action=undo;undo=null;if(active()&&action)await action();}};
}
