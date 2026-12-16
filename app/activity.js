import {completionDay,completionTime,recordedAt} from './record-time.js';
import {calendarIndex,dayKey,shiftDay} from './model.js';

function localClock(timestamp){
  const date=new Date(timestamp);
  return String(date.getHours()).padStart(2,'0')+':'+String(date.getMinutes()).padStart(2,'0');
}

// Historical actions keep their recorded local day and clock when traveling.
export function calendarStream(day,tasks,entries){
  return calendarDayItems(day,calendarIndex(tasks,true).get(day),entries);
}

// Week and Month already have a shared date index. Use the same deduplication and clocks as Day.
export function calendarDayItems(day,cell,entries){
  const items=[];
  if(cell){
    const unique=new Set([...cell.plan,...cell.due,...cell.done,...(cell.reminders||[])]);
    for(const task of unique){
      const reminders=[task.reminder,...(task.extraReminders||[])].filter(value=>value?.slice(0,10)===day).sort();
      const clock=task.completed?completionTime(task).slice(11,16):(task.planned===day&&task.plannedTime)||
        (task.due===day&&task.dueTime)||reminders[0]?.slice(11,16)||'';
      items.push({kind:'task',record:task,clock});
    }
  }
  for(const entry of entries){
    let clock='';
    if(entry.created){
      clock=entry.createdZone?new Date(entry.created+entry.createdZone.offsetMinutes*60000).toISOString().slice(11,16):localClock(entry.created);
    }
    items.push({kind:'journal',record:entry,clock});
  }
  return items.sort((a,b)=>Number(a.kind==='journal')-Number(b.kind==='journal')||
    Number(!a.clock)-Number(!b.clock)||a.clock.localeCompare(b.clock)||
    (a.kind==='journal'?(a.record.created%60000)-(b.record.created%60000):0)||
    (a.record.title||'').localeCompare(b.record.title||'')||a.record.id.localeCompare(b.record.id));
}

// Legacy tasks lacked an offset. Keep their existing local-day fallback.
export function creationDay(task){
  return task.createdZone?recordedAt(task).slice(0,10):dayKey(new Date(task.created));
}

// The last 28 local calendar dates, including today. A task can be created
// and completed on different days. Journal totals use the writer's entry day.
export function activityDays(today,tasks,entries){
  const days=new Map();
  for(let i=-27;i<=0;i++)days.set(shiftDay(today,i),{created:[],completed:[],entries:[]});
  for(const task of tasks){
    if(task.deleted||task.skipped)continue;
    if(task.created)days.get(creationDay(task))?.created.push(task);
    if(task.completed)days.get(completionDay(task))?.completed.push(task);
  }
  for(const entry of entries){
    if(!entry.deleted)days.get(entry.day)?.entries.push(entry);
  }
  return days;
}
