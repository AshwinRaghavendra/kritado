import test from 'node:test';
import assert from 'node:assert/strict';
import {joinJournalExport,readCalendarFile,sharedContent,taskNotesMarkdown,taskNotesText} from '../app/handoff.js';
import {journalBodyHtml,journalDetailsText} from '../app/journal-format.js';
import {makeTask,makeJournal,readBackup,shiftDay,writeBackup} from '../app/model.js';

import {protectBackup,unlockBackup} from '../app/backup.js';

test('calendar import keeps folded descriptions and quoted parameter values separate',()=>{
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
});

test('plain journal text escapes markup',()=>{
  assert.equal(journalBodyHtml('A < B & C',false),'<p class="journal-literal">A &lt; B &amp; C</p>');
});

test('legacy fields are removed on creation, backup and restore without losing current content',()=>{
  const retired={place:'Old location',mood:3,trackers:[{name:'Pages',value:'15'}],favorite:true};
  const entry=makeJournal('2026-12-03',{body:'Waiting for the train.',...retired});
  for(const key of Object.keys(retired))assert(!Object.hasOwn(entry,key));
  const oldTaskFields={grocery:'2 bags',aisle:'A4',fields:[{name:'Booking',value:'AB123'}]};
  const task=makeTask('Flour',{id:'flour',...oldTaskFields});
  const oldRows=[{kind:'task',value:{...task,...oldTaskFields,notes:'Whole wheat',tags:['baking']}},
    {kind:'list',value:{id:'shop',name:'Shop',grocery:true,favorite:true,sections:['Pantry']}},
    {kind:'template',value:{id:'shop-template',name:'Shop',list:{grocery:true,sections:['Pantry']},items:[{title:'Flour',...oldTaskFields}]}},
    {kind:'journal',value:{...entry,...retired}}];
  for(const key of Object.keys(oldTaskFields))assert(!Object.hasOwn(task,key));
  const readable=writeBackup(oldRows);
  for(const result of [JSON.parse(readable).records,readBackup(JSON.stringify({format:'kritado',version:1,records:oldRows}))]){
    const [flour,list,template,journal]=result.map(r=>r.value);
    assert.equal(journal.body,entry.body);
    assert.deepEqual(journalDetailsText(journal,()=>''),journalDetailsText(entry,()=>''));
    assert.equal(flour.notes,'Whole wheat');assert.deepEqual(flour.tags,['baking']);
    assert(list.favorite);assert.deepEqual(template.list.sections,[{id:'Pantry',name:'Pantry'}]);
    for(const key of Object.keys(oldTaskFields)){
      assert(!Object.hasOwn(flour,key));assert(!Object.hasOwn(template.items[0],key));
    }
    assert(!Object.hasOwn(list,'grocery'));assert(!Object.hasOwn(template.list,'grocery'));
    for(const key of Object.keys(retired))assert(!Object.hasOwn(journal,key));
  }
});

test('task exports preserve checklist states and escape Markdown',()=>{
  const rows=[{listId:'home',title:'Write',notes:'A&B',steps:[{text:'Outline',done:false}]},
    {listId:'home',title:'Send',completed:123}];
  const names=()=> 'Home';
  assert.equal(taskNotesText(rows,names,names),'Kritado task export\n\nWrite\nStatus: Open\nList: Home\n\nNotes\nA&B\n\nChecklist\n[ ] Outline\n\n--------------------\n\nSend\nStatus: Completed\nList: Home\n\n--------------------\n');
  assert.equal(taskNotesMarkdown(rows,names,names),'# Kritado task export\n\n## Home\n\n### Write\n\n- **Status** Open\n\n#### Notes\n\nA&amp;B\n\n#### Checklist\n\n- [ ] Outline\n\n### Send\n\n- **Status** Completed\n');
});

test('journal export stops reading at its UTF-8 byte budget',()=>{
  let parsed=0;
  function* snippets(){
    for(const value of ['日','é','next']){parsed++;yield value;}
  }
  assert.equal(joinJournalExport(['日','é'],'\n',6),'日\né');
  assert.throws(()=>joinJournalExport(snippets(),'\n',5),/too large/i);
  assert.equal(parsed,2,'Stop consuming the export once the UTF-8 budget is exhausted.');
});

const shortPassword='sample backup passphrase';
test('a small protected backup remains readable in the original format',async()=>{
  const backup=writeBackup([{kind:'journal',value:makeJournal('2026-12-03',{body:'Waiting for the train.'})}]);
  const small=await protectBackup(backup,shortPassword);
  assert.equal(small[7],1);
  assert.equal(await unlockBackup(small,shortPassword),backup);
});

test('a protected workspace over 48 MiB round trips and rejects the wrong passphrase',async()=>{
  const body='Journal writing. '.repeat(2250);
  const journalRows=Array.from({length:1400},(_,index)=>({
    kind:'journal',value:makeJournal(shiftDay('2020-01-01',index),{id:'j:large'+index,body})
  }));
  const large=writeBackup(journalRows);
  assert(Buffer.byteLength(large)>48*1024*1024);
  const encrypted=await protectBackup(large,shortPassword);
  assert.equal(encrypted[7],2);
  assert.equal(await unlockBackup(encrypted,shortPassword),large);
  await assert.rejects(unlockBackup(encrypted,'incorrect passphrase'));
});
