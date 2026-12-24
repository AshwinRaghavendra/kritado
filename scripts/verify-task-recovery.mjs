import test from 'node:test';
import assert from 'node:assert/strict';
import {taskDraft,taskDraftConflicts,encodeDrafts,parseDrafts} from '../app/drafts.js';
import {localPlan,makeTask,matches,taskMatcher,taskSearchText,quickCapture,repeatForecast,nextOccurrence,readBackup,writeBackup,moveOccurrence} from '../app/model.js';
import {calendarChoices,readCalendarFile} from '../app/handoff.js';
import {chapterTitle,bookMarkdown} from '../app/books.js';
import {markdownBook,readableCopy} from '../app/shared-copy.js';
import {overview,suggestions,suggestedForToday,undatedChoices} from '../app/planning.js';

globalThis.chrome={webview:{addEventListener(){}}};
const {taskEditTransaction,duplicateTask,alarmEdits}=await import('../app/task-editor.js');

test('reused search text follows list renames, task edits and exact references',()=>{
  const cached=taskSearchText(),task=makeTask('Call about INV-54230',{notes:'Tromsø'});
  const match=term=>taskMatcher(term,cached);
  assert.ok(match('trips')(task,'Trips'));
  assert.equal(match('trips')(task,'Work'),false);
  assert.equal(match('INV-5423')(task,'Work'),false);
  assert.ok(match('INV-5423')({...task,title:'Call about INV-5423'},'Work'));
  assert.ok(match('INV-54230')(task,'Work'));
  const multilingual=makeTask('Café कि1 ಕಿ1 కి1');
  assert.ok(match('cafe कि1 ಕಿ1 కి1')(multilingual));
  for(const query of ['कु1','ಕು1','కు1'])assert.equal(match(query)(multilingual),false);
});

test('task drafts keep independent changes and preserve overlapping edits across restart',()=>{
  const initial={values:{notes:['base'],priority:[false],list:['a'],section:['s'],due:['2026-12-12'],dueTime:['14:00']},steps:[]};
  const edit=structuredClone(initial);
  edit.values.notes=['draft'];
  edit.values.dueTime=['15:00'];
  edit.changes={files:[{id:'new'}],removed:['old'],children:[]};
  const draft=taskDraft(initial,edit);
  const recovered=parseDrafts(encodeDrafts(new Map([['task:t',{label:'Draft',snapshot:draft}]]))).get('task:t').snapshot;
  assert.deepEqual(Object.keys(recovered.values).sort(),['due','dueTime','notes']);
  assert.equal(recovered.steps,undefined);
  const current=structuredClone(initial);
  current.values.priority=[true];current.values.list=['b'];current.steps=[{text:'Added on phone',done:true}];
  assert.deepEqual(taskDraftConflicts(current,recovered),[]);
  current.values.due=['2026-12-13'];current.values.notes=['phone'];
  assert.deepEqual(taskDraftConflicts(current,recovered).sort(),['due','dueTime','notes']);
  const task=makeTask('Edit',{attachments:['old','remote']});
  const transaction=taskEditTransaction(task,task,recovered.changes,()=>false);
  assert.deepEqual(transaction.upsert.at(-1).value.attachments,['remote','new']);
  assert.deepEqual(transaction.drop,[{kind:'attachment',id:'old'}]);
  edit.steps=[{text:'Changed on laptop',done:false}];
  assert(taskDraftConflicts(current,taskDraft(initial,edit)).includes('steps'));
});

test('duplicate has its own identity and no earlier notes, skipped state or focus history',()=>{
  const task=makeTask('Walk',{notes:'Route',focusMinutes:40,history:[{title:'Before',notes:'Private'}],
    steps:[{text:'Pack',done:true}],completed:50,skipped:1,series:'past',attachments:['shared']});
  const copy=duplicateTask(task);
  assert.notEqual(copy.id,task.id);assert.equal(copy.notes,'Route');
  assert(!JSON.stringify(copy).includes('Private'));
  assert.equal(copy.focusMinutes,0);assert.equal(copy.skipped,0);assert.equal(copy.completed,0);
  assert.equal(copy.steps[0].done,false);assert.equal(task.steps[0].done,true);
  assert.deepEqual(copy.attachments,['shared']);
});

test('zoned imports preserve primary and extra alarm instants across midnight, DST and edits',()=>{
  const previous=process.env.TZ;
  try{
    process.env.TZ='America/Vancouver';
    const parse=(start,triggers,details=[])=>{
      const lines=['BEGIN:VCALENDAR','VERSION:2.0','BEGIN:VEVENT','UID:test','SUMMARY:Meeting',start,...details,
        ...triggers.flatMap(trigger=>['BEGIN:VALARM','ACTION:DISPLAY','TRIGGER'+trigger,'END:VALARM']),
        'END:VEVENT','END:VCALENDAR'];
      return makeTask('Meeting',readCalendarFile(lines.join('\r\n')).records[0].task);
    };
    const event=parse('DTSTART:20260623T040000Z',[':-PT10M',';VALUE=DATE-TIME:20260623T035500Z']);
    const floating=parse('DTSTART:20260622T210000',[':-PT10M']);
    const dst=parse('DTSTART:20260308T100500Z',[':-PT10M']);
    const fromEnd=parse('DTSTART:20260623T040000Z',[';RELATED=END:-PT10M'],['DURATION:PT30M']);
    assert.equal(dst.reminder,'2026-03-08T01:55');
    assert.equal(event.reminder,'2026-06-22T20:50');
    process.env.TZ='Asia/Kolkata';
    const restored=readBackup(writeBackup([{kind:'task',value:event}]))[0].value;
    const view=localPlan(restored);
    assert.equal(view.planned,'2026-06-23');assert.equal(view.plannedTime,'09:30');
    assert.equal(view.reminder,'2026-06-23T09:20');assert.deepEqual(view.extraReminders,['2026-06-23T09:25']);
    assert.equal(localPlan(dst).reminder,'2026-03-08T15:25');
    assert.equal(localPlan(fromEnd).reminder,'2026-06-23T09:50');
    assert.equal(localPlan(floating).reminder,'2026-06-22T20:50');
    assert.equal(calendarChoices(restored).find(item=>item.key==='reminder').time,'09:20');
    const edits=alarmEdits(restored,[{value:'2026-06-23T08:00',defaultValue:view.reminder},
      {value:view.extraReminders[0],defaultValue:view.extraReminders[0]}]);
    assert.equal(edits.calendarAlarms.length,1);
    process.env.TZ='America/Vancouver';
    assert.equal(localPlan({...restored,...edits}).reminder,'2026-06-23T08:00');
    assert.equal(localPlan({...restored,...edits}).extraReminders[0],'2026-06-22T20:55');
    assert.equal(moveOccurrence(restored,'2026-06-24','this',true).calendarAlarms,undefined);
    assert(!nextOccurrence({...restored,repeat:'daily'}).calendarAlarms);
    assert.throws(()=>readBackup(writeBackup([{kind:'task',value:{...event,calendarAlarms:[{local:event.reminder,instant:0}]}}])));
  }finally{
    if(previous===undefined)delete process.env.TZ;else process.env.TZ=previous;
  }
});

test('all six weeks of a calendar grid agree with day view, including skipped missed dates',()=>{
  const t=makeTask('Run',{repeat:'daily',planned:'2026-12-12'});
  const show=(first,last)=>repeatForecast([t],first,last,'2026-12-12');
  const grid=show('2026-12-27','2027-02-06');
  assert.equal(grid.size,42);
  for(const day of ['2027-01-27','2027-01-31','2027-02-06'])assert.deepEqual(grid.get(day),show(day,day).get(day));
  const missed={...t,planned:'2026-12-01',missed:'next',repeatCount:3};
  const forecast=repeatForecast([missed],'2026-12-12','2026-12-31','2026-12-12');
  const one=nextOccurrence(missed,'2026-12-12'),two=nextOccurrence(one,'2026-12-12');
  assert.deepEqual([...forecast.keys()],[one.planned,two.planned]);
});

test('book export and editable copy keep authored headings within their chapters',()=>{
  const a={title:'Trip',body:'Walk\n## Lunch\nFood\n# Return\n<!-- kritado-chapter-1 -->'};
  const b={body:'[[file:fileId]]\nPicture',attachments:['fileId']};
  assert.equal(chapterTitle(b),'Picture');
  const markdown=bookMarkdown({name:'Reading',entries:{a:1,b:2}},new Map([['a',a],['b',b]]));
  assert(!markdown.includes('fileId'));
  const book=markdownBook(markdown,'Import');
  assert.deepEqual(book.chapters.map(c=>c.title),['Trip','Picture']);
  assert.equal(book.chapters[0].parts[0].text,a.body);
  assert.equal(markdownBook(readableCopy(book,true),'Import').chapters.length,2);
});

test('typed references match exactly while word typos, multilingual tags and literal chips work',()=>{
  const t=makeTask('Invoice 2043 INV-8821');
  assert.equal(matches(t,'invoice 2042'),false);
  assert.equal(matches(t,'INV-882'),false);
  assert.equal(matches(t,'invoce 2043'),true);
  const line='Read #पूजा #ಬೆಳಗ್ಗೆ @होम #cafe\u0301 #café';
  const lists=[{name:'होम',id:'home'}],parsed=quickCapture(line,lists);
  assert.equal(parsed.list,'home');
  assert.deepEqual(parsed.tags,['पूजा','ಬೆಳಗ್ಗೆ','café']);
  for(const field of parsed.fields)assert.equal(line.slice(field.start,field.end),field.source);
  assert.equal(quickCapture(line,lists,[parsed.fields[0].key]).title,'Read #पूजा');
});

test('Not today is honored in all suggestion views but expires tomorrow',()=>{
  const today='2026-12-12',tomorrow='2026-12-13';
  const t=makeTask('Buy tea',{priority:true,dismissedDay:today});
  assert.equal(suggestions(overview([t],today,today),today,'show').length,0);
  assert.equal(undatedChoices([t],today).length,0);
  assert.equal(suggestedForToday(t,today,tomorrow,'show'),false);
  assert.equal(suggestedForToday(t,tomorrow,tomorrow,'show'),true);
});
