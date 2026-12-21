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

// A subtask is displayed under its open parent, even if its own saved section
// differs. Follow the same tree for filtering and counts, including collapsed rows.
export function listSummary(rows,lists){
  const counts=new Map(), sections=new Map(), membership=new Map();
  let noDate=0;
  for(const list of lists.values()){
    if(list.sections?.length)sections.set(list.id,new Map([['',0],...list.sections.map(s=>[s.id,0])]));
  }
  const nested=[];
  function place(task,section){
    membership.set(task.id,section);
    if(!scopedActive(task))return;
    const group=sections.get(task.listId);
    group.set(section,group.get(section)+1);
  }
  for(const task of rows){
    if(scopedActive(task)){
      counts.set(task.listId,(counts.get(task.listId)||0)+1);
      if(!task.planned&&!task.due)noDate++;
    }
    if(sections.has(task.listId)&&!task.deleted)nested.push(task);
  }
  const hierarchy=nested.length?listHierarchy(nested):null;
  if(hierarchy){
    const {parents,children}=hierarchy;
    const pending=nested.filter(t=>!parents.has(t.id));
    while(pending.length){
      const task=pending.pop(), parent=parents.get(task.id);
      const own=sections.get(task.listId).has(task.section)?task.section:'';
      place(task,parent?membership.get(parent):own);
      for(const child of children.get(task.id)||[])pending.push(child);
    }
  }
  return {counts,noDate,sections,membership,hierarchy};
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

export function fitsTime(task,minutes,includeUnknown=false) {
  return !minutes||scopedActive(task)&&(task.duration>0?task.duration<=minutes:includeUnknown);
}

export function isOverdue(task,date,time) {
  return Boolean(task.due && (task.due<date || (task.due===date && task.dueTime && task.dueTime<time)));
}

// A task can match several groups. Actual Today gives deadlines the first row.
export const dayOrder=['overdue','due','picks','planned','reminders','checkBacks','missed'];
export function tasksForDay(rows,date,{today=false,time='',carryPlans=false}={}) {
  const groups={picks:[],planned:[],due:[],reminders:[],overdue:[],missed:[],checkBacks:[]};
  for(const task of rows){
    if(!scopedActive(task))continue;
    if(today&&isOverdue(task,date,time))groups.overdue.push(task);
    else if(today&&task.due===date)groups.due.push(task);
    else if(task.dailySelection===date)groups.picks.push(task);
    else if(task.planned===date)groups.planned.push(task);
    else if(task.due===date)groups.due.push(task);
    else if(task.reminder?.slice(0,10)===date||task.extraReminders?.some(time=>time.slice(0,10)===date))groups.reminders.push(task);
    else if(today&&task.checkBack&&task.checkBack<=date)groups.checkBacks.push(task);
    else if(today&&carryPlans&&task.planned&&task.planned<date)groups.missed.push(task);
  }
  for(const [key,rows] of Object.entries(groups)){
    const dated=today&&(key==='overdue'||key==='due');
    rows.sort(key==='planned'?planSort:dated?deadlineOrder:sortTasks);
  }
  return groups;
}
