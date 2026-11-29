import assert from 'node:assert/strict';

// Model a formerly supported unknown attachment without introducing executable content.
export async function exerciseExcludedFile(first,second,sync,runId){
  const key='syncqa-policy-'+runId,id=key+'-file';
  await first.run(async(key,id)=>{
    const {native}=await import('/native.js'),{makeTask}=await import('/model.js');
    await native('commit',{drop:[],upsert:[
      {kind:'attachment',value:{id,name:'legacy.xyz',mime:'application/octet-stream',content:btoa('fixture text')}},
      {kind:'task',value:makeTask('File policy',{id:key,attachments:[id]})}
    ]});
  },key,id);
  assert.equal(await sync(first),'legacy.xyz');
  await sync(second);
  const inspect=(device)=>device.run(async(key,id)=>{
    const rows=await (await import('/native.js')).native('load');
    const task=rows.find(row=>row.kind==='task'&&row.value.id===key)?.value;
    return [task?.attachments,task?.notes,rows.find(row=>row.kind==='attachment'&&row.value.id===id)?.value.name||null];
  },key,id);
  assert.deepEqual(await inspect(first),[[id],'','legacy.xyz']);
  assert.deepEqual(await inspect(second),[[],'',null]);
  await second.run(async key=>{
    const {native}=await import('/native.js');
    const task=(await native('load')).find(row=>row.kind==='task'&&row.value.id===key);
    task.value.notes='Other device edited';await native('commit',{upsert:[task],drop:[]});
  },key);
  await sync(second);assert.equal(await sync(first),'legacy.xyz');
  assert.deepEqual(await inspect(first),[[id],'Other device edited','legacy.xyz']);
  await first.run(async id=>{
    const {native}=await import('/native.js');
    await native('commit',{drop:[],upsert:[{kind:'attachment',value:{id,name:'accepted.txt',mime:'text/plain',content:btoa('fixture text')}}]});
  },id);
  assert.equal(await sync(first),'');await sync(second);
  assert.deepEqual(await inspect(second),[[id],'Other device edited','accepted.txt']);
  console.log('A legacy file stayed local on its original device. The linked task synced both ways and the replacement file restored its shared link.');
}

export async function exerciseWorkspace(windows,android,sync,runId,live){
  const key='syncqa-'+runId;
  const digest=await windows.run(async key=>{
    const {makeTask,makeJournal,dayKey,MAX_FILE}=await import('/model.js');
    const {native}=await import('/native.js'),{base64Bytes}=await import('/backup.js');
    const bytes=new Uint8Array(MAX_FILE);
    for(let offset=0;offset<bytes.length;offset+=65536)crypto.getRandomValues(bytes.subarray(offset,offset+65536));
    for(let i=0;i<bytes.length;i++)bytes[i]=32+(bytes[i]%95);
    const file=key+'-asset',task=makeTask('Workspace QA',{id:key,attachments:[file]});
    const entry=makeJournal(dayKey(),{id:'j:'+key,body:'Original journal',taskIds:[key],title:'Field notes',attachments:[file]});
    await native('commit',{drop:[],upsert:[
      {kind:'attachment',value:{id:file,name:'sample.txt',mime:'text/plain',content:base64Bytes(bytes)}},
      {kind:'journal',value:entry},{kind:'task',value:task},
      {kind:'template',value:{id:key,name:'QA template',title:'Collect samples',notes:'Bring a notebook'}},
      {kind:'settings',value:{id:'preferences',palette:'royal',journalTemplates:[{id:key,name:'Lab',body:'Observations'}],
        reminderPrivacy:true,backupSince:'2026-01-22'}}
    ]});
    return base64Bytes(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)));
  },key);
  await windows.run(()=>{window.qaFailFile={method:'PUT',remaining:2};});
  await sync(windows,/Transfer interrupted/);await sync(windows);
  await android.run(()=>{window.qaFailFile={method:'GET',remaining:2};window.qaFileReads=[];});
  await sync(android,/Transfer interrupted/);
  assert.equal(await android.run(async key=>Boolean(await (await import('/native.js')).native('asset',{id:key+'-asset'})),key),false);
  if(!live){
    await android.run(()=>{window.qaDamaged=true;});
    await sync(android,/failed verification/);
    assert.equal(await android.run(async key=>Boolean(await (await import('/native.js')).native('asset',{id:key+'-asset'})),key),false);
  }
  await sync(android);
  assert(await android.run(()=>qaFileReads.length>2&&qaFileReads.filter(name=>name===qaFileReads[0]).length===1));
  for(const [device,text,side] of [[windows,'Windows journal edit','place'],[android,'Android journal edit','mood']]){
    await device.run(async(key,text,side)=>{
      const {native}=await import('/native.js'),{withJournalBody}=await import('/journal.js');
      const row=(await native('load')).find(r=>r.kind==='journal'&&r.value.id==='j:'+key);
      const value=withJournalBody(row.value,text);
      value[side]=side==='place'?'Vancouver':4;
      await native('commit',{upsert:[{kind:'journal',value}],drop:[]});
    },key,text,side);
  }
  await sync(android);await sync(windows);await sync(android);
  const inspect=async device=>device.run(async key=>{
    const {native}=await import('/native.js'),{base64Bytes}=await import('/backup.js');
    const rows=await native('load'),entry=rows.find(r=>r.kind==='journal'&&r.value.id==='j:'+key)?.value;
    const asset=await native('asset',{id:key+'-asset'}),content=Uint8Array.from(atob(asset.content),c=>c.charCodeAt(0));
    const pref=rows.find(r=>r.kind==='settings'&&r.value.id==='preferences')?.value;
    return {entry,taskFile:rows.find(r=>r.kind==='task'&&r.value.id===key).value.attachments,
      template:rows.find(r=>r.kind==='template'&&r.value.id===key).value.notes,journalTemplate:pref.journalTemplates[0].body,
      digest:base64Bytes(new Uint8Array(await crypto.subtle.digest('SHA-256',content))),fileName:asset.name,mime:asset.mime};
  },key);
  const a=await inspect(android),w=await inspect(windows);assert.deepEqual(a,w);
  const versions=new Set([a.entry.body,...a.entry.history.map(row=>row.body)]);
  assert(versions.has('Windows journal edit')&&versions.has('Android journal edit'));
  assert.equal(a.entry.place,'Vancouver');assert.equal(a.entry.mood,4);assert.deepEqual(a.entry.taskIds,[key]);
  assert.deepEqual(a.taskFile,[key+'-asset']);assert.deepEqual(a.entry.attachments,a.taskFile);
  assert.equal(a.digest,digest);assert.equal(a.fileName,'sample.txt');assert.equal(a.mime,'text/plain');
  assert.equal(a.template,'Bring a notebook');assert.equal(a.journalTemplate,'Observations');
  const privatePref=await android.run(async()=>(await (await import('/native.js')).native('load')).find(r=>r.kind==='settings').value);
  assert(!privatePref.reminderPrivacy&&!privatePref.backupSince);
  console.log('Workspace converged with both journal edits, links, templates, portable settings and a byte-identical 5 MiB attachment after interrupted upload and download.');
  return {async checkRestore(device){assert.deepEqual(await inspect(device),w);},
    async checkDeletion(){
      await windows.run(async key=>{
        const {native}=await import('/native.js');
        const rows=await native('load'),task=rows.find(r=>r.kind==='task'&&r.value.id===key);
        task.value.attachments=[];
        await native('commit',{upsert:[task],drop:[{kind:'journal',id:'j:'+key},{kind:'attachment',id:key+'-asset'},{kind:'template',id:key}]});
      },key);
      await sync(windows);await sync(android);
      assert(await android.run(async key=>{
        const rows=await (await import('/native.js')).native('load');
        return !rows.some(r=>r.value.id==='j:'+key||r.value.id===key+'-asset'||(r.kind==='template'&&r.value.id===key))
          &&!rows.find(r=>r.kind==='task'&&r.value.id===key).value.attachments.length;
      },key));console.log('Journal, attachment and template deletions reached Android; the task retained no stale attachment reference.');
    }};
}
