// Offline protocol fixture. No platform bridge, accounts, disk writes or real content.
import assert from 'node:assert/strict';
import test from 'node:test';
import {syncStore} from './sync-store.mjs';
globalThis.chrome??={webview:{addEventListener(){}}};
const {packedSession}=await import('../../app/sync-pack.js');
export {packedSession};
const {batchCipher,syncTasks}=await import('../../app/sync.js');

export async function workspace(textOnly=false){
  const workspace=crypto.randomUUID(),cipher=await batchCipher(Buffer.alloc(32,7).toString('base64'),workspace);
  const files=new Map();
  const physical=logical=>'d-'+workspace+'-'+logical.slice(3,-4)+'.klog';
  async function send(clock,changes,actor=crypto.randomUUID()){
    const name='k3-'+actor+'-'+clock+'.bin';
    const item=await packedSession({workspace,cipher,drive}).drive.prepare([[name,changes]],[],false);
    files.set(item.name,item.body);
    return name;
  }
  async function batches(){
    const session=packedSession({workspace,cipher,drive}),out=[];
    for await(const page of session.drive.pages(false)){
      for(const name of page)out.push([name,await session.cipher.open(name,await session.drive.get(name))]);
    }
    return out;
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
  return {workspace,cipher,drive,files,textOnly,send,physical,batches};
}
export function client(cloud,values=new Map()){
  const store=syncStore({values});
  const session=cloud.drive.packed?cloud:packedSession(cloud);
  store.sync=(opts={})=>{
    const active=opts.drive&&!opts.drive.packed?packedSession({...cloud,drive:opts.drive}):{...session,...opts};
    return syncTasks({call:store.call,...opts,...active});
  };
  return store;
}
export async function pair(){
  const cloud=await workspace();
  return {cloud,a:client(cloud),b:client(cloud)};
}

export const reverseDrive=cloud=>({...cloud.drive,async *pages(){yield [...cloud.files.keys()].reverse();}});
export async function reconnect(a,b,reverse){
  const [first,second]=reverse?[b,a]:[a,b];
  await first.sync();await second.sync();await first.sync();
}
export async function replayNewestFirst(cloud,makeClient=client){
  const peer=makeClient(cloud);
  await peer.sync({drive:reverseDrive(cloud)});
  return peer;
}
export function bothOrders(label,run){
  for(const reverse of [false,true])test(label+' ('+(reverse?'B':'A')+' reconnects first)',()=>run(reverse));
}
