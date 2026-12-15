import {$,escape,fmt,formError,icon} from './ui.js';
import {boundedText,MAX_BOOK_ENTRIES} from './phase1.js';

import {mediaText} from './journal-media.js';
import {chapterMarker,heading} from './shared-copy.js';

const rankStep=1024;
const compareId=(a,b)=>a<b?-1:a>b?1:0;
export function chapterTitle(entry){
  if(entry.title?.trim())return entry.title.trim();
  const body=mediaText(entry,()=>null);
  const title=body.replace(/^\[Attachment\]\s*/gm,'').trim().split('\n',1)[0].slice(0,120);
  return title||(entry.attachments?.length?'Attached media':'Untitled entry');
}
const orderedIds=entries=>Object.keys(entries).sort((a,b)=>entries[a]-entries[b]||compareId(a,b));
const normalizedRanks=ids=>Object.fromEntries(ids.map((id,index)=>[id,(index+1)*rankStep]));
const sortedBooks=books=>[...books.values()].sort((a,b)=>a.name.localeCompare(b.name)||compareId(a.id,b.id));

export function chaptersInBook(journals,book){
  return orderedIds(book.entries||{}).map(id=>journals.get(id)).filter(entry=>entry&&!entry.deleted);
}

export function bookMarkdown(book,journals){
  const chapters=chaptersInBook(journals,book);
  const marker=chapterMarker(chapters.map(entry=>entry.body||''));
  function* parts(){
    yield '# '+heading(book.name)+'\n';
    for(const chapter of chapters){
      yield '\n'+marker+'## '+heading(chapterTitle(chapter))+'\n\n';
      yield mediaText(chapter,()=>null);
      yield '\n';
    }
  }
  return boundedText(parts());
}

// Move a reference inside this book. Keep hidden references (e.g. a trashed entry)
// so restoring the journal entry also restores its place in the table of contents.
function movedEntries(entries,id,neighbour,later){
  const ids=orderedIds(entries).filter(key=>key!==id),to=ids.indexOf(neighbour)+(later?1:0);
  const before=to>0?entries[ids[to-1]]:-1,after=to<ids.length?entries[ids[to]]:Number.MAX_SAFE_INTEGER;
  ids.splice(to,0,id);
  if(after-before<=1)return normalizedRanks(ids);
  return {...entries,[id]:before+(to===ids.length-1?Math.min(rankStep,after-before-1):Math.floor((after-before)/2))};
}

function action(name,label,css='',id=''){
  return '<button type="button" class="'+css+'" data-book-action="'+name+'"'+(id?' data-id="'+escape(id)+'"':'')+'>'+label+'</button>';
}

export function createJournalBooks({data,journal,commit,work,dialog,sheetHeader,closeSheet,openChapter,exportBook,sharing,render,notify=()=>{}}){
  let bookId='',arranging=false,lastMarkup='';

  const bookmarkKey=(id=bookId)=> 'kritado.book.position.'+id;
  function remember(id){
    if(data.book.get(bookId)?.entries&&Object.hasOwn(data.book.get(bookId).entries,id))localStorage.setItem(bookmarkKey(),id);
  }
  function navigation(id){
    const book=data.book.get(bookId);
    if(!book)return '';
    const chapters=chaptersInBook(data.journal,book),i=chapters.findIndex(e=>e.id===id);
    if(i<0)return '';
    const link=(entry,name)=>'<button type="button" class="quiet" aria-label="'+name+' chapter"'+
      (entry?' data-action="book-read" data-id="'+escape(entry.id)+'"':' disabled')+'>'+name+'</button>';
    return '<span>'+escape(book.name)+' · '+(i+1)+' of '+chapters.length+'</span><div>'+link(chapters[i-1],'Previous')+
      '<button type="button" class="quiet" data-action="journal-back">Contents</button>'+link(chapters[i+1],'Next')+'</div>';
  }
  function open(id=''){
    bookId=data.book.has(id)?id:'';
    arranging=false;
    render();
    $('journal-books-heading')?.focus({preventScroll:true});
    window.scrollTo(0,0);
  }
  function back(){
    if(arranging){
      arranging=false;render();
      $('journal-books')?.querySelector('[data-book-action=arrange]')?.focus();
      return true;
    }
    if(!bookId)return false;
    const previous=bookId;
    open();
    $('journal-books')?.querySelector('[data-book-action=open][data-id="'+CSS.escape(previous)+'"]')?.focus({preventScroll:true});
    return true;
  }
  function shelf(){
    const rows=sortedBooks(data.book).map(book=>{
      const count=Object.keys(book.entries||{}).filter(id=>data.journal.has(id)&&!data.journal.get(id).deleted).length;
      const last=localStorage.getItem(bookmarkKey(book.id));
      const resume=last&&Object.hasOwn(book.entries||{},last)&&available(last)?data.journal.get(last):null;
      return '<li>'+action('open','<span class="book-title">'+icon('book-open')+'<span>'+escape(book.name)+'</span></span><span class="book-count">'+count+
        (count===1?' entry':' entries')+'</span>'+icon('chevron-right'),'book-shelf-row',book.id)+
        (resume?action('continue','Continue reading · '+escape(chapterTitle(resume)),'quiet book-continue',book.id):'')+'</li>';
    });
    return '<header class="books-heading"><h1 id="journal-books-heading" tabindex="-1">Books</h1>'+
      '<div class="books-actions">'+action('import','Import book','quiet')+action('create',icon('plus')+'New book','quiet book-action')+'</div></header>'+
      (rows.length?'<ul class="book-shelf" aria-label="Your books">'+rows.join('')+'</ul>':
        '<p class="books-empty">Create a book to put journal entries in your own reading order.</p>');
  }
  function moveButton(entry,name,disabled){
    const earlier=name==='earlier',label='Move '+chapterTitle(entry)+(earlier?' up':' down');
    return '<button type="button" class="icon book-move" data-book-action="'+name+'" data-id="'+escape(entry.id)+'"'+
      (disabled?' disabled':'')+' aria-label="'+escape(label)+'" title="'+(earlier?'Move up':'Move down')+'">'+icon(earlier?'chevron-up':'chevron-down')+'</button>';
  }
  function contents(book){
    const chapters=chaptersInBook(data.journal,book);
    if(!chapters.length)arranging=false;
    const resume=chapters.find(e=>e.id===localStorage.getItem(bookmarkKey()));
    const rows=chapters.map((entry,index)=>'<li>'+action('chapter','<span class="chapter-number" aria-hidden="true">'+(index+1)+
      '</span><span>'+escape(chapterTitle(entry))+'<time datetime="'+escape(entry.day)+'">'+
      escape(fmt(entry.day,{day:'numeric',month:'short',year:'numeric'}))+'</time></span>','book-chapter',entry.id)+(arranging?'<div class="book-moves">'+
        (chapters.length>1?moveButton(entry,'earlier',index===0)+moveButton(entry,'later',index===chapters.length-1):'')+
        action('remove','Remove from book','quiet book-remove',entry.id)+'</div>':'')+'</li>');
    return action('shelf',icon('chevron-left')+'Books','quiet book-back')+
      '<header class="books-heading"><h1 id="journal-books-heading" tabindex="-1">'+escape(book.name)+'</h1>'+
        action('rename','Rename','quiet book-secondary')+'</header>'+
      (resume&&!arranging?action('resume','Continue reading · '+escape(chapterTitle(resume)),'quiet book-back',resume.id):'')+
      '<section aria-labelledby="book-contents-heading"><div class="books-contents-toolbar"><h2 id="book-contents-heading">Table of contents</h2>'+
        '<div class="books-actions">'+(arranging?'':action('add-entries',icon('plus')+'Add entries','quiet book-action'))+
        (chapters.length?'<button type="button" class="outline book-arrange" data-book-action="arrange" aria-pressed="'+arranging+'">'+
          (arranging?'Done':chapters.length===1?'Manage entry':'Reorder')+'</button>':'')+'</div></div>'+
        (rows.length?'<ol class="book-chapters'+(rows.length>=100?' long-book':'')+'" role="list">'+rows.join('')+'</ol>':'<p class="books-empty">Choose saved journal entries to start this book.</p>')+'</section><div class="settings-controls">'+(chapters.length?action('share','Share book','quiet')+action('export','Export book as Markdown','quiet'):'')+action('delete','Delete book','quiet danger')+'</div>';
  }
  function nameForm(book,withEntry=''){
    const title=book?'Rename book':'New book';
    dialog(sheetHeader(title)+'<form id="book-name-form"><label>Book name<input id="book-name" name="bookName" required maxlength="160" value="'+
      escape(book?.name||'')+'"></label>'+formError()+'<div class="form-actions"><button type="button" class="quiet" data-action="close">Cancel</button>'+
      '<button type="submit" class="primary">'+(book?'Save name':'Create book')+'</button></div></form>','book-name');
    const form=$('book-name-form');
    form.onsubmit=event=>{
      event.preventDefault();event.stopPropagation();
      void work(async()=>{
        const name=form.elements.bookName.value.trim();
        if(!name)throw Error('Enter a book name.');
        if(book&&data.book.get(book.id)?.name!==book.name)throw Error('This book changed. Reopen it to see its current name.');
        if(withEntry&&!available(withEntry))throw Error('This entry is no longer available.');
        const value=book?{...data.book.get(book.id),name}:{id:'b:'+crypto.randomUUID(),name,entries:withEntry?{[withEntry]:rankStep}:{}};
        if(name!==book?.name)await commit([{kind:'book',value}]);
        if(form.isConnected&&$('sheet').open){
          closeSheet();
          if(withEntry)notify('Added to '+value.name+'.');else open(value.id);
        }
      });
    };
  }
  function available(id){
    const entry=data.journal.get(id);
    return Boolean(entry&&!entry.deleted);
  }
  async function append(bookId,selected){
    const book=data.book.get(bookId);
    if(!book)throw Error('This book is no longer available.');
    let entries={...book.entries};
    const additions=[...selected].filter(id=>available(id)&&!Object.hasOwn(entries,id));
    const ids=orderedIds(entries);
    if(ids.length+additions.length>MAX_BOOK_ENTRIES)throw Error('A book can hold up to '+MAX_BOOK_ENTRIES.toLocaleString()+' entries.');
    if(!additions.length)return 0;
    let rank=entries[ids.at(-1)]||0;
    if(rank>Number.MAX_SAFE_INTEGER-additions.length*rankStep){
      entries=normalizedRanks(ids);rank=ids.length*rankStep;
    }
    for(const id of additions){rank+=rankStep;entries[id]=rank;}
    await commit([{kind:'book',value:{...book,entries}}]);
    return additions.length;
  }
  function entryPicker(book){
    const selected=new Set();
    dialog(sheetHeader('Add entries',book.name)+'<form id="book-entry-picker"><label>Search journal entries'+
      '<input id="book-entry-search" type="search" autocomplete="off"></label><div class="book-entry-results" id="book-entry-results"></div>'+
      '<button type="button" class="quiet" id="book-entry-more" hidden>Show more</button>'+formError()+
      '<div class="form-actions"><span id="book-selected-count" role="status"></span><button type="button" class="quiet" data-action="close">Cancel</button>'+
      '<button type="submit" class="primary" disabled>Add to book</button></div></form>','book-entry-search');
    const form=$('book-entry-picker'),search=$('book-entry-search'),results=$('book-entry-results'),more=$('book-entry-more');
    let limit=40;
    function refreshResults(){
      const query=search.value.trim(),date=/^\d{4}(?:-\d{2}(?:-\d{2})?)?$/.test(query);
      const linked=data.book.get(book.id)?.entries||{};
      const candidates=journal.search(date?'':query,'','',limit+1,entry=>available(entry.id)&&!Object.hasOwn(linked,entry.id)&&(!date||entry.day.startsWith(query)));
      const rows=candidates.slice(0,limit).map(entry=>{
        const snippet=entry.title&&entry.body?mediaText(entry,id=>data.attachment.get(id)?.name).trimStart().slice(0,100).replace(/\s+/g,' ').trim():'';
        return '<label class="book-entry-option"><input type="checkbox" name="entry" value="'+escape(entry.id)+'"'+
          (selected.has(entry.id)?' checked':'')+'><span><strong>'+escape(chapterTitle(entry))+'</strong><small>'+
          escape(fmt(entry.day,{day:'numeric',month:'short',year:'numeric'}))+(snippet?' · '+escape(snippet):'')+'</small></span></label>';
      });
      results.innerHTML=rows.join('')||'<p class="books-empty">'+(query?'No matching journal entries.':'No other saved entries to add.')+'</p>';
      more.hidden=candidates.length<=limit;
    }
    search.oninput=()=>{limit=40;refreshResults();};
    search.onkeydown=event=>{if(event.key==='Enter'&&!event.isComposing)event.preventDefault();};
    more.onclick=()=>{limit+=40;refreshResults();};
    results.onchange=event=>{
      const field=event.target;
      if(field.checked)selected.add(field.value);else selected.delete(field.value);
      $('book-selected-count').textContent=selected.size?selected.size+' selected':'';
      form.querySelector('[type=submit]').disabled=!selected.size;
    };
    form.onsubmit=event=>{
      event.preventDefault();event.stopPropagation();
      void work(async()=>{
        const count=await append(book.id,selected);
        if(!form.isConnected||!$('sheet').open)return;
        closeSheet();
        notify(count?'Added '+count+(count===1?' entry.':' entries.'):'No new entries to add.');
        $('journal-books-heading')?.focus({preventScroll:true});
      });
    };
    refreshResults();
  }
  function addEntryToBook(entryId){
    if(!available(entryId)){notify('Save the entry before adding it to a book.');return;}
    const choices=sortedBooks(data.book);
    if(!choices.length){nameForm(null,entryId);return;}
    dialog(sheetHeader('Add to book')+'<form id="entry-book-form"><label>Book<select name="book" id="entry-book-choice">'+choices.map(book=>{
      const included=Object.hasOwn(book.entries||{},entryId);
      return '<option value="'+escape(book.id)+'"'+(included?' disabled':'')+'>'+escape(book.name)+(included?' · Already added':'')+'</option>';
    }).join('')+'<option value="">New book…</option></select></label>'+formError()+
      '<div class="form-actions"><button type="button" class="quiet" data-action="close">Cancel</button>'+
      '<button type="submit" class="primary">Add to book</button></div></form>','entry-book-choice');
    const form=$('entry-book-form');
    form.onsubmit=event=>{
      event.preventDefault();event.stopPropagation();
      const id=form.elements.book.value;
      if(!id){nameForm(null,entryId);return;}
      void work(async()=>{
        if(!available(entryId))throw Error('This entry is no longer available.');
        const count=await append(id,[entryId]);
        if(form.isConnected&&$('sheet').open){closeSheet();notify(count?'Added to '+data.book.get(id).name+'.':'Already in this book.');}
      });
    };
  }
  function select(event){
    const button=event.target.closest('[data-book-action]');
    if(!button)return;
    const {bookAction,id}=button.dataset,book=data.book.get(bookId);
    if(bookAction==='import'){sharing.openImport('journal');return;}
    if(bookAction==='create'){nameForm(null);return;}
    if(bookAction==='open'){open(id);return;}
    if(bookAction==='continue'){
      const last=localStorage.getItem(bookmarkKey(id));
      if(!last||!Object.hasOwn(data.book.get(id)?.entries||{},last)||!available(last)){open(id);return;}
      bookId=id;arranging=false;
      openChapter(data.journal.get(last));return;
    }
    if(!book){open();return;}
    if(bookAction==='shelf'){open();return;}
    if(bookAction==='share'){sharing.shareBook(book,chaptersInBook(data.journal,book));return;}
    if(bookAction==='export'){void work(()=>exportBook(book,bookMarkdown(book,data.journal)));return;}
    if(bookAction==='rename'){nameForm(book);return;}
    if(bookAction==='delete'){
      dialog(sheetHeader('Delete book?')+'<p>Delete <strong>'+escape(book.name)+'</strong> from your shelf? Its journal entries and attachments stay in your journal and in any other books.</p>'+
        formError()+'<div class="form-actions"><button class="quiet" id="keep-book" data-action="close">Keep book</button><button class="danger" id="delete-book">Delete book</button></div>','keep-book');
      $('delete-book').onclick=()=>void work(async()=>{
        if(data.book.get(book.id)!==book)throw Error('This book changed. Reopen it before deleting it.');
        await commit([],[{kind:'book',id:book.id}]);
        localStorage.removeItem(bookmarkKey());closeSheet();open();notify('Book deleted. Journal entries kept.');
      });
      return;
    }
    if(bookAction==='arrange'){
      arranging=!arranging;render();
      $('journal-books').querySelector('[data-book-action=arrange]')?.focus({preventScroll:true});return;
    }
    if(bookAction==='add-entries'){entryPicker(book);return;}
    const chapter=data.journal.get(id);
    if(!chapter||chapter.deleted||!Object.hasOwn(book.entries||{},id))return;
    if(bookAction==='chapter'||bookAction==='resume'){openChapter(chapter);return;}
    if(!arranging||!['earlier','later','remove'].includes(bookAction))return;
    void work(async()=>{
      const current=data.book.get(book.id);
      if(!current||!Object.hasOwn(current.entries||{},id))return;
      if(bookAction==='remove'){
        const entries={...current.entries};delete entries[id];
        await commit([{kind:'book',value:{...current,entries}}]);
        if(bookId===book.id){
          notify('Removed from '+current.name+'.');
          $('journal-books').querySelector('[data-book-action=remove],[data-book-action=add-entries]')?.focus({preventScroll:true});
        }
        return;
      }
      const chapters=chaptersInBook(data.journal,current),from=chapters.findIndex(entry=>entry.id===id),to=from+(bookAction==='earlier'?-1:1);
      if(from<0||to<0||to>=chapters.length)return;
      const entries=movedEntries(current.entries,id,chapters[to].id,bookAction==='later');
      await commit([{kind:'book',value:{...current,entries}}]);
      if(bookId!==book.id||!arranging)return;
      const host=$('journal-books'),within='[data-id="'+CSS.escape(id)+'"]';
      const target=host.querySelector('[data-book-action='+bookAction+']'+within+':enabled')||host.querySelector('.book-move'+within+':enabled');
      target?.focus({preventScroll:true});target?.scrollIntoView({block:'nearest'});
      host.querySelector('[role=status]').textContent=chapterTitle(chapter)+' moved to position '+(to+1)+' of '+chapters.length+'.';
    });
  }
  function show(){
    const host=$('journal-books');
    if(!host)return;
    if(!data.book.has(bookId)){bookId='';arranging=false;}
    const markup=bookId?contents(data.book.get(bookId)):shelf();
    if(!host.firstElementChild){
      host.innerHTML='<div></div><span class="sr-only" role="status"></span>';
      host.onclick=select;
      lastMarkup='';
    }
    if(markup!==lastMarkup){host.firstElementChild.innerHTML=markup;lastMarkup=markup;}
  }
  return {render:show,open,back,addEntryToBook,navigation,remember,get bookId(){return bookId;}};
}
