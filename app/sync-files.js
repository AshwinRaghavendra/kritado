import {MAX_FILE,readBackup} from './model.js';
import {canPreviewImage} from './phase1.js';
import {syncDigest} from './sync-crypto.js';

const chunkBytes=384*1024;
const chunkChars=chunkBytes/3*4;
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
  checkEncoding(asset.content);
  let name;
  try{name=checkFormat(asset).name;}
  catch{name='kritado-attachment.bin';}
  return {name,base64:asset.content};
}

async function nameFor(text){
  const bytes=Uint8Array.from(atob(text),c=>c.charCodeAt(0));
  const digest=await syncDigest(bytes);
  return 'file3-'+Array.from(digest,n=>n.toString(16).padStart(2,'0')).join('')+'.bin';
}
function normalize(asset){
  const value=checkedAttachment(asset);
  return readBackup(JSON.stringify({format:'kritado',version:1,records:[{kind:'attachment',value}]}),true)[0].value;
}
export async function manifestFor(asset,textOnly=false){
  let checked;
  try{
    if(textOnly&&fileType(asset.name,asset.mime)!=='text/plain')throw Error('Text-only workspace.');
    checked=normalize(asset);
  }
  catch{throw new UnsupportedLocalFile('Replace or remove the unsupported attachment '+String(asset.name).slice(0,180)+'.');}
  const {name,mime,content}=checked,parts=[];
  for(let start=0;start<content.length;start+=chunkChars){
    parts.push(await nameFor(content.slice(start,start+chunkChars)));
  }
  return {name,mime,file:{chars:content.length,parts}};
}
export async function uploadFile(id,{drive,cipher,call,onProgress,textOnly}){
  const asset=await call('asset',{id});
  if(!asset)throw Error('Attachment changed during sync. Retry.');
  const manifest=await manifestFor(asset,textOnly),{parts}=manifest.file;
  const missing=[];
  for(const name of new Set(parts)){
    if(!await call('syncChunk',{name,direction:'sent'}))missing.push(name);
  }
  async function send(filename,create){
    const index=parts.indexOf(filename);
    onProgress('Uploading '+manifest.name+' · part '+(index+1)+' of '+parts.length);
    const part=asset.content.slice(index*chunkChars,(index+1)*chunkChars);
    await create(filename,await cipher.seal(filename,part),async existing=>
      await cipher.open(filename,existing)===part);
  }
  const checkpoint=name=>call('syncChunk',{name,direction:'sent',body:'sent'});
  if(missing.length&&drive.uploadChunks){
    await drive.uploadChunks(missing,send);
    for(const name of missing)await checkpoint(name);
  }else{
    for(const name of missing){
      await send(name,drive.create.bind(drive));
      await checkpoint(name);
    }
  }
  return manifest;
}
export function checkManifest(file){
  if(!Number.isSafeInteger(file?.chars)||file.chars<=0||file.chars>Math.ceil(MAX_FILE/3)*4||file.chars%4||
    Object.keys(file).length!==2||!Array.isArray(file.parts)||file.parts.length!==Math.ceil(file.chars/chunkChars)||
    !file.parts.every(part=>typeof part==='string'&&chunkName.test(part)))throw Error('Invalid attachment manifest.');
}
export async function downloadFile(id,{name,mime,file},{drive,cipher,call,onProgress,textOnly}){
  try{mime=fileType(name,mime);checkManifest(file);}
  catch{throw new RejectedAttachment('The attachment metadata is invalid.');}
  if(textOnly&&mime!=='text/plain')throw new RejectedAttachment('A media attachment was refused by this text-only workspace.');
  const pieces=[];
  for(const filename of file.parts){
    onProgress('Downloading '+name+' · part '+(pieces.length+1)+' of '+file.parts.length);
    const cached=await call('syncChunk',{name:filename,direction:'received'});
    const expected=Math.min(chunkChars,file.chars-pieces.length*chunkChars);
    async function verify(sealed){
      if(sealed===null)throw new RejectedAttachment('An attachment chunk is missing from cloud storage. Restore it and retry.');
      try{
        const part=await cipher.open(filename,sealed);
        if(typeof part==='string'&&part.length===expected&&await nameFor(part)===filename)return part;
      }catch{/* Report a verification failure without exposing file contents. */}
      throw new RejectedAttachment('An attachment failed verification.');
    }
    let part;
    if(cached){
      try{part=await verify(cached);}catch{/* Retry a damaged local checkpoint from cloud storage. */}
    }
    if(part===undefined){
      const sealed=await drive.get(filename);
      part=await verify(sealed);
      await call('syncChunk',{name:filename,direction:'received',body:sealed});
    }
    pieces.push(part);
  }
  try{return normalize({id,name,mime,content:pieces.join('')});}
  catch{throw new RejectedAttachment('The attachment content does not match its format.');}
}
