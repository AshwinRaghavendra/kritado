import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {googleDrive} from '../../app/google-drive.js';
import {openCloud} from '../../app/onedrive.js';
import {syncTasks,compactSync} from '../../app/sync.js';

// One isolated account per scenario. The fake models Drive's non-unique names,
// pagination and immutable IDs. It exercises the production cipher and merge code.
export function driveFixture(){
  const objects=[],events=[],writes=[],prefix='qa-'+crypto.randomUUID()+'-';
  const faults={lost:false,expire:false,account:'tester',failRemove:'',beforeCreate:null,confirm:null,partsPage:null};
  const requests=[];
  function device(namespace=prefix,choose=null){
    const reservations=new Map(),actor=crypto.randomUUID(),seen=new Set(),values=new Map(),shadows=new Map(),dirty=new Set();
    let pending='',clock=0,offline=false;
    const service=async(command,d)=>{
      assert.equal(command,'googleDriveRequest');
      if(offline)throw Error('offline');
      requests.push(d.op);
      const result=(value,status=200)=>({status,body:JSON.stringify(value)});
      switch(d.op){
        case 'identity':return result({user:{permissionId:faults.account}});
        case 'reserve':return result({ids:Array.from({length:d.count||1},()=>crypto.randomUUID())});
        case 'list':{
          const names=d.names||(d.name?[d.name]:[]);
          assert.ok(names.length<=16);
          const matches=objects.filter(f=>!names.length||names.includes(f.name)),start=Number(d.token)||0,end=start+4;
          const files=matches.slice(start,end).map(({body,...file})=>file);
          const page={files,nextPageToken:end<matches.length?String(end):undefined};
          if(names.some(n=>n.includes('file3-'))&&faults.partsPage)faults.partsPage(page);
          return result(page);
        }
        case 'read':{
          const file=objects.find(f=>f.id===d.id);
          return file?{status:200,body:file.body}:result({},404);
        }
        case 'remove':{
          if(d.name===faults.failRemove){faults.failRemove='';throw Error('Interrupted deletion');}
          const index=objects.findIndex(f=>f.id===d.id);
          if(index<0)return result({},404);
          assert.equal(objects[index].name,d.name);
          objects.splice(index,1);events.push({removed:true});
          return result(null,204);
        }
        case 'start':return result({startPageToken:String(events.length)});
        case 'changes':
          if(faults.expire){faults.expire=false;return result({},410);}
          return result({changes:events.slice(Number(d.token)),newStartPageToken:String(events.length)});
        case 'create':{
          assert.ok(d.name.startsWith(namespace));
          if(objects.some(f=>f.id===d.id))return result({},409);
          if(faults.beforeCreate){const hook=faults.beforeCreate;faults.beforeCreate=null;await hook(d);}
          objects.push({name:d.name,id:d.id,body:d.body,createdTime:new Date(1710000000000+events.length).toISOString()});events.push({file:objects.at(-1)});writes.push(d.name);
          if(faults.lost){faults.lost=false;throw Error('Acknowledgment lost');}
          const bytes=d.body.startsWith('K4.')?Buffer.concat([Buffer.from('K4.'),Buffer.from(d.body.slice(3),'base64')]):Buffer.from(d.body);
          const ack={id:d.id,name:d.name,size:String(bytes.length),sha256Checksum:createHash('sha256').update(bytes).digest('hex')};
          if(faults.confirm)faults.confirm(ack);
          return result(ack,201);
        }
        default:throw Error('Unexpected Drive operation');
      }
    };
    const drive=googleDrive(service,namespace,{getItem:k=>reservations.get(k),setItem:(k,v)=>reservations.set(k,v),removeItem:k=>reservations.delete(k)},choose);
    const call=async(cmd,d)=>{
      if(cmd==='load')return [...values.values()].map(value=>({kind:'task',value}));
      if(cmd==='syncRead')return {actor,clock,rev:0,pending,dirty:[...dirty],seen:d.names.filter(n=>seen.has(n)),rows:[...new Set([...d.keys,...dirty])].map(key=>({key,value:values.get(key),shadow:shadows.get(key)}))};
      assert.equal(cmd,'commit');const t=d.syncTxn;clock=t.clock;pending=t.pending;if(t.seen)seen.add(t.seen);
      for(const r of t.shadows){shadows.set(r.key,r.shadow);if(!t.keepDirty)dirty.delete(r.key);}
      for(const r of d.drop)values.delete(r.kind+'/'+r.id);
      for(const r of d.upsert)values.set(r.kind+'/'+r.value.id,r.value);
    };
    let cloud;
    return {drive,values,service,call,get bound(){return cloud.bound;},
      async sync(options){cloud??=await openCloud(drive);await syncTasks({...cloud,call,...options});},
      clean(){return compactSync({...cloud,call},Infinity,true);},
      edit(t){values.set('task/'+t.id,t);dirty.add('task/'+t.id);},setOffline(value){offline=value;}};
  }
  return {device,objects,events,writes,prefix,faults,requests};
}
