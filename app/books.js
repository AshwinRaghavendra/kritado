import {$,escape,formError,icon,previewSlice,composing} from './ui.js';
import {dateOf} from './model.js';
import {boundedText,MAX_BOOK_ENTRIES} from './phase1.js';

import {mediaText} from './journal-media.js';
import {displayText} from './journal-format.js';
import {chapterMarker,heading} from './shared-copy.js';
import {createBookNavigation} from './book-navigation.js';

const rankStep=1024;
const chapterDate=new Intl.DateTimeFormat(undefined,{day:'numeric',month:'short',year:'numeric'});
const compareId=(a,b)=>a<b?-1:a>b?1:0;
export function chapterTitle(entry){
  if(entry.title?.trim())return entry.title.trim();
  const body=mediaText(entry,()=>null);
  const firstLine=body.replace(/^\[Attachment\]\s*/gm,'').trim().split('\n',1)[0];
  const title=previewSlice(firstLine,0,120);
  return title||(entry.attachments?.length?'Attached media':'Untitled entry');
}
const orderedIds=entries=>Object.keys(entries).sort((a,b)=>entries[a]-entries[b]||compareId(a,b));
const normalizedRanks=ids=>Object.fromEntries(ids.map((id,index)=>[id,(index+1)*rankStep]));
const sortedBooks=books=>[...books.values()].sort((a,b)=>a.name.localeCompare(b.name)||compareId(a.id,b.id));

export function chaptersInBook(journals,book){
  return orderedIds(book.entries||{}).map(id=>journals.get(id)).filter(entry=>entry&&!entry.deleted);
}

// Evaluate the complete local transaction. Filing a chapter and changing
// its visibility can grant access through several books at once.
export function newlyReadableChapters(data,changes,connections){
  const books=new Map(),entries=new Map(),affected=new Map();
  for(const {kind,value} of changes){
    if(kind==='book')books.set(value.id,value);
    if(kind==='journal')entries.set(value.id,value);
  }
  if(!books.size&&!entries.size)return [];
  const visible=entry=>entry?.bookOnly&&!entry.deleted;
  for(const {bookId,label} of connections){
    if(!bookId)continue;
    const previous=data.book.get(bookId),book=books.get(bookId)||previous;
    if(!book)continue;
    let scope=affected.get(bookId);
    if(!scope){
      const ids=books.has(bookId)?Object.keys(book.entries):entries.keys();
      let count=0;
      for(const id of ids){
        const old=data.journal.get(id);
        if(Object.hasOwn(book.entries,id)&&visible(entries.get(id)||old)&&
          !(visible(old)&&Object.hasOwn(previous?.entries||{},id)))count++;
      }
      scope={name:book.name,count,clients:new Set()};
      affected.set(bookId,scope);
    }
    scope.clients.add(label);
  }
  return [...affected.values()].filter(b=>b.count);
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

export function appendedBook(book,additions){
  const entries={...book.entries},ids=orderedIds(entries);
  if(ids.length+additions.length>MAX_BOOK_ENTRIES)return null;
  let rank=entries[ids.at(-1)]||0;
  if(rank>Number.MAX_SAFE_INTEGER-additions.length*rankStep){
    Object.assign(entries,normalizedRanks(ids));rank=ids.length*rankStep;
  }
  for(const id of additions){rank+=rankStep;entries[id]=rank;}
  return {...book,entries};
}

export function createJournalBooks({data,journal,commit,persist,work,dialog,sheetHeader,closeSheet,openChapter,writeInBook,exportBook,sharing,render,
  enterBooks,guardJournalEdits,pinImpact,previews,notify=()=>{}}){
  let bookId='',arranging=false,lastMarkup='',unfiledLimit=40,spread=null;

  function bookOnlyChoice(entryId,checked=false){
    const impact=entryId?pinImpact([entryId]):'';
    return '<label class="book-only-option"><input type="checkbox" name="bookOnly"'+(checked?' checked':'')+'>'+
      '<span>Keep in books only<small>Hide from the timeline, calendar, general search and widgets. '+
      '<span id="book-pin-impact" role="status">'+escape(impact)+'</span></small></span></label>';
  }

  // Only ask the existing index about chapters of the book on screen.
  const nav=createBookNavigation({render,selectChapter:id=>select('chapter',id),
    matches:(id,term)=>journal.matches(data.journal.get(id),term)});
  function displayTitle(entry){
    if(entry.title?.trim())return displayText(entry.title.trim());
    return previews()?displayText(chapterTitle(entry),entry.formatted):'Untitled entry';
  }
  function chapterLabel(entry){
    return '<span><span class="chapter-text" dir="auto">'+escape(displayTitle(entry))+'</span><span class="chapter-meta"><time datetime="'+escape(entry.day)+'">'+
      escape(chapterDate.format(dateOf(entry.day)))+'</time>'+(entry.bookOnly?' · Book only':'')+'</span></span>';
  }
  function remember(id){
    if(Object.hasOwn(data.book.get(bookId)?.entries||{},id))nav.remember(id);
  }
  function navigation(id){
    const book=data.book.get(bookId);
    if(!book)return '';
    const chapters=chaptersInBook(data.journal,book),i=chapters.findIndex(e=>e.id===id);
    if(i<0)return '';
    const link=(entry,name)=>'<button type="button" class="quiet" aria-label="'+name+' chapter"'+
      (entry?' data-action="book-read" data-id="'+escape(entry.id)+'"':' disabled')+'>'+name+'</button>';
    const middle=nav.wide?'<button type="button" class="quiet" data-action="book-focus" aria-pressed="'+nav.focused+'">'+
      (nav.focused?'Show navigation':'Focus mode')+'</button>':'<button type="button" class="quiet" data-action="journal-back">Contents</button>';
    return '<span>'+escape(displayText(book.name,false))+' · '+(i+1)+' of '+chapters.length+'</span><div>'+link(chapters[i-1],'Previous')+middle+link(chapters[i+1],'Next')+'</div>';
  }
  function open(id=nav.wide?nav.last:'',resume=false){
    enterBooks();
    bookId=data.book.has(id)?id:'';
    arranging=false;unfiledLimit=40;
    nav.open(bookId);
    if(bookId&&(nav.wide||resume)){
      const chapters=chaptersInBook(data.journal,data.book.get(bookId)),last=nav.position(bookId);
      const selected=chapters.find(e=>e.id===last)||chapters[0];
      if(selected){openChapter(selected);return;}
    }
    render();
    $('journal-books-heading')?.focus({preventScroll:true});
    if(bookId&&!nav.wide)nav.restoreList();else window.scrollTo(0,0);
  }
  function back(){
    if(arranging){
      arranging=false;render();
      $('journal-books')?.querySelector('[data-book-action=arrange]')?.focus();
      return true;
    }
    if(!bookId)return false;
    const previous=bookId;
    open('');
    $('journal-books')?.querySelector('[data-book-action=open][data-id="'+CSS.escape(previous)+'"]')?.focus({preventScroll:true});
    return true;
  }
  function shelf(compact=false){
    // A book can disappear locally or on another device. Its chapters keep
    // their visibility and remain reachable even before membership syncs.
    const unfiled=new Map();
    for(const entry of data.journal.values())if(entry.bookOnly&&!entry.deleted)unfiled.set(entry.id,entry);
    const rows=sortedBooks(data.book).map(book=>{
      let count=0;
      for(const id of Object.keys(book.entries||{})){
        unfiled.delete(id);
        if(available(id))count++;
      }
      const last=!compact&&nav.position(book.id);
      const resume=last&&Object.hasOwn(book.entries||{},last)&&available(last)?data.journal.get(last):null;
      return '<li>'+action('open','<span class="book-title">'+icon('book-open')+'<span>'+escape(displayText(book.name,false))+'</span></span><span class="book-count">'+count+
        (count===1?' entry':' entries')+'</span>'+icon('chevron-right'),'book-shelf-row',book.id)+
        (resume?action('continue','Continue reading · '+escape(displayTitle(resume)),'quiet book-continue',book.id):'')+'</li>';
    });
    return '<header class="books-heading">'+(compact?action('shelf',icon('chevron-left')+'All books','quiet book-back'):'<h1 id="journal-books-heading" tabindex="-1">Books</h1>')+
      '<div class="books-actions">'+action('import','Import book','quiet')+action('create',icon('plus')+'New book','quiet book-action')+'</div></header>'+
      (rows.length?'<ul class="book-shelf" aria-label="Your books">'+rows.join('')+'</ul>':
        '<p class="books-empty">Create a book to put journal entries in your own reading order.</p>')+
      (unfiled.size?(compact?action('unfiled','Unfiled · '+unfiled.size,'quiet'):unfiledSection([...unfiled.values()])):'');
  }
  function unfiledSection(entries){
    entries.sort((a,b)=>b.day.localeCompare(a.day)||b.created-a.created||compareId(a.id,b.id));
    return '<section class="book-unfiled" aria-labelledby="unfiled-heading"><h2 id="unfiled-heading">Unfiled <span class="book-count">'+entries.length+'</span></h2>'+
      '<p class="hint">These entries stay out of your timeline. Open one to add it to a book.</p>'+
      '<ul class="book-shelf">'+entries.slice(0,unfiledLimit).map(entry=>'<li>'+action('chapter',chapterLabel(entry),'book-chapter',entry.id)+'</li>').join('')+'</ul>'+
      (entries.length>unfiledLimit?action('more-unfiled','Show more','quiet'):'')+'</section>';
  }
  function moveButton(entry,name,disabled){
    const earlier=name==='earlier',label='Move '+displayTitle(entry)+(earlier?' up':' down');
    return '<button type="button" class="icon book-move" data-book-action="'+name+'" data-id="'+escape(entry.id)+'"'+
      (disabled?' disabled':'')+' aria-label="'+escape(label)+'" title="'+(earlier?'Move up':'Move down')+'">'+icon(earlier?'chevron-up':'chevron-down')+'</button>';
  }
  function contents(book,compact){
    const chapters=chaptersInBook(data.journal,book);
    if(!chapters.length)arranging=false;
    const last=!compact&&nav.position(bookId),resume=chapters.find(e=>e.id===last);
    const rows=chapters.map((entry,index)=>'<li>'+action('chapter','<span class="chapter-number" aria-hidden="true">'+(index+1)+
      '</span>'+chapterLabel(entry),'book-chapter',entry.id)+(arranging?'<div class="book-moves">'+
        (chapters.length>1?moveButton(entry,'earlier',index===0)+moveButton(entry,'later',index===chapters.length-1):'')+
        action('remove','Remove from book<span class="sr-only"> · '+escape(displayTitle(entry))+'</span>','quiet book-remove',entry.id)+'</div>':'')+'</li>');
    const search=chapters.length&&!arranging?'<label class="book-search">'+icon('search')+
      '<input spellcheck="false" autocorrect="off" autocapitalize="none" id="book-search" type="search" placeholder="Search this book" aria-label="Search titles, text and tags in this book" autocomplete="off" aria-controls="book-pages"></label>'+
      '<p id="book-results" class="hint" role="status" hidden></p>':'';
    return (compact?'':action('shelf',icon('chevron-left')+'Books','quiet book-back'))+
      '<header class="books-heading book-header"><h1 id="journal-books-heading" tabindex="-1">'+escape(displayText(book.name,false))+'</h1>'+
        '<details class="book-options"><summary aria-label="Book options" title="Book options">'+icon('ellipsis')+'</summary>'+
          action('rename','Rename','quiet book-secondary')+action('delete','Delete book','quiet danger')+'</details>'+
        (chapters.length?'<div class="book-commands">'+action('share',icon('arrow-up-right')+'Share book','quiet')+
          action('export','Export Markdown','quiet')+'</div>':'')+'</header>'+
      (resume&&!arranging?action('resume','Continue reading · '+escape(displayTitle(resume)),'quiet book-back',resume.id):'')+
      '<section aria-labelledby="book-contents-heading"><div class="books-contents-toolbar"><h2 id="book-contents-heading">'+
        (compact?'Pages · '+chapters.length:'Table of contents')+'</h2>'+
        (chapters.length?'<button type="button" class="quiet book-arrange" data-book-action="arrange" aria-pressed="'+arranging+'">'+
          (arranging?'Done':'Manage pages')+'</button>':'')+
        (arranging?'':'<div class="books-actions">'+action('write',icon('pen-line')+'Write entry','quiet book-action')+
          action('add-entries',icon('plus')+'Add entries','quiet')+'</div>')+'</div>'+search+
        (arranging?'<p class="hint">Reorder pages or remove them from this book. The entries stay saved.</p>':'')+
        (rows.length?'<ol id="book-pages" class="book-chapters'+(rows.length>=100?' long-book':'')+'" role="list">'+rows.join('')+'</ol>':'<p class="books-empty">Write a book-only entry or add one from your journal.</p>')+'</section>';
  }
  function nameForm(book,withEntry='',bookOnly=false){
    const title=book?'Rename book':'New book';
    dialog(sheetHeader(title)+'<form id="book-name-form"><label>Book name<input spellcheck="true" id="book-name" name="bookName" required maxlength="160" value="'+
      escape(book?.name||'')+'"></label>'+(withEntry&&!data.journal.get(withEntry)?.bookOnly?bookOnlyChoice(withEntry,bookOnly):'')+
      formError()+'<div class="form-actions"><button type="button" class="quiet" data-action="close">Cancel</button>'+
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
        if(name!==book?.name)await saveBook(value,withEntry?[withEntry]:[],form.elements.bookOnly?.checked);
        if(form.isConnected&&$('sheet').open){
          closeSheet();
          if(!withEntry){open(value.id);return;}
          notify('Added to '+value.name+'.');
        }
        if(name!==book?.name)render();
      },form);
    };
  }
  function available(id){
    const entry=data.journal.get(id);
    return Boolean(entry&&!entry.deleted);
  }
  // A new chapter and its membership are saved together by the journal.
  function appendChapter(bookId,entryId){
    const book=data.book.get(bookId);
    if(!book||Object.hasOwn(book.entries||{},entryId))return null;
    return appendedBook(book,[entryId]);
  }
  async function saveBook(book,ids,bookOnly){
    const changes=[{kind:'book',value:book}];
    if(bookOnly){
      for(const id of ids){
        if(!data.journal.get(id)?.bookOnly)changes.push({kind:'journal',value:journal.setBookOnly(id,true)});
      }
    }
    await persist(changes);
  }
  async function append(bookId,selected,bookOnly){
    const book=data.book.get(bookId);
    if(!book)throw Error('This book is no longer available.');
    const additions=[...selected].filter(id=>available(id)&&!Object.hasOwn(book.entries||{},id));
    if(!additions.length)return 0;
    const updated=appendedBook(book,additions);
    if(!updated)throw Error('A book can hold up to '+MAX_BOOK_ENTRIES.toLocaleString()+' entries.');
    await saveBook(updated,additions,bookOnly);
    return additions.length;
  }
  function entryPicker(book){
    const selected=new Set();
    dialog(sheetHeader('Add entries',book.name)+'<form id="book-entry-picker"><label>Search journal entries'+
      '<input spellcheck="false" autocorrect="off" autocapitalize="none" id="book-entry-search" type="search" autocomplete="off"></label><div class="book-entry-results" id="book-entry-results"></div>'+
      '<button type="button" class="quiet" id="book-entry-more" hidden>Show more</button>'+bookOnlyChoice()+formError()+
      '<div class="form-actions"><span id="book-selected-count" role="status"></span><button type="button" class="quiet" data-action="close">Cancel</button>'+
      '<button type="submit" class="primary" disabled>Add to book</button></div></form>','book-entry-search');
    const form=$('book-entry-picker'),search=$('book-entry-search'),results=$('book-entry-results'),more=$('book-entry-more');
    let limit=40;
    function refreshResults(){
      const query=search.value.trim(),date=/^\d{4}(?:-\d{2}(?:-\d{2})?)?$/.test(query);
      const linked=data.book.get(book.id)?.entries||{};
      const candidates=journal.search(date?'':query,'','',limit+1,entry=>available(entry.id)&&!Object.hasOwn(linked,entry.id)&&(!date||entry.day.startsWith(query)),{includeBookOnly:true});
      const rows=candidates.slice(0,limit).map(entry=>{
        const snippet=previews()&&entry.title&&entry.body?
          previewSlice(displayText(mediaText(entry,id=>data.attachment.get(id)?.name),entry.formatted).trimStart(),0,100).replace(/\s+/g,' ').trim():'';
        return '<label class="book-entry-option"><input type="checkbox" name="entry" value="'+escape(entry.id)+'"'+
          (selected.has(entry.id)?' checked':'')+'><span><strong>'+escape(displayTitle(entry))+'</strong><small>'+
          escape(chapterDate.format(dateOf(entry.day)))+(entry.bookOnly?' · Book only':'')+(snippet?' · '+escape(snippet):'')+'</small></span></label>';
      });
      results.innerHTML=rows.join('')||'<p class="books-empty">'+(query?'No matching journal entries.':'No other saved entries to add.')+'</p>';
      more.hidden=candidates.length<=limit;
    }
    search.oninput=()=>{limit=40;refreshResults();};
    search.onkeydown=event=>{if(event.key==='Enter'&&!composing(event))event.preventDefault();};
    more.onclick=()=>{
      const index=limit;limit+=40;refreshResults();
      results.querySelectorAll('input')[index]?.focus();
    };
    results.onchange=event=>{
      const field=event.target;
      if(field.checked)selected.add(field.value);else selected.delete(field.value);
      $('book-selected-count').textContent=selected.size?selected.size+' selected':'';
      $('book-pin-impact').textContent=pinImpact([...selected].filter(id=>!data.journal.get(id)?.bookOnly));
      form.querySelector('[type=submit]').disabled=!selected.size;
    };
    form.onsubmit=event=>{
      event.preventDefault();event.stopPropagation();
      void work(async()=>{
        const count=await append(book.id,selected,form.elements.bookOnly.checked);
        const current=form.isConnected&&$('sheet').open;
        if(current)closeSheet();
        if(current&&count&&nav.wide&&!Object.keys(book.entries||{}).length)open(book.id);
        else{
          if(count)render();
          if(current)$('journal-books-heading')?.focus({preventScroll:true});
        }
        if(current)notify(count?'Added '+count+(count===1?' entry.':' entries.'):'No new entries to add.');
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
    }).join('')+'<option value="">New book…</option></select></label>'+(data.journal.get(entryId).bookOnly?'':bookOnlyChoice(entryId))+formError()+
      '<div class="form-actions"><button type="button" class="quiet" data-action="close">Cancel</button>'+
      '<button type="submit" class="primary">Add to book</button></div></form>','entry-book-choice');
    const form=$('entry-book-form');
    form.onsubmit=event=>{
      event.preventDefault();event.stopPropagation();
      const id=form.elements.book.value;
      const bookOnly=form.elements.bookOnly?.checked;
      if(!id){nameForm(null,entryId,bookOnly);return;}
      void work(async()=>{
        if(!available(entryId))throw Error('This entry is no longer available.');
        const count=await append(id,[entryId],bookOnly);
        if(count)render();
        if(form.isConnected&&$('sheet').open){closeSheet();notify(count?'Added to '+data.book.get(id).name+'.':'Already in this book.');}
      });
    };
  }
  function select(bookAction,id){
    if(guardJournalEdits(()=>select(bookAction,id)))return;
    const book=data.book.get(bookId);
    if(bookAction==='import'){sharing.openImport('journal');return;}
    if(bookAction==='create'){nameForm(null);return;}
    if(bookAction==='open'){
      if(id!==bookId)open(id);
      else $('book-pages')?.querySelector('[aria-current]')?.focus();
      return;
    }
    if(bookAction==='more-unfiled'){
      const firstNew=unfiledLimit;
      unfiledLimit+=40;show();
      $('journal-books').querySelectorAll('.book-unfiled .book-chapter')[firstNew]?.focus();
      return;
    }
    if(!bookId&&bookAction==='chapter'&&available(id)&&data.journal.get(id).bookOnly){openChapter(data.journal.get(id));return;}
    if(bookAction==='continue'){open(id,true);return;}
    if(!book||bookAction==='shelf'||bookAction==='unfiled'){
      open('');
      if(bookAction==='unfiled')$('journal-books').querySelector('.book-unfiled button')?.focus();
      return;
    }
    if(bookAction==='write'){
      if(Object.keys(book.entries||{}).length>=MAX_BOOK_ENTRIES){notify('This book is full. Remove an entry or create another book.');return;}
      writeInBook(book.id);return;
    }
    if(bookAction==='share'){sharing.shareBook(book,chaptersInBook(data.journal,book));return;}
    if(bookAction==='export'){void work(()=>exportBook(book,bookMarkdown(book,data.journal)));return;}
    if(bookAction==='rename'){nameForm(book);return;}
    if(bookAction==='delete'){
      const hasHidden=Object.keys(book.entries||{}).some(id=>data.journal.get(id)?.bookOnly);
      dialog(sheetHeader('Delete book?')+'<p>Delete <strong>'+escape(book.name)+'</strong> from your shelf? All entries and attachments will be kept.</p>'+
        (hasHidden?'<p class="hint">Book-only entries stay out of your timeline. Those without another book move to Unfiled in Books.</p>':'')+
        formError()+'<div class="form-actions"><button class="quiet" id="keep-book" data-action="close">Keep book</button><button class="danger" id="delete-book">Delete book</button></div>','keep-book');
      $('delete-book').onclick=()=>void work(async()=>{
        if(data.book.get(book.id)!==book)throw Error('This book changed. Reopen it before deleting it.');
        await persist([],[{kind:'book',id:book.id}]);
        nav.forget(book);closeSheet();open('');notify('Book deleted. Journal entries kept.');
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
    if(bookAction==='chapter'||bookAction==='resume'){
      openChapter(chapter);
      if(nav.wide)$('book-pages')?.querySelector('[aria-current]')?.focus({preventScroll:true});
      return;
    }
    if(!arranging||!['earlier','later','remove'].includes(bookAction))return;
    void work(async()=>{
      const current=data.book.get(book.id);
      if(!current||!Object.hasOwn(current.entries||{},id))return;
      if(bookAction==='remove'){
        const index=chaptersInBook(data.journal,current).findIndex(entry=>entry.id===id);
        const entries={...current.entries};delete entries[id];
        await commit([{kind:'book',value:{...current,entries}}]);
        if(bookId===book.id){
          const unfiled=chapter.bookOnly&&![...data.book.values()].some(other=>Object.hasOwn(other.entries||{},id));
          notify(unfiled?'Moved to Unfiled in Books.':'Removed from '+current.name+'.');
          const buttons=$('journal-books').querySelectorAll('[data-book-action=remove]');
          const target=buttons[Math.min(index,buttons.length-1)]||$('journal-books').querySelector('[data-book-action=add-entries]');
          target?.focus({preventScroll:true});target?.scrollIntoView({block:'nearest'});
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
      host.lastElementChild.textContent=displayTitle(chapter)+' moved to position '+(to+1)+' of '+chapters.length+'.';
    });
  }
  function show(id='',editing=false){
    const host=$('journal-books');
    if(!host)return;
    if(bookId&&!data.book.has(bookId)){bookId='';arranging=false;nav.open('');}
    const compact=nav.wide&&!!id&&!!bookId;
    // Changing the selected page doesn't change the shelf or its contents.
    // Saved books are replaced on edit. Journal revisions include hidden pages.
    if(compact&&host.firstElementChild&&spread?.id===bookId&&spread.arranging===arranging&&
       spread.previews===previews()&&spread.revision===journal.revision&&spread.books.length===data.book.size&&
       spread.books.every(book=>data.book.get(book.id)===book)){
      nav.update(id,editing,false,false);
      return;
    }
    spread=compact?{id:bookId,arranging,previews:previews(),revision:journal.revision,books:[...data.book.values()]}:null;
    const pages=bookId?contents(data.book.get(bookId),compact):shelf();
    const markup=compact?'<nav id="book-shelf" aria-label="Books">'+shelf(true)+'</nav>'+nav.separator('shelf','Books width')+
      '<div id="book-contents">'+pages+'</div>'+nav.separator('pages','Pages width'):pages;
    if(!host.firstElementChild){
      host.innerHTML='<div></div><span class="sr-only" role="status"></span>';
      host.onclick=event=>{
        const button=event.target.closest('[data-book-action]');
        if(button)select(button.dataset.bookAction,button.dataset.id);
      };
      lastMarkup='';
    }
    const rebuilt=markup!==lastMarkup;
    const search=rebuilt&&document.activeElement?.id==='book-search'?document.activeElement:null;
    if(rebuilt){
      const top=$('book-pages')?.scrollTop||0,library=$('book-shelf')?.scrollTop||0;
      host.firstElementChild.innerHTML=markup;lastMarkup=markup;
      if(compact){
        $('book-shelf').querySelector('[data-id="'+CSS.escape(bookId)+'"]')?.setAttribute('aria-current','true');
        $('book-shelf').scrollTop=library;
        if($('book-pages'))$('book-pages').scrollTop=top;
      }
    }
    nav.update(id,editing,rebuilt);
    if(search&&$('book-search')?.getClientRects().length){
      $('book-search').focus({preventScroll:true});
      $('book-search').setSelectionRange(search.selectionStart,search.selectionEnd);
    }
  }
  return {render:show,open,back,addEntryToBook,appendChapter,navigation,remember,nav,get bookId(){return bookId;}};
}
