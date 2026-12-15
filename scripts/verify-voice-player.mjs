import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';

globalThis.chrome={webview:{addEventListener(){}}};
const {attachVoicePlayer}=await import('../app/voice-player.js');
const {partBytes}=await import('../app/file-parts.js');

test('Voice playback reads on demand, replays trimmed audio and ignores a late draft frame',async t=>{
  const audio=Object.assign(new EventTarget(),{
    currentTime:0,paused:true,pause(){this.paused=true;},removeAttribute(){this.src='';},load(){}
  });
  const frame=Buffer.alloc(partBytes).toString('base64');
  const requests=[];
  let source,first=0,end=0,appended=0,released=0,finish;
  const buffer=Object.assign(new EventTarget(),{
    getRanges(){return {length:end>first?1:0,start:()=>first,end:()=>end};},
    appendBuffer(bytes){appended++;end+=45;this.buffered=this.getRanges();},
    remove(start,to){first=to;if(to===Infinity)first=end=0;this.buffered=this.getRanges();source.readyState='open';}
  });
  buffer.buffered=buffer.getRanges();
  class Source extends EventTarget{
    static isTypeSupported(){return true;}
    readyState='open';
    addSourceBuffer(){return buffer;}
    endOfStream(){this.readyState='ended';}
  }
  globalThis.MediaSource=Source;
  t.after(()=>delete globalThis.MediaSource);
  t.mock.method(URL,'createObjectURL',value=>{source=value;return 'blob:test';});
  t.mock.method(URL,'revokeObjectURL',()=>released++);
  const native=(command,p)=>{
    requests.push([command,p]);
    if(requests.length===5)return new Promise(resolve=>finish=resolve);
    return frame;
  };
  const file={id:'asset',draftFile:'stage',byteLength:partBytes*4,mime:'audio/webm'};
  const close=attachVoicePlayer(audio,file,{native,draft:true});
  const emit=async(target,name)=>{target.dispatchEvent(new Event(name));await tick();};
  await emit(source,'sourceopen');
  await emit(buffer,'updateend');
  assert.deepEqual(requests,[['filePart',{id:'stage',draft:true,index:0}]]);
  audio.paused=false;
  await emit(audio,'play');
  await emit(buffer,'updateend');
  assert.equal(appended,2,'pause reads once a minute ahead is buffered');
  audio.currentTime=80;
  await emit(audio,'timeupdate');
  await emit(buffer,'updateend');
  audio.currentTime=120;
  await emit(buffer,'updateend');
  await emit(buffer,'updateend');
  assert.equal(first,75);
  assert.equal(source.readyState,'ended');
  audio.currentTime=0;
  await emit(audio,'seeking');
  await emit(buffer,'updateend');
  assert.deepEqual(requests.map(([,p])=>p.index),[0,1,2,3,0]);
  close();
  finish(frame);
  await tick();
  assert.equal(appended,4);
  assert.equal(audio.src,'');
  assert.equal(released,1);
});
