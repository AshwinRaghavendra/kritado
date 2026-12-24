// The native hosts own SQLite, shared files, and operating system actions.
const pending = new Map();
let sequence = 0;
// A write deadline is a progress notification, never a rollback. Keep the
// original promise (and the Windows queue) pending until the host replies.
const delayedWrites=new Set();
function waiting(id,active){
  if(active)delayedWrites.add(id);
  else if(!delayedWrites.delete(id))return;
  globalThis.dispatchEvent?.(new CustomEvent('kritado-write-wait',{detail:delayedWrites.size>0}));
}
const ios = globalThis.webkit?.messageHandlers?.kritado;
const windows = globalThis.chrome?.webview;
const android = windows || ios ? null : new Promise(resolve => {
  const timeout = setTimeout(() => { removeEventListener('message', connect); resolve(null); }, 12000);
  function connect(event) {
    if (event.data !== 'kritado-bridge' || event.ports.length !== 1) return;
    clearTimeout(timeout);
    removeEventListener('message', connect);
    const port = event.ports[0];
    port.onmessage = event => receive(event.data);
    resolve(port);
  }
  addEventListener('message', connect);
});

function receive(raw) {
  let message;
  try { message = typeof raw === 'string' ? JSON.parse(raw) : raw; }
  catch { return; }
  if (!message || typeof message !== 'object') return;
  if (typeof message.event === 'string') {
    dispatchEvent(new CustomEvent('kritado-native', { detail: message }));
    return;
  }
  const reply = pending.get(message.id);
  if (!reply) return;
  pending.delete(message.id);
  clearTimeout(reply.timeout);
  waiting(message.id,false);
  if (message.ok) reply.resolve(message.value);
  else reply.reject(new Error(message.error || 'The operation could not be completed.'));
}
windows?.addEventListener('message', event => receive(event.data));
if (ios) addEventListener('kritado-ios-reply', event => receive(event.detail));
export const isIOS = Boolean(ios);
export const isWindows = Boolean(windows);
export const isAndroid = !windows && /Android/i.test(navigator.userAgent);

let windowsQueue=Promise.resolve();
export function native(command,data={}) {
  if(command==='commit'&&delayedWrites.size)return Promise.reject(Error('Wait for the previous save to finish.'));
  if(isAndroid&&!ios){
    if(command==='all'||command==='load')return import('./android-backup.js').then(m=>m.androidSnapshot(request,command==='load'));
    if(command==='commit'&&data.replace)return import('./android-backup.js').then(m=>m.androidRestore(request,data));
    if(command==='recovery')return import('./android-backup.js').then(m=>m.androidRecovery(request,data));
    if(command==='export')return import('./android-backup.js').then(m=>m.androidExport(request,data));
    if(command==='pick'&&data.purpose==='backup')return import('./android-backup.js').then(m=>m.androidPickBackup(request,data));
  }
  if(!windows||command==='export'&&data.assetId||command==='pick'&&['attachment','photo','captureImage','backup'].includes(data.purpose)||
    ['imagePreview','filePart','recovery','googleDriveRequest','googleDriveAuthorize','oneDriveHttp','oneDriveSignIn','microsoftTodoRead','microsoftTodoSignIn'].includes(command))return request(command,data);
  const next=windowsQueue.then(async()=>{
    if(command!=='load')return request(command,data);
    const rows=await request('workspaceRows',{});
    // Release each serialized payload as soon as its parsed record is ready.
    for(let i=0;i<rows.length;i++){
      const row=rows[i];
      if(Array.isArray(row))rows[i]={kind:row[0],value:JSON.parse(row[1])};
    }
    return rows;
  });
  windowsQueue=next.catch(()=>{});
  return next;
}
// Store.MessageLimit and Store.MESSAGE_LIMIT count UTF-16 units, including the
// envelope. The hosts reject oversized messages before they can read an ID.
export const messageLimit=513*1024*1024;
export function checkMessageSize(length){
  if(length>messageLimit)throw Error('This change is too large to send. Save fewer items at a time.');
}
function checkWindowsMessage(message){
  const {command,data}=message;
  if(command!=='commit'||!Array.isArray(data.upsert)){
    checkMessageSize(JSON.stringify(message).length);
    return;
  }
  // WebView2 accepts objects. Avoid serializing a whole restore twice.
  let size=JSON.stringify({...message,data:{...data,upsert:[]}}).length;
  checkMessageSize(size);
  for(const [index,row] of data.upsert.entries()){
    size+=(JSON.stringify(row)??'null').length+(index?1:0);
    checkMessageSize(size);
  }
}
async function request(command,data) {
  const port = await android;
  if (!port && !windows && !ios) throw new Error('Open the Kritado app to use this feature.');
  const id=++sequence,message={id,command,data};
  const wire=port?JSON.stringify(message):null;
  if(port)checkMessageSize(wire.length);
  else if(windows)checkWindowsMessage(message);
  return new Promise((resolve, reject) => {
    const bulkWrite = command === 'commit' && (data.replace || (data.upsert?.length || 0) + (data.drop?.length || 0) >= 1000);
    const fileTransfer=command==='syncFileCheck'||command==='storageUpgrade'&&data.apply||command==='readSharedFile'||command==='recovery'&&(data.assetId||data.action==='read')||command==='export'&&data.assetId||command==='pick'&&['attachment','photo','captureImage','backup'].includes(data.purpose);
    const timeout = setTimeout(() => {
      if(command==='commit'){waiting(id,true);return;}
      pending.delete(id);
      reject(new Error('The app did not respond in time. Reopen Kritado before trying again.'));
    }, fileTransfer?2147483647:['oneDriveSignIn','googleDriveAuthorize','microsoftTodoSignIn'].includes(command)?1230000 : ['export', 'pick', 'recovery', 'backupSeal', 'backupOpen', 'backupSnapshot', 'shareImage', 'shareText', 'sharePdf', 'shareCopy', 'calendarEvent', 'dictation', 'saveChecklistPdf'].includes(command) ? 300000 : bulkWrite || command==='recognizeImage' ? 120000 : 30000);
    pending.set(id, { resolve, reject, timeout });
    try {
      if (port) port.postMessage(wire);
      else if (ios) ios.postMessage(message);
      else windows.postMessage(message);
    } catch (error) {
      clearTimeout(timeout);
      pending.delete(id);
      reject(error);
    }
  });
}

// Both hosts open a user-reviewed calendar copy or save an iCalendar file.
export async function deliverCalendar(event,text,target) {
  const file={name:'kritado-event-'+event.date+'.ics',text};
  if(target!=='calendar')return await native('export',file)?'Calendar file saved':'';
  // CalendarContract defines all-day boundaries as UTC midnight. EventKit expects local dates.
  const start=isAndroid&&event.allDay?Date.parse(event.date+'T00:00Z'):event.start;
  const end=isAndroid&&event.allDay?Date.parse(event.endDate+'T00:00Z'):event.end;
  const result=await native('calendarEvent',{...file,title:event.title,start,end,allDay:event.allDay,notes:event.notes,...(isIOS?{alert:event.alert}:{})});
  if(result===true)return 'Calendar app opened';
  if(result===false)return 'No calendar app found. Save a calendar file instead.';
  return typeof result==='string'?result:'';
}
