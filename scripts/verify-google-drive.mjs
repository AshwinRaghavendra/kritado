import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.chrome={webview:{addEventListener(){}}};
const {driveFixture}=await import('./fixtures/drive.mjs');
const {makeTask}=await import('../app/model.js');

test('Google Drive converges offline edits, compacts and isolates a reset from stale writers',async()=>{
  const {device,objects,writes,prefix,faults}=driveFixture();
  const windows=device(),android=device(),id='appointment',key='task/'+id;
  windows.edit(makeTask('Confirm appointment',{id,notes:'Original'}));
  await windows.sync();await android.sync();
  assert.equal(android.values.get(key).notes,'Original');
  windows.setOffline(true);
  windows.edit({...windows.values.get(key),notes:'Morning appointment'});
  await assert.rejects(windows.sync(),/offline/);
  android.edit({...android.values.get(key),completed:1771000000000});await android.sync();
  assert.equal(android.values.get(key).notes,'Original');assert.equal(windows.values.get(key).completed,0);
  windows.setOffline(false);faults.lost=true;await assert.rejects(windows.sync(),/Acknowledgment lost/);
  faults.expire=true;await windows.sync();await android.sync();
  for(const d of [windows,android]){
    assert.equal(d.values.get(key).notes,'Morning appointment');assert.equal(d.values.get(key).completed,1771000000000);
  }
  assert.equal(writes.length,new Set(writes).size);
  assert.ok(objects.every(f=>!f.body.includes('appointment')));
  const marker=objects.find(f=>f.name.endsWith('kritado-workspace-v3.bin'));
  objects.push({...marker,id:crypto.randomUUID()});
  await windows.sync(); // Identical marker copies are safe.
  assert.equal(windows.values.get(key).notes,'Morning appointment');
  objects.pop();

  // Keep an offline replica behind while the writer supersedes and prunes batches.
  android.setOffline(true);
  for(let i=1;i<=6;i++){
    windows.edit({...windows.values.get(key),notes:'Revision '+i});
    await windows.sync();
  }
  android.edit({...android.values.get(key),priority:true});
  assert((await windows.clean()).removed>=4);
  const restored=device();await restored.sync();
  assert.equal(restored.values.get(key).notes,'Revision 6');
  assert.equal(restored.values.get(key).completed,1771000000000);
  android.setOffline(false);await android.sync();await windows.sync();await restored.sync();
  assert.deepEqual(android.values.get(key),windows.values.get(key));
  assert.deepEqual(restored.values.get(key),windows.values.get(key));
  assert.equal(windows.values.get(key).priority,true);

  const ticket=await windows.drive.prepareReset(windows.bound);
  const stem=prefix+'g-'+ticket.generation+'-';
  const blob=hash=>stem+'p-'+ticket.generation+'-'+hash+'.kblob';
  const chunk=blob('a'.repeat(64));
  const others=['qa-'+crypto.randomUUID()+'-g-'+ticket.generation+'-'+chunk.slice(stem.length),
    prefix+'g-'+crypto.randomUUID()+'-'+chunk.slice(stem.length),stem+'unrelated.txt'];
  const extraChunks=Array.from({length:102},(_,i)=>blob(i.toString(16).padStart(64,'0')));
  for(const name of [chunk,...extraChunks,...others])objects.push({name,id:crypto.randomUUID(),body:'opaque'});
  const beforeReset=structuredClone(objects);
  faults.account='other-account';
  await assert.rejects(windows.drive.resumeReset(ticket),/Google account/);
  assert.deepEqual(objects,beforeReset);faults.account='tester';
  faults.failRemove=chunk;
  await assert.rejects(windows.drive.resumeReset(ticket),/Interrupted deletion/);
  assert(!objects.some(f=>f.id===ticket.markerId));
  assert.equal(windows.values.get(key).notes,'Revision 6');
  android.edit({...android.values.get(key),notes:'Keep offline edit'});
  await assert.rejects(android.sync(),/workspace changed or was cleared/);
  assert.equal(android.values.get(key).notes,'Keep offline edit');

  assert.equal(await windows.drive.resumeReset(ticket),false);
  assert(objects.some(f=>f.name.startsWith(stem)&&f.name.endsWith('.kblob')));
  // Two deletion pages, then an empty page confirms completion.
  assert.equal(await windows.drive.resumeReset(ticket),false);
  assert.equal(await windows.drive.resumeReset(ticket),true);
  assert.deepEqual(objects.map(f=>f.name),others);
  // A replacement workspace may exist by the time yesterday's reset is retried.
  const unrelatedGeneration=objects.splice(1,1)[0];
  const replacement=device();replacement.edit(makeTask('New workspace',{id:'new'}));await replacement.sync();
  objects.push(unrelatedGeneration);
  const afterReset=structuredClone(objects);
  assert(await windows.drive.resumeReset(ticket));
  assert.deepEqual(objects,afterReset);
  await assert.rejects(android.sync(),/workspace changed or was cleared/);
  assert.deepEqual(objects,afterReset);

  // A writer already past its preflight when the marker disappears cleans up its own late upload.
  const secondTicket=await replacement.drive.prepareReset(replacement.bound);
  const racing=device();await racing.sync();
  racing.edit({...racing.values.get('task/new'),notes:'Unsynced locally'});
  faults.beforeCreate=async()=>{
    assert.equal(await replacement.drive.resumeReset(secondTicket),false);
    assert.equal(await replacement.drive.resumeReset(secondTicket),true);
  };
  await assert.rejects(racing.sync(),/reset while this device was uploading/);
  assert.equal(racing.values.get('task/new').notes,'Unsynced locally');
  assert.deepEqual(objects.map(f=>f.name).sort(),others.slice().sort());
});
