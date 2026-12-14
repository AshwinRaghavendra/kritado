// Exercise the CloudKit transport with isolated local replicas and the real merge engine.
import assert from 'node:assert/strict';
globalThis.chrome={webview:{addEventListener(){}}};
const {iCloudDrive}=await import('../app/icloud.js');
const {openCloud}=await import('../app/onedrive.js');
const {syncTasks}=await import('../app/sync.js');

const objects=new Map(),feed=[];
let account='apple-account-one',quota=false,expire='',damaged=false;
function replica(){
  const chunks=new Map();
  const actor=crypto.randomUUID(),values=new Map(),shadows=new Map(),dirty=new Set(),seen=new Set();
  let clock=0,rev=0,pending='',cursor=null,snapshots=0;
  async function request(command,data){
    if(command==='iCloudTransfer'){
      if(data.account&&data.account!==account)return {failure:'Account changed'};
      if(data.action==='identity')return account;
      if(data.action==='get'){
        if(data.name.startsWith('snapshot1-')&&objects.has(data.name)){
          snapshots++;
          if(damaged)return 'damaged snapshot';
        }
        return objects.get(data.name)??null;
      }
      if(data.action==='create'){
        if(quota)return {failure:'iCloud storage is full',retryAfter:60};
        if(objects.has(data.name))return false;
        objects.set(data.name,data.body);feed.push(data.name);return true;
      }
      assert.equal(data.action,'page');
      if(data.token&&data.token===expire){expire='';return {expired:true};}
      const start=Number(data.token),end=Math.min(start+3,feed.length);
      return {names:feed.slice(start,end).filter(n=>!n.startsWith('snapshot1-')),next:String(end),more:end<feed.length};
    }
    if(command==='iCloudCursor'){
      if(data.token!==undefined)cursor=data.token;
      return cursor;
    }
    if(command==='asset')return values.get('attachment/'+data.id);
    if(command==='load')return [...values].map(([key,value])=>({kind:key.split('/')[0],value}));
    if(command==='syncChunk'){
      const key=data.direction+'/'+data.name;
      if(data.body!==undefined)chunks.set(key,data.body);
      return chunks.get(key)??null;
    }
    if(command==='syncRead'){
      const keys=[...new Set([...dirty,...data.keys])];
      return {actor,rev,clock,pending,dirty:[...dirty],seen:data.names.filter(n=>seen.has(n)),
        rows:keys.map(key=>({key,value:values.get(key),shadow:shadows.get(key)}))};
    }
    assert.equal(command,'commit');
    const txn=data.syncTxn;
    assert.equal(rev,txn.rev);
    rev++;clock=txn.clock;pending=txn.pending;
    if(txn.seen)seen.add(txn.seen);
    for(const row of txn.shadows){shadows.set(row.key,row.shadow);dirty.delete(row.key);}
    for(const {kind,value} of data.upsert)values.set(kind+'/'+value.id,value);
    for(const {kind,id} of data.drop)values.delete(kind+'/'+id);
  }
  const drive=iCloudDrive(null,request);
  return {values,drive,request,get cursor(){return cursor;},get pending(){return pending;},get snapshots(){return snapshots;},
    edit(fields,key='task/sample'){
      if(fields===null)values.delete(key);
      else values.set(key,{...values.get(key),id:key.split('/')[1],...fields});
      dirty.add(key);rev++;
    },
    async connect(bound){
      const cloud=await openCloud(drive,bound);
      drive.bind(cloud.workspace);
      return {bound:cloud.bound,sync:options=>syncTasks({...cloud,call:request,...options})};
    }};
}
const phone=replica(),ipad=replica();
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
phone.edit({notes:'after quota failure'});quota=true;
await assert.rejects(p.sync(),error=>error.retryAfter===60&&/full/.test(error.message));
assert(phone.pending,'A rejected upload must remain pending');
quota=false;await p.sync();expire=ipad.cursor;await q.sync();
assert.equal(ipad.values.get('task/sample').notes,'after quota failure');
damaged=true;
const recovered=replica();await (await recovered.connect()).sync();
assert.deepEqual(recovered.values.get('task/sample'),phone.values.get('task/sample'));
damaged=false;
const book='b:'+crypto.randomUUID(),entry='j:desk',content=btoa('Inventory for the new desk.');
phone.edit({name:'Desk projects',entries:{[entry]:1024}},'book/'+book);
phone.edit({day:'2026-12-07',type:'entry',body:'Setup',created:1,updated:2,deleted:0,attachments:['inventory']},'journal/'+entry);
phone.edit({name:'inventory.txt',mime:'text/plain',content},'attachment/inventory');
await p.sync();
const chunk=[...objects.keys()].find(n=>n.startsWith('file3-')),sealed=objects.get(chunk);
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
const fresh=replica();await (await fresh.connect()).sync();
assert.equal(fresh.values.has('task/sample'),false);
assert.equal(fresh.values.get('template/daily').prompt,'What changed today?');
assert.equal(fresh.values.get('attachment/inventory').content,content);
account='apple-account-two';
const before=objects.size;phone.edit({title:'private offline edit'});
await assert.rejects(p.sync(),/Account changed/);assert.equal(objects.size,before);
assert(phone.pending);assert.equal(phone.values.get('task/sample').title,'private offline edit');
console.log('Verified iCloud snapshot bootstrap, offline convergence, token expiry, quota retry, damaged snapshot fallback, account isolation, journal books, deletion recovery and missing attachment retry.');
