import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readTaskFile} from '../app/phase1.js';
import {readCalendarFile} from '../app/handoff.js';
import {markdownBook,validateCopy} from '../app/shared-copy.js';
import {files,tours} from '../trial/tours.js';

const sample=name=>readFileSync(new URL('../docs/guide/examples/'+name,import.meta.url),'utf8');
assert.deepEqual(readTaskFile(sample('Tasks.csv'),true).map(row=>row.title),
  ['Check planter measurements','Pick up seed envelopes','Label the cuttings']);
const calendar=readCalendarFile(sample('Workshop.ics'));
assert.equal(calendar.skipped,0);
assert.equal(calendar.records.length,1);
assert.equal(calendar.records[0].unsupported,false);
assert.equal(calendar.records[0].task.duration,60);
assert.deepEqual(markdownBook(sample('Herbs.md'),'Herbs').chapters.map(c=>c.title),['Mint','Thyme']);
const ids=new Set(tours.map(t=>t.id));
assert.equal(ids.size,tours.length);
for(const [id,copy] of Object.entries(files)){
  assert(ids.has(id));
  validateCopy(copy);
}
