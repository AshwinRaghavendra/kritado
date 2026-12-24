import test from 'node:test';
import assert from 'node:assert/strict';
import {androidSnapshot,androidRestore,androidExport,androidPickBackup,androidRecovery} from '../app/android-backup.js';

test('Android replacement stages bounded batches before one commit and cleans up after failure',async()=>{
  const upsert=Array.from({length:501},(_,i)=>({kind:'task',value:{id:String(i),title:'Ticket'}}));
  const staged=[];
  let closed=false,committed=false;
  const call=async(command,data)=>{
    if(command==='backupBegin')return 'restore';
    if(command==='backupAppendRows'){assert.ok(data.rows.length<=250);staged.push(...data.rows);return;}
    if(command==='backupEnd'){closed=true;return;}
    assert.equal(command,'commit');assert.deepEqual(staged,upsert);assert.equal(data.restoreCount,upsert.length);
    assert.equal(data.upsert.length,0);committed=true;
  };
  await androidRestore(call,{replace:true,upsert,drop:[]});assert.ok(closed&&committed);
  closed=false;committed=false;
  await assert.rejects(androidRestore((command,data)=>{
    if(command==='backupAppendRows')throw Error('Out of space');
    return call(command,data);
  },{replace:true,upsert,drop:[]}),/space/);
  assert.ok(closed&&!committed);
  const result=await androidRestore(async(command,data)=>{
    if(command==='backupEnd')throw Error('Cleanup unavailable');
    if(command==='commit')return true;
    return call(command,data);
  },{replace:true,upsert:[],drop:[]});
  assert.equal(result,true,'Cleanup must not report a committed restore as failed');
});

test('Android metadata loads stay inline or drain a consistent snapshot in bounded pages',async()=>{
  const task={kind:'task',value:{id:'a',title:'Read'}};
  const file={kind:'attachment',value:{id:'b',byteLength:777777777}};
  assert.deepEqual(await androidSnapshot(async(command,data)=>{
    assert.equal(command,'backupSnapshot');assert.equal(data.metadataOnly,true);
    return [task];
  },true),[task]);
  let page=0,closed=false;
  const rows=await androidSnapshot(async(command,data)=>{
    if(command==='backupSnapshot'){
      assert.equal(data.metadataOnly,true);
      return {token:'metadata',count:2};
    }
    assert.equal(data.token,'metadata');
    if(command==='backupRows')return [page++?file:task];
    assert.equal(command,'backupEnd');closed=true;
  },true);
  assert.deepEqual(rows,[task,file]);
  assert.equal(page,2);
  assert.ok(closed);
});

test('Android refuses incomplete snapshots and releases their temporary storage',async()=>{
  let closed=false;
  await assert.rejects(androidSnapshot(async command=>{
    if(command==='backupSnapshot')return {token:'snapshot',count:1};
    if(command==='backupRows')return [];
    if(command==='backupEnd')closed=true;
  }),/Incomplete/);
  assert.ok(closed);
});

test('large system-picker exports and reads preserve UTF-8 and raw bytes across pages',async()=>{
  const text='a'.repeat(96*1024-1)+'📘'+'शान्तिः'.repeat(55000);
  const data=Buffer.from(text,'utf8'),chunks=[];
  let closed=0,offset=0;
  async function call(command,payload){
    switch(command){
      case 'backupBegin':return 'file';
      case 'backupAppendBytes':chunks.push(Buffer.from(payload.chunk,'base64'));return;
      case 'export':assert.equal(payload.name,'Notes.json');return true;
      case 'pick':return {documentToken:'file',name:'Notes.json',size:data.length};
      case 'backupReadBytes':{
        const part=data.subarray(offset,offset+384*1024);offset+=part.length;return part.toString('base64');
      }
      case 'backupEnd':closed++;return;
      default:throw Error(command);
    }
  }
  await androidExport(call,{name:'Notes.json',text});
  assert.deepEqual(Buffer.concat(chunks),data);
  chunks.length=0;
  await androidExport(call,{name:'Notes.json',base64:data.toString('base64')});
  assert.deepEqual(Buffer.concat(chunks),data);
  const file=await androidPickBackup(call,{purpose:'backup'});
  assert.deepEqual(Buffer.from(file.content,'base64'),data);assert.equal(closed,3);
});

test('Android recovery points stream text across UTF-8 boundaries and preserve prior format',async()=>{
  const text='अध्याय 📘\\n'.repeat(80000);
  const pages=[];let bytes,offset=0;
  async function call(command,data){
    if(command==='backupBegin')return 'write';
    if(command==='backupAppendBytes'){pages.push(Buffer.from(data.chunk,'base64'));return;}
    if(command==='backupEnd')return;
    if(command==='recovery'&&data.action==='save'){bytes=Buffer.concat(pages);return 'local-point';}
    if(command==='recovery')return {documentToken:'read',size:bytes.length};
    if(command==='backupReadBytes'){
      const part=bytes.subarray(offset,offset+390);offset+=part.length;return part.toString('base64');
    }
    throw Error(command);
  }
  assert.equal(await androidRecovery(call,{action:'save',text}),'local-point');
  assert.equal(await androidRecovery(call,{action:'read',id:'local-point'}),text);
});
