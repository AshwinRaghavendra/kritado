import test from 'node:test';
import assert from 'node:assert/strict';

// No access to user accounts or device storage. Each test starts with a new
// Drive namespace and uses the production workspace, encryption and file code.
globalThis.chrome={webview:{addEventListener(){}}};
const {driveFixture}=await import('./fixtures/drive.mjs');
const {openCloud}=await import('../app/onedrive.js');
const {makeTask}=await import('../app/model.js');
const {uploadFile,downloadFile}=await import('../app/sync-files.js');

for(const populated of [false,true]){
  test('first connection race with '+(populated?'saved work':'empty devices')+' converges without deleting a marker',async()=>{
    const {device,objects,faults}=driveFixture(),a=device(),b=device();
    if(populated)b.edit(makeTask('Already saved',{id:'existing',notes:'Preserve this note'}));
    faults.beforeCreate=()=>b.sync();
    await a.sync();
    assert.equal(objects.filter(f=>f.name.endsWith('workspace-v2.bin')).length,2);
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
  const transport={...cloud,onProgress(){},call:async command=>command==='asset'?asset:null};
  return {asset,send:()=>uploadFile(asset.id,transport),read:meta=>downloadFile(asset.id,meta,transport)};
}

test('5 MiB upload reserves IDs once and a fresh receiver verifies all 14 chunks',async t=>{
  const {device,requests}=driveFixture(),cloud=await openCloud(device().drive);
  const file=media(cloud);
  requests.length=0;
  const meta=await file.send();
  assert.equal(meta.file.parts.length,14);
  assert.equal(requests.filter(op=>op==='reserve').length,1);
  assert.equal(requests.filter(op=>op==='create').length,14);
  t.diagnostic(requests.length+' requests for 14 distinct parts');
  assert.ok(requests.length<=48,'Avoid per-part marker scans and reservations');
  const reader=media(await openCloud(device().drive));
  assert.equal((await reader.read(meta)).content,file.asset.content);
});

test('concurrent chunk uploads with different ciphertext are authenticated before reuse',async()=>{
  const {device,faults,objects}=driveFixture();
  const a=media(await openCloud(device().drive),512),b=media(await openCloud(device().drive),512);
  faults.beforeCreate=()=>b.send();
  const meta=await a.send();
  const copies=objects.filter(f=>f.name.includes('file3-'));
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
  assert.equal(objects.filter(f=>f.name.includes('file3-')).length,1);
  const ticket=await cloud.drive.prepareReset(cloud.bound);
  faults.beforeCreate=async()=>{while(!await cloud.drive.resumeReset(ticket)){}};
  await assert.rejects(media(cloud,513).send(),/reset while this device was uploading/);
  assert.equal(objects.length,0);
});
