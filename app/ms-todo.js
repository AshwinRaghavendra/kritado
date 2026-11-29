import {dayKey,validDay,makeTask,DEFAULT_LIST_COLOR} from './model.js';
import {listDetails,localMoment} from './phase1.js';
import {windowsZones} from './windows-zones.js';

const graph='https://graph.microsoft.com', listsPath='/v1.0/me/todo/lists';
const format='kritado-microsoft-todo-1', byteLimit=32*1024*1024, maxTasks=30000;
const alternativeFormat='ms-todo-alternative-1';
const encode=new TextEncoder();
function graphId(value){
  if(typeof value!=='string'||!/^[A-Za-z0-9_=~+-][A-Za-z0-9_.=~+-]{0,799}$/.test(value))
    throw Error('Microsoft To Do returned an invalid item ID.');
  return value;
}
export async function readMicrosoftTodos(read,progress=()=>{}){
  let totalBytes=0, requests=0, count=0;
  async function page(path,url){
    const target=new URL(url);
    const pathname=target.pathname.replace(/%3d/ig,'=').replace(/%2b/ig,'+');
    if(target.origin!==graph||target.username||target.password||target.hash||pathname!==path||url.length>12000)
      throw Error('Microsoft returned an unexpected page address.');
    if(++requests>64000)throw Error('This account exceeds the import request limit.');
    const response=await read(url);
    if(response.status!==200){
      const msg=response.status===401?'Sign in again to read your tasks.':response.status===429?'Microsoft is busy. Try again later.':'Microsoft could not read these tasks.';
      throw Object.assign(Error(msg+' (HTTP '+response.status+')'),{status:response.status});
    }
    totalBytes+=encode.encode(response.body).length;
    if(totalBytes>byteLimit)throw Error('This snapshot exceeds the 32 MB import limit.');
    const data=JSON.parse(response.body);
    if(!Array.isArray(data.value))throw Error('Microsoft returned an incomplete page.');
    return data;
  }
  async function pages(path,url){
    const items=[],seen=new Set();
    while(url){
      if(seen.has(url))throw Error('Microsoft returned a repeated page.');
      seen.add(url);const data=await page(path,url);
      for(const item of data.value){
        if(items.length>=maxTasks)throw Error('A collection exceeds the import limit.');
        items.push(item);
      }
      url=data['@odata.nextLink'];
    }
    return items;
  }
  const lists=await pages(listsPath,graph+listsPath+'?$top=100');
  if(lists.length>2000)throw Error('This account exceeds the 2,000-list limit.');
  for(const list of lists){
    const path=listsPath+'/'+graphId(list.id)+'/tasks';
    progress(list.displayName);
    try{list.tasks=await pages(path,graph+path+'?$top=25&$expand=checklistItems');}
    catch(error){
      if(error.status!==400&&error.status!==501)throw error;
      list.tasks=await pages(path,graph+path+'?$top=25');
    }
    count+=list.tasks.length;
    if(count>maxTasks)throw Error('This account exceeds the 30,000-task limit.');
    for(const task of list.tasks){
      const stepsPath=path+'/'+graphId(task.id)+'/checklistItems';
      const next=task['checklistItems@odata.nextLink'];
      if(!Array.isArray(task.checklistItems))task.checklistItems=await pages(stepsPath,graph+stepsPath);
      else if(next)task.checklistItems.push(...await pages(stepsPath,next));
      delete task['checklistItems@odata.nextLink'];
    }
  }
  return {format,lists};
}

const zones=new Map();
// A local wall time can have zero or two instants at a clock transition.
// Resolve only unique instants; the preview explains any time left unset.
function zonedInstant(value){
  const raw=value?.dateTime;
  if(typeof raw!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,7})?(?:Z|[+-]\d\d:\d\d)?$/.test(raw)||!localMoment(raw.slice(0,16))||Number(raw.slice(17,19))>59)return NaN;
  const clean=raw.replace(/(\.\d{3})\d+/, '$1');
  if(/(?:Z|[+-]\d\d:\d\d)$/.test(raw))return Date.parse(clean);
  if(value.timeZone==='UTC'||value.timeZone==='Etc/UTC')return Date.parse(clean+'Z');
  const name=windowsZones.get(value.timeZone)||value.timeZone;
  if(typeof name!=='string'||name.length>80)return NaN;
  try{
    let formatter=zones.get(name);
    if(!formatter){
      formatter=new Intl.DateTimeFormat('en-GB',{timeZone:name,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
      if(zones.size<48)zones.set(name,formatter);
    }
    const wall=Date.parse(clean.slice(0,19)+'Z');
    const offset=at=>{
      const p=Object.fromEntries(formatter.formatToParts(at).map(part=>[part.type,part.value]));
      return Date.parse(p.year+'-'+p.month+'-'+p.day+'T'+p.hour+':'+p.minute+':'+p.second+'Z')-at;
    };
    const candidates=[...new Set([offset(wall-86400000),offset(wall+86400000)])]
      .map(delta=>wall-delta).filter(at=>at+offset(at)===wall);
    return candidates.length===1?candidates[0]+Date.parse(clean+'Z')-wall:NaN;
  }catch{return NaN;}
}
function dateFields(value,allDay){
  if(!value)return null;
  if(allDay&&typeof value.dateTime==='string'&&/T00:00:00(?:\.0+)?(?:Z)?$/.test(value.dateTime)&&validDay(value.dateTime.slice(0,10)))
    return {day:value.dateTime.slice(0,10),time:''};
  const stamp=zonedInstant(value);
  if(!Number.isFinite(stamp))return null;
  const date=new Date(stamp),day=dayKey(date),time=date.toTimeString().slice(0,5);
  // During a fall-back the OS would otherwise schedule the first occurrence.
  return {day,time,exact:Math.floor(new Date(day+'T'+time).valueOf()/60000)===Math.floor(stamp/60000)};
}
const weekdays=['monday','tuesday','wednesday','thursday','friday','saturday','sunday'];
function recurrence(rule,base){
  if(!rule)return {};
  const p=rule.pattern,r=rule.range;
  const repeats={daily:'daily',weekly:'weekly',absoluteMonthly:'monthly',absoluteYearly:'yearly'};
  const repeat=Object.hasOwn(repeats,p?.type)?repeats[p.type]:null;
  if(!repeat||!validDay(base)||!Number.isInteger(p.interval)||p.interval<1||p.interval>99||!r||!validDay(r.startDate))return null;
  const fields={repeat,interval:p.interval};
  if(r.type==='endDate'&&validDay(r.endDate))fields.repeatUntil=r.endDate;
  // A numbered range counts from the start of the original series. Graph has
  // no occurrence index for later items, so its remaining count is unknown.
  else if(r.type==='numbered'&&base===r.startDate&&Number.isInteger(r.numberOfOccurrences)&&r.numberOfOccurrences>=1&&r.numberOfOccurrences<=1000000)fields.repeatCount=r.numberOfOccurrences;
  else if(r.type!=='noEnd')return null;
  if(repeat==='weekly'){
    if(!Array.isArray(p.daysOfWeek)||!p.daysOfWeek.length)return null;
    fields.repeatDays=[...new Set(p.daysOfWeek.map(day=>weekdays.indexOf(day)+1))];
    if(fields.repeatDays.includes(0)||(p.interval>1&&fields.repeatDays.length>1&&p.firstDayOfWeek!=='monday'))return null;
  }
  if(repeat==='monthly'||repeat==='yearly'){
    if(p.dayOfMonth!==Number(base.slice(-2))||repeat==='yearly'&&p.month!==Number(base.slice(5,7)))return null;
    fields.anchor=p.dayOfMonth;
  }
  return fields;
}
function textField(value,max,label,warnings){
  if(value==null)return '';
  if(typeof value!=='string')throw Error('Invalid '+label+'.');
  if(value.length<=max)return value;
  warnings.add(label+' shortened');return value.slice(0,max);
}
function mappedTask(raw,id,listId){
  const warnings=new Set();
  const title=textField(raw.title,500,'Title',warnings).trim();
  if(!title)throw Error('Missing title.');
  const fields={id,listId,priority:raw.importance==='high'};
  if(raw.importance==='low')warnings.add('Low priority becomes normal');
  if(raw.status&&!['completed','notStarted'].includes(raw.status))warnings.add('Source status becomes open');
  const body=raw.body||{};
  fields.notes=textField(body.content,40000,'Notes',warnings);
  if(fields.notes&&String(body.contentType).toLowerCase()==='html')warnings.add('HTML notes retained as plain source text');
  const created=typeof raw.createdDateTime==='string'&&/(Z|[+-]\d\d:\d\d)$/.test(raw.createdDateTime)?Date.parse(raw.createdDateTime):NaN;
  if(created>0)fields.created=created;else warnings.add('Creation time unavailable');
  if(raw.status==='completed'){
    const completed=zonedInstant(raw.completedDateTime);
    if(!(completed>0))throw Error('Completed task has no usable completion time.');
    fields.completed=completed;
  }
  for(const [source,key] of [['startDateTime','planned'],['dueDateTime','due'],['reminderDateTime','reminder']]){
    if(key==='reminder'&&raw.isReminderOn!==true)continue;
    if(!raw[source]&&(key!=='reminder'||!raw.isReminderOn))continue;
    const at=dateFields(raw[source],key!=='reminder');
    if(!at||(key==='reminder'&&!at.exact)){warnings.add(key+' time unavailable or ambiguous');continue;}
    if(key==='reminder')fields.reminder=at.day+'T'+at.time;
    else{fields[key]=at.day;fields[key+'Time']=at.time;}
  }
  const rule=recurrence(raw.recurrence,fields.due||fields.planned||fields.reminder?.slice(0,10));
  if(rule)Object.assign(fields,rule);else warnings.add('Unsupported repeat imported as a single task');
  const steps=raw.checklistItems;
  if(!Array.isArray(steps))warnings.add('Checklist data unavailable');
  else{
    if(steps.length>200)warnings.add('Only the first 200 steps copied');
    fields.steps=steps.slice(0,200).map(step=>({text:textField(step?.displayName,500,'Step',warnings),done:step?.isChecked===true})).filter(step=>step.text);
    if(fields.steps.length!==Math.min(200,steps.length))warnings.add('Empty checklist steps omitted');
  }
  if(Array.isArray(raw.categories)){
    if(raw.categories.length>30)warnings.add('Only the first 30 categories copied');
    fields.tags=raw.categories.slice(0,30).map(val=>textField(val,50,'Category',warnings).trim()).filter(Boolean);
  }
  if(raw.hasAttachments||raw.attachments?.length)warnings.add('Attachments omitted');
  if(raw.linkedResources?.length)warnings.add('Linked resources omitted');
  return {task:makeTask(title,fields),warnings:[...warnings],created};
}
export function parseMicrosoftSnapshot(text){
  if(typeof text!=='string'||text.length>byteLimit||encode.encode(text).length>byteLimit)throw Error('Choose a Microsoft To Do snapshot under 32 MB.');
  let data;
  try{data=JSON.parse(text);}catch{throw Error('Choose a Microsoft To Do JSON snapshot.');}
  if(data?.exportedFrom==='Microsoft To Do'&&Array.isArray(data.lists))return {format:alternativeFormat,exportedAt:data.exportedAt,lists:data.lists};
  if(data?.format!==format||!Array.isArray(data.lists))throw Error('Choose a Microsoft To Do snapshot saved by Kritado.');
  return data;
}
function alternativeTask(raw,exportedAt){
  if(!raw||typeof raw.title!=='string'||typeof raw.completed!=='boolean'||!Array.isArray(raw.subtasks))throw Error('Invalid task in the alternative-site export.');
  const warnings=[];
  if(raw.completed)warnings.push('Completion recorded at export time; original time unavailable');
  if(raw.dueDate&&!validDay(raw.dueDate))warnings.push('Unrecognized due date omitted');
  if(raw.subtasks.some(s=>s?.notes||s?.dueDate||s?.starred||s?.priority==='high'||s?.subtasks?.length))
    warnings.push('Step names and checks copied; step details omitted');
  const task={title:raw.title,body:{contentType:'text',content:raw.notes},importance:raw.starred?'high':raw.priority,
    completedDateTime:raw.completed?{dateTime:exportedAt}:null,status:raw.completed?'completed':'notStarted',isReminderOn:false,
    dueDateTime:validDay(raw.dueDate)?{dateTime:raw.dueDate+'T00:00:00',timeZone:'UTC'}:null,
    checklistItems:raw.subtasks.map(s=>({displayName:s?.title,isChecked:s?.completed===true}))};
  // The file contains no IDs. Key exact content and the occurrence of identical
  // copies, excluding the changing export timestamp. Changed files need review.
  const key=JSON.stringify([raw.title,raw.notes||'',raw.dueDate||'',raw.priority,raw.starred===true,raw.completed,task.checklistItems]);
  return {task,key,warnings};
}
export async function planMicrosoftImport(source,workspace,digest){
  const alternative=source?.format===alternativeFormat;
  if((source?.format!==format&&!alternative)||!Array.isArray(source.lists)||source.lists.length>2000)throw Error('Invalid Microsoft To Do snapshot.');
  const listNames=new Map(),existingAlternative=[...workspace.task.keys()].some(id=>/^wt:[a-f0-9]{64}$/.test(id));
  const otherTitles=new Set();
  for(const task of workspace.task.values()){
    if(task.id.startsWith(alternative?'mt:':'wt:'))otherTitles.add(task.title.trim().toLowerCase());
  }
  const idFor=async(prefix,value)=>{
    const hash=await digest(encode.encode(alternative?value:graphId(value)));
    return prefix+Array.from(hash,b=>b.toString(16).padStart(2,'0')).join('');
  };
  const groups=[],seenLists=new Set(),seenTasks=new Set(),created=new Map();
  for(const task of workspace.task.values()){
    if(/^mt:[a-f0-9]{64}$/.test(task.id)&&task.created){
      const group=created.get(task.created)||[];
      group.push(task);created.set(task.created,group);
    }
  }
  let count=0;
  for(const rawList of source.lists){
    const displayName=alternative?rawList?.name:rawList?.displayName;
    if(typeof displayName!=='string'||!displayName.trim()||!Array.isArray(rawList.tasks))
      throw Error('A source list is invalid or appears twice.');
    const ordinal=listNames.get(displayName)||0;
    listNames.set(displayName,ordinal+1);
    const id=alternative?await idFor('wl:',JSON.stringify([displayName,ordinal])):await idFor('ml:',rawList.id);
    if(seenLists.has(id))throw Error('A source list appears twice.');
    seenLists.add(id);count+=rawList.tasks.length;
    if(count>maxTasks)throw Error('This snapshot exceeds the 30,000-task limit.');
    const list=workspace.list.get(id)||{id,name:displayName.trim().slice(0,70),color:DEFAULT_LIST_COLOR,...listDetails({})};
    const group={list,rows:[],skipped:0,shortName:displayName.trim().length>70};
    const copies=new Map();
    for(const item of rawList.tasks){
      const portable=alternative?alternativeTask(item,source.exportedAt):null;
      const raw=portable?.task||item;
      const occurrence=portable?(copies.get(portable.key)||0):0;
      if(portable)copies.set(portable.key,occurrence+1);
      const id=portable?await idFor('wt:',JSON.stringify([list.id,portable.key,occurrence])):await idFor('mt:',raw?.id);
      if(seenTasks.has(id))throw Error('A source task appears twice. Read a fresh snapshot.');
      seenTasks.add(id);
      if(workspace.task.has(id)){
        group.skipped++;
        if(workspace.task.get(id).listId!==list.id)group.rows.push({title:raw.title,warnings:['Already imported in a different local list; kept there']});
        continue;
      }
      try{
        const row=mappedTask(raw,id,list.id);
        if(portable){
          row.warnings=row.warnings.filter(w=>w!=='Creation time unavailable').concat(portable.warnings);
          if(existingAlternative){
            row.possibleMove=true;row.warnings.push('File has no source IDs; confirm this distinct task before adding it');
          }
        }
        if(!row.possibleMove&&otherTitles.has(row.task.title.toLowerCase())){
          row.possibleMove=true;row.warnings.push('A task imported by another method has this title; review before copying');
        }
        group.rows.push(row);
      }
      catch(error){group.rows.push({title:typeof raw.title==='string'?raw.title.slice(0,500):'Untitled',warnings:[error.message]});}
    }
    groups.push(group);
  }
  for(const group of groups)for(const row of group.rows){
    if(row.task&&created.get(row.created)?.some(task=>!seenTasks.has(task.id))){
      row.possibleMove=true;row.warnings.push('Possible moved task; skipped unless selected as a new copy');
    }
  }
  return groups;
}
