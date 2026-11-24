import {MAX_FILE,readBackup} from './model.js';

const chunkBytes=384*1024;
const chunkChars=chunkBytes/3*4;
export const chunkName=/^file3-[0-9a-f]{64}[.]bin$/;

async function nameFor(text){
  const bytes=Uint8Array.from(atob(text),c=>c.charCodeAt(0));
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  return 'file3-'+Array.from(digest,n=>n.toString(16).padStart(2,'0')).join('')+'.bin';
}
function normalize(asset){
  return readBackup(JSON.stringify({format:'kritado',version:1,records:[{kind:'attachment',value:asset}]}),true)[0].value;
}
export async function uploadFile(id,{drive,cipher,call,onProgress}){
  const asset=await call('asset',{id});
  if(!asset)throw Error('Attachment changed during sync. Retry.');
  const {name,mime,content}=normalize(asset),parts=[];
  for(let start=0;start<content.length;start+=chunkChars){
    onProgress('Uploading '+name+' · part '+(parts.length+1)+' of '+Math.ceil(content.length/chunkChars));
    const part=content.slice(start,start+chunkChars),filename=await nameFor(part);
    parts.push(filename);
    if(await call('syncChunk',{name:filename,direction:'sent'}))continue;
    await drive.create(filename,await cipher.seal(filename,part),async existing=>
      await cipher.open(filename,existing)===part);
    await call('syncChunk',{name:filename,direction:'sent',body:'sent'});
  }
  return {name,mime,file:{chars:content.length,parts}};
}
export async function downloadFile(id,{name,mime,file},{drive,cipher,call,onProgress}){
  if(!Number.isSafeInteger(file?.chars)||file.chars<=0||file.chars>Math.ceil(MAX_FILE/3)*4||file.chars%4||
    !Array.isArray(file.parts)||file.parts.length!==Math.ceil(file.chars/chunkChars)||
    !file.parts.every(part=>typeof part==='string'&&chunkName.test(part)))throw Error('Invalid attachment manifest.');
  const pieces=[];
  for(const filename of file.parts){
    onProgress('Downloading '+name+' · part '+(pieces.length+1)+' of '+file.parts.length);
    const cached=await call('syncChunk',{name:filename,direction:'received'});
    const expected=Math.min(chunkChars,file.chars-pieces.length*chunkChars);
    async function verify(sealed){
      if(!sealed)throw Error('An attachment chunk is missing from OneDrive. Restore it and retry.');
      try{
        const part=await cipher.open(filename,sealed);
        if(typeof part==='string'&&part.length===expected&&await nameFor(part)===filename)return part;
      }catch{/* Report a verification failure without exposing file contents. */}
      throw Error('An attachment failed verification. Sync stopped before saving the file.');
    }
    let part;
    if(cached){
      try{part=await verify(cached);}catch{/* Retry a damaged local checkpoint from OneDrive. */}
    }
    if(part===undefined){
      const sealed=await drive.get(filename);
      part=await verify(sealed);
      await call('syncChunk',{name:filename,direction:'received',body:sealed});
    }
    pieces.push(part);
  }
  return normalize({id,name,mime,content:pieces.join('')});
}
