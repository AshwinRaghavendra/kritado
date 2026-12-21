import test from 'node:test';
import assert from 'node:assert/strict';
import {Journal} from '../app/journal.js';
import {makeTask,weekStart,shiftDay} from '../app/model.js';
import {dailyBrief,overview} from '../app/planning.js';
import {createPlanningPanel} from '../app/planning-panel.js';
import {bookMarkdown,chapterTitle} from '../app/books.js';
import {previewSlice} from '../app/ui.js';

const day='2026-12-17',yesterday=shiftDay(day,-1),tomorrow=shiftDay(day,1);
const task=(id,options)=>makeTask(id,{id,...options});
function entries(){
  const rows=['personal','book','deleted','memory','old-book'].map((name,i)=>({
    id:'j:'+name,created:i+1,day:i<3?day:'2025-12-17',body:'<'+name+'>',
    deleted:name==='deleted'?1:0,bookOnly:name.includes('book')
  }));
  const journal=new Journal(new Map(rows.map(e=>[e.id,e])));
  journal.rebuild();
  journal.start(day,{id:'j:draft',title:'Unsaved'});
  return journal;
}
function summary(tasks,options={}){
  return dailyBrief(overview(tasks,day,weekStart(day)),day,{
    today:day,minute:'11:00',carry:'show',home:'tasks',...options
  });
}

test('Daily brief counts work once across picks, plans, timed deadlines, reminders and future deadlines',()=>{
  const tasks=[
    task('missed',{planned:yesterday,duration:10}),
    task('urgent',{due:day,dueTime:'10:00',planned:day,dailySelection:day,duration:20}),
    task('today',{due:day,dueTime:'12:00',duration:5}),
    task('remind',{reminder:day+'T10:00'}),
    task('picked',{dailySelection:day,due:tomorrow,duration:15}),
    task('upcoming',{due:shiftDay(day,7)}),
    task('far',{due:shiftDay(day,8)}),
    task('skipped',{due:day,skipped:1}),
    task('deleted',{due:day,deleted:1}),
    task('completed',{completed:Date.parse('2026-12-18T03:00Z'),completedLocal:'2026-12-17T19:00:00.000-08:00',focusMinutes:25}),
    task('earlier',{completed:Date.parse(yesterday+'T06:00Z'),focusMinutes:10})
  ];
  const report=summary(tasks);
  assert.deepEqual(report.attention.map(t=>t.id),['urgent','today','missed']);
  assert.deepEqual(report.scheduled.map(t=>t.id),['picked','remind']);
  assert.deepEqual(report.upcoming.map(t=>t.id),['upcoming']);
  assert.equal(report.open.length,5);
  assert.equal(report.minutes,50);
  assert.equal(report.unknown,1);
  assert.deepEqual(report.completed.map(t=>t.id),['completed']);
  assert.equal(report.focus,25);
  assert.equal(summary(tasks,{carry:'hide'}).missed,0);
  for(const today of [tomorrow,yesterday]){
    const calendar=summary(tasks,{today});
    assert.equal(calendar.missed,0);
    assert.equal(calendar.upcoming.length,0);
    assert.deepEqual(calendar.attention.map(t=>t.id),['urgent','today']);
  }
});

test('Briefs never read beyond task or journal scope and omit hidden, deleted and unsaved entries',()=>{
  const journal=entries();
  const panel=createPlanningPanel({
    tasks:()=>{throw Error('Journal only read tasks');},calendarWeekStart:weekStart,
    preferences:()=>({home:'journal',journalPreviews:true}),journal
  });
  const before=[...journal.records.keys()];
  const html=panel.briefHtml(day,'all','both');
  assert.match(html,/&lt;personal&gt;/);
  assert.match(html,/&lt;memory&gt;/);
  assert.doesNotMatch(html,/book|deleted|Unsaved|Tasks completed/);
  assert.doesNotMatch(panel.briefText(day),/book|deleted|Unsaved/);
  assert.deepEqual([...journal.records.keys()],before);
  assert.equal(journal.blank.size,1);
  const privatePanel=createPlanningPanel({tasks:()=>[],calendarWeekStart:weekStart,
    preferences:()=>({home:'both',journalPreviews:false}),journal});
  assert.doesNotMatch(privatePanel.briefText(day),/<personal>/);
  assert.doesNotMatch(privatePanel.briefHtml(day),/&lt;personal&gt;/);
  assert.match(privatePanel.briefText(day),/Journal entry/);
  const tasksOnly=createPlanningPanel({
    tasks:()=>[task('due',{due:day})],calendarWeekStart:weekStart,preferences:()=>({home:'tasks'})
  });
  assert.doesNotMatch(tasksOnly.briefHtml(day,'all','journal'),/brief-save|brief-entry/);
  assert.match(tasksOnly.briefHtml(day),/data-id="due"/);
});

test('Untitled journal previews, Daily brief drafts and book headings keep complete Unicode characters',()=>{
  const journal=entries();
  const entry=journal.records.get('j:personal');
  const panel=createPlanningPanel({tasks:()=>[],calendarWeekStart:weekStart,
    preferences:()=>({home:'journal',journalPreviews:true}),journal});
  for(const length of [118,119]){
    const prefix='x'.repeat(length);
    entry.body=prefix+'🌲trail';
    const expected=length===118?prefix+'🌲':prefix;
    assert.equal(chapterTitle(entry),expected);
    assert(panel.briefText(day).includes('• '+expected+' · '));
    const markdown=bookMarkdown({name:'Walks',entries:{[entry.id]:1}},journal.records);
    assert(markdown.includes('## '+expected+'\n\n'+entry.body));
  }
  assert.equal(previewSlice('🌳trail🌲',1,8),'trail');
});

test('Daily snapshots include collapsed items and respect the active list, date and calendar layer',()=>{
  const journal=entries();
  const rows=Array.from({length:24},(_,i)=>task('Work '+i,{listId:'work',due:day}));
  rows.push(task('Private',{due:day}),task('Tomorrow',{due:tomorrow}));
  const panel=createPlanningPanel({tasks:()=>rows,calendarWeekStart:weekStart,preferences:()=>({home:'both',journalPreviews:true}),journal});
  const selected=panel.briefHtml(day,'work');
  assert.match(selected,/data-action="brief-more"/);
  assert.match(selected,/data-action="brief-save"/);
  const text=panel.briefText(day,'work');
  assert.equal(text.match(/• Work \d+ ·/g)?.length,24);
  assert.doesNotMatch(text,/… and \d+ more/);
  assert.match(text,/<personal>/);
  assert.doesNotMatch(text,/Private|Tomorrow|book/);
  assert.doesNotMatch(panel.briefText(day,'all','tasks'),/personal/);
  assert.doesNotMatch(panel.briefText(day,'all','journal'),/Private|Work/);
});
