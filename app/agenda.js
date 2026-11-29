export const scopedActive = task => !task.deleted && !task.completed && !task.skipped;

export function deadlineOrder(a,b) {
  return (a.due||'z').localeCompare(b.due||'z') || (a.dueTime||'').localeCompare(b.dueTime||'') ||
    a.title.localeCompare(b.title) || a.id.localeCompare(b.id);
}

// Build the tree from this list's rows. A closed, moved or missing parent cannot hide open work.
export function listHierarchy(rows) {
  const byId=new Map(rows.map(task=>[task.id,task])), parents=new Map(), children=new Map();
  for(const task of rows){
    const parent=byId.get(task.parentId);
    if(parent&&scopedActive(parent)&&!task.deleted&&!task.skipped&&parent.listId===task.listId)parents.set(task.id,parent.id);
  }
  const checked=new Set();
  for(const id of parents.keys()){
    if(checked.has(id))continue;
    const path=new Set();
    let current=id;
    while(parents.has(current)&&!checked.has(current)&&!path.has(current)){
      path.add(current);
      current=parents.get(current);
    }
    if(path.has(current))parents.delete(current);
    for(const visited of path)checked.add(visited);
  }
  for(const task of rows){
    const parent=parents.get(task.id);
    if(!parent)continue;
    if(!children.has(parent))children.set(parent,[]);
    children.get(parent).push(task);
  }
  return {parents,children};
}

export function repeatSeries(task){
  if(task.series)return task.series;
  return (task.repeat&&task.repeat!=='none')||task.nextId?task.id:'';
}
export function completedRepeats(rows,{list='*',series='',before=Infinity}={}) {
  return rows.filter(task=>!task.deleted&&!task.skipped&&task.completed>0&&task.completed<before&&
    (list==='*'||task.listId===list)&&repeatSeries(task)&&(!series||series===repeatSeries(task)));
}

export const sortTasks = (a,b) => Number(b.priority)-Number(a.priority) ||
  (a.due||'9999').localeCompare(b.due||'9999') || a.created-b.created;
const agendaRank = t => t.agendaOrderDay===t.planned&&t.agendaRank?t.agendaRank:Number.MAX_SAFE_INTEGER;
export const planSort = (a,b) => (a.plannedTime||'z').localeCompare(b.plannedTime||'z') ||
  (!a.plannedTime&&!b.plannedTime?agendaRank(a)-agendaRank(b):0) || sortTasks(a,b);

// A task can have several dates on the same day. The first matching group owns it.
export function tasksForDay(rows,date,{today=false,carryPlans=false}={}) {
  const groups={picks:[],planned:[],due:[],reminders:[],overdue:[],missed:[]};
  for(const task of rows){
    if(!scopedActive(task))continue;
    if(task.dailySelection===date)groups.picks.push(task);
    else if(task.planned===date)groups.planned.push(task);
    else if(task.due===date)groups.due.push(task);
    else if(task.reminder?.slice(0,10)===date||task.extraReminders?.some(time=>time.slice(0,10)===date))groups.reminders.push(task);
    else if(today&&task.due&&task.due<date)groups.overdue.push(task);
    else if(today&&carryPlans&&task.planned&&task.planned<date)groups.missed.push(task);
  }
  for(const [key,rows] of Object.entries(groups))rows.sort(key==='planned'?planSort:sortTasks);
  return groups;
}
