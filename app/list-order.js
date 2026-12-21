import {escape,icon} from './ui.js';
import {sameValue,undoTaskChange} from './model.js';
import {listGroupDetails} from './phase1.js';

// Older workspaces only have list.group. A pinned list retains its group but
// appears just once, in Pinned. A saved group can also have no members.
export function listLayout(lists,saved=[]) {
  const compare=(a,b)=>(a.railRank||Infinity)-(b.railRank||Infinity)||a.name.localeCompare(b.name)||a.id.localeCompare(b.id);
  const pinned=[],root=[],groups=new Map(saved.map(group=>[group.name,{...group,items:[]}]));
  for(const list of lists){
    if(list.group&&!groups.has(list.group))groups.set(list.group,{name:list.group,items:[]});
    if(list.favorite)pinned.push(list);
    else if(!list.group)root.push(list);
    else groups.get(list.group).items.push(list);
  }
  pinned.sort(compare);
  for(const group of groups.values()){group.items.sort(compare);root.push(group);}
  // Loose lists precede alphabetized groups in the original layout.
  const rank=row=>row.railRank||row.items?.[0]?.railRank||Infinity;
  root.sort((a,b)=>rank(a)-rank(b)||Number(!!a.items)-Number(!!b.items)||a.name.localeCompare(b.name)||(a.id||'').localeCompare(b.id||''));
  return {pinned,root};
}

const flatten=({pinned,root})=>pinned.concat(root.flatMap(row=>row.items||row));
export const orderedLists=(lists,groups)=>flatten(listLayout(lists,groups));

export function keepGroups(pref,...names){
  const groups=[...(pref.listGroups||[])];
  for(const name of names)if(name&&!groups.some(group=>group.name===name))groups.push({name});
  if(groups.length===(pref.listGroups?.length||0))return pref;
  return {...pref,listGroups:listGroupDetails(groups)};
}

// Treat a change to the hierarchy as one operation. Keep unrelated edits
// (e.g. a list's color or a different preference) when saving or undoing.
function sameHierarchy(before,live){
  return before.size===live.size&&[...before].every(([id,list])=>{
    const current=live.get(id);
    return current&&list.group===current.group&&!!list.favorite===!!current.favorite&&list.railRank===current.railRank;
  });
}

export function organizationUndo(changes,lists,pref){
  const expected=new Map(lists);
  let groups=pref.listGroups;
  const previous=changes.map(({kind,value})=>{
    if(kind==='settings'){groups=value.listGroups;return pref;}
    expected.set(value.id,value);
    return lists.get(value.id);
  });
  return (live,settings)=>{
    const error='Lists have changed. Reopen Edit to review them.';
    if(!sameHierarchy(expected,live)||!sameValue(groups,settings.listGroups))throw Error(error);
    return changes.map(({kind,value},index)=>{
      const restored=undoTaskChange(previous[index],value,kind==='settings'?settings:live.get(value.id));
      if(!restored)throw Error(error);
      return {kind,value:restored};
    });
  };
}

export function organizeLists(form,lists,color,pref,selectedGroup) {
  const original=new Map(lists);
  const layout=listLayout([...lists.values()].map(list=>({...list})),pref.listGroups);
  const {root,pinned}=layout;
  const box=form.querySelector('.order-rows'),status=form.querySelector('[role=status]');
  let rows=[],editing=null,moved=false;
  const groups=()=>root.filter(row=>row.items);
  const originalGroups=new Map(groups().map(row=>[row,row.name]));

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
      (pinned.length||root.some(row=>row.items)?'<h3 data-root>My lists</h3>':'')+renderLevel(root)+
      (!rows.length?'<p class="hint">No lists or groups left. Save to apply this change.</p>':'');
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

  function relocate(row,dest,at=dest.length){
    const {item,siblings,index}=row;
    siblings.splice(index,1);
    dest.splice(at,0,item);
    item.favorite=dest===pinned;
    if(!item.favorite)item.group=root.find(group=>group.items===dest)?.name||'';
    moved=true;
  }

  function removeGroup({item,index}){
    for(const list of flatten(layout))if(list.group===item.name)list.group='';
    root.splice(index,1,...item.items);
    editing=null;
    if(item.items.length)moved=true;
    const focus=root[index]||root.at(-1)||pinned.at(-1);
    render(focus);
    if(!focus)form.querySelector('[type=submit]').focus();
    status.textContent='Group removed. All lists and tasks kept. Save changes to apply.';
  }

  function edit(row,element){
    const {item}=row;
    const names=groups().map(group=>group.name).sort((a,b)=>a.localeCompare(b));
    const location=item.favorite?'pinned':item.group?'g'+names.indexOf(item.group):'root';
    const choice=(value,label)=>'<option value="'+value+'"'+(location===value?' selected':'')+'>'+escape(label)+'</option>';
    const panel=document.createElement('div');
    panel.className='order-fields';
    const available=item.items?flatten(layout).filter(list=>list.favorite||list.group!==item.name):[];
    panel.innerHTML='<label>'+(item.items?'Group':'List')+' name<input spellcheck="true" name="label" required maxlength="'+(item.items?50:70)+'" value="'+escape(item.name)+'"></label>'+
      (item.items?
       (available.length?'<label>Move a list here<select name="member"><option value="">Choose a list…</option>'+
         available.map((list,i)=>choice(i,list.name+(list.favorite?' (unpin)':list.group?' · '+list.group:''))).join('')+'</select></label>':'')+
       '<p class="hint">Removing this group keeps its lists and tasks. Pinned lists stay pinned.</p>'+
       '<button type="button" class="quiet danger" data-step="remove-group">Remove group</button>':
       '<label>Move to<select name="location">'+choice('root','My lists (ungrouped)')+choice('pinned','Pinned')+
       names.map((name,i)=>choice('g'+i,'Group · '+name)).join('')+choice('new','New group…')+'</select></label>'+
       '<label hidden>New group name<input spellcheck="true" name="newGroup" maxlength="50"></label>')+
      '<button type="button" class="quiet" data-step="done">Done</button>';
    element.after(panel);
    element.querySelector('[data-step=edit]').setAttribute('aria-expanded','true');
    const select=panel.querySelector('[name=location]'),group=panel.querySelector('[name=newGroup]');
    if(select)select.onchange=()=>{
      group.parentElement.hidden=select.value!=='new';
      group.required=select.value==='new';
      group.disabled=!group.required;
      group.setCustomValidity('');
      if(group.required)group.focus();
    };
    const input=panel.querySelector('[name=label]');
    editing={panel,row,input,group,names,select,location,available};
    input.focus();input.select();
  }

  function acceptEdit(){
    if(!editing)return true;
    const {panel,row,input,group,names,select,location,available}=editing;
    const {item}=row;
    const name=input.value.trim(),destination=select?.value;
    input.setCustomValidity(!name?'Enter a name.':item.items&&name!==item.name&&names.includes(name)?'This group already exists.':'');
    if(destination==='new'){
      const label=group.value.trim();
      group.setCustomValidity(!label?'Enter a group name.':names.includes(label)?'Choose this existing group from Move to.':'');
    }
    if(!form.reportValidity())return false;
    if(item.items){
      const member=available[panel.querySelector('[name=member]')?.value];
      if(member)relocate(rows.find(r=>r.item===member),item.items);
      for(const list of flatten(layout))if(list.group===item.name)list.group=name;
    }else if(destination!==location){
      const newGroup=destination==='new'?group.value.trim():destination.startsWith('g')?names[Number(destination.slice(1))]:'';
      if(newGroup){
        let parent=root.find(row=>row.items&&row.name===newGroup);
        if(!parent){parent={name:newGroup,items:[]};root.push(parent);}
        relocate(row,parent.items);
      }else relocate(row,destination==='pinned'?pinned:root);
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
      if(action==='remove-group'){removeGroup(editing.row);return;}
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
    relocate(row,dest,at);
    render(item);
    status.textContent=item.name+' moved to '+(item.favorite?'Pinned':item.group||'My lists');
  });
  form.listUpdates=livePref=>{
    if(!acceptEdit())return null;
    if(!sameHierarchy(original,lists)||!sameValue(pref.listGroups,livePref.listGroups))
      throw Error('Lists changed on another device. Reopen Edit to review them.');
    const updates=[];
    if(moved){
      let position=0;
      for(const row of [...pinned,...root]){
        row.railRank=++position;
        for(const list of row.items||[])list.railRank=++position;
      }
    }
    const saved=groups();
    if(moved||originalGroups.size!==saved.length||saved.some(row=>originalGroups.get(row)!==row.name)){
      form.groupOrigins=new Map(saved.map(row=>[row.name,originalGroups.get(row)]));
      const next=listGroupDetails(saved);
      if(!sameValue(livePref.listGroups||[],next)){
        const value={...livePref,listGroups:next};
        if(!next.length)delete value.listGroups;
        updates.push({kind:'settings',value});
      }
    }
    flatten(layout).forEach(item=>{
      const before=original.get(item.id),live=lists.get(item.id);
      const patch={};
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
  if(selectedGroup){
    const index=rows.findIndex(({item})=>item.items&&item.name===selectedGroup);
    if(index>=0)edit(rows[index],box.querySelector('[data-row="'+index+'"]'));
  }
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
