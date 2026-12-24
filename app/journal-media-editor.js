import {editText} from './rich-editor.js';
import {mediaParts,mediaToken} from './journal-media.js';

// For WebViews without field-sizing. Reuse this after late font swaps as
// line wrapping can change even when the editor width stays the same.
export function fitTextField(field){
  if(!field.getClientRects().length)return;
  field.style.height='auto';
  field.style.height=field.scrollHeight+'px';
}

export function journalCaret(master){
  const editor=master.closest('.journal-card').querySelector('.writing-bar').activeEditor;
  editor?.captureCaret(master);
  return master.selectionStart;
}

export function focusMediaCaret(master){
  const host=master.closest('.journal-card').querySelector('.journal-segments');
  if(host.hidden){master.visual?.focus();return;}
  const offset=master.selectionStart;
  const nodes=[...host.querySelectorAll('textarea')];
  const parts=mediaParts(master.value,[...host.querySelectorAll('[data-placed]')].map(node=>node.dataset.placed));
  let position=0,index=0;
  for(const part of parts){
    if(part.id){position+=mediaToken(part.id).length;continue;}
    const field=nodes[index++];
    if(offset<=position+part.text.length||field===nodes.at(-1)){
      const local=Math.max(0,Math.min(offset-position,field.value.length));
      field.setSelectionRange(local,local);field.visual?.focus();return;
    }
    position+=part.text.length;
  }
}

// The hidden field is the draft transport. Each editable block owns its own
// selection and undo stack, so a text operation can never swallow a media tile.
export function showMediaEditor(card,entry,editing,renderTile,setTile,update,parts) {
  const master=card.querySelector('.journal-text'),host=card.querySelector('.journal-segments');
  const bar=card.querySelector('.writing-bar');
  const hasMedia=editing&&parts.some(part=>part.id);
  master.parentElement.hidden=!editing||hasMedia;
  host.hidden=!hasMedia;
  const limit=()=>{card.querySelector('.journal-limit').hidden=false;};
  const clearSegments=()=>{
    if(!host.childElementCount)return;
    bar.closePicker?.();delete bar.activeEditor;
    for(const tile of host.querySelectorAll('[data-placed]'))setTile(tile,'');
    host.replaceChildren();delete host.body;
  };
  if(!hasMedia){
    clearSegments();
    if(editing){
      editText(master,bar,{formatted:!!entry.formatted,change:next=>update(master,next),limit});
      bar.activeEditor=master.visual;
    }else if(master.visual){
      bar.closePicker?.();
      master.visual.host.remove();delete master.visual;delete bar.activeEditor;
    }
    return;
  }
  const placed=parts.filter(part=>part.id).map(part=>part.id).join(',');
  if(host.body===master.value&&host.formatted===!!entry.formatted&&host.placed===placed){
    // An attachment can arrive independently of its text. Keep the editable
    // blocks and their native undo stacks while updating individual tiles.
    for(const tile of host.querySelectorAll('[data-placed]'))setTile(tile,renderTile(tile.dataset.placed));
    return;
  }
  clearSegments();
  bar.closePicker?.();delete bar.activeEditor;
  host.body=master.value;host.formatted=!!entry.formatted;host.placed=placed;
  const runs=[];
  function stitch(selected,next){
    let body='';
    // One formatting flag belongs to the entire entry. Encode untouched
    // plain runs as literals before the first formatted edit in any run.
    const promote=next&&!host.formatted,positions=[];
    for(const run of runs){
      if(run.id){if(body&&!body.endsWith('\n'))body+='\n';body+=mediaToken(run.id);continue;}
      const value=promote&&run!==selected?run.visual.formattedText():run.value;
      if(body&&!value.startsWith('\n'))body+='\n';
      positions.push([run,body.length,value]);
      body+=value;
    }
    if(body.length>master.maxLength)return false;
    for(const [run,offset,value] of positions){
      run.segmentOffset=offset;
      if(promote&&run!==selected)run.visual.adoptFormatted(value);
    }
    master.value=body;host.body=body;host.formatted=next;
    update(master,next);
  }
  let offset=0;
  for(const part of parts){
    if(part.id){
      const block=document.createElement('div');block.dataset.placed=part.id;
      block.className='journal-placed';runs.push(part);
      host.append(block);setTile(block,renderTile(part.id));
      offset+=mediaToken(part.id).length;continue;
    }
    const field=document.createElement('textarea');
    field.segmentOffset=offset;offset+=part.text.length;
    field.value=part.text;field.className='journal-segment';field.maxLength=master.maxLength;
    field.setAttribute('aria-label','Entry paragraph');
    for(const name of ['aria-describedby','spellcheck','autocapitalize','enterkeyhint']){
      if(master.hasAttribute(name))field.setAttribute(name,master.getAttribute(name));
    }
    runs.push(field);host.append(field);
    editText(field,bar,{formatted:host.formatted,change:next=>stitch(field,next),limit});
  }
}
