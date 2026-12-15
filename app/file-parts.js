import {base64Bytes} from './backup.js';

// The native stage, cloud transfer and portable backup use the same frame size.
// A complete frame is divisible by three, so it never introduces base64 padding.
export const partBytes=384*1024;
export const partChars=partBytes/3*4;
export const conserveResources=()=>Boolean(globalThis.navigator?.connection?.saveData||
  globalThis.navigator?.deviceMemory<=2||globalThis.navigator?.hardwareConcurrency<=2);
export const isStream=file=>Number.isSafeInteger(file?.byteLength)&&file.byteLength>0&&!file.content;

export function bytesOf(text){
  if(typeof text!=='string'||!text.length||text.length%4||!/^[A-Za-z0-9+/]+={0,2}$/.test(text)||
    btoa(atob(text.slice(-4)))!==text.slice(-4))throw Error('Invalid file encoding.');
  if(Uint8Array.fromBase64)return Uint8Array.fromBase64(text);
  const raw=atob(text),result=new Uint8Array(raw.length);
  for(let i=0;i<raw.length;i++)result[i]=raw.charCodeAt(i);
  return result;
}

export async function readPart(call,file,index,draft=false){
  if(!isStream(file))return file.content.slice(index*partChars,(index+1)*partChars);
  const size=Math.min(partBytes,file.byteLength-index*partBytes);
  const text=await call('filePart',{id:file.draftFile||file.id,index,draft});
  if(size<=0||typeof text!=='string'||text.length!==4*Math.ceil(size/3)||
    text.length/4*3-(text.endsWith('==')?2:Number(text.endsWith('=')))!==size)
    throw Error('File changed or incomplete. Please try again.');
  return text;
}

export async function* originals(call,file,draft=false){
  const count=Math.ceil(isStream(file)?file.byteLength/partBytes:file.content.length/partChars);
  for(let i=0;i<count;i++)yield await readPart(call,file,i,draft);
}

// Keep one partial frame. Await every write so a slow device cannot grow the queue.
export function partWriter(call,id=crypto.randomUUID(),send){
  const buffer=new Uint8Array(partBytes);
  let used=0,index=0,finished=false;
  async function flush(){
    if(send)await send(buffer.subarray(0,used),index);
    else await call('stagePart',{id,index,content:base64Bytes(buffer.subarray(0,used))});
    index++;used=0;
  }
  return {
    id,
    async write(bytes){
      if(finished)throw Error('The file has already been closed.');
      for(let at=0;at<bytes.length;){
        const length=Math.min(buffer.length-used,bytes.length-at);
        buffer.set(bytes.subarray(at,at+length),used);used+=length;at+=length;
        if(used===buffer.length)await flush();
      }
    },
    async finish(){
      const byteLength=index*partBytes+used;
      if(!byteLength||finished)throw Error('No file data was received.');
      if(used)await flush();
      finished=true;
      return {id,staged:true,byteLength};
    },
    discard:()=>call('draftFileRemove',{id}).catch(()=>{})
  };
}

// Only compress individual frames, never an entire library or encrypted output.
// The leading codec byte is authenticated along with the payload.
export async function packPart(bytes,policy={}){
  if(!bytes.length||bytes.length>partBytes)throw Error('Invalid file frame.');
  let payload=bytes;
  if(!policy.skip&&bytes.length>=4096&&typeof CompressionStream==='function'&&typeof DecompressionStream==='function'){
    const gzip=new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
    const packed=new Uint8Array(await new Response(gzip).arrayBuffer());
    if(packed.length+1<=bytes.length*.9)payload=packed;
    else if(policy.media)policy.skip=true;
  }
  const out=new Uint8Array(payload.length+1);
  out[0]=Number(payload!==bytes);out.set(payload,1);
  return out;
}

export async function unpackPart(frame,expected=partBytes){
  if(!frame.length||frame.length>partBytes+1||expected<1||expected>partBytes)throw Error('Invalid file frame.');
  if(frame[0]===0&&frame.length>1&&frame.length<=expected+1)return frame.subarray(1);
  if(frame[0]!==1||typeof DecompressionStream!=='function')throw Error('Unsupported attachment encoding. Update Kritado.');
  const reader=new Blob([frame.subarray(1)]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const output=new Uint8Array(expected);
  let at=0;
  for(;;){
    const {value,done}=await reader.read();
    if(done)break;
    if(at+value.length>expected){await reader.cancel();throw Error('Invalid expanded file frame.');}
    output.set(value,at);at+=value.length;
  }
  if(!at)throw Error('Empty file frame.');
  return output.subarray(0,at);
}
