import {emoticons} from './emoticons.js';
import {calendarDayItems} from './activity.js';
import {dateOf,shiftDay,shiftMonth,validDay} from './model.js';
import {escape,fmt,formatClock,icon,longDate,now,weekDayFormat} from './ui.js';

export function calendarRange({mode,date},weekStart){
  const month=mode==='month';
  const firstOfMonth=date.slice(0,7)+'-01';
  const first=weekStart(month?firstOfMonth:date);
  const last=shiftDay(month?weekStart(shiftDay(shiftMonth(firstOfMonth,1),-1)):first,6);
  return {first,last,month};
}

const calendarSteps={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7};
export function calendarKey(event,weekStart,select,page){
  const cell=event.target.closest('#calendar .date-cell');
  if(!cell||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey)return false;
  const {key}=event;
  if(key==='PageUp'||key==='PageDown'){
    event.preventDefault();
    page(key==='PageUp'?-1:1);
    return true;
  }
  const date=cell.dataset.id;
  let next;
  if(Object.hasOwn(calendarSteps,key))next=shiftDay(date,calendarSteps[key]);
  else if(key==='Home'||key==='End')next=shiftDay(weekStart(date),key==='Home'?0:6);
  if(!validDay(next))return false;
  event.preventDefault();
  select(next);
  return true;
}

export function focusDate(grid,dock){
  const cell=grid.querySelector('.date-cell.chosen');
  if(!cell)return;
  cell.focus({preventScroll:true});
  cell.scrollIntoView({block:'nearest'});
  // On short screens keep both the selected date and preview within reach.
  const heading=grid.querySelector('.selected-agenda .calendar-agenda-heading');
  if(!dock?.offsetHeight||!heading)return;
  const bottom=dock.getBoundingClientRect().top;
  const delta=heading.getBoundingClientRect().bottom+40-bottom;
  const room=cell.getBoundingClientRect().top;
  if(delta>0&&room>0)window.scrollBy(0,Math.min(delta,room));
}

export function weekLabel(start){
  const end=shiftDay(start,6);
  const format=new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',year:'numeric'});
  return format.formatRange?.(dateOf(start),dateOf(end))??(format.format(dateOf(start))+' – '+format.format(dateOf(end)));
}

const weekday=day=>weekDayFormat.format(dateOf(day));
const count=(n,word,plural=word+'s')=>n+' '+(n===1?word:plural);

function agendaLines(day,{open,done,entries,entry,forecasts},color,week,selected){
  // The selected agenda exposes individual records. Each other day is a single date picker.
  function line(style,body,action='open-day',id=day,drag=''){
    const tag=selected?'button':'span';
    const target=selected?' data-action="'+action+'" data-id="'+escape(id)+'"':'';
    return '<'+tag+' class="calendar-line '+style+'"'+target+drag+'>'+body+'</'+tag+'>';
  }
  const visible=selected?5:2;
  const rows=open.slice(0,visible);
  const deadlines=rows.filter(({record})=>record.due===day);
  const sharedDeadline=deadlines.length>1;
  const ordered=sharedDeadline?[...deadlines,...rows.filter(({record})=>record.due!==day)]:rows;
  const lines=ordered.map(({record,clock})=>{
    const drag=week&&record.planned===day?' draggable="true" data-calendar-plan="'+escape(record.id)+'"':'';
    const due=record.due===day;
    const plan=record.planned===day?record.plannedTime:'';
    const times=[];
    if(plan&&(!due||plan!==record.dueTime))times.push(formatClock(day,plan));
    if(!plan&&clock&&(!due||!record.dueTime))times.push('Reminder '+formatClock(day,clock));
    if(due&&record.dueTime)times.push('Due '+formatClock(day,record.dueTime));
    else if(due&&!sharedDeadline)times.push('Due');
    const body='<span class="calendar-text">'+escape(emoticons(record.title))+'</span>'+
      (times.length?'<span class="calendar-clock">'+times.map(escape).join('<br>')+'</span>':'');
    const style='task-line '+color(record);
    if(!selected)return line(style,'<span class="date-task-dot" aria-hidden="true"></span>'+body,'task',record.id,drag);
    return '<span class="calendar-task-preview"><button type="button" class="check" data-action="complete" data-id="'+escape(record.id)+
      '" aria-label="Complete '+escape(emoticons(record.title))+'"><span aria-hidden="true"></span></button>'+
      line(style,body+icon('chevron-right'),'task',record.id,drag)+'</span>';
  });
  if(sharedDeadline){
    if(rows.length>deadlines.length)lines.splice(deadlines.length,0,'<span class="calendar-section">Also planned</span>');
    lines.unshift('<span class="calendar-section">Due</span>');
  }
  if(open.length>visible)lines.push(line('calendar-extra','+'+count(open.length-visible,'more task')));
  if(done)lines.push(line('calendar-secondary',icon('circle-check')+done+' completed','open-day','completed'));
  if(entries){
    const label=entry?.title||count(entries,'journal entry','journal entries');
    const text=icon('notebook-pen')+'<span class="calendar-text">'+escape(emoticons(label))+'</span>';
    if(entry?.title){
      lines.push(line('journal-line',text,'journal-view-entry',entry.id));
      if(entries>1)lines.push(line('calendar-extra','+'+count(entries-1,'more entry','more entries'),'open-day','journal'));
    }else lines.push(line('journal-line',text,'open-day','journal'));
  }
  if(selected&&forecasts.length){
    const first=forecasts[0],remaining=forecasts.length-1;
    // Week already names every series and its days below the agenda.
    const text=week?count(forecasts.length,'repeat preview'):(first.tentative?'Estimated repeat · ':'Repeat preview · ')+first.title;
    lines.push(line('calendar-secondary',icon('calendar-clock')+
      '<span class="calendar-text">'+escape(emoticons(text))+'</span>'+(!week&&remaining?'+'+remaining:''),'open-day','repeats'));
  }
  return '<span class="calendar-lines">'+lines.join('')+'</span>';
}

function selectedAgenda(day,heading,content,color,week,layer){
  const hasItems=content.open.length||content.done||content.entries||content.forecasts.length;
  const empty=layer==='journal'?'No journal entries':layer==='tasks'?'No tasks':'No tasks or journal entries';
  return '<section class="calendar-agenda selected-agenda" data-id="'+day+'" aria-labelledby="selected-day">'+
    '<div class="calendar-agenda-heading"><h2 id="selected-day">'+heading+'</h2>'+
    '<button class="quiet" data-action="open-day">Open day'+icon('chevron-right')+'</button></div>'+
    (hasItems?agendaLines(day,content,color,week,true):'<p class="calendar-empty">'+empty+'</p>')+'</section>';
}

function dateSummary({open,done,entries,forecasts},color,month){
  // Keep the compact grid legible at seven columns. The selected date gets full lines below.
  const first=open[0]?.record;
  return '<span class="month-signals" aria-hidden="true">'+
    (first?'<span class="month-task-count '+color(first)+'">'+(open.length>99?'99+':open.length)+'</span>':
      done?'<span class="day-done">✓</span>':forecasts.length?icon('calendar-clock'):'')+
    (entries?icon('book-open'):'')+'</span>'+
    (month&&first?'<span class="month-title">'+escape(emoticons(first.title))+'</span>':'');
}

function repeatSummary(series,limit){
  if(!series.size)return '';
  return '<section class="week-repeats"><h2>Repeat previews</h2>'+Array.from(series).slice(0,limit).map(([id,{title,days,tentative}])=>{
    const consecutive=shiftDay(days[0],days.length-1)===days.at(-1);
    const label=days.length===7?'Every day':consecutive&&days.length>2?weekday(days[0])+' – '+weekday(days.at(-1)):days.map(weekday).join(', ');
    return '<button data-action="repeat-preview" data-id="'+escape(id)+'" data-days="'+days.join(' ')+'">'+icon('calendar-clock')+
      '<span class="calendar-text">'+escape(emoticons(title))+'</span><span class="calendar-clock">'+(tentative?'Estimated · ':'')+escape(emoticons(label))+'</span></button>';
  }).join('')+(series.size>limit?'<button data-action="more">Show more repeat previews</button>':'')+'</section>';
}

export function calendarGrid({first,last,month},selected,cells,forecast,{entryCount,previewEntry,color,limit,layer}){
  const today=now(),buttons=[],series=new Map();
  let detail='',otherDays='';
  for(let day=first;day<=last;day=shiftDay(day,1)){
    const chosen=day===selected,current=day===today,outside=month&&day.slice(0,7)!==selected.slice(0,7);
    const items=calendarDayItems(day,cells.get(day),[]);
    const open=items.filter(item=>!item.record.completed),done=items.length-open.length;
    const entries=entryCount(day), forecasts=forecast.get(day)||[];
    // Only predictions are grouped. A scheduled occurrence stays on its actual date.
    if(!month)for(const {id,title,tentative} of forecasts){
      if(!series.has(id))series.set(id,{title,tentative,days:[]});
      series.get(id).days.push(day);
    }
    const content={open,done,entries,forecasts,entry:entries&&(!month||chosen)?previewEntry(day):null};
    const label=[current?'Today':'',longDate(day),open.length?count(open.length,'task'):'',
      ...open.slice(0,2).map(item=>item.record.title),done?done+' completed':'',
      entries?count(entries,'journal entry','journal entries'):'',content.entry?.title,
      forecasts.length?count(forecasts.length,'repeat preview'):''].filter(Boolean).join(', ');
    buttons.push('<button class="date-cell'+(month?' month-cell':'')+(outside?' outside':'')+(chosen?' chosen':'')+(current?' current':'')+
      '" aria-label="'+escape(emoticons(label))+'" aria-pressed="'+chosen+'"'+(current?' aria-current="date"':'')+
      ' tabindex="'+(chosen?0:-1)+'" data-action="date" data-id="'+day+'"><span class="calendar-date">'+
      (month?'':'<span class="week-label">'+(current?'Today':escape(weekday(day)))+'</span>')+
      '<span class="date-number">'+dateOf(day).getDate()+'</span></span>'+
      dateSummary(content,color,month)+'</button>');
    if(chosen||(!month&&(items.length||entries))){
      const heading=(current?'Today · ':'')+escape(fmt(day,{weekday:'long',month:'short',day:'numeric'}));
      if(chosen)detail=selectedAgenda(day,heading,content,color,!month,layer);
      else otherDays+='<button class="calendar-agenda" data-action="date" data-id="'+day+'">'+
        '<span class="calendar-agenda-heading">'+heading+'</span>'+agendaLines(day,content,color,true,false)+'</button>';
    }
  }
  if(otherDays)detail+='<section class="week-others"><h2>Other days this week</h2>'+otherDays+'</section>';
  return (month?'<div class="month-weekdays">'+Array.from({length:7},(_,i)=>'<span>'+escape(weekday(shiftDay(first,i)))+'</span>').join('')+'</div>':'')+
    '<div class="calendar-grid '+(month?'month-grid':'week-strip')+'" role="group" aria-label="Choose a date">'+buttons.join('')+'</div>'+detail+repeatSummary(series,limit);
}
