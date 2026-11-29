import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readMicrosoftTodos,planMicrosoftImport,parseMicrosoftSnapshot} from '../app/ms-todo.js';
import {makeTask,nextOccurrence,readBackup,writeBackup} from '../app/model.js';

const digest=async bytes=>createHash('sha256').update(bytes).digest();
const graph='https://graph.microsoft.com/v1.0/me/todo/lists';
const sourceDate=(dateTime,timeZone='UTC')=>({dateTime,timeZone});
const sourceTask=(id,extra={})=>({id,title:'Daily reading',createdDateTime:'2026-03-01T12:00:00.000Z',status:'notStarted',
  isReminderOn:true,reminderDateTime:sourceDate('2026-03-08T03:30:00.0000000','Eastern Standard Time'),
  dueDateTime:sourceDate('2026-03-08T00:00:00.0000000'),categories:['Reading'],importance:'high',
  body:{contentType:'text',content:'Read chapter 1'},checklistItems:[{displayName:'Page one',isChecked:true}],
  recurrence:{pattern:{type:'daily',interval:1},range:{type:'noEnd',startDate:'2026-03-01'}},...extra});
const workspace=()=>({task:new Map(),list:new Map()});
const fixture={format:'kritado-microsoft-todo-1',lists:[
  {id:'list.A',displayName:'Home',tasks:[sourceTask('one'),sourceTask('two',{status:'completed',
    isReminderOn:false,completedDateTime:sourceDate('2026-03-07T11:00:00')})]},
  {id:'list.B',displayName:'Home',tasks:[sourceTask('three',{reminderDateTime:sourceDate('2026-11-01T01:30:00','America/New_York'),
    recurrence:{pattern:{type:'relativeMonthly',interval:1},range:{type:'noEnd',startDate:'2026-01-01'}},hasAttachments:true})]}
]};
const space=workspace();
const nepali=sourceTask('ktm',{reminderDateTime:sourceDate('2026-02-05T09:15:00','Nepal Standard Time')});
const abroad=await planMicrosoftImport({format:fixture.format,lists:[{id:'trip',displayName:'Trip',tasks:[nepali]}]},space,digest);
assert.equal(new Date(abroad[0].rows[0].task.reminder).getTime(),Date.UTC(2026,1,5,3,30));
space.task.set('local',makeTask('Daily reading',{id:'local',notes:'My separate task'}));
const preview=await planMicrosoftImport(parseMicrosoftSnapshot(JSON.stringify(fixture)),space,digest);
assert.equal(space.task.size,1);assert.equal(space.list.size,0);
assert.notEqual(preview[0].list.id,preview[1].list.id);
const first=preview[0].rows[0].task, other=preview[0].rows[1].task, unsupported=preview[1].rows[0];
assert.notEqual(first.id,other.id);assert.equal(first.notes,'Read chapter 1');assert.deepEqual(first.tags,['Reading']);
assert.deepEqual(first.steps,[{text:'Page one',done:true}]);assert.equal(first.priority,true);
assert.equal(first.repeat,'daily');assert.equal(nextOccurrence(first,'2026-03-08').due,'2026-03-09');
assert.equal(first.due,'2026-03-08');assert.equal(first.dueTime,'');
assert.equal(new Date(first.reminder).getTime(),Date.parse('2026-03-08T07:30Z'));
assert.equal(other.completed,Date.parse('2026-03-07T11:00Z'));assert.equal(other.reminder,'');assert.equal(other.repeat,'daily');
assert.equal(unsupported.task.repeat,'none');assert.equal(unsupported.task.reminder,'');
assert(unsupported.warnings.some(s=>s.includes('ambiguous')));assert(unsupported.warnings.some(s=>s.includes('repeat')));
assert(unsupported.warnings.some(s=>s.includes('Attachments')));
const records=preview.flatMap(group=>[{kind:'list',value:group.list},...group.rows.map(row=>({kind:'task',value:row.task}))]);
const restored=readBackup(writeBackup(records));
for(const {kind,value} of restored)space[kind].set(value.id,value);
space.task.get(first.id).notes='Locally revised';
const renamed=structuredClone(fixture);renamed.lists[0].displayName='Renamed';renamed.lists[0].tasks[0].title='New source title';
const repeated=await planMicrosoftImport(renamed,space,digest);
assert.deepEqual(repeated.map(g=>g.skipped),[2,1]);assert.equal(repeated[0].list.name,'Home');assert.equal(space.task.get(first.id).notes,'Locally revised');
const moved=renamed.lists[0].tasks.shift();moved.id='post-move-id';renamed.lists[1].tasks.push(moved);
const changed=await planMicrosoftImport(renamed,space,digest);
assert.equal(changed[1].rows.filter(r=>r.possibleMove).length,1);
const duplicate=structuredClone(fixture);duplicate.lists[1].tasks.push(duplicate.lists[0].tasks[0]);
await assert.rejects(planMicrosoftImport(duplicate,space,digest),/twice/);
assert.throws(()=>parseMicrosoftSnapshot('{"lists":[]}'),/snapshot/);
const altInput={exportedFrom:'Microsoft To Do',exportedAt:'2026-03-03T16:00:00Z',lists:[{name:'Planning',tasks:[
  {title:'Same title',notes:'A',dueDate:'2026-03-15',completed:true,starred:true,subtasks:[{title:'First',completed:true}]},
  {title:'Same title',notes:'B',completed:false,subtasks:[]}
]}]};
const altSpace=workspace();
const portable=async()=>planMicrosoftImport(parseMicrosoftSnapshot(JSON.stringify(altInput)),altSpace,digest);
const [alternative]=await portable(),[a,b]=alternative.rows;
assert.notEqual(a.task.id,b.task.id);assert.equal(a.task.due,'2026-03-15');assert.equal(a.task.priority,true);
assert.equal(a.task.completed,Date.parse(altInput.exportedAt));assert(a.warnings.some(w=>w.includes('Completion recorded at export time')));
assert.deepEqual(a.task.steps,[{text:'First',done:true}]);
altSpace.list.set(alternative.list.id,alternative.list);
for(const row of alternative.rows)altSpace.task.set(row.task.id,row.task);
altInput.exportedAt='2026-04-04T02:00:00Z';
assert.equal((await portable())[0].skipped,2);
altInput.lists[0].tasks[1].notes='Updated in source';
assert((await portable())[0].rows[0].possibleMove);

const routes=new Map([
  [graph+'?$top=100',{value:[{id:'A',displayName:'One'}],'@odata.nextLink':graph+'?page=2'}],
  [graph+'?page=2',{value:[{id:'B',displayName:'Two'}]}],
  [graph+'/A/tasks?$top=25&$expand=checklistItems',{value:[{...sourceTask('one'), 'checklistItems@odata.nextLink':graph+'/A/tasks/one/checklistItems?p=2'}]}],
  [graph+'/A/tasks/one/checklistItems?p=2',{value:[{displayName:'second step'}]}],
  [graph+'/B/tasks?$top=25&$expand=checklistItems',400],
  [graph+'/B/tasks?$top=25',{value:[{id:'two',title:'No expanded steps'}]}],
  [graph+'/B/tasks/two/checklistItems',{value:[]}]
]);
const hits=[];
const downloaded=await readMicrosoftTodos(async(url,...args)=>{
  hits.push(url);assert.equal(args.length,0);assert(routes.has(url));
  const page=routes.get(url);return typeof page==='number'?{status:page}:{status:200,body:JSON.stringify(page)};
});
assert.equal(downloaded.lists.length,2);assert.equal(downloaded.lists[0].tasks[0].checklistItems.length,2);
assert.deepEqual(downloaded.lists[1].tasks[0].checklistItems,[]);assert.equal(hits.length,7);
for(const next of ['https://example.com/pages',graph+'/cross-list/tasks',graph+'?$top=100']){
  let calls=0;
  await assert.rejects(readMicrosoftTodos(async()=>{calls++;return {status:200,body:JSON.stringify({value:[],'@odata.nextLink':next})};}),/unexpected|repeated/);
  assert.equal(calls,1);
}
// Exercise the real mobile PKCE parameter construction with a synthetic broker.
globalThis.chrome={webview:{addEventListener(){}}};
const {androidSignIn}=await import('../app/onedrive.js');
const consent=[];
const tokens=await androidSignIn('42fdad43-6ebc-411d-8b78-e119f6703c53',async(command,request)=>{
  if(command==='microsoftTodoSignIn'){
    const params=new URL(request.url).searchParams;
    consent.push(params.get('scope'));assert.equal(params.get('code_challenge_method'),'S256');
    return {state:request.state,code:'synthetic'};
  }
  assert.equal(command,'oneDriveHttp');assert.equal(request.method,'POST');assert.equal(new URL(request.url).host,'login.microsoftonline.com');
  const form=new URLSearchParams(request.body);assert.equal(form.get('grant_type'),'authorization_code');
  consent.push(form.get('scope'));return {status:200,body:JSON.stringify({access_token:'unit',refresh_token:'discard'})};
},true);
assert.deepEqual(consent,['https://graph.microsoft.com/Tasks.Read','https://graph.microsoft.com/Tasks.Read']);
assert.deepEqual(tokens,{access_token:'unit'});
console.log('Microsoft To Do import verified: scopes, pagination, checklists, recurrence, DST, previews, backup fidelity and safe reimport.');
