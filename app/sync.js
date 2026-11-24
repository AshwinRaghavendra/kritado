import {journalHistory} from './phase1.js';
import {uploadFile,downloadFile} from './sync-files.js';
import {readBackup} from './model.js';
import {native} from './native.js';
import {base64Bytes} from './backup.js';

const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
const uuid='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
export const batchName=new RegExp('^k[23]-('+uuid+')-([1-9][0-9]{0,14})[.]bin$');
const recordKey=/^(task|list|journal|attachment|template|settings)\/[a-zA-Z0-9:_-]{1,100}$/;
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function bytes64(text){return Uint8Array.from(atob(text),c=>c.charCodeAt(0));}

export async function batchCipher(rawKey,workspace){
  const key=await crypto.subtle.importKey('raw',bytes64(rawKey),'AES-GCM',false,['encrypt','decrypt']);
  const aad=name=>encoder.encode('Kritado 2/'+workspace+'/'+name);
  return {
    async seal(name,value){
      const iv=crypto.getRandomValues(new Uint8Array(12));
      const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(name)},key,encoder.encode(JSON.stringify(value)));
      return base64Bytes(iv)+base64Bytes(new Uint8Array(encrypted));
    },
    async open(name,text){
      if(text.length>1700000)throw Error('Sync batch is too large.');
      const raw=bytes64(text);
      const clear=await crypto.subtle.decrypt({name:'AES-GCM',iv:raw.slice(0,12),additionalData:aad(name)},key,raw.slice(12));
      return JSON.parse(decoder.decode(clear));
    }
  };
}

const localSettings=['welcomeSeen','focus','backupSince','lastBackup','backupDismissed','reminderPrivacy'];
function project(key,value){
  if(!value)return null;
  const [kind,id]=key.split('/');
  const record={kind,value:{...value,id}};
  const clean=readBackup(JSON.stringify({format:'kritado',version:1,records:[record]}),true)[0].value;
  if(kind==='settings')for(const field of localSettings)delete clean[field];
  delete clean.id;
  return clean;
}
function shown(key,base){
  const value={...base.values};
  if(base.links)value.attachments=Object.keys(base.links).filter(id=>base.links[id][2]).sort((a,b)=>{
    const x=base.links[a],y=base.links[b];
    return x[0]-y[0]||x[1].localeCompare(y[1],'en')||x[3]-y[3]||(a<b?-1:1);
  });
  if(key.startsWith('journal/')&&base.versions){
    const seen=new Set([value.body]);
    const history=[...base.versions,...(Array.isArray(value.history)?value.history:[])].filter(row=>{
      if(seen.has(row.body))return false;seen.add(row.body);return true;
    });
    value.history=journalHistory(history);
  }
  return value;
}
function complete(kind,value){
  if(kind==='journal')return value.day&&value.type&&Object.hasOwn(value,'body')&&
    ['created','updated','deleted'].every(field=>Object.hasOwn(value,field));
  if(kind==='task')return Boolean(value.title);
  if(kind==='settings')return Object.keys(value).length>0;
  return Boolean(value.name)&&(kind!=='attachment'||Boolean(value.file));
}
function shadow(row){return row.shadow?JSON.parse(row.shadow):{values:{},stamps:{}};}
function applyFields(base,change,clock,actor){
  const {fields,revive,links,bodyAt}=change;
  // Only an explicit recreation made after observing a tombstone can restore an ID.
  // Field updates can arrive before that recreation, so keep their stamps independently.
  if(fields===null||revive){
    const stamp=base.existence;
    if(!stamp||clock>stamp[0]||(clock===stamp[0]&&actor>stamp[1])){
      base.existence=[clock,actor];base.gone=fields===null;
    }
  }
  if(fields===null)return;
  if(links){
    base.links??={};
    for(const [index,link] of links.entries()){
      const {id,present}=link;
      if(typeof id!=='string'||!/^[a-zA-Z0-9:_-]{1,100}$/.test(id)||Object.hasOwn(Object.prototype,id)||typeof present!=='boolean')
        throw Error('Invalid attachment reference.');
      const old=base.links[id];
      if(!old||clock>old[0]||(clock===old[0]&&actor>old[1]))base.links[id]=[clock,actor,present,index];
    }
  }
  if(change.key.startsWith('journal/')&&typeof fields.body==='string'){
    if(fields.body.length>40000||!Number.isSafeInteger(bodyAt)||bodyAt<=0)throw Error('Invalid journal revision.');
    const versions=[...(base.versions||[]),{clock,actor,at:bodyAt,body:fields.body}];
    versions.sort((a,b)=>b.clock-a.clock||(b.actor>a.actor?1:b.actor<a.actor?-1:0));
    let remaining=120000;
    base.versions=[];
    for(const version of versions){
      if(base.versions.some(v=>v.body===version.body))continue;
      if(version.body.length>remaining||base.versions.length===7)break;
      base.versions.push(version);remaining-=version.body.length;
    }
  }
  for(const [field,value] of Object.entries(fields)){
    if(!/^[a-zA-Z][a-zA-Z0-9]{0,48}$/.test(field)||['id','constructor','prototype','attachments','location'].includes(field))throw Error('Unsupported sync field.');
    const stamp=base.stamps[field];
    if(!stamp||clock>stamp[0]||(clock===stamp[0]&&actor>stamp[1])){
      base.values[field]=value;base.stamps[field]=[clock,actor];
    }
  }
}
async function prepareLocal(s,transport){
  const clock=s.clock+1,changes=[],shadows=[];
  let size=0;
  for(const row of s.rows){
    if(!s.dirty.includes(row.key))continue;
    const base=shadow(row),kind=row.key.split('/')[0],isFile=kind==='attachment';
    if(isFile&&changes.length)break;
    const value=isFile&&row.value?await uploadFile(row.value.id,transport):project(row.key,row.value);
    const previous=kind==='settings'&&!Object.keys(base.values).length?project(row.key,{}):shown(row.key,base);
    let fields=null,links;
    if(value){
      const names=new Set([...Object.keys(value),...Object.keys(previous)]);
      fields={};
      for(const field of names){
        if(field==='attachments'){
          const old=new Set(previous.attachments||[]),next=new Set(value.attachments||[]);
          links=[...[...next].filter(id=>!old.has(id)).map(id=>({id,present:true})),
            ...[...old].filter(id=>!next.has(id)).map(id=>({id,present:false}))];
        }else if(base.gone||!equal(value[field]??null,previous[field]??null))fields[field]=value[field]??null;
      }
    }
    if(value?Object.keys(fields).length||links?.length:!base.gone){
      const change={key:row.key,fields,...(value&&base.gone?{revive:true}:{}),
        ...(links?.length?{links}:{}),...(kind==='journal'&&typeof fields?.body==='string'?{bodyAt:value.updated||value.created||1}:{})};
      const length=encoder.encode(JSON.stringify(change)).length;
      if(size+length>512000&&changes.length)break;
      if(length>900000)throw Error('A workspace record exceeds the sync limit.');
      changes.push(change);size+=length;applyFields(base,change,clock,s.actor);
    }
    shadows.push({key:row.key,shadow:JSON.stringify(base)});
    if(isFile)break;
  }
  return {clock,changes,shadows};
}
function decodeBatch(name,changes){
  const match=batchName.exec(name);
  if(!match||!Array.isArray(changes)||!changes.length||changes.length>20)throw Error('Invalid sync batch.');
  if(changes.length>1&&changes.some(item=>item?.key?.startsWith('attachment/')))throw Error('Invalid attachment batch.');
  const keys=new Set();
  for(const item of changes){
    if(!item||!recordKey.test(item.key)||keys.has(item.key)||!(item.fields===null||item.fields&&typeof item.fields==='object'&&!Array.isArray(item.fields)))
      throw Error('Invalid sync change.');
    if(item.links&&(!Array.isArray(item.links)||item.links.length>50||! /^(journal|task)\//.test(item.key)))throw Error('Invalid attachment references.');
    keys.add(item.key);
  }
  return {actor:match[1],clock:Number(match[2]),keys:[...keys]};
}
// Local mutations and their dirty IDs commit together in each host. A sync decision
// can commit only against the revision it read, including native widget changes.
export async function syncTasks({workspace,drive,cipher,call=native,onApplied=()=>{},onProgress=()=>{},canApply=()=>true}){
  const transport={drive,cipher,call,onProgress};
  const read=(keys=[],names=[])=>call('syncRead',{workspace,keys,names});
  async function save(s,meta,upsert=[],drop=[]){
    if(!canApply())throw Error('Sync paused while editing. Changes are saved on this device.');
    await call('commit',{upsert,drop,syncTxn:{workspace,rev:s.rev,clock:s.clock,pending:'',seen:'',shadows:[],...meta}});
    if(upsert.length||drop.length)await onApplied();
  }
  async function flush(s){
    while(s.pending||s.dirty.length){
      if(s.pending){
        const pending=JSON.parse(s.pending);
        await drive.create(pending.name,pending.body);
        await save(s,{seen:pending.name});
      }else{
        const {changes,clock,shadows}=await prepareLocal(s,transport);
        let pending='';
        if(changes.length){
          const name='k3-'+s.actor+'-'+clock+'.bin';
          pending=JSON.stringify({name,body:await cipher.seal(name,changes)});
        }
        await save(s,{clock,shadows,pending});
      }
      s=await read();
    }
  }
  await flush(await read());
  for await(const names of drive.pages(true)){
    const candidates=names.filter(n=>batchName.test(n));
    const known=new Set((await read([],candidates)).seen);
    for(const name of candidates){
      if(known.has(name))continue;
      const body=await drive.get(name);
      if(body===null)throw Error('A sync file disappeared from OneDrive. Restore the file or retry.');
      const changes=await cipher.open(name,body);
      const {keys,clock,actor}=decodeBatch(name,changes);
      let s=await read(keys,[name]);
      while(s.dirty.length||s.pending){await flush(s);s=await read(keys,[name]);}
      if(s.seen.length)continue;
      const rows=new Map(s.rows.map(row=>[row.key,row])),upsert=[],drop=[],shadows=[],received=[];
      for(const change of changes){
        const key=change.key,row=rows.get(key),base=shadow(row),[kind,id]=key.split('/');
        const oldManifest=base.values.file;
        applyFields(base,change,clock,actor);
        const value=shown(key,base);
        if(base.gone&&row.value){
          if(kind==='settings'){
            const keep=Object.fromEntries(localSettings.filter(f=>Object.hasOwn(row.value,f)).map(f=>[f,row.value[f]]));
            upsert.push({kind,value:{id,...keep}});
          }else drop.push({kind,id});
        }
        else if(!base.gone&&complete(kind,value)){
          if(kind==='attachment'){
            if(!row.value||!equal(oldManifest,value.file)||row.value.name!==value.name||row.value.mime!==value.mime){
              upsert.push({kind,value:await downloadFile(id,value,transport)});
              received.push(...value.file.parts);
            }
          }else{
            const normalized=project(key,value);
            if(!equal(project(key,row.value),normalized)){
              const local=kind==='settings'&&row.value?Object.fromEntries(localSettings.filter(f=>Object.hasOwn(row.value,f)).map(f=>[f,row.value[f]])):{};
              upsert.push({kind,value:{...normalized,...local,id}});
            }
          }
        }
        shadows.push({key,shadow:JSON.stringify(base)});
      }
      await save(s,{clock:Math.max(clock,s.clock),seen:name,shadows,received},upsert,drop);
    }
  }
  await flush(await read());
}
