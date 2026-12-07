import {native} from './native.js';
import {syncDigest} from './sync-crypto.js';
import {batchName} from './sync.js';

const segmentLimit=2500000;
const snapshotName=/^snapshot1-[a-f0-9]{64}$/;
const validToken=value=>typeof value==='string'&&value.length>0&&value.length<32768;
async function snapshotID(text){
  const digest=await syncDigest(new TextEncoder().encode(text));
  return 'snapshot1-'+Array.from(digest,byte=>byte.toString(16).padStart(2,'0')).join('');
}

// The snapshot is a replayable, compressed archive of immutable batches. Their
// original clocks, tombstones, journal versions and file references survive.
export function iCloudDrive(bound,request=native){
  let account=bound?.folder,workspace,cache=new Map();
  async function transfer(action,data={}){
    const result=await request('iCloudTransfer',{action,...(account?{account}:{}),...data});
    if(result?.failure)throw Object.assign(Error(result.failure),{retryAfter:result.retryAfter,providerError:true,invalidObject:result.invalidObject});
    return result;
  }
  const cursor=data=>request('iCloudCursor',{workspace,...data});
  const get=name=>cache.has(name)?Promise.resolve(cache.get(name)):transfer('get',{name});
  const checkpoint=token=>snapshotID('checkpoint-v1/'+workspace+'/'+(token||'start'));
  async function writeSnapshot(start,page,names){
    const parts=[];
    let group=[],size=0;
    async function savePart(){
      const text=JSON.stringify(group),id=await snapshotID(text);
      await transfer('create',{name:id,body:text});
      parts.push(id);group=[];size=0;
    }
    for(const name of names){
      const body=await get(name);
      if(typeof body!=='string')throw Error('An iCloud sync batch is missing. Your local data is saved.');
      if(size+body.length>segmentLimit&&group.length)await savePart();
      group.push([name,body]);size+=body.length;
    }
    if(group.length)await savePart();
    await transfer('create',{name:await checkpoint(start),body:JSON.stringify({version:1,next:page.next,parts})});
  }
  async function readSnapshot(start){
    const raw=await get(await checkpoint(start));
    if(!raw)return null;
    const head=JSON.parse(raw);
    if(head.version!==1||!validToken(head.next)||!Array.isArray(head.parts)||head.parts.length>32)
      throw Error('Invalid iCloud snapshot index.');
    const records=new Map();
    for(const id of head.parts){
      if(!snapshotName.test(id))throw Error('Invalid iCloud snapshot segment.');
      const body=await get(id);
      if(!body||await snapshotID(body)!==id)throw Error('Incomplete iCloud snapshot.');
      for(const [name,value] of JSON.parse(body)){
        if(!batchName.test(name)||typeof value!=='string'||records.size>=32||records.has(name))throw Error('Invalid iCloud snapshot batch.');
        records.set(name,value);
      }
    }
    return {records,next:head.next};
  }
  return {
    service:'iCloud',
    async identity(){account=await transfer('identity');return account;},
    bind(id){workspace=id;},
    get,
    async create(name,body,verifyExisting){
      if(await transfer('create',{name,body})||name==='kritado-workspace-v2.bin')return;
      const saved=await get(name);
      if(saved!==body&&!(saved&&verifyExisting&&await verifyExisting(saved)))throw Error('An iCloud sync object already exists with different contents.');
    },
    async *pages(incremental=false){
      let token=incremental?(await cursor({})||null):null;
      let bootstrap=incremental&&!token,reset=false;
      const visited=new Set();
      try{
        for(;;){
          if(visited.has(token))throw Error('iCloud repeated a change token.');
          visited.add(token);
          let snapshot=null;
          if(bootstrap){
            // A snapshot is an optimization. Its original batches stay in the zone.
            try{snapshot=await readSnapshot(token);}catch(error){if(error.providerError&&!error.invalidObject)throw error;}
            if(!snapshot)bootstrap=false;
          }
          cache=snapshot?.records||new Map();
          const page=snapshot?{names:[...cache.keys()],next:snapshot.next,more:true}:await transfer('page',{token});
          if(page.expired){
            if(reset||!token)throw Error('iCloud could not restart its change feed. Retry sync.');
            token=null;bootstrap=false;reset=true;visited.clear();continue;
          }
          if(!validToken(page.next)||!Array.isArray(page.names))throw Error('Invalid iCloud change page.');
          yield page.names;
          if(incremental){
            const names=page.names.filter(name=>batchName.test(name));
            if(names.length){
              const {seen}=await request('syncRead',{workspace,keys:[],names});
              if(!names.every(name=>seen.includes(name)))throw Error('Some iCloud changes still need to be recovered. Sync will retry.');
              if(!snapshot)await writeSnapshot(token,page,names);
            }
            await cursor({token:page.next});
          }
          if(!page.more)break;
          token=page.next;
        }
      }finally{cache.clear();}
    }
  };
}
