import assert from 'node:assert/strict';
import {isOverdue,tasksForDay} from '../app/agenda.js';
import {makeTask} from '../app/model.js';

const date='2026-12-05',yesterday='2026-12-04';
const task=(id,fields)=>makeTask(id,{id,...fields});
const tasks=[
  task('missed-deadline',{due:yesterday,dailySelection:date}),
  task('passed-time',{due:date,dueTime:'09:00',planned:date,dailySelection:date}),
  task('current-minute',{due:date,dueTime:'10:00'}),
  task('all-day',{due:date,dailySelection:date}),
  task('choice',{dailySelection:date}),
  task('plan',{planned:date,priority:true}),
  task('missed-plan',{planned:yesterday}),
  task('reminder',{reminder:date+'T11:00'}),
  ...['completed','skipped','deleted'].map(field=>task(field,{due:yesterday,dailySelection:date,[field]:1}))
];
const groups=tasksForDay(tasks,date,{today:true,time:'10:00',carryPlans:true});
const ids=rows=>rows.map(row=>row.id).sort();
assert.deepEqual(ids(groups.overdue),['missed-deadline','passed-time']);
assert.deepEqual(ids(groups.due),['all-day','current-minute']);
assert.deepEqual(ids(groups.picks),['choice']);
assert.deepEqual(ids(groups.planned),['plan']);
assert.deepEqual(ids(groups.missed),['missed-plan']);
assert.deepEqual(ids(groups.reminders),['reminder']);
assert.equal(isOverdue({due:date,dueTime:'10:00'},date,'10:01'),true);
assert.equal(isOverdue({due:'',dueTime:''},date,'10:01'),false);
const calendar=tasksForDay(tasks,date);
assert.deepEqual(ids(calendar.picks),['all-day','choice','missed-deadline','passed-time']);
assert.equal(calendar.overdue.length,0);
