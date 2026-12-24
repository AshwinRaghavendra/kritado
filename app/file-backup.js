import {backupKey,base64Bytes} from './backup.js';
import {bytesOf,partBytes,originals,isStream,partWriter,readPart,packPart,unpackPart} from './file-parts.js';
import {backupReader,hasBookOnlyEntries,validateStagedBackup} from './model.js';
import {checkedAttachment,checkStaged} from './sync-files.js';

// Readable v3 is JSON with one record (or Base64 file part) per line. Protected
// copies enclose that same stream in independently authenticated binary frames.
const first='{"v":3,"format":"kritado","records":[';
// Native pickers recognize the first eight bytes. Keep that prefix, while
// making older stream readers stop before they can expose a hidden chapter.
const withBooks='{"v":3,"format":"kritado","bookOnly":true,"records":[';
const magic=Uint8Array.of(75,82,73,84,65,68,79,3);
const encode=text=>new TextEncoder().encode(text);
const invalid=()=>Error('Incomplete or invalid Kritado backup.');
// Includes the optional leading comma, independent of frame boundaries.
const lineLimit=5*1024*1024;
const discard=(call,id)=>call('draftFileRemove',{id}).catch(()=>{});

export async function backupSnapshot(call,workspace){
  const limit=8*1024*1024;
  if(workspace){
    // Commits replace rows. Capture references once, without transferring a
    // second full copy of the text across the native bridge.
    const records=[];
    let stream=false;
    for(const [kind,map] of Object.entries(workspace)){
      for(const value of map.values()){
        records.push({kind,value});
        if(kind==='attachment'&&isStream(value))stream=true;
      }
    }
    let size=!stream&&workspace.attachment.size?await call('attachmentSize'):0;
    let deadline=performance.now()+8;
    for(const row of records){
      if(stream||size>limit)break;
      size+=encode(JSON.stringify(row)).byteLength+1;
      if(performance.now()>=deadline){
        await new Promise(resolve=>setTimeout(resolve,0));
        deadline=performance.now()+8;
      }
    }
    // The save picker can stay open while a new edit arrives, even for a small backup.
    const verify=()=>{
      if(records.length!==Object.values(workspace).reduce((n,map)=>n+map.size,0)||
         records.some(({kind,value})=>workspace[kind].get(value.id)!==value))
        throw Error('Your workspace changed during backup. Please try again.');
    };
    const useStream=stream||size>limit;
    const snapshot=useStream?records:await call('all');
    verify();
    return {records:snapshot,stream:useStream,verify};
  }
  return {records:await call('all'),stream:false,verify(){}};
}

function cipherParams(header,index){
  const iv=new Uint8Array(12);
  iv.set(header.subarray(24),0);
  new DataView(iv.buffer).setBigUint64(4,BigInt(index));
  return {name:'AES-GCM',iv,additionalData:header};
}
async function archiveCipher(call,password,header,mode){
  if(crypto.subtle){
    const key=await backupKey(password,header.subarray(8,24));
    let index=0;
    return {run:async bytes=>new Uint8Array(await crypto.subtle[mode](cipherParams(header,index++),key,bytes))};
  }
  // WKWebView's custom origin can lack SubtleCrypto. Keep the derived key
  // and frame counter inside CryptoKit for the lifetime of this operation.
  if(!globalThis.webkit?.messageHandlers?.kritado)throw Error('This device needs a WebView update for large protected backups.');
  const session=await call('archiveBegin',{password,header:base64Bytes(header),mode});
  return {
    async run(bytes){
      const result=await call('archivePart',{session,body:base64Bytes(bytes)});
      return result===''?new Uint8Array():bytesOf(result);
    },
    close:()=>call('archiveEnd',{session}).catch(()=>{})
  };
}

export async function stageBackup(call,password,records,active=()=>true){
  const out=partWriter(call);
  let cipher;
  try{
    // Catch dangling links or unsupported legacy records before publishing a
    // snapshot that no device can reopen. Never serialize local stage handles.
    const assets=new Map(records.filter(r=>r.kind==='attachment').map(r=>[r.value.id,r.value]));
    validateStagedBackup(records,assets);
    let sink=out;
    if(password){
      if(password.length<12)throw Error('Use a passphrase with at least 12 characters.');
      const header=crypto.getRandomValues(new Uint8Array(28));
      header.set(magic);
      cipher=await archiveCipher(call,password,header,'encrypt');
      await out.write(header);
      const seal=async bytes=>{
        const sealed=await cipher.run(bytes);
        const prefix=new Uint8Array(4);
        new DataView(prefix.buffer).setUint32(0,sealed.length);
        await out.write(prefix);await out.write(sealed);
      };
      const frames=partWriter(call,undefined,async bytes=>seal(await packPart(bytes)));
      sink={write:frames.write,finish:async()=>{await frames.finish();await seal(new Uint8Array());}};
    }
    await sink.write(encode((hasBookOnlyEntries(records)?withBooks:first)+'\n'));
    let comma='',done=0;
    const total=records.reduce((n,r)=>n+1+(r.kind==='attachment'?Math.ceil((r.value.byteLength||0)/partBytes):0),0);
    async function row(value,weight=1){
      if(!active(done/Math.max(1,total)))throw Error('Backup cancelled.');
      done+=weight;
      const line=comma+JSON.stringify(value);
      if(line.length>lineLimit)throw Error('One record is too large to restore from this backup.');
      await sink.write(encode(line+'\n'));comma=',';
    }
    for(const record of records){
      if(record.kind!=='attachment'){await row(record);continue;}
      let file=await call('asset',{id:record.value.id});
      if(!file||file.id!==record.value.id||file.name!==record.value.name||file.mime!==record.value.mime)throw Error('An attachment changed. Retry the backup.');
      if(!isStream(file)){
        try{file=checkedAttachment(file);}
        catch{throw Error('Cannot include “'+file.name+'” in this backup. Save the original and replace the unsupported file first.');}
      }
      const {id,name,mime}=file;
      const byteLength=isStream(file)?file.byteLength:bytesOf(file.content).length;
      await row({kind:'attachment',value:{id,name,mime,byteLength}});
      for await(const part of originals(call,file)){
        await row(part,record.value.byteLength?1:0);
      }
    }
    await sink.write(encode(']}\n'));
    if(password)await sink.finish();
    const result=await out.finish();
    if(!active(1))throw Error('Backup cancelled.');
    return result;
  }catch(error){await out.discard();throw error;}
  finally{await cipher?.close?.();}
}

export async function protectedStage(call,file){
  const start=bytesOf(await readPart(call,file,0,true));
  return magic.every((b,i)=>start[i]===b);
}

async function* plaintext(call,file,password,active){
  let loaded=0;
  async function* chunks(){
    for await(const text of originals(call,file,true)){
      if(!active(loaded/file.byteLength))throw Error('Restore preview cancelled.');
      loaded+=partBytes;
      yield text;
    }
  }
  const input=chunks();
  if(!password){for await(const text of input)yield bytesOf(text);return;}
  let part=new Uint8Array(),offset=0,total=0;
  async function read(length){
    const buffer=new Uint8Array(length);
    for(let copied=0;copied<length;){
      if(offset===part.length){
        const next=await input.next();
        if(next.done)throw invalid();
        part=bytesOf(next.value);offset=0;
      }
      const n=Math.min(part.length-offset,length-copied);
      buffer.set(part.subarray(offset,offset+n),copied);
      offset+=n;copied+=n;total+=n;
    }
    return buffer;
  }
  const header=await read(28);
  if(!magic.every((b,i)=>header[i]===b))throw invalid();
  const cipher=await archiveCipher(call,password,header,'decrypt');
  try{
    for(;;){
      const n=new DataView((await read(4)).buffer).getUint32(0);
      if(n<16||n>partBytes+17)throw invalid();
      const sealed=await read(n);
      let frame;
      try{frame=await cipher.run(sealed);}
      catch{throw Error('Check the passphrase or choose an intact backup.');}
      if(!frame.length){if(total!==file.byteLength)throw invalid();return;}
      yield await unpackPart(frame);
    }
  }finally{await cipher.close?.();}
}

export async function readFileBackup(call,file,password='',active=()=>true){
  const stages=new Map(),reader=backupReader(stages),decoder=new TextDecoder('utf-8',{fatal:true});
  let line='',started=false,ended=false,hasRows=false,current=null;
  try{
    for await(const bytes of plaintext(call,file,password,active)){
      if(!active())throw Error('Restore preview cancelled.');
      const lines=(line+decoder.decode(bytes,{stream:true})).split('\n');
      line=lines.pop();
      if(line.length>lineLimit)throw invalid();
      for(const raw of lines){
        if(raw.length>lineLimit)throw invalid();
        if(!started){if(raw!==first&&raw!==withBooks)throw invalid();started=true;continue;}
        if(ended)throw invalid();
        if(raw===']}'){if(current)throw invalid();ended=true;continue;}
        if((raw[0]===',')!==hasRows)throw invalid();
        const row=JSON.parse(hasRows?raw.slice(1):raw);
        hasRows=true;
        if(current){
          const {info,writer}=current;
          if(typeof row!=='string'||row.length>partBytes/3*4)throw invalid();
          const part=bytesOf(row);
          if(part.length!==Math.min(partBytes,current.remaining))throw invalid();
          await writer.write(part);
          current.remaining-=part.length;
          if(!current.remaining){
            const stage=await writer.finish();
            const checked=await checkStaged({...stage,name:info.name,mime:info.mime},async(...args)=>{
              if(!active())throw Error('Restore preview cancelled.');
              return call(...args);
            });
            // Early v3 exports retained the generic type of older inline files.
            // Use the inferred type only after checking the name and staged bytes.
            if(info.mime==='application/octet-stream')info.mime=checked.mime;
            stages.set(info.id,{...checked,id:info.id,draftFile:stage.id});
            current=null;
            reader.add({kind:'attachment',value:info});
          }
        }else{
          if(!row?.value)throw invalid();
          if(row.kind==='attachment'){
            const info=row.value;
            if(!Number.isSafeInteger(info.byteLength)||info.byteLength<=0||stages.has(info.id))throw invalid();
            current={info,remaining:info.byteLength,writer:partWriter(call)};
          }else reader.add(row);
        }
      }
    }
    if(!ended||line||decoder.decode())throw invalid();
    if(!active(1))throw Error('Restore preview cancelled.');
    return reader.finish();
  }catch(error){
    if(current)await current.writer.discard();
    for(const stage of stages.values())await discard(call,stage.draftFile);
    throw error;
  }
}
