import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dayKey,makeJournal,makeTask,readBackup,writeBackup,shiftDay} from '../app/model.js';

globalThis.chrome={webview:{addEventListener(){}}};
const {createAssistants,accessState,removeGrant,listIds,bookIds}=await import('../app/assistant.js');
const schema=JSON.parse(readFileSync(new URL('../assistant/tools.json',import.meta.url)));
const uuid=()=>crypto.randomUUID(),today=dayKey();
function setup(){
  const data={task:new Map(),list:new Map(),journal:new Map(),book:new Map()};
  function save(kind,value){data[kind].set(value.id,value);return value;}
  const entry=save('journal',makeJournal(today,{title:'Notes',body:'A private paragraph'}));
  const book=save('book',{id:'b:'+uuid(),name:'Workshop',entries:{[entry.id]:1}});
  const grant={id:uuid(),label:'Local test'};
  let state={enabled:true,connections:[grant],receipts:[]},fail=false,editing=false;
  const snapshot=()=>({available:true,state:JSON.stringify(state)});
  const create=()=>createAssistants({schema,data,busy:()=>editing,native:async name=>{
    assert.equal(name,'assistantInfo');return snapshot();
  },commit:async(upsert,drop,extra)=>{
    if(fail)throw Error('private database error');
    assert(extra.assistantState);
    const next=JSON.parse(extra.assistantState);
    if(!next.receipts.some(r=>r.undone))assert(extra.assistantTicket);
    for(const {kind,value} of upsert)save(kind,value);
    for(const {kind,id} of drop)data[kind].delete(id);
    state=next;
  }});
  let service=create();
  const call=(tool,args={},id=grant.id)=>service.run({connectionId:id,ticket:uuid(),request:{tool,args}});
  const backup=()=>writeBackup(Object.entries(data).flatMap(([kind,map])=>Array.from(map.values(),value=>({kind,value}))));
  return {call,entry,book,grant,data,save,backup,service,access:()=>accessState(snapshot()),
    connect:other=>state.connections.push(other),disconnect:id=>state=removeGrant(state,id),
    change:patch=>Object.assign(state.connections.find(g=>g.id===grant.id),patch),
    fail:value=>fail=value,edit:value=>editing=value,restart:()=>service=create()};
}
test('explicit selections override legacy IDs, including after access is cleared',()=>{
  const legacy={listId:'inbox',bookId:'b:one'};
  assert.deepEqual(listIds(legacy),['inbox']);
  assert.deepEqual(bookIds(legacy),['b:one']);
  for(const value of [[],null,'*',['*','',null]]){
    assert.deepEqual(listIds({...legacy,listIds:value}),[]);
    assert.deepEqual(bookIds({...legacy,bookIds:value}),[]);
  }
  assert.deepEqual(listIds({...legacy,listIds:['work','work','inbox']}),['work','inbox']);
  assert.deepEqual(bookIds({...legacy,bookIds:['b:two','b:two']}),['b:two']);
});
test('multi-list reads follow current membership, page across lists and reject a scope outside the selection',async()=>{
  const {call,change,save}=setup();
  const work=save('list',{id:'work',name:'Work'});
  change({listIds:['inbox','work','work'],edit:true});
  const future=save('list',{id:'future',name:'Work'});
  const tasks=['',work.id,future.id].map(listId=>save('task',makeTask('Review',{planned:today,listId})));
  const {items,nextCursor}=await call('list_task_lists',{limit:1});
  assert.deepEqual(items,[{id:'inbox',name:'Inbox'}]);
  assert.deepEqual((await call('list_task_lists',{cursor:nextCursor})).items,[work]);
  for(const [tool,args] of [['list_today',{}],['search_tasks',{query:'review'}]]){
    const found=await call(tool,args);
    assert.deepEqual(found.items.map(t=>t.listId).sort(),['inbox','work']);
    for(const [index,listId] of ['inbox',work.id].entries())
      assert.deepEqual((await call(tool,{...args,listId})).items.map(t=>t.id),[tasks[index].id]);
    assert.equal((await call(tool,{...args,listId:future.id})).error,'denied');
  }
  const details=await call('get_task',{id:tasks[1].id});
  assert.equal(details.listId,work.id);
  save('task',{...tasks[1],listId:future.id});
  assert.equal((await call('get_task',{id:tasks[1].id})).error,'not_found');
  assert.equal((await call('complete_task',{id:tasks[1].id,revision:details.revision,requestId:uuid()})).error,'not_found');
  save('list',{...work,archived:true});
  assert.equal((await call('list_today',{listId:work.id})).error,'denied');
  assert.deepEqual((await call('list_task_lists')).items,items);
  change({listIds:[],listId:'inbox'});
  assert.equal((await call('list_today')).error,'denied');
});
test('multi-list capture requires a selected destination or a live default and cannot silently switch destinations',async()=>{
  const {call,change,save,data,restart}=setup();
  const work=save('list',{id:'work',name:'Work'});
  save('list',{id:'outside',name:'Other'});
  change({listIds:['work','inbox'],add:true,edit:true});
  const add=(fields={})=>call('add_task',{title:'Review',requestId:uuid(),...fields});
  assert.equal((await add()).error,'invalid_request');
  assert.equal((await add({listId:'outside'})).error,'denied');
  change({defaultListId:'outside'});
  assert.equal((await add()).error,'denied');
  change({defaultListId:'work'});
  const requestId=uuid(),created=await add({requestId});
  assert.equal(data.task.get(created.id).listId,'work');
  assert.equal(data.task.get((await add({listId:'inbox'})).id).listId,'');
  const {revision}=await call('get_task',{id:created.id});
  assert((await call('complete_task',{id:created.id,revision,requestId:uuid()})).ok);
  save('list',{...work,archived:true});
  assert.equal((await add()).error,'denied');
  change({defaultListId:''});
  assert.equal((await add()).error,'invalid_request');
  change({defaultListId:'inbox'});
  assert.equal((await add({listId:'work'})).error,'denied');
  restart();
  assert.equal((await add({requestId})).replayed,true);
  assert.equal(data.task.size,2);
  change({listIds:['inbox']});
  assert.equal(data.task.get((await add()).id).listId,'');
  change({listIds:['missing']});
  assert.equal((await add()).error,'denied');
});
test('project permissions, chapter cursors, write receipts and update heads stay bound to each selected book',async()=>{
  const {book,grant,call,change,save,data,access,connect,disconnect}=setup();
  const second=save('book',{id:'b:'+uuid(),name:book.name,entries:{}});
  change({bookIds:[book.id,second.id],log:true,requestsListId:'inbox'});
  const outside=save('book',{id:'b:'+uuid(),name:'Later',entries:{}});
  const chapter=save('journal',makeJournal(today,{bookOnly:true,body:'🌲'.repeat(1500)}));
  for(const b of [book,second])save('book',{...b,entries:{...b.entries,[chapter.id]:2}});
  const projects=await call('list_projects',{limit:1});
  assert.equal(projects.items[0].id,book.id);
  assert.deepEqual((await call('list_projects',{cursor:projects.nextCursor})).items.map(b=>b.id),[second.id]);
  const context=(projectId,cursor)=>call('get_project_context',{projectId,...(cursor?{cursor}:{})});
  const cursor=(await context(book.id)).items[0].nextTextCursor;
  assert(cursor);
  assert.equal((await context(second.id,cursor)).error,'conflict');
  assert.equal((await context(outside.id)).error,'denied');
  const log=projectId=>call('log_update',{projectId,requestId:uuid(),status:'progress',summary:'Saved'});
  const first=await log(book.id),other=await log(second.id);
  assert(first.ok&&other.ok&&first.id!==other.id);
  assert.deepEqual(access().receipts.map(r=>r.bookId),[second.id,book.id]);
  assert.equal((await log(outside.id)).error,'denied');
  for(const projectId of [book.id,second.id]){
    const question=await call('raise_for_human',{projectId,title:'Choose',issueKey:'same',requestId:uuid()});
    assert.deepEqual((await context(projectId)).openRequests,[question.id]);
    assert.equal(data.task.get(question.id).listId,'');
  }
  assert.equal(data.task.size,2);
  assert.equal((await call('search_tasks',{query:'Choose'})).error,'denied');
  assert.equal((await call('search_journal',{query:'Saved'})).error,'denied');
  change({bookIds:[second.id],bookId:book.id});
  assert.equal((await context(book.id,cursor)).error,'denied');
  assert.equal((await log(book.id)).error,'denied');
  connect({id:uuid(),label:'Other client',bookIds:[outside.id,second.id]});
  disconnect(grant.id);
  assert.deepEqual(Object.keys(access().heads),[second.id]);
  assert.equal(access().receipts.length,0);
});
test('assistant scopes deny by default, allow only the selected saved content and fail closed on revocation',async()=>{
  const t=setup(),{call,entry,grant,data}=t;
  const other=t.save('task',makeTask('Confidential',{listId:'other'}));
  assert.equal((await call('list_today')).error,'denied');
  assert.equal((await call('read_journal_entry')).error,'not_found');
  assert.equal((await call('list_task_lists',{},uuid())).error,'denied');
  Object.assign(grant,{listId:'inbox',search:true});
  assert.equal((await call('get_task',{id:other.id})).error,'not_found');
  assert.equal((await call('search_tasks',{query:'Confidential'})).items.length,0);
  assert.equal((await call('list_today',{listId:'other'})).error,'denied');
  assert.equal((await call('add_task',{title:'No',requestId:uuid()})).error,'denied');
  assert.deepEqual((await call('search_journal',{query:'NOTES'})).items,[{id:entry.id,title:entry.title,day:today}]);
  assert.equal((await call('read_journal_entry',{id:entry.id})).error,'not_found');
  Object.assign(grant,{entryId:entry.id});
  assert.equal((await call('read_journal_entry')).text,entry.body);
  data.journal.set(entry.id,{...entry,bookOnly:true});
  assert.equal((await call('read_journal_entry',{id:entry.id})).error,'not_found');
  assert.deepEqual((await call('search_journal',{query:'Notes'})).items,[]);
  t.disconnect(grant.id);
  assert.equal((await call('list_today')).error,'disabled');
});
test('saved task revision, recurrence, retry, restart, undo and normal backup round trip',async()=>{
  const t=setup(),{call,grant,data}=t;
  Object.assign(grant,{listId:'inbox',add:true,edit:true});
  const args={requestId:uuid(),title:'Lunch today at 2pm',notes:'Only here'};
  t.fail(true);
  assert.deepEqual(await call('add_task',args),{ok:false,error:'unavailable'});
  assert.equal(data.task.size,0);
  t.fail(false);t.edit(true);
  assert.equal((await call('add_task',args)).error,'busy');
  t.edit(false);
  const made=await call('add_task',args);assert(made.ok);
  const task=data.task.get(made.id);
  assert.equal(task.planned,today);assert.equal(task.plannedTime,'14:00');assert.equal(task.reminder,'');
  assert.equal((await call('list_today')).items[0].id,made.id);
  assert.equal((await call('add_task',{...args,title:'Other'})).error,'conflict');
  assert.equal((await call('add_task',args)).replayed,true);
  assert.doesNotMatch(JSON.stringify(t.access()),/Only here|Lunch/);
  const revision=(await call('get_task',{id:task.id})).revision;
  data.task.set(task.id,{...task,repeat:'daily'});
  const complete={requestId:uuid(),id:task.id,revision};
  assert.equal((await call('complete_task',complete)).error,'conflict');
  complete.revision=(await call('get_task',{id:task.id})).revision;
  const done=await call('complete_task',complete);assert(done.ok);
  assert.equal(data.task.size,2);assert(data.task.get(task.id).completed);
  assert.equal(readBackup(t.backup()).length,4);
  const receipt=t.access().receipts[0];
  await t.service.revert(t.service.keyFor(receipt));
  assert.equal(data.task.size,1);assert.equal(data.task.get(task.id).completed,0);
  t.restart();
  assert.equal((await call('complete_task',complete)).status,'undone');
  assert.equal((await call('get_request_status',{requestId:args.requestId})).status,'committed');
  assert.equal((await call('add_task',args)).replayed,true);
  assert.equal(data.task.size,1);
});
test('book-only handoff is compact, isolated, human-edit safe and restored as ordinary records',async()=>{
  const t=setup(),{book,grant,data,call}=t;
  const projectId=book.id,second={id:uuid(),label:'Second client',bookId:projectId,log:true,requestsListId:'inbox'};
  Object.assign(grant,{bookId:projectId,log:true,requestsListId:'inbox'});
  t.connect(second);
  assert.deepEqual((await call('get_project_context',{projectId})).items,[]);
  const line=(summary)=>({projectId,summary,requestId:uuid(),status:'progress'});
  const first=await call('log_update',line('One'));
  assert(first.ok);
  assert.equal((await call('log_update',line('Two'),second.id)).id,first.id);
  const saved=data.journal.get(first.id);
  assert(saved.bookOnly);assert.match(saved.body,/Two[\s\S]*One/);
  assert.doesNotMatch(JSON.stringify(await call('get_project_context',{projectId})),/private paragraph/);
  data.journal.set(saved.id,{...saved,body:'Human changes'});
  await assert.rejects(t.service.revert(t.service.keyFor(t.access().receipts[0])),/conflict/);
  assert.notEqual((await call('log_update',line('Three'))).id,first.id);
  assert.equal(data.journal.get(saved.id).body,'Human changes');
  const issue={projectId,title:'Please decide',issueKey:'decision',requestId:uuid()};
  const task=await call('raise_for_human',issue);
  assert(task.ok);assert.equal(data.task.get(task.id).planned,'');
  assert.equal((await call('raise_for_human',{...issue,requestId:uuid()},second.id)).alreadyExists,true);
  assert.equal(data.task.size,1);
  assert.deepEqual((await call('get_project_context',{projectId})).openRequests,[task.id]);
  assert.equal((await call('get_task',{id:task.id})).error,'denied');
  const backup=t.backup();
  assert.doesNotMatch(backup,/requestsListId|assistantState|connectionId|issueKey|receipts/);
  assert.equal(readBackup(backup).filter(r=>r.value.bookOnly).length,2);
  t.disconnect(grant.id);assert.equal((await call('list_projects')).error,'denied');
});
test('project chapters continue separately from older chapters and reject revoked or stale continuations',async()=>{
  const t=setup(),{book,grant,call,save,data}=t,projectId=book.id;
  Object.assign(grant,{bookId:projectId,log:true});
  const reader=uuid();
  t.connect({id:reader,label:'Reader',bookId:projectId});
  const context=cursor=>call('get_project_context',{projectId,limit:1,...(cursor?{cursor}:{})},reader);
  const issue='Waiting for the supplier';
  for(let i=0;i<6;i++){
    const update=await call('log_update',{projectId,requestId:uuid(),status:i?'progress':'blocked',
      summary:i?'a'.repeat(380):issue});
    assert(update.ok);
  }
  const initial=(await context()).items[0];
  assert(!initial.complete&&!initial.text.includes(issue));
  const tail=(await context(initial.nextTextCursor)).items[0];
  assert(tail.complete&&!tail.nextTextCursor);
  assert.equal(initial.text+tail.text,data.journal.get(initial.id).body);
  assert(tail.text.includes(issue));
  const original=data.journal.get(initial.id);
  const latest=save('journal',makeJournal(today,{id:'j:'+'x'.repeat(98),bookOnly:true,
    updated:original.updated+1,body:'a'.repeat(1799)+'😀'+'a'.repeat(5997)+'🦋'+'b'.repeat(30500)}));
  const entries={...data.book.get(projectId).entries,[latest.id]:2};
  save('book',{...book,entries});
  const first=await context();
  assert.equal((await context(first.nextCursor)).items[0].id,original.id);
  let item=first.items[0],text='';
  for(let n=0;n<10;n++){
    assert.equal(item.id,latest.id);
    assert(item.text.isWellFormed()&&item.text.length>0&&item.text.length<=6000);
    text+=item.text;
    if(item.complete)break;
    const page=await context(item.nextTextCursor);
    assert.equal(page.items.length,1);
    item=page.items[0];
  }
  assert(item.complete);
  assert.equal(text,latest.body);
  const cursor=first.items[0].nextTextCursor;
  assert.equal((await call('list_projects',{cursor},reader)).error,'invalid_request');
  assert.equal((await context(cursor+'!')).error,'invalid_request');
  save('journal',{...latest,body:'Changed'});
  assert.equal((await context(cursor)).error,'conflict');
  save('journal',{...latest,bookOnly:false});
  assert.equal((await context(cursor)).error,'not_found');
  save('journal',{...latest,deleted:Date.now()});
  assert.equal((await context(cursor)).error,'not_found');
  save('journal',latest);
  save('book',book);
  assert.equal((await context(cursor)).error,'not_found');
  t.disconnect(reader);
  assert.equal((await context(cursor)).error,'denied');
});
test('disconnecting one client preserves Undo for unrelated changes without recording titles',async()=>{
  const t=setup(),{grant,call,data,service}=t;
  Object.assign(grant,{listId:'inbox',add:true});
  const reader=uuid();
  t.connect({...grant,id:reader,label:'Second client'});
  const own=await call('add_task',{requestId:uuid(),title:'Private first'});
  const other=await call('add_task',{requestId:uuid(),title:'Private second'},reader);
  const [second,first]=t.access().receipts;
  assert.doesNotMatch(JSON.stringify(t.access().receipts),/Private/);
  t.disconnect(grant.id);
  service.forget(grant.id);
  assert(!service.canUndo(first)&&service.canUndo(second));
  assert.deepEqual(t.access().receipts,[second]);
  await service.revert(service.keyFor(second));
  assert(data.task.has(own.id)&&!data.task.has(other.id));
});
test('filing an update in another book never shares later updates with that book',async()=>{
  const t=setup(),{book,grant,call,save,data}=t;
  Object.assign(grant,{bookId:book.id,log:true});
  const update=summary=>call('log_update',{projectId:book.id,requestId:uuid(),status:'progress',summary});
  const first=await update('Shared history');
  assert(first.ok);
  const second=save('book',{id:'b:'+uuid(),name:'Reference',entries:{[first.id]:1}});
  const client=uuid();
  t.connect({id:client,label:'Other reader',bookId:second.id});
  const later=await update('Private follow-up');
  assert(later.ok);
  assert.notEqual(first.id,later.id);
  assert.equal(data.book.get(second.id).entries[later.id],undefined);
  const context=await call('get_project_context',{projectId:second.id},client);
  assert.equal(context.items.length,1);
  assert.match(context.items[0].text,/Shared history/);
  assert.doesNotMatch(context.items[0].text,/Private follow-up/);
  assert.equal((await call('get_project_context',{projectId:book.id},client)).error,'denied');
});
test('journal capture, individual filing and personal search have independent permissions',async()=>{
  const t=setup(),{call,grant,book,data}=t;
  grant.capture=true;
  const made=await call('create_journal_entry',{requestId:uuid(),body:'a'.repeat(5999)+'😀text'});
  assert(made.ok);assert.equal((await call('read_journal_entry',{id:made.id})).error,'not_found');
  const reader=uuid();t.connect({id:reader,label:'Reader',entryId:made.id,filingBookId:book.id});
  const page=await call('read_journal_entry',{id:made.id},reader);
  assert.equal((await call('read_journal_entry',{cursor:page.nextCursor},reader)).text,'😀text');
  const file={requestId:uuid(),bookId:book.id,id:made.id,revision:page.revision};
  assert.equal((await call('add_entry_to_book',{...file,bookId:'other'},reader)).error,'denied');
  assert((await call('add_entry_to_book',file,reader)).ok);
  assert.equal(t.access().receipts[0].bookId,book.id);
  assert(data.book.get(book.id).entries[made.id]);
  assert(!data.journal.get(made.id).bookOnly);
  assert.equal((await call('list_projects')).items.length,0);
});
test('reject unknown inputs, malformed fields, unexpected scope and invalid calendar dates',async()=>{
  const t=setup();Object.assign(t.grant,{listId:'inbox',add:true});
  for(const extra of [{hidden:true},{due:'2026-02-30'},{reminder:'2026-03-02T26:01'},{title:' '},
    {title:'\ud800'},{title:'One\ntwo'},{requestId:'bad'},{title:'a'.repeat(501)}]){
    assert.equal((await t.call('add_task',{requestId:uuid(),title:'OK',...extra})).error,'invalid_request');
  }
  assert.equal((await t.call('remove_all')).error,'invalid_request');
  assert.equal(t.data.task.size,0);
});
test('Today pages begin with due work and planning does not move an alarm or deadline',async()=>{
  const {grant,save,call,data,service,access}=setup();
  const list=save('list',{id:uuid(),name:'Work'});
  Object.assign(grant,{listId:list.id,edit:true});
  const picked=save('task',makeTask('Prepare',{listId:list.id,dailySelection:today}));
  const due=shiftDay(today,-1),reminder=due+'T09:40';
  const overdue=save('task',makeTask('Deliver',{listId:list.id,due,dueTime:'11:30',reminder}));
  assert.deepEqual((await call('list_task_lists')).items,[list]);
  const first=await call('list_today',{limit:1});
  assert.equal(first.items[0].id,overdue.id);
  assert.equal(first.items[0].dueTime,'11:30');
  assert.equal((await call('list_today',{cursor:first.nextCursor})).items[0].id,picked.id);
  const {revision}=await call('get_task',{id:overdue.id});
  const day=shiftDay(today,2);
  assert((await call('plan_task',{id:overdue.id,day,revision,requestId:uuid()})).ok);
  const after=data.task.get(overdue.id);
  assert.deepEqual([after.planned,after.due,after.reminder],[day,due,reminder]);
  assert.equal(after.history[0].planned,overdue.planned);
  await service.revert(service.keyFor(access().receipts[0]));
  const reverted=data.task.get(overdue.id);
  assert.equal(reverted.planned,overdue.planned);
  assert.equal(reverted.history[0].planned,day);
  data.list.set(list.id,{...list,deleted:1});
  assert.equal((await call('list_today')).error,'denied');
});
test('receipts and current book permissions stay local and bounded',async()=>{
  const t=setup(),{grant,book,entry,call}=t;
  Object.assign(grant,{bookId:book.id,entryId:entry.id,filingBookId:book.id,add:true,listId:'inbox'});
  assert.equal((await call('list_projects')).items[0].id,book.id);
  assert.equal((await call('list_books')).items[0].id,book.id);
  assert.equal((await call('log_update',{projectId:book.id,requestId:uuid(),summary:'Denied',status:'done'})).error,'denied');
  const requestId=uuid();
  for(let i=0;i<101;i++)assert((await call('add_task',{requestId:i?uuid():requestId,title:'Item '+i})).ok);
  assert.equal(t.access().receipts.length,100);
  assert.equal((await call('get_request_status',{requestId})).status,'unknown');
  assert.deepEqual(accessState({available:false,state:JSON.stringify(t.access())}).connections,[]);
});
