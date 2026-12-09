// This file takes the place of the native bridge only in the static trial.
import {trialRecords} from './trial-workspace.js';
export const isAndroid=false,isWindows=false,isIOS=false;
let store,drafts='[]';
const key=(kind,id)=>kind+'/'+id;
const unsupported=()=>{throw Error('This feature uses the installed app. The browser trial keeps its data in this tab.');};
export async function native(command,data={}){
  if(!store)store=new Map(trialRecords().map(row=>[key(row.kind,row.value.id),row]));
  switch(command){
    case 'load':case 'all':return structuredClone([...store.values()]);
    case 'commit':{
      const next=new Map(data.replace?[]:store);
      for(const {kind,id} of data.drop||[])next.delete(key(kind,id));
      for(const row of data.upsert||[])next.set(key(row.kind,row.value.id),structuredClone(row));
      if(data.replace)drafts=data.drafts??'[]';
      store=next;return true;
    }
    case 'asset':return structuredClone(store.get(key('attachment',data.id))?.value??null);
    case 'readDrafts':return drafts;
    case 'writeDrafts':drafts=data.drafts;return true;
    case 'missedReminders':case 'sharedInbox':case 'dismissMissed':return [];
    case 'appearance':case 'ready':case 'oneDriveRead':case 'readableBackupRead':return null;
    case 'handleBack':case 'showKeyboard':return false;
    case 'journalWidgetTag':return '';
    case 'export':{
      if(typeof data.text!=='string')return unsupported();
      const url=URL.createObjectURL(new Blob([data.text],{type:'text/plain;charset=utf-8'}));
      const link=document.createElement('a');link.href=url;link.download='sample-'+data.name.replace(/[^A-Za-z0-9._-]/g,'-');
      link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);return true;
    }
    default:return unsupported();
  }
}
export const deliverCalendar=unsupported;
