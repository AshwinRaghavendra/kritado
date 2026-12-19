import {tourFor} from './tours.js';
// Install the trial's device-preference store before loading any app modules.
const values=new Map();
Object.defineProperty(window,'localStorage',{value:Object.freeze({
  getItem:key=>values.get(String(key))??null,
  setItem:(key,value)=>values.set(String(key),String(value)),
  removeItem:key=>values.delete(String(key))
})});
Object.defineProperty(navigator,'mediaDevices',{value:undefined});
addEventListener('pageshow',event=>{if(event.persisted)location.reload();});
const tour=tourFor(location.hash);
const dialog=document.querySelector('#sample-help');
dialog.querySelector('h2').textContent=tour.title;
dialog.querySelector('p').textContent=tour.hint;
dialog.querySelector('a').href='guide.html#'+tour.topic;
document.querySelector('.trial-exit').onclick=()=>dialog.showModal();
dialog.querySelector('button').onclick=()=>dialog.close();

// Wait for the app's actual boot signal. Follow the same controls as a reader
// would, after any initial launch event. No deep link saves or deletes data.
const shell=document.querySelector('.shell');
const ready=new MutationObserver(async()=>{
  if(shell.inert)return;
  ready.disconnect();
  for(const selector of tour.controls){
    await new Promise(resolve=>requestAnimationFrame(resolve));
    const control=document.querySelector(selector);
    if(!control||control.disabled){
      dialog.querySelector('p').textContent='We couldn’t open this example. Follow the steps in the illustrated guide.';
      dialog.showModal();
      break;
    }
    control.click();
  }
});
ready.observe(shell,{attributes:true,attributeFilter:['inert']});
await import('./app.js');
