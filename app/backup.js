import {MAX_BACKUP,MAX_BACKUP_FILE,readBackup,writeBackup} from './model.js';
import {escape,formError} from './ui.js';

// Version 1: 8-byte magic/version, 16-byte salt, 12-byte IV, AES-GCM ciphertext and 16-byte tag.
const magic = Uint8Array.of(75,82,73,84,65,68,79,1);
const headerSize = 36;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8',{fatal:true});

export function protectedBackup(bytes) {
  return magic.subarray(0,7).every((value,index)=>bytes[index]===value);
}
async function backupCipher(mode,bytes,password,header){
  if(!crypto.subtle){
    if(!globalThis.webkit?.messageHandlers?.kritado)throw Error('Protected backups require secure encryption on this device.');
    const {native}=await import('./native.js');
    const result=await native(mode==='seal'?'backupSeal':'backupOpen',{password,header:base64Bytes(header),body:base64Bytes(bytes)});
    if(typeof Uint8Array.fromBase64==='function')return Uint8Array.fromBase64(result);
    const binary=atob(result),decoded=new Uint8Array(binary.length);
    for(let i=0;i<binary.length;i++)decoded[i]=binary.charCodeAt(i);
    return decoded;
  }
  const key=await backupKey(password,header.subarray(8,24));
  const parameters={name:'AES-GCM',iv:header.subarray(24),additionalData:header};
  return new Uint8Array(await (mode==='seal'?crypto.subtle.encrypt(parameters,key,bytes):crypto.subtle.decrypt(parameters,key,bytes)));
}
export async function backupKey(password,salt) {
  const material=await crypto.subtle.importKey('raw',encoder.encode(password),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:600000},material,
    {name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
// Compress large snapshots before encryption or native recovery storage. Decode in
// bounded chunks so the expanded size is checked before assembling the JSON.
// Keep files within the previous releases’ 48 MiB envelope readable there.
const compressionThreshold=48*1024*1024-headerSize-16+1;
const recoveryPrefix='kritado-gzip-v1:';
async function compressedBytes(bytes){
  if(bytes.length<compressionThreshold||typeof CompressionStream!=='function')return bytes;
  const stream=new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
  const packed=new Uint8Array(await new Response(stream).arrayBuffer());
  return packed.length<bytes.length?packed:bytes;
}
async function expandText(bytes){
  const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const chunks=[],utf8=new TextDecoder('utf-8',{fatal:true});
  let size=0;
  try{
    for(;;){
      const {value,done}=await reader.read();
      if(done)break;
      size+=value.byteLength;
      if(size>MAX_BACKUP){await reader.cancel();throw Error('Expanded workspace exceeds the backup limit.');}
      chunks.push(utf8.decode(value,{stream:true}));
    }
    chunks.push(utf8.decode());
    return chunks.join('');
  }finally{reader.releaseLock();}
}
async function recoveryText(records){
  const text=writeBackup(records,false);
  if(text.length<compressionThreshold/3)return text;
  const bytes=encoder.encode(text),packed=await compressedBytes(bytes);
  if(packed!==bytes&&recoveryPrefix.length+4*Math.ceil(packed.length/3)<bytes.length){
    return recoveryPrefix+base64Bytes(packed);
  }
  return text;
}
async function readRecovery(text){
  if(!text.startsWith(recoveryPrefix))return readBackup(text);
  const encoded=text.slice(recoveryPrefix.length);
  if(encoded.length>MAX_BACKUP_FILE)throw Error('Recovery point exceeds the supported size.');
  const binary=atob(encoded),bytes=new Uint8Array(binary.length);
  for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
  return readBackup(await expandText(bytes));
}
export async function protectBackup(text,password) {
  if(password.length<12)throw new Error('Use a passphrase with at least 12 characters.');
  const bytes=encoder.encode(text);
  if(bytes.length>MAX_BACKUP)throw new Error('Workspace exceeds the expanded backup limit.');
  const payload=await compressedBytes(bytes);
  if(payload.length+headerSize+16>MAX_BACKUP_FILE)throw new Error('This workspace exceeds the protected backup size limit.');
  const header=new Uint8Array(headerSize);
  header.set(magic);
  if(payload!==bytes)header[7]=2;
  crypto.getRandomValues(header.subarray(8));
  const sealed=await backupCipher('seal',payload,password,header);
  const output=new Uint8Array(headerSize+sealed.byteLength);
  output.set(header);output.set(new Uint8Array(sealed),headerSize);
  return output;
}
export async function unlockBackup(bytes,password) {
  if(!protectedBackup(bytes)||![1,2].includes(bytes[7]))throw new Error('Unsupported protected backup version.');
  if(bytes.length<headerSize+16||bytes.length>MAX_BACKUP_FILE)throw new Error('Invalid protected backup size.');
  const header=bytes.subarray(0,headerSize);
  try {
    const raw=await backupCipher('open',bytes.subarray(headerSize),password,header);
    return bytes[7]===2?await expandText(raw):decoder.decode(raw);
  } catch { throw new Error('Could not unlock this backup. Check the passphrase and file.'); }
}
export function base64Bytes(bytes){
  if(typeof bytes.toBase64==='function')return bytes.toBase64();
  const parts=[];
  // Multiples of three ensure only the final chunk has base64 padding.
  for(let i=0;i<bytes.length;i+=24576)parts.push(btoa(String.fromCharCode(...bytes.subarray(i,i+24576))));
  return parts.join('');
}

// Device-specific schedule. The hosts keep verified files outside the workspace database.
export function localRecovery({native,hasFiles=()=>false,dialog,header,preview,waitForSaves,ready,onFailure}){
  const scheduleKey='kritado.recovery.days',checkKey='kritado.recovery.checked';
  const schedules=new Map([[0,'Off'],[1,'Daily'],[7,'Weekly'],[30,'Every 30 days']]);
  let operation=null,retryAfter=0,lastError='';
  const days=()=>Number(localStorage.getItem(scheduleKey))||0;
  const label=id=>new Date(Number(id.slice(0,13))).toLocaleString();
  const invoke=(action,data={})=>native('recovery',{action,...data});
  async function capture(){
    if(operation)return operation;
    operation=(async()=>{
      await waitForSaves();
      const {needsFileBackup,stageBackup}=await import('./file-backup.js');
      const stream=hasFiles()&&await needsFileBackup(native);
      const records=await native(stream?'load':'all');
      records.sort((a,b)=>a.kind.localeCompare(b.kind)||a.value.id.localeCompare(b.value.id));
      // Identical workspaces produce identical bytes, so an unchanged day does not evict history.
      let id;
      if(stream){
        const staged=await stageBackup(native,'',records);
        try{id=await invoke('save',{assetId:staged.id});}
        finally{await native('draftFileRemove',{id:staged.id}).catch(()=>{});}
      }else id=await invoke('save',{text:await recoveryText(records)});
      localStorage.setItem(checkKey,String(Date.now()));lastError='';retryAfter=0;
      return id;
    })();
    try{return await operation;}
    catch(error){lastError=error.message;retryAfter=Date.now()+15*60000;throw error;}
    finally{operation=null;}
  }
  function tick(){
    const cadence=days(),time=Date.now(),last=Number(localStorage.getItem(checkKey))||0;
    if(!schedules.has(cadence)||!cadence||!ready()||document.hidden||operation||time<retryAfter)return;
    if(last<=time&&time-last<cadence*86400000)return;
    void capture().catch(error=>onFailure?.('Automatic recovery point failed. '+error.message));
  }
  async function show(isCurrent){
    const ids=await invoke('list');
    if(!isCurrent())return;
    dialog(header('Recovery points')+'<p>The three most recent distinct workspaces are kept on this device. Each includes saved tasks, journal entries, books and files.</p>'+
      '<label>Automatic recovery points<select id="recovery-cadence" aria-describedby="recovery-cadence-help">'+[...schedules].map(([n,text])=>'<option value="'+n+'"'+(days()===n?' selected':'')+'>'+text+'</option>').join('')+
      '</select></label><p class="hint" id="recovery-cadence-help" data-setting-hint="recovery-cadence"></p>'+
      '<div class="journal-actions"><button type="button" class="quiet" data-action="recovery-schedule">Save schedule</button>'+
      '<button type="button" class="quiet" data-action="recovery-save">Capture now</button></div>'+
      (ids.length?'<h3>Review a recovery point</h3>'+ids.map(id=>'<button type="button" class="quiet" data-action="recovery-review" data-id="'+escape(id)+'">'+escape(label(id))+'</button>').join(' '):
        '<p>No recovery points on this device yet.</p>')+
      (ids.length?'<p><button type="button" class="quiet danger" data-action="recovery-remove">Remove recovery points…</button></p>':'')+
      (lastError?'<p role="status">'+escape(lastError)+'</p>':'')+formError(),'sheet-title');
  }
  async function schedule(value,isCurrent){
    const count=Number(value);
    if(!schedules.has(count))throw Error('Choose a recovery schedule.');
    const previous=days();
    localStorage.setItem(scheduleKey,String(count));
    if(count&&count!==previous)await capture();
    return show(isCurrent);
  }
  async function review(id,isCurrent){
    const file=await invoke('read',{id});
    let rows;
    if(file?.staged){
      const {readFileBackup}=await import('./file-backup.js');
      try{rows=await readFileBackup(native,file);}
      finally{await native('draftFileRemove',{id:file.id}).catch(()=>{});}
    }else rows=await readRecovery(file);
    if(isCurrent())preview('Recovery point · '+label(id),rows);
    else for(const row of rows)if(row.value.draftFile)await native('draftFileRemove',{id:row.value.draftFile}).catch(()=>{});
  }
  async function confirmRemoval(isCurrent){
    const ids=await invoke('list');
    if(!isCurrent())return;
    if(!ids.length)return show(isCurrent);
    dialog(header('Remove recovery points?')+'<p>This permanently removes all '+ids.length+' saved recovery '+(ids.length===1?'point':'points')+
      ' on this device and turns automatic capture off. Your current workspace stays available.</p>'+
      '<div class="form-actions"><button type="button" class="quiet" data-action="recovery-open">Cancel</button>'+
      '<button type="button" class="danger" data-action="recovery-erase" data-id="'+escape(ids.join('|'))+'">Turn off and remove</button></div>'+formError(),'sheet-title',true);
  }
  async function erase(expected,isCurrent){
    if(operation)await operation;
    await invoke('erase',{expected});
    localStorage.setItem(scheduleKey,'0');localStorage.removeItem(checkKey);lastError='';retryAfter=0;
    return show(isCurrent);
  }
  return {tick,show,schedule,review,capture,confirmRemoval,erase};
}
