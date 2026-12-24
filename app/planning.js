import {completionDay} from './record-time.js';
import {repeatForecast,shiftDay} from './model.js';
import {tasksForDay} from './agenda.js';
import {creationDay} from './activity.js';

// Count scheduled occurrences through the review date. Completion-based
// repeats have no later obligation until their current task is completed.
export function habitProgress(rows,first,through){
  const habits=new Map(), scheduled=[], active=new Map();
  if(first>through)return habits;
  for(const t of rows){
    if(!t.habit||t.deleted||t.skipped)continue;
    const id=t.series||t.id, schedule=t.occurrenceSchedule||t;
    const completed=t.completed?completionDay(t):'';
    const date=schedule.due||schedule.planned||schedule.reminder?.slice(0,10)||t.seed||completed||creationDay(t);
    if(!habits.has(id))habits.set(id,{name:t.title,dates:new Set(),done:new Set()});
    const habit=habits.get(id);
    if(!t.completed){
      habit.name=t.title;
      if(t.repeat!=='none'&&t.repeatFrom!=='completion'&&!t.repeatPaused){
        scheduled.push({...t,seed:t.seed||date});
        active.set(t.id,habit);
      }
    }
    if(date<first||date>through)continue;
    habit.dates.add(date);
    if(completed&&completed<=through)habit.done.add(date);
  }
  for(const [date,previews] of repeatForecast(scheduled,first,through,first)){
    for(const t of previews)active.get(t.id).dates.add(date);
  }
  for(const [id,habit] of habits)if(!habit.dates.size)habits.delete(id);
  return habits;
}

const byDeadline = (a,b) => a.due.localeCompare(b.due) ||
  (a.dueTime||'24:00').localeCompare(b.dueTime||'24:00') || a.id.localeCompare(b.id);
const oldest = (a,b) => a.created-b.created || a.id.localeCompare(b.id);

export function overview(rows, today, weekStart) {
  const open=[], picks=[], deadlines=[], important=[], inbox=[], completed=[];
  const horizon=shiftDay(today,7);
  for(const task of rows) {
    if(task.deleted||task.skipped) continue;
    if(task.completed) {
      const day=completionDay(task);
      if(day>=weekStart&&day<=today) completed.push(task);
      continue;
    }
    open.push(task);
    if(task.dailySelection===today) picks.push(task);
    if(task.due&&task.due<=horizon) deadlines.push(task);
    if(task.priority&&!task.due&&!task.planned) important.push(task);
    if(!task.listId) inbox.push(task);
  }
  deadlines.sort(byDeadline);
  picks.sort(oldest);
  important.sort(oldest);
  inbox.sort(oldest);
  completed.sort((a,b)=>b.completed-a.completed);
  return {open,picks,deadlines,important,inbox,completed};
}

// A brief is a projection of the selected date, never an additional record.
// Use Today’s disjoint groups even when opening the brief from Calendar.
export function dailyBrief(facts,day,{today,minute,carry,home,journal}) {
  const current=day===today;
  const groups=tasksForDay(home==='journal'?[]:facts.open,day,{
    today:current,time:minute,carryPlans:carry!=='hide'
  });
  const {overdue,due,checkBacks,missed,picks,planned,reminders}=groups;
  // Calendar normally files a day's picks before deadlines. A brief gives
  // each deadline a single row regardless of where the user opened it.
  const plans=[...picks,...planned,...reminders];
  const attention=current?[...overdue,...due,...checkBacks,...missed]:
    [...due,...plans.filter(t=>t.due===day)].sort(byDeadline);
  const scheduled=current?plans:plans.filter(t=>t.due!==day);
  const open=[...attention,...scheduled];
  const included=new Set(open.map(t=>t.id));
  const upcoming=current&&home!=='journal'?facts.deadlines.filter(t=>t.due>day&&!included.has(t.id)):[];
  const completed=home==='journal'?[]:facts.completed.filter(t=>completionDay(t)===day);
  const estimated=open.filter(t=>t.duration>0);
  const personal=e=>!e.deleted&&!e.bookOnly;
  // Use the day index directly. Opening a new blank editor must not count as writing.
  const entries=home==='tasks'?[]:journal.entries(day).filter(e=>personal(e)&&journal.records.has(e.id)).reverse();
  const memories=home!=='journal'?[]:journal.search('','',day,3,e=>
    personal(e)&&e.day<day&&e.day.slice(5)===day.slice(5));
  return {day,current,home,minute,open,attention,scheduled,upcoming,completed,entries,memories,
    missed:missed.length,unknown:open.length-estimated.length,
    minutes:estimated.reduce((sum,t)=>sum+t.duration,0),
    focus:completed.reduce((sum,t)=>sum+(t.focusMinutes||0),0)};
}

export const eligibleToday=(t,today)=>t.dailySelection!==today&&t.dismissedDay!==today&&(!t.planned||t.planned<today);

export function suggestedForToday(t,today,horizon,carry){
  return eligibleToday(t,today)&&Boolean((t.due&&t.due<=horizon)||(!t.due&&!t.planned)||(t.planned&&carry!=='hide'));
}

export function suggestions(facts,today,carry) {
  const chosen=[], seen=new Set();
  const eligible=t=>!seen.has(t.id)&&eligibleToday(t,today);
  const add=(task,reason)=>{
    if(task){chosen.push({task,reason});seen.add(task.id);}
  };
  const due=facts.deadlines.filter(eligible);
  add(due.find(t=>t.due===today)||due[0],'deadline');
  add(facts.important.find(eligible),'important');
  if(carry!=='hide'){
    const missed=facts.open.filter(t=>eligible(t)&&t.planned&&t.planned<today);
    missed.sort((a,b)=>b.planned.localeCompare(a.planned)||oldest(a,b));
    add(missed[0],'unfinished');
  }
  return chosen;
}

export function undatedChoices(tasks,today) {
  const rows=tasks.filter(t=>!t.due&&!t.planned&&eligibleToday(t,today)).sort(oldest);
  const mixed=[];
  for(let lo=0,hi=rows.length-1;lo<=hi;lo++,hi--){
    mixed.push(rows[lo]);
    if(lo!==hi)mixed.push(rows[hi]);
  }
  return mixed;
}
