import {$,escape,composing,icon} from './ui.js';
import {journalKey} from './journal.js';

// Device-only view state. Never store search terms, titles or entry contents.
export function createBookNavigation({render,selectChapter,matches}){
  const wide=matchMedia('(min-width: 1080px) and (min-height: 520px)');
  const pane=$('journal-pane'),host=$('journal-books');
  const chapter=id=>host.querySelector('.book-chapters [data-id="'+CSS.escape(id)+'"][data-book-action=chapter]');
  let book='',current='',focused=false,query='',reader=null;
  const offsets=new Map();
  let scrollTimer;
  function flushOffsets(){
    clearTimeout(scrollTimer);scrollTimer=0;
    for(const [key,value] of offsets)set(key,value);
  }
  function scrollOffset(key,value){
    offsets.set(key,Math.round(value||0));
    if(!scrollTimer)scrollTimer=setTimeout(flushOffsets,250);
  }
  window.addEventListener('pagehide',flushOffsets);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)flushOffsets();});
  function get(key){
    if(offsets.has(key))return offsets.get(key);
    try{return localStorage.getItem('kritado.book.'+key)||'';}catch{return '';}
  }
  function set(key,value){
    offsets.delete(key);
    try{
      if(value)localStorage.setItem('kritado.book.'+key,String(value));
      else localStorage.removeItem('kritado.book.'+key);
    }catch{/* Storage can be unavailable or full. Navigation must still work. */}
  }
  const position=id=>get('position.'+id);
  const listKey=()=>(wide.matches?'list.':'contents.')+book;
  function rememberList(){
    if(!book||book!==host.dataset.book||host.hidden||pane.hidden||!host.getClientRects().length||query)return;
    scrollOffset(listKey(),wide.matches?$('book-pages')?.scrollTop:window.scrollY);
  }
  function restoreList(){
    const top=Number(get(listKey()))||0;
    if(wide.matches){if($('book-pages'))$('book-pages').scrollTop=top;}
    else window.scrollTo(0,top);
  }
  function open(id){
    rememberList();
    trackReader('',false);
    if(query&&$('book-search')){
      $('book-search').value=query='';filter();
    }
    book=id;query='';focused=false;
    if(id)set('last',id);
  }
  function forget({id,entries}){
    if(get('last')===id)set('last','');
    for(const prefix of ['position.','list.','contents.'])set(prefix+id,'');
    for(const chapterId of Object.keys(entries||{}))set('reader.'+id+'.'+chapterId,'');
  }
  function listOrigin(id){
    rememberList();
    const row=chapter(id);
    if(!wide.matches&&row?.getClientRects().length)return {id,top:row.getBoundingClientRect().top};
  }
  function returnToList(id,origin){
    const anchor=origin&&chapter(origin.id);
    if(!wide.matches&&anchor?.getClientRects().length){
      window.scrollBy(0,anchor.getBoundingClientRect().top-origin.top);
    }
    const row=chapter(id)||host.querySelector('.book-unfiled [data-id="'+CSS.escape(id)+'"]');
    const target=row?.getClientRects().length?row:$('book-search')||$('journal-books-heading');
    target?.focus({preventScroll:true});
    if(wide.matches)target?.scrollIntoView({block:'nearest'});
  }
  function remember(id){
    if(position(book)!==id)set('position.'+book,id);
  }
  function hide(){
    host.hidden=true;
    current='';focused=false;
    pane.classList.remove('book-spread','book-focused');
    trackReader('',false);
  }
  function trackReader(id,editing){
    const page=id&&!editing?$('journal-entries').querySelector('.journal-page-scroll'):null;
    if(reader===page)return;
    if(reader)reader.onscroll=null;
    reader=page;
    if(!page)return;
    const key='reader.'+book+'.'+id;
    page.scrollTop=Number(get(key))||0;
    page.onscroll=()=>{
      if(page.getClientRects().length)scrollOffset(key,page.scrollTop);
    };
  }

  function filter(){
    const field=$('book-search');
    if(!field)return;
    const term=journalKey(query.trim());
    let count=0;
    for(const row of host.querySelectorAll('.book-chapters li')){
      const inText=term&&!journalKey(row.querySelector('.chapter-text').textContent).includes(term);
      row.hidden=!!inText&&!matches(row.querySelector('.book-chapter').dataset.id,term);
      row.classList.toggle('content-match',!!inText&&!row.hidden);
      if(!row.hidden)count++;
    }
    const status=$('book-results');
    status.hidden=!term;
    status.textContent=count?count+(count===1?' matching page':' matching pages'):'No matches in this book.';
  }
  host.oninput=event=>{
    if(event.target.id!=='book-search')return;
    if(!query)rememberList();
    query=event.target.value;
    filter();
    if(query)$('book-pages').scrollTop=0;
    else if(wide.matches)restoreList();
  };
  host.addEventListener('scroll',event=>{
    if(event.target.id==='book-pages'&&wide.matches)rememberList();
  },true);
  host.addEventListener('keydown',event=>{
    if(composing(event)||event.altKey||event.metaKey||event.ctrlKey||event.shiftKey)return;
    const field=event.target.id==='book-search';
    const row=event.target.closest('.book-chapters .book-chapter');
    if(field&&event.key==='Escape'&&query){
      event.preventDefault();event.stopPropagation();
      event.target.value=query='';filter();
      if(wide.matches)restoreList();
      return;
    }
    if(!row&&!(field&&['ArrowDown','Enter'].includes(event.key)))return;
    if(row&&!['Home','End','ArrowDown','ArrowUp'].includes(event.key))return;
    event.preventDefault();
    const rows=[...host.querySelectorAll('.book-chapters li:not([hidden]) .book-chapter')];
    const index=rows.indexOf(row);
    if(row&&index===0&&event.key==='ArrowUp'&&$('book-search')){
      $('book-search').focus();return;
    }
    const target=rows[{Home:0,End:rows.length-1,Enter:0,ArrowDown:index+1,ArrowUp:index-1}[event.key]];
    if(!target)return;
    if(field?event.key==='Enter':wide.matches)selectChapter(target.dataset.id);
    else target.focus();
  });

  // Preferred widths belong to this device. Only clamp the rendered widths
  // when a window moves to a smaller screen so a larger window recovers them.
  const shell=pane.closest('.shell'),rail=$('rail');
  const widths={},columns={rail:'rail',shelf:'book-shelf',pages:'book-contents'};
  const controls=document.createElement('div');
  controls.className='pane-controls';
  controls.setAttribute('role','group');
  controls.setAttribute('aria-label','Workspace layout');
  shell.querySelector('.topbar').prepend(controls);
  function toggle(name,label,markup){
    const button=document.createElement('button');
    button.type='button';button.className='quiet';button.dataset.pane=name;
    button.innerHTML=markup;
    const size=name==='expand',key=(size?'wide.':'hidden.')+name;
    button.setAttribute('aria-controls',size?'workspace':columns[name]);
    function show(enabled){
      const visible=size?enabled:!enabled;
      shell.classList.toggle('pane-'+name,enabled);
      const action=size?(enabled?'Use comfortable width':'Use full width'):(visible?'Hide ':'Show ')+label;
      button.setAttribute('aria-label',action);
      button.title=action;
      button.setAttribute(size?'aria-pressed':'aria-expanded',String(visible));
    }
    show(get(key)==='1');
    button.onclick=()=>{
      const next=!shell.classList.contains('pane-'+name);
      show(next);set(key,next?'1':'');layout();
    };
    controls.append(button);
  }
  function separator(name,label){
    return '<div role="separator" tabindex="0" aria-orientation="vertical" aria-label="'+escape(label)+
      '" aria-controls="'+columns[name]+'" title="Drag to resize · Double-click to reset" data-resize="'+name+'"></div>';
  }
  for(const name of Object.keys(columns))widths[name]=Number(get('width.'+name))||0;
  rail.insertAdjacentHTML('beforeend',separator('rail','Sidebar width'));
  toggle('rail','sidebar','<svg class="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/></svg>');
  toggle('shelf','book list',icon('book-open')+'Books');
  toggle('pages','page list',icon('list-checks')+'Pages');
  toggle('expand','','<svg class="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><path d="M3 5v14M21 5v14M6 12h12m-9-3-3 3 3 3m6-6 3 3-3 3"/></svg>');
  const hidden=name=>shell.classList.contains('pane-'+name);
  function fit(name,min,max,initial){
    if(hidden(name))return 0;
    const handle=shell.querySelector('[data-resize='+name+']');
    if(!handle)return 0;
    max=Math.max(min,Math.floor(max));
    const width=Math.round(Math.max(min,Math.min(max,widths[name]||initial)));
    shell.style.setProperty('--book-'+name+'-width',width+'px');
    handle.setAttribute('aria-valuemin',min);handle.setAttribute('aria-valuemax',max);
    handle.setAttribute('aria-valuenow',width);handle.setAttribute('aria-valuetext',width+' pixels');
    return width;
  }
  function layout(){
    const screen=shell.clientWidth;
    if(screen<=690||focused)return;
    const reserve=wide.matches?790:Math.min(660,screen*.63);
    fit('rail',220,screen-reserve,Math.min(340,Math.max(240,screen*.19)));
    if(!pane.classList.contains('book-spread'))return;
    const width=pane.clientWidth;
    const room=width-340-(hidden('shelf')?0:12)-(hidden('pages')?0:12);
    const left=fit('shelf',160,room-(hidden('pages')?0:220),Math.max(200,width*.21));
    fit('pages',220,room-left,Math.max(260,width*.29));
  }
  function resize(handle,width,save){
    const name=handle.dataset.resize;
    widths[name]=Math.min(Number(handle.getAttribute('aria-valuemax')),Math.max(Number(handle.getAttribute('aria-valuemin')),width));
    layout();
    if(save)set('width.'+name,widths[name]);
  }
  shell.addEventListener('pointerdown',event=>{
    const handle=event.target.closest('[data-resize]');
    if(!handle||event.button!==0)return;
    const start=event.clientX,width=Number(handle.getAttribute('aria-valuenow'));
    handle.setPointerCapture(event.pointerId);
    handle.onpointermove=e=>resize(handle,width+e.clientX-start,false);
    handle.onlostpointercapture=()=>{
      handle.onpointermove=null;
      set('width.'+handle.dataset.resize,widths[handle.dataset.resize]);
    };
  });
  shell.addEventListener('keydown',event=>{
    const handle=event.target.closest('[data-resize]');
    if(!handle||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
    event.preventDefault();
    const width=Number(handle.getAttribute('aria-valuenow'));
    resize(handle,{ArrowLeft:width-16,ArrowRight:width+16,Home:0,End:Infinity}[event.key],true);
  });
  shell.addEventListener('dblclick',event=>{
    const handle=event.target.closest('[data-resize]');
    if(!handle)return;
    widths[handle.dataset.resize]=0;set('width.'+handle.dataset.resize,'');layout();
  });
  wide.addEventListener('change',()=>{
    focused=false;
    // Resizing must not turn the contents list into a selected page.
    if(!pane.hidden&&current)render();
  });
  window.addEventListener('resize',layout);
  layout();
  function update(id,editing,rebuilt,refresh=true){
    const opening=book!==host.dataset.book||!current;
    const changed=opening||id!==current;
    host.dataset.book=book;current=id;
    if(!id)focused=false;
    pane.classList.toggle('book-spread',wide.matches&&!!id&&!!book);
    pane.classList.toggle('book-focused',focused);
    host.hidden=!!id&&(!wide.matches||focused||!book);
    if(query&&$('book-search')){if(rebuilt)$('book-search').value=query;if(refresh)filter();}
    else if(rebuilt&&wide.matches)restoreList();
    if(rebuilt||changed){
      host.querySelector('.book-chapter[aria-current]')?.removeAttribute('aria-current');
      const selected=chapter(id||position(book));
      selected?.setAttribute('aria-current','page');
      if(changed&&wide.matches&&id&&!focused&&!(opening&&get(listKey())))selected?.scrollIntoView({block:'nearest'});
    }
    layout();
    trackReader(id,editing);
  }
  function toggleFocus(){
    focused=!focused;render();
    pane.querySelector('[data-action=book-focus]')?.focus({preventScroll:true});
  }
  return {open,forget,remember,position,restoreList,listOrigin,returnToList,update,separator,toggleFocus,hide,
    get wide(){return wide.matches;},get focused(){return focused;},get last(){return get('last');}};
}
