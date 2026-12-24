// This file takes the place of the native bridge only in the static trial.
import * as sample from './trial-workspace.js';
import {tourFor} from './tours.js';
const tour=tourFor(location.hash);
export const isAndroid=false,isWindows=false,isIOS=false;
let store,drafts='[]';
const staged=new Map();
const key=(kind,id)=>kind+'/'+id;
const unsupported=()=>{throw Error('Install Kritado to use this feature. It isn’t available in the browser demo.');};
export async function native(command,data={}){
  if(!store)store=new Map(sample.trialRecords(undefined,tour.id).map(row=>[key(row.kind,row.value.id),row]));
  switch(command){
    case 'load':case 'all':return structuredClone([...store.values()]);
    case 'draftFilePut':staged.set(data.id,data.content);return true;
    case 'draftFileRemove':staged.delete(data.id);return true;
    case 'attachmentSize':return [...store.values()].reduce((sum,row)=>sum+(row.kind==='attachment'?(row.value.content?.length||0):0),0);
    case 'commit':{
      const next=new Map(data.replace?[]:store);
      for(const {kind,id} of data.drop||[])next.delete(key(kind,id));
      for(const record of data.upsert||[]){
        const row=structuredClone(record);
        if(row.kind==='attachment'&&row.value.draftFile){
          const content=staged.get(row.value.draftFile);
          if(!content)throw Error('The attachment for this draft is no longer available.');
          row.value.content=content;delete row.value.draftFile;
        }
        next.set(key(row.kind,row.value.id),row);
      }
      if(data.replace)drafts=data.drafts??'[]';
      store=next;return true;
    }
    case 'asset':return structuredClone(store.get(key('attachment',data.id))?.value??null);
    case 'readDrafts':return drafts;
    case 'writeDrafts':drafts=data.drafts;return true;
    case 'missedReminders':case 'sharedInbox':case 'dismissMissed':return [];
    case 'googleDriveCapability':return false;
    case 'storageUpgrade':return {needed:false};
    case 'ready':return sample.sampleLaunch?.(tour)??tour.launch??null;
    case 'appearance':case 'oneDriveRead':case 'syncLinkInfo':case 'readableBackupRead':return null;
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
