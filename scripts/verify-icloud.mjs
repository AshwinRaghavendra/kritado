// Exercise the CloudKit transport with isolated local replicas and the real merge engine.
import test from 'node:test';
import {syncStore} from './fixtures/sync-store.mjs';
import assert from 'node:assert/strict';
globalThis.chrome={webview:{addEventListener(){}}};
const {iCloudDrive}=await import('../app/icloud.js');
const {openFastCloud}=await import('../app/onedrive.js');
const {syncTasks}=await import('../app/sync.js');

function replica(zone){
  const {objects,feed}=zone;
  const chunks=new Map();
  const store=syncStore(),{values}=store;
  let cursor=null,snapshots=0;
  async function request(command,data){
    const {account='apple-account-one',quota,expire,damaged}=zone;
    if(command==='iCloudTransfer'){
      if(data.account&&data.account!==account)return {failure:'Account changed'};
      if(data.action==='identity')return account;
      if(data.action==='get'){
        if(zone.failRead===data.name)return {failure:'Account changed'};
        if(data.name.endsWith('.kpack')&&objects.has(data.name)){
          snapshots++;
          if(damaged)return 'damaged snapshot';
        }
        return objects.get(data.name)??null;
      }
      if(data.action==='create'){
        if(quota)return {failure:'iCloud storage is full',retryAfter:60,quotaExceeded:true};
        if(objects.has(data.name))return false;
        objects.set(data.name,data.body);feed.push(data.name);return true;
      }
      assert.equal(data.action,'page');
      if(data.token&&data.token===expire){zone.expire='';return {expired:true};}
      const start=Number(data.token),end=Math.min(start+3,feed.length);
      return {names:feed.slice(start,end).filter(n=>!n.startsWith('snapshot1-')),next:String(end),more:end<feed.length};
    }
    if(command==='iCloudCursor'){
      if(data.token!==undefined)cursor=data.token;
      return cursor;
    }
    if(command==='syncChunk'){
      const key=data.direction+'/'+data.name;
      if(data.body!==undefined)chunks.set(key,data.body);
      return chunks.get(key)??null;
    }
    return store.call(command,data);
  }
  const drive=iCloudDrive(null,request);
  return {values,drive,request,get cursor(){return cursor;},get pending(){return store.pending;},get snapshots(){return snapshots;},
    edit(fields,key='task/sample'){
      store.edit(key,fields===null?null:{...values.get(key),id:key.split('/')[1],...fields});
    },
    async connect(bound){
      const cloud=await openFastCloud(drive,bound,false,()=>true);
      drive.bind(cloud.workspace);
      return {bound:cloud.bound,sync:options=>syncTasks({...cloud,call:request,...options})};
    }};
}
test('iCloud waits for every page to apply before advancing a change token',async()=>{
  const zone={objects:new Map(),feed:[]};
  const writer=replica(zone),source=await writer.connect();
  for(let i=0;i<5;i++){
    writer.edit({title:'Entry '+i},'task/entry'+i);await source.sync();
  }
  assert.equal(zone.feed.length,6);
  const peer=replica(zone),link=await peer.connect();
  zone.failRead=zone.feed.at(-1);
  await assert.rejects(link.sync(),/Account changed/);
  assert.equal(peer.cursor,null);
  assert(peer.values.size>0&&peer.values.size<5);
  zone.failRead=null;
  await link.sync();
  assert.equal(peer.cursor,'6');
  assert.equal(peer.values.get('task/entry4').title,'Entry 4');
  assert.equal(peer.values.size,5);
  assert.equal(zone.objects.size,6,'Readers must not create secondary snapshots');
});

test('iCloud replicas merge offline edits and recover snapshots, files and cursors without crossing accounts',async()=>{
  const objects=new Map(),zone={objects,feed:[]};
  const phone=replica(zone),ipad=replica(zone);
  const p=await phone.connect();
  phone.edit({title:'Desk',notes:'local',checkBack:'2026-12-12'});
  phone.edit({name:'Daily reflection',prompt:'What changed today?'},'template/daily');
  await p.sync();
  const q=await ipad.connect();
  await q.sync();
  assert.equal(ipad.values.get('task/sample').title,'Desk');
  assert.equal(ipad.values.get('task/sample').checkBack,'2026-12-12');
  assert.equal(ipad.values.get('template/daily').prompt,'What changed today?');
  assert(ipad.snapshots>0,'New replicas bootstrap from a compressed snapshot segment');
  phone.edit({title:'Desk lamp'});ipad.edit({notes:'offline edit'});
  await q.sync();await p.sync();await q.sync();
  assert.deepEqual(phone.values.get('task/sample'),ipad.values.get('task/sample'));
  assert.equal(ipad.values.get('task/sample').notes,'offline edit');
  assert.equal(ipad.values.get('task/sample').title,'Desk lamp');
  phone.edit({notes:'after quota failure'});zone.quota=true;
  await assert.rejects(p.sync(),error=>error.retryAfter===60&&/full/.test(error.message));
  assert(phone.pending,'A rejected upload must remain pending');
  zone.quota=false;await p.sync();zone.expire=ipad.cursor;await q.sync();
  assert.equal(ipad.values.get('task/sample').notes,'after quota failure');
  zone.damaged=true;
  const recovered=replica(zone),recover=await recovered.connect();
  await assert.rejects(recover.sync());
  assert.equal(recovered.cursor,null);
  zone.damaged=false;await recover.sync();
  assert.deepEqual(recovered.values.get('task/sample'),phone.values.get('task/sample'));
  const book='b:'+crypto.randomUUID(),entry='j:desk',content=btoa('Inventory for the new desk.');
  phone.edit({name:'Desk projects',entries:{[entry]:1024}},'book/'+book);
  phone.edit({day:'2026-12-07',type:'entry',body:'Setup',created:1,updated:2,deleted:0,attachments:['inventory']},'journal/'+entry);
  phone.edit({name:'inventory.txt',mime:'text/plain',content},'attachment/inventory');
  await p.sync();
  const chunk=[...objects.keys()].find(n=>n.endsWith('.kblob')),sealed=objects.get(chunk);
  // Each page holds three changes. A rejected early file must not hide later
  // independent edits, checkpoint past the file, or report success.
  for(let i=0;i<3;i++){
    phone.edit({title:'Later task '+i},'task/later'+i);
    await p.sync();
  }
  assert(sealed);objects.delete(chunk);
  await assert.rejects(q.sync(),/attachment chunk is missing/);
  assert.equal(ipad.values.get('task/later2').title,'Later task 2');
  assert(!ipad.values.has('attachment/inventory'));
  const beforeRetry=ipad.cursor;
  objects.set(chunk,sealed);
  phone.edit({title:'Another edit'},'task/later2');await p.sync();
  await assert.rejects(q.sync({commitRecords:txn=>{
    if(txn.upsert.some(row=>row.kind==='attachment'))throw Error('Workspace attachment storage is full.');
    return ipad.request('commit',txn);
  }}),/Free attachment space/);
  assert.equal(ipad.values.get('task/later2').title,'Another edit');
  assert(!ipad.values.has('attachment/inventory'));
  assert.equal(ipad.cursor,beforeRetry);
  await q.sync();
  assert.equal(ipad.values.get('attachment/inventory').content,content);
  assert.deepEqual(ipad.values.get('book/'+book).entries,{[entry]:1024});
  assert.equal(ipad.values.get('journal/'+entry).body,'Setup');
  assert.deepEqual(ipad.values.get('journal/'+entry).attachments,['inventory']);
  phone.edit(null,'task/sample');await p.sync();await q.sync();
  assert.equal(ipad.values.has('task/sample'),false);
  const fresh=replica(zone);await (await fresh.connect()).sync();
  assert.equal(fresh.values.has('task/sample'),false);
  assert.equal(fresh.values.get('template/daily').prompt,'What changed today?');
  assert.equal(fresh.values.get('attachment/inventory').content,content);
  zone.account='apple-account-two';
  const before=objects.size;phone.edit({title:'private offline edit'});
  await assert.rejects(p.sync(),/Account changed/);assert.equal(objects.size,before);
  assert(phone.pending);assert.equal(phone.values.get('task/sample').title,'private offline edit');
});
