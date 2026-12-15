import {bytesOf,isStream,partBytes,readPart} from './file-parts.js';

const opus='audio/webm; codecs="opus"';

// A recorder writes one continuous WebM stream, not independently playable files.
// Pull one native frame at a time and keep only a short window in the decoder.
export function attachVoicePlayer(audio,file,{draft=false,native}){
  const events=new AbortController(),options={signal:events.signal};
  let url,source,buffer,reading=false,index=0,trimmed=false;
  function close(){
    if(events.signal.aborted)return;
    events.abort();
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    if(url)URL.revokeObjectURL(url);
  }
  function unavailable(){
    if(events.signal.aborted)return;
    close();
    const hint=document.createElement('p');
    hint.className='hint';
    hint.setAttribute('role','status');
    hint.textContent='Playback unavailable here. '+(draft?'Save your changes, then save the original to listen in another app.':'Save the original to listen in another app.');
    audio.replaceWith(hint);
  }
  async function pump(){
    if(events.signal.aborted||!buffer||reading||buffer.updating)return;
    try{
      const ranges=buffer.buffered,time=audio.currentTime;
      if(ranges.length){
        const first=ranges.start(0),last=ranges.end(ranges.length-1);
        // A backward seek outside the retained window must restart from the
        // WebM header. A native frame boundary need not be a decoder boundary.
        if(trimmed&&time+0.05<first){
          index=0;
          trimmed=false;
          if(source.readyState==='open')buffer.abort();
          buffer.remove(0,Infinity);
          return;
        }
        if(time-first>90){
          trimmed=true;
          buffer.remove(0,time-45);
          return;
        }
        if(index*partBytes>=file.byteLength){
          if(source.readyState==='open')source.endOfStream();
          return;
        }
        if(last-time>60||audio.paused&&!audio.seeking)return;
      }
      reading=true;
      const part=await readPart(native,file,index,draft);
      if(events.signal.aborted)return;
      buffer.appendBuffer(bytesOf(part));
      index++;
    }catch{unavailable();}
    finally{reading=false;}
  }
  try{
    audio.addEventListener('error',unavailable,options);
    if(isStream(file)){
      const Source=[globalThis.MediaSource,globalThis.ManagedMediaSource].find(api=>api?.isTypeSupported(opus));
      if(!Source)throw Error('WebM streaming unavailable.');
      audio.disableRemotePlayback=true;
      source=new Source();
      source.addEventListener('sourceopen',()=>{
        try{
          buffer=source.addSourceBuffer(opus);
          buffer.addEventListener('error',unavailable,options);
          buffer.addEventListener('updateend',pump,options);
          for(const event of ['play','timeupdate','seeking'])audio.addEventListener(event,pump,options);
          void pump();
        }catch{unavailable();}
      },{...options,once:true});
      url=URL.createObjectURL(source);
    }else url=URL.createObjectURL(new Blob([bytesOf(file.content)],{type:'audio/webm'}));
    audio.src=url;
  }catch{unavailable();}
  return close;
}
