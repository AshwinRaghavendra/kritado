import {chunkName} from './sync-files.js';
import {packedName,metadataName,packedSession,packMarker} from './sync-pack.js';
import {native} from './native.js';
import {base64Bytes} from './backup.js';
import {batchCipher,batchName,bytes64,transferFailure} from './sync.js';
import {syncDigest} from './sync-crypto.js';

const login='https://login.microsoftonline.com/consumers/oauth2/v2.0/';
const root='https://graph.microsoft.com/v1.0/me/drive/special/approot';
const scope='https://graph.microsoft.com/Files.ReadWrite.AppFolder offline_access';
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function temporary(error){
  return /unreachable|could not be reached|did not respond in time|network|connection|SocketException|EOFException|InterruptedIOException/i.test(error.message);
}
async function transfer(request,data,guard){
  async function attempt(){
    if(guard)data.token=await guard();
    return request('oneDriveHttp',data);
  }
  try{return await attempt();}
  catch(error){
    if(!temporary(error))throw error;
    await wait(1200);
    return attempt();
  }
}
function randomSecret(){
  return base64url(crypto.getRandomValues(new Uint8Array(32)));
}
function base64url(bytes){
  return base64Bytes(bytes).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
}

// Android returns to the app through its registered URI. The verifier stays in memory.
export async function androidSignIn(client,request=native,todoImport=false){
  const verifier=randomSecret(),state=randomSecret();
  const digest=await syncDigest(new TextEncoder().encode(verifier));
  const consent=todoImport?'https://graph.microsoft.com/Tasks.Read':scope;
  const redirect='msal'+client+'://auth';
  const params=new URLSearchParams({client_id:client,response_type:'code',response_mode:'query',
    redirect_uri:redirect,scope:consent,state,code_challenge:base64url(new Uint8Array(digest)),
    code_challenge_method:'S256',prompt:'select_account'});
  const result=await request(todoImport?'microsoftTodoSignIn':'oneDriveSignIn',{url:login+'authorize?'+params,state,redirect});
  if(result.state!==state||!result.code)throw Error('Microsoft sign-in did not complete. Try again.');
  const tokens=await oauth('token',{client_id:client,grant_type:'authorization_code',code:result.code,redirect_uri:redirect,code_verifier:verifier,scope:consent},request);
  if(!tokens.access_token||(!todoImport&&!tokens.refresh_token))throw Error('Microsoft sign-in expired. Sign in again.');
  return todoImport?{access_token:tokens.access_token}:tokens;
}
async function oauth(path,form,request){
  const response=await transfer(request,{method:'POST',url:login+path,body:new URLSearchParams(form).toString()});
  return JSON.parse(response.body);
}
export function graphDrive(client,initial,onRefresh,request=native){
  const marker=packMarker;
  let generation='';
  const belongs=name=>packedName(name)&&(!generation||name.slice(2,38)===generation);
  let token=initial.access_token||'',refresh=initial.refresh_token,expires=Date.now()+(initial.expires_in||0)*1000,folderPath='',drivePath='';
  let folderId='',boundMarker='',invalid=false;
  // Parallel reads may all observe the same expired bearer. Renew only once.
  let renewing,folderTag=null;
  async function renew(forceRefresh=false){
    if(renewing)return renewing;
    if(token&&Date.now()+60000<expires)return;
    renewing=(async()=>{
      const r=initial.brokerAccount
        ?await request('oneDriveSignIn',{account:initial.brokerAccount,interactive:false,forceRefresh})
        :await oauth('token',{client_id:client,refresh_token:refresh,grant_type:'refresh_token',scope},request);
      if(!r.access_token)throw Error('Microsoft sign-in needs renewal. Choose Sign in again.');
      if(r.refresh_token&&refresh!==r.refresh_token){refresh=r.refresh_token;await onRefresh(refresh);}
      token=r.access_token;expires=Date.now()+r.expires_in*1000;
    })();
    try{await renewing;}finally{renewing=null;}
  }
  function changed(){
    invalid=true;
    return Object.assign(Error('The OneDrive folder or workspace marker changed or is missing. Check the original account and restore the workspace file before syncing.'),{bindingChanged:true});
  }
  async function verifyBinding(recheck=true){
    if(invalid)throw changed();
    await renew();
    const checkedToken=token;
    if(boundMarker){
      const checks=await Promise.allSettled([drive.identity(),drive.get(marker)]);
      const error=transferFailure(checks);
      if(error)throw error;
      if(checks[1].value!==boundMarker)throw changed();
    }else{
      await drive.identity();
      // A retry of the first marker upload may follow a folder change or
      // a competing initialization. Never put a fresh key over orphaned data.
      for await(const names of drive.pages())if(names.some(belongs))throw changed();
    }
    if(token!==checkedToken){
      if(recheck)return verifyBinding(false);
      throw changed();
    }
    return token;
  }
  async function send(method,url,body='',ifMatch,verified,stream=false){
    if(invalid)throw changed();
    for(let attempt=0;attempt<2;attempt++){
      await renew(attempt===1);
      const data={method,url,body,token,...(stream?{stream}:{}),...(ifMatch?{ifMatch}:{})};
      // A group shares one preflight only for simultaneous first attempts.
      // Every retry must authenticate the folder and marker again.
      const guard=()=>{
        const first=verified;
        verified=null;
        return first&&first===token&&!invalid?first:verifyBinding();
      };
      const r=await transfer(request,data,method==='GET'?null:guard);
      if(r.status===401&&attempt===0){if(token===data.token)token='';continue;}
      if(r.status===429||r.status===503){
        const error=Error('OneDrive is temporarily busy. Sync will retry.');
        const seconds=Number(r.retryAfter)||Math.ceil((Date.parse(r.retryAfter)-Date.now())/1000);
        error.retryAfter=Math.min(86400,Math.max(1,seconds||60));throw error;
      }
      if(r.status===507)throw Error('Your OneDrive is full. Free some space and sync again.');
      return r;
    }
  }
  const content=name=>{
    if(name!==marker&&!belongs(name))throw Error('Invalid OneDrive filename.');
    return root+':/'+name+':/content';
  };
  const ok=r=>{if(!Number.isInteger(r.status)||r.status<200||r.status>=300)throw Error('OneDrive request failed (HTTP '+r.status+').');return r.body;};
  async function put({name,body,verifyExisting},verified){
    const url=content(name)+'?@microsoft.graph.conflictBehavior=fail';
    const r=await send('PUT',url,body,undefined,verified);
    if(r.status===409||r.status===412){
      if(name===marker)return;
      const saved=await drive.get(name,null,body.startsWith('stream:'));
      if(saved!==body&&!(verifyExisting&&saved&&await verifyExisting(saved)))
        throw Error('OneDrive has different contents for a previously saved sync batch.');
    }else ok(r);
  }
  // A packed writer can reuse a successful postcheck within this run, only
  // for the same token and generation. Every write still has a postcheck.
  // Retries and deletes always go through the full binding guard.
  let scannedTag=null,proof=null;
  const recent=()=>proof&&proof.token===token&&performance.now()-proof.at<10000;
  const limited=globalThis.navigator?.connection?.saveData;
  const drive={
    parallel:limited?2:4,
    retryListing(){scannedTag=null;},
    begin(){proof=null;},
    finish(ok){proof=null;if(!ok)scannedTag=null;},
    bindGeneration(id,body){
      if(boundMarker&&body!==boundMarker)throw changed();
      generation=id;boundMarker=body;
    },
    async identity(){
      const response=await send('GET',root+'?$select=id,parentReference,cTag');
      if(response.status===404&&folderId)throw changed();
      const folder=JSON.parse(ok(response));
      const validId=value=>typeof value==='string'&&value.length<=512&&/^[A-Za-z0-9!_.:-]+$/.test(value);
      if(!validId(folder?.id)||!validId(folder.parentReference?.driveId)){
        if(folderId)throw changed();
        throw Error('Could not identify the OneDrive app folder.');
      }
      const current=folder.parentReference.driveId+'/'+folder.id;
      if(folderId&&folderId!==current)throw changed();
      folderId=current;
      folderTag=folder.cTag||null;
      folderPath='/v1.0/me/drive/items/'+folder.id+'/children';
      drivePath='/v1.0/drives/'+folder.parentReference.driveId+'/items/'+folder.id+'/children';
      return folderId;
    },
    async get(name,bound,stream=false){
      const r=await send('GET',content(name),'',null,null,stream);if(r.status===404)return null;return ok(r);
    },
    async create(name,body,verifyExisting){
      content(name);
      if(!folderId||(name===marker?boundMarker:!boundMarker))throw changed();
      const verified=boundMarker&&recent()?proof.token:null;
      proof=null;
      await put({name,body,verifyExisting},verified);
      if(!boundMarker)await drive.identity();
      else{
        const verifiedToken=await verifyBinding();
        proof={token:verifiedToken,at:performance.now()};
      }
    },
    async removeBatch(name,etag){
      if(!belongs(name)||!name.startsWith('d-')||typeof etag!=='string'||!/^"[^"\x00-\x20\x7f]{1,200}"$/.test(etag))throw Error('Invalid OneDrive batch version.');
      if(!boundMarker)throw changed();
      const r=await send('DELETE',root+':/'+name,'',etag);
      if(r.status===404||r.status===412)return false;
      ok(r);await verifyBinding();return true;
    },
    async *pages(changesOnly=false,versions=false){
      if(boundMarker&&!(changesOnly&&recent()))await verifyBinding();
      proof=null;
      // Keep the tag from before enumeration. Concurrent writes cause the next scan to run again.
      if(changesOnly&&!boundMarker)await drive.identity();
      const tag=changesOnly?folderTag:null;
      if(tag&&tag===scannedTag)return;
      let url=root+'/children?$select='+(versions?'name,eTag':'name')+'&$top=200';
      const visited=new Set();
      while(url){
        const u=new URL(url);
        if(u.origin!=='https://graph.microsoft.com'||u.username||u.password||u.hash||visited.has(url)||visited.size>=4096||
          ![new URL(root).pathname+'/children',folderPath,drivePath].includes(decodeURIComponent(u.pathname)))throw Error('Invalid OneDrive page.');
        visited.add(url);
        const page=JSON.parse(ok(await send('GET',url)));
        if(!Array.isArray(page.value)||page.value.length>200||page.value.some(item=>typeof item?.name!=='string'))throw Error('Invalid OneDrive listing.');
        yield page.value.map(item=>versions?{name:item.name,etag:item.eTag}:item.name);url=page['@odata.nextLink'];
      }
      if(changesOnly)scannedTag=tag||null;
    }
  };
  return drive;
}

// Only a consented, independent generation can accept writes. Previous
// filenames are detected solely to direct users to protected backup recovery.
export async function openFastCloud(drive,bound,requestTextOnly=false,authorizeSeed,io){
  drive.usePacks?.();
  const marker=packMarker;
  let authenticated;
  const service=drive.service||'OneDrive';
  const recovery=service==='Google Drive'?'Use a protected backup if the original Google workspace is unavailable.':drive.service==='iCloud'?'Keep a protected backup and check the original Apple Account.':'Restore the original workspace file from OneDrive history.';
  const folder=await drive.identity();
  if(bound&&bound.folder!==folder)throw Error(`Sign in with the ${service} account originally connected to this device.`);
  let body=await drive.get(marker,bound);
  let createdKey;
  if(body===null){
    if(bound)throw Error(`The ${service} workspace marker is missing. ${recovery}`);
    // Never initialize over orphaned encrypted data.
    let legacy=Boolean(service==='iCloud'&&await drive.get('kritado-workspace-v2.bin'));
    for await(const names of drive.pages()){
      if(names.some(packedName))throw Error(`The workspace marker is missing. ${recovery}`);
      if(names.some(n=>n==='kritado-workspace-v2.bin'||batchName.test(n)||chunkName.test(n)))legacy=true;
    }
    if(!await authorizeSeed?.({service,legacy}))throw Error('New workspace cancelled. No cloud files were changed.');
    // A distinct format also prevents older clients from publishing media here.
    const newMarker={format:requestTextOnly?'kritado-sync-text-7':'kritado-sync-7',id:crypto.randomUUID(),key:base64Bytes(crypto.getRandomValues(new Uint8Array(32)))};
    await drive.create(marker,JSON.stringify(newMarker));
    createdKey=newMarker.key;
    body=await drive.get(marker);
  }
  let data;
  try{data=JSON.parse(body);}
  catch{throw Error(`The ${service} workspace file is damaged. ${recovery}`);}
  if(!['kritado-sync-7','kritado-sync-text-7'].includes(data?.format))throw Error('Unsupported cloud format. Update Kritado on this device.');
  const textOnly=data.format==='kritado-sync-text-7';
  if(Object.keys(data).length!==3||typeof data.id!=='string'||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(data.id)||
    typeof data.key!=='string'||data.key.length!==44||bytes64(data.key).length!==32)
    throw Error(`Invalid ${service} workspace file.`);
  if(bound&&bound.id!==data.id)throw Error(`The ${service} workspace changed. Reconnect explicitly to use another workspace.`);
  if(bound&&Boolean(bound.textOnly)!==textOnly)throw Error('The workspace file policy changed. Restore its original marker before syncing.');
  if(!textOnly&&requestTextOnly)throw Error(`This ${service} workspace allows media. A text-only connection requires a text-only workspace.`);
  const keyHash=base64Bytes(await syncDigest(bytes64(data.key)));
  drive.bindGeneration?.(data.id,body);
  const cipher=await batchCipher(data.key,data.id);
  const keyError=`Could not verify the workspace recovery key. ${recovery}`;
  if(bound?.keyHash){
    if(bound.keyHash!==keyHash)throw Error(keyError);
  }else if(data.key!==createdKey){
    // First connection, or an older installation without a saved fingerprint.
    // Authenticate an existing object before allowing any new writes with this key.
    let verified=false,attempts=0,missing=false;
    listing: for await(const names of drive.pages()){
      for(const name of names){
        if(!metadataName.test(name)||name.slice(2,38)!==data.id)continue;
        if(++attempts>16)throw Error(`Could not verify the workspace recovery key within the download limit. Check the workspace file and restore damaged files from cloud history.`);
        const body=await drive.get(name);
        if(body===null){missing=true;continue;}
        try{await cipher.open(name,body);authenticated={name,body};verified=true;break listing;}
        catch{/* A single damaged object must not block recovery of healthy data. */}
      }
    }
    if(missing&&!verified)throw Error('Workspace files changed during recovery key verification. Try syncing again.');
    if(attempts&&!verified)throw Error(keyError);
  }
  const binding={id:data.id,folder,keyHash,protocol:7,...(textOnly?{textOnly:true}:{})};
  return packedSession({bound:binding,workspace:data.id,textOnly,cipher,drive,format:data.format},io,data.key,authenticated);
}
