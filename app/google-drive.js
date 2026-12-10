// Drive permits duplicate names. Resolve the immutable file ID before reading,
// and verify both name and content before acknowledging a retried upload.
const marker='kritado-workspace-v2.bin';
const validId=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,256}$/.test(value);
const generationId=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const objectName=/^(?:kritado-workspace-v2|k[23]-[a-f0-9-]{36}-[0-9]{1,16}|file3-[0-9a-f]{64})\.bin$/;

export function googleDrive(request,prefix='',storage=localStorage){
  if(prefix&&!/^qa-[a-f0-9-]{36}-$/.test(prefix))throw Error('Invalid Google Drive test workspace.');
  let account='',generation='',cursor='',markerId='',boundMarker='';
  const physical=name=>prefix+(name===marker?'':generation)+name;
  function checkName(name){if(!objectName.test(name))throw Error('Invalid Google Drive object name.');}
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
      if(!page){yield null;return;}
      yield page;
      token=page.nextPageToken||'';
    }while(token);
  }
  async function lookup(name){
    let id;
    for await(const page of listing('list',{name})){
      for(const item of page.files){
        if(item.name!==name||!validId(item.id)||id&&id!==item.id)throw Error('Conflicting Google Drive files. Sync paused before writing.');
        id=item.id;
      }
    }
    return id;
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
    async verifyMarker(){
      if(await lookup(prefix+marker)!==markerId)throw Error('The Google Drive workspace changed or was cleared. Reconnect explicitly.');
      await verifyMarker();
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
    async get(name){
      checkName(name);
      const id=await lookup(physical(name));
      if(name===marker)markerId=id||'';
      if(!id)return null;
      const body=await send('read',{id});
      if(body===null&&name===marker)throw Error('The Google Drive workspace changed during sync. Try again.');
      return body;
    },
    async create(name,body,verify){
      checkName(name);
      if(name!==marker)await api.verifyMarker();
      const filename=physical(name);
      const key='kritado.drive.pending.'+account+'.'+filename;
      let id=await lookup(filename);
      if(!id){
        let reserved=storage.getItem(key);
        if(!validId(reserved)){
          reserved=(await send('reserve')).ids?.[0];
          if(!validId(reserved))throw Error('Could not reserve a Google Drive file.');
          storage.setItem(key,reserved);
        }
        await send('create',{id:reserved,name:filename,body});
        id=await lookup(filename);
        if(!id){
          if(name!==marker)await verifyMarker();
          throw Error('Google Drive has not confirmed the upload. Try again.');
        }
      }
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
      if(!generation||!name.startsWith('k3-')||!/^"[A-Za-z0-9_-]{1,200}"$/.test(etag))throw Error('Invalid batch identity.');
      await verifyMarker();
      const id=etag.slice(1,-1),filename=physical(name);
      if(await lookup(filename)!==id)return false;
      return remove(filename,id);
    },
    async prepareReset(bound){
      await api.verifyMarker();
      if(bound.folder!==account||generation!=='g-'+bound.id+'-')throw Error('Reconnect the original workspace before resetting.');
      return {folder:account,generation:bound.id,markerId};
    },
    async resumeReset(ticket){
      if(!generationId.test(ticket.generation)||!validId(ticket.markerId)||await api.identity()!==ticket.folder)
        throw Error('Sign in to the Google account where this reset began.');
      // Files are create-only. Deleting the original ID cannot touch a successor
      // with the same display name. Save the ticket before making this call.
      const original=await send('read',{id:ticket.markerId});
      if(original!==null){
        if(JSON.parse(original).id!==ticket.generation)throw Error('The Google Drive workspace changed. Reset stopped.');
        if(await lookup(prefix+marker)===ticket.markerId)await remove(prefix+marker,ticket.markerId);
        else if(await send('read',{id:ticket.markerId})!==null)throw Error('The Google Drive workspace changed. Reset stopped.');
      }
      const stem=prefix+'g-'+ticket.generation+'-';
      // Collect IDs before deleting: a changing list can invalidate page tokens.
      // A bounded pass can be resumed with the same ticket after interruption.
      const retired=[];
      for await(const page of listing('list')){
        for(const f of page.files){
          if(!f.trashed&&typeof f.name==='string'&&f.name.startsWith(stem)&&
              /^(?:k[23]-[a-f0-9-]{36}-[0-9]{1,16}|file3-[a-f0-9]{64})\.bin$/.test(f.name.slice(stem.length))){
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
    retryListing(){cursor='';},
    async *pages(incremental=false,versions=false){
      if(generation)await api.verifyMarker();
      function names(files){
        return files.filter(f=>typeof f?.name==='string'&&!f.trashed&&f.name.startsWith(prefix+generation))
          .flatMap(f=>{
            const relative=f.name.slice((prefix+generation).length);
            const name=generation?relative:relative.replace(/^g-[a-f0-9-]{36}-/,'');
            if(!objectName.test(name)||!validId(f.id))return [];
            return [versions?{name,etag:'"'+f.id+'"'}:name];
          });
      }
      if(incremental&&cursor){
        for await(const page of listing('changes',{token:cursor})){
          if(!page){cursor='';break;}
          yield names(page.changes.map(c=>c.file).filter(Boolean));
          if(page.newStartPageToken){cursor=page.newStartPageToken;return;}
        }
      }
      const start=incremental?(await send('start')).startPageToken:'';
      for await(const page of listing('list'))yield names(page.files);
      if(incremental)cursor=start;
    }
  };
  return api;
}
