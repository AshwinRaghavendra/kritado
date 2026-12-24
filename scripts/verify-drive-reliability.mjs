import test from 'node:test';
import assert from 'node:assert/strict';

// No access to user accounts or device storage. Each test starts with a new
// Drive namespace and uses the production workspace, encryption and file code.
globalThis.chrome={webview:{addEventListener(){}}};
const {driveFixture}=await import('./fixtures/drive.mjs');
const {openFastCloud}=await import('../app/onedrive.js');
async function openCloud(store){
  const session=await openFastCloud(store,null,false,()=>true);
  return {...session,store};
}
const {makeTask}=await import('../app/model.js');
const {uploadFile,downloadFile}=await import('../app/sync-files.js');

for(const populated of [false,true]){
  test('first connection race with '+(populated?'saved work':'empty devices')+' converges without deleting a marker',async()=>{
    const {device,objects,faults}=driveFixture(),a=device(),b=device();
    if(populated)b.edit(makeTask('Already saved',{id:'existing',notes:'Preserve this note'}));
    faults.beforeCreate=()=>b.sync();
    await a.sync();
    assert.equal(objects.filter(f=>f.name.endsWith('workspace-v3.bin')).length,2);
    assert.equal(a.bound.id,b.bound.id);
    a.edit(makeTask('After setup',{id:'after'}));
    await a.sync();await b.sync();
    const reader=device();await reader.sync();
    for(const d of [a,b,reader]){
      assert.equal(d.values.get('task/after').title,'After setup');
      if(populated)assert.equal(d.values.get('task/existing').notes,'Preserve this note');
    }
  });
}

test('independent populated workspaces require an explicit decision and stay isolated',async()=>{
  const {device,objects,prefix}=driveFixture(),a=device();
  a.edit(makeTask('First',{id:'one'}));await a.sync();
  const first=objects.splice(0);
  const b=device();b.edit(makeTask('Second',{id:'two'}));await b.sync();
  objects.unshift(...first);
  const before=structuredClone(objects);
  await assert.rejects(device().sync(),/Multiple Google Drive workspaces/);
  assert.deepEqual(objects,before);
  for(const [index,key] of ['one','two'].entries()){
    const reader=device(prefix,counts=>{assert.deepEqual(counts,[1,1]);return index;});
    await reader.sync();assert.deepEqual([...reader.values.keys()],['task/'+key]);
  }
  assert.deepEqual(objects,before);
});

function media(cloud,size=5*1024*1024){
  const bytes=Buffer.alloc(size,65);
  for(let i=0;i<size;i+=384*1024)bytes[i]=66+i/(384*1024);
  const asset={id:'photo',name:'writing.txt',mime:'text/plain',content:bytes.toString('base64')};
  const staged=new Map();
  const transport={...cloud,onProgress(){},call:async(command,d)=>{
    if(command==='asset')return asset;
    if(command==='stagePart'){
      if(!staged.has(d.id))staged.set(d.id,[]);
      staged.get(d.id)[d.index]=d.content;
    }
    if(command==='filePart')return staged.get(d.id)?.[d.index];
    return null;
  }};
  return {asset,staged,async send(){
    const parts=cloud.drive.parts(transport.call);
    try{
      const meta=await uploadFile(asset.id,{...transport,parts});
      await parts.flush();
      return {meta,blobs:parts.blobs};
    }finally{await parts.drain();}
  },async read({meta,blobs}){
    // Install the authentic group index exactly as a fresh peer would.
    const logical='k3-'+crypto.randomUUID()+'-1.bin';
    await cloud.drive.publish(await cloud.drive.prepare([[logical,[{key:'attachment/'+asset.id,fields:meta}]]],blobs,true));
    for await(const page of cloud.drive.pages(false)){
      if(page.includes(logical))return downloadFile(asset.id,meta,transport);
    }
    assert.fail('Manifest missing');
  }};
}

test('5 MiB of compressible text packs 14 parts into one verified group and restores',async t=>{
  const {device,requests}=driveFixture(),cloud=await openCloud(device().drive);
  const file=media(cloud);
  requests.length=0;
  const meta=await file.send();
  assert.equal(meta.meta.file.parts.length,14);
  assert.equal(requests.filter(op=>op==='reserve').length,1);
  assert.equal(requests.filter(op=>op==='create').length,1);
  t.diagnostic(requests.length+' requests for 14 distinct parts');
  assert.equal(requests.filter(op=>op==='list').length,2,'One marker lookup and one batch lookup');
  assert.equal(requests.filter(op=>op==='read').length,2,'Only the marker is read before and after uploading');
  requests.length=0;
  await file.send();
  assert.equal(requests.filter(op=>op==='read').length,3,'Verify every frame in the reused group');
  assert.ok(!requests.includes('create')&&!requests.includes('reserve'));
  const reader=media(await openCloud(device().drive));
  const saved=await reader.read(meta);
  assert.equal(saved.byteLength,5*1024*1024);
  assert.equal(reader.staged.get(saved.draftFile).join(''),file.asset.content);
});

test('incomplete lookups and wrong upload receipts never acknowledge a part',async()=>{
  const {device,requests,faults}=driveFixture(),cloud=await openCloud(device().drive);
  requests.length=0;
  faults.partsPage=page=>page.incompleteSearch=true;
  await assert.rejects(media(cloud,512).send(),/incomplete/);
  assert.ok(!requests.includes('create'));
  faults.partsPage=null;
  for(const [index,field] of ['id','name','size','sha256Checksum'].entries()){
    faults.confirm=ack=>ack[field]='wrong';
    await assert.rejects(media(cloud,513+index).send(),/did not confirm|different file/);
  }
});

test('missing checksum or size falls back to readback and text index pages use their wire digest',async()=>{
  const {device,requests,faults}=driveFixture(),cloud=await openCloud(device().drive);
  for(const [index,field] of ['size','sha256Checksum'].entries()){
    requests.length=0;
    faults.confirm=ack=>delete ack[field];
    await media(cloud,512+index).send();
    assert.equal(requests.filter(op=>op==='read').length,3);
  }
  faults.confirm=null;
  requests.length=0;
  const parts=cloud.drive.parts(async()=>null);
  await parts.add('file3-'+'a'.repeat(64)+'.bin',Buffer.alloc(36).toString('base64'),null,'index');
  await parts.flush();await parts.drain();
  assert.equal(requests.filter(op=>op==='read').length,2);
});

test('retry after a lost response verifies the reserved ID on conflict even if the first listing is stale',async()=>{
  const {device,requests,faults,objects}=driveFixture(),cloud=await openCloud(device().drive);
  const file=media(cloud,512);
  faults.lost=true;
  await assert.rejects(file.send(),/lost/);
  faults.partsPage=page=>page.files=[];
  await assert.rejects(file.send(),/has not confirmed/);
  faults.partsPage=page=>{page.files=[];faults.partsPage=null;};
  requests.length=0;
  await file.send();
  assert.ok(requests.includes('create')&&!requests.includes('reserve'));
  assert.equal(requests.filter(op=>op==='read').length,3);
  assert.equal(objects.filter(f=>f.name.endsWith('.kblob')).length,1);
});

test('concurrent chunk uploads with different ciphertext are authenticated before reuse',async()=>{
  const {device,faults,objects}=driveFixture();
  const a=media(await openCloud(device().drive),512),b=media(await openCloud(device().drive),512);
  faults.beforeCreate=()=>b.send();
  const meta=await a.send();
  const copies=objects.filter(f=>f.name.endsWith('.kblob'));
  assert.equal(copies.length,2);
  assert.notEqual(copies[0].body,copies[1].body);
  await b.send();
  assert.equal((await a.read(meta)).content,b.asset.content);
  copies[1].body='unverified';
  await assert.rejects(b.send());
});

test('an interrupted upload retries without duplicating chunks or publishing after reset',async()=>{
  const {device,faults,objects}=driveFixture(),cloud=await openCloud(device().drive);
  const file=media(cloud,512);
  faults.lost=true;
  await assert.rejects(file.send(),/lost/);
  await file.send();
  assert.equal(objects.filter(f=>f.name.endsWith('.kblob')).length,1);
  const ticket=await cloud.store.prepareReset(cloud.bound);
  faults.beforeCreate=async()=>{while(!await cloud.store.resumeReset(ticket)){}};
  await assert.rejects(media(cloud,513).send(),/reset while this device was uploading/);
  assert.equal(objects.length,0);
});
