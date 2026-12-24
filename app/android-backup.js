import {base64Bytes} from './backup.js';

const pageSize=384*1024;

async function withTransfer(call,purpose,work){
  const token=await call('backupBegin',{purpose});
  try{return await work(token);}
  // A cleanup failure must not turn an already committed restore into a failed save.
  finally{try{await call('backupEnd',{token});}catch{/* Cleanup cannot undo a completed transfer. */}}
}

export async function androidSnapshot(call,metadataOnly=false){
  const snapshot=await call('backupSnapshot',{metadataOnly});
  if(metadataOnly&&Array.isArray(snapshot))return snapshot;
  const {token,count}=snapshot;
  const rows=[];
  try{
    while(rows.length<count){
      const batch=await call('backupRows',{token});
      if(!batch.length||rows.length+batch.length>count)throw Error('Incomplete workspace snapshot.');
      rows.push(...batch);
    }
    return rows;
  }finally{await call('backupEnd',{token});}
}

export function androidRestore(call,data){
  return withTransfer(call,'restore',async token=>{
    let rows=[],size=0;
    for(const row of data.upsert){
      const length=row.value.content?.length||JSON.stringify(row).length;
      if(rows.length&&(size+length>pageSize||rows.length>=250)){
        await call('backupAppendRows',{token,rows});rows=[];size=0;
      }
      rows.push(row);size+=length;
    }
    if(rows.length)await call('backupAppendRows',{token,rows});
    return call('commit',{...data,upsert:[],restoreToken:token,restoreCount:data.upsert.length});
  });
}

export function androidExport(call,data){
  const binary=typeof data.base64==='string',source=binary?data.base64:data.text;
  if(typeof source!=='string'||source.length<=pageSize)return call('export',data);
  return sendDocument(call,source,binary,token=>call('export',{name:data.name,binary,documentToken:token}));
}
function sendDocument(call,source,binary,finish){
  return withTransfer(call,'document',async token=>{
    for(let start=0;start<source.length;){
      let end=Math.min(source.length,start+(binary?pageSize:pageSize/4));
      if(!binary&&end<source.length&&/[\uD800-\uDBFF]/.test(source[end-1]))end--;
      const part=source.slice(start,end);
      const chunk=binary?part:base64Bytes(new TextEncoder().encode(part));
      await call('backupAppendBytes',{token,chunk});start=end;
    }
    return finish(token);
  });
}

export async function androidPickBackup(call,data){
  const file=await call('pick',data);
  if(!file?.documentToken)return file;
  return {name:file.name,mime:file.mime,content:await readDocument(call,file,false)};
}

export async function androidRecovery(call,data){
  if(data.action==='save'&&!data.assetId)return sendDocument(call,data.text,false,token=>call('recovery',{action:'save',documentToken:token}));
  const result=await call('recovery',data);
  return data.action==='read'&&!result?.staged?readDocument(call,result,true):result;
}
async function readDocument(call,file,text){
  const token=file.documentToken,parts=[];
  const decoder=text?new TextDecoder('utf-8',{fatal:true}):null;
  try{
    let length=0;
    while(length<file.size){
      const chunk=await call('backupReadBytes',{token});
      if(!chunk)throw Error('The file ended before the backup was complete.');
      if(decoder){
        const bytes=typeof Uint8Array.fromBase64==='function'?Uint8Array.fromBase64(chunk):Uint8Array.from(atob(chunk),c=>c.charCodeAt(0));
        parts.push(decoder.decode(bytes,{stream:true}));
      }else parts.push(chunk);
      length+=chunk.length/4*3-(chunk.endsWith('==')?2:Number(chunk.endsWith('=')));
    }
    if(length!==file.size)throw Error('The backup size changed.');
    if(decoder)parts.push(decoder.decode());
    return parts.join('');
  }finally{await call('backupEnd',{token});}
}
