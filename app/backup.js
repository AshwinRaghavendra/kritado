import {MAX_BACKUP,readBackup,writeBackup} from './model.js';
import {escape,formError} from './ui.js';

// Version 1: 8-byte magic/version, 16-byte salt, 12-byte IV, AES-GCM ciphertext and 16-byte tag.
const magic = Uint8Array.of(75,82,73,84,65,68,79,1);
const headerSize = 36;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8',{fatal:true});

export function protectedBackup(bytes) {
  return magic.subarray(0,7).every((value,index)=>bytes[index]===value);
}
async function backupKey(password,salt) {
  const material=await crypto.subtle.importKey('raw',encoder.encode(password),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:600000},material,
    {name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
export async function protectBackup(text,password) {
  if(password.length<12)throw new Error('Use a passphrase with at least 12 characters.');
  const bytes=encoder.encode(text);
  if(bytes.length+headerSize+16>MAX_BACKUP)throw new Error('This workspace exceeds the protected backup size limit.');
  const header=new Uint8Array(headerSize);
  header.set(magic);
  crypto.getRandomValues(header.subarray(8));
  const key=await backupKey(password,header.subarray(8,24));
  const sealed=await crypto.subtle.encrypt({name:'AES-GCM',iv:header.subarray(24),additionalData:header},key,bytes);
  const output=new Uint8Array(headerSize+sealed.byteLength);
  output.set(header);output.set(new Uint8Array(sealed),headerSize);
  return output;
}
export async function unlockBackup(bytes,password) {
  if(!protectedBackup(bytes)||bytes[7]!==1)throw new Error('Unsupported protected backup version.');
  if(bytes.length<headerSize+16||bytes.length>MAX_BACKUP)throw new Error('Invalid protected backup size.');
  const header=bytes.subarray(0,headerSize),key=await backupKey(password,header.subarray(8,24));
  try {
    const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:header.subarray(24),additionalData:header},key,bytes.subarray(headerSize));
    return decoder.decode(raw);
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
export function localRecovery({native,dialog,header,preview,waitForSaves,ready}){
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
      const records=await native('all');
      records.sort((a,b)=>a.kind.localeCompare(b.kind)||a.value.id.localeCompare(b.value.id));
      // Identical workspaces produce identical bytes, so an unchanged day does not evict history.
      const id=await invoke('save',{text:writeBackup(records,false)});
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
    void capture().catch(()=>{});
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
    const rows=readBackup(await invoke('read',{id}));
    if(isCurrent())preview('Recovery point · '+label(id),rows);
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
