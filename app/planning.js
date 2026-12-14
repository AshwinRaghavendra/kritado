import {completionDay} from './record-time.js';
import {dayKey,shiftDay} from './model.js';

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
