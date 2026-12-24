import assert from 'node:assert/strict';

// One device's native sync state. Transports own their cursors, chunks and faults.
export function syncStore({actor=crypto.randomUUID(),values=new Map(),clock=0}={}){
  const shadows=new Map(),dirty=new Set(values.keys()),seen=new Set(),blocked=new Set();
  let rev=0,pending='';
  const records=()=>Array.from(values,([key,value])=>({kind:key.split('/')[0],value}));

  function read({keys,names,dirtyAfter='',beginSync=false}){
    assert.ok(keys.length<=20&&names.length<=200,'syncRead exceeds native page limits');
    if(beginSync&&!clock&&!pending&&rev&&dirty.size&&shadows.size){
      for(const key of shadows.keys())dirty.add(key);
      shadows.clear();
      rev++;
    }
    const changes=[...dirty].filter(key=>key>dirtyAfter&&
      !(key.startsWith('attachment/')&&blocked.has(key.slice(11)))).sort().slice(0,20);
    const rows=[...new Set([...changes,...keys])].map(key=>{
      const value=values.get(key);
      const links=[...(value?.attachments||[]),...(value?.history||[]).flatMap(v=>v.attachments||[])];
      return {key,value,shadow:shadows.get(key),blockedLinks:links.filter(id=>blocked.has(id))};
    });
    const excluded=blocked.size&&values.get('attachment/'+blocked.values().next().value);
    return {actor,rev,clock,pending,dirty:changes,rows,seen:names.filter(name=>seen.has(name)),
      excludedFile:excluded?excluded.name||'Unnamed attachment':''};
  }

  function commit({syncTxn:t,upsert,drop}){
    assert.equal(t.rev,rev,'sync attempted to commit a stale revision');
    // Native record triggers advance the revision before sync_control does.
    rev+=1+upsert.length+drop.length;
    clock=t.clock;
    pending=t.pending;
    if(t.seen)for(const name of [t.seen].flat())seen.add(name);
    if(t.blocked){blocked.add(t.blocked.slice(11));dirty.delete(t.blocked);}
    for(const {key,shadow} of t.shadows){
      shadows.set(key,shadow);
      if(!t.keepDirty)dirty.delete(key);
    }
    for(const {kind,value} of upsert)values.set(kind+'/'+value.id,value);
    for(const {kind,id} of drop)values.delete(kind+'/'+id);
    return {rev};
  }

  function call(command,data){
    switch(command){
      case 'load':return records();
      case 'asset':return values.get('attachment/'+data.id);
      case 'syncChunk':return null;
      case 'syncRead':return read(data);
      case 'commit':return commit(data);
      default:assert.fail('Unexpected sync command '+command);
    }
  }
  function edit(key,value){
    rev++;
    dirty.add(key);
    if(value==null)values.delete(key);
    else values.set(key,value);
  }
  return {actor,values,shadows,seen,blocked,records,call,edit,get pending(){return pending;}};
}
