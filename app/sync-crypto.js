import {isIOS,native} from './native.js';
import {base64Bytes} from './backup.js';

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
  return {
    seal(name,value){return native('syncSeal',{key:rawKey,workspace,name,text:JSON.stringify(value)});},
    async open(name,text){
      return JSON.parse(await native('syncOpen',{key:rawKey,workspace,name,text}));
    }
  };
}
