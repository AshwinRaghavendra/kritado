import {chunkName} from './sync-files.js';
import {native} from './native.js';
import {base64Bytes} from './backup.js';
import {batchCipher,batchName,bytes64} from './sync.js';

const login='https://login.microsoftonline.com/consumers/oauth2/v2.0/';
const root='https://graph.microsoft.com/v1.0/me/drive/special/approot';
const scope='https://graph.microsoft.com/Files.ReadWrite.AppFolder offline_access';
const marker='kritado-workspace-v2.bin';
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function temporary(error){
  return /unreachable|could not be reached|did not respond in time|network|connection|SocketException|EOFException|InterruptedIOException/i.test(error.message);
}
async function transfer(request,data){
  try{return await request('oneDriveHttp',data);}
  catch(error){
    if(!temporary(error))throw error;
    await wait(1200);
    return request('oneDriveHttp',data);
  }
}
function randomSecret(){
  return base64url(crypto.getRandomValues(new Uint8Array(32)));
}
function base64url(bytes){
  return base64Bytes(bytes).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
}

// Android returns to the app through its registered URI. The verifier stays in memory.
export async function androidSignIn(client,request=native){
  const verifier=randomSecret(),state=randomSecret();
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier));
  const redirect='msal'+client+'://auth';
  const params=new URLSearchParams({client_id:client,response_type:'code',response_mode:'query',
    redirect_uri:redirect,scope,state,code_challenge:base64url(new Uint8Array(digest)),
    code_challenge_method:'S256',prompt:'select_account'});
  const result=await request('oneDriveSignIn',{url:login+'authorize?'+params,state,redirect});
  if(result.state!==state||!result.code)throw Error('Microsoft sign-in did not complete. Try again.');
  const tokens=await oauth('token',{client_id:client,grant_type:'authorization_code',code:result.code,redirect_uri:redirect,code_verifier:verifier,scope},request);
  if(!tokens.access_token||!tokens.refresh_token)throw Error('Microsoft sign-in expired. Sign in again.');
  return tokens;
}
async function oauth(path,form,request){
  const response=await transfer(request,{method:'POST',url:login+path,body:new URLSearchParams(form).toString()});
  return JSON.parse(response.body);
}
export function graphDrive(client,initial,onRefresh,request=native){
  let token=initial.access_token||'',refresh=initial.refresh_token,expires=Date.now()+(initial.expires_in||0)*1000;
  async function send(method,url,body=''){
    for(let attempt=0;attempt<2;attempt++){
      if(!token||Date.now()+60000>=expires){
        const r=initial.brokerAccount
          ?await request('oneDriveSignIn',{account:initial.brokerAccount,interactive:false,forceRefresh:attempt===1})
          :await oauth('token',{client_id:client,refresh_token:refresh,grant_type:'refresh_token',scope},request);
        if(!r.access_token)throw Error('Microsoft sign-in needs renewal. Choose Sign in again.');
        if(r.refresh_token&&refresh!==r.refresh_token){refresh=r.refresh_token;await onRefresh(refresh);}
        token=r.access_token;expires=Date.now()+r.expires_in*1000;
      }
      const r=await transfer(request,{method,url,body,token});
      if(r.status===401&&attempt===0){token='';continue;}
      if(r.status===429||r.status===503){
        const error=Error('OneDrive is temporarily busy. Sync will retry.');
        error.retryAfter=Math.max(60,Number(r.retryAfter)||60);throw error;
      }
      if(r.status===507)throw Error('Your OneDrive is full. Free some space and sync again.');
      return r;
    }
  }
  const content=name=>{
    if(name!==marker&&!batchName.test(name)&&!chunkName.test(name))throw Error('Invalid OneDrive filename.');
    return root+':/'+name+':/content';
  };
  const ok=r=>{if(r.status<200||r.status>=300)throw Error('OneDrive request failed (HTTP '+r.status+').');return r.body;};
  let scannedTag=null;
  const drive={
    async identity(){
      const folder=JSON.parse(ok(await send('GET',root+'?$select=id,parentReference')));
      if(!folder.id||!folder.parentReference?.driveId)throw Error('Could not identify the OneDrive app folder.');
      return folder.parentReference.driveId+'/'+folder.id;
    },
    async get(name){
      const r=await send('GET',content(name));if(r.status===404)return null;return ok(r);
    },
    async create(name,body,verifyExisting){
      const r=await send('PUT',content(name)+'?@microsoft.graph.conflictBehavior=fail',body);
      if(r.status===409||r.status===412){
        if(name===marker)return;
        const saved=await drive.get(name);
        if(saved===body||(verifyExisting&&saved&&await verifyExisting(saved)))return;
        throw Error('OneDrive has different contents for a previously saved sync batch.');
      }
      ok(r);
    },
    async *pages(changesOnly=false){
      // Keep the tag from before enumeration. Concurrent writes cause the next scan to run again.
      const tag=changesOnly?JSON.parse(ok(await send('GET',root+'?$select=cTag'))).cTag:null;
      if(tag&&tag===scannedTag)return;
      let url=root+'/children?$select=name&$top=200';
      const visited=new Set();
      while(url){
        const u=new URL(url);
        if(u.origin!=='https://graph.microsoft.com'||!u.pathname.startsWith('/v1.0/')||visited.has(url))throw Error('Invalid OneDrive page.');
        visited.add(url);
        const page=JSON.parse(ok(await send('GET',url)));
        yield page.value.map(item=>item.name);url=page['@odata.nextLink'];
      }
      if(changesOnly)scannedTag=tag||null;
    }
  };
  return drive;
}

export async function openCloud(drive,bound){
  const folder=await drive.identity();
  if(bound&&bound.folder!==folder)throw Error('Sign in with the OneDrive account originally connected to this device.');
  let body=await drive.get(marker);
  if(body===null){
    if(bound)throw Error('The OneDrive workspace marker is missing. Restore it from the OneDrive recycle bin.');
    // Never initialize over orphaned encrypted data.
    for await(const names of drive.pages())if(names.some(n=>batchName.test(n)))throw Error('Restore the missing workspace marker from the OneDrive recycle bin.');
    const newMarker={format:'kritado-sync-2',id:crypto.randomUUID(),key:base64Bytes(crypto.getRandomValues(new Uint8Array(32)))};
    await drive.create(marker,JSON.stringify(newMarker));
    body=await drive.get(marker);
  }
  let data;
  try{data=JSON.parse(body);}
  catch{throw Error('The OneDrive workspace file is damaged. Restore it from OneDrive history.');}
  if(data?.format!=='kritado-sync-2'||!/^[0-9a-f-]{36}$/.test(data.id)||typeof data.key!=='string'||bytes64(data.key).length!==32)
    throw Error('Invalid OneDrive workspace file.');
  if(bound&&bound.id!==data.id)throw Error('The OneDrive workspace changed. Reconnect explicitly to use another workspace.');
  return {bound:{id:data.id,folder},workspace:data.id,cipher:await batchCipher(data.key,data.id),drive};
}
