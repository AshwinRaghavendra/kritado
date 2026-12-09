// Opt-in capacity check. Uses synthetic data and an in-memory cloud transport.
import assert from 'node:assert/strict';
import {randomBytes,createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {writeBackup,readBackup,makeJournal} from '../app/model.js';
import {protectBackup,unlockBackup} from '../app/backup.js';

globalThis.chrome={webview:{addEventListener(){}}};
const {batchCipher}=await import('../app/sync.js');
const {uploadFile,downloadFile}=await import('../app/sync-files.js');
const mib=1024*1024,count=24;
const hash=b64=>createHash('sha256').update(Buffer.from(b64,'base64')).digest('hex');
function fixture(i){
  // Random printable text avoids measuring only the compressibility of repeated bytes.
  const bytes=Buffer.from(randomBytes(3*mib*3/4).toString('base64'),'ascii');
  return {kind:'attachment',value:{id:'file'+i,name:'Field notes '+i+'.txt',mime:'text/plain',content:bytes.toString('base64')}};
}
let rows=Array.from({length:count},(_,i)=>fixture(i));
const fingerprints=rows.map(row=>hash(row.value.content));
rows.push({kind:'journal',value:makeJournal('2026-12-08',{id:'j:library',title:'Field notes',body:'शान्तिः',attachments:rows.map(r=>r.value.id)})});
const start=performance.now(),password='synthetic library check';
let text=writeBackup(rows);rows=null;
let sealed=await protectBackup(text,password);text=null;
const sealedSize=sealed.length;
let restored=readBackup(await unlockBackup(sealed,password));sealed=null;
assert.equal(restored.at(-1).value.body,'शान्तिः');
assert.equal(restored.at(-1).value.attachments.length,count);
assert.deepEqual(restored.slice(0,count).map(row=>hash(row.value.content)),fingerprints);
console.log('Protected export and restore:',count,'attachments,',count*3,'MiB;',sealedSize,'bytes on disk.');
const cipher=await batchCipher(randomBytes(32).toString('base64'),crypto.randomUUID());
for(let i=0;i<count;i++){
  const asset=restored[i].value,cloud=new Map();
  const transport={cipher,drive:{create:async(name,body)=>cloud.set(name,body),get:async name=>cloud.get(name)},
    call:async command=>command==='asset'?asset:null,onProgress(){}};
  const manifest=await uploadFile(asset.id,transport);
  const returned=await downloadFile(asset.id,manifest,transport);
  assert.equal(hash(returned.content),fingerprints[i]);
}
console.log('Encrypted chunk upload/download verified for all files in',Math.round((performance.now()-start)/1000),'seconds including backup.');
