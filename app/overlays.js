import {$,composing} from './ui.js';

// A notification action must not expire under a pointer, keyboard focus,
// or while the app is in the background. Never reuse an older undo handler.
export function notifications(){
  const toast=$('toast'),action=$('toast-undo');
  let callback=null,timer=0,hover=false;
  function clear(){
    clearTimeout(timer);
    callback=null;
    toast.hidden=true;
    hover=false;
  }
  function resume(){
    clearTimeout(timer);
    if(toast.hidden||document.hidden||hover||toast.contains(document.activeElement))return;
    timer=setTimeout(clear,callback?10000:4200);
  }
  toast.addEventListener('pointerenter',event=>{
    if(event.pointerType==='mouse'){hover=true;clearTimeout(timer);}
  });
  toast.addEventListener('pointerleave',()=>{hover=false;resume();});
  toast.addEventListener('focusin',()=>clearTimeout(timer));
  toast.addEventListener('focusout',()=>queueMicrotask(resume));
  document.addEventListener('visibilitychange',resume);
  return {
    get pending(){return callback;},
    take(){const fn=callback;clear();return fn;},
    show(message,fn,label='Undo'){
      if(!fn||fn!==callback)$('capture-view')?.remove();
      // Native dialogs make the rest of the document inert.
      const host=$('sheet').open?$('sheet'):document.body;
      if(toast.parentElement!==host)host.append(toast);
      callback=fn||null;
      $('toast-text').textContent=message;
      action.textContent=label;
      action.hidden=!callback;
      toast.hidden=false;
      resume();
    }
  };
}

export function openMenu(){
  const root=document.querySelector('dialog[open]')||document;
  return [...root.querySelectorAll('.action-disclosure[open]')].find(menu=>menu.getClientRects().length);
}
export function dismissMenu(){
  const menu=openMenu();
  if(!menu)return false;
  menu.open=false;
  menu.querySelector('summary').focus({preventScroll:true});
  return true;
}

// Keep overflow menus attached to their trigger and out of the phone dock.
// The writing palette is already contained by the full-width editor footer.
function fitMenu(menu) {
  const panel=menu.querySelector(':scope > .action-items,:scope > .calendar-tools');
  if(!panel||!menu.open||!panel.getClientRects().length)return;
  const rect=menu.getBoundingClientRect(), viewport=window.visualViewport;
  const top=viewport?.offsetTop||0, left=viewport?.offsetLeft||0;
  const right=left+(viewport?.width||document.documentElement.clientWidth);
  const bottom=top+(viewport?.height||innerHeight);
  const dock=document.querySelector('.mobile-dock');
  const dockTop=!menu.closest('dialog')&&dock.offsetHeight?dock.getBoundingClientRect().top:bottom;
  const above=rect.top-top-8, below=Math.min(bottom,dockTop)-rect.bottom-8;
  const flip=above>below&&panel.scrollHeight>below;
  const available=flip?above:below;
  const end=Math.min(right-8,Math.max(left+8+panel.offsetWidth,rect.right));
  menu.classList.toggle('above',flip);
  panel.style.setProperty('--menu-height',Math.max(64,Math.floor(available))+'px');
  panel.style.setProperty('--menu-end',(rect.right-end)+'px');
}

// Scroll events on an inner pane do not bubble to the window. Only
// subscribe while a disclosure is open and measure at most once per frame.
export function watchMenus(){
  let frame=0,active=null;
  function schedule(){
    if(!frame)frame=requestAnimationFrame(()=>{frame=0;if(active?.isConnected)fitMenu(active);else watch(null);});
  }
  function watch(menu){
    if(active===menu)return;
    active=menu;
    const listen=menu?'addEventListener':'removeEventListener';
    window[listen]('scroll',schedule,true);
    window[listen]('resize',schedule);
    window.visualViewport?.[listen]('resize',schedule);
    window.visualViewport?.[listen]('scroll',schedule);
    document.fonts[listen]('loadingdone',schedule);
  }
  new MutationObserver(changes=>{
    for(const {target} of changes){
      if(!target.matches('details.action-disclosure'))continue;
      if(target.open){
        if(active&&active!==target)active.open=false;
        watch(target);
        fitMenu(target);
      }else if(active===target)watch(null);
    }
  }).observe(document,{subtree:true,attributeFilter:['open']});
  // Native details already support Tab. Also support familiar menu navigation.
  document.addEventListener('keydown',e=>{
    if(e.defaultPrevented||composing(e)||e.altKey||e.metaKey||e.ctrlKey||e.shiftKey||
       !['ArrowUp','ArrowDown','Home','End'].includes(e.key))return;
    const menu=e.target.closest('.action-disclosure');
    if(!menu||!e.target.matches('summary,button')||!menu.querySelector('.action-items'))return;
    if(!menu.open&&['Home','End'].includes(e.key))return;
    menu.open=true;
    const items=[...menu.querySelectorAll('.action-items button:enabled')].filter(b=>b.getClientRects().length);
    if(!items.length)return;
    e.preventDefault();
    const i=items.indexOf(e.target);
    const next=e.key==='Home'?0:e.key==='End'?items.length-1:
      e.key==='ArrowDown'?(i+1)%items.length:i<=0?items.length-1:i-1;
    items[next].focus();
  });
}
