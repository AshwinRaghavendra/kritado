import {bytesOf} from './file-parts.js';
import {syncDigest} from './sync-crypto.js';

// Drive permits duplicate names. Resolve the immutable file ID before reading,
// and verify both name and content before acknowledging a retried upload.
import {packedName,blobName,packMarker} from './sync-pack.js';
const validId=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,256}$/.test(value);
const generationId=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const objectName=/^(?:kritado-workspace-v2|k[23]-[a-f0-9-]{36}-[0-9]{1,16}|file3-[0-9a-f]{64})\.bin$/;

async function confirmedBytes(saved,body,prepared){
  // The bridge carries base64, but Drive stores the three-byte K4. header
  // followed by raw ciphertext. Index pages and legacy files stay UTF-8.
  const bytes=prepared?null:body.startsWith('K4.')?bytesOf(btoa('K4.')+body.slice(3)):new TextEncoder().encode(body);
  if(saved.size!==undefined&&saved.size!==String(prepared?.size??bytes.length))
    throw Error('Google Drive returned a different file size. Sync paused.');
  if(saved.sha256Checksum===undefined)return false;
  const digest=prepared?.sha256Checksum??Array.from(await syncDigest(bytes),n=>n.toString(16).padStart(2,'0')).join('');
  if(saved.sha256Checksum!==digest)throw Error('Google Drive returned a different file checksum. Sync paused.');
  return saved.size!==undefined;
}

export function googleDrive(request,prefix='',storage=localStorage,chooseWorkspace=null){
  if(prefix&&!/^qa-[a-f0-9-]{36}-$/.test(prefix))throw Error('Invalid Google Drive test workspace.');
  let account='',generation='',cursor='',markerId='',boundMarker='',marker='kritado-workspace-v2.bin';
  let cursorKey='',nextToken='',checkedAt=-Infinity;
  const idsByName=new Map();
  const accepts=name=>marker===packMarker?name===marker||packedName(name):objectName.test(name);
  const physical=name=>prefix+(name===marker?'':generation)+name;
  function checkName(name){if(!accepts(name)||marker===packMarker&&name!==marker&&generation!=='g-'+name.slice(2,38)+'-')throw Error('Invalid Google Drive object name.');}
  async function send(op,args={}){
    const result=await request('googleDriveRequest',{op,...args});
    if(result.status===404&&(op==='read'||op==='remove'))return null;
    if(op==='remove'&&result.status===204)return true;
    if(result.status===410&&op==='changes')return null;
    if(result.status===409&&op==='create')return null;
    if(result.status<200||result.status>=300){
      const message=result.status===401?'Sign in to Google Drive again.':result.status===403?'Google Drive denied access. Check the account, permission and available storage.':'Google Drive request failed ('+result.status+').';
      const error=Error(message);
      if(result.status===429||result.status>=500)error.retryAfter=Math.max(30,Math.min(3600,Number(result.retryAfter)||30));
      throw error;
    }
    return op==='read'?result.body:JSON.parse(result.body);
  }
  async function* listing(op,args={}){
    let token=args.token||'';
    const visited=new Set();
    do{
      if(visited.has(token)||visited.size>=1000)throw Error('Google Drive listing did not finish.');
      visited.add(token);
      const page=await send(op,{...args,token});
      if(op==='list'&&(!Array.isArray(page?.files)||page.incompleteSearch))
        throw Error('Google Drive listing was incomplete. Try again.');
      if(!page){yield null;return;}
      yield page;
      token=page.nextPageToken||'';
    }while(token);
  }
  async function matchingFiles(names){
    const files=new Map(names.map(name=>[name,new Map()])),owners=new Map();
    for await(const page of listing('list',names.length===1?{name:names[0]}:{names})){
      for(const item of page.files){
        const ids=files.get(item.name);
        if(!ids||item.trashed||!validId(item.id)||owners.has(item.id)&&owners.get(item.id)!==item.name)
          throw Error('Invalid Google Drive file identity.');
        owners.set(item.id,item.name);
        ids.set(item.id,Date.parse(item.createdTime)||0);
        if(ids.size>16)throw Error('Too many conflicting Google Drive files. Sync paused.');
      }
    }
    return files;
  }
  async function identities(name){
    const ids=(await matchingFiles([name])).get(name);
    return [...ids.keys()].sort((a,b)=>ids.get(a)-ids.get(b)||(a<b?-1:a>b?1:0));
  }
  async function lookup(name){
    const ids=await identities(name);
    if(ids.length>1)throw Error('Conflicting Google Drive files. Sync paused before writing.');
    return ids[0];
  }
  // Drive has no create-if-absent by name. A racing first connection can
  // leave several immutable markers. Never delete one to settle an election.
  async function resolveMarker(bound){
    const ids=await identities(prefix+marker);
    if(ids.length<2)return ids[0];
    const choices=new Map();
    for(const id of ids){
      const raw=await send('read',{id});
      const data=JSON.parse(raw);
      if(!generationId.test(data?.id)||!(marker===packMarker?['kritado-sync-7','kritado-sync-text-7']:['kritado-sync-2','kritado-sync-4','kritado-sync-5','kritado-sync-text-1','kritado-sync-text-4','kritado-sync-text-5']).includes(data.format)||
          !/^[A-Za-z0-9+/]{43}=$/.test(data.key)||Object.keys(data).length!==3)
        throw Error('A Google Drive workspace marker is damaged. Sync paused.');
      const existing=choices.get(data.id);
      if(existing&&existing.raw!==raw)throw Error('Conflicting Google Drive recovery keys. Sync paused.');
      if(!existing||id===markerId)choices.set(data.id,{id,raw,count:0});
    }
    for await(const page of listing('list')){
      for(const f of page.files){
        if(f.trashed||!f.name?.startsWith(prefix+'g-'))continue;
        const name=f.name.slice(prefix.length+2),candidate=choices.get(name.slice(0,36));
        if(candidate&&name[36]==='-'&&accepts(name.slice(37)))candidate.count++;
      }
    }
    const used=[...choices.values()].filter(c=>c.count);
    if(used.length<=1)return (used[0]||choices.values().next().value).id;
    // Keep existing clients pinned. A new client must explicitly choose a copy.
    const pinned=choices.get(bound?.id||generation.slice(2,-1));
    if(pinned?.count)return pinned.id;
    if(!bound&&!generation&&chooseWorkspace){
      const selected=await chooseWorkspace(used.map(c=>c.count));
      if(Number.isInteger(selected)&&used[selected])return used[selected].id;
    }
    throw Error('Multiple Google Drive workspaces contain data. Sign in again to choose one. All copies are preserved.');
  }
  const reservationKey=name=>'kritado.drive.pending.'+account+'.'+name;
  async function reserve(count){
    const ids=(await send('reserve',{count})).ids;
    if(!Array.isArray(ids)||ids.length!==count||new Set(ids).size!==count||!ids.every(validId))
      throw Error('Could not reserve Google Drive files.');
    return ids;
  }
  async function putChunk(filename,body,verify,ids,reserved,created,prepared){
    const key=reservationKey(filename);
    if(!ids.length){
      storage.setItem(key,reserved);
      const saved=await send('create',{id:reserved,name:filename,body});
      if(saved){
        if(saved.id!==reserved||saved.name!==filename)throw Error('Google Drive did not confirm this file.');
        created.set(filename,reserved);
      }
      // A retry can return 409, and Drive can omit checksums. In either case
      // confirm the reserved ID still names this part before reading it back.
      if(!saved||!await confirmedBytes(saved,body,prepared)){
        ids=await identities(filename);
        if(!ids.includes(reserved))throw Error('Google Drive has not confirmed the upload. Try again.');
      }
    }
    // Equal plaintext can have distinct authenticated ciphertext. Check every
    // reused object, even when it was created by another device.
    for(const id of ids){
      const saved=await send('read',{id,...(prepared?{stream:true}:{}),...(marker===packMarker?{name:filename}:{})});
      if(saved!==body&&(!saved||!verify||!await verify(saved)))throw Error('Conflicting Google Drive file contents. Sync paused.');
    }
    storage.removeItem(key);
  }
  async function verifyMarker(){
    if(!boundMarker||!markerId||await send('read',{id:markerId})!==boundMarker)
      throw Error('This Google Drive workspace changed or was cleared. Disconnect this device before joining another workspace. Local records are safe.');
  }
  async function remove(name,id){
    if(!validId(id))throw Error('Invalid Google Drive file ID.');
    return await send('remove',{name,id})===true;
  }
  const api={
    service:'Google Drive',
    usePacks(){if(boundMarker)throw Error('Reconnect Google Drive.');marker=packMarker;},
    begin(actor){
      checkedAt=-Infinity;
      cursorKey=reservationKey('changes.'+generation+actor);
      cursor=storage.getItem(cursorKey)||'';nextToken='';
    },
    finish(ok){
      if(cursorKey&&ok&&nextToken){cursor=nextToken;storage.setItem(cursorKey,cursor);}
      checkedAt=-Infinity;nextToken='';idsByName.clear();
    },
    async verifyMarker(writing=false){
      // Within a packed upload the immutable marker is checked again after
      // each write. Avoid repeating marker election for every file.
      if(writing&&cursorKey&&performance.now()-checkedAt<10000)return;
      if(await resolveMarker()!==markerId)throw Error('The Google Drive workspace changed or was cleared. Reconnect explicitly.');
      await verifyMarker();
      if(cursorKey)checkedAt=performance.now();
    },
    async identity(){
      const data=await send('identity');
      if(!validId(data.user?.permissionId))throw Error('Could not identify this Google Drive account.');
      account='google-'+data.user.permissionId;
      return account;
    },
    bindGeneration(id,body){
      if(!generationId.test(id)||!markerId)throw Error('Invalid Drive workspace.');
      generation='g-'+id+'-';boundMarker=body;
    },
    async get(name,bound,stream=false){
      checkName(name);
      const id=name===marker?await resolveMarker(bound):idsByName.get(name)||(name.startsWith('file3-')||blobName.test(name)?
        (await identities(physical(name)))[0]:await lookup(physical(name)));
      if(name===marker)markerId=id||'';
      if(!id)return null;
      const body=await send('read',{id,...(stream?{stream}:{}),...(blobName.test(name)?{name:physical(name)}:{})});
      if(body===null&&marker===packMarker&&!blobName.test(name))api.retryListing();
      if(body===null&&name===marker)throw Error('The Google Drive workspace changed during sync. Try again.');
      return body;
    },
    async create(name,body,verify,prepared){
      checkName(name);
      if(blobName.test(name)){
        // The shared pack writer already controls transfer concurrency.
        await api.verifyMarker(true);
        const filename=physical(name),ids=await identities(filename),created=new Map();
        let reserved=storage.getItem(reservationKey(filename));
        if(!ids.length&&!validId(reserved))[reserved]=await reserve(1);
        try{await putChunk(filename,body,verify,ids,reserved,created,prepared);}
        finally{
          if(await send('read',{id:markerId})!==boundMarker){
            if(created.has(filename))await remove(filename,created.get(filename));
            throw Error('Google Drive was reset while this device was uploading. Local changes are safe.');
          }
        }
        return;
      }
      if(name!==marker)await api.verifyMarker(true);
      const filename=physical(name);
      const key=reservationKey(filename);
      let id=name===marker?await resolveMarker():await lookup(filename);
      if(!id){
        let reserved=storage.getItem(key);
        if(!validId(reserved)){
          [reserved]=await reserve(1);
          storage.setItem(key,reserved);
        }
        await send('create',{id:reserved,name:filename,body});
        id=name===marker?await resolveMarker():await lookup(filename);
        if(!id){
          if(name!==marker)await verifyMarker();
          throw Error('Google Drive has not confirmed the upload. Try again.');
        }
      }
      // The initial connection reads and validates the elected marker before any upload.
      if(name===marker){storage.removeItem(key);return;}
      if(name!==marker){
        // A reset can revoke the generation between our check and the upload.
        // Its immutable file ID cannot name a file in the replacement workspace.
        if(await send('read',{id:markerId})!==boundMarker){
          await remove(filename,id);
          storage.removeItem(key);
          throw Error('Google Drive was reset while this device was uploading. Local changes are safe.');
        }
      }
      const saved=await send('read',{id});
      if(saved!==body&&!(verify&&saved!==null&&await verify(saved)))throw Error('Conflicting Google Drive file contents. Sync paused.');
      storage.removeItem(key);
    },
    async removeBatch(name,etag){
      checkName(name);
      if(!generation||!(name.startsWith('k3-')||name.startsWith('d-'))||!/^"[A-Za-z0-9_-]{1,200}"$/.test(etag))throw Error('Invalid batch identity.');
      await verifyMarker();
      const id=etag.slice(1,-1),filename=physical(name);
      if(await lookup(filename)!==id)return false;
      return remove(filename,id);
    },
    async prepareReset(bound){
      await api.verifyMarker();
      if(bound.folder!==account||generation!=='g-'+bound.id+'-')throw Error('Reconnect the original workspace before resetting.');
      const aliases=[];
      for(const id of await identities(prefix+marker)){
        if(id!==markerId&&await send('read',{id})===boundMarker)aliases.push(id);
      }
      return {folder:account,generation:bound.id,markerId,...(marker===packMarker?{protocol:7}:{}),...(aliases.length?{aliases}:{})};
    },
    async resumeReset(ticket){
      if(ticket.protocol===7)marker=packMarker;
      if(!generationId.test(ticket.generation)||!validId(ticket.markerId)||await api.identity()!==ticket.folder)
        throw Error('Sign in to the Google account where this reset began.');
      // Files are create-only. Deleting the original ID cannot touch a successor
      // with the same display name. Save the ticket before making this call.
      const targets=[ticket.markerId,...(ticket.aliases||[])];
      if(targets.length>16||!targets.every(validId))throw Error('Invalid Google Drive reset.');
      const current=await identities(prefix+marker);
      for(const id of targets){
        const original=await send('read',{id});
        if(original===null)continue;
        if(!current.includes(id)||JSON.parse(original).id!==ticket.generation)throw Error('The Google Drive workspace changed. Reset stopped.');
        await remove(prefix+marker,id);
      }
      const stem=prefix+'g-'+ticket.generation+'-';
      // Collect IDs before deleting: a changing list can invalidate page tokens.
      // A bounded pass can be resumed with the same ticket after interruption.
      const retired=[];
      for await(const page of listing('list')){
        for(const f of page.files){
          if(!f.trashed&&typeof f.name==='string'&&f.name.startsWith(stem)&&
              (marker===packMarker?packedName(f.name.slice(stem.length))&&f.name.slice(stem.length+2,stem.length+38)===ticket.generation:
                /^(?:k[23]-[a-f0-9-]{36}-[0-9]{1,16}|file3-[a-f0-9]{64})\.bin$/.test(f.name.slice(stem.length)))){
            retired.push(f);if(retired.length===100)break;
          }
        }
        if(retired.length===100)break;
      }
      if(!retired.length)return true;
      let removed=0;
      for(const file of retired)if(await remove(file.name,file.id))removed++;
      if(!removed)throw Error('Google Drive is still updating its file list. Resume clearing the workspace in a moment.');
      return false;
    },
    retryListing(){cursor='';nextToken='';if(cursorKey)storage.removeItem(cursorKey);idsByName.clear();},
    async *pages(incremental=false,versions=false){
      if(generation)await api.verifyMarker();
      function names(files){
        return files.filter(f=>typeof f?.name==='string'&&!f.trashed&&f.name.startsWith(prefix+generation))
          .flatMap(f=>{
            const relative=f.name.slice((prefix+generation).length);
            const name=generation?relative:relative.replace(/^g-[a-f0-9-]{36}-/,'');
            if(!(accepts(name)||!generation&&objectName.test(name))||!validId(f.id))return [];
            if(marker===packMarker&&packedName(name)){
              const prior=idsByName.get(name);
              if(prior&&prior!==f.id&&!blobName.test(name))throw Error('Duplicate Google Drive sync object. Sync paused.');
              // A raced upload may produce two IDs for equivalent encrypted
              // media. Select deterministically. Every frame is verified again.
              if(!prior||f.id<prior)idsByName.set(name,f.id);
            }
            return [versions?{name,etag:'"'+f.id+'"'}:name];
          });
      }
      if(incremental&&cursor){
        for await(const page of listing('changes',{token:cursor})){
          // A sleeping peer can see both creation and retirement of a delta
          // after compaction. Relist the current snapshot before applying it.
          if(!page||page.changes.some(c=>c.removed||!c.file||c.file.trashed)){
            api.retryListing();break;
          }
          yield names(page.changes.map(c=>c.file).filter(Boolean));
          if(page.newStartPageToken){if(cursorKey)nextToken=page.newStartPageToken;else cursor=page.newStartPageToken;return;}
        }
      }
      const start=incremental?(await send('start')).startPageToken:'';
      for await(const page of listing('list'))yield names(page.files);
      if(incremental){if(cursorKey)nextToken=start;else cursor=start;}
    }
  };
  return api;
}
