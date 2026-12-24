import {native} from './native.js';
import {packedName,packMarker} from './sync-pack.js';

const validToken=value=>typeof value==='string'&&value.length>0&&value.length<32768;
const legacyMarker='kritado-workspace-v2.bin';

// CloudKit uses the same immutable packs as Drive. Its change token belongs
// to the last fully applied pull. Never advance it on a failed page.
export function iCloudDrive(bound,request=native){
  let account=bound?.folder,workspace,nextToken;
  async function transfer(action,data={}){
    const result=await request('iCloudTransfer',{action,...(account?{account}:{}),...data});
    if(result?.failure)throw Object.assign(Error(result.failure),{retryAfter:result.retryAfter,providerError:true,
      invalidObject:result.invalidObject,quotaExceeded:result.quotaExceeded===true});
    return result;
  }
  const cursor=data=>request('iCloudCursor',{workspace,...data});
  const get=(name,bound,stream=false)=>{
    if(!packedName(name)&&name!==packMarker&&name!==legacyMarker)throw Error('Invalid iCloud object name.');
    return transfer('get',{name,...(stream?{stream}:{})});
  };
  return {
    service:'iCloud',
    retryListing(){nextToken=null;},
    async finish(ok){
      const token=nextToken;nextToken=null;
      if(ok&&token)await cursor({token});
    },
    async identity(){account=await transfer('identity');return account;},
    bind(id){workspace=id;},
    get,
    async create(name,body,verifyExisting){
      if(name!==packMarker&&!packedName(name))throw Error('Invalid iCloud object name.');
      const result=await transfer('create',{name,body});
      if(typeof result!=='boolean')throw Error('iCloud did not confirm the upload.');
      if(result||name===packMarker)return;
      const saved=await get(name,null,body.startsWith('stream:'));
      if(saved!==body&&!(saved&&verifyExisting&&await verifyExisting(saved)))throw Error('An iCloud sync object already exists with different contents.');
    },
    async *pages(incremental=false){
      let token=incremental?(await cursor({})||null):null,reset=false;
      const visited=new Set();
      for(;;){
        if(visited.has(token))throw Error('iCloud repeated a change token.');
        visited.add(token);
        const page=await transfer('page',{token});
        if(page.expired){
          if(reset||!token)throw Error('iCloud could not restart its change feed. Retry sync.');
          token=null;nextToken=null;reset=true;visited.clear();continue;
        }
        if(!validToken(page.next)||!Array.isArray(page.names)||page.names.length>32)throw Error('Invalid iCloud change page.');
        yield page.names;
        if(incremental)nextToken=page.next;
        token=page.next;
        if(!page.more)break;
      }
    }
  };
}
