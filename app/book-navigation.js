import {$,escape,composing} from './ui.js';

// Device-only view state. Never store search terms, titles or entry contents.
export function createBookNavigation({render,selectChapter}){
  const wide=matchMedia('(min-width: 1080px) and (min-height: 520px)');
  const pane=$('journal-pane'),host=$('journal-books');
  const chapter=id=>host.querySelector('.book-chapters [data-id="'+CSS.escape(id)+'"][data-book-action=chapter]');
  let book='',current='',focused=false,query='',reader=null;
  function get(key){
    try{return localStorage.getItem('kritado.book.'+key)||'';}catch{return '';}
  }
  function set(key,value){
    try{
      if(value)localStorage.setItem('kritado.book.'+key,String(value));
      else localStorage.removeItem('kritado.book.'+key);
    }catch{/* Storage can be unavailable or full. Navigation must still work. */}
  }
  const position=id=>get('position.'+id);
  const listKey=()=>(wide.matches?'list.':'contents.')+book;
  function rememberList(){
    if(!book||book!==host.dataset.book||host.hidden||pane.hidden||!host.getClientRects().length||query)return;
    set(listKey(),wide.matches?$('book-pages')?.scrollTop:window.scrollY);
  }
  function restoreList(){
    const top=Number(get(listKey()))||0;
    if(wide.matches){if($('book-pages'))$('book-pages').scrollTop=top;}
    else window.scrollTo(0,top);
  }
  function open(id){
    rememberList();
    trackReader('',false);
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
      if(page.getClientRects().length)set(key,Math.round(page.scrollTop));
    };
  }

  function filter(){
    const field=$('book-search');
    if(!field)return;
    const term=query.trim().normalize().toLocaleLowerCase();
    let count=0;
    for(const row of host.querySelectorAll('.book-chapters li')){
      row.hidden=!!term&&!row.querySelector('.chapter-text').textContent.normalize().toLocaleLowerCase().includes(term);
      if(!row.hidden)count++;
    }
    const status=$('book-results');
    status.hidden=!term;
    status.textContent=count?count+(count===1?' matching page':' matching pages'):'No matching page titles.';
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
    const target=rows[{Home:0,End:rows.length-1,Enter:0,ArrowDown:index+1,ArrowUp:index-1}[event.key]];
    if(!target)return;
    if(wide.matches||event.key==='Enter')selectChapter(target.dataset.id);
    else target.focus();
  });

  // Both dividers support a pointer, keyboard, or a reset by double click.
  const limits={shelf:[152,200,360],pages:[212,260,460]};
  const widths={};
  for(const [name,[,initial]] of Object.entries(limits))widths[name]=Number(get('width.'+name))||initial;
  function separator(name,label){
    return '<div role="separator" tabindex="0" aria-orientation="vertical" aria-label="'+escape(label)+
      '" aria-controls="book-'+name+'" data-resize="'+name+'"></div>';
  }
  function layout(){
    if(!pane.classList.contains('book-spread')||focused)return;
    const room=pane.clientWidth-24-340;
    let remaining=room;
    for(const [name,[min,,cap]] of Object.entries(limits)){
      const handle=host.querySelector('[data-resize='+name+']');
      if(!handle)return;
      const max=Math.max(min,Math.min(cap,remaining-(name==='shelf'?limits.pages[0]:0)));
      const width=Math.round(Math.max(min,Math.min(max,widths[name])));
      remaining-=width;
      pane.style.setProperty('--book-'+name+'-width',width+'px');
      handle.setAttribute('aria-valuemin',min);handle.setAttribute('aria-valuemax',max);
      handle.setAttribute('aria-valuenow',width);handle.setAttribute('aria-valuetext',width+' pixels');
    }
  }
  function resize(handle,width,save){
    const name=handle.dataset.resize;
    widths[name]=Math.min(Number(handle.getAttribute('aria-valuemax')),Math.max(Number(handle.getAttribute('aria-valuemin')),width));
    layout();
    if(save)set('width.'+name,widths[name]);
  }
  host.addEventListener('pointerdown',event=>{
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
  host.addEventListener('keydown',event=>{
    const handle=event.target.closest('[data-resize]');
    if(!handle||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
    event.preventDefault();
    const width=Number(handle.getAttribute('aria-valuenow'));
    resize(handle,{ArrowLeft:width-16,ArrowRight:width+16,Home:0,End:Infinity}[event.key],true);
  });
  host.ondblclick=event=>{
    const handle=event.target.closest('[data-resize]');
    if(handle)resize(handle,limits[handle.dataset.resize][1],true);
  };
  wide.addEventListener('change',()=>{
    focused=false;
    // Resizing must not turn the contents list into a selected page.
    if(!pane.hidden&&current)render();
  });
  window.addEventListener('resize',layout);
  function update(id,editing,rebuilt){
    const opening=book!==host.dataset.book||!current;
    const changed=opening||id!==current;
    host.dataset.book=book;current=id;
    if(!id)focused=false;
    pane.classList.toggle('book-spread',wide.matches&&!!id);
    pane.classList.toggle('book-focused',focused);
    host.hidden=!!id&&(!wide.matches||focused);
    if(rebuilt){
      if(query&&$('book-search')){$('book-search').value=query;filter();}
      if(!query&&wide.matches)restoreList();
    }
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
