import {mediaParts,mediaToken} from './journal-media.js';

// For WebViews without field-sizing. Reuse this after late font swaps as
// line wrapping can change even when the editor width stays the same.
export function fitTextField(field){
  if(!field.getClientRects().length)return;
  field.style.height='auto';
  field.style.height=field.scrollHeight+'px';
}

// Text edits and formatting operate only inside the selected paragraph. Keep
// attachment markers on their own lines, even when Select all includes a break.
function joinSegments(field,text=field.value){
  let body='',offset=0;
  for(const node of field.parentElement.children){
    if(node.tagName==='TEXTAREA'){
      const value=node===field?text:node.value;
      if(node.previousElementSibling&&!value.startsWith('\n'))body+='\n';
      if(node===field)offset=body.length;
      body+=value;
    }else{
      if(body&&!body.endsWith('\n'))body+='\n';
      body+=mediaToken(node.dataset.placed);
    }
  }
  return {body,offset};
}

export function formatWriting(master,transform){
  const host=master.closest('.journal-card').querySelector('.journal-segments');
  if(host.hidden)return transform(master);
  const field=host.selectedField||host.querySelector('textarea');
  const start=field.previousElementSibling&&field.value.startsWith('\n')?1:0;
  const end=field.value.length-(field.nextElementSibling&&field.value.endsWith('\n')?1:0);
  const selectionStart=Math.max(start,Math.min(end,field.selectionStart));
  const selectionEnd=Math.max(selectionStart,Math.min(end,field.selectionEnd));
  const change=transform({value:field.value,selectionStart,selectionEnd});
  const {body,offset}=joinSegments(field,change.body);
  return {body,caret:offset+change.caret};
}

export function focusMediaCaret(master){
  const host=master.closest('.journal-card').querySelector('.journal-segments');
  if(host.hidden){master.focus({preventScroll:true});return;}
  const offset=master.selectionStart;
  const nodes=[...host.querySelectorAll('textarea')];
  const parts=mediaParts(master.value,[...host.querySelectorAll('[data-placed]')].map(node=>node.dataset.placed));
  let position=0,index=0;
  for(const part of parts){
    if(part.id){position+=mediaToken(part.id).length;continue;}
    const field=nodes[index++];
    if(offset<=position+part.text.length||field===nodes.at(-1)){
      const local=Math.max(0,Math.min(offset-position,field.value.length));
      field.setSelectionRange(local,local);field.focus({preventScroll:true});return;
    }
    position+=part.text.length;
  }
}

// Each editable run remains a native textarea, including its IME and selection.
export function showMediaEditor(card,entry,editing,renderTile,observe,update,parts) {
  const master=card.querySelector('.journal-text'), host=card.querySelector('.journal-segments');
  const hasMedia=editing&&parts.some(part=>part.id);
  master.parentElement.hidden=!editing||hasMedia;
  host.hidden=!hasMedia;
  if(!hasMedia){host.replaceChildren();delete host.dataset.body;delete host.selectedField;return;}
  // A fixed height from the previous orientation clips text on narrow screens.
  // Use native content sizing where possible and measure only on older WebViews.
  const legacy=!CSS.supports('field-sizing','content');
  if(legacy&&!host.resizeObserver){
    let width=0;
    host.resizeObserver=new ResizeObserver(([{contentRect}])=>{
      if(width===contentRect.width)return;
      width=contentRect.width;
      host.querySelectorAll('textarea').forEach(fitTextField);
    });
    host.resizeObserver.observe(host);
  }
  const key=parts.filter(p=>p.id).map(p=>p.id).join('|');
  if(host.dataset.keys===key&&host.dataset.body===master.value)return;
  host.replaceChildren();
  delete host.selectedField;
  host.dataset.keys=key;host.dataset.body=master.value;
  function stitch(selected,write) {
    if(selected.parentElement!==host)return;
    host.selectedField=selected;
    const {body,offset}=joinSegments(selected);
    if(write){
      if(body.length>master.maxLength){host.dataset.body='';update(master);master.closest('.journal-card').querySelector('.journal-limit').hidden=false;return;}
      master.value=body;host.dataset.body=body;update(master);
    }
    master.setSelectionRange(offset+selected.selectionStart,offset+selected.selectionEnd);
  }
  for(const part of parts){
    if(part.id){
      const block=document.createElement('div');block.dataset.placed=part.id;
      block.className='journal-placed';block.innerHTML=renderTile(part.id);host.append(block);observe(block);continue;
    }
    const field=document.createElement('textarea');field.value=part.text;field.rows=1;
    field.className='journal-segment';field.maxLength=master.maxLength;field.setAttribute('aria-label','Entry paragraph');
    for(const name of ['aria-describedby','spellcheck','autocapitalize','enterkeyhint']){
      if(master.hasAttribute(name))field.setAttribute(name,master.getAttribute(name));
    }
    for(const event of ['select','focus','keyup','pointerup'])field.addEventListener(event,()=>stitch(field,false));
    field.addEventListener('input',()=>{if(legacy)fitTextField(field);stitch(field,true);});
    host.append(field);if(legacy)requestAnimationFrame(()=>fitTextField(field));
  }
}
