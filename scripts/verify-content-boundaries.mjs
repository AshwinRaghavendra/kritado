import assert from 'node:assert/strict';
import {joinJournalExport,readCalendarFile,sharedContent,taskNotesMarkdown,taskNotesText} from '../app/handoff.js';
import {journalBodyHtml,journalDetailsText} from '../app/journal-format.js';
import {makeJournal,readBackup} from '../app/model.js';

const calendar=['BEGIN:VCALENDAR','BEGIN:VEVENT','UID:project-review','DTSTART;VALUE=DATE:20261128',
  'X-APP-COLOR:blue','SUMMARY;LANGUAGE=en;X-LABEL="local:time":Project: review',
  'DESCRIPTION:Bring the notebook',' and pen','END:VEVENT','END:VCALENDAR'].join('\r\n');
const {records,skipped}=readCalendarFile(calendar);
assert.equal(skipped,0);
assert.equal(records.length,1);
assert.equal(records[0].task.title,'Project: review');
assert.equal(records[0].task.notes,'Bring the notebookand pen');
assert.equal(records[0].task.planned,'2026-11-28');
assert.equal(sharedContent({text:calendar,mime:'text/calendar'}).calendar,calendar);
assert.equal(journalBodyHtml('A < B & C',false),'<p class="journal-literal">A &lt; B &amp; C</p>');
const retired={place:'Old location',mood:3,trackers:[{name:'Pages',value:'15'}],favorite:true};
const entry=makeJournal('2026-12-03',{body:'Waiting for the train.',...retired});
for(const key of Object.keys(retired))assert(!Object.hasOwn(entry,key));
const backup=JSON.stringify({format:'kritado',version:1,records:[{kind:'journal',value:{...entry,...retired}}]});
const recovered=readBackup(backup)[0].value;
for(const [key,value] of Object.entries(retired))assert.deepEqual(recovered[key],value);
assert.deepEqual(journalDetailsText(recovered,()=>''),journalDetailsText(entry,()=>''));

const rows=[{listId:'home',title:'Write',notes:'A&B',steps:[{text:'Outline',done:false}]},
  {listId:'home',title:'Send',completed:123}];
const names=()=> 'Home';
assert.equal(taskNotesText(rows,names,names),'Kritado task export\n\nWrite\nStatus: Open\nList: Home\n\nNotes\nA&B\n\nChecklist\n[ ] Outline\n\n--------------------\n\nSend\nStatus: Completed\nList: Home\n\n--------------------\n');
assert.equal(taskNotesMarkdown(rows,names,names),'# Kritado task export\n\n## Home\n\n### Write\n\n- **Status** Open\n\n#### Notes\n\nA&amp;B\n\n#### Checklist\n\n- [ ] Outline\n\n### Send\n\n- **Status** Completed\n');
let parsed=0;
function* snippets(){
  for(const value of ['日','é','next']){parsed++;yield value;}
}
assert.equal(joinJournalExport(['日','é'],'\n',6),'日\né');
assert.throws(()=>joinJournalExport(snippets(),'\n',5),/too large/i);
assert.equal(parsed,2,'Stop consuming the export once the UTF-8 budget is exhausted.');
console.log('Verified calendar property isolation, literal journal text, and bounded task and journal exports.');
