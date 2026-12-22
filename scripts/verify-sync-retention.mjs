import assert from 'node:assert/strict';
import test from 'node:test';
import {syncStore} from './fixtures/sync-store.mjs';

globalThis.chrome={webview:{addEventListener(){}}};
const {batchCipher,compactSync,syncTasks}=await import('../app/sync.js');
const {graphDrive}=await import('../app/onedrive.js');
const actor=crypto.randomUUID(),peer=crypto.randomUUID(),workspace=crypto.randomUUID();
const name=(a,clock)=>'k3-'+a+'-'+clock+'.bin';

test('Compaction preserves restored records, tombstones and shared file parts within a bounded scan',async()=>{
  const cipher=await batchCipher(btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))),workspace);
  const files=new Map(),known=new Set();
  async function put(a,clock,...changes){
    const n=name(a,clock);
    files.set(n,await cipher.seal(n,changes));known.add(n);
  }
  const task=fields=>({key:'task/meeting',fields});
  const journal=(body,clock)=>({key:'journal/j:meeting',fields:{body,updated:clock},bodyAt:clock});
  const bookId='b:'+crypto.randomUUID();
  const book=members=>({key:'book/'+bookId,fields:{},members});
  const prompt=(id,fields)=>({key:'template/'+id,fields});
  await put(actor,136,prompt('reading',{name:'Reading',prompt:'Original'}),prompt('daily',{name:'Daily',prompt:'Original'}));
  await put(actor,137,prompt('reading',{prompt:'Windows edit'}));
  await put(peer,137,prompt('daily',{prompt:'Android edit'}));
  await put(actor,138,{key:'list/shop',fields:{name:'Shop',sections:['Pantry']}},
    {key:'task/bread',fields:{title:'Bread',listId:'shop',section:'Pantry',rank:42}});
  await put(actor,139,{key:'list/shop',fields:{sections:[{id:'Pantry',name:'Baking'}]}});
  await put(peer,139,{key:'task/bread',fields:{notes:'Whole grain'}});
  await put(actor,140,{key:'settings/preferences',fields:{journalTemplates:[
    {id:'legacy',name:'Archive',body:'An older prompt'},
    {id:'discarded',name:'Removed',body:'Old text'}]}});
  await put(peer,141,{key:'template/discarded',fields:null});
  await put(actor,1,task({title:'Notes',notes:'Original'}),book({'j:intro':100,'j:outro':500,'j:removed':750}));
  await put(actor,2,{...journal('First',2),fields:{day:'2025-01-01',type:'entry',created:2,createdZone:{name:'Asia/Kathmandu',offsetMinutes:345},deleted:0,body:'First',updated:2,bookId,chapterOrder:1024}});
  for(let i=3;i<=22;i++){
    const revision=journal('Revision '+i,i);
    if(i===5)revision.fields.mood=4;
    const extra=i===3?[{...journal('Kept writing',3),key:'journal/j:removed',
      fields:{day:'2025-01-01',type:'entry',created:3,deleted:0,body:'Kept writing',updated:3,bookId,chapterOrder:750}}]:[];
    await put(actor,i,task({notes:'Edit '+i}),revision,...extra);
  }
  await put(peer,15,task({completed:1000}),journal('Offline fork',15),{key:'book/'+bookId,fields:{name:'Recitation'}});
  const longBody='Near the end of the walk, we sat beside the stream and listened to the rain.\n\n'.repeat(500)+'The last ferry reached the café at dusk. 晚安 🌙';
  await put(peer,26,task({priority:true}),{key:'journal/j:meeting',bodyAt:26,
    fields:{body:longBody,title:'Original title',formatted:false,updated:26}});
  const beforeRename={at:26,body:longBody,title:'Original title',formatted:false};
  await put(peer,27,{key:'journal/j:meeting',fields:{title:'New title',formatted:true,updated:27,history:[beforeRename]}},book({'j:removed':null,'j:intro':200}));
  await put(actor,23,{...task({}),links:[{id:'missing',present:false}]},{key:'journal/j:meeting',fields:{chapterOrder:2048}});
  await put(actor,24,{key:'task/deleted',fields:null},book({'j:outro':400,'j:added':750}));
  await put(actor,25,{key:'task/returned',fields:{title:'Recreated'},revive:true});
  files.set('kritado-workspace-v2.bin','recovery');files.set('foreign.txt','data');
  const call=async(cmd,{names})=>{assert.equal(cmd,'syncRead');return {actor,seen:names.filter(n=>known.has(n))};};
  const drive={
    async *pages(changes,versions){
      const names=[...files.keys()];
      for(let i=0;i<names.length;i+=8)yield versions?names.slice(i,i+8).map(n=>({name:n,etag:'"version"'})):names.slice(i,i+8);
    },
    async get(n){return files.get(n)??null;},
    async removeBatch(n,etag){assert.equal(etag,'"version"');assert(n.startsWith('k3-'+actor));return files.delete(n);}
  };
  async function restore(reverse=false){
    const {values,shadows,call}=syncStore({actor:peer});
    const source=reverse?{...drive,async *pages(){yield [...files.keys()].reverse();}}:drive;
    await syncTasks({workspace,drive:source,cipher,call});
    return {records:Object.fromEntries(values),existence:Object.fromEntries([...shadows].map(([k,v])=>[k,JSON.parse(v).existence??null]))};
  }
  const before=await restore(),newestFirst=await restore(true);
  for(const snapshot of [before,newestFirst]){
    const rows=snapshot.records;
    assert.equal(rows['template/reading'].prompt,'Windows edit');
    assert.equal(rows['template/daily'].prompt,'Android edit');
    assert.equal(rows['template/legacy'].prompt,'An older prompt');
    assert(!rows['template/discarded']);assert(!rows['settings/preferences'].journalTemplates);
    const bread=rows['task/bread'];
    assert.equal(bread.notes,'Whole grain');assert.equal(bread.rank,42);
    assert.equal(rows['list/shop'].sections.find(section=>section.id===bread.section).name,'Baking');
  }
  assert.equal(before.records['journal/j:meeting'].body,longBody);
  const contents={'j:intro':200,'j:outro':400,'j:added':750,'j:meeting':2048};
  assert.deepEqual(before.records['book/'+bookId],{id:bookId,name:'Recitation',entries:contents});
  assert.equal(before.records['journal/j:removed'].body,'Kept writing');
  assert.deepEqual(newestFirst.records['book/'+bookId].entries,contents);
  assert(!Object.hasOwn(before.records['journal/j:meeting'],'bookId'));
  assert(!Object.hasOwn(before.records['journal/j:meeting'],'chapterOrder'));
  assert.equal(before.records['task/meeting'].notes,'Edit 22');
  assert.equal(before.records['task/meeting'].completed,1000);
  assert.equal(before.records['journal/j:meeting'].history.length,6);
  assert(!Object.hasOwn(before.records['journal/j:meeting'],'mood'));
  assert.deepEqual(before.records['journal/j:meeting'].history.find(v=>v.title==='Original title'),beforeRename);
  const options={workspace,drive,cipher,call};
  assert.equal((await compactSync(options)).checked,0);
  known.delete(name(actor,4)); // An unacknowledged object is never pruned.
  const compacted=await compactSync(options,Infinity,true);
  assert(compacted.removed>=10);
  assert.equal(files.has(name(actor,4)),true);
  assert(!files.has(name(actor,5)),'Retired metadata should not pin a superseded batch.');
  assert.deepEqual(await restore(),before);
  for(const n of [name(actor,1),name(actor,2),name(actor,23),name(actor,24),name(actor,25),name(peer,15),'foreign.txt','kritado-workspace-v2.bin'])assert(files.has(n));
  assert.equal((await compactSync(options,Infinity,true)).removed,0);

  for(let i=26;i<=135;i++)await put(actor,i,task({notes:'New '+i}));
  const pass=await compactSync(options);
  assert.equal(pass.checked,48);assert(pass.next>0);assert(pass.removed<=47);
  const next=await compactSync(options,pass.next,true);
  assert(next.checked<=48);assert(next.next<pass.next);

  // A verified deletion from the same writer covers older links and manifests.
  // Retention must never infer that chunk contents are unreferenced globally.
  const chunk='file3-'+'e'.repeat(64)+'.bin';
  files.set(chunk,'shared bytes');
  await put(actor,150,{key:'attachment/report',fields:{name:'report.txt',mime:'text/plain',file:{chars:4,parts:[chunk]}}});
  await put(actor,151,{key:'task/report',fields:{title:'Report'},links:[{id:'report',present:true}]});
  await put(actor,152,{key:'task/report',fields:null});
  await put(actor,153,{key:'attachment/report',fields:null});
  await compactSync(options,Infinity,true);
  assert(!files.has(name(actor,150))&&!files.has(name(actor,151)));
  assert(files.has(name(actor,152))&&files.has(name(actor,153))&&files.has(chunk));
});

test('Graph deletes only versioned batches from the bound workspace',async()=>{
  let status=412,requests=0,marker='test marker';
  const graph=graphDrive('',{access_token:'fixture',expires_in:3600},()=>{},async(cmd,d)=>{
    if(d.method==='GET'){
      if(d.url.includes('select=id,parentReference'))return {status:200,body:JSON.stringify({id:'folder',parentReference:{driveId:'drive'}})};
      assert(d.url.includes('kritado-workspace-v2.bin'));
      return {status:200,body:marker};
    }
    requests++;assert.equal(d.method,'DELETE');assert.equal(d.ifMatch,'"rev"');
    assert.equal(new URL(d.url).pathname,'/v1.0/me/drive/special/approot:/'+name(actor,1));
    return {status,body:''};
  });
  await graph.identity();graph.bindGeneration(workspace,marker);
  for(status of [404,412,204])assert.equal(await graph.removeBatch(name(actor,1),'"rev"'),status===204);
  for(const n of ['foreign.txt','kritado-workspace-v2.bin','file3-'+'0'.repeat(64)+'.bin',name(actor,1).replace('k3-','k2-')])await assert.rejects(graph.removeBatch(n,'"rev"'));
  await assert.rejects(graph.removeBatch(name(actor,1),'*'));
  marker='replacement';
  await assert.rejects(graph.removeBatch(name(actor,1),'"rev"'),error=>error.bindingChanged===true);
  assert.equal(requests,3);
});
