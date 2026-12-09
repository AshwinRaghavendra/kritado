// Offline wire-compatibility fixture for the custom WebKit origin. The native
// half is simulated with OpenSSL here; the Apple runtime checks are in ios-verification.md.
import assert from 'node:assert/strict';
import {pbkdf2Sync,createHash,createCipheriv,createDecipheriv,randomBytes,webcrypto} from 'node:crypto';

const events=new EventTarget();
globalThis.addEventListener=events.addEventListener.bind(events);
globalThis.webkit={messageHandlers:{kritado:{postMessage({id,command,data}) {
  let value,error;
  try{
    if(command==='syncDigest')value=createHash('sha256').update(Buffer.from(data.bytes,'base64')).digest('base64');
    else if(command==='backupSeal'||command==='backupOpen'){
      const header=Buffer.from(data.header,'base64'),body=Buffer.from(data.body,'base64');
      const key=pbkdf2Sync(data.password,header.subarray(8,24),600000,32,'sha256'),iv=header.subarray(24);
      if(command==='backupSeal'){
        const cipher=createCipheriv('aes-256-gcm',key,iv);cipher.setAAD(header);
        value=Buffer.concat([cipher.update(body),cipher.final(),cipher.getAuthTag()]).toString('base64');
      }else{
        const cipher=createDecipheriv('aes-256-gcm',key,iv);cipher.setAAD(header);cipher.setAuthTag(body.subarray(-16));
        value=Buffer.concat([cipher.update(body.subarray(0,-16)),cipher.final()]).toString('base64');
      }
    }else{
      const key=Buffer.from(data.key,'base64'),aad=Buffer.from('Kritado 2/'+data.workspace+'/'+data.name);
      if(command==='syncSeal'){
        const nonce=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,nonce);
        cipher.setAAD(aad);
        value=Buffer.concat([nonce,cipher.update(data.text,'utf8'),cipher.final(),cipher.getAuthTag()]).toString('base64');
      }else{
        assert.equal(command,'syncOpen');
        const bytes=Buffer.from(data.text,'base64'),cipher=createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));
        cipher.setAuthTag(bytes.subarray(-16));cipher.setAAD(aad);
        value=Buffer.concat([cipher.update(bytes.subarray(12,-16)),cipher.final()]).toString('utf8');
      }
    }
  }catch(e){error=e.message;}
  queueMicrotask(()=>events.dispatchEvent(new CustomEvent('kritado-ios-reply',{detail:{id,ok:!error,value,error}})));
}}}};

const {batchCipher}=await import('../app/sync.js');
const {syncDigest}=await import('../app/sync-crypto.js');
const {androidSignIn}=await import('../app/onedrive.js');
const {oneDriveClientId}=await import('../app/sync-config.js');
const raw=randomBytes(32).toString('base64'),workspace=webcrypto.randomUUID();
const name='k3-'+webcrypto.randomUUID()+'-7.bin',data=[{key:'task/one',fields:{notes:'Café 📘'}}];
const standard=await batchCipher(raw,workspace);
const standardEnvelope=await standard.seal(name,data);
const secureRandomOnly={getRandomValues:webcrypto.getRandomValues.bind(webcrypto)};
const runtimeCrypto=value=>Object.defineProperty(globalThis,'crypto',{configurable:true,value});
runtimeCrypto(secureRandomOnly);
const apple=await batchCipher(raw,workspace);
assert.deepEqual(await apple.open(name,standardEnvelope),data);
const envelope=await apple.seal(name,data);
runtimeCrypto(webcrypto);
assert.deepEqual(await standard.open(name,envelope),data);
runtimeCrypto(secureRandomOnly);
await assert.rejects(apple.open(name+'x',envelope));
const bytes=randomBytes(384*1024);
assert.equal(Buffer.from(await syncDigest(bytes)).toString('hex'),createHash('sha256').update(bytes).digest('hex'));
for(const todo of [false,true]){
  let challenge;
  const tokens=await androidSignIn(oneDriveClientId,async(command,payload)=>{
    if(command==='oneDriveHttp'){
      const form=new URLSearchParams(payload.body);
      assert.equal(createHash('sha256').update(form.get('code_verifier')).digest('base64url'),challenge);
      return {body:JSON.stringify({access_token:'fixture',...(todo?{}:{refresh_token:'fixture'})})};
    }
    assert.equal(command,todo?'microsoftTodoSignIn':'oneDriveSignIn');
    const p=new URL(payload.url).searchParams;
    assert.equal(p.get('redirect_uri'),'msal'+oneDriveClientId+'://auth');
    assert.equal(p.get('code_challenge_method'),'S256');
    assert.equal(p.get('scope'),todo?'https://graph.microsoft.com/Tasks.Read':'https://graph.microsoft.com/Files.ReadWrite.AppFolder offline_access');
    challenge=p.get('code_challenge');
    return {state:p.get('state'),code:'fixture'};
  },todo);
  assert.equal(tokens.access_token,'fixture');
}
console.log('Verified the iOS bridge fixture against WebCrypto wire format, SHA-256 chunks, PKCE and separate consent scopes.');

const {protectBackup,unlockBackup}=await import('../app/backup.js');
const contents='नित्य स्तोत्र · Chapter 1 📘',password='my practice passphrase';
runtimeCrypto(webcrypto);
const fromWindows=await protectBackup(contents,password);
runtimeCrypto(secureRandomOnly);
assert.equal(await unlockBackup(fromWindows,password),contents);
await assert.rejects(unlockBackup(fromWindows,'other practice passphrase'),/unlock/);
const fromApple=await protectBackup(contents,password);
runtimeCrypto(webcrypto);
assert.equal(await unlockBackup(fromApple,password),contents);
