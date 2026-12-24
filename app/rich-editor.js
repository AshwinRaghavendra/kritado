import {editableBody,webAddress,plainText} from './journal-format.js';
import {typedFace} from './emoticons.js';
import {icon} from './ui.js';

// Keep the native editing host in charge of IME, spellcheck, selection and undo.
// Only the portable text representation reaches a task, draft or journal entry.
const actions=[
  ['bold','B','Bold','B'],['italic','I','Italic','I'],['underline','U','Underline','U'],
  ['strikeThrough','S','Strikethrough'],['heading','H','Heading'],
  ['insertUnorderedList','•≡','Bulleted list','Shift+8'],['insertOrderedList','1≡','Numbered list','Shift+7'],
  ['quote','❞','Quote'],['link','↗','Insert link','K'],['emoji','☺','Insert emoji'],
  ['undo','↶','Undo','Z'],['redo','↷','Redo','Shift+Z']
];
function buttonTitle(label,key){
  const modifier=/Mac|iPhone|iPad/.test(navigator.platform)?'⌘':'Ctrl+';
  return label+(key?' ('+modifier+key+')':'');
}
export function writingBar(){
  return '<div class="writing-bar" role="group" aria-label="Text formatting"><div class="writing-track">'+
    actions.map(([name,glyph,label,key])=>'<button type="button" class="quiet" data-rich="'+name+'" aria-label="'+label+'"'+
      (['link','emoji'].includes(name)?' aria-expanded="false"':'')+' title="'+buttonTitle(label,key)+'">'+glyph+'</button>').join('')+'</div>'+
    '<button type="button" class="quiet writing-scroll" hidden>'+icon('chevron-right')+'</button></div>';
}
const mark={B:'**',STRONG:'**',I:'*',EM:'*',U:'++',S:'~~',STRIKE:'~~',DEL:'~~'};
const block={DIV:'',P:'',H1:'# ',H2:'# ',H3:'## ',H4:'### ',BLOCKQUOTE:'> ',LI:'- ',UL:'',OL:''};
const literal=value=>value.replace(/([\\*\[\]])/g,'\\$1').replace(/(\+\+|~~)/g,'\\$1');

// Reapply block and inline styles on each authored line. WebViews may use
// one block with several breaks or a separate block for each line.
function serialize(root,formatted){
  const lines=[];
  let text='',prefix='',boundary=false;
  function end(){
    if(formatted&&!prefix)text=text.replace(/^(#{1,3}(?=\s)|[-+](?=\s)|>)/,'\\$1').replace(/^(\d+)\.(?=\s)/,'$1\\.');
    lines.push(prefix+text);text=prefix='';boundary=false;
  }
  function write(node,line='',ordinal){
    if(node.nodeType===3){
      const value=node.data.replace(/\u00a0/g,' ');
      if(!value)return;
      if(boundary)end();
      prefix=line;
      text+=formatted?literal(value):value;
      return;
    }
    if(node.nodeType!==1)return;
    const tag=node.tagName;
    if(tag==='BR'){
      if(node.nextSibling)end();
      return;
    }
    if(Object.hasOwn(block,tag)){
      if(boundary||text)end();
      const marker=ordinal===undefined?block[tag]:ordinal+'. ';
      let next=node.start;
      for(const child of node.childNodes)write(child,formatted?marker||line:'',tag==='OL'&&child.tagName==='LI'?next++:undefined);
      boundary=true;
      return;
    }
    if(boundary)end();
    const start=lines.length,index=text.length;
    for(const child of node.childNodes)write(child,line);
    if(!formatted)return;
    const href=tag==='A'&&webAddress(node.getAttribute('href'));
    let token=mark[tag]||'';
    if(tag==='SPAN'){
      const style=node.style;
      if(style.fontWeight==='bold'||Number(style.fontWeight)>=600)token+='**';
      if(style.fontStyle==='italic')token+='*';
      if(style.textDecorationLine.includes('line-through'))token+='~~';
      if(style.textDecorationLine.includes('underline'))token+='++';
    }
    if(!href&&!token)return;
    const wrap=(value,at)=>value.length<=at?value:value.slice(0,at)+(href?
      '['+value.slice(at)+']('+href+')':token+value.slice(at)+[...token].reverse().join(''));
    for(let i=start;i<lines.length;i++)lines[i]=wrap(lines[i],line.length+(i===start?index:0));
    text=wrap(text,lines.length===start?index:0);
  }
  for(const node of root.childNodes)write(node);
  end();
  return lines.join('\n');
}

function selectOffset(host,offset){
  const range=document.createRange();
  range.selectNodeContents(host);range.collapse(false);
  // The restored document uses one block per line, even for blank lines.
  // Count those before walking text, so a leading blank never splits an emoji.
  const blocks=host.querySelectorAll(':scope > :is(div,p,h2,h3,h4,blockquote),:scope > :is(ul,ol) > li');
  for(const block of blocks.length&&host.firstChild?.nodeType!==3?blocks:[host]){
    if(offset>block.textContent.length){offset-=block.textContent.length+1;continue;}
    const walker=document.createTreeWalker(block,NodeFilter.SHOW_TEXT);
    range.setStart(block,0);
    for(let node=walker.nextNode();node;node=walker.nextNode()){
      if(offset<=node.length){
        if(/[\uDC00-\uDFFF]/.test(node.data[offset]||''))offset++;
        range.setStart(node,offset);break;
      }
      offset-=node.length;
    }
    range.collapse(true);break;
  }
  const selection=getSelection();selection.removeAllRanges();selection.addRange(range);
}
function selectionIn(host){
  const selection=getSelection();
  return selection.rangeCount&&host.contains(selection.anchorNode)&&host.contains(selection.focusNode)?selection.getRangeAt(0):null;
}
// List commands in some WebViews move a collapsed caret to the beginning
// of a wrapped paragraph. Restore its text position before the next Enter.
function textPosition(host){
  const current=selectionIn(host);
  if(!current?.collapsed)return null;
  const prefix=current.cloneRange();
  prefix.selectNodeContents(host);prefix.setEnd(current.startContainer,current.startOffset);
  return prefix.toString().length;
}
function restorePosition(host,position){
  if(position===null||textPosition(host)===position)return;
  const walker=document.createTreeWalker(host,NodeFilter.SHOW_TEXT);
  for(let node=walker.nextNode();node;node=walker.nextNode()){
    if(position<=node.length){getSelection().collapse(node,position);return;}
    position-=node.length;
  }
}
function offsetOf(host,range,formatted){
  const fragment=range.cloneRange();
  fragment.selectNodeContents(host);fragment.setEnd(range.startContainer,range.startOffset);
  return serialize(fragment.cloneContents(),formatted).length;
}
function formatActive(host,action){
  if(action==='heading'||action==='quote'||action==='link'){
    const node=getSelection()?.anchorNode;
    const element=node?.nodeType===3?node.parentElement:node;
    return Boolean(element?.closest({heading:'h2,h3,h4',quote:'blockquote',link:'a'}[action]));
  }
  return document.queryCommandState(action);
}

function picker(bar,action,run,restore){
  bar.closePicker?.();
  const trigger=bar.querySelector('[data-rich="'+action+'"]'),popup=document.createElement('div');
  popup.className='writing-picker';
  popup.setAttribute('role','group');
  popup.setAttribute('aria-label',trigger.getAttribute('aria-label'));
  trigger.setAttribute('aria-expanded','true');
  bar.closePicker=()=>{
    delete bar.closePicker;
    trigger.setAttribute('aria-expanded','false');
    popup.remove();
  };
  const finish=()=>{bar.closePicker?.();restore();};
  popup.onfocusout=event=>{
    if(event.relatedTarget&&!popup.contains(event.relatedTarget))bar.closePicker?.();
  };
  if(action==='emoji'){
    for(const face of ['🙂','😃','😂','😊','😉','😞','😢','❤️','🙏','👍','🎉','✅','💡','⭐','🌱','📌']){
      const option=document.createElement('button');
      option.type='button';option.className='quiet';option.textContent=face;
      option.onclick=()=>{finish();run('insertText',face);};
      popup.append(option);
    }
  }else{
    popup.innerHTML='<input aria-label="Web address" placeholder="https://…" type="url" maxlength="2048" autocomplete="off"><button class="quiet" type="button">Apply link</button>';
    const input=popup.querySelector('input');
    popup.querySelector('button').onclick=()=>{
      const url=webAddress(input.value.trim());
      if(!url){input.setCustomValidity('Enter a valid HTTPS web address.');input.reportValidity();return;}
      finish();run('createLink',url);
    };
    input.oninput=()=>input.setCustomValidity('');
    input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();e.stopPropagation();popup.querySelector('button').click();}};
  }
  const cancel=document.createElement('button');
  cancel.type='button';cancel.className='quiet';cancel.textContent='Cancel';cancel.onclick=finish;popup.append(cancel);
  popup.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();finish();}};
  bar.after(popup);popup.firstElementChild.focus({preventScroll:true});
}

function attachBar(bar){
  if(bar.bound)return;
  bar.bound=true;
  const track=bar.querySelector('.writing-track'),scroll=bar.querySelector('.writing-scroll');
  function affordance(){
    scroll.hidden=track.scrollWidth<=bar.clientWidth-6;
    const atEnd=track.scrollLeft+track.clientWidth>=track.scrollWidth-2;
    scroll.classList.toggle('at-end',atEnd);
    const label=atEnd?'First formatting tools':'More formatting tools';
    scroll.setAttribute('aria-label',label);scroll.title=label;
  }
  new ResizeObserver(affordance).observe(bar);
  track.addEventListener('scroll',affordance);
  // A partially visible button can receive Tab focus without scrolling.
  // Move only the toolbar so the editor keeps its position and selection.
  track.addEventListener('focusin',event=>{
    const button=event.target.getBoundingClientRect(),view=track.getBoundingClientRect();
    if(button.left<view.left)track.scrollLeft-=Math.ceil(view.left-button.left);
    else if(button.right>view.right)track.scrollLeft+=Math.ceil(button.right-view.right);
  });
  scroll.onclick=()=>{
    if(scroll.classList.contains('at-end'))track.scrollLeft=0;
    else {
      const next=track.scrollLeft+Math.max(44,track.clientWidth-44);
      track.scrollLeft=next+track.clientWidth+44>=track.scrollWidth?track.scrollWidth:next;
    }
  };
  bar.addEventListener('mousedown',event=>event.preventDefault());
  bar.addEventListener('click',event=>{
    const button=event.target.closest('[data-rich]');
    if(button?.getAttribute('aria-expanded')==='true')bar.closePicker?.();
    else if(button)bar.activeEditor?.command(button.dataset.rich);
  });
}

export function editText(field,bar,{formatted,change,limit,placeholder=field.placeholder}){
  attachBar(bar);
  if(field.visual){
    field.visual.reset(formatted,placeholder);
    return;
  }
  const host=document.createElement('div');
  host.className='rich-input journal-rich';
  host.contentEditable='true';host.spellcheck=true;
  host.setAttribute('role','textbox');host.setAttribute('aria-multiline','true');
  host.setAttribute('aria-label',field.getAttribute('aria-label')||'Notes');
  for(const attr of ['aria-describedby','autocapitalize','enterkeyhint']){
    if(field.hasAttribute(attr))host.setAttribute(attr,field.getAttribute(attr));
  }
  field.classList.add('rich-source');field.tabIndex=-1;field.after(host);
  let last,rich=formatted,range=null,composing=false,converting=false,queued=false;
  const api=field.visual={host,reset,focus,command,
    formattedText:()=>serialize(host,true),
    captureCaret(master){
      // An authored-text offset is needed only for a saved draft or an insert.
      // Moving the caret updates the live Range without cloning the document.
      if(composing)return;
      const current=selectionIn(host);
      if(current)range=current.cloneRange();
      if(!range||!host.contains(range.startContainer))return;
      const local=Math.min(field.value.length,offsetOf(host,range,rich));
      if(field.selectionStart!==local||field.selectionEnd!==local)field.setSelectionRange(local,local);
      const start=(field.segmentOffset||0)+local;
      if(master!==field&&master.selectionStart!==start)master.setSelectionRange(start,start);
    },
    splitAtCaret(master){
      if(!rich||!range||!host.contains(range.startContainer))return;
      const offset=master.selectionStart-field.selectionStart;
      if(offset<0||!master.value.startsWith(field.value,offset))return;
      // A raw index can split a link or a formatting marker. Close and reopen
      // the active marks on each side of the new media block.
      const before=document.createRange(),after=document.createRange();
      before.selectNodeContents(host);before.setEnd(range.startContainer,range.startOffset);
      after.selectNodeContents(host);after.setStart(range.startContainer,range.startOffset);
      return [master.value.slice(0,offset)+serialize(before.cloneContents(),true),
        serialize(after.cloneContents(),true)+master.value.slice(offset+field.value.length)];
    },
    adoptFormatted(value){field.value=last=value;rich=true;}
  };
  if(!bar.activeEditor?.host.isConnected)bar.activeEditor=api;
  function reset(next,hint){
    host.dataset.placeholder=hint;
    if(last===field.value&&rich===next)return;
    last=field.value;rich=next;range=null;
    host.innerHTML=editableBody(last,rich);
  }
  function focus(){
    const cursor=field.selectionStart;
    host.focus({preventScroll:true});
    selectOffset(host,rich?plainText(field.value.slice(0,cursor)).length:cursor);
    remember();
  }
  function restore(){
    const current=range;
    host.focus({preventScroll:true});
    if(current&&host.contains(current.commonAncestorContainer)){
      const selection=getSelection();selection.removeAllRanges();selection.addRange(current);
    }
  }
  function remember(){
    const active=selectionIn(host);
    if(!active||composing)return;
    range=active.cloneRange();bar.activeEditor=api;
    for(const button of bar.querySelectorAll('[data-rich]')){
      const action=button.dataset.rich;
      if(['emoji','undo','redo'].includes(action))continue;
      const state=String(formatActive(host,action));
      if(button.getAttribute('aria-pressed')!==state)button.setAttribute('aria-pressed',state);
      if(action==='link'){
        const label=state==='true'?'Remove link':'Insert link';
        if(button.getAttribute('aria-label')!==label){
          button.setAttribute('aria-label',label);
          button.title=buttonTitle(label,'K');
        }
      }
    }
  }
  function sync(){
    const hasStyle=!!host.querySelector('strong,b,i,em,u,del,s,strike,ul,ol,blockquote,h1,h2,h3,h4,a,span[style]');
    const next=rich||hasStyle;
    const value=serialize(host,next);
    if(value===last&&next===rich)return;
    const previous=last,wasRich=rich;
    field.value=value;last=value;rich=next;
    if(value.length>field.maxLength||change(next)===false){
      field.value=last=previous;rich=wasRich;host.innerHTML=editableBody(previous,rich);range=null;
      field.setSelectionRange(previous.length,previous.length);focus();limit();return;
    }
  }
  function command(action,value){
    if(composing||!host.isConnected)return;
    const current=selectionIn(host);
    if(current&&document.activeElement===host)range=current.cloneRange();
    else restore();
    if(action==='link'&&formatActive(host,action))action='unlink';
    if(action==='link'||action==='emoji'){remember();picker(bar,action,command,restore);return;}
    if(action==='createLink'&&getSelection().isCollapsed){
      if(!document.execCommand('insertText',false,value))return;
      const sel=getSelection();
      if(sel.anchorNode.nodeType===3&&sel.anchorOffset>=value.length)sel.setBaseAndExtent(sel.anchorNode,sel.anchorOffset-value.length,sel.anchorNode,sel.anchorOffset);
    }
    if(action==='heading'||action==='quote'){
      value=formatActive(host,action)?'div':action==='heading'?'h3':'blockquote';
      action='formatBlock';
    }
    const lists=['insertOrderedList','insertUnorderedList'];
    const caret=action==='formatBlock'||lists.includes(action)?textPosition(host):null;
    // A saved line has one block style. Avoid browser-generated headings
    // wrapped around lists, which otherwise change on reopening the entry.
    if(action==='formatBlock'){
      const activeList=lists.find(name=>document.queryCommandState(name));
      if(activeList)document.execCommand(activeList,false,null);
    }else if(lists.includes(action)&&/^(h[234]|blockquote)$/i.test(document.queryCommandValue('formatBlock'))){
      document.execCommand('formatBlock',false,'div');
    }
    document.execCommand(action,false,value);
    restorePosition(host,caret);
    remember();
  }
  host.addEventListener('focus',()=>{bar.closePicker?.();bar.activeEditor=api;});
  host.addEventListener('selectionchange',remember);
  for(const name of ['keyup','pointerup','focusout'])host.addEventListener(name,remember);
  host.addEventListener('compositionstart',()=>{composing=true;});
  host.addEventListener('compositionend',()=>{composing=false;sync();remember();});
  host.addEventListener('input',e=>{
    if(composing||e.isComposing)return;
    sync();
    if(!queued){queued=true;queueMicrotask(()=>{queued=false;remember();});}
    if(converting||e.inputType!=='insertText'||!/[ !?,]$/.test(e.data||''))return;
    const r=selectionIn(host);
    if(!r?.collapsed||r.startContainer.nodeType!==3||r.startContainer.parentElement.closest('a,code,pre'))return;
    const face=typedFace(r.startContainer.data.slice(0,r.startOffset));
    if(!face)return;
    r.setStart(r.startContainer,r.startOffset-face.original.length);
    converting=true;
    try{document.execCommand('insertText',false,face.replacement);}finally{converting=false;}
  });
  // Neither pasted HTML nor dragged files may introduce active elements.
  host.addEventListener('drop',e=>e.preventDefault());
  host.addEventListener('paste',e=>{
    e.preventDefault();
    const text=e.clipboardData?.getData('text/plain');
    if(text)document.execCommand('insertText',false,text);
  });
  host.addEventListener('click',e=>{if(e.target.closest('a'))e.preventDefault();});
  host.addEventListener('keydown',e=>{
    if(e.isComposing||!(e.metaKey||e.ctrlKey)||e.altKey||e.ctrlKey&&!e.metaKey&&/Mac|iPhone|iPad|iPod/.test(navigator.platform))return;
    const key=e.key.toLowerCase(),action=e.shiftKey?
      ({Digit7:'insertOrderedList',Digit8:'insertUnorderedList',KeyZ:'redo',KeyX:'strikeThrough'}[e.code]):
      ({b:'bold',i:'italic',u:'underline',k:'link',z:'undo',y:'redo'}[key]);
    if(!action)return;
    e.preventDefault();e.stopPropagation();remember();command(action);
  });
  reset(formatted,placeholder);
}
