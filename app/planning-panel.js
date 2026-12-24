import {$,escape,icon,now,formatClock} from './ui.js';
import {showDate,localPlan} from './model.js';
import {recordClock} from './record-time.js';
import {fitsTime,sortTasks,isOverdue} from './agenda.js';
import {chapterTitle} from './books.js';
import {journalKind} from './journal.js';
import {overview,suggestions,undatedChoices,dailyBrief} from './planning.js';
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
function workload(brief){
  const {minutes,unknown,missed,focus}=brief;
  const duration=[minutes>=60?Math.floor(minutes/60)+'h':'',minutes%60?minutes%60+'m':''].filter(Boolean).join(' ');
  return [duration&&duration+' estimated',unknown?unknown+' without estimates':'',
    missed?missed+(missed===1?' missed plan':' missed plans'):'',
    focus?focus+(focus===1?' focus minute':' focus minutes')+' on completed tasks':''].filter(Boolean).join(' · ');
}

function progress(brief){
  const done=brief.completed.length,total=brief.open.length+done;
  const summary=workload(brief);
  return (total?'<div class="agenda-completion"><span>'+done+' of '+total+' done</span>'+
    '<progress max="'+total+'" value="'+done+'" aria-label="Tasks completed"></progress></div>':
    '<span>'+(brief.current?'No tasks for today':'No tasks for this day')+'</span>')+
    (summary?'<small>'+escape(summary)+'</small>':'');
}

function briefSections(brief,calendar=false){
  const {day,current,minute,attention,scheduled,completed,upcoming,entries,memories}=brief;
  const clock=(date,time)=>time?formatClock(date,time):'';
  function attentionLabel(task){
    if(current&&isOverdue(task,day,minute))return 'Overdue · '+(task.due===day?clock(day,task.dueTime):showDate(task.due));
    if(task.due===day)return clock(day,task.dueTime)||(current?'Due today':'Due');
    if(current&&task.checkBack&&task.checkBack<=day)return 'Waiting for reply';
    return 'Missed · '+showDate(task.planned);
  }
  function scheduleLabel(task){
    if(task.due&&task.due>day)return 'Due '+showDate(task.due);
    if(task.dailySelection===day)return 'Picked';
    if(task.planned===day)return clock(day,task.plannedTime);
    return 'Reminder';
  }
  const done={key:'completed',title:'Completed',rows:completed};
  const coming={key:'upcoming',title:'Coming up',rows:upcoming,meta:t=>showDate(t.due)};
  const entryTitle=e=>e.title||(brief.journalPreviews?chapterTitle(e):journalKind(e));
  // Calendar already lists open plans with their rescheduling actions.
  const outsidePlans=rows=>calendar?rows.filter(t=>t.planned!==day):rows;
  const sections=[
    {key:'attention',title:current?'Needs attention':'Due',rows:outsidePlans(attention),meta:attentionLabel},
    {key:'scheduled',title:current?'On your list':'Scheduled',rows:outsidePlans(scheduled),meta:scheduleLabel},
    ...(current&&minute<'18:00'?[coming,done]:[done,coming]),
    {key:'entries',title:'From your journal',rows:entries,entryTitle,meta:e=>e.created?recordClock(e):''},
    {key:'memories',title:'On this day',rows:memories,entryTitle,meta:e=>e.day.slice(0,4)}
  ];
  return sections.filter(section=>section.rows.length);
}
const previewCount=3;
const titleOf=(section,item)=>section.entryTitle?section.entryTitle(item):item.title;

function sectionHtml(section,day,limit){
  const {key,title,rows,meta,entryTitle}=section;
  const buttons=rows.slice(0,limit).map(row=>{
    const note=meta?.(row);
    return '<button type="button" class="brief-row" data-action="'+(entryTitle?'brief-entry':'task')+'" data-id="'+escape(row.id)+'">'+
      '<span>'+escape(titleOf(section,row))+'</span>'+(note?'<small>'+escape(note)+'</small>':'')+'</button>';
  });
  return '<section data-brief-group="'+key+'"><h3>'+title+' <span>'+rows.length+'</span></h3>'+buttons.join('')+
    (rows.length>limit?'<button type="button" class="brief-more" data-action="brief-more" data-id="'+escape(day)+'">Show more<span class="sr-only"> · '+title+'</span></button>':'')+'</section>';
}

// Expansion changes the screen only. A saved entry must stand on its own.
function snapshot(brief,calendar){
  const done=brief.completed.length, total=brief.open.length+done;
  const parts=total?[done+' of '+total+' done',workload(brief)]:[];
  for(const section of briefSections(brief,calendar)){
    const {title,rows,meta}=section;
    const lines=rows.map(row=>{
      const note=meta?.(row);
      return '• '+titleOf(section,row).replace(/\s+/g,' ').trim()+(note?' · '+note:'');
    });
    parts.push([title,...lines].join('\n'));
  }
  return parts.filter(Boolean).join('\n\n');
}

export function createPlanningPanel({tasks,lists,calendarWeekStart,preferences,dialog,sheetHeader,journal,projects=()=>false,listReminder=()=>''}){
  let undo=null;
  const limits=new Map();
  const expanded=new Set();
  const active=()=>$('sheet').open&&!!$('planning-facts');
  function brief(day,scope='all',layer){
    const {home:workspace,carry,journalPreviews}=preferences();
    const home=workspace==='both'&&['journal','tasks'].includes(layer)?layer:workspace;
    const rows=home==='journal'?[]:tasks().filter(t=>scope==='all'||(scope==='inbox'?!t.listId:t.listId===scope)).map(localPlan);
    const facts=overview(rows,day,calendarWeekStart(day));
    return {...dailyBrief(facts,day,{today:now(),minute:new Date().toTimeString().slice(0,5),carry,home,journal}),facts,journalPreviews,scope};
  }
  const briefText=(day,scope,layer,calendar=false)=>snapshot(brief(day,scope,layer),calendar);
  function content(report,calendar){
    const {home,day,entries}=report;
    const sections=briefSections(report,calendar);
    const canSave=home!=='tasks'&&(sections.length||report.open.length);
    const reflect=entries.some(e=>e.type==='daily')?'Open reflection':'Write a reflection';
    return (calendar&&home!=='journal'?'<div class="planning-summary"><div>'+progress(report)+'</div></div>':'')+
      listReminder(report)+
      '<div class="brief-sections" data-brief-home="'+escape(home)+'">'+sections.map(s=>sectionHtml(s,day,limits.get(day+s.key)||previewCount)).join('')+'</div>'+
      (home==='journal'&&!sections.length?'<p class="hint">No journal entries yet.</p>':'')+
      (!calendar&&home!=='tasks'&&projects()?'<button type="button" class="quiet" data-action="brief-projects" aria-expanded="false">Project updates</button><div class="brief-projects" hidden></div>':'')+
      (home!=='tasks'&&(!calendar||canSave)?'<div class="brief-actions">'+
        (!calendar?'<button type="button" data-action="brief-reflect" data-id="'+escape(day)+'">'+reflect+'</button>':'')+
        (canSave?'<button type="button" data-action="brief-save" data-layer="'+escape(home)+'" data-id="'+escape(day)+'">Create journal entry from brief</button>'+
          '<button type="button" class="quiet" data-action="brief-preview" data-layer="'+escape(home)+'" data-id="'+escape(day)+'" aria-expanded="false">Preview entry</button>'+
          '<div class="brief-preview" hidden></div>':'')+'</div>':'');
  }
  function briefHtml(day,scope,layer){return content(brief(day,scope,layer),true);}
  function more(day,button){
    const section=button.closest('[data-brief-group]'),key=section.dataset.briefGroup;
    const calendar=!button.closest('#brief-content');
    const report=brief(day,calendar?'all':filters().listId||'all',section.parentElement.dataset.briefHome);
    const group=briefSections(report,calendar).find(s=>s.key===key);
    if(!group)return;
    const offset=section.querySelectorAll('.brief-row').length;
    limits.set(day+key,offset+20);
    const parent=section.parentElement;
    section.outerHTML=sectionHtml(group,day,offset+20);
    parent.querySelectorAll('[data-brief-group="'+key+'"] .brief-row')[offset]?.focus();
  }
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
    if(!$('planning-scope'))return {listId:'',minutes:0,includeUnknown:false};
    const scope=$('planning-scope').value;
    return {listId:scope==='all'?'':scope,minutes:$('planning-minutes').valueAsNumber||0,includeUnknown:$('planning-unknown').checked};
  }
  function refresh(){
    if(!active())return;
    const {listId,minutes,includeUnknown}=filters(), today=now();
    const report=brief(today,listId||'all'),{facts}=report;
    const eyebrow=$('sheet').querySelector('.sheet-header .eyebrow');
    if(eyebrow)eyebrow.textContent=showDate(today);
    $('brief-content').innerHTML=content(report,false);
    if(!$('planning-scope'))return;
    const scopeName=listId?$('planning-scope').selectedOptions[0]?.textContent:'';
    $('planning-progress').innerHTML=(scopeName?'<small>Tasks · '+escape(scopeName)+'</small>':'')+progress(report);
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
  function open(scope,minutes=null){
    undo=null;limits.clear();expanded.clear();
    const showTasks=preferences().home!=='journal';
    const options=showTasks?[['all','All lists'],['inbox','Inbox'],...lists().map(l=>[l.id,l.name])]:[];
    dialog(sheetHeader('Daily brief',showDate(now()))+
      '<div class="planning-panel"><div class="planning-summary">'+
      (showTasks?'<div id="planning-progress"></div><button type="button" class="quiet" data-action="focus">'+(preferences().focus?'View timer':'Focus')+'</button>':'')+
      '<button type="button" class="quiet" data-action="activity">Activity</button></div>'+
      (showTasks?'<details id="planning-tools"'+(minutes===null?'':' open')+'><summary>Plan the rest of your day</summary>'+
      '<p class="hint">Picking a task adds it to Today and keeps its original plan date.</p>'+
      '<div class="form-grid"><label>List<select id="planning-scope">'+options.map(([id,name])=>
        '<option value="'+escape(id)+'"'+(id===scope?' selected':'')+'>'+escape(name)+'</option>').join('')+'</select></label>'+
      '<label>Minutes available<input type="number" id="planning-minutes" min="1" max="1440" placeholder="Any" value="'+(minutes||'')+'"></label></div>'+
      '<label class="check-label" hidden><input type="checkbox" id="planning-unknown"> Include tasks without estimates</label>'+
      '<div id="planning-status" role="status"></div><div id="planning-facts"></div></details>':'<div id="planning-facts" hidden></div>')+
      '<div id="brief-content"></div></div>');
    refresh();
    if(!showTasks)return;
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
  return {open,refresh,feedback,filters,brief,briefHtml,briefText,more,async undo(){const action=undo;undo=null;if(active()&&action)await action();}};
}
