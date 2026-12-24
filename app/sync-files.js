import {MAX_FILE} from './model.js';
import {canPreviewImage} from './phase1.js';
import {syncDigest} from './sync-crypto.js';

import {bytesOf,partBytes,partChars,readPart,originals,isStream} from './file-parts.js';
export const chunkName=/^file3-[0-9a-f]{64}[.]bin$/;
export class UnsupportedLocalFile extends Error {}
export class RejectedAttachment extends Error {}

const allowedFiles=new Map([
  ['image/png',['png']],['image/jpeg',['jpg','jpeg']],['image/webp',['webp']],
  ['application/pdf',['pdf']],['audio/webm',['webm']],['text/plain',['txt','md','csv']]
]);

function fileType(name,mime){
  const extension=typeof name==='string'&&name.includes('.')?name.split('.').pop().toLowerCase():'';
  if(!mime||mime==='application/octet-stream'){
    mime=[...allowedFiles].find(([,extensions])=>extensions.includes(extension))?.[0];
  }else if(mime==='text/csv'||mime==='text/markdown')mime='text/plain';
  const extensions=allowedFiles.get(mime);
  if(typeof name!=='string'||!name.length||name.length>180||
    /[\\/:*?"<>|\x00-\x1f\x7f-\x9f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]|^[. ]|[. ]$/.test(name)||
    /^(?:con|prn|aux|nul|conin\$|conout\$|com[1-9]|lpt[1-9]) *(?:\.|$)/i.test(name.normalize('NFKC'))||
    !extensions?.includes(extension)){
    throw Error('Unsupported attachment name or type. Choose a PNG, JPEG, WebP, PDF, WebM or UTF-8 text file with a matching extension.');
  }
  return mime;
}

function checkEncoding(content){
  // Canonical base64 prevents alternate encodings from splitting chunk identity.
  if(typeof content!=='string'||!content.length||content.length>Math.ceil(MAX_FILE/3)*4||content.length%4||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(content)||btoa(atob(content.slice(-4)))!==content.slice(-4)||
    content.length/4*3-(content.endsWith('==')?2:Number(content.endsWith('=')))>MAX_FILE)throw Error('Invalid attachment encoding or size.');
}

function checkFormat(asset){
  const {name,content}=asset;
  const mime=fileType(name,asset.mime);
  const checked=mime===asset.mime?asset:{...asset,mime};
  if(mime.startsWith('image/')&&canPreviewImage(mime,content))return checked;
  const head=atob(content.slice(0,256));
  if(mime==='application/pdf'&&/^%PDF-(?:1\.\d|2\.0)/.test(head)&&atob(content.slice(-2048)).includes('%%EOF'))return checked;
  if(mime==='audio/webm'&&head.startsWith('\x1a\x45\xdf\xa3')&&head.includes('webm'))return checked;
  if(mime==='text/plain'){
    const bytes=atob(content),raw=new Uint8Array(bytes.length);
    for(let i=0;i<bytes.length;i++)raw[i]=bytes.charCodeAt(i);
    const text=new TextDecoder('utf-8',{fatal:true}).decode(raw);
    if(!/[\x00-\x08\x0b\x0e-\x1f\x7f]/.test(text))return checked;
  }
  throw Error('Attachment contents do not match the supported format for '+name+'.');
}

export function checkedAttachment(asset){
  checkEncoding(asset.content);
  return checkFormat(asset);
}

export function attachmentExport(asset){
  if(isStream(asset)){
    fileType(asset.name,asset.mime);
    return {name:asset.name,assetId:asset.id};
  }
  checkEncoding(asset.content);
  let name;
  try{name=checkFormat(asset).name;}
  catch{name='kritado-attachment.bin';}
  return {name,base64:asset.content};
}

// Validate the original before accepting an opaque native stage. Text needs
// a streaming decoder because UTF-8 code points can straddle frame boundaries.
export async function checkStaged(file,call){
  if(!isStream(file))throw Error('Invalid attachment length.');
  const mime=fileType(file.name,file.mime);
  if(mime==='text/plain'){
    const decoder=new TextDecoder('utf-8',{fatal:true});
    for await(const part of originals(call,file,true)){
      if(/[\x00-\x08\x0b\x0e-\x1f\x7f]/.test(decoder.decode(bytesOf(part),{stream:true})))
        throw Error('Choose a UTF-8 text file.');
    }
    decoder.decode();
  }else{
    const first=await readPart(call,file,0,true);
    if(mime==='application/pdf'){
      const end=Math.ceil(file.byteLength/partBytes)-1;
      let tail=atob(end?await readPart(call,file,end,true):first);
      if(end&&tail.length<1536)tail=atob(await readPart(call,file,end-1,true)).slice(-1536)+tail;
      if(!/^%PDF-(?:1\.\d|2\.0)/.test(atob(first.slice(0,256)))||!tail.slice(-1536).includes('%%EOF'))
        throw Error('Invalid PDF file.');
    }else checkFormat({...file,mime,content:first});
  }
  return {id:file.id,name:file.name,mime,byteLength:file.byteLength};
}

export async function stageAttachment(asset,call,photo=false){
  try{
    const file=asset.staged?await checkStaged(asset,call):checkedAttachment(asset);
    if(photo&&!file.mime.startsWith('image/'))throw Error('Choose a PNG, JPEG, or WebP photo.');
    if(asset.staged)return file;
    await call('draftFilePut',{id:file.id,content:file.content});
    return {id:file.id,name:file.name,mime:file.mime};
  }catch(error){
    if(asset.staged)await call('draftFileRemove',{id:asset.id}).catch(()=>{});
    throw error;
  }
}

async function nameFor(bytes){
  const digest=await syncDigest(bytes);
  return 'file3-'+Array.from(digest,n=>n.toString(16).padStart(2,'0')).join('')+'.bin';
}
const pageSize=256;
const pageName=page=>nameFor(new TextEncoder().encode('Kritado file index\n'+JSON.stringify(page)));
const validParts=parts=>Array.isArray(parts)&&parts.every(part=>typeof part==='string'&&chunkName.test(part));

// A short file has the original manifest. For longer ones walk backwards in
// pages when sending so receivers can follow the hashes in normal read order.
export async function manifestFor(asset,textOnly=false,call,send,nativeFrames=false){
  let mime;
  try{
    mime=isStream(asset)?fileType(asset.name,asset.mime):checkedAttachment(asset).mime;
    if(textOnly&&mime!=='text/plain')throw Error();
  }catch{throw new UnsupportedLocalFile('Replace or remove the unsupported attachment '+String(asset.name).slice(0,180)+'.');}
  const chars=isStream(asset)?Math.ceil(asset.byteLength/3)*4:asset.content.length;
  const count=Math.ceil(chars/partChars);
  let next='',processed=0;
  for(let page=Math.floor((count-1)/pageSize);page>=0;page--){
    const parts=[],end=Math.min((page+1)*pageSize,count);
    for(let index=page*pageSize;index<end;index++){
      let name,frame,content;
      if(nativeFrames){
        const info=await call('syncFileInfo',{id:asset.id,index,draft:false});
        name='file3-'+info?.digest+'.bin';
        if(!chunkName.test(name)||info.length!==Math.min(partBytes,asset.byteLength-index*partBytes))
          throw Error('The saved file changed. Retry the sync.');
        frame={id:asset.id,index,digest:info.digest,length:info.length};
      }else{
        content=await readPart(call,asset,index);
        name=await nameFor(bytesOf(content));
      }
      parts.push(name);processed++;
      if(send)await send(name,{frame,content,index:processed},count,mime);
    }
    if(count<=pageSize)return {name:asset.name,mime,file:{chars,parts}};
    const index={parts,next};
    next=await pageName(index);
    if(send)await send(next,{page:index},count,mime);
  }
  return {name:asset.name,mime,file:{chars,root:next}};
}

// Retain just this frame for the conflict check, never its source asset.
function matchesPart(cipher,name,page,content){
  return async existing=>{
    const other=await cipher.open(name,existing);
    return page?JSON.stringify(page)===JSON.stringify(other):other===content;
  };
}

export async function uploadFile(id,{drive,cipher,call,onProgress=()=>{},textOnly,parts}){
  const nativeFrames=Boolean(drive.stageFrame&&parts);
  const asset=await call('asset',{id,stream:nativeFrames});
  if(!asset)throw Error('Attachment changed during sync. Retry.');
  const policy={};
  let last=0;
  return manifestFor(asset,textOnly,call,async(name,{frame,page,content,index},count,mime)=>{
    if(!parts&&await call('syncChunk',{name,direction:'sent'}))return;
    if(index&&(index===count||Date.now()-last>=250)){
      onProgress('Uploading '+asset.name+' · part '+index+' of '+count);last=Date.now();
    }
    const mode=count>pageSize?(page?'index':'stream'):undefined;
    if(frame)return parts.add(name,frame,null,mode);
    policy.media=/^(image|audio)\//.test(mime);
    const body=page?await cipher.seal(name,page):cipher.sealPart?
      await cipher.sealPart(name,content,policy):await cipher.seal(name,content);
    const verify=matchesPart(cipher,name,page,content);
    if(parts)return parts.add(name,body,verify,mode);
    await drive.create(name,body,verify);
    await call('syncChunk',{name,direction:'sent',body:'sent'});
  },nativeFrames);
}

export function checkManifest(file){
  const count=Math.ceil(file?.chars/partChars);
  if(!Number.isSafeInteger(file?.chars)||file.chars<=0||file.chars%4||Object.keys(file).length!==2||
    !(count<=pageSize?validParts(file.parts)&&file.parts.length===count:typeof file.root==='string'&&chunkName.test(file.root)))
    throw Error('Invalid attachment manifest.');
}
async function* partNames(file,drive,cipher){
  if(file.parts){for(const name of file.parts)yield [name];return;}
  let next=file.root;
  for(let remaining=Math.ceil(file.chars/partChars);remaining>0;remaining-=pageSize){
    const sealed=await drive.get(next);
    try{
      const page=await cipher.open(next,sealed);
      if(!validParts(page.parts)||page.parts.length!==Math.min(remaining,pageSize)||
          !(remaining>pageSize?typeof page.next==='string'&&chunkName.test(page.next):page.next==='')||
          await pageName(page)!==next)throw Error();
      next=page.next;
      const groups=await drive.streamLocations?.(page.parts);
      for(const name of page.parts)yield [name,groups?.get(name)];
    }catch{throw new RejectedAttachment('An attachment index failed verification.');}
  }
}

// Get a head start on one frame. A later failure must not prevent the first
// frame from being verified and checkpointed by the ordered downloader.
export async function prefetchPart({name,mime,file},{call,drive}){
  try{fileType(name,mime);}catch{return;}
  const key=file.parts[0];
  if(!await call('syncChunk',{name:key,direction:'received'}))return {key,sealed:await drive.get(key)};
}

export async function downloadFile(id,{name,mime,file},{drive,cipher,call,onProgress=()=>{},textOnly,prefetched},received=[]){
  try{mime=fileType(name,mime);checkManifest(file);}
  catch{throw new RejectedAttachment('The attachment metadata is invalid.');}
  if(textOnly&&mime!=='text/plain')throw new RejectedAttachment('A media attachment was refused by this text-only workspace.');
  const pieces=[],count=Math.ceil(file.chars/partChars);
  // A final base64 quartet can straddle the inline byte threshold. Stage that
  // quartet's entire file so every staged download has a resumable receipt.
  let stage=drive.stageFrame||file.chars>=Math.ceil(MAX_FILE/3)*4?crypto.randomUUID():null;
  let index=0,byteLength=0,last=0,resuming=false;
  // A single encrypted receipt points at the protected partial file. The old
  // 16-part retry cache is sufficient for inline files. Never cache two copies
  // of large originals. Recheck local hashes before skipping network reads.
  const resume=stage?{direction:'received',name:await pageName({id,file})}:null;
  if(resume){
    const previous=await call('syncChunk',resume);
    if(previous)try{
      const {partial}=await cipher.open(resume.name,previous);
      if(/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(partial)){
        stage=partial;resuming=true;
      }
    }catch{/* A stale receipt cannot authenticate against a new workspace. */}
    if(!resuming)await call('syncChunk',{...resume,body:await cipher.seal(resume.name,{partial:stage})});
  }
  try{
    for await(const [filename,group] of partNames(file,drive,cipher)){
      if(index===count-1||Date.now()-last>=250){
        onProgress('Downloading '+name+' · part '+(index+1)+' of '+count);last=Date.now();
      }
      const expected=Math.min(partChars,file.chars-index*partChars);
      if(drive.stageFrame){
        const length=expected/4*3;
        let local;
        if(resuming)try{local=await call('syncFileInfo',{id:stage,index,draft:true});}
        catch{throw new RejectedAttachment('An incomplete download could not be verified. Retry the sync.');}
        if(local&&'file3-'+local.digest+'.bin'!==filename)
          throw new RejectedAttachment('An incomplete download needs to be retried.');
        if(!local){
          resuming=false;
          local=await drive.stageFrame(filename,group,{id:stage,index,length});
        }
        if(!Number.isSafeInteger(local?.length)||local.length>length||local.length<length-2||
            index<count-1&&local.length!==partBytes)throw new RejectedAttachment('A file frame has an incorrect size.');
        byteLength+=local.length;index++;continue;
      }
      if(resuming){
        const local=await call('filePart',{id:stage,index,draft:true}).catch(()=>null);
        if(local){
          const raw=bytesOf(local);
          if(local.length!==expected||index<count-1&&raw.length!==partBytes||await nameFor(raw)!==filename)
            throw new RejectedAttachment('An incomplete download needs to be retried.');
          byteLength+=raw.length;index++;continue;
        }
        resuming=false;
      }
      const cached=!stage&&await call('syncChunk',{name:filename,direction:'received'});
      async function verify(sealed){
        if(sealed===null)throw new RejectedAttachment('An attachment chunk is missing from cloud storage. Restore it and retry.');
        try{
          const part=await cipher.open(filename,sealed);
          if(typeof part!=='string'||part.length!==expected)throw Error();
          const raw=bytesOf(part);
          if((index===count-1||raw.length===partBytes)&&await nameFor(raw)===filename)return part;
        }catch{/* Reject without exposing the envelope. */}
        throw new RejectedAttachment('An attachment failed verification.');
      }
      let part;
      if(cached){
        try{part=await verify(cached);}catch{/* Retry a damaged local checkpoint from cloud storage. */}
      }
      if(part===undefined){
        const sealed=prefetched?.key===filename?prefetched.sealed:await drive.get(filename,group);
        part=await verify(sealed);
        if(!stage)await call('syncChunk',{name:filename,direction:'received',body:sealed});
      }
      byteLength+=part.length/4*3-(part.endsWith('==')?2:Number(part.endsWith('=')));
      if(stage)await call('stagePart',{id:stage,index,content:part});
      else pieces.push(part);
      index++;
    }
    try{
      if(!stage){
        const saved=checkedAttachment({id,name,mime,content:pieces.join('')});
        received.push(...(file.parts?.slice(-14)||[]));
        return saved;
      }
      const info={id:stage,name,mime,byteLength};
      if(drive.stageFrame&&await call('syncFileCheck',info)!==true)throw new Error();
      const saved=drive.stageFrame?info:await checkStaged(info,call);
      // All hosts clear these receipts in the same transaction that promotes
      // the staged file. An editor pause or a rollback must leave both intact.
      received.push(resume.name);
      return {...saved,id,draftFile:stage};
    }catch{throw new RejectedAttachment('The attachment content does not match its format.');}
  }catch(error){
    if(stage&&(!index||error instanceof RejectedAttachment)){
      await call('syncChunk',{...resume,body:''}).catch(()=>{});
      await call('draftFileRemove',{id:stage}).catch(()=>{});
    }
    throw error;
  }
}
