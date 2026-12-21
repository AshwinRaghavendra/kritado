import assert from 'node:assert/strict';
import {Journal,journalHasContent,withJournalRevision} from '../app/journal.js';
import {encodeDrafts,journalDraftSnapshot,parseDrafts,readJournalDraft,retainedOnRestore} from '../app/drafts.js';
import {makeTask,makeJournal,nextOccurrence,disposableOccurrence,undoTaskChange,readBackup,writeBackup,migrateBookReferences,bookMigrationBatches} from '../app/model.js';
import {MAX_JOURNAL_BODY,MAX_BOOK_ENTRIES} from '../app/phase1.js';
import {journalArticle,journalBodyHtml,journalEscape,journalHtml} from '../app/journal-format.js';
import {journalText} from '../app/handoff.js';

const stamp=Date.UTC(2026,10,1), day='2026-11-01';
{
  const rows=new Map(Array.from({length:80},(_,i)=>{
    const item=makeJournal(day,{title:'Chapter '+i,bookOnly:true,id:'j:'+String(i).padStart(2,'0'),created:stamp});
    return [item.id,item];
  }));
  const picker=new Journal(rows);
  picker.rebuild();
  let visits=0;
  const firstPage=()=>picker.search('chapter','','',41,()=>{visits++;return true;},{includeBookOnly:true});
  const page=firstPage();
  assert.equal(visits,41);
  assert.equal(page[0].id,'j:79');
  const changed={...page[0],title:'Updated'};
  rows.set(changed.id,changed);
  picker.recordChanged(page[0],changed);
  assert.equal(firstPage()[0].id,'j:78');
  assert.deepEqual(picker.search(''),[]);
}
const pendingDrafts=new Map(['capture','share:abc','inline:scope:all','task:old','journal:j:old'].map(id=>[id,{label:id}]));
assert.deepEqual([...parseDrafts(encodeDrafts(retainedOnRestore(pendingDrafts))).keys()],['capture','share:abc','inline:scope:all']);
assert.equal(pendingDrafts.size,5,'A failed restore can keep the complete original draft map.');
{
  const records=new Map(),bookId='b:'+crypto.randomUUID(),writes=[];
  const library=new Journal(records,async(value,files,target)=>{
    writes.push({value,target});
    library.recordChanged(records.get(value.id),value);
    records.set(value.id,value);
  },()=>{});
  const chapter=library.start(day,{bookOnly:true},bookId),id=chapter.id,key='journal:'+id;
  assert.deepEqual(library.entries(day),[]);
  library.input(id,'Hello 🌱','Garden');
  library.setMetadata(id,'taskIds',['seeds']);
  const draft=JSON.parse(JSON.stringify({journal:journalDraftSnapshot(library.pending.get(id))}));
  library.discardDraft(id);library.discardBlank(id);
  assert.equal(library.restoreDraft(readJournalDraft(key,draft)),id);
  assert(await library.saveDraft(id));
  assert.equal(writes[0].target,bookId);
  assert.equal(writes[0].value.bookOnly,true);
  assert(!Object.hasOwn(writes[0].value,'targetBookId'));
  library.input(id,'Hello, world 🌱');
  assert.throws(()=>library.setBookOnly(id,false),/draft/);
  assert(await library.saveDraft(id));
  assert.equal(writes[1].target,undefined);
  const saved=records.get(id), restored=withJournalRevision(saved,saved.history[0]);
  assert.equal(restored.bookOnly,true);
  assert.equal(restored.body,'Hello 🌱');
  const backup=writeBackup([{kind:'journal',value:restored}]);
  assert.equal(JSON.parse(backup).version,2,'An older reader must reject chapters it would expose.');
  assert.equal(JSON.parse(writeBackup([{kind:'journal',value:restored}],false)).version,2);
  assert.throws(()=>readBackup(backup.replace('"version":2','"version":99')),/backup/);
  const [orphan]=readBackup(backup);
  assert.equal(orphan.value.bookOnly,true,'Removal of the last membership must never make an entry personal.');
  assert.throws(()=>readBackup(backup.replace('"bookOnly":true','"bookOnly":"true"')),/visibility/);
  const personal=makeJournal(day,{title:'Garden',body:'On the terrace',taskIds:['seeds'],created:stamp});
  assert.equal(JSON.parse(writeBackup([{kind:'journal',value:personal}])).version,1);
  records.set(personal.id,personal);
  library.rebuild();
  assert.equal(library.datedCount(day),1);
  assert.deepEqual(library.entries(day),[personal]);
  assert.deepEqual(library.references('seeds'),[personal]);
  assert.deepEqual(library.search('Garden'),[personal]);
  assert.deepEqual(library.search('🌱','','',1,()=>true,{includeBookOnly:true}),[saved]);
  await library.writeEntry(library.setBookOnly(id,false));
  assert(!Object.hasOwn(records.get(id),'bookOnly'));
  assert.equal(library.datedCount(day),2);
  assert.equal(library.references('seeds').length,2);
  await library.writeEntry(library.setBookOnly(id,true));
  assert.deepEqual(library.search('🌱'),[]);
  assert.equal(library.datedCount(day),1);
  assert.deepEqual(library.references('seeds'),[personal]);
  library.input(id,'A later private edit');
  const edit=JSON.parse(JSON.stringify({journal:journalDraftSnapshot(library.pending.get(id))}));
  library.discardDraft(id);
  assert.equal(library.restoreDraft(readJournalDraft(key,edit)),id);
  assert.equal(library.editing(id).bookOnly,true);
  const changed={...records.get(id)};
  delete changed.bookOnly;
  await library.writeEntry(changed);
  assert.equal(library.status(id),'conflict');
  assert.equal(await library.saveDraft(id),false);
  const copy=library.startConflictCopy(id);
  assert(await library.saveDraft(copy.id));
  assert.equal(records.get(copy.id).bookOnly,true);
  assert.equal(records.get(copy.id).body,'A later private edit');
  assert.deepEqual(library.search('private'),[]);
  library.discardDraft(id);
  records.delete(id);
  const rescued=library.restoreDraft(readJournalDraft(key,edit));
  assert(rescued&&rescued!==id);
  assert.equal(library.editing(rescued).bookOnly,true);
}
{
  const book={kind:'book',value:{id:'b:'+crypto.randomUUID(),name:'Kitchen herbs'}};
  const chapters=Array.from({length:23},(_,i)=>({kind:'journal',value:{
    ...makeJournal(day,{title:'Prayer '+i,body:'श्री गुरुभ्यो नमः ।\n\nಓಂ ಶಾಂತಿಃ ॥'}),
    bookId:book.value.id,chapterOrder:i*1024
  }}));
  const restored=readBackup(writeBackup([...chapters,book]));
  const savedBook=restored.at(-1), entries=restored.slice(0,-1);
  assert.deepEqual(savedBook.value.entries,Object.fromEntries(chapters.map(({value})=>[value.id,value.chapterOrder])));
  assert.deepEqual(entries.map(row=>row.value),chapters.map(({value:{bookId,chapterOrder,...entry}})=>entry));
  assert.deepEqual(migrateBookReferences(restored),[]);
  const second={kind:'book',value:{...savedBook.value,id:'b:'+crypto.randomUUID()}};
  const shared=[savedBook,second,...entries];
  assert.deepEqual(readBackup(writeBackup(shared)),shared);
  const dated=makeJournal(day,{body:'Today I practised the first verse.'});
  const records=new Map([dated,...entries.map(row=>row.value)].map(entry=>[entry.id,entry]));
  const library=new Journal(records,async()=>{},()=>{});
  library.rebuild();
  assert.equal(library.datedCount(day),24);
  assert.deepEqual(new Set(library.entries(day).map(entry=>entry.id)),new Set(records.keys()));
  assert.equal(library.search('गुरुभ्यो').length,chapters.length);
  const {value:entry}=chapters[0], key='journal:'+entry.id;
  const draft=journalDraftSnapshot({entry,wasSaved:false,body:entry.body+'\nಓಂ',title:entry.title,formatted:false});
  const reopened=readJournalDraft(key,{journal:draft});
  assert(!Object.hasOwn(reopened.entry,'bookId')&&!Object.hasOwn(reopened.entry,'chapterOrder'));
  assert.equal(reopened.body,draft.body);
  const recovered=readBackup(writeBackup(chapters))[0].value;
  assert.equal(recovered.body,entry.body);
  assert(!Object.hasOwn(recovered,'bookId')&&!Object.hasOwn(recovered,'chapterOrder'));
  assert.throws(()=>writeBackup([{kind:'journal',value:{...entry,bookId:'not-a-book'}}]),/book ID/);
  assert.throws(()=>writeBackup([{...book,value:{...book.value,entries:{[entry.id]:-1}}}]),/book entry/);
  assert.deepEqual(readBackup(writeBackup([savedBook]))[0].value.entries,{});
  assert.throws(()=>writeBackup([{...book,value:{...book.value,name:' '}}]),/Invalid journal book/);
  const old=[book,...Array.from({length:MAX_BOOK_ENTRIES+2},(_,i)=>({kind:'journal',value:{
    ...entry,id:'j:overflow-'+i,chapterOrder:(MAX_BOOK_ENTRIES+1-i)*1024
  }}))];
  const volumes=readBackup(writeBackup(old)).filter(row=>row.kind==='book');
  assert.equal(volumes.length,2);
  assert.deepEqual(Object.values(volumes[0].value.entries),Array.from({length:MAX_BOOK_ENTRIES},(_,i)=>i*1024));
  assert.deepEqual(Object.keys(volumes[1].value.entries),['j:overflow-1','j:overflow-0']);
  const local=new Map(old.map(row=>[row.value.id,row]));
  const firstBatch=bookMigrationBatches(migrateBookReferences(old)).next().value;
  for(const row of firstBatch)local.set(row.value.id,row);
  for(const row of migrateBookReferences([...local.values()]))local.set(row.value.id,row);
  assert.deepEqual(volumes.map(row=>local.get(row.value.id)),volumes);
  assert.deepEqual(migrateBookReferences([...local.values()]),[]);
}
{
  const paragraph='I walked back from the market carrying the pears in my coat pockets.\nThere was enough light left to take the long way home.\n\n';
  const ending='\n\nI left a note by the café window for Zoë.\nÀ demain, ありがとう 🌙';
  const diary=paragraph.repeat(Math.ceil(MAX_JOURNAL_BODY/paragraph.length)).slice(0,MAX_JOURNAL_BODY-ending.length)+ending;
  const rows=new Map();
  const reopen=()=>{
    const store=new Journal(rows,async record=>{
      store.recordChanged(rows.get(record.id),record);
      rows.set(record.id,record);
    },()=>{});
    store.rebuild();return store;
  };
  const writer=reopen(), {id}=writer.start(day), key='journal:'+id;
  assert(writer.input(id,diary));
  assert(!writer.input(id,diary+'!'));
  assert.throws(()=>makeJournal(day,{body:diary+'!'}),/length limit/);
  const checkpoint={label:day,journal:journalDraftSnapshot(writer.pending.get(id))};
  const reopened=parseDrafts(encodeDrafts(new Map([[key,checkpoint]])));
  const reader=reopen();
  assert.equal(reader.restoreDraft(readJournalDraft(key,reopened.get(key))),id);
  assert.equal(reader.text(id),diary);
  assert.equal(await reader.saveDraft(id),true);
  const revised=diary.replace('pears','plums');
  assert(reader.input(id,revised));
  assert.equal(await reader.saveDraft(id),true);
  assert.deepEqual(reader.search('ありがとう 🌙').map(entry=>entry.id),[id]);
  const saved=rows.get(id);
  const backedUp=readBackup(writeBackup([{kind:'journal',value:saved}]))[0].value;
  assert.equal(backedUp.body,revised);
  assert.equal(backedUp.history[0].body,diary);
  assert.equal(withJournalRevision(backedUp,backedUp.history[0]).body,diary);
  assert(journalText([saved],false,()=>'Diary').includes(revised));
  assert(journalText([saved],true,()=>'Diary').includes(revised.replaceAll('\n','  \n')));
  const literal=journalBodyHtml(revised,false);
  assert(literal.split('<p class="journal-literal">').length>20);
  assert.equal(literal.replace(/<\/?p(?: class="journal-literal")?>/g,''),journalEscape(revised));
  assert(journalArticle(saved,'Diary',()=>'').includes(literal));
  assert(journalHtml([saved],()=>'Diary',()=>'').includes(literal));
  assert.equal(journalBodyHtml('one\r\ntwo\r\n\r\n\r\nthree',false),
    '<p class="journal-literal">one\ntwo\n\n\n</p><p class="journal-literal">three</p>');
}
const entry=makeJournal(day,{created:stamp,updated:stamp,title:'Budget',body:'Budget review',formatted:false});
let edited=entry;
for(let i=1;i<=12;i++)edited=withJournalRevision(edited,{body:'Revision '+i},stamp+i);
assert.deepEqual(edited.history.map(h=>h.body),[11,10,9,8,7,6].map(i=>'Revision '+i));
const renamed=withJournalRevision(edited,{title:'Next quarter',formatted:true},stamp+13);
const restored=withJournalRevision(renamed,renamed.history[0],stamp+14);
assert.equal(restored.title,edited.title);
assert.equal(restored.formatted,false);
assert.deepEqual(restored.history[0],{at:renamed.updated,title:'Next quarter',body:'Revision 12',formatted:true});
assert.equal(withJournalRevision(restored,{body:restored.body}),restored);
const legacy=withJournalRevision(renamed,{at:stamp,body:'Legacy checkpoint'});
assert.equal(legacy.body,'Legacy checkpoint');
assert.equal(legacy.title,renamed.title);
assert.equal(legacy.formatted,true);
const cleared=withJournalRevision(entry,{title:'',body:''},stamp+1);
assert(journalHasContent(cleared),'A saved entry with recoverable versions belongs in the library.');
const library=new Journal(new Map([[cleared.id,cleared]]),()=>{},()=>{});
library.rebuild();
assert.deepEqual(library.search(''),[cleared]);
const retiredOnly={...makeJournal(day),mood:4,place:'Former place',favorite:true,trackers:[{name:'Km',value:'3'}]};
library.records.set(retiredOnly.id,retiredOnly);library.rebuild();
assert.equal(library.byDay.get(day).has(retiredOnly.id),false);
assert.equal(library.records.has(retiredOnly.id),true);

const records=new Map([[entry.id,entry]]);
const started=Promise.withResolvers(),release=Promise.withResolvers();
let writes=0,failNext=false;
const journal=new Journal(records,async value=>{
  if(++writes===1){started.resolve();await release.promise;}
  if(failNext){failNext=false;throw Error('Temporary write failure');}
  const before=records.get(value.id);
  records.set(value.id,value);
  journal.recordChanged(before,value);
},()=>{});
journal.rebuild();
const id=entry.id;
journal.input(id,'First edit','New title',true);
assert.equal(journal.status(id),'dirty');
await new Promise(resolve=>setTimeout(resolve,900)); // Past the former autosave delay.
assert.equal(await journal.flush(id),false);
assert.equal(await journal.flushAll(),false);
assert.equal(writes,0);
assert.equal(records.get(id),entry);
assert.deepEqual(journal.search('New title'),[]);
const firstWrite=journal.saveDraft(id);
await started.promise;
assert.equal(journal.status(id),'saving');
journal.input(id,'Second edit');
release.resolve();
await firstWrite;
assert.equal(records.get(id).body,'First edit');
assert.equal(journal.text(id),'Second edit');
assert.equal(journal.status(id),'dirty');
assert.equal(await journal.flushAll(),false);
assert.equal(writes,1);
journal.discardDraft(id);
assert.equal(journal.text(id),'First edit');
assert.equal(journal.formatted(id),true);
assert.equal(journal.status(id),'saved');

failNext=true;
journal.input(id,'Retry this edit');
assert.equal(await journal.saveDraft(id),false);
assert.equal(journal.status(id),'failed');
assert.equal(await journal.flushAll(),false);
assert.equal(records.get(id).body,'First edit');
assert.equal(journal.text(id),'Retry this edit');
assert.equal(await journal.saveDraft(id),true);
assert.deepEqual(journal.search('retry').map(row=>row.id),[id]);

// Another device edited the same field while our draft was open.
const beforeSync=records.get(id);
journal.input(id,'Local edit');
const fromPeer=withJournalRevision(beforeSync,{body:'Remote edit',title:'Remote title'});
records.set(id,fromPeer);
journal.recordChanged(beforeSync,fromPeer);
assert.equal(await journal.saveDraft(id),false);
assert.equal(journal.status(id),'conflict');
assert.equal(records.get(id),fromPeer);
assert.equal(journal.text(id),'Local edit');
journal.input(id,beforeSync.body);
assert.equal(journal.status(id),'conflict');
const undoDraft=journalDraftSnapshot(journal.pending.get(id));
const restarted=new Journal(records,()=>assert.fail('A peer edit was overwritten'),()=>{});
assert.equal(restarted.restoreDraft(undoDraft),id);
restarted.rebuild();
assert.equal(restarted.text(id),beforeSync.body);
assert.equal(restarted.status(id),'conflict');
restarted.input(id,'New local edit');
assert.equal(await restarted.saveDraft(id),false);
assert.equal(records.get(id),fromPeer);
restarted.input(id,fromPeer.body);
assert.equal(restarted.status(id),'saved');
journal.discardDraft(id);
assert.equal(journal.text(id),'Remote edit');
// A peer's later rename can be merged with an independently edited body.
journal.input(id,'Independent local edit');
const laterRename=withJournalRevision(fromPeer,{title:'Peer rename'});
records.set(id,laterRename);
journal.recordChanged(fromPeer,laterRename);
assert.equal(await journal.saveDraft(id),true);
assert.equal(records.get(id).body,'Independent local edit');
assert.equal(records.get(id).title,'Peer rename');
assert.equal(records.get(id).history[0].body,'Remote edit');

const saved=records.get(id);
const recovered={entry:saved,wasSaved:true,body:'Recovered writing',title:saved.title,formatted:saved.formatted};
assert.equal(journal.restoreDraft({...recovered,body:saved.body}),false);
const draftKey='journal:'+id;
const checkpoint={label:'Budget',journal:journalDraftSnapshot(recovered)};
const reopened=parseDrafts(encodeDrafts(new Map([[draftKey,checkpoint]]))).get(draftKey);
assert.equal(Object.hasOwn(reopened.journal.entry,'history'),false);
assert.equal(readJournalDraft('journal:j:other',reopened),null);
assert.equal(journal.restoreDraft(readJournalDraft(draftKey,reopened)),id);
assert.equal(journal.status(id),'dirty');
assert.equal(records.get(id),saved);
journal.discardDraft(id);
const blank=journal.start(day);
assert.equal(journal.status(blank.id),'empty');
journal.input(blank.id,'','Title only');
journal.discardDraft(blank.id);
assert.equal(records.has(blank.id),false);
records.delete(id);
journal.recordChanged(saved,null);
assert.equal(journal.byDay.has(day),false);
const recoveredId=journal.restoreDraft(recovered);
assert(recoveredId&&recoveredId!==id);
assert.equal(journal.text(recoveredId),'Recovered writing');
assert.equal(await journal.saveDraft(recoveredId),true);
assert.equal(records.has(id),false,'Recovering a draft must not revive its deleted original.');

// A new metadata-only entry remains private until Save; recovery stores descriptors, never file payloads.
{
  const rows=new Map(), promotions=[];
  const build=()=>new Journal(rows,async (value,files)=>{rows.set(value.id,value);promotions.push(files);},()=>{});
  const editor=build(), empty=editor.start(day), file={id:crypto.randomUUID(),name:'note.txt',mime:'text/plain'};
  editor.setMetadata(empty.id,'tags',['fieldwork']);
  editor.setMetadata(empty.id,'taskIds',['visit']);
  editor.setMetadata(empty.id,'attachments',[file.id],[file]);
  const key='journal:'+empty.id, draft={label:day,journal:journalDraftSnapshot(editor.pending.get(empty.id))};
  assert.equal(rows.size,0);
  assert.equal(editor.search('fieldwork').length,0);
  const snapshot=readJournalDraft(key,parseDrafts(encodeDrafts(new Map([[key,draft]]))).get(key));
  const resumed=build();
  assert.equal(resumed.restoreDraft(snapshot),empty.id);
  assert.equal(resumed.status(empty.id),'dirty');
  assert.deepEqual(resumed.editing(empty.id).taskIds,['visit']);
  assert.equal(await resumed.saveDraft(empty.id),true);
  assert.deepEqual(promotions,[[file]]);
  assert.deepEqual(rows.get(empty.id).tags,['fieldwork']);
  assert.deepEqual(rows.get(empty.id).attachments,[file.id]);
  const original=rows.get(empty.id);
  resumed.setMetadata(empty.id,'taskIds',[]);
  resumed.setMetadata(empty.id,'attachments',[],[]);
  resumed.discardDraft(empty.id);
  assert.deepEqual(resumed.editing(empty.id),original);
  resumed.setMetadata(empty.id,'tags',['local']);
  const remote={...original,tags:['remote']};
  rows.set(empty.id,remote);resumed.recordChanged(original,remote);
  assert.equal(resumed.status(empty.id),'conflict');
  assert.equal(await resumed.saveDraft(empty.id),false);
  assert.deepEqual(rows.get(empty.id).tags,['remote']);
}

{
  const tagsOnly=makeJournal(day,{tags:['single']}), rows=new Map([[tagsOnly.id,tagsOnly]]);
  const editor=new Journal(rows,value=>rows.set(value.id,value),()=>{});
  editor.setMetadata(tagsOnly.id,'tags',[]);
  assert.equal(editor.status(tagsOnly.id),'incomplete');
  assert.equal(await editor.saveDraft(tagsOnly.id),false);
  assert.deepEqual(rows.get(tagsOnly.id).tags,['single']);
  editor.input(tagsOnly.id,'Now there is a body');
  assert.equal(await editor.saveDraft(tagsOnly.id),true);
  assert.deepEqual(rows.get(tagsOnly.id).tags,[]);
}

// Reverting a field while an earlier Save is in flight stays a separate unsaved edit.
{
  const rows=new Map([[entry.id,entry]]), started=Promise.withResolvers(), done=Promise.withResolvers();
  const editor=new Journal(rows,async value=>{started.resolve();await done.promise;rows.set(value.id,value);},()=>{});
  editor.setMetadata(entry.id,'tags',['initial']);
  const write=editor.saveDraft(entry.id);
  await started.promise;
  editor.setMetadata(entry.id,'tags',[]);
  done.resolve();await write;
  assert.deepEqual(rows.get(entry.id).tags,['initial']);
  assert.deepEqual(editor.editing(entry.id).tags,[]);
  assert.equal(editor.status(entry.id),'dirty');
  assert.equal(await editor.saveDraft(entry.id),true);
  assert.deepEqual(rows.get(entry.id).tags,[]);
}

const task=makeTask('Budget',{repeat:'daily',planned:day,notes:'Original note',steps:[{text:'Draft',done:true}]});
const next=nextOccurrence(task,day);
const done={...task,completed:stamp,nextId:next.id};
const untouched=Object.fromEntries(Object.entries(next).reverse());
untouched.steps=next.steps.map(step=>Object.fromEntries(Object.entries(step).reverse()));
delete untouched.calendarStart;
const tasks=new Map([[next.id,untouched]]),journals=new Map();
assert(disposableOccurrence(next,tasks,journals));
tasks.set(next.id,{...untouched,notes:'Peer edit'});assert(!disposableOccurrence(next,tasks,journals));
tasks.set(next.id,untouched);tasks.set('child',{parentId:next.id});assert(!disposableOccurrence(next,tasks,journals));
tasks.delete('child');journals.set(entry.id,{...entry,taskIds:[next.id],deleted:stamp});
assert(!disposableOccurrence(next,tasks,journals),'A restorable journal still refers to this occurrence.');
assert.deepEqual(undoTaskChange(task,done,{...done,notes:'Peer edit'}),{...task,notes:'Peer edit'});
assert.equal(undoTaskChange(task,done,{...done,completed:stamp+1}),null);
assert.equal(undoTaskChange(task,done,undefined),null);
const beforeMove={...task,calendarStart:{local:day+'T12:00'}};
const moved={...beforeMove,planned:'2026-12-10'};
delete moved.calendarStart;
const peerNote={...moved,notes:'Offline note',history:[{at:27}]};
assert.deepEqual(undoTaskChange(beforeMove,moved,peerNote),{...beforeMove,notes:peerNote.notes,history:peerNote.history});
assert.equal(undoTaskChange(beforeMove,moved,{...peerNote,planned:'2026-12-11'}),null);
const rows=[{kind:'task',value:task},{kind:'journal',value:restored}];
const roundTrip=readBackup(writeBackup(rows));
assert.deepEqual(roundTrip[0].value,task);
assert.deepEqual(roundTrip[1].value,restored);
const reserved=JSON.stringify({format:'kritado',version:1,records:[{kind:'list',value:{id:'deadlines',name:'Shadow'}}]});
for(const single of [false,true])assert.throws(()=>readBackup(reserved,single),/reserved list ID/);
console.log('Passed explicit journal saves, revision restore, conflict handling, recurrence references and backup validation.');
