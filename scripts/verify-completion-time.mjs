import test from 'node:test';
import assert from 'node:assert/strict';
import {completionDay,completionFields,completionTime} from '../app/record-time.js';
import {makeTask,calendarIndex,writeBackup,readBackup} from '../app/model.js';
import {calendarStream} from '../app/activity.js';

test('completion stays on the original local day across calendar, backup and travel',()=>{
  const local='2026-12-05T23:50:00.000-08:00',stamp=Date.parse(local);
  const task=makeTask('Pack for the train',{completed:stamp,completedLocal:local});
  const [row]=readBackup(writeBackup([{kind:'task',value:task}]));
  assert.equal(completionDay(row.value),'2026-12-05');
  assert.equal(calendarIndex([row.value],true).get('2026-12-05').done.length,1);
  assert.equal(calendarStream('2026-12-05',[row.value],[])[0].clock,'23:50');
  assert.equal(completionTime({completed:stamp}),new Date(stamp).toISOString());
  assert.equal(Date.parse(completionFields(stamp).completedLocal),stamp);
  assert.equal(completionFields(0).completedLocal,null);
});
