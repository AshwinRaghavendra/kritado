// The native hosts own SQLite, shared files, and operating system actions.
const pending = new Map();
let sequence = 0;
const windows = globalThis.chrome?.webview;
const android = windows ? null : new Promise(resolve => {
  const timeout = setTimeout(() => { removeEventListener('message', connect); resolve(null); }, 12000);
  function connect(event) {
    if (event.data !== 'daybook-bridge' || event.ports.length !== 1) return;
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
    dispatchEvent(new CustomEvent('daybook-native', { detail: message }));
    return;
  }
  const reply = pending.get(message.id);
  if (!reply) return;
  pending.delete(message.id);
  clearTimeout(reply.timeout);
  if (message.ok) reply.resolve(message.value);
  else reply.reject(new Error(message.error || 'The operation could not be completed.'));
}
windows?.addEventListener('message', event => receive(event.data));
export const isAndroid = !windows && /Android/i.test(navigator.userAgent);

let windowsQueue=Promise.resolve();
export function native(command,data={}) {
  if(!windows)return request(command,data);
  const next=windowsQueue.then(()=>request(command,data));
  windowsQueue=next.catch(()=>{});
  return next;
}
async function request(command,data) {
  const port = await android;
  if (!port && !windows) throw new Error('Open Kritado from its Windows or Android app.');
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    const timeout = setTimeout(() => {
      pending.delete(id);
      reject(new Error('The app did not respond in time. Reopen Kritado before trying again.'));
    }, ['export', 'pick', 'shareImage', 'dictation', 'saveChecklistPdf'].includes(command) ? 300000 : 30000);
    pending.set(id, { resolve, reject, timeout });
    try {
      const message = { id, command, data };
      if (port) port.postMessage(JSON.stringify(message));
      else windows.postMessage(message);
    } catch (error) {
      clearTimeout(timeout);
      pending.delete(id);
      reject(error);
    }
  });
}
