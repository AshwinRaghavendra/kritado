import test from 'node:test';
import assert from 'node:assert/strict';

test('a late native acknowledgement cannot lose a saved note on the next edit',async t=>{
  let receive,reply,disk;
  globalThis.chrome={webview:{
    addEventListener(name,handler){if(name==='message')receive=handler;},
    postMessage({id,data}){
      disk=data.upsert[0].value;
      reply=()=>receive({data:{id,ok:true,value:true}});
    }
  }};
  const {checkMessageSize,messageLimit}=await import('../app/native.js');
  assert.equal(messageLimit,513*1024*1024);
  assert.doesNotThrow(()=>checkMessageSize(messageLimit));
  assert.throws(()=>checkMessageSize(messageLimit+1),/too large/);
  const {data,commitWorkspace}=await import('../app/workspace.js');
  const {makeTask}=await import('../app/model.js');
  const task=makeTask('Call bookshop',{id:'bookshop',notes:'Before'});
  data.task.set(task.id,task);
  const save=changes=>commitWorkspace([{kind:'task',value:{...data.task.get(task.id),...changes}}],[],()=>{});
  t.mock.timers.enable({apis:['setTimeout']});
  await assert.rejects(save({notes:1n}),/BigInt/i);
  assert.equal(disk,undefined,'a serialization failure never reaches the host or holds the write queue');
  const pending=save({notes:'Changed'});
  await new Promise(setImmediate);
  t.mock.timers.tick(30001);
  assert.equal(disk.notes,'Changed');
  await assert.rejects(save({priority:true}),/previous save/);
  reply();await pending;
  const next=save({priority:true});
  await new Promise(setImmediate);
  reply();await next;
  assert.equal(disk.notes,'Changed');
  assert.equal(disk.priority,true);
});
