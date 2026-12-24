// This boundary projects saved content. Never return raw records, local settings or drafts.
import {advanceOccurrence,dayKey,disposableOccurrence,localPlan,makeJournal,makeTask,quickCapture,sameValue,selectedIds,validDay} from './model.js';
import {planTask,undoPlan} from './task-editor.js';
import {MAX_JOURNAL_BODY,localMoment} from './phase1.js';
import {tasksForDay,scopedActive,dayOrder} from './agenda.js';
import {appendedBook} from './books.js';
import {withJournalBody} from './journal.js';
import {mediaText} from './journal-media.js';
import {syncDigest} from './sync-crypto.js';
import {previewSlice} from './ui.js';

const week=7*86400000;
const chapterCursor=/^(j:[A-Za-z0-9_-]{1,98})\.([1-9]\d{0,7})\.([0-9a-f]{64})$/;
const row=(kind,value)=>({kind,value});
const failure=error=>({ok:false,error});
class Rejected extends Error {}
function requireAccess(condition,code='denied'){
  if(!condition)throw new Rejected(code);
}
function canonical(key,value){
  if(!value||typeof value!=='object'||Array.isArray(value))return value;
  return Object.fromEntries(Object.keys(value).sort().map(k=>[k,value[k]]));
}
async function digest(value){
  const bytes=await syncDigest(new TextEncoder().encode(JSON.stringify(value,canonical)));
  return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
}
function checkArgs(schema,request){
  const spec=schema.find(t=>t.name===request?.tool)?.inputSchema, args=request?.args;
  requireAccess(spec&&args&&typeof args==='object'&&!Array.isArray(args)&&
    Object.keys(request).every(k=>k==='tool'||k==='args')&&
    spec.required.every(k=>Object.hasOwn(args,k)),'invalid_request');
  for(const [key,value] of Object.entries(args)){
    requireAccess(Object.hasOwn(spec.properties,key),'invalid_request');
    const p=spec.properties[key];
    if(p.type==='integer'){
      requireAccess(Number.isSafeInteger(value)&&value>=p.minimum&&value<=p.maximum,'invalid_request');
      continue;
    }
    requireAccess(p.type==='string'&&typeof value==='string'&&value.trim()&&
      !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(value)&&
      (['notes','body','reason'].includes(key)||!/\s*[\r\n]/.test(value))&&
      (!p.maxLength||value.length<=p.maxLength)&&(!p.enum||p.enum.includes(value))&&
      (!p.pattern||new RegExp(p.pattern).test(value)),'invalid_request');
    if(['planned','day','due'].includes(key))requireAccess(validDay(value),'invalid_request');
    if(key==='reminder')requireAccess(localMoment(value),'invalid_request');
    if(key==='cursor')requireAccess(/^(0|[1-9]\d{0,7})$/.test(value)||
      (request.tool==='get_project_context'&&chapterCursor.test(value)),'invalid_request');
  }
}
function page(items,{cursor,limit=10}){
  const offset=Number(cursor||0), end=offset+limit;
  return {items:items.slice(offset,end),...(items.length>end?{nextCursor:String(end)}:{})};
}
function textPage(text,cursor,size=6000){
  const start=Number(cursor||0);
  requireAccess(start<=text.length&&!/[\udc00-\udfff]/.test(text[start]),'invalid_request');
  let end=start+size;
  if(/[\udc00-\udfff]/.test(text[end]))end--;
  return {text:text.slice(start,end),...(end<text.length?{nextCursor:String(end)}:{})};
}
function clip(text,n){
  return text.length<=n?text:previewSlice(text,0,n)+'…';
}
const matches=(value,q)=>(value||'').normalize('NFKC').toLowerCase().includes(q.trim().normalize('NFKC').toLowerCase());
export function projectEntries(data,book){
  return Object.keys(book.entries).map(id=>data.journal.get(id)).filter(e=>e?.bookOnly&&!e.deleted)
    .sort((a,b)=>b.updated-a.updated||b.id.localeCompare(a.id));
}
export function ordinary(entry){
  return entry&&!entry.deleted&&!entry.bookOnly&&entry.type!=='taskNote';
}
export const listIds=grant=>selectedIds(grant,'listId');
export const bookIds=grant=>selectedIds(grant,'bookId');
export function listFor(data,id){
  if(id==='inbox')return {id:'',name:'Inbox'};
  const list=id&&data.list.get(id);
  if(list&&!list.deleted&&!list.archived)return list;
}
const taskSummary=t=>({id:t.id,listId:t.listId||'inbox',title:t.title,planned:t.planned,plannedTime:t.plannedTime||'',
  due:t.due,dueTime:t.dueTime||'',completed:!!t.completed});
const journalSummary=e=>({id:e.id,title:e.title||'',day:e.day});
const update=(kind,value)=>({upsert:[row(kind,value)],id:value.id});
const projectPrefix=async book=>'rq:'+ (await digest(book.id)).slice(0,24)+':';
const isRequest=id=>/^rq:[0-9a-f]{24}:[0-9a-f]{32}$/.test(id);

// Only hash the visible projection. A cursor carries position and revision,
// never authority. Recheck book membership and visibility on every request.
async function chapterPage(book,entry,continuation){
  const body=mediaText(entry,()=>null);
  const summary=journalSummary(entry);
  const revision=continuation||body.length>1800?await digest([book.id,summary,body]):'';
  requireAccess(!continuation||revision===continuation[3],'conflict');
  const {text,nextCursor}=textPage(body,continuation?.[2],continuation?6000:1800);
  return {...summary,text,complete:!nextCursor,
    ...(nextCursor?{nextTextCursor:entry.id+'.'+nextCursor+'.'+revision}:{})};
}

async function projectOperation(data,state,grant,tool,args,date){
  const ids=bookIds(grant);
  if(tool==='list_projects'){
    const books=ids.map(id=>data.book.get(id)).filter(book=>book&&!book.deleted);
    return page(books.map(({id,name})=>({id,name})),args);
  }
  const book=ids.includes(args.projectId)&&data.book.get(args.projectId);
  requireAccess(book&&!book.deleted&&book.id===args.projectId);
  if(tool==='get_project_context'){
    const continuation=chapterCursor.exec(args.cursor||'');
    if(continuation){
      const entry=data.journal.get(continuation[1]);
      requireAccess(entry?.bookOnly&&!entry.deleted&&Object.hasOwn(book.entries,entry.id),'not_found');
      return {items:[await chapterPage(book,entry,continuation)]};
    }
    const prefix=await projectPrefix(book), list=listFor(data,grant.requestsListId);
    const openRequests=list?[...data.task.values()].filter(t=>t.id.startsWith(prefix)&&isRequest(t.id)&&
      t.listId===list.id&&scopedActive(t)).slice(0,25).map(t=>t.id):[];
    const result=page(projectEntries(data,book),{...args,limit:Math.min(args.limit||5,5)});
    result.items=await Promise.all(result.items.map(e=>chapterPage(book,e)));
    return {...result,openRequests};
  }
  if(tool==='raise_for_human'){
    const list=listFor(data,grant.requestsListId);
    requireAccess(list);
    const id=await projectPrefix(book)+(await digest(args.issueKey)).slice(0,32);
    if(data.task.has(id))return {id,alreadyExists:true};
    return update('task',makeTask(args.title.trim(),{id,listId:list.id,notes:args.reason||''}));
  }
  requireAccess(tool==='log_update'&&grant.log);
  const day=dayKey(date), time=date.toTimeString().slice(0,5);
  const status={progress:'Progress',blocked:'Blocked',done:'Done'}[args.status];
  const line=[time+' · '+grant.label+' · '+status+'\n'+args.summary.trim(),
    args.next&&'Next — '+args.next.trim(),args.evidence&&'Evidence — '+args.evidence.trim()].filter(Boolean).join('\n');
  const previous=state.heads?.[book.id], saved=data.journal.get(previous?.id);
  // Ownership is local and conditional. Never adopt someone's edit or another device's chapter.
  const append=saved?.bookOnly&&!saved.deleted&&saved.day===day&&Object.hasOwn(book.entries,saved.id)&&
    ![...data.book.values()].some(other=>other.id!==book.id&&Object.hasOwn(other.entries,saved.id))&&
    saved.body.length+line.length+2<=Math.min(12000,MAX_JOURNAL_BODY)&&previous.revision===await digest(saved);
  const entry=append?withJournalBody(saved,line+'\n\n'+saved.body,date.getTime()):
    makeJournal(day,{bookOnly:true,title:'Updates · '+day,body:line,created:date.getTime(),updated:date.getTime()});
  const change=update('journal',entry);
  if(!append){
    const extended=appendedBook(book,[entry.id]);
    requireAccess(extended,'book_full');
    change.upsert.push(row('book',extended));
  }
  state.heads={...state.heads,[book.id]:{id:entry.id,revision:await digest(entry)}};
  return change;
}

async function taskOperation(data,grant,tool,args,date,carry){
  const ids=listIds(grant);
  const lists=new Map();
  for(const id of ids){
    if(args.listId&&args.listId!==id)continue;
    const list=listFor(data,id);
    if(list)lists.set(id,list);
  }
  if(tool==='list_task_lists')return page(Array.from(lists,([id,list])=>({id,name:list.name})),args);
  requireAccess(lists.size);
  const allowed=t=>t&&!t.deleted&&!t.skipped&&typeof t.listId==='string'&&lists.get(t.listId||'inbox')?.id===t.listId;
  const day=dayKey(date);
  if(tool==='search_tasks'||tool==='list_today'){
    const tasks=[...data.task.values()].filter(allowed).map(localPlan);
    if(tool==='search_tasks')return page(tasks.filter(t=>matches(t.title,args.query)).map(taskSummary),args);
    const groups=tasksForDay(tasks,day,{today:true,time:date.toTimeString().slice(0,5),carryPlans:carry});
    return page(dayOrder.flatMap(reason=>groups[reason].map(t=>({...taskSummary(t),reason}))),args);
  }
  if(tool==='add_task'){
    requireAccess(grant.add);
    // A removed list must never cause a write to land in the last live list.
    const target=args.listId||(ids.length===1?ids[0]:grant.defaultListId);
    requireAccess(target,'invalid_request');
    const list=lists.get(target);
    requireAccess(list);
    const input=quickCapture(args.title,[],[],day);
    // Do not silently schedule repeats or alarms through title recognition.
    const parsed=input.repeat||args.planned||args.reminder?{title:args.title.trim()}:input;
    return update('task',makeTask(parsed.title,{listId:list.id,notes:args.notes||'',tags:parsed.tags||[],
      planned:args.planned||parsed.planned||'',plannedTime:parsed.reminder?.slice(11)||'',
      due:args.due||'',reminder:args.reminder||''}));
  }
  const task=data.task.get(args.id);
  requireAccess(allowed(task),'not_found');
  const revision=await digest(task);
  if(tool==='get_task'){
    const visible=localPlan(task);
    return {...taskSummary(visible),revision,plannedTime:visible.plannedTime||'',reminder:visible.reminder,
      ...textPage(task.notes,args.cursor),steps:task.steps.slice(0,25).map(s=>({text:clip(s.text,240),done:s.done})),
      stepCount:task.steps.length};
  }
  requireAccess(grant.edit&&!isRequest(task.id));
  requireAccess(!task.completed&&args.revision===revision,'conflict');
  if(tool==='plan_task')return update('task',planTask(task,args.day));
  requireAccess(tool==='complete_task');
  const {after,next}=advanceOccurrence(task,data.task,false,date.getTime());
  return {id:after.id,upsert:[row('task',after),...(next?[row('task',next)]:[])]};
}

async function journalOperation(data,grant,tool,args,date){
  if(tool==='create_journal_entry'){
    requireAccess(grant.capture);
    return update('journal',makeJournal(dayKey(date),{title:args.title||'',body:args.body}));
  }
  if(tool==='search_journal'){
    requireAccess(grant.search);
    return page([...data.journal.values()].filter(e=>ordinary(e)&&matches(e.title,args.query))
      .sort((a,b)=>b.updated-a.updated).map(journalSummary),args);
  }
  const book=data.book.get(grant.filingBookId);
  if(tool==='list_books')return page(book?[{id:book.id,name:book.name}]:[],args);
  const entry=data.journal.get(grant.entryId);
  requireAccess(ordinary(entry)&&(!args.id||entry.id===args.id),'not_found');
  const revision=await digest(entry);
  if(tool==='read_journal_entry')return {...journalSummary(entry),revision,...textPage(mediaText(entry,()=>null),args.cursor)};
  requireAccess(tool==='add_entry_to_book'&&book&&book.id===args.bookId);
  requireAccess(args.revision===revision,'conflict');
  if(Object.hasOwn(book.entries,entry.id))return {id:entry.id,alreadyExists:true};
  const extended=appendedBook(book,[entry.id]);
  requireAccess(extended,'book_full');
  return {...update('book',extended),id:entry.id};
}

export function accessState(info){
  const state=info?.available&&info.state?JSON.parse(info.state):null;
  if(!state?.enabled)return {enabled:false,connections:[],receipts:[],heads:{}};
  requireAccess(Array.isArray(state.connections),'unavailable');
  return {...state,receipts:(state.receipts||[]).filter(r=>r.at>Date.now()-week).slice(0,100)};
}
export function removeGrant(state,id){
  const connections=state.connections.filter(g=>g.id!==id);
  const shared=new Set(connections.flatMap(bookIds));
  return {...state,connections,enabled:connections.length>0,
    receipts:state.receipts.filter(r=>r.connectionId!==id),
    heads:Object.fromEntries(Object.entries(state.heads||{}).filter(([key])=>shared.has(key)))};
}

const taskTools=new Set(['list_task_lists','list_today','search_tasks','get_task','add_task','plan_task','complete_task']);
const projectTools=new Set(['list_projects','get_project_context','log_update','raise_for_human']);
const keyFor=r=>r.connectionId+'/'+r.requestId;
const status=r=>({ok:true,id:r.id,status:r.undone?'undone':'committed',tool:r.tool});
export function createAssistants({data,schema,commit,native,busy=()=>false,carry=()=>true}){
  // Undo holds only references to saved immutable records in this session.
  const undo=new Map();
  async function stateForDevice(){return accessState(await native('assistantInfo'));}
  async function execute({connectionId,request,ticket}){
    requireAccess(ticket,'invalid_request');
    const state=await stateForDevice();
    requireAccess(state.enabled,'disabled');
    const grant=state.connections.find(c=>c.id===connectionId);
    requireAccess(grant);
    checkArgs(schema,request);
    const {tool,args}=request, date=new Date();
    const prior=args.requestId&&state.receipts.find(r=>r.connectionId===connectionId&&r.requestId===args.requestId);
    if(tool==='get_request_status')return prior?status(prior):{ok:true,status:'unknown'};
    const hash=args.requestId&&await digest(request);
    if(prior){
      requireAccess(prior.hash===hash,'conflict');
      return {...status(prior),replayed:true};
    }
    const change=projectTools.has(tool)?await projectOperation(data,state,grant,tool,args,date):
      taskTools.has(tool)?await taskOperation(data,grant,tool,args,date,carry()):
      await journalOperation(data,grant,tool,args,date);
    if(!args.requestId)return {ok:true,...change};
    const {id,upsert=[]}=change;
    requireAccess(!busy(false,upsert),'busy');
    const before=upsert.map(({kind,value})=>data[kind].get(value.id));
    const receipt={connectionId,requestId:args.requestId,hash,tool,id,at:date.getTime()};
    if(tool==='log_update')receipt.bookId=args.projectId;
    if(tool==='add_entry_to_book')receipt.bookId=args.bookId;
    state.receipts=[receipt,...state.receipts.slice(0,99)];
    await commit(upsert,[],{assistantTicket:ticket,assistantState:JSON.stringify(state)});
    if(upsert.length){
      undo.set(keyFor(receipt),{before,after:upsert.map(({kind,value})=>row(kind,data[kind].get(value.id)))});
      if(undo.size>10)undo.delete(undo.keys().next().value);
    }
    return {...status(receipt),...(change.alreadyExists?{alreadyExists:true}:{})};
  }
  async function revert(key){
    const state=await stateForDevice();
    const receipt=state.receipts.find(r=>keyFor(r)===key&&!r.undone);
    requireAccess(receipt&&undo.has(key),'conflict');
    const {before,after}=undo.get(key),restore=[],drop=[];
    for(const [index,{kind,value}] of after.entries()){
      requireAccess(sameValue(data[kind].get(value.id),value),'conflict');
      if(receipt.tool==='plan_task'){
        const restored=undoPlan(before[index],value,value);
        requireAccess(restored,'conflict');
        restore.push(row(kind,restored));
      }else if(before[index])restore.push(row(kind,before[index]));
      else{
        if(kind==='task')requireAccess(disposableOccurrence(value,data.task,data.journal)&&
          ![...data.task.values()].some(t=>t.nextId===value.id&&!after.some(a=>a.kind==='task'&&a.value.id===t.id)),'conflict');
        if(kind==='journal')requireAccess(![...data.book.values()].some(b=>Object.hasOwn(b.entries,value.id)&&
          !after.some(a=>a.kind==='book'&&a.value.id===b.id)),'conflict');
        drop.push({kind,id:value.id});
      }
    }
    requireAccess(!busy(true,after),'busy');
    receipt.undone=true;
    await commit(restore,drop,{assistantState:JSON.stringify(state)});
    undo.delete(key);
  }
  return {
    async run(event){
      try{return await execute(event);}
      catch(e){return failure(e instanceof Rejected?e.message:'unavailable');}
    },
    revert,canUndo:r=>undo.has(keyFor(r))&&!r.undone,keyFor,
    forget(connectionId){
      if(!connectionId){undo.clear();return;}
      for(const key of undo.keys())if(key.startsWith(connectionId+'/'))undo.delete(key);
    }
  };
}
