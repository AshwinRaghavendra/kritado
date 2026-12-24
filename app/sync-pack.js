// Transport format 7. SQLite still owns the dirty set, field stamps and one
// durable pending write. A pack combines logical changes without renumbering
// any writer or inferring that a missing change was deleted.
import {base64Bytes} from './backup.js';
import {bytesOf,conserveResources} from './file-parts.js';
import {syncDigest} from './sync-crypto.js';
import {RejectedAttachment} from './sync-files.js';

export const packMarker='kritado-workspace-v3.bin';
const id='[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}',seq='[1-9][0-9]{0,14}';
export const metadataName=new RegExp('^(?:s-'+id+'-'+id+'-'+seq+'[.]kpack|d-'+id+'-'+id+'-'+seq+'[.]klog)$');
export const blobName=new RegExp('^p-'+id+'-[a-f0-9]{64}[.]kblob$');
export const packedName=n=>metadataName.test(n)||blobName.test(n);
const logical=new RegExp('^k3-('+id+')-('+seq+')[.]bin$');
const digestPattern=/^[a-f0-9]{64}$/;
const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
const invalid=()=>Error('A sync group is incomplete or damaged. Check the cloud copy and retry.');
const hash=async bytes=>Array.from(await syncDigest(bytes),n=>n.toString(16).padStart(2,'0')).join('');
const maxText=3*1024*1024,maxBlob=4194304-3;
const big=()=>Object.assign(Error('This sync group needs splitting.'),{packFull:true});
const sealedChanges=Symbol('authenticated changes');

function filename(epoch,entries,snapshot){
  const match=logical.exec(entries.at(-1)[0]);
  if(!match)throw invalid();
  return (snapshot?'s-':'d-')+epoch+'-'+match[1]+'-'+match[2]+(snapshot?'.kpack':'.klog');
}
async function encode(cipher,name,group){
  const raw=encoder.encode(JSON.stringify(group));
  if(raw.length>maxText||group.entries.length>256||group.blobs.length>4096)throw big();
  let payload=group;
  if(raw.length>1536&&typeof CompressionStream==='function'&&typeof DecompressionStream==='function'){
    const stream=new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'));
    const compressed=new Uint8Array(await new Response(stream).arrayBuffer());
    if(compressed.length*1.4<raw.length)payload={deflate:base64Bytes(compressed)};
  }
  if(encoder.encode(JSON.stringify(payload)).length>1230000)throw big();
  return {name,body:await cipher.seal(name,payload)};
}
async function decode(cipher,name,body,epoch){
  if(typeof body!=='string'||body.length>1700000||!metadataName.test(name)||name.slice(2,38)!==epoch)throw invalid();
  let group=await cipher.open(name,body);
  if(typeof group?.deflate==='string'){
    if(typeof DecompressionStream!=='function')throw Error('Update the system web viewer to open compressed sync data.');
    const raw=bytesOf(group.deflate);
    const reader=new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
    const output=[];let size=0;
    for(;;){
      const {value,done}=await reader.read();if(done)break;
      if((size+=value.length)>maxText){await reader.cancel();throw invalid();}
      output.push(value);
    }
    group=JSON.parse(decoder.decode(await new Blob(output).arrayBuffer()));
  }
  if(!Array.isArray(group?.entries)||!group.entries.length||group.entries.length>256||
    !Array.isArray(group.blobs)||group.blobs.length>4096)throw invalid();
  let last=0;
  for(const entry of group.entries){
    if(!Array.isArray(entry)||entry.length!==2||!Array.isArray(entry[1]))throw invalid();
    const m=logical.exec(entry[0]);
    if(!m||m[1]!==name.slice(39,75)||Number(m[2])<=last)throw invalid();
    last=Number(m[2]);
  }
  if(name!==filename(epoch,group.entries,name.startsWith('s-')))throw invalid();
  for(const pair of group.blobs){
    if(!Array.isArray(pair)||pair.length!==2||!digestPattern.test(pair[0])||
        !Array.isArray(pair[1])||!pair[1].length||pair[1].length>256||
        pair[1].some(key=>typeof key!=='string'||!digestPattern.test(key)))throw invalid();
  }
  return group;
}

// Each member is already authenticated against its logical content name.
// The encrypted metadata binds the ordered member list to its physical file.
// File index pages and very long streams get independent, deterministic keys.
function splitBlob(text,keys){
  if(typeof text!=='string'||!text.startsWith('K4.')||text.length>5592411)throw invalid();
  const bytes=bytesOf(text.slice(3));
  if(bytes.length>maxBlob)throw invalid();
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.length);
  const members=new Map();
  let at=0;
  for(const key of keys){
    if(at+4>bytes.length)throw invalid();
    const size=view.getUint32(at);at+=4;
    const n=size&0x7fffffff;
    if(n<28||n>720000||at+n>bytes.length||members.has(key))throw invalid();
    members.set(key,(size>>>31?'K4.':'')+base64Bytes(bytes.subarray(at,at+n)));at+=n;
  }
  if(at!==bytes.length)throw invalid();
  return members;
}
// A long file already has authenticated index pages. Derive the same groups
// on both peers from each page so the change log stays bounded at any size.
// Ten full 384 KiB frames fit under 4 MiB even without compression.
const streamWidth=10;
const groupKey=async keys=>keys.length===1?keys[0]:hash(encoder.encode('Kritado group 7\n'+keys.join('\n')));
async function streamLocations(names){
  const unique=[...new Set(names)],locations=new Map();
  for(let at=0;at<unique.length;at+=streamWidth){
    const group=unique.slice(at,at+streamWidth),keys=group.map(name=>name.slice(6,-4));
    const pair=[await groupKey(keys),keys];
    for(const name of group)locations.set(name,pair);
  }
  return locations;
}
// A session owns only encrypted temporary handles. The bridge never receives
// a file path or the payload. Release handles even on a provider retry.
function diskTransfers(io,key,workspace,store){
  const handles=new Map();
  async function drop(body){
    if(body)await io('syncBlobDrop',{body}).catch(()=>{});
  }
  async function release(id){
    const transfer=handles.get(id);
    handles.delete(id);
    if(transfer)await drop(await transfer.catch(()=>null));
  }
  return {
    async upload(name,parts,keys){
      const pack=await io('syncBlobPack',{key,workspace,frames:parts.map(p=>p.frame)});
      try{
        await store.create(name,pack.body,async body=>{
          try{return await io('syncBlobRead',{key,workspace,body,keys});}
          finally{await drop(body);}
        },pack);
      }finally{await drop(pack.body);}
    },
    async stage([id,keys],frame){
      if(!handles.has(id)){
        if(handles.size>=(conserveResources()?1:4))await release(handles.keys().next().value);
        handles.set(id,store.get('p-'+workspace+'-'+id+'.kblob',null,true));
      }
      const body=await handles.get(id);
      if(!body)throw new RejectedAttachment('An attachment group is missing. Restore it and retry.');
      try{return await io('syncBlobRead',{key,workspace,body,keys,...frame});}
      catch{throw new RejectedAttachment('An attachment could not be verified or saved. Check local storage and retry.');}
    },
    async close(){await Promise.all([...handles.keys()].map(release));}
  };
}
function blobWriter(store,epoch,call,disk){
  const blobs=[],known=new Set(),pageKeys=new Set(),jobs=[];
  let frames=[],size=0,streaming=false;
  const width=conserveResources()?1:2;
  function sendBytes(name,parts,keys,size){
    const data=new Uint8Array(size),view=new DataView(data.buffer);
    let offset=0;
    for(const part of parts){
      view.setUint32(offset,part.bytes.length+(part.binary?0x80000000:0));offset+=4;
      data.set(part.bytes,offset);offset+=part.bytes.length;
    }
    const verify=async saved=>{
      const existing=splitBlob(saved,keys);
      for(const part of parts)if(!await part.verify(existing.get(part.key)))return false;
      return true;
    };
    return store.create(name,'K4.'+base64Bytes(data),verify);
  }
  async function send(){
    if(!frames.length)return;
    const parts=frames;
    const keys=parts.map(x=>x.key);
    const key=await groupKey(keys);
    const name='p-'+epoch+'-'+key+'.kblob';
    const receipt={name:'file3-'+key+'.bin',direction:'sent'};
    // A confirmed physical group is reusable across retries on this binding.
    // Rebuild its complete index even when the bytes are already in the cloud.
    if(!streaming&&keys.length>1)blobs.push([key,keys]);
    if(await call('syncChunk',receipt)){frames=[];size=0;return;}
    const upload=parts[0].frame?disk.upload(name,parts,keys):sendBytes(name,parts,keys,size);
    jobs.push(upload
      .then(()=>call('syncChunk',{...receipt,body:'sent'})).then(()=>null,e=>e));
    frames=[];size=0;
    if(jobs.length>=width){const error=await jobs.shift();if(error)throw error;}
  }
  return {
    blobs,
    // End a native transaction near a physical boundary so the next page
    // does not force a second, nearly empty file.
    get nearFull(){return size>=maxBlob*0.9;},
    async add(name,body,verify,mode){
      const stream=mode==='stream';
      if(stream!==streaming){
        await send();
        pageKeys.clear();
        streaming=stream;
      }
      const key=name.slice(6,-4),seen=streaming?pageKeys:known;
      if(seen.has(key))return;
      const frame=typeof body==='object'?body:null;
      const binary=!frame&&body.startsWith('K4.'),bytes=frame?null:bytesOf(binary?body.slice(3):body);
      // Raw frame, codec byte, nonce, tag and length. Compression can only shrink it.
      const cost=frame?frame.length+33:bytes.length+4;
      if(size+cost>maxBlob||frames.length===256||frames.length&&!!frames[0].frame!==!!frame){
        if(streaming)throw invalid();
        await send();
      }
      if(mode!=='index')seen.add(key);
      frames.push({key,binary,bytes,verify,frame});size+=cost;
      if(mode==='index'||streaming&&frames.length===streamWidth)await send();
    },
    flush:send,
    async drain(){
      const error=(await Promise.all(jobs)).find(Boolean);if(error)throw error;
    }
  };
}

// An untrusted provider can supply strings only. The internal symbol avoids
// decrypting and re-encrypting every logical change on the way to the merger.
export function packedSession(session,io,key,authenticated){
  const {drive:store,cipher,workspace:epoch}=session;
  const disk=io&&diskTransfers(io,key,epoch,store);
  let current,locations=new Map(),cache=new Map();
  const completed=new Set(),processing=new Set();
  const belongs=n=>metadataName.test(n)&&n.slice(2,38)===epoch;
  const load=async n=>decode(cipher,n,await store.get(n),epoch);
  // First-link review and the ordered pull read the same immutable objects.
  // Keep only bounded ciphertext for one run. Compaction always rereads storage.
  const replay=new Map();
  let room=4*1024*1024;
  function retain(name,body){
    if(typeof body==='string'&&body.length<=room&&replay.size<512&&!replay.has(name)){
      replay.set(name,body);room-=body.length;
    }
  }
  if(authenticated)retain(authenticated.name,authenticated.body);
  const clearReplay=()=>{replay.clear();room=4*1024*1024;};
  const forget=()=>{processing.clear();completed.clear();clearReplay();store.retryListing?.();};
  const drive={
    packed:true,streamLocations,service:store.service,parallel:conserveResources()?1:4,
    bind:workspace=>store.bind?.(workspace),
    begin:actor=>store.begin?.(actor),
    retryListing:forget,parts:call=>blobWriter(store,epoch,call,disk),
    stageFrame:disk&&((name,group,frame)=>{
      const digest=name.slice(6,-4);
      return disk.stage(group||locations.get(digest)||[digest,[digest]],{...frame,digest});
    }),
    async prepare(entries,blobs,snapshot){
      return encode(cipher,filename(epoch,entries,snapshot),{entries,blobs});
    },
    async publish({name,body}){
      if(!belongs(name))throw invalid();
      const group=await decode(cipher,name,body,epoch);
      await store.create(name,body,async saved=>JSON.stringify(await decode(cipher,name,saved,epoch))===JSON.stringify(group));
      processing.add(name);
      return group.entries.map(([key])=>key);
    },
    async get(name,group){
      if(logical.test(name))return current?.get(name)??null;
      const key=name.slice(6,-4);
      if(!digestPattern.test(key))throw invalid();
      const [id,keys]=group||locations.get(key)||[key,[key]];
      if(!cache.has(id)){
        const pending=store.get('p-'+epoch+'-'+id+'.kblob').then(text=>{
          if(text===null)return new Map();
          try{return splitBlob(text,keys);}
          catch{throw new RejectedAttachment('An attachment group failed verification.');}
        });
        cache.set(id,pending);
        if(cache.size>drive.parallel)cache.delete(cache.keys().next().value);
      }
      return (await cache.get(id)).get(key)??null;
    },
    async *pages(incremental=false){
      // Provider tokens may advance only after the entire yielded page applies.
      for await(const objects of store.pages(incremental)){
        for(const n of objects){
          if(!belongs(n)||incremental&&(completed.has(n)||processing.has(n)))continue;
          const body=replay.get(n)??await store.get(n);
          // A concurrent compaction can replace a listed delta with a
          // snapshot. Request the merger's one complete rescan on a miss.
          if(body===null){yield null;continue;}
          const group=await decode(cipher,n,body,epoch);
          if(incremental)replay.delete(n);else retain(n,body);
          current=new Map();locations=new Map();
          for(const pair of group.blobs)for(const key of pair[1])locations.set(key,pair);
          const files=[],text=[],linked=[];
          for(const [key,changes] of group.entries){
            current.set(key,{[sealedChanges]:changes});
            if(changes[0]?.key?.startsWith('attachment/'))files.push(key);
            else{
              text.push(key);
              if(changes.some(c=>c?.links?.length||c?.fields?.history?.some?.(v=>v?.attachments?.length)))linked.push(key);
            }
          }
          // Preserve each logical clock. First render text with pending links,
          // then replay only dependent changes after the bytes are verified.
          const pages=function*(names){for(let i=0;i<names.length;i+=200)yield names.slice(i,i+200);};
          if(incremental){
            drive.textFirst=files.length>0;
            yield* pages(text);
            drive.textFirst=false;
            yield* pages(files);
            if(files.length)yield* pages(linked);
          }else{
            yield* pages(files);
            yield* pages(text);
          }
          current=null;
          if(incremental)processing.add(n);
        }
      }
    },
    async finish(ok){
      if(ok){
        for(const name of processing)completed.add(name);
        processing.clear();
        if(completed.size>4096)completed.clear();
      }else{
        // Preserve the last committed feed cursor on an ordinary failure.
        // Only an explicit repair scan invalidates a provider checkpoint.
        processing.clear();
      }
      current=null;locations.clear();cache.clear();clearReplay();drive.textFirst=false;
      await disk?.close();
      await store.finish?.(ok);
    },
    async compact(actor,canApply,manual){
      if(!store.removeBatch)return {checked:0,removed:0};
      const rows=[],snapshots=new Set();
      for await(const page of store.pages(false,true)){
        for(const x of page){
          if(!belongs(x.name)||x.name.slice(39,75)!==actor)continue;
          if(x.name.startsWith('d-'))rows.push(x);
          else snapshots.add(x.name);
        }
      }
      if(rows.length<(manual?2:32)||!canApply())return {checked:0,removed:0};
      const seq=row=>Number(row.name.slice(76,-5));
      rows.sort((a,b)=>seq(a)-seq(b));
      let saved,start=0,checked=0,removed=0;
      let entries=[],blobs=[];
      for(const row of rows.slice(0,32)){
        if(!canApply())return {checked,removed};
        const g=await load(row.name);
        if(checked>start){
          try{saved=await drive.prepare(entries.concat(g.entries),blobs.concat(g.blobs),true);}
          catch(e){
            if(!e.packFull)throw e;
            if(checked-start>=2)break;
            // The previous singleton cannot fit beside this delta. Keep it
            // intact and try the current row with the next one instead.
            start=checked;entries=[];blobs=[];
          }
        }
        entries.push(...g.entries);blobs.push(...g.blobs);checked++;
      }
      if(checked-start<2||!canApply())return {checked,removed};
      // After a partial retirement the original snapshot can cover a
      // superset of the remaining deltas. Verify each receipt and index.
      if(!snapshots.has(saved.name))await drive.publish(saved);
      const verified=await load(saved.name);
      const covers=(kept,required)=>{
        const index=new Set(kept.map(value=>JSON.stringify(value)));
        return required.every(value=>index.has(JSON.stringify(value)));
      };
      if(!covers(verified.entries,entries)||!covers(verified.blobs,blobs))throw invalid();
      // Only retire exact covered versions. Never infer coverage from age or
      // a high clock. A racing write from any device remains independent.
      for(const row of rows.slice(start,checked)){
        if(!canApply())break;
        if(await store.removeBatch(row.name,row.etag))removed++;
      }
      return {checked,removed,hasMore:removed>0&&rows.length-removed>=2};
    }
  };
  return {...session,drive,cipher:{...cipher,open(name,value){
    if(value?.[sealedChanges])return structuredClone(value[sealedChanges]);
    return cipher.open(name,value);
  }}};
}
