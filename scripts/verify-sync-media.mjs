import test from 'node:test';
import assert from 'node:assert/strict';
import {packedSession,workspace,client,pair,reconnect,replayNewestFirst,bothOrders} from './fixtures/sync-peers.mjs';
const {compactSync}=await import('../app/sync.js');
const {makeJournal,makeTask,readBackup,writeBackup,MAX_FILE}=await import('../app/model.js');
const {duplicateTask}=await import('../app/task-editor.js');
const {recoverItem}=await import('../app/item-restore.js');
const {partBytes}=await import('../app/file-parts.js');
const {stageBackup,readFileBackup}=await import('../app/file-backup.js');
const {withJournalBody}=await import('../app/journal.js');
const {protectBackup,unlockBackup}=await import('../app/backup.js');

// A task copy is still offline when the original's last known owner removes
// the file. The deleting writer can compact its own earlier manifest.
bothOrders('Offline task copies keep files after the original is deleted',async reverse=>{
  const {cloud,a,b}=await pair(),stale=client(cloud);
  const files=['receipt','warranty'].map(name=>({id:crypto.randomUUID(),name:name+'.txt',mime:'text/plain',content:btoa(name)}));
  for(const file of files)b.edit('attachment/'+file.id,file);
  const task=makeTask('Pay bill',{id:'bill',attachments:files.map(f=>f.id)});
  b.edit('task/bill',task);
  await b.sync();await a.sync();await stale.sync();
  const copy=duplicateTask(a.values.get('task/bill')),key='task/'+copy.id;
  a.edit(key,copy);
  b.edit('task/bill',{...task,attachments:[]});
  for(const file of files)b.edit('attachment/'+file.id,null);
  const originalBlobs=[...cloud.files.keys()].filter(k=>k.endsWith('.kblob'));
  assert.equal(originalBlobs.length,1,'the two original files share one group');
  if(!reverse){
    await assert.rejects(a.sync({drive:{...cloud.drive,create(){throw Error('Interrupted');}}}),/Interrupted/);
    readBackup(writeBackup(a.records()));
  }
  await reconnect(a,b,reverse);
  await compactSync({...packedSession(cloud),call:b.call},true);
  const fresh=await replayNewestFirst(cloud);await stale.sync();
  for(const name of originalBlobs)assert.ok(cloud.files.has(name),'the original group remains intact');
  const ids=a.values.get(key).attachments;
  assert.equal(ids.length,2);
  assert(ids.every(id=>!task.attachments.includes(id)));
  for(const peer of [a,b,stale,fresh]){
    assert.deepEqual(peer.values.get(key).attachments,ids);
    assert.deepEqual(peer.values.get('task/bill').attachments,[]);
    const restored=readBackup(writeBackup(peer.records()));
    assert.equal(restored.filter(r=>r.kind==='attachment').length,2);
    for(const [index,id] of ids.entries()){
      assert.deepEqual(restored.find(r=>r.value.id===id).value,{...files[index],id});
    }
  }
});

// Simulate the native promotion of staged parts in the commit transaction.
function streamingClient(cloud){
  const peer=client(cloud),files=new Map(),drafts=new Map();
  function promote(row){
    if(!row.value.draftFile)return row;
    const {draftFile,...value}=row.value;
    assert(drafts.has(draftFile));
    files.set(value.id,drafts.get(draftFile));drafts.delete(draftFile);
    return {...row,value};
  }
  async function call(command,d){
    if(command==='filePart')return (d.draft?drafts:files).get(d.id)?.[d.index];
    if(command==='stagePart'){
      if(!drafts.has(d.id))drafts.set(d.id,[]);
      const parts=drafts.get(d.id);
      assert.equal(d.index,parts.length);parts.push(d.content);return;
    }
    if(command==='draftFileRemove')return drafts.delete(d.id);
    if(command==='commit'){
      const upsert=d.upsert.map(promote);
      for(const row of d.drop)if(row.kind==='attachment')files.delete(row.id);
      return peer.call(command,{...d,upsert});
    }
    return peer.call(command,d);
  }
  return {...peer,files,drafts,call,promote,sync:opts=>peer.sync({call,...opts})};
}
test('Streamed task copies retry a failed commit',async()=>{
  const cloud=await workspace(),a=streamingClient(cloud),b=streamingClient(cloud);
  const file={id:crypto.randomUUID(),name:'Report.txt',mime:'text/plain',byteLength:MAX_FILE+13};
  const parts=Array.from({length:Math.ceil(file.byteLength/partBytes)},(_,i)=>
    Buffer.alloc(Math.min(partBytes,file.byteLength-i*partBytes),65+i).toString('base64'));
  const task=makeTask('Review',{id:'review',attachments:[file.id]});
  b.files.set(file.id,parts);b.edit('attachment/'+file.id,file);b.edit('task/review',task);
  await b.sync();await a.sync();
  const copy=duplicateTask(a.values.get('task/review'));
  a.edit('task/'+copy.id,copy);
  b.edit('task/review',{...task,attachments:[]});b.edit('attachment/'+file.id,null);b.files.delete(file.id);
  await b.sync();
  await assert.rejects(a.sync({commitRecords(){throw Error('Rejected commit');}}),/Rejected commit/);
  assert.equal(a.drafts.size,0);assert.deepEqual(a.files.get(file.id),parts);
  await a.sync();await b.sync();
  const fresh=await replayNewestFirst(cloud,streamingClient);
  const [id]=a.values.get('task/'+copy.id).attachments;
  assert(id&&id!==file.id);
  for(const peer of [a,b,fresh]){
    assert(!peer.files.has(file.id));assert.deepEqual(peer.files.get(id),parts);
    assert.deepEqual(peer.values.get('task/'+copy.id).attachments,[id]);
  }
  const backup=await stageBackup(fresh.call,'',fresh.records());
  const restored=await readFileBackup(fresh.call,backup);
  assert.deepEqual(restored.find(r=>r.value.id===copy.id).value.attachments,[id]);
  assert.deepEqual(fresh.drafts.get(restored.find(r=>r.value.id===id).value.draftFile),parts);
});

// A journal recovered as a second copy owns every current and historical
// file, even when its original disappears before another device sees the copy.
for(const streamed of [false,true])bothOrders((streamed?'Streamed':'Inline')+' journal recovery preserves current and historical files',async reverse=>{
  const cloud=await workspace(),a=streamingClient(cloud),b=streamingClient(cloud);
  const file={id:crypto.randomUUID(),name:'Receipt.txt',mime:'text/plain'};
  const parts=Array.from({length:Math.ceil((MAX_FILE+13)/partBytes)},(_,i)=>
    Buffer.alloc(Math.min(partBytes,MAX_FILE+13-i*partBytes),65).toString('base64'));
  if(streamed){file.byteLength=MAX_FILE+13;b.files.set(file.id,parts);}
  else file.content=btoa('Paid');
  const body=id=>'Receipt\n[[file:'+id+']]\n';
  const journal=makeJournal('2026-12-12',{title:'Order',body:body(file.id),attachments:[file.id],
    history:[{at:1,body:'Earlier '+body(file.id),attachments:[file.id]}]});
  const original='journal/'+journal.id;
  b.edit('attachment/'+file.id,file);b.edit(original,journal);await b.sync();await a.sync();
  const chunks=()=>[...cloud.files.keys()].filter(k=>k.endsWith('.kblob'));
  const before=chunks();
  const restore=async peer=>streamed?readFileBackup(peer.call,await stageBackup(peer.call,'',peer.records())):
    readBackup(writeBackup(peer.records()));
  const records=await restore(a),row=records.find(r=>r.kind==='journal');
  const saved=records.find(r=>r.kind==='attachment').value;
  const data={journal:new Map([[journal.id,a.values.get(original)]]),attachment:new Map([[file.id,file]])};
  const writes=await recoverItem(row,new Map([[file.id,saved]]),data,'copy',id=>a.call('asset',{id}),a.call);
  for(const {kind,value} of writes.map(a.promote))a.edit(kind+'/'+value.id,value);
  const copy=writes.at(-1).value,[id]=copy.attachments;
  assert.notEqual(id,file.id);assert.notEqual(copy.id,journal.id);
  b.edit(original,null);b.edit('attachment/'+file.id,null);b.files.delete(file.id);
  await reconnect(a,b,reverse);
  await compactSync({...packedSession(cloud),call:b.call},true);
  assert.deepEqual(chunks(),before);
  const fresh=await replayNewestFirst(cloud,streamingClient);
  for(const peer of [a,b,fresh]){
    const entry=peer.values.get('journal/'+copy.id);
    assert(!peer.values.has(original)&&!peer.values.has('attachment/'+file.id));
    assert.deepEqual(entry.attachments,[id]);assert.equal(entry.body,body(id));
    assert.deepEqual(entry.history[0].attachments,[id]);assert.equal(entry.history[0].body,'Earlier '+body(id));
    if(streamed)assert.deepEqual(peer.files.get(id),parts);
    else assert.equal(peer.values.get('attachment/'+id).content,file.content);
  }
  const roundTrip=await restore(fresh),asset=roundTrip.find(r=>r.kind==='attachment').value;
  assert.deepEqual(roundTrip.find(r=>r.kind==='journal').value,copy);
  assert.equal(asset.id,id);
  if(streamed)assert.deepEqual(fresh.drafts.get(asset.draftFile),parts);
  else assert.equal(asset.content,file.content);
});

// A file can belong exclusively to an earlier version. Text mentioning the
// same token in the current body is not an owned link.
test('Journal copies remap links owned only by history',async()=>{
  const file={id:'old',name:'Old.txt',mime:'text/plain',content:btoa('Original')};
  const body='[[file:old]]',value=makeJournal('2026-12-12',{body,attachments:[],history:[{at:1,body,attachments:['old']}]});
  const data={journal:new Map([[value.id,value]]),attachment:new Map([['old',file]])};
  const [copy,entry]=await recoverItem({kind:'journal',value},data.attachment,data,'copy');
  assert.notEqual(copy.value.id,file.id);
  assert.equal(entry.value.body,body);assert.deepEqual(entry.value.attachments,[]);
  assert.deepEqual(entry.value.history[0].attachments,[copy.value.id]);
  assert.equal(entry.value.history[0].body,'[[file:'+copy.value.id+']]');
});

// One transaction can advance the revision by many rows. Only a competing
// local edit must invalidate the list of attachment owners during a purge.
for(const competing of [false,true])test('Attachment owner scan '+(competing?'refreshes after competing edits':'survives local commits'),async()=>{
  const {cloud,a,b}=await pair();
  const ids=Array.from({length:15},()=>crypto.randomUUID()).sort();
  for(const id of ids)a.edit('attachment/'+id,{id,name:'Work.txt',mime:'text/plain',content:btoa(id)});
  a.edit('task/work',makeTask('Work',{id:'work',attachments:ids}));await a.sync();await b.sync();
  for(const id of ids)a.edit('attachment/'+id,null);
  a.edit('task/work',makeTask('Work',{id:'work'}));await a.sync();
  let loads=0,drops=0;
  await b.sync({call:(cmd,data)=>{
    if(cmd==='load')loads++;
    const result=b.call(cmd,data);
    if(cmd==='commit'&&data.drop.length&&++drops===1&&competing)
      b.edit('task/new',makeTask('New',{id:'new',attachments:[ids.at(-1)]}));
    return result;
  }});
  assert.equal(drops,15);assert.equal(loads,competing?2:1);
  if(competing)assert.deepEqual(b.values.get('task/new').attachments,[]);
});

// Omitted media must never invalidate a backup or erase the original revision.
test('Text-only backups preserve revisions with omitted media',async()=>{
  const cloud=await workspace(true),writer=client(cloud),reader=client(cloud),key='journal/j:entry';
  const photo=crypto.randomUUID(),text='words';
  const pdf={id:photo,name:'receipt.pdf',mime:'application/pdf',content:btoa('%PDF-1.7\n%%EOF')};
  const note={id:text,name:'list.txt',mime:'text/plain',content:btoa('A short list')};
  writer.edit('attachment/'+photo,pdf);writer.edit('attachment/'+text,note);
  const original=makeJournal('2026-12-12',{id:'j:entry',attachments:[photo,text],body:'Saved\n[[file:'+photo+']]\n[[file:words]]'});
  const updated=withJournalBody(original,'Today\n[[file:'+photo+']]\n[[file:words]]');
  writer.edit(key,updated);await writer.sync();await reader.sync();
  assert.deepEqual(writer.values.get(key),updated);
  assert(!JSON.stringify(reader.values.get(key)).includes(photo));
  assert(reader.values.get(key).body.includes('[[file:words]]'));
  assert.deepEqual(reader.values.get(key).history[0].attachments,[text]);
  const rejoined=client(cloud,new Map(writer.values));
  await rejoined.sync();
  assert.deepEqual(rejoined.values.get(key),updated);
  const raw=writeBackup(reader.records());
  const password='Only used in an offline fixture';
  const encrypted=await protectBackup(raw,password);
  assert.deepEqual(readBackup(await unlockBackup(encrypted,password)),readBackup(raw));
  reader.edit(key,{...reader.values.get(key),title:'New title'});await reader.sync();await writer.sync();
  assert.equal(writer.values.get(key).body,updated.body);
  assert.deepEqual(writer.values.get(key).history,updated.history);
  assert.deepEqual(writer.values.get('attachment/'+photo),pdf);
  const revised=withJournalBody(writer.values.get(key),'Without a photo');
  writer.edit(key,{...revised,attachments:[text]});await writer.sync();await reader.sync();
  assert(!JSON.stringify(reader.values.get(key)).includes(photo));
  readBackup(writeBackup(reader.records()));
  // A legacy writer left an ID in a checkpoint even though the file never synced.
  const fields={...updated,attachments:[text]};delete fields.id;
  await cloud.send(100,[{key,fields:{body:fields.body,history:fields.history},bodyAt:updated.updated}]);
  await reader.sync();
  assert(!JSON.stringify(reader.values.get(key)).includes(photo));
  readBackup(writeBackup(reader.records()));
});
