import {isIOS,native} from './native.js';
import {base64Bytes} from './backup.js';
import {bytesOf,packPart,unpackPart,partBytes} from './file-parts.js';

// K4 is binary at the Drive boundary. Base64 here is only for the native JSON
// bridge. Different authenticated context prevents interpreting a legacy batch
// as a compressed part. Legacy objects continue to use the original reader.
export function withFileCipher(cipher,encrypt,decrypt){
  const open=cipher.open;
  cipher.sealPart=async(name,text,policy)=>{
    const raw=await packPart(bytesOf(text),policy);
    return 'K4.'+await encrypt(name,raw);
  };
  cipher.open=async(name,text)=>{
    if(typeof text!=='string'||!text.startsWith('K4.'))return open(name,text);
    if(!/^file3-[0-9a-f]{64}\.bin$/.test(name)||text.length>4*Math.ceil((partBytes+29)/3)+3)
      throw Error('Invalid encrypted attachment.');
    const frame=await decrypt(name,text.slice(3));
    return base64Bytes(await unpackPart(frame));
  };
  return cipher;
}

// Some WKWebView versions with a bundled custom origin expose getRandomValues
// but omit SubtleCrypto. Use CryptoKit for the same wire format on those builds.
export async function syncDigest(bytes){
  if(crypto.subtle)return new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  if(!isIOS)throw Error('Secure hashing is unavailable on this device.');
  const hash=await native('syncDigest',{bytes:base64Bytes(bytes)});
  return Uint8Array.from(atob(hash),c=>c.charCodeAt(0));
}

export function appleBatchCipher(rawKey,workspace){
  if(!isIOS)throw Error('Secure encryption is unavailable on this device.');
  return withFileCipher({
    seal(name,value){return native('syncSeal',{key:rawKey,workspace,name,text:JSON.stringify(value)});},
    async open(name,text){
      return JSON.parse(await native('syncOpen',{key:rawKey,workspace,name,text}));
    }
  },(name,raw)=>native('syncSeal',{key:rawKey,workspace,name,binary:true,text:base64Bytes(raw)}),
    async(name,text)=>bytesOf(await native('syncOpen',{key:rawKey,workspace,name,binary:true,text})));
}
