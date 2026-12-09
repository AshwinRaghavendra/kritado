import {retiredFields,journalHistory,MAX_JOURNAL_BODY,validBookId,bookEntryRanks} from './phase1.js';
import {uploadFile,downloadFile,checkManifest,UnsupportedLocalFile,RejectedAttachment} from './sync-files.js';
import {readBackup,migrateBookReferences,bookMigrationBatches,migrateJournalTemplates,sameValue} from './model.js';
import {native} from './native.js';
import {base64Bytes} from './backup.js';
import {appleBatchCipher} from './sync-crypto.js';

const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
const uuid='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
export const batchName=new RegExp('^k[23]-('+uuid+')-([1-9][0-9]{0,14})[.]bin$');
const recordKey=/^(task|list|journal|book|attachment|template|settings)\/[a-zA-Z0-9:_-]{1,100}$/;
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const pendingBookMigrations=new Set();
const pendingPromptMigrations=new Set();
export function bytes64(text){
  if(typeof text!=='string'||!text.length||text.length%4||!/^[A-Za-z0-9+/]+={0,2}$/.test(text)||
    btoa(atob(text.slice(-4)))!==text.slice(-4))throw Error('Invalid sync encoding.');
  const source=atob(text),bytes=new Uint8Array(source.length);
  for(let i=0;i<source.length;i++)bytes[i]=source.charCodeAt(i);
  return bytes;
}

export async function batchCipher(rawKey,workspace){
  if(!crypto.subtle)return appleBatchCipher(rawKey,workspace);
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
// Use the same schema as backup restore, including optional fields which may be
// delivered before the record's initial change. Strip keys from nested objects.
const skeletons={
  task:{title:'task'}, list:{name:'list'}, book:{name:'book'}, template:{name:'template',list:{},items:[]},
  settings:{}, journal:{day:'2000-01-01',type:'entry',body:'',created:0,updated:0,deleted:0}
};
const optionalFields={
  task:['createdZone','completedLocal','calendarStart','checkBack'],
  journal:['createdZone','taskIds','history','title','tags','formatted','bookId','chapterOrder'],
  template:['list','items','prompt'],settings:['journalTemplates']
};
function validateFields(key,fields){
  const [kind,id]=key.split('/');
  if(Object.hasOwn(Object.prototype,id)||kind==='settings'&&id!=='preferences'||kind==='book'&&!validBookId(id)||
    kind==='journal'&&!/^j:[A-Za-z0-9_-]{1,98}$/.test(id))throw Error('Invalid sync record.');
  if(fields===null)return;
  if(kind==='settings'&&Array.isArray(fields.journalTemplates)&&fields.journalTemplates.length===0)fields.journalTemplates=null;
  for(const field of retiredFields[kind]||[])delete fields[field];
  if(kind==='attachment'){
    if(Object.keys(fields).some(k=>!['file','mime','name'].includes(k))||
      Object.hasOwn(fields,'mime')&&(typeof fields.mime!=='string'||fields.mime.length>96)||
      Object.hasOwn(fields,'name')&&(typeof fields.name!=='string'||fields.name.length>180))throw Error('Invalid attachment metadata.');
    if(Object.hasOwn(fields,'file'))checkManifest(fields.file);
    return;
  }
  const clean=project(key,{...skeletons[kind],...fields});
  for(const field of Object.keys(fields)){
    if(['attachments','entries','id'].includes(field)||Object.hasOwn(Object.prototype,field)||
      !(Object.hasOwn(clean,field)||fields[field]===null&&optionalFields[kind]?.includes(field)))throw Error('Unsupported sync field. Check for a Kritado update.');
    if(fields[field]!==null)fields[field]=clean[field];
  }
}
function shown(key,base){
  const value={...base.values};
  if(key.startsWith('book/')){
    value.entries={};
    for(const [id,stamp] of Object.entries(base.members||{}))if(stamp[2]!==null)value.entries[id]=stamp[2];
  }
  if(base.links)value.attachments=Object.keys(base.links).filter(id=>base.links[id][2]).sort((a,b)=>{
    const x=base.links[a],y=base.links[b];
    return x[0]-y[0]||x[1].localeCompare(y[1],'en')||x[3]-y[3]||(a<b?-1:1);
  });
  if(key.startsWith('journal/')&&base.versions){
    // Explicit checkpoints can legitimately share a body after a title or formatting edit.
    // Add distinct bodies retained by sync for concurrent edits and older clients.
    const history=[...(Array.isArray(value.history)?value.history:[])];
    const savedBodies=new Set([value.body,...history.map(row=>row.body)]);
    for(const version of base.versions)if(!savedBodies.has(version.body))history.push(version);
    history.sort((a,b)=>b.at-a.at);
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
function shadow(row){
  const base=row.shadow?JSON.parse(row.shadow):{values:{},stamps:{}};
  for(const field of retiredFields[row.key.split('/')[0]]||[]){delete base.values[field];delete base.stamps[field];}
  return base;
}
function applyFields(base,change,clock,actor){
  const {fields,revive,links,bodyAt,members}=change;
  // Only an explicit recreation made after observing a tombstone can restore an ID.
  // Field updates can arrive before that recreation, so keep their stamps independently.
  if(fields===null||revive){
    const stamp=base.existence;
    if(!stamp||clock>stamp[0]||(clock===stamp[0]&&actor>stamp[1])){
      base.existence=[clock,actor];base.gone=fields===null;
    }
  }
  if(fields===null)return;
  if(members){
    base.members??={};
    for(const [id,rank] of Object.entries(members)){
      const old=base.members[id];
      if(!old||clock>old[0]||(clock===old[0]&&actor>old[1]))base.members[id]=[clock,actor,rank];
    }
  }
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
    if(fields.body.length>MAX_JOURNAL_BODY||!Number.isSafeInteger(bodyAt)||bodyAt<=0||bodyAt>=253402300799000)throw Error('Invalid journal revision.');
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
    let value;
    try{value=isFile&&row.value?await uploadFile(row.value.id,transport):project(row.key,row.value);}
    catch(error){
      if(!(error instanceof UnsupportedLocalFile))throw error;
      return {clock,changes,shadows,blocked:row.key};
    }
    if(value?.attachments&&row.blockedLinks?.length)value.attachments=value.attachments.filter(id=>!row.blockedLinks.includes(id));
    const previous=kind==='settings'&&!Object.keys(base.values).length?project(row.key,{}):shown(row.key,base);
    let fields=null,links,members;
    if(value){
      const names=new Set([...Object.keys(value),...Object.keys(previous)]);
      fields={};
      for(const field of names){
        if(field==='entries'&&kind==='book'){
          const old=previous.entries||{},next=value.entries||{};
          const changes={};
          for(const id of new Set([...Object.keys(old),...Object.keys(next)])){
            if(old[id]!==next[id])changes[id]=next[id]??null;
          }
          if(Object.keys(changes).length||!base.stamps.name)members=changes;
        }else if(field==='attachments'){
          const old=new Set(previous.attachments||[]),next=new Set(value.attachments||[]);
          links=[...[...next].filter(id=>!old.has(id)).map(id=>({id,present:true})),
            ...[...old].filter(id=>!next.has(id)).map(id=>({id,present:false}))];
        }else if(base.gone||!equal(value[field]??null,previous[field]??null))fields[field]=value[field]??null;
      }
    }
    if(value?Object.keys(fields).length||links?.length||members:!base.gone){
      const change={key:row.key,fields,...(value&&base.gone?{revive:true}:{}),
        ...(links?.length?{links}:{}),...(members?{members}:{}),...(kind==='journal'&&typeof fields?.body==='string'?{bodyAt:value.updated||value.created||1}:{})};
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
export function decodeBatch(name,changes){
  const match=batchName.exec(name);
  if(!match||!Array.isArray(changes)||!changes.length||changes.length>20)throw Error('Invalid sync batch.');
  if(changes.length>1&&changes.some(item=>item?.key?.startsWith('attachment/')))throw Error('Invalid attachment batch.');
  const keys=new Set();
  for(const item of changes){
    if(!item||typeof item.key!=='string'||!recordKey.test(item.key)||keys.has(item.key)||!(item.fields===null||item.fields&&typeof item.fields==='object'&&!Array.isArray(item.fields))||
      Object.keys(item).some(k=>!['key','fields','revive','links','bodyAt','members'].includes(k))||
      Object.hasOwn(item,'revive')&&item.revive!==true)
      throw Error('Invalid sync change.');
    if(item.fields===null&&Object.keys(item).length!==2)throw Error('Invalid sync deletion.');
    if(Object.hasOwn(item,'members')){
      if(!item.key.startsWith('book/'))throw Error('Invalid book references.');
      bookEntryRanks(item.members,true);
    }
    if(Object.hasOwn(item,'links')&&(!Array.isArray(item.links)||item.links.length>50||!/^(journal|task)\//.test(item.key)))throw Error('Invalid attachment references.');
    if(item.links?.some(link=>typeof link?.id!=='string'||!/^[a-zA-Z0-9:_-]{1,100}$/.test(link.id)||
      Object.hasOwn(Object.prototype,link.id)||typeof link.present!=='boolean'||Object.keys(link).length!==2))throw Error('Invalid attachment reference.');
    if(item.key.startsWith('journal/')&&typeof item.fields?.body==='string'){
      if(!Number.isSafeInteger(item.bodyAt)||item.bodyAt<=0||item.bodyAt>=253402300799000)throw Error('Invalid journal revision.');
    }else if(Object.hasOwn(item,'bodyAt'))throw Error('Invalid journal revision.');
    validateFields(item.key,item.fields);
    keys.add(item.key);
  }
  return {actor:match[1],clock:Number(match[2]),keys:[...keys]};
}
// Each actor owns immutable, strictly increasing clocks. A newer retained write by
// that actor outranks an older write on every peer, even after an offline merge.
export async function compactSync({workspace,drive,cipher,call=native,canApply=()=>true},before=Infinity,manual=false){
  const {actor}=await call('syncRead',{workspace,keys:[],names:[]});
  const limit=48;
  let window=[],total=0;
  for await(const page of drive.pages(false,true)){
    if(!canApply())return {removed:0,checked:0,next:before};
    for(const item of page){
      const match=batchName.exec(item.name);
      if(match&&item.name.startsWith('k3-')&&match[1]===actor&&Number(match[2])<before&&
        typeof item.etag==='string'&&/^"[!#-~]{1,200}"$/.test(item.etag)){
        window.push({...item,clock:Number(match[2])});total++;
      }
    }
    window.sort((a,b)=>b.clock-a.clock);
    window.length=Math.min(limit,window.length);
  }
  if(!manual&&before===Infinity&&total<limit)return {removed:0,checked:0,next:null};
  const known=new Set((await call('syncRead',{workspace,keys:[],names:window.map(item=>item.name)})).seen);
  const coverage=new Map();
  let removed=0,checked=0;
  for(const item of window){
    if(!canApply())return {removed,checked,next:item.clock+1};
    if(!known.has(item.name))continue;
    const body=await drive.get(item.name);
    if(body===null)continue;
    const changes=await cipher.open(item.name,body);
    decodeBatch(item.name,changes);
    checked++;
    const simple=changes.every(c=>c.fields!==null&&!c.revive&&!c.links&&!c.key.startsWith('attachment/'));
    const redundant=simple&&changes.every(c=>{
      const newer=coverage.get(c.key);
      return newer&&Object.keys(c.fields).every(f=>newer.fields.has(f))&&
        Object.keys(c.members||{}).every(id=>newer.members.has(id))&&
        (!c.key.startsWith('journal/')||typeof c.fields.body!=='string'||newer.bodies.size>=7||newer.bodies.has(c.fields.body));
    });
    if(redundant){
      if(await drive.removeBatch(item.name,item.etag))removed++;
      continue;
    }
    if(!simple)continue;
    for(const c of changes){
      const newer=coverage.get(c.key)||{fields:new Set(),bodies:new Set(),members:new Set()};
      Object.keys(c.fields).forEach(f=>newer.fields.add(f));
      Object.keys(c.members||{}).forEach(id=>newer.members.add(id));
      if(c.key.startsWith('journal/')&&typeof c.fields.body==='string'&&newer.bodies.size<7)newer.bodies.add(c.fields.body);
      coverage.set(c.key,newer);
    }
  }
  return {removed,checked,next:total>limit?window.at(-1).clock:null};
}

// Local mutations and their dirty IDs commit together in each host. A sync decision
// can commit only against the revision it read, including native widget changes.
export async function syncTasks({workspace,drive,cipher,textOnly=false,call=native,commitRecords=data=>call('commit',data),onProgress=()=>{},canApply=()=>true}){
  const transport={drive,cipher,textOnly,call,onProgress};
  const read=(keys=[],names=[])=>call('syncRead',{workspace,keys,names});
  async function save(s,meta,upsert=[],drop=[]){
    if(!canApply())throw Error('Sync paused while editing. Changes are saved on this device.');
    const data={upsert,drop,syncTxn:{workspace,rev:s.rev,clock:s.clock,pending:'',seen:'',shadows:[],...meta}};
    if(upsert.length||drop.length)await commitRecords(data);
    else await call('commit',data);
  }
  async function flush(s){
    while(s.pending||s.dirty.length){
      if(s.pending){
        const pending=JSON.parse(s.pending);
        await drive.create(pending.name,pending.body);
        await save(s,{seen:pending.name});
      }else{
        const {changes,clock,shadows,blocked}=await prepareLocal(s,transport);
        let pending='';
        if(changes.length){
          const name='k3-'+s.actor+'-'+clock+'.bin';
          pending=JSON.stringify({name,body:await cipher.seal(name,changes)});
        }
        await save(s,{clock,shadows,pending,...(blocked?{blocked}:{})});
      }
      s=await read();
    }
  }
  await flush(await read());
  let rejected=null,missing=false;
  for await(const names of drive.pages(true)){
    const candidates=names.filter(n=>batchName.test(n));
    const known=new Set((await read([],candidates)).seen);
    batches: for(const name of candidates){
      if(known.has(name))continue;
      const body=await drive.get(name);
      // A writer can compact a redundant batch after this page was listed.
      // A fresh listing will see the retained witnesses. Never mark a missing item seen.
      if(body===null){missing=true;continue;}
      let changes,metadata;
      try{
        changes=await cipher.open(name,body);
        metadata=decodeBatch(name,changes);
      }catch{
        rejected??=new Error('Could not verify '+name+'. Check your cloud workspace or update Kritado.');
        continue;
      }
      const {keys,clock,actor}=metadata;
      let s=await read(keys,[name]);
      while(s.dirty.length||s.pending){await flush(s);s=await read(keys,[name]);}
      if(s.seen.length)continue;
      const rows=new Map(s.rows.map(row=>[row.key,row])),upsert=[],drop=[],shadows=[],received=[];
      for(const change of changes){
        const key=change.key,row=rows.get(key),base=shadow(row),[kind,id]=key.split('/');
        if(kind==='settings'&&change.fields?.journalTemplates?.length)pendingPromptMigrations.add(workspace);
        if(kind==='journal'&&(change.fields?.bookId!=null||change.fields?.chapterOrder!=null)||
          kind==='book'&&!row.value&&change.fields?.name)pendingBookMigrations.add(workspace);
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
              try{upsert.push({kind,value:await downloadFile(id,value,transport)});}
              catch(error){
                if(!(error instanceof RejectedAttachment))throw error;
                // Attachment batches contain one record. Keep it unseen for recovery.
                rejected??=new Error(error.message+' Check '+name+' in your cloud workspace.');
                continue batches;
              }
              received.push(...value.file.parts);
            }
          }else{
            const normalized=project(key,value);
            if(row.blockedLinks?.length)normalized.attachments=[...new Set([...(normalized.attachments||[]),...row.blockedLinks])];
            if(!equal(project(key,row.value),normalized)){
              const privateFields=kind==='settings'?localSettings:[];
              const local=row.value?Object.fromEntries(privateFields.filter(f=>Object.hasOwn(row.value,f)).map(f=>[f,row.value[f]])):{};
              upsert.push({kind,value:{...normalized,...local,id}});
            }
          }
        }
        const serialized=JSON.stringify(base);
        if(serialized.length>1500000)throw Error('Sync record metadata exceeds its size limit.');
        shadows.push({key,shadow:serialized});
      }
      try{
        await save(s,{clock:Math.max(clock,s.clock),seen:name,shadows,received},upsert,drop);
      }catch(error){
        const file=upsert.find(row=>row.kind==='attachment');
        if(!file||!/^Workspace attachment(s exceed the size limit| storage is full)/.test(error.message))throw error;
        // The native transaction rolled back. Leave the file unseen so it can be retried.
        rejected??=Error('Free attachment space and sync again to receive '+file.value.name+'.');
      }
    }
  }
  if(missing||rejected)drive.retryListing?.();
  let final=await read();
  if(pendingPromptMigrations.has(workspace)&&!missing&&!rejected){
    const prefKey='settings/preferences';
    const prefs=(await read([prefKey])).rows.find(row=>row.key===prefKey)?.value;
    if(prefs?.journalTemplates?.length){
      const s=await read([prefKey,...prefs.journalTemplates.map(t=>'template/'+t.id)]);
      if(!sameValue(s.rows.find(row=>row.key===prefKey)?.value,prefs))throw Error('Templates changed. Retry sync.');
      const removed=new Set(s.rows.filter(row=>row.key.startsWith('template/')&&shadow(row).gone).map(row=>row.key.slice('template/'.length)));
      const records=s.rows.filter(row=>row.value).map(row=>({kind:row.key.split('/')[0],value:row.value}));
      const updates=migrateJournalTemplates(records,removed);
      if(updates.length)await save(s,{clock:s.clock},updates);
      final=await read();
    }
    pendingPromptMigrations.delete(workspace);
  }
  if(pendingBookMigrations.has(workspace)&&!missing&&!rejected){
    const records=await call('load');
    const ids=[...new Set(records.filter(row=>row.kind==='journal'&&row.value.bookId).map(row=>'book/'+row.value.bookId))];
    const removed=new Map();
    for(let start=0;start<ids.length;start+=20){
      for(const row of (await read(ids.slice(start,start+20))).rows){
        const members=shadow(row).members;
        if(members)removed.set(row.key.slice(5),new Set(Object.keys(members).filter(id=>members[id][2]===null)));
      }
    }
    const migrated=migrateBookReferences(records,false,removed);
    if(migrated.length){
      const originals=new Map(records.map(row=>[row.kind+'/'+row.value.id,row.value]));
      for(const batch of bookMigrationBatches(migrated)){
        const keys=batch.map(row=>row.kind+'/'+row.value.id);
        const state=await read(keys);
        for(const key of keys){
          const current=state.rows.find(row=>row.key===key)?.value;
          if(!sameValue(current??null,originals.get(key)??null))throw Error('Workspace changed during book migration. Retry sync.');
        }
        await save(state,{clock:state.clock},batch);
      }
      final=await read();
    }
    pendingBookMigrations.delete(workspace);
  }
  await flush(final);
  if(rejected)throw rejected;
  return (final.dirty.length||final.pending?await read():final).excludedFile||'';
}
