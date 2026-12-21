import {native,isIOS} from './native.js';

const motion=matchMedia('(prefers-reduced-motion: reduce)');
const ring=document.getElementById('task-progress');
const soundKey='kritado.completion.sound', hapticKey='kritado.completion.haptic';
function read(key){
  try{return localStorage.getItem(key);}catch{return null;}
}
export function sound(){
  const choice=read(soundKey);
  return choice==='tap'||choice==='chime'?choice:'silent';
}
export const haptic=()=>read(hapticKey)!=='off';
export function saveFeedback(form){
  const choice=form.elements.completionSound.value;
  if(choice!==sound())localStorage.setItem(soundKey,choice);
  const tap=form.elements.completionHaptic;
  if(tap&&tap.checked!==haptic())localStorage.setItem(hapticKey,tap.checked?'on':'off');
}

// Unlock audio in the gesture. No oscillators run until the write succeeds.
let audio,idle,gesture=0;
function suspendLater(){
  clearTimeout(idle);
  idle=setTimeout(()=>{if(audio.state==='running')void audio.suspend().catch(()=>{});},1200);
}
export function prepareSound(choice=sound()){
  const ticket=++gesture;
  if(choice!=='tap'&&choice!=='chime')return;
  try{
    if(!audio||audio.state==='closed')audio=new AudioContext();
    const ready=audio.state==='running'?null:audio.resume().catch(()=>{});
    suspendLater();
    return {ticket,ready,choice,until:performance.now()+1000};
  }catch{} // Audio availability never affects a write.
}
export async function playSound(cue){
  if(!cue)return;
  const {ticket,ready,choice,until}=cue;
  if(ready)await ready;
  if(ticket!==gesture||performance.now()>until||document.hidden||audio.state!=='running')return;
  gesture++;
  suspendLater();
  function tone(frequency,volume,decay,offset=0){
    const wave=audio.createOscillator(), envelope=audio.createGain(), at=audio.currentTime+offset;
    wave.frequency.value=frequency;
    envelope.gain.setValueAtTime(0,at);
    envelope.gain.linearRampToValueAtTime(volume,at+.003);
    envelope.gain.exponentialRampToValueAtTime(.0001,at+decay*5);
    wave.connect(envelope).connect(audio.destination);
    wave.start(at);wave.stop(at+decay*5+.005);
  }
  if(choice==='tap'){tone(742,.11,.016);tone(1180,.045,.012);tone(402,.056,.02);}
  if(choice==='chime'){tone(784,.085,.08);tone(523,.034,.065);tone(1174,.061,.09,.061);}
}
export function progress(open=0,done=0){
  const total=open+done;
  ring.hidden=!total;
  if(!total)return;
  const text=total===1?(done?'1 task completed':'1 task remaining'):done+' of '+total+' tasks completed';
  ring.setAttribute('aria-label',text);
  ring.title=text;
  ring.dataset.open=String(open);
  ring.querySelector('circle:last-child').setAttribute('stroke-dashoffset',String(100*open/total));
  ring.querySelector('span').textContent=total<100?done+'/'+total:Math.floor(100*done/total)+'%';
}

const check='<svg aria-hidden="true" class="ink-check" viewBox="0 0 24 24"><path pathLength="1" d="m4 12 5 5 11-11"/></svg>';
export function saved(card){
  const glyph=card?.querySelector('.journal-status[data-state="saved"] svg');
  if(glyph&&!motion.matches)glyph.outerHTML=check;
}

export function finishCompletion(button,render,mobileHaptics,cue){
  try{
    void playSound(cue).catch(()=>{});
    if(mobileHaptics&&haptic())void native('completionHaptic').catch(()=>{});
  }catch{} // Feedback is best effort, even when storage or audio is unavailable.
  const row=button.closest('.task-row'), mark=button.querySelector('span');
  if(motion.matches||!button.isConnected||!row||!mark){render();return;}
  const wasOpen=!ring.hidden&&ring.dataset.open==='1';
  row.classList.add('finishing');
  button.setAttribute('aria-disabled','true');
  mark.innerHTML=check;
  // A search refresh can detach the button without updating the agenda.
  // Skip only when a newer full render already reflected this completion.
  setTimeout(()=>{
    if(render()===false)return;
    if(wasOpen&&!ring.hidden&&ring.dataset.open==='0'){
      ring.classList.add('list-finished');
      setTimeout(()=>ring.classList.remove('list-finished'),550);
    }
  },215);
}

const papers=['Butter','Sky','Peach','Linen'];
export function stickyControls({paper,titleOnly}){
  return '<fieldset class="sticky-paper"><legend>Paper</legend>'+
    papers.map(name=>'<label><input type="radio" name="paper" value="'+name.toLowerCase()+'"'+
      (paper===name.toLowerCase()?' checked':'')+'>'+name+'</label>').join('')+'</fieldset>'+
    '<label class="check-label"><input type="checkbox" id="title-only"'+(titleOnly?' checked':'')+'> Show title only</label>'+
    '<p class="hint">Applies to all sticky notes on this device. Untitled notes show their date.'+
      (isIOS?' Widget previews may take a moment to refresh.':'')+'</p>';
}
export function saveStickyStyle(){
  const paper=document.querySelector('.sticky-paper :checked').value;
  const titleOnly=document.getElementById('title-only').checked;
  return native('stickyStyle',{paper,titleOnly});
}
