import {MAX_BACKUP} from './model.js';

// Version 1: 8-byte magic/version, 16-byte salt, 12-byte IV, AES-GCM ciphertext and 16-byte tag.
const magic = Uint8Array.of(75,82,73,84,65,68,79,1);
const headerSize = 36;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8',{fatal:true});

export function protectedBackup(bytes) {
  return magic.subarray(0,7).every((value,index)=>bytes[index]===value);
}
async function backupKey(password,salt) {
  const material=await crypto.subtle.importKey('raw',encoder.encode(password),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:600000},material,
    {name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
export async function protectBackup(text,password) {
  if(password.length<12)throw new Error('Use a passphrase with at least 12 characters.');
  const bytes=encoder.encode(text);
  if(bytes.length+headerSize+16>MAX_BACKUP)throw new Error('This workspace exceeds the protected backup size limit.');
  const header=new Uint8Array(headerSize);
  header.set(magic);
  crypto.getRandomValues(header.subarray(8));
  const key=await backupKey(password,header.subarray(8,24));
  const sealed=await crypto.subtle.encrypt({name:'AES-GCM',iv:header.subarray(24),additionalData:header},key,bytes);
  const output=new Uint8Array(headerSize+sealed.byteLength);
  output.set(header);output.set(new Uint8Array(sealed),headerSize);
  return output;
}
export async function unlockBackup(bytes,password) {
  if(!protectedBackup(bytes)||bytes[7]!==1)throw new Error('Unsupported protected backup version.');
  if(bytes.length<headerSize+16||bytes.length>MAX_BACKUP)throw new Error('Invalid protected backup size.');
  const header=bytes.subarray(0,headerSize),key=await backupKey(password,header.subarray(8,24));
  try {
    const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:header.subarray(24),additionalData:header},key,bytes.subarray(headerSize));
    return decoder.decode(raw);
  } catch { throw new Error('Could not unlock this backup. Check the passphrase and file.'); }
}
export function base64Bytes(bytes){
  if(typeof bytes.toBase64==='function')return bytes.toBase64();
  const parts=[];
  // Multiples of three ensure only the final chunk has base64 padding.
  for(let i=0;i<bytes.length;i+=24576)parts.push(btoa(String.fromCharCode(...bytes.subarray(i,i+24576))));
  return parts.join('');
}
