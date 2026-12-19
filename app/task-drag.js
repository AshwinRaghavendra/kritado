import {listHierarchy,scopedActive} from './agenda.js';

// Dragging and the Move menu use the same full list, even when only the first
// page or one section is visible. A branch inherits its root's visible section.
// Leave child links and their independent sections intact for later detachment.
export function planTaskMove(tasks,list,id,destination,order){
  const rows=tasks.filter(t=>t.listId===list.id);
  const {parents,children}=listHierarchy(rows);
  const roots=rows.filter(t=>scopedActive(t)&&!parents.has(t.id));
  const task=roots.find(t=>t.id===id);
  if(!task)return;
  const groups=new Map([['',[]],...(list.sections||[]).map(s=>[s.id,[]])]);
  const group=t=>groups.has(t.section)?t.section:'';
  const source=group(task), section=destination.section??source;
  const target=groups.get(section);
  if(!target)return;
  for(const row of roots)groups.get(group(row)).push(row);
  target.sort(order);
  const old=target.indexOf(task);
  if(old!==-1)target.splice(old,1);
  let at=target.length;
  if(destination.direction)at=old+destination.direction;
  else if(destination.anchor){
    at=target.findIndex(t=>t.id===destination.anchor);
    if(at===-1)return;
    if(destination.after)at++;
  }else if(destination.first)at=0;
  if(at===old||at<0||at>target.length)return;
  const manual=list.sort==='manual';
  // A section-only move respects automatic sorting. An exact position needs
  // Manual order. Freeze the current display order of the other groups too.
  const switchSort=!manual&&(source===section||!!destination.anchor);
  const moved={...task,section,rank:0};
  target.splice(at,0,moved);
  const changes=[];
  function rank(items){
    items.forEach((t,i)=>{
      if(t===moved||t.rank!==i+1)changes.push({...t,rank:i+1});
    });
  }
  if(manual||switchSort)rank(target);
  else changes.push(moved);
  if(switchSort){
    for(const group of groups.values())if(group!==target)rank(group.sort(order));
    for(const siblings of children.values())rank(siblings.sort(order));
  }
  return {changes,switchSort,section,position:at+1};
}

const titleSelector='[data-move-task] > .task-row > .task-body';

// Never move live nodes while a pointer is down. The original branch holds
// its space, and releasing outside a valid target leaves the data untouched.
export function enableTaskDrag(agenda,drop){
  let press,blockClick=false;
  const dock=document.querySelector('.mobile-dock');
  function finish(event){
    if(!press)return;
    const {timer,frame,source,ghost,indicator,group,button,pointerId}=press;
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    press=null;
    if(!ghost)return;
    blockClick=true;
    source.classList.remove('task-placeholder');
    document.body.classList.remove('task-dragging');
    ghost.remove();
    indicator.remove();
    group?.classList.remove('task-destination');
    if(button.hasPointerCapture(pointerId))button.releasePointerCapture(pointerId);
    if(event&&source.isConnected)drop(source.dataset.moveTask,event);
  }
  function cancel(){finish();}

  function targetAt(x,y,bottom){
    if(y<0||y>=bottom)return;
    const group=document.elementFromPoint(x,y)?.closest('[data-task-section]');
    if(!group)return;
    const section=group.dataset.taskSection;
    const box=group.getBoundingClientRect();
    const header=group.querySelector('.group-head').getBoundingClientRect();
    const branches=[...group.querySelectorAll('[data-move-task]')];
    const row=branches.find(r=>r.getBoundingClientRect().bottom>y)||branches.at(-1);
    if(!row||y<header.bottom){
      return {group,box,top:header.bottom,move:{section,first:true}};
    }
    if(row===press.source)return;
    const rect=row.getBoundingClientRect(),after=y>=rect.top+rect.height/2;
    return {group,box,top:after?rect.bottom:rect.top,move:{section,anchor:row.dataset.moveTask,after}};
  }
  function paint(){
    const {x,y,ghost,indicator,source}=press;
    if(!source.isConnected||!source.getClientRects().length||document.querySelector('dialog[open]'))return cancel();
    const bottom=dock?.offsetHeight?dock.getBoundingClientRect().top:innerHeight;
    const dest=targetAt(x,y,bottom);
    if(press.group!==dest?.group){
      press.group?.classList.remove('task-destination');
      press.group=dest?.group;
      press.group?.classList.add('task-destination');
    }
    indicator.hidden=!dest;
    if(dest){
      indicator.style.width=dest.box.width+'px';
      indicator.style.transform='translate('+dest.box.left+'px,'+(dest.top-1)+'px)';
    }
    const left=Math.max(6,Math.min(x-36,innerWidth-ghost.offsetWidth-6));
    const top=y>70?y-ghost.offsetHeight-12:y+18;
    ghost.style.transform='translate('+left+'px,'+top+'px)';
    const edge=58;
    const speed=y<edge?y-edge:y>bottom-edge?y-bottom+edge:0;
    if(speed&&press.moved&&x>=0&&x<innerWidth&&y>=0&&y<innerHeight){
      const previous=scrollY;
      window.scrollBy(0,Math.max(-16,Math.min(16,speed/3)));
      if(scrollY!==previous)press.frame=requestAnimationFrame(paint);
    }
  }
  function lift(){
    const {source,button,pointerId}=press;
    if(!source.isConnected)return cancel();
    try{button.setPointerCapture(pointerId);}catch{return cancel();}
    const overlay=className=>{
      const element=document.createElement('div');
      element.className=className;
      element.setAttribute('aria-hidden','true');
      document.body.append(element);
      return element;
    };
    press.ghost=overlay('task-lift');
    press.ghost.textContent=button.querySelector('.task-title').textContent;
    press.indicator=overlay('task-insertion');
    source.classList.add('task-placeholder');
    document.body.classList.add('task-dragging');
    paint();
  }
  document.addEventListener('pointerdown',event=>{
    blockClick=false;
    if(press)return cancel();
    const button=event.target.closest(titleSelector);
    if(!button||!agenda.contains(button)||!event.isPrimary||event.button!==0||event.ctrlKey)return;
    const source=button.closest('[data-move-task]');
    press={source,button,pointerId:event.pointerId,x:event.clientX,y:event.clientY,
      timer:setTimeout(lift,event.pointerType==='mouse'?250:380)};
  },true);
  document.addEventListener('pointermove',event=>{
    if(!press||press.pointerId!==event.pointerId)return;
    if(!press.ghost){
      if(Math.hypot(event.clientX-press.x,event.clientY-press.y)>9){
        cancel();
        blockClick=true;
      }
      return;
    }
    press.x=event.clientX;
    press.y=event.clientY;
    press.moved=true;
    cancelAnimationFrame(press.frame);
    press.frame=requestAnimationFrame(paint);
  });
  document.addEventListener('pointerup',event=>{
    if(!press||event.pointerId!==press.pointerId)return;
    const bottom=dock?.offsetHeight?dock.getBoundingClientRect().top:innerHeight;
    const dest=press.ghost&&press.moved&&targetAt(event.clientX,event.clientY,bottom);
    finish(dest?.move);
  });
  // Keep native touch scrolling until the hold has actually lifted a task.
  agenda.addEventListener('touchmove',event=>{
    if(press?.ghost&&event.cancelable)event.preventDefault();
  },{passive:false});
  agenda.addEventListener('contextmenu',event=>{
    if(press&&event.target.closest(titleSelector))event.preventDefault();
  });
  document.addEventListener('click',event=>{
    if(!blockClick||event.detail===0)return;
    blockClick=false;
    event.preventDefault();
    event.stopImmediatePropagation();
  },true);
  for(const type of ['pointercancel','lostpointercapture']){
    document.addEventListener(type,event=>{
      if(event.pointerId===press?.pointerId&&(type==='pointercancel'||event.target===press.button))cancel();
    });
  }
  document.addEventListener('keydown',event=>{
    if(press&&event.key==='Escape'){
      event.preventDefault();
      event.stopImmediatePropagation();
      blockClick=true;
      cancel();
    }
  },true);
  window.addEventListener('blur',cancel);
  window.addEventListener('pagehide',cancel);
  document.addEventListener('visibilitychange',cancel);
  return cancel;
}
