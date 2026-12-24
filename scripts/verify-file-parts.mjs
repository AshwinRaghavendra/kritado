import {syncStore} from './fixtures/sync-store.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {gzipSync} from 'node:zlib';

globalThis.chrome={webview:{addEventListener(){}}};
const {packPart,unpackPart,partBytes}=await import('../app/file-parts.js');
const {checkStaged,uploadFile,downloadFile}=await import('../app/sync-files.js');
const {backupSnapshot,stageBackup,readFileBackup,protectedStage}=await import('../app/file-backup.js');
const {makeTask,makeJournal,readBackup,writeBackup}=await import('../app/model.js');
const {batchCipher,syncTasks}=await import('../app/sync.js');
const {packedSession}=await import('../app/sync-pack.js');
const workspace=crypto.randomUUID(),cipher=await batchCipher(randomBytes(32).toString('base64'),workspace);

function device(size){
  const id=crypto.randomUUID(),staged=new Map(),sent=new Set(),objects=new Map(),receipts=new Map();
  const original={id,byteLength:size,mime:'text/plain',name:'Journal.md'};
  const source=index=>Buffer.alloc(Math.min(partBytes,size-index*partBytes),65+(index%24)).toString('base64');
  async function call(cmd,p){
    if(cmd==='asset'){assert.equal(p.id,id);return original;}
    if(cmd==='filePart')return p.draft?staged.get(p.id)[p.index]:source(p.index);
    if(cmd==='stagePart'){
      if(!staged.has(p.id))staged.set(p.id,[]);
      const parts=staged.get(p.id);
      assert.equal(p.index,parts.length);parts.push(p.content);return;
    }
    if(cmd==='draftFileRemove'){staged.delete(p.id);return;}
    if(cmd==='syncChunk'){
      if(p.direction==='received'){
        if('body' in p)receipts.set(p.name,p.body);
        return receipts.get(p.name);
      }
      if(p.direction==='sent'&&p.body)sent.add(p.name);
      return p.direction==='sent'?sent.has(p.name):null;
    }
    assert.fail('Unexpected bridge operation '+cmd);
  }
  const drive={get:async name=>objects.get(name)??null,
    create:async(name,body,verify)=>{
      if(objects.has(name))assert(await verify(objects.get(name)));
      else objects.set(name,body);
    }};
  function verify(file){
    assert.equal(file.byteLength,size);
    const list=staged.get(file.draftFile);
    assert.equal(list.length,Math.ceil(size/partBytes));
    for(const [i,part] of list.entries())assert.equal(part,source(i));
  }
  const session=packedSession({workspace,cipher,drive}),indexes=new Map();
  async function seedFile(){
    const parts=session.drive.parts(call);
    const descriptor=await uploadFile(id,{...session,call,parts});
    await parts.flush();await parts.drain();
    indexes.set(descriptor.file,parts.blobs);
    return descriptor;
  }
  async function publish(name,changes){
    const blobs=indexes.get(changes[0].fields?.file)||[];
    const item=await session.drive.prepare([[name,changes]],blobs,false);
    objects.set(item.name,item.body);
  }
  return {id,original,call,objects,receipts,drive,transport:{drive,call,cipher},verify,staged,seedFile,publish};
}

// Record what each native transaction exposes, including intermediate states
// between pages, rollbacks, retries and local edits.
function replica(d,clock=0){
  const store=syncStore({clock}),sent=new Set();
  async function call(cmd,p){
    if(cmd==='syncChunk'&&p.direction==='sent'){
      if(p.body)sent.add(p.name);
      return sent.has(p.name);
    }
    if(!['asset','load','syncRead','commit'].includes(cmd))return d.call(cmd,p);
    const result=store.call(cmd,p);
    if(cmd!=='commit')return result;
    const t=p.syncTxn;
    if(t.seen&&!t.keepSent)sent.clear();
    for(const key of t.received||[])d.receipts.delete(key);
    const rows=store.records();
    if(!rows.some(r=>r.value.byteLength))readBackup(writeBackup(rows));
    return result;
  }
  const drive={...d.drive,async *pages(){yield [...d.objects.keys()].reverse();}};
  const {actor,values,shadows,seen,blocked,edit}=store;
  const session=packedSession({workspace,cipher,drive});
  return {actor,values,shadows,seen,blocked,edit,drive,call,sent,
    sync:opts=>syncTasks({...session,call,...opts})};
}

test('independent text travels first and a refused or interrupted original never publishes a broken owner',async()=>{
  const d=device(1),source=replica(d),target=replica(d);
  const good={id:'safe',name:'safe.txt',mime:'text/plain',content:btoa('usable')};
  const bad={id:'old',name:'old.dat',mime:'application/octet-stream',content:btoa('old')};
  source.edit('attachment/safe',good);source.edit('attachment/old',bad);
  source.edit('task/plain',makeTask('No attachments',{id:'plain'}));
  source.edit('task/photo',makeTask('Linked',{id:'photo',attachments:['safe','old']}));
  source.edit('journal/j:log',makeJournal('2026-12-12',{id:'j:log',body:'Text\n[[file:old]]\n[[file:safe]]',
    attachments:['old','safe'],history:[{body:'Earlier',at:1,attachments:['old','safe']}]}));
  const create=source.drive.create;
  source.drive.create=async(name,...args)=>{
    if(name.endsWith('.kblob'))throw Error('Network interrupted');
    return create(name,...args);
  };
  await assert.rejects(source.sync(),/Network interrupted/);
  await target.sync();
  assert.deepEqual([...target.values.keys()],['task/plain']);
  source.drive.create=create;
  await source.sync();await target.sync();
  assert.deepEqual(target.values.get('task/photo').attachments,['safe']);
  const journal=target.values.get('journal/j:log');
  assert.deepEqual(journal.attachments,['safe']);
  assert.deepEqual(journal.history[0].attachments,['safe']);
  assert(!journal.body.includes('[[file:old]]'));
  assert.equal(source.values.get('attachment/old'),bad);
});

test('each native dirty query pages past pending files without skipping owners or returning excluded IDs',t=>{
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec("CREATE TABLE sync_rows(k TEXT PRIMARY KEY,value TEXT,dirty INTEGER NOT NULL DEFAULT 1) WITHOUT ROWID; INSERT INTO sync_rows(k,dirty) VALUES('task/synced',0); CREATE TABLE sync_excluded(id TEXT PRIMARY KEY); INSERT INTO sync_excluded VALUES('blocked')");
  const insert=db.prepare('INSERT INTO sync_rows(k) VALUES(?)');
  const keys=[...Array.from({length:42},(_,i)=>'attachment/'+i),'journal/j:item','task/plain'].sort();
  for(const key of [...keys,'attachment/blocked'])insert.run(key);
  for(const file of ['windows/SyncStore.cs','ios/Kritado/SyncStore.swift','android/src/app/kritado/planner/SyncStore.java']){
    const source=readFileSync(new URL('../'+file,import.meta.url),'utf8');
    const query=db.prepare(source.match(/"(SELECT k FROM sync_rows [^"]+)"/)[1]);
    const result=[];
    for(let i=0;i<3;i++)result.push(...query.all(result.at(-1)||'').map(row=>row.k));
    assert.deepEqual(result,keys,file);
  }
});

test('independent edits pass every page of pending files and owners, including historical links',async()=>{
  for(const count of [18,19,20,24,45]){
    const d=device(1),source=replica(d),target=replica(d),large=count===45,multipart=large||count===24;
    const ids=Array.from({length:count},(_,i)=>'file'+String(i).padStart(2,'0'));
    for(const id of ids)source.edit('attachment/'+id,{id,name:id+'.txt',mime:'text/plain',
      content:btoa((multipart&&id===ids[0]?'x'.repeat(partBytes):'')+id)});
    source.edit('journal/j:log',makeJournal('2026-12-12',{id:'j:log',body:'Log',attachments:ids}));
    if(large)for(let i=0;i<25;i++){
      const id='j:history'+i;
      source.edit('journal/'+id,makeJournal('2026-12-12',{id,body:'Now',history:[{at:1,body:'Then',attachments:[ids.at(-1)]}]}));
    }
    const tasks=Array.from({length:large?42:1},(_,i)=>'plain'+i);
    for(const id of tasks)source.edit('task/'+id,makeTask('Independent',{id}));
    let interrupted=false;
    const create=source.drive.create,sent=new Set();
    source.drive.create=async(name,...args)=>{
      if(name.endsWith('.kblob')){
        if(!interrupted&&sent.size===Number(multipart)){interrupted=true;throw Error('Network interrupted');}
        assert(!sent.has(name),'a confirmed part must not be uploaded again');
        sent.add(name);
      }
      return create(name,...args);
    };
    await assert.rejects(source.sync(),/Network interrupted/);
    await target.sync();
    assert.deepEqual([...target.values.keys()].sort(),tasks.map(id=>'task/'+id).sort());
    source.edit('task/plain0',makeTask('New text before retry',{id:'plain0'}));
    if(count===24)source.edit('attachment/earlier',{id:'earlier',name:'new.txt',mime:'text/plain',content:btoa('Added before retry')});
    await source.sync();await target.sync();
    assert.equal(sent.size,Math.ceil(count/20));
    assert.equal(source.sent.size,0);
    assert.equal(target.values.get('task/plain0').title,'New text before retry');
    assert.deepEqual(target.values.get('journal/j:log').attachments,ids);
    assert.equal(target.values.size,source.values.size);
    for(const id of ids)assert.equal(target.values.get('attachment/'+id).content,source.values.get('attachment/'+id).content);
  }
});

test('a link from an older writer survives delayed delivery and a local edit without breaking backup',async()=>{
  for(const seen of [false,true]){
    const d=device(1),target=replica(d,seen?1:0),actor=crypto.randomUUID();
    const name='k3-'+actor+'-1.bin',key='task/linked';
    await d.publish(name,[{key,fields:{title:'Linked'},links:[{id:'file',present:true}]}]);
    if(seen){
      target.seen.add(name);
      target.values.set(key,makeTask('Linked',{id:'linked',attachments:['file']}));
      target.shadows.set(key,JSON.stringify({values:{title:'Linked'},stamps:{title:[1,actor]},links:{file:[1,actor,true,0]}}));
    }
    await assert.rejects(target.sync(),/linked attachment/);
    assert.deepEqual(target.values.get(key).attachments,[]);
    target.edit(key,{...target.values.get(key),notes:'Edited locally'});
    const descriptor=await d.seedFile();
    const fileName='k3-'+actor+'-2.bin';
    await d.publish(fileName,[{key:'attachment/file',fields:descriptor}]);
    await target.sync();
    assert.equal(target.values.get(key).notes,'Edited locally');
    assert.deepEqual(target.values.get(key).attachments,['file']);
    const removed='k3-'+actor+'-5.bin';
    await d.publish(removed,[{key:'attachment/file',fields:null}]);
    await target.sync();
    assert.deepEqual(target.values.get(key).attachments,[]);
  }
});

test('a previously checked library repairs stale journal links without forgetting a delayed original',async t=>{
  const d=device(8),target=replica(d,5),actor=target.actor,key='journal/j:old';
  const previous=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  const storage=new Map([['kritado.sync.fileLinks.v1',JSON.stringify({actor,keys:[]})]]);
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value)}});
  t.after(()=>{
    if(previous)Object.defineProperty(globalThis,'localStorage',previous);
    else delete globalThis.localStorage;
  });
  const source=makeJournal('2026-12-12',{id:'j:old',body:'Latest\n[[file:late]]',attachments:['late'],
    history:[{at:1,body:'Past\n[[file:late]]',attachments:['late']}]});
  const {id,attachments,...fields}=source;
  target.values.set(key,source);
  target.shadows.set(key,JSON.stringify({values:fields,stamps:{},links:{late:[1,actor,true,0]}}));
  await assert.rejects(target.sync(),/linked attachment/);
  const hidden=target.values.get(key);
  assert.deepEqual(hidden.attachments,[]);assert.deepEqual(hidden.history[0].attachments,[]);
  assert.equal(hidden.body,'Latest\n');assert.equal(hidden.history[0].body,'Past\n');
  const name='k3-'+crypto.randomUUID()+'-6.bin';
  await d.publish(name,[{key:'attachment/late',fields:await d.seedFile()}]);
  await target.sync();
  assert.deepEqual(target.values.get(key),source);
});

test('completed stage survives an editor pause and a failed commit without downloading again',async()=>{
  const d=device(16*partBytes+7),target=replica(d),name='k3-'+crypto.randomUUID()+'-1.bin';
  const descriptor=await d.seedFile();
  await d.publish(name,[{key:'attachment/'+d.id,fields:descriptor}]);
  await assert.rejects(target.sync({canApply:()=>false}),/paused/);
  assert.equal(d.staged.size,1);assert.equal(d.receipts.size,1);assert(!target.seen.has(name));
  target.drive.get=async key=>{assert(key.endsWith('.klog'));return d.objects.get(key);};
  await assert.rejects(target.sync({commitRecords:()=>{throw Error('rolled back');}}),/rolled back/);
  assert.equal(d.staged.size,1);assert.equal(d.receipts.size,1);assert(!target.seen.has(name));
  await target.sync();
  d.verify(target.values.get('attachment/'+d.id));
  assert.equal(d.receipts.size,0);assert(target.seen.has(name));
});

test('upgrade retracts an already published unsupported link and scans only once per actor',async()=>{
  const d=device(1),source=replica(d,1),target=replica(d);
  const name='k3-'+crypto.randomUUID()+'-1.bin',key='task/log';
  await d.publish(name,[{key,fields:{title:'Log'},links:[{id:'old',present:true}]}]);
  source.seen.add(name);source.blocked.add('old');
  source.values.set('attachment/old',{id:'old',name:'old.dat',mime:'application/octet-stream',content:btoa('old')});
  source.values.set(key,makeTask('Log',{id:'log',attachments:['old']}));
  source.shadows.set(key,JSON.stringify({values:{title:'Log'},stamps:{title:[1,'prior']},links:{old:[1,'prior',true,0]}}));
  let loads=0;
  const call=(op,data)=>{if(op==='load')loads++;return source.call(op,data);};
  await assert.rejects(target.sync(),/linked attachment/);
  await source.sync({call});await source.sync({call});await target.sync();
  assert.equal(loads,1);
  assert.deepEqual(target.values.get(key).attachments,[]);
  assert.deepEqual(source.values.get(key).attachments,['old']);
});

test('deleting several originals unlinks each atomically with a single owner scan',async()=>{
  const d=device(1),target=replica(d),actor=crypto.randomUUID();
  const ids=['one','two','three'],descriptor=await d.seedFile();
  const send=async(clock,change)=>{
    const name='k3-'+actor+'-'+clock+'.bin';
    await d.publish(name,[change]);
  };
  for(const [i,id] of ids.entries())await send(i+1,{key:'attachment/'+id,fields:descriptor});
  await send(4,{key:'task/log',fields:{title:'Log'},links:ids.map(id=>({id,present:true}))});
  await target.sync();
  assert.deepEqual(target.values.get('task/log').attachments,ids);
  for(const [i,id] of ids.entries())await send(i+5,{key:'attachment/'+id,fields:null});
  let loads=0;
  const call=(op,data)=>{if(op==='load')loads++;return target.call(op,data);};
  await target.sync({call});
  assert.equal(loads,1);
  assert.deepEqual(target.values.get('task/log').attachments,[]);
});

test('compression is optional, authenticated and bounded independently of original size',async()=>{
  const policy={media:true};
  const raw=randomBytes(partBytes);
  const opaque=await packPart(raw,policy);
  assert.equal(opaque[0],0);assert.equal(policy.skip,true);
  assert(raw.equals(await unpackPart(opaque)));
  const text=Buffer.alloc(partBytes,65);
  const zipped=await packPart(text);
  assert.equal(zipped[0],1);assert(zipped.length<text.length/10);
  assert(text.equals(await unpackPart(zipped)));
  await assert.rejects(unpackPart(Buffer.concat([Buffer.from([1]),gzipSync(Buffer.alloc(partBytes+1))])));
  const key='file3-'+'a'.repeat(64)+'.bin';
  const body=await cipher.sealPart(key,raw.toString('base64'),{});
  assert.equal(Buffer.from(body.slice(3),'base64').length,partBytes+29);
  await assert.rejects(cipher.open(key.replace('a','b'),body));
  assert.equal(await cipher.open(key,await cipher.seal(key,'YQ==')),'YQ==');
});

test('chunked file handles the inline padding boundary and retries confirmed batches',async()=>{
  for(const size of [5*1024*1024+1,20*partBytes+4]){
    const d=device(size);
    let created=0;
    const create=d.drive.create;
    d.drive.create=async(...args)=>{
      if(++created===3)throw Error('Disconnected');
      await create(...args);
    };
    await assert.rejects(uploadFile(d.id,d.transport),/Disconnected/);
    const descriptor=await uploadFile(d.id,d.transport);
    assert.equal(created,descriptor.file.parts.length+1);
    if(descriptor.file.parts.length>16){
      let reads=0;
      const get=d.drive.get;
      d.drive.get=async n=>{
        if(++reads===18)throw Error('Offline');
        return get(n);
      };
      await assert.rejects(downloadFile(d.id,descriptor,d.transport),/Offline/);
      d.verify(await downloadFile(d.id,descriptor,d.transport));
      assert.equal(reads,descriptor.file.parts.length+1);
    }else d.verify(await downloadFile(d.id,descriptor,d.transport));
    const initial=d.staged.size;
    d.receipts.clear(); // A fresh device cannot recover a missing part from a prior download.
    d.objects.delete(descriptor.file.parts.at(-1));
    await assert.rejects(downloadFile(d.id,descriptor,d.transport),/missing/);
    assert.equal(d.staged.size,initial);
  }
});

test('a legacy unsupported original cannot produce a broken backup',async()=>{
  const d=device(64);
  const file={id:d.id,name:'old.dat',mime:'application/octet-stream'};
  await assert.rejects(stageBackup(async(cmd,p)=>cmd==='asset'?{...file,content:'YWJj'}:d.call(cmd,p),
    '',[{kind:'attachment',value:file}]),/unsupported file/);
  assert.equal(d.staged.size,0);
});

test('legacy inline text survives readable and protected v3 backups with its links and bytes',async()=>{
  const d=device(0),content=Buffer.from('Read again · ಕನ್ನಡ').toString('base64');
  const original={id:d.id,name:'notes.txt',mime:'application/octet-stream',content};
  const [{value:file},task,journal]=readBackup(writeBackup([
    {kind:'attachment',value:original},
    {kind:'task',value:makeTask('Read',{attachments:[d.id]})},
    {kind:'journal',value:makeJournal('2026-12-17',{body:'Today',history:[{at:1,body:'Earlier',attachments:[d.id]}]})}
  ]));
  const call=async(cmd,p)=>cmd==='asset'?file:d.call(cmd,p);
  const rows=[{kind:'attachment',value:{id:file.id,name:file.name,mime:file.mime}},task,journal];
  for(const password of ['','temporary test password']){
    const backup=await stageBackup(call,password,rows);
    if(!password){
      const archive=JSON.parse(Buffer.from(d.staged.get(backup.id)[0],'base64').toString());
      assert.equal(archive.records[0].value.mime,'text/plain');
    }
    const [{value:asset},savedTask,savedJournal]=await readFileBackup(call,backup,password);
    assert.equal(asset.mime,'text/plain');
    assert.equal(asset.id,d.id);
    assert.deepEqual(d.staged.get(asset.draftFile),[content]);
    assert.deepEqual(savedTask.value.attachments,[asset.id]);
    assert.deepEqual(savedJournal.value.history[0].attachments,[asset.id]);
  }
  assert.deepEqual(file,original);
});

test('older v3 generic text metadata requires valid content and a matching extension',async()=>{
  const d=device(0);
  async function read(mime,content){
    const row={kind:'attachment',value:{id:d.id,name:'notes.txt',mime,byteLength:Buffer.byteLength(content,'base64')}};
    const bytes=Buffer.from('{"v":3,"format":"kritado","records":[\n'+JSON.stringify(row)+'\n,"'+content+'"\n]}\n');
    d.staged.set('archive',[bytes.toString('base64')]);
    return readFileBackup(d.call,{id:'archive',byteLength:bytes.length});
  }
  const generic='application/octet-stream';
  await assert.rejects(read(generic,'/wA='));
  await assert.rejects(read('application/pdf','YWJj'));
  assert.deepEqual([...d.staged.keys()],['archive']);
  const [{value}]=await read(generic,'YWJj');
  assert.equal(value.mime,'text/plain');
  assert.deepEqual(d.staged.get(value.draftFile),['YWJj']);
});

test('portable restore accounts for native row lengths and rejects malformed records before reading more frames',async()=>{
  const {restoreSize}=await import('../app/model.js');
  const row=16*1024*1024,total=256*1024*1024;
  assert.equal(restoreSize(total-row-4,row),total);
  assert.throws(()=>restoreSize(total-row-3,row),/restore limit/);
  assert.throws(()=>restoreSize(0,row+1),/restore limit/);
  const d=device(0),file={id:d.id,byteLength:partBytes+1};
  const malformed='{"v":3,"format":"kritado","records":[\n{"kind":"task","value":{"id":"a","title":""}}\n';
  const frame=Buffer.alloc(partBytes,32);frame.write(malformed);
  d.staged.set(file.id,[frame.toString('base64')]);
  await assert.rejects(readFileBackup(d.call,file),/without a title/);
  assert.equal(d.staged.size,1);
});

test('full backups reject missing task, journal and revision attachments before publishing',async()=>{
  const d=device(0),attachments=[d.id];
  for(const row of [
    {kind:'task',value:makeTask('Read',{attachments})},
    {kind:'journal',value:makeJournal('2026-12-17',{body:'Now',attachments})},
    {kind:'journal',value:makeJournal('2026-12-17',{body:'Now',history:[{at:1,body:'Then',attachments}]})}
  ]){
    assert.throws(()=>writeBackup([row]),/missing/);
    await assert.rejects(stageBackup(d.call,'temporary test password',[row]),/missing/);
    assert.equal(d.staged.size,0);
  }
});

test('a small backup detects edits during the native snapshot and while choosing a destination',async()=>{
  const task=makeTask('Read'),workspace={task:new Map([[task.id,task]]),attachment:new Map()};
  const all=async()=>[{kind:'task',value:structuredClone(task)}];
  const snapshot=await backupSnapshot(all,workspace);
  assert.equal(snapshot.stream,false);
  snapshot.verify();
  workspace.task.set(task.id,{...task,title:'Read again'});
  assert.throws(snapshot.verify,/workspace changed/);
  await assert.rejects(backupSnapshot(async()=>{workspace.task.clear();return all();},workspace),/workspace changed/);
});

test('a paged original exceeds 96 MiB, deduplicates and verifies every frame',async()=>{
  const d=device(256*partBytes+7);
  const meta=await uploadFile(d.id,d.transport);
  assert(meta.file.root);assert(d.objects.size<30);
  const stagePart=d.call;
  let count=0;
  const read=await downloadFile(d.id,meta,{...d.transport,call:async(cmd,p)=>{
    if(cmd==='stagePart'){
      assert.equal(p.index,count++);
      assert.equal(p.content,await d.call('filePart',{id:d.id,index:p.index}));
    }else if(cmd==='filePart')return d.call(cmd,{...p,draft:false});
    else return stagePart(cmd,p);
  }});
  assert.equal(read.byteLength,d.original.byteLength);
  assert.equal(count,257);
  d.objects.delete(meta.file.root);
  await assert.rejects(downloadFile(d.id,meta,d.transport),/index/);
});

test('book-only archives preserve native stream detection and require a visibility-aware reader',async()=>{
  const d=device(320);
  const original='{"v":3,"format":"kritado","records":[';
  for(const bookOnly of [false,true]){
    const entry=makeJournal('2026-12-17',{body:'Reading notes',bookOnly,attachments:[d.id]});
    const rows=[{kind:'attachment',value:d.original},{kind:'journal',value:entry}];
    for(const password of ['','temporary test password']){
      const file=await stageBackup(d.call,password,rows);
      if(!password){
        const header=Buffer.from(d.staged.get(file.id)[0],'base64').toString().split('\n')[0];
        assert.equal(header.slice(0,8),original.slice(0,8));
        assert.equal(header===original,!bookOnly);
      }
      const restored=await readFileBackup(d.call,file,password);
      assert.equal(Boolean(restored.find(r=>r.kind==='journal').value.bookOnly),bookOnly);
      d.verify(restored.find(r=>r.kind==='attachment').value);
    }
  }
});

test('readable and protected archives restore the complete original, reject damage and discard abandoned stages',async()=>{
  const d=device(5*1024*1024+11);
  const rows=[{kind:'attachment',value:d.original},{kind:'task',value:makeTask('Read',{attachments:[d.id]})}];
  for(const password of ['','temporary test password']){
    const initial=d.staged.size;
    await assert.rejects(stageBackup(d.call,password,rows,p=>p<.5),/cancelled/);
    assert.equal(d.staged.size,initial);
    const file=await stageBackup(d.call,password,rows);
    assert.equal(await protectedStage(d.call,file),!!password);
    let frames=0;
    await assert.rejects(readFileBackup(d.call,file,password,()=>++frames<6),/cancelled/);
    assert.equal(d.staged.size,initial+1);
    const parsed=await readFileBackup(d.call,file,password);
    d.verify(parsed.find(r=>r.kind==='attachment').value);
    assert.deepEqual(parsed.find(r=>r.kind==='task').value.attachments,[d.id]);
    const before=d.staged.size;
    if(password)await assert.rejects(readFileBackup(d.call,file,'wrong password'));
    const parts=d.staged.get(file.id),last=Buffer.from(parts.at(-1),'base64');
    last[last.length-2]^=1;
    parts[parts.length-1]=last.toString('base64');
    await assert.rejects(readFileBackup(d.call,file,password));
    assert.equal(d.staged.size,before);
  }
});

test('attachment lists survive round trips beyond 25 and staged text rejects invalid UTF-8',async()=>{
  const files=Array.from({length:1000},()=>({kind:'attachment',value:{id:crypto.randomUUID(),name:'a.txt',mime:'text/plain',content:'YQ=='}}));
  const ids=files.map(f=>f.value.id);
  const item=makeJournal('2030-01-01',{id:'j:'+crypto.randomUUID(),body:'Words',attachments:ids});
  const list=readBackup(writeBackup([{kind:'journal',value:item},{kind:'task',value:makeTask('Read',{attachments:ids})},...files]));
  for(const row of list.slice(0,2))assert.deepEqual(row.value.attachments,ids);
  const file={id:ids[0],name:'a.md',mime:'text/plain',byteLength:2};
  await assert.rejects(checkStaged(file,async()=>'/wA='));
});

test('multilingual text and history stream without a second full workspace read',async t=>{
  const d=device(0),workspace={attachment:new Map(),journal:new Map()};
  const body='ಕನ್ನಡ తెలుగు हिन्दी '.repeat(1500);
  for(let i=0;i<65;i++){
    const item=makeJournal('2030-01-01',{id:'j:'+crypto.randomUUID(),body:i+body,history:[{at:1,body}]});
    workspace.journal.set(item.id,item);
  }
  const {stream,records,verify}=await backupSnapshot(d.call,workspace);
  assert.ok(stream);
  const check=async(file,password='')=>{
    const restored=await readFileBackup(d.call,file,password);
    assert.equal(restored.length,workspace.journal.size);
    for(const {value} of restored){
      assert.equal(value.body,workspace.journal.get(value.id).body);
      assert.equal(value.history[0].body,body);
    }
  };
  for(const password of ['','temporary test password'])await check(await stageBackup(d.call,password,records),password);
  const {localRecovery}=await import('../app/backup.js');
  const native=async(cmd,p)=>{
    if(cmd!=='recovery')return d.call(cmd,p);
    assert.equal(p.action,'save');
    const byteLength=d.staged.get(p.assetId).reduce((n,part)=>n+Buffer.byteLength(part,'base64'),0);
    await check({id:p.assetId,byteLength});
    return 'verified';
  };
  const original=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{setItem(){}}});
  t.after(()=>original?Object.defineProperty(globalThis,'localStorage',original):delete globalThis.localStorage);
  assert.equal(await localRecovery({workspace,native,waitForSaves:async()=>{}}).capture(),'verified');
  verify();
  const first=records[0].value;
  workspace.journal.set(first.id,{...first,body:'New edit'});
  assert.throws(verify,/workspace changed/);
});
