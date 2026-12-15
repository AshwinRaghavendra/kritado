// Offline wire-compatibility fixture for the custom WebKit origin. The native
// half is simulated with OpenSSL here; the Apple runtime checks are in ios-verification.md.
import assert from 'node:assert/strict';
import {pbkdf2Sync,createHash,createCipheriv,createDecipheriv,randomBytes,webcrypto} from 'node:crypto';

const events=new EventTarget();
let archive;
globalThis.addEventListener=events.addEventListener.bind(events);
globalThis.webkit={messageHandlers:{kritado:{postMessage({id,command,data}) {
  let value,error;
  try{
    if(command==='syncDigest')value=createHash('sha256').update(Buffer.from(data.bytes,'base64')).digest('base64');
    else if(command==='archiveBegin'){
      assert.equal(archive,undefined);
      const header=Buffer.from(data.header,'base64');
      assert.equal(header.length,28);
      value=webcrypto.randomUUID();
      archive={header,key:pbkdf2Sync(data.password,header.subarray(8,24),600000,32,'sha256'),session:value,mode:data.mode,index:0n};
    }else if(command==='archivePart'){
      assert.equal(archive.session,data.session);
      const {header,key,mode}=archive,iv=Buffer.alloc(12),input=Buffer.from(data.body,'base64');
      header.copy(iv,0,24);iv.writeBigUInt64BE(archive.index++,4);
      if(mode==='encrypt'){
        const cipher=createCipheriv('aes-256-gcm',key,iv);cipher.setAAD(header);
        value=Buffer.concat([cipher.update(input),cipher.final(),cipher.getAuthTag()]).toString('base64');
      }else{
        const cipher=createDecipheriv('aes-256-gcm',key,iv);cipher.setAAD(header);cipher.setAuthTag(input.subarray(-16));
        value=Buffer.concat([cipher.update(input.subarray(0,-16)),cipher.final()]).toString('base64');
      }
    }else if(command==='archiveEnd'){
      assert.equal(archive.session,data.session);archive=undefined;value='';
    }else if(command==='backupSeal'||command==='backupOpen'){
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
      const key=Buffer.from(data.key,'base64'),aad=Buffer.from((data.binary?'Kritado 4/':'Kritado 2/')+data.workspace+'/'+data.name);
      const encoding=data.binary?'base64':'utf8';
      if(command==='syncSeal'){
        const nonce=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,nonce);
        cipher.setAAD(aad);
        value=Buffer.concat([nonce,cipher.update(data.text,encoding),cipher.final(),cipher.getAuthTag()]).toString('base64');
      }else{
        assert.equal(command,'syncOpen');
        const bytes=Buffer.from(data.text,'base64'),cipher=createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));
        cipher.setAuthTag(bytes.subarray(-16));cipher.setAAD(aad);
        value=Buffer.concat([cipher.update(bytes.subarray(12,-16)),cipher.final()]).toString(encoding);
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
const secureRandomOnly={getRandomValues:webcrypto.getRandomValues.bind(webcrypto),randomUUID:webcrypto.randomUUID.bind(webcrypto)};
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
// Simulate the CryptoKit bridge with only getRandomValues in WKWebView.
// Exercise both the uncompressed and compressed binary formats in both directions.
for(const original of [bytes,Buffer.alloc(bytes.length,65)]){
  const filename='file3-'+createHash('sha256').update(original).digest('hex')+'.bin';
  const text=original.toString('base64');
  const nativeFrame=await apple.sealPart(filename,text);
  assert.match(nativeFrame,/^K4\./);
  const sealedLength=Buffer.from(nativeFrame.slice(3),'base64').length;
  if(original===bytes)assert.equal(sealedLength,original.length+29);
  else assert.ok(sealedLength<original.length/10);
  runtimeCrypto(webcrypto);
  assert.equal(await standard.open(filename,nativeFrame),text);
  const webFrame=await standard.sealPart(filename,text);
  const legacy=await standard.seal(filename,text);
  runtimeCrypto(secureRandomOnly);
  assert.equal(await apple.open(filename,webFrame),text);
  assert.equal(await apple.open(filename,legacy),text);
  await assert.rejects(apple.open(filename,'K4.'+legacy));
  await assert.rejects(apple.open(filename,webFrame.slice(3)));
}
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
console.log('Verified the iOS bridge fixture against WebCrypto, legacy and binary attachment frames, SHA-256, PKCE and separate consent scopes.');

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

// Test the sequenced v3 format across the JS/native boundary with enough
// metadata to cross a plaintext frame, including the final empty frame.
const {stageBackup,readFileBackup}=await import('../app/file-backup.js');
const {native}=await import('../app/native.js');
const files=new Map();
async function call(command,data){
  if(command==='stagePart'){files.set(data.id+'/'+data.index,data.content);return true;}
  if(command==='filePart')return files.get(data.id+'/'+data.index);
  return native(command,data);
}
const records=Array.from({length:16},(_,i)=>({kind:'task',value:{id:'task'+i,title:contents,notes:String(i%10).repeat(30000)}}));
const webArchive=await stageBackup(call,password,records);
runtimeCrypto(secureRandomOnly);
assert.equal((await readFileBackup(call,webArchive,password)).at(-1).value.notes,records.at(-1).value.notes);
assert.equal(archive,undefined);
await assert.rejects(readFileBackup(call,webArchive,'another password'),/passphrase/);
assert.equal(archive,undefined);
const nativeArchive=await stageBackup(call,password,records);
assert.equal(archive,undefined);
runtimeCrypto(webcrypto);
assert.equal((await readFileBackup(call,nativeArchive,password)).at(-1).value.title,contents);
