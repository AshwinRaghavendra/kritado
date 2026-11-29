// Install the trial's device-preference store before loading any app modules.
const values=new Map();
Object.defineProperty(window,'localStorage',{value:Object.freeze({
  getItem:key=>values.get(String(key))??null,
  setItem:(key,value)=>values.set(String(key),String(value)),
  removeItem:key=>values.delete(String(key))
})});
Object.defineProperty(navigator,'mediaDevices',{value:undefined});
addEventListener('pageshow',event=>{if(event.persisted)location.reload();});
await import('./app.js');
