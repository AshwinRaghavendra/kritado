import {escape,icon} from './ui.js';

// A group is a view of its members, never a second saved copy of a list.
// Keep existing alphabetical workspaces stable until someone chooses an order.
export function listLayout(lists) {
  const compare=(a,b)=>(a.railRank||Infinity)-(b.railRank||Infinity)||a.name.localeCompare(b.name)||a.id.localeCompare(b.id);
  const pinned=[],root=[],groups=new Map();
  for(const list of lists){
    if(list.favorite)pinned.push(list);
    else if(!list.group)root.push(list);
    else{
      if(!groups.has(list.group)){
        const group={name:list.group,items:[]};
        groups.set(list.group,group);
        root.push(group);
      }
      groups.get(list.group).items.push(list);
    }
  }
  pinned.sort(compare);
  for(const group of groups.values())group.items.sort(compare);
  // Loose lists precede alphabetized groups in the original layout.
  const rank=row=>(row.items?.[0]||row).railRank||Infinity;
  root.sort((a,b)=>rank(a)-rank(b)||Number(!!a.items)-Number(!!b.items)||a.name.localeCompare(b.name)||(a.id||'').localeCompare(b.id||''));
  return {pinned,root};
}

const flatten=({pinned,root})=>pinned.concat(root.flatMap(row=>row.items||row));
export const orderedLists=lists=>flatten(listLayout(lists));

export function organizeLists(form,lists,color) {
  const original=new Map(lists);
  const layout=listLayout([...lists.values()].map(list=>({...list})));
  const {root,pinned}=layout;
  const box=form.querySelector('.order-rows'),status=form.querySelector('[role=status]');
  let rows=[],editing=null,moved=false;

  function render(focus,action='edit'){
    rows=[];
    const renderLevel=(siblings,inside=false)=>siblings.map((item,index)=>{
      const key=rows.push({item,index,siblings})-1,name=escape(item.name);
      const label=item.items?'group '+name:name;
      const arrow=(dir,title,edge)=>'<button type="button" class="icon" data-step="'+dir+'" aria-label="Move '+label+' '+title+'"'+(edge?' disabled':'')+'>'+icon('arrow-'+title)+'</button>';
      const glyph=item.items?icon('folder'):item.favorite?icon('bookmark'):'<i class="list-dot '+color(item.id)+'" aria-hidden="true"></i>';
      return '<div class="order-row'+(inside?' order-child':'')+(item.items?' order-group':'')+'" data-row="'+key+'">'+
        '<span'+(!item.items||siblings.length>1?' class="order-grip"':'')+' aria-hidden="true"></span>'+
        '<button type="button" data-step="edit" aria-expanded="false" aria-label="Edit '+label+'">'+glyph+'<span>'+name+'</span></button>'+
        arrow('up','up',index===0)+arrow('down','down',index===siblings.length-1)+'</div>'+
        (item.items?renderLevel(item.items,true):'');
    }).join('');
    box.innerHTML=(pinned.length?'<h3>Pinned</h3>'+renderLevel(pinned):'')+
      (pinned.length||root.some(row=>row.items)?'<h3 data-root>My lists</h3>':'')+renderLevel(root);
    if(focus){
      const row=box.querySelector('[data-row="'+rows.findIndex(row=>row.item===focus)+'"]');
      const target=row?.querySelector('[data-step="'+action+'"]:enabled')||row?.querySelector('[data-step=edit]');
      target?.focus({preventScroll:true});
      target?.scrollIntoView({block:'nearest'});
    }
  }
  function move(row,to){
    const {item,siblings,index}=row;
    if(to<0||to>=siblings.length||index===to)return;
    siblings.splice(index,1);siblings.splice(to,0,item);
    moved=true;
    render(item,to<index?'up':'down');
    status.textContent=item.name+' moved to position '+(to+1)+' of '+siblings.length;
  }

  function edit(row,element){
    const {item}=row;
    const groups=[...new Set(flatten(layout).map(list=>list.group).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
    const location=item.favorite?'pinned':item.group?'g'+groups.indexOf(item.group):'root';
    const choice=(value,label)=>'<option value="'+value+'"'+(location===value?' selected':'')+'>'+escape(label)+'</option>';
    const panel=document.createElement('div');
    panel.className='order-fields';
    panel.innerHTML='<label>'+(item.items?'Group':'List')+' name<input name="label" required maxlength="'+(item.items?50:70)+'" value="'+escape(item.name)+'"></label>'+
      (item.items?'':'<label>Move to<select name="location">'+choice('root','My lists (ungrouped)')+choice('pinned','Pinned')+
       groups.map((name,i)=>choice('g'+i,'Group · '+name)).join('')+choice('new','New group…')+'</select></label>'+
       '<label hidden>New group name<input name="newGroup" maxlength="50"></label>')+
      '<button type="button" class="quiet" data-step="done">Done</button>';
    element.after(panel);
    element.querySelector('[data-step=edit]').setAttribute('aria-expanded','true');
    const select=panel.querySelector('select'),group=panel.querySelector('[name=newGroup]');
    if(select)select.onchange=()=>{
      group.parentElement.hidden=select.value!=='new';
      group.required=select.value==='new';
      group.disabled=!group.required;
      group.setCustomValidity('');
      if(group.required)group.focus();
    };
    const input=panel.querySelector('[name=label]');
    editing={panel,row,input,group,groups,select,location};
    input.focus();input.select();
  }

  function acceptEdit(){
    if(!editing)return true;
    const {panel,row,input,group,groups,select,location}=editing;
    const {item,siblings,index}=row;
    const name=input.value.trim(),destination=select?.value;
    input.setCustomValidity(!name?'Enter a name.':item.items&&name!==item.name&&groups.includes(name)?'This group already exists.':'');
    if(destination==='new'){
      const label=group.value.trim();
      group.setCustomValidity(!label?'Enter a group name.':groups.includes(label)?'Choose this existing group from Move to.':'');
    }
    if(!form.reportValidity())return false;
    if(item.items){
      for(const list of flatten(layout))if(list.group===item.name)list.group=name;
    }else if(destination!==location){
      const newGroup=destination==='new'?group.value.trim():destination.startsWith('g')?groups[Number(destination.slice(1))]:'';
      item.favorite=destination==='pinned';
      if(!item.favorite)item.group=newGroup;
      siblings.splice(index,1);
      const empty=root.findIndex(row=>row.items?.length===0);
      if(empty>=0)root.splice(empty,1);
      if(newGroup){
        let parent=root.find(row=>row.items&&row.name===newGroup);
        if(!parent){parent={name:newGroup,items:[]};root.push(parent);}
        parent.items.push(item);
      }else (item.favorite?pinned:root).push(item);
      moved=true;
    }
    item.name=name;
    panel.remove();editing=null;
    return true;
  }

  box.oninput=event=>event.target.setCustomValidity?.('');
  box.onclick=event=>{
    const button=event.target.closest('[data-step]');
    if(!button)return;
    const action=button.dataset.step;
    const row=rows[button.closest('[data-row]')?.dataset.row];
    if(editing){
      const previous=editing.row.item;
      if(!acceptEdit())return;
      render(previous);
      if(!row||(row.item===previous&&action==='edit'))return;
    }
    const current=rows.find(r=>r.item===row.item);
    if(!current)return;
    if(action==='edit')edit(current,box.querySelector('[data-row="'+rows.indexOf(current)+'"]'));
    else move(current,current.index+(action==='up'?-1:1));
  };
  enableDrag(box,index=>editing?null:rows[index],(row,target,where)=>{
    const {item,siblings,index}=row;
    const into=where==='into';
    const dest=!target?root:into?target.item.items:target.siblings;
    let at=!target?0:into?dest.length:target.index+Number(where==='after');
    if(dest===siblings){move(row,at>index?at-1:at);return;}
    const parent=root.find(group=>group.items===dest);
    siblings.splice(index,1);
    dest.splice(at,0,item);
    const empty=root.findIndex(group=>group.items?.length===0);
    if(empty>=0)root.splice(empty,1);
    item.favorite=dest===pinned;
    if(!item.favorite)item.group=parent?.name||'';
    moved=true;
    render(item);
    status.textContent=item.name+' moved to '+(parent?.name||(item.favorite?'Pinned':'My lists'));
  });
  form.listUpdates=()=>{
    if(!acceptEdit())return null;
    const updates=[];
    flatten(layout).forEach((item,index)=>{
      const before=original.get(item.id),live=lists.get(item.id);
      const patch={};
      if(moved)item.railRank=index+1;
      for(const key of ['name','favorite','group','railRank']){
        if(item[key]===before[key])continue;
        if(!live||live[key]!==before[key])throw Error('Lists changed on another device. Reopen Edit to review them.');
        patch[key]=item[key];
      }
      if(Object.keys(patch).length)updates.push({kind:'list',value:{...live,...patch}});
    });
    return updates;
  };
  render();
}

// Only the grip captures touch. Swiping a name still scrolls a long collection.
function enableDrag(box,getRow,drop){
  box.onpointerdown=event=>{
    if(!event.isPrimary||event.button!==0||!event.target.closest('.order-grip'))return;
    const element=event.target.closest('[data-row]'),row=getRow(element.dataset.row);
    if(!row)return;
    const sheet=box.closest('dialog'),id=event.pointerId;
    const peers=[...box.querySelectorAll('[data-row],[data-root]')].filter(el=>
      !row.item.items||el.hasAttribute('data-row')&&getRow(el.dataset.row).siblings===row.siblings);
    let target,line,where,lastY=event.clientY,frame;
    box.setPointerCapture(id);
    element.classList.add('dragging');
    const clear=()=>line?.classList.remove('drop-before','drop-after','drop-into');
    function update(){
      const rect=sheet.getBoundingClientRect(),before=sheet.scrollTop;
      if(lastY<rect.top+44)sheet.scrollTop-=8;
      if(lastY>rect.bottom-84)sheet.scrollTop+=8;
      clear();
      const peer=peers.find(el=>el.getBoundingClientRect().bottom>lastY)||peers.at(-1);
      line=peer;
      target=peer.hasAttribute('data-root')?null:getRow(peer.dataset.row);
      const bounds=peer.getBoundingClientRect();
      where=!target||target.item.items&&!row.item.items?'into':
        lastY<bounds.top+bounds.height/2?'before':'after';
      if(where==='after'&&target.item.items){
        while(line.nextElementSibling?.classList.contains('order-child'))line=line.nextElementSibling;
      }
      if(target!==row)line.classList.add('drop-'+where);
      if(before!==sheet.scrollTop)frame=requestAnimationFrame(update);
    }
    box.onpointermove=e=>{
      if(e.pointerId!==id)return;
      lastY=e.clientY;cancelAnimationFrame(frame);update();
    };
    box.onlostpointercapture=box.onpointercancel=box.onpointerup=e=>{
      if(e.pointerId!==id)return;
      cancelAnimationFrame(frame);
      box.onpointermove=box.onlostpointercapture=box.onpointercancel=box.onpointerup=null;
      element.classList.remove('dragging');clear();
      if(e.type==='pointerup'&&line&&target!==row)drop(row,target,where);
    };
  };
}
