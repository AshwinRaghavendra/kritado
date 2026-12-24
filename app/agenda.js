export const scopedActive = task => !task.deleted && !task.completed && !task.skipped;

export function deadlineOrder(a,b) {
  return (a.due||'z').localeCompare(b.due||'z') || (a.dueTime||'').localeCompare(b.dueTime||'') ||
    a.title.localeCompare(b.title) || a.id.localeCompare(b.id);
}

// Today assigns one row to each task. Its filters can overlap (a pick may also be due).
export function selectDay(rows,date,options={},filter='all') {
  const day=tasksForDay(rows,date,options);
  // Calendar puts picks before deadlines. Export follows that same order.
  const order=options.today?dayOrder:['picks','due','planned','reminders','checkBacks'];
  const open=order.flatMap(reason=>day[reason]);
  const {overdue,due}=day;
  const groups={overdue,due:[...overdue.filter(t=>t.due===date),...due],picks:open.filter(t=>t.dailySelection===date)};
  return {day,open,groups,matching:groups[filter]||open};
}

export function listOrder(sort,today){
  if(sort==='manual')return manualSort;
  if(sort==='title')return nameSort;
  if(sort==='created')return (a,b)=>b.created-a.created||a.id.localeCompare(b.id);
  if(sort==='today')return (a,b)=>Number(b.dailySelection===today)-Number(a.dailySelection===today)||sortTasks(a,b);
  if(sort==='due')return deadlineOrder;
  return sortTasks;
}
export const manualSort = (a,b) => (a.rank || Number.MAX_SAFE_INTEGER) - (b.rank || Number.MAX_SAFE_INTEGER) || a.created - b.created || a.id.localeCompare(b.id);
export const nameSort = (a,b) => a.title.localeCompare(b.title);

export function orderedList(rows,list,today) {
  const groups=new Map([['',0],...(list?.sections||[]).map((s,i)=>[s.id,i+1])]);
  const order=listOrder(list?.sort,today);
  const {parents,children}=listHierarchy(rows);
  const roots=rows.filter(t=>!parents.has(t.id)).sort((a,b)=>Number(!!a.completed)-Number(!!b.completed)||
    (a.completed&&b.completed?b.completed-a.completed:0)||(groups.get(a.section)||0)-(groups.get(b.section)||0)||order(a,b));
  const ordered=[],pending=roots.reverse();
  while(pending.length){
    const row=pending.pop();ordered.push(row);
    for(const child of (children.get(row.id)||[]).sort(order).reverse())pending.push(child);
  }
  return {ordered,parents};
}
// Keep the grouped Today screen and its exported selection in the same order.
export function byListOrder(rows,lists) {
  const positions=new Map(lists.map((list,index)=>[list.id,index]));
  return rows.sort((a,b)=>(positions.get(a.listId)??-1)-(positions.get(b.listId)??-1));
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
  let noDate=0, waiting=0;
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
      if(task.checkBack)waiting++;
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
  return {counts,noDate,waiting,sections,membership,hierarchy};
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
