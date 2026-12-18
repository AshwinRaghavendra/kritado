// Offline protocol fixture. No platform bridge, accounts, disk writes or real content.
import assert from 'node:assert/strict';
globalThis.chrome??={webview:{addEventListener(){}}};
const {batchCipher,syncTasks,compactSync,pruneDeletedShadows}=await import('../app/sync.js');
const {makeJournal,makeTask,readBackup,writeBackup}=await import('../app/model.js');
const {auditEdit}=await import('../app/phase1.js');
const {withJournalBody}=await import('../app/journal.js');
const {protectBackup,unlockBackup}=await import('../app/backup.js');

async function workspace(textOnly=false){
  const workspace=crypto.randomUUID(),cipher=await batchCipher(Buffer.alloc(32,7).toString('base64'),workspace);
  const files=new Map();
  async function send(clock,changes,actor=crypto.randomUUID()){
    const name='k3-'+actor+'-'+clock+'.bin';
    files.set(name,await cipher.seal(name,changes));
    return name;
  }
  const drive={
    async *pages(_,versions){yield [...files.keys()].map(name=>versions?{name,etag:'"rev"'}:name);},
    async get(name){return files.get(name)??null;},
    async create(name,body,verify){
      if(files.has(name))assert(files.get(name)===body||await verify(files.get(name)));
      else files.set(name,body);
    },
    async removeBatch(name){return files.delete(name);}
  };
  return {workspace,cipher,drive,files,textOnly,send};
}
function client(cloud,values=new Map()){
  const actor=crypto.randomUUID(),shadows=new Map(),dirty=new Set(values.keys()),seen=new Set(),excluded=new Set();
  let rev=0,clock=0,pending='';
  const records=()=>Array.from(values,([key,value])=>({kind:key.split('/')[0],value}));
  function call(command,d){
    if(command==='load')return records();
    if(command==='asset')return values.get('attachment/'+d.id);
    if(command==='syncChunk')return null;
    if(command==='syncRead'){
      const keys=[...dirty].filter(key=>!excluded.has(key.slice(11))).sort().slice(0,20);
      const rows=[...new Set([...keys,...d.keys])].map(key=>{
        const value=values.get(key);
        const links=[...(value?.attachments||[]),...(value?.history||[]).flatMap(v=>v.attachments||[])];
        return {key,value,shadow:shadows.get(key),blockedLinks:links.filter(id=>excluded.has(id))};
      });
      return {actor,clock,rev,pending,dirty:keys,rows,seen:d.names.filter(n=>seen.has(n))};
    }
    assert.equal(command,'commit');
    const t=d.syncTxn;
    assert.equal(t.rev,rev);
    rev++;clock=t.clock;pending=t.pending;
    if(t.seen)seen.add(t.seen);
    if(t.blocked)excluded.add(t.blocked.slice(11));
    for(const {key,shadow} of t.shadows){shadows.set(key,shadow);if(!t.keepDirty)dirty.delete(key);}
    for(const {kind,value} of d.upsert)values.set(kind+'/'+value.id,value);
    for(const {kind,id} of d.drop)values.delete(kind+'/'+id);
  }
  return {actor,values,seen,shadows,records,call,
    sync:(opts={})=>syncTasks({...cloud,call,...opts}),
    edit(key,value){rev++;dirty.add(key);if(value)values.set(key,value);else values.delete(key);}
  };
}

// Reordering is independent of task sorting, concurrent list renames and backup restore.
{
  const cloud=await workspace(),first=client(cloud),second=client(cloud);
  first.edit('list/a',{id:'a',name:'Garden',group:'Home',sort:'manual'});
  first.edit('list/b',{id:'b',name:'Work'});
  await first.sync();await second.sync();
  first.edit('list/a',{...first.values.get('list/a'),railRank:2});
  first.edit('list/b',{...first.values.get('list/b'),railRank:1});
  second.edit('list/a',{...second.values.get('list/a'),name:'Balcony'});
  await first.sync();await second.sync();await first.sync();
  for(const replica of [first,second]){
    const records=readBackup(writeBackup(replica.records()));
    const {orderedLists}=await import('../app/list-order.js');
    const rows=orderedLists(records.filter(r=>r.kind==='list').map(r=>r.value));
    assert.deepEqual(rows.map(row=>row.name),['Work','Balcony']);
    assert.equal(rows[1].railRank,2);
    assert.equal(rows[1].sort,'manual');
    assert.equal(rows[1].group,'Home');
  }
}

// Both versions fit the shared text limit, yet the serialized record exceeds
// 240,000 UTF-8 bytes. A fresh reader and backup must keep both complete.
{
  const cloud=await workspace(),source=client(cloud),receiver=client(cloud);
  const earlier=makeTask('Read',{id:'read',notes:'ख'.repeat(40000)});
  const current=auditEdit(earlier,{...earlier,notes:'क'.repeat(40000)});
  const encoded=JSON.stringify(current);
  assert(encoded.length<240000&&Buffer.byteLength(encoded)>240000);
  source.edit('task/read',current);
  await source.sync();await receiver.sync();
  const restored=readBackup(writeBackup(receiver.records()))[0].value;
  for(const actual of [receiver.values.get('task/read'),restored]){
    assert(actual.notes===current.notes);
    assert(actual.history[0].notes===earlier.notes);
    assert.equal(actual.history[0].notesComplete,true);
  }
}

// No baseline: a clean disconnect (new actor with existing records) must never
// silently lose the device note, overwrite the cloud copy, or resurrect a deletion.
{
  const cloud=await workspace(),original=client(cloud),key='task/call';
  original.edit(key,makeTask('Call',{id:'call',notes:'Original'}));await original.sync();
  original.edit(key,{...original.values.get(key),notes:'Second version'});await original.sync();
  const rejoin=client(cloud,new Map(original.values)),before=cloud.files.size;
  rejoin.edit(key,{...rejoin.values.get(key),notes:'Edited while disconnected'});
  await assert.rejects(rejoin.sync(),/resolve differences/);
  await assert.rejects(rejoin.sync({resolveConflicts:()=>null}),/resolve differences/);
  await assert.rejects(rejoin.sync(),error=>error.needsDecision);
  assert.equal(rejoin.values.get(key).notes,'Edited while disconnected');
  assert.equal(cloud.files.size,before);
  await rejoin.sync({resolveConflicts:stats=>{
    assert.deepEqual(stats,{count:1,deleted:0,preview:['Task · Call']});return 'local';
  }});
  const fresh=client(cloud);
  await fresh.sync();await original.sync();
  assert.equal(original.values.get(key).notes,'Edited while disconnected');
  assert.deepEqual(original.values.get(key),fresh.values.get(key));
  const stale=client(cloud,new Map(fresh.values));
  stale.edit(key,{...stale.values.get(key),notes:'Discard this copy'});
  await stale.sync({resolveConflicts:()=>'cloud'});
  assert.equal(stale.values.get(key).notes,'Edited while disconnected');
  original.edit(key,null);await original.sync();
  const marker=JSON.parse(original.shadows.get(key));
  assert(marker.gone);assert.deepEqual(marker.values,{});assert.deepEqual(marker.stamps,{});
  const orphan=client(cloud,new Map(fresh.values));
  await assert.rejects(orphan.sync(),/resolve differences/);
  await orphan.sync({resolveConflicts:stats=>{assert.equal(stats.deleted,1);return 'cloud';}});
  assert(!orphan.values.has(key));
  await compactSync({...cloud,call:original.call},Infinity,true);
  const clean=client(cloud);await clean.sync();
  assert(!clean.values.has(key));
  const revive=client(cloud,new Map(fresh.values));
  await revive.sync({resolveConflicts:()=>'local'});await clean.sync();
  assert.equal(clean.values.get(key).notes,'Edited while disconnected');
  const separate=await workspace(),independent=client(separate,new Map(clean.values));
  await independent.sync();
  const elsewhere=client(separate);await elsewhere.sync();
  assert.equal(elsewhere.values.get(key).notes,'Edited while disconnected');
}

// Nested list differences matter, even when every title is identical. No
// identifiers, task notes or journal writing belong in the preview.
{
  const cloud=await workspace(),writer=client(cloud);
  for(let i=0;i<7;i++){
    const id='private-id-'+i;
    writer.edit('list/'+id,{id,name:'Project '+i,sections:[{id:'one',name:'Review'}]});
  }
  await writer.sync();
  const replica=client(cloud,new Map(writer.values));
  for(const [key,list] of replica.values)replica.edit(key,{...list,sections:[{id:'one',name:'Ready'}]});
  await assert.rejects(replica.sync({resolveConflicts:({count,preview})=>{
    assert.equal(count,7);assert.equal(preview.length,5);
    assert(preview.every(label=>/^List · Project \d$/.test(label)));
    replica.edit('list/private-id-0',{id:'private-id-0',name:'Changed during review'});
    return 'cloud';
  }}),/changed while connecting/);
  assert.equal(replica.values.get('list/private-id-0').name,'Changed during review');
}

// Preserve edits received before the recreation, discard earlier payloads even
// when a retained, older cloud object arrives after the deletion.
{
  const cloud=await workspace(),a=crypto.randomUUID(),key='task/return';
  for(const [clock,fields] of [[6,{notes:'New text'}],[3,null],[1,{title:'First',notes:'Old text'}],[5,{title:'New'}]]){
    await cloud.send(clock,[{key,fields,...(clock===5?{revive:true}:{})}],a);
  }
  const fresh=client(cloud);await fresh.sync();
  assert.equal(fresh.values.get(key).notes,'New text');
  assert.equal(fresh.values.get(key).title,'New');
  assert(!fresh.shadows.get(key).includes('Old text'));
}

// Upgrade untouched legacy deletion metadata offline. A failed transaction
// cannot advance the cursor. A later edit may precede an explicit recreation.
{
  const actor=crypto.randomUUID(),workspace=crypto.randomUUID(),key='journal/j:old';
  const data=new Map(),storage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)};
  let reads=0,attempts=0;
  const shadow=JSON.stringify({gone:true,existence:[3,actor],values:{body:'Retired',title:'Later'},
    stamps:{body:[1,actor],title:[4,actor]},links:{photo:[1,actor,true,0]},
    versions:[{clock:1,actor,at:1,body:'Retired'}]});
  const call=(command,d)=>{
    if(command==='syncRead'){
      reads++;assert.equal(d.workspace,workspace);assert(Object.hasOwn(d,'cleanupAfter'));
      const cleanup=d.cleanupAfter?{rows:[],after:null}:{rows:[{key,shadow}],after:key};
      return {actor,rev:3,clock:10,pending:'queued',cleanup};
    }
    assert.equal(command,'commit');
    const t=d.syncTxn;
    assert.equal(t.cleanupActor,actor);assert.equal(t.rev,3);assert.equal(t.pending,'queued');assert(t.keepDirty);
    assert(!t.shadows[0].shadow.includes('Retired'));assert(!t.shadows[0].shadow.includes('photo'));
    assert.equal(JSON.parse(t.shadows[0].shadow).values.title,'Later');
    if(!attempts++)throw Error('Connection changed');
  };
  const options={workspace,storage,call};
  await assert.rejects(pruneDeletedShadows(options),/Connection changed/);
  assert.equal(data.size,0);
  assert(await pruneDeletedShadows(options));
  assert(!await pruneDeletedShadows(options));
  assert(!await pruneDeletedShadows(options));
  assert.equal(reads,3);assert.equal(attempts,2);
}

// A visibility change and an independent edit merge without touching membership.
{
  const cloud=await workspace(),writer=client(cloud),reader=client(cloud);
  const entry=makeJournal('2026-12-12',{body:'First chapter'}),key='journal/'+entry.id;
  const book={id:'b:'+crypto.randomUUID(),name:'Book',entries:{[entry.id]:1024}};
  writer.edit('book/'+book.id,book);writer.edit(key,entry);
  await writer.sync();await reader.sync();
  writer.edit(key,{...entry,bookOnly:true});
  reader.edit(key,withJournalBody(reader.values.get(key),'Edited offline'));
  await writer.sync();await reader.sync();await writer.sync();
  for(const replica of [reader,writer]){
    assert.equal(replica.values.get(key).bookOnly,true);
    assert.equal(replica.values.get(key).body,'Edited offline');
    assert.deepEqual(replica.values.get('book/'+book.id).entries,book.entries);
  }
  const personal={...reader.values.get(key)};delete personal.bookOnly;
  reader.edit(key,personal);await reader.sync();await writer.sync();
  assert(!Object.hasOwn(writer.values.get(key),'bookOnly'));
  const fresh=client(cloud);await fresh.sync();
  assert(!Object.hasOwn(fresh.values.get(key),'bookOnly'));
  assert.equal(fresh.values.get(key).body,personal.body);
}

// Hand off project content as ordinary records. Local rights, receipts and ownership
// stay behind. The receiving client may edit the chapter before the next update.
{
  const {readFileSync}=await import('node:fs');
  const {createAssistants}=await import('../app/assistant.js');
  const schema=JSON.parse(readFileSync(new URL('../assistant/tools.json',import.meta.url)));
  const cloud=await workspace(),desktop=client(cloud),phone=client(cloud);
  const projectId='b:'+crypto.randomUUID(),connectionId=crypto.randomUUID();
  desktop.edit('book/'+projectId,{id:projectId,name:'Workshop',entries:{}});
  let state=JSON.stringify({enabled:true,connections:[{id:connectionId,label:'Editor',bookId:projectId,log:true,requestsListId:'inbox'}]});
  async function run(tool,fields){
    const data={book:new Map(),journal:new Map(),task:new Map()};
    for(const {kind,value} of desktop.records())data[kind].set(value.id,value);
    const service=createAssistants({data,schema,native:async()=>({available:true,state}),
      commit:async(rows,drop,extra)=>{
        assert(!drop.length);
        for(const {kind,value} of rows)desktop.edit(kind+'/'+value.id,value);
        state=extra.assistantState;
      }});
    const result=await service.run({connectionId,ticket:crypto.randomUUID(),
      request:{tool,args:{projectId,requestId:crypto.randomUUID(),...fields}}});
    assert(result.ok,result.error);
    return result.id;
  }
  const first=await run('log_update',{status:'progress',summary:'Ready for review 🌲'});
  const issue={issueKey:'cover',title:'Choose a cover'};
  const task=await run('raise_for_human',issue);
  await desktop.sync();await phone.sync();
  const restored=readBackup(writeBackup(phone.records()));
  assert.deepEqual(restored.map(r=>r.kind).sort(),['book','journal','task']);
  assert(!JSON.stringify(restored).includes(connectionId));
  const chapter=phone.values.get('journal/'+first);
  assert(chapter.bookOnly&&chapter.body.includes('🌲'));
  assert(Object.hasOwn(phone.values.get('book/'+projectId).entries,first));
  phone.edit('journal/'+first,withJournalBody(chapter,'Edited on the phone'));
  phone.edit('task/'+task,{...phone.values.get('task/'+task),completed:Date.now()});
  await phone.sync();await desktop.sync();
  assert.equal(await run('raise_for_human',issue),task);
  const second=await run('log_update',{status:'done',summary:'Approved'});
  assert.notEqual(first,second);
  await desktop.sync();await phone.sync();
  assert.equal(phone.values.get('journal/'+first).body,'Edited on the phone');
  assert(phone.values.get('journal/'+second).bookOnly);
  assert(phone.values.get('task/'+task).completed);
  assert.equal(phone.records().filter(r=>r.kind==='task').length,1);
}

// Omitted media must never invalidate a backup or erase the original revision.
{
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
}

// A merged book above capacity must leave the overflow recoverable, expose a
// useful correction and let other changes in the same batch be applied.
{
  const cloud=await workspace(),device=client(cloud),id='b:'+crypto.randomUUID(),key='book/'+id;
  const entries=Object.fromEntries(Array.from({length:1899},(_,i)=>['j:id'+i,i]));
  device.edit(key,{id,name:'Readings',entries});await device.sync();
  device.edit(key,{id,name:'Readings',entries:{...entries,'j:here':1900}});await device.sync();
  const batch=await cloud.send(2,[{key,fields:{},members:{'j:there':1901}},{key:'task/other',fields:{title:'Unrelated'}}]);
  await assert.rejects(device.sync(),/1900/);
  assert(!device.seen.has(batch));
  assert.equal(device.values.get('task/other').title,'Unrelated');
  const keep={...device.values.get(key).entries};delete keep['j:id0'];
  device.edit(key,{...device.values.get(key),entries:keep});await device.sync();
  assert(device.seen.has(batch));
  assert.equal(device.values.get(key).entries['j:there'],1901);
  assert.equal(device.values.get(key).entries['j:here'],1900);
  assert.equal(Object.keys(device.values.get(key).entries).length,1900);
  const fresh=client(cloud);await fresh.sync();
  assert.deepEqual(fresh.values.get(key).entries,device.values.get(key).entries);
}

// A host may enforce an older record limit. The rejected batch stays unseen
// while unrelated changes arrive, including other records from that batch.
{
  const cloud=await workspace(),device=client(cloud);
  const batch=await cloud.send(1,[{key:'task/full',fields:{title:'Large',notes:'Too large'}},
    {key:'task/other',fields:{title:'Another record'}}]);
  await cloud.send(2,[{key:'task/later',fields:{title:'Later'}}]);
  const options={commitRecords:txn=>{
    if(txn.upsert.some(r=>r.value.notes==='Too large'))throw Error('Record exceeds the size limit.');
    return device.call('commit',txn);
  }};
  await assert.rejects(device.sync(options),/size limit/);
  assert.equal(device.values.get('task/other').title,'Another record');
  assert.equal(device.values.get('task/later').title,'Later');
  assert(!device.seen.has(batch));
  await cloud.send(3,[{key:'task/full',fields:{notes:'Corrected'}}]);
  await device.sync(options);
  assert.equal(device.values.get('task/full').notes,'Corrected');
  assert(device.seen.has(batch));
}
console.log('Verified relink decisions, deletion ordering, text-only journal history and recoverable book overflow.');
