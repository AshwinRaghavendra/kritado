import assert from 'node:assert/strict';

// Two isolated hosts, the native SQLite bridge and shared syncTasks engine.
// The verify-sync runner supplies a synthetic Graph transport.
export async function exerciseRepeatCleanup(primary,peer,sync,runId){
  const devices=[primary,peer],count=240;
  for(const device of devices)await device.run(()=>{
    window.qaRepeatWait=async(test,description)=>{
      const end=performance.now()+30000;
      while(performance.now()<end){
        if(await test())return;
        await new Promise(resolve=>setTimeout(resolve,80));
      }
      throw Error('Timed out waiting for '+description);
    };
  });
  for(const [round,first] of devices.entries()){
    const prefix='syncqa-'+runId+'-r'+round,tracked=prefix+'-239',series=prefix+'-series';
    const note='Changed on the disconnected peer '+round;
    const completed=Date.UTC(2020,0,count),fileContent=Buffer.from('Linked fixture '+round).toString('base64');
    await primary.run(async(prefix,count,fileContent)=>{
      const {makeTask,makeJournal}=await import('/model.js'),{native}=await import('/native.js');
      const listId=prefix+'-list',series=prefix+'-series',asset=prefix+'-file',live=prefix+'-'+count;
      const upsert=[{kind:'list',value:{id:listId,name:'Repeat cleanup '+prefix,color:'indigo'}},
        {kind:'attachment',value:{id:asset,name:'meeting.txt',mime:'text/plain',content:fileContent}}];
      for(let n=0;n<=count;n++)upsert.push({kind:'task',value:makeTask('Daily meeting',{
        id:prefix+'-'+n,listId,series,repeat:'daily',occurrence:n,seed:'2020-01-01',
        due:new Date(Date.UTC(2020,0,n+1)).toISOString().slice(0,10),
        completed:n===count?0:Date.UTC(2020,0,n+1),nextId:n===count?'':prefix+'-'+(n+1),
        ...(n===count-1?{notes:'Original note',attachments:[asset]}:{})
      })});
      upsert.push({kind:'journal',value:makeJournal('2020-01-01',{id:'j:'+prefix,body:'Linked journal',taskIds:[prefix+'-'+(count-1),live]})});
      upsert.push({kind:'task',value:makeTask('Other series',{id:prefix+'-other',listId,series:prefix+'-other-series',repeat:'daily',completed:Date.UTC(2020,0,1)})});
      await native('commit',{upsert,drop:[]});
      dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'workspaceChanged'}}));
    },prefix,count,fileContent);
    await sync(primary);await sync(peer);

    async function verifyState(deletedCount,expectedNote){
      const states=[];
      for(const device of devices)states.push(await device.run(async(prefix,count)=>{
        const {native}=await import('/native.js'),rows=await native('load');
        const indexed=new Map(rows.map(row=>[row.value.id,row.value]));
        const rowsInSeries=rows.filter(row=>row.kind==='task'&&row.value.series===prefix+'-series').map(row=>row.value);
        const history=rowsInSeries.filter(t=>t.completed),active=rowsInSeries.filter(t=>!t.completed&&!t.deleted);
        const older=indexed.get(prefix+'-'+(count-1));
        return {total:rowsInSeries.length,deleted:history.filter(t=>t.deleted).length,completed:older.completed,
          chain:history.every(t=>t.nextId===prefix+'-'+(t.occurrence+1)),
          originalCompletions:history.every(t=>t.completed===Date.UTC(2020,0,t.occurrence+1)),
          active:active.map(t=>[t.id,t.occurrence,t.repeat]),trackedDeleted:older.deleted,notes:older.notes,
          attachments:older.attachments,bytes:(await native('asset',{id:prefix+'-file'})).content,
          taskLinks:indexed.get('j:'+prefix).taskIds,otherDeleted:indexed.get(prefix+'-other').deleted};
      },prefix,count));
      assert.deepEqual(states[0],states[1]);
      const state=states[0];
      assert.equal(state.total,count+1);assert.equal(state.deleted,deletedCount);
      assert.equal(Boolean(state.trackedDeleted),deletedCount===count);
      assert.equal(state.completed,completed);assert(state.originalCompletions);assert(state.chain);
      assert.equal(state.notes,expectedNote);assert.equal(state.otherDeleted,0);
      assert.deepEqual(state.active,[[prefix+'-'+count,count,'daily']]);
      assert.deepEqual(state.attachments,[prefix+'-file']);assert.equal(state.bytes,fileContent);
      assert.deepEqual(state.taskLinks,[tracked,prefix+'-'+count]);
    }
    await verifyState(0,'Original note');
    for(const device of devices)await device.run(()=>{window.qaOffline=true;});
    await peer.run(async(id,note)=>{
      const {data}=await import('/workspace.js');
      await qaRepeatWait(()=>data.task.has(id),'peer task reload');
      dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'showTask',id}}));
      await qaRepeatWait(()=>document.querySelector('#task-form')?.dataset.id===id,'completed task editor');
      const form=document.querySelector('#task-form');
      form.elements.notes.value=note;form.elements.notes.dispatchEvent(new Event('input',{bubbles:true}));form.requestSubmit();
      await qaRepeatWait(()=>data.task.get(id)?.notes===note&&!document.querySelector('#sheet').open,'offline editor save');
    },tracked,note);
    await primary.run(async(series,count)=>{
      const {data}=await import('/workspace.js');
      await qaRepeatWait(()=>[...data.task.values()].filter(t=>t.series===series).length===count+1,'primary series reload');
      document.querySelector('[data-action=scope][data-id=completed]').click();
      document.querySelector('[data-action=repeat-cleanup]').click();
      const form=document.querySelector('#repeat-cleanup-form');
      form.elements.series.value=series;form.elements.series.dispatchEvent(new Event('change',{bubbles:true}));
      if(!document.querySelector('#repeat-preview').textContent.startsWith(count+' completed '))throw Error('Wrong cleanup selection.');
      form.querySelector('[data-action=repeat-trash]').click();
      await qaRepeatWait(()=>[...data.task.values()].filter(t=>t.series===series&&t.deleted).length===count&&!document.querySelector('#sheet').open,'local cleanup');
    },series,count);
    for(const device of devices){await sync(device,/offline/i);await device.run(()=>{window.qaOffline=false;});}
    await first.run(()=>{window.qaInterrupt=true;});
    await sync(first,/acknowledgement lost/);await sync(first);
    const second=first===primary?peer:primary;
    await sync(second);await sync(first);await sync(second);
    await verifyState(count,note);

    await primary.run(async id=>{
      const {data}=await import('/workspace.js');
      await qaRepeatWait(()=>data.task.get(id)?.deleted&&data.task.get(id)?.notes.startsWith('Changed on'),'merged task');
      dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'showTask',id}}));
      await qaRepeatWait(()=>document.querySelector('#task-form')?.dataset.id===id,'trashed task editor');
      document.querySelector('#task-form [data-action=restore]').click();
      await qaRepeatWait(()=>!data.task.get(id).deleted,'restored completion');
    },tracked);
    await sync(primary);await sync(peer);await sync(primary);
    await verifyState(count-1,note);
    console.log((round?'Note-editing peer':'Cleanup device')+' first: '+count+' completed occurrences, preserved chain, live successor, journal links, attachment bytes, restored note and lost-ack retry passed.');
  }
}
