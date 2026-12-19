// All demo destinations are real links, including when scripting is disabled.
const preview=document.querySelector('.preview');
const controls=preview.querySelector('.preview-controls');
const playback=controls.querySelector('.playback');
const choices=[...controls.querySelectorAll('[aria-pressed]')];
const scenes=[...preview.querySelectorAll('.scenes a')];
const ink=preview.querySelector('.ink');
const motion=matchMedia('(prefers-reduced-motion: reduce)');
let current=0;

function play(enabled){
  preview.classList.toggle('playing',enabled);
  playback.setAttribute('aria-label',enabled?'Pause preview':'Play preview');
}

function show(index){
  choices[current].setAttribute('aria-pressed','false');
  scenes[current].hidden=true;
  current=index;
  scenes[current].querySelector('.frame').append(ink);
  scenes[current].hidden=false;
  choices[current].setAttribute('aria-pressed','true');
  preview.dataset.scene=current;
}

choices.forEach((choice,i)=>choice.addEventListener('click',()=>{
  play(false);
  show(i);
}));
playback.addEventListener('click',()=>play(!preview.classList.contains('playing')));
preview.addEventListener('focusin',event=>{
  if(event.target!==playback)play(false);
});
// The active button's progress line is the clock. Stop when offscreen or hidden.
controls.addEventListener('animationend',event=>{
  if(event.animationName==='progress'&&event.target===choices[current]&&preview.classList.contains('playing')){
    show((current+1)%scenes.length);
  }
});
const observer=new IntersectionObserver(([entry])=>{
  preview.classList.toggle('in-view',entry.intersectionRatio>=.25);
},{threshold:.25});
observer.observe(preview);
document.addEventListener('visibilitychange',()=>preview.classList.toggle('inactive',document.hidden));
motion.addEventListener('change',()=>play(false));
controls.hidden=false;
show(0);
play(!motion.matches);

const links=[...document.querySelectorAll('.topics a')];
const examples=[...document.querySelectorAll('.trial-tour .examples')];
function chooseTopic(hash){
  const selected=links.find(link=>link.hash===hash)||links[0];
  for(const link of links){
    if(link===selected)link.setAttribute('aria-current','true');
    else link.removeAttribute('aria-current');
  }
  for(const group of examples)group.hidden='#'+group.id!==selected.hash;
}

function followLink(){
  chooseTopic(location.hash);
  if(location.hash==='#downloads')document.querySelector('#downloads').open=true;
}
for(const link of links){
  link.addEventListener('click',event=>{
    if(event.button||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
    // Keep the topic bar under the pointer as the examples change.
    event.preventDefault();
    history.replaceState(null,'',link.hash);
    chooseTopic(link.hash);
  });
}
followLink();
window.addEventListener('hashchange',followLink);
