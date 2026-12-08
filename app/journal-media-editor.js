import {mediaParts,mediaToken} from './journal-media.js';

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
export function showMediaEditor(card,entry,editing,renderTile,observe,update) {
  const master=card.querySelector('.journal-text'), host=card.querySelector('.journal-segments');
  const parts=editing?mediaParts(entry.body,entry.attachments):[];
  const hasMedia=parts.some(part=>part.id);
  master.parentElement.hidden=!editing||hasMedia;
  host.hidden=!hasMedia;
  if(!hasMedia){host.replaceChildren();delete host.dataset.body;return;}
  const key=parts.filter(p=>p.id).map(p=>p.id).join('|');
  if(host.dataset.keys===key&&host.dataset.body===master.value)return;
  host.replaceChildren();
  host.dataset.keys=key;host.dataset.body=master.value;
  function stitch(selected,write) {
    let body='',caret=0,end=0;
    for(const node of host.children){
      if(node.tagName==='TEXTAREA'){
        if(node===selected){caret=body.length+node.selectionStart;end=body.length+node.selectionEnd;}
        body+=node.value;
      }else{
        if(body&&!body.endsWith('\n'))body+='\n';
        body+=mediaToken(node.dataset.placed);
        if(!node.nextElementSibling?.value.startsWith('\n'))body+='\n';
      }
    }
    if(write){
      if(body.length>master.maxLength){host.dataset.body='';update(master);master.closest('.journal-card').querySelector('.journal-limit').hidden=false;return;}
      master.value=body;host.dataset.body=body;update(master);
    }
    master.setSelectionRange(caret,end);
  }
  for(const part of parts){
    if(part.id){
      const block=document.createElement('div');block.dataset.placed=part.id;
      block.className='journal-placed';block.innerHTML=renderTile(part.id);host.append(block);observe(block);continue;
    }
    const field=document.createElement('textarea');field.value=part.text;field.rows=1;
    field.className='journal-segment';field.maxLength=master.maxLength;field.setAttribute('aria-label','Entry paragraph');
    const resize=()=>{field.style.height='auto';field.style.height=field.scrollHeight+'px';};
    for(const event of ['select','focus','keyup','pointerup'])field.addEventListener(event,()=>stitch(field,false));
    field.addEventListener('input',()=>{resize();stitch(field,true);});
    host.append(field);requestAnimationFrame(resize);
  }
}
