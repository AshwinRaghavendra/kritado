export default async page=>{
  const verses=[
    ['Ganapati','वक्रतुण्ड महाकाय सूर्यकोटिसमप्रभ ।\nनिर्विघ्नं कुरु मे देव सर्वकार्येषु सर्वदा ॥'],
    ['Saraswati','ಸರಸ್ವತಿ ನಮಸ್ತುಭ್ಯಂ ವರದೇ ಕಾಮರೂಪಿಣಿ ।\nವಿದ್ಯಾರಂಭಂ ಕರಿಷ್ಯಾಮಿ ಸಿದ್ಧಿರ್ಭವತು ಮೇ ಸದಾ ॥'],
    ['Śānti','Asato mā sad gamaya ।\nTamaso mā jyotir gamaya ।\nMṛtyor mā amṛtaṃ gamaya ॥']
  ];
  const names=verses.map(v=>v[0]),first='Morning prayers',second='Evening prayers';
  const action=name=>page.locator('[data-book-action="'+name+'"]:visible');
  const chapter=name=>action('chapter').filter({hasText:name});
  const toc=async()=>await action('chapter').evaluateAll(nodes=>nodes.map(n=>n.dataset.id));
  const saved=async()=>await page.evaluate(async names=>(await (await import('./native.js')).native('load'))
    .filter(row=>row.kind==='journal'&&names.includes(row.value.title)).map(row=>row.value).sort((a,b)=>a.title.localeCompare(b.title)),names);
  const shortcut=page.locator('#journal-books-shortcut');
  const editor=page.locator('.journal-card .rich-input:visible');
  const createBook=async name=>{
    await action('create').click();await page.locator('#book-name').fill(name);
    await page.locator('#book-name-form button[type=submit]').click();
  };
  const openBook=async name=>{
    await action('shelf').click();await action('open').filter({hasText:name}).click();
  };
  const addEntries=async (selected,bookOnly=false)=>{
    await action('add-entries').click();
    const picker=page.locator('#book-entry-picker');
    for(const entry of selected){
      await page.locator('#book-entry-search').fill(entry.title);
      await picker.locator('input[name=entry][value="'+entry.id+'"]').check();
    }
    if(bookOnly)await picker.locator('input[name=bookOnly]').check();
    await picker.locator('button[type=submit]').click();
    await page.locator('#book-entry-picker').waitFor({state:'hidden'});
  };
  const arrange=async expected=>{
    await action('arrange').click();
    for(let index=0;index<expected.length;index++){
      let ids=await toc();
      if(ids.length!==expected.length||!ids.includes(expected[index]))throw Error('Picker lost an entry selection.');
      while(ids.indexOf(expected[index])>index){
        const old=ids.indexOf(expected[index]);
        await action('earlier').and(page.locator('[data-id="'+expected[index]+'"]')).click();
        ids=await toc();
        if(ids.indexOf(expected[index])!==old-1)throw Error('Move up did not change the chapter position.');
      }
    }
    await action('arrange').click();
  };
  const checkIds=async expected=>{
    const actual=await toc();
    if(actual.join('|')!==expected.join('|'))throw Error('Book order or membership changed unexpectedly: '+JSON.stringify(actual));
  };
  const back=()=>page.locator('#journal-back:visible').click();
  const startViewport=page.viewportSize();
  try{
    await page.goto(await page.evaluate(()=>new URL('./sample.html',location.href).href));
    await page.setViewportSize({width:1200,height:820});
    await page.getByRole('heading',{name:'Today',exact:true}).waitFor();
    await page.getByRole('button',{name:'Journal',exact:true}).click();
    for(const [name,text] of verses){
      await page.locator('.journal-toolbar [data-action=start-writing]:visible').click();
      await page.locator('.journal-title-field:visible').fill(name);await editor.fill(text);
      await page.locator('[data-action=journal-save]:visible').click();await page.locator('[data-action=journal-edit]:visible').waitFor();
      await back();
    }
    const originals=await saved();
    const [ganapati,saraswati,shanti]=names.map(name=>originals.find(entry=>entry.title===name));
    const all=[ganapati,saraswati,shanti];
    if(originals.length!==3)throw Error('Expected three ordinary journal entries.');
    await shortcut.click();await back();
    if(!await shortcut.evaluate(node=>node===document.activeElement))throw Error('Books lost return focus.');
    await shortcut.press('Enter');await createBook(first);
    await page.setViewportSize({width:390,height:844});
    await addEntries(all);await arrange(all.map(e=>e.id));
    for(const entry of all){
      if(await chapter(entry.title).locator('time').getAttribute('datetime')!==entry.day)throw Error('Incorrect original date in contents.');
    }
    await action('shelf').click();await createBook(second);
    await addEntries([saraswati,ganapati]);await arrange([saraswati.id,ganapati.id]);
    await openBook(first);await checkIds(all.map(e=>e.id));
    await arrange([shanti.id,ganapati.id,saraswati.id]);
    await openBook(second);await checkIds([saraswati.id,ganapati.id]);
    if(JSON.stringify(originals)!==JSON.stringify(await saved()))throw Error('Adding or ordering references changed a journal entry.');
    await chapter('Ganapati').click();
    await page.locator('[data-action=journal-entry-menu]:visible').click();
    await page.locator('[data-action=journal-delete]:visible').click();
    await page.getByRole('heading',{name:second,exact:true}).waitFor();
    await checkIds([saraswati.id]);
    await openBook(first);await checkIds([shanti.id,saraswati.id]);
    await page.locator('#toast-undo:visible').click();
    await chapter('Ganapati').waitFor();await checkIds([shanti.id,ganapati.id,saraswati.id]);
    await openBook(second);await checkIds([saraswati.id,ganapati.id]);
    await chapter('Saraswati').click();await page.locator('[data-action=journal-edit]:visible').click();
    if(!await page.locator('.journal-book-notice:visible').count())throw Error('Missing notice that edits update all books.');
    const edit=saraswati.body+'\n\nಓಂ ಶಾಂತಿಃ ॥';
    await editor.fill(edit);
    await page.locator('[data-action=journal-save]:visible').click();await page.locator('[data-action=journal-edit]:visible').waitFor();
    const nav=page.locator('.book-reading-nav');
    if(!(await nav.innerText()).includes('1 of 2'))throw Error('Editing lost the current chapter position.');
    await nav.getByRole('button',{name:'Next chapter'}).click();
    if(await page.locator('.journal-read-title').innerText()!=='Ganapati')throw Error('Wrong next chapter.');
    await nav.getByRole('button',{name:'Contents'}).click();
    await action('shelf').click();
    await action('continue').filter({hasText:'Ganapati'}).click();
    if(!(await nav.innerText()).includes('2 of 2'))throw Error('Shelf did not resume the correct chapter.');
    await back();await openBook(first);
    await chapter('Saraswati').click();
    if(await page.locator('.journal-reading:visible').textContent()!==edit)throw Error('Second book edit was absent from the first book.');
    await back();
    const edited=await saved();
    await action('arrange').click();await action('remove').and(page.locator('[data-id="'+saraswati.id+'"]')).click();
    await page.locator('#book-pages [data-book-action=remove]:focus').waitFor();
    await action('arrange').click();
    await checkIds([shanti.id,ganapati.id]);
    await openBook(second);await checkIds([saraswati.id,ganapati.id]);
    if(JSON.stringify(edited)!==JSON.stringify(await saved()))throw Error('Removing a book reference changed the original entry, its history or its date.');
    await page.setViewportSize({width:320,height:740});
    if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))throw Error('Table of contents overflowed at 320 px.');
    await action('shelf').click();await back();
    if(!await shortcut.evaluate(node=>node===document.activeElement))throw Error('Books shortcut lost return focus.');
    const dated=id=>page.locator('[data-action=journal-view-entry][data-id="'+id+'"]:visible');
    for(const entry of all)await dated(entry.id).waitFor();
    await dated(saraswati.id).click();
    if(await page.locator('.journal-reading:visible').textContent()!==edit)throw Error('The dated journal lost its edited verse.');
    await page.locator('[data-action=journal-entry-menu]:visible').click();
    await page.getByRole('button',{name:'Add to book',exact:true}).click();
    const form=page.locator('#entry-book-form');await form.locator('select[name=book]').selectOption({label:first});
    await form.locator('button[type=submit]').click();await form.waitFor({state:'hidden'});
    await back();
    await page.getByRole('button',{name:'Calendar',exact:true}).click();
    await page.locator('#calendar-layer').selectOption('journal');await page.locator('#calendar [aria-current=date]').click();
    await page.locator('#calendar-range [data-id=day]').click();
    for(const entry of all)await dated(entry.id).waitFor();
    if(JSON.stringify(edited)!==JSON.stringify(await saved()))throw Error('Re-adding an entry through its own menu changed its source record.');
    await page.getByRole('button',{name:'Journal',exact:true}).click();await shortcut.click();
    await createBook('Reading notes');
    await addEntries([saraswati],true);
    const hidden=(await saved()).find(entry=>entry.id===saraswati.id);
    const prior=edited.find(entry=>entry.id===saraswati.id);
    if(!hidden.bookOnly||hidden.body!==edit||JSON.stringify(hidden.history)!==JSON.stringify(prior.history))
      throw Error('Changing visibility lost the original chapter or its revisions.');
    if(!await chapter('Saraswati').filter({hasText:'Book only'}).count())throw Error('Hidden chapter missing label.');
    if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))throw Error('Book actions overflowed at 320 px.');
    await action('write').click();
    names.push('Quiet chapter');
    await page.locator('.journal-title-field:visible').fill('Quiet chapter');
    await editor.fill('Keep this entry in Books.');
    await page.locator('[data-action=journal-cancel]:visible').click();
    await page.locator('#journal-leave-draft').click();
    if((await saved()).some(e=>e.title==='Quiet chapter'))throw Error('Pausing published an unfinished chapter.');
    await page.locator('#drafts-button').click();
    const draft=page.locator('#sheet li').filter({hasText:'Quiet chapter'});
    if(!/Reading notes · .*\d+:\d+/.test(await draft.innerText()))throw Error('The chapter draft needs a book and time.');
    await draft.locator('[data-action=open-draft]').click();
    if(await editor.innerText()!=='Keep this entry in Books.')throw Error('Paused chapter lost its body.');
    await page.locator('[data-action=journal-link-task]:visible').click();
    await page.locator('#journal-link-form').filter({hasText:'won’t link back'}).waitFor();
    await page.locator('#sheet [data-action=close]').click();
    await page.locator('[data-action=journal-save]:visible').click();await page.locator('[data-action=journal-edit]:visible').waitFor();
    const quiet=(await saved()).find(entry=>entry.title==='Quiet chapter');
    if(!quiet?.bookOnly||quiet.targetBookId)throw Error('New chapter visibility or persisted destination was incorrect.');
    await page.locator('[data-action=journal-entry-menu]:visible').click();
    await page.locator('[data-action=journal-create-task]:visible').click();
    await page.locator('#journal-task-form').filter({hasText:'won’t link back'}).waitFor();
    await page.locator('#journal-task-title').fill('Follow up');
    await page.locator('#journal-task-form button[type=submit]').click();
    await page.locator('.journal-link-title').click();
    if(await page.locator('#task-form .task-source').count())throw Error('Task exposed a book-only chapter.');
    await page.locator('#task-form [data-action=cancel]').click();
    await back();await checkIds([saraswati.id,quiet.id]);
    await action('shelf').click();await back();
    await dated(ganapati.id).waitFor();
    if(await dated(quiet.id).count()||await dated(saraswati.id).count())throw Error('Timeline listed a book-only entry.');
    await page.evaluate(id=>dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'showJournalEntry',id}})),quiet.id);
    await page.locator('#toast-text').filter({hasText:'unavailable'}).waitFor();
    await dated(ganapati.id).waitFor();
    await page.getByRole('button',{name:'Calendar',exact:true}).click();
    await page.locator('#calendar-layer').selectOption('journal');await page.locator('#calendar-range [data-id=day]').click();
    await dated(ganapati.id).waitFor();
    if(await dated(quiet.id).count()||await dated(saraswati.id).count())throw Error('Calendar listed a book-only entry.');
    await page.getByRole('button',{name:'Journal',exact:true}).click();await shortcut.click();
    await action('open').filter({hasText:'Reading notes'}).click();
    await page.locator('.book-options:visible summary').click();
    await action('delete').click();await page.locator('#delete-book').click();
    await chapter('Quiet chapter').waitFor();
    if(await chapter('Saraswati').count())throw Error('Unfiled listed a chapter that still belongs to other books.');
    await chapter('Quiet chapter').click();
    await page.locator('[data-action=journal-entry-menu]:visible').click();
    await page.getByRole('button',{name:'Add to book',exact:true}).click();
    await form.locator('select[name=book]').selectOption({label:first});
    await form.locator('button[type=submit]').click();await form.waitFor({state:'hidden'});
    await back();await action('open').filter({hasText:first}).click();
    await chapter('Quiet chapter').waitFor();
    await action('arrange').click();await action('remove').and(page.locator('[data-id="'+quiet.id+'"]')).click();
    await action('shelf').click();await chapter('Quiet chapter').waitFor();
    if(!(await saved()).find(entry=>entry.id===quiet.id)?.bookOnly)throw Error('Last removal exposed the entry.');
    await chapter('Quiet chapter').click();
    await page.locator('[data-action=journal-entry-menu]:visible').click();
    await page.locator('[data-action=journal-visibility][data-visibility=journal]:visible').click();
    await back();await back();await dated(quiet.id).waitFor();
    await dated(quiet.id).click();await page.locator('[data-action=journal-entry-menu]:visible').click();
    await page.getByRole('button',{name:'Add to book',exact:true}).click();
    await form.locator('select[name=book]').selectOption({value:''});
    await form.locator('input[name=bookOnly]').check();await form.locator('button[type=submit]').click();
    const create=page.locator('#book-name-form');
    if(!await create.locator('input[name=bookOnly]').isChecked())throw Error('New book lost the requested visibility.');
    await create.locator('#book-name').fill('Essays');await create.locator('button[type=submit]').click();
    await create.waitFor({state:'hidden'});await back();
    if(await dated(quiet.id).count())throw Error('Adding to a new book ignored the visibility choice.');
    await shortcut.click();await action('open').filter({hasText:'Essays'}).click();
    await chapter('Quiet chapter').waitFor();
    await action('shelf').click();
    await page.setViewportSize({width:1360,height:800});
    await action('import').click();
    const panel=page.locator('#copy-panel'),body='A long page with several paragraphs.\n\n'.repeat(70);
    const pages=Array.from({length:32},(_,i)=>'Notebook page '+String(i+1).padStart(2,'0'));
    const md='# Field notes\n\n'+pages.map((name,i)=>'## '+name+'\n\n'+(i===19?body:'Entry '+(i+1))).join('\n\n');
    await panel.locator('input[type=file]').setInputFiles({name:'Notes.md',mimeType:'text/markdown',buffer:Buffer.from(md)});
    await panel.getByLabel('Start chapters at').selectOption('2');
    await panel.locator('[data-row="31"]').waitFor();
    await panel.locator('[data-copy=import]').click();
    const list=page.locator('#book-pages:visible'),reader=page.locator('.journal-page-scroll:visible');
    const search=page.locator('#book-search:visible'),active=page.locator('#book-pages [aria-current=page]:visible');
    const checkPage=async index=>{
      const name=pages[index];
      await page.locator('.journal-read-title:visible').filter({hasText:name}).waitFor();
      if(!(await active.innerText()).includes(name))throw Error('Book selection did not follow its reader.');
    };
    await checkPage(0);
    const shelf=page.locator('#book-shelf:visible'),full=await toc();
    if(full.length!==32||!(await shelf.locator('[aria-current]').innerText()).includes('Field notes'))
      throw Error('Import did not open the book alongside its pages.');
    const bounds=await Promise.all([shelf,list,reader].map(node=>node.boundingBox()));
    if(bounds.some((b,i)=>i&&b.x<bounds[i-1].x+bounds[i-1].width))throw Error('Book panes overlap.');
    for(const [id,element] of [['rail',page.locator('#rail')],['shelf',shelf],['pages',list]]){
      const button=page.locator('[data-pane='+id+']');
      await button.click();
      if(await element.isVisible()||!await reader.isVisible())throw Error('Pane did not collapse independently: '+id);
      await button.click();await element.waitFor();
    }
    const rail=page.getByRole('separator',{name:'Sidebar width'});
    const width=await rail.getAttribute('aria-valuenow');
    await rail.press('ArrowRight');
    if(await rail.getAttribute('aria-valuenow')===width)throw Error('Sidebar did not resize.');
    await rail.dblclick();
    if(await rail.getAttribute('aria-valuenow')!==width)throw Error('Sidebar divider did not reset.');
    await page.setViewportSize({width:2880,height:1024});
    await page.waitForFunction(before=>document.querySelector('[data-resize=rail]').getAttribute('aria-valuenow')!==before,width);
    const comfort=(await reader.boundingBox()).width;
    const expand=page.locator('[data-pane=expand]');
    await expand.click();
    const expanded=await reader.boundingBox();
    if(expanded.width<=comfort||expanded.x+expanded.width<2800)throw Error('Full width left an unused margin.');
    await expand.click();await page.setViewportSize({width:1360,height:800});
    await page.waitForFunction(before=>document.querySelector('[data-resize=rail]').getAttribute('aria-valuenow')===before,width);
    const divider=page.getByRole('separator',{name:'Pages width'});
    const before=(await list.boundingBox()).width;
    await divider.press('ArrowRight');
    if((await list.boundingBox()).width<=before)throw Error('Divider keyboard resize did not change the width.');
    const box=await divider.boundingBox();
    await page.mouse.move(box.x+6,box.y+40);await page.mouse.down();
    await page.mouse.move(box.x+36,box.y+40);await page.mouse.up();
    if((await list.boundingBox()).width<=before+16)throw Error('Dragging the divider did not resize pages.');
    await search.fill('NOTEBOOK page 2');
    if((await toc()).join()!==full.slice(19,29).join())throw Error('Page search changed the manual order.');
    await search.press('ArrowDown');
    if(!await chapter(pages[19]).evaluate(row=>row===document.activeElement)||
      await page.locator('.journal-read-title:visible').innerText()!==pages[0])throw Error('Focusing the first match opened a page.');
    await page.keyboard.press('ArrowUp');
    if(!await search.evaluate(node=>node===document.activeElement))throw Error('Could not return to page search.');
    await search.press('Enter');await checkPage(19);
    await active.press('ArrowDown');await checkPage(20);
    await active.press('End');await checkPage(28);
    await active.press('Home');await checkPage(19);
    await search.fill('several paragraphs');
    await checkIds([full[19]]);
    if((await list.innerText()).includes('several paragraphs'))throw Error('Book search exposed a disabled excerpt.');
    await search.fill('Keep this entry in Books.');
    if(await action('chapter').count())throw Error('Search crossed the book boundary.');
    await search.press('Escape');await checkIds(full);
    await chapter(pages[19]).click();
    await reader.evaluate(el=>{el.scrollTop=540;});
    await page.locator('[data-action=book-focus]').click();
    if(await shelf.isVisible()||await list.isVisible()||!await reader.isVisible())throw Error('Focus mode left the navigation visible.');
    await page.keyboard.press('Escape');await checkPage(19);
    await reader.evaluate(el=>{el.scrollTop=420;});
    const top=await list.evaluate(el=>el.scrollTop);
    if(!top)throw Error('Expected a scrolled page list.');
    await action('open').filter({hasText:'Essays'}).click();
    await chapter('Quiet chapter').waitFor();
    await action('open').filter({hasText:'Field notes'}).click();await checkPage(19);
    if(await reader.evaluate(el=>el.scrollTop)!==420||Math.abs(await list.evaluate(el=>el.scrollTop)-top)>1)
      throw Error('Book switch lost page or list position.');
    await page.locator('[data-action=journal-edit]:visible').click();
    await editor.fill('Unsaved page draft');
    await chapter(pages[18]).click();
    await page.locator('#journal-leave-keep').click();
    if(await editor.innerText()!=='Unsaved page draft')throw Error('Switching pages discarded an edit.');
    await action('open').filter({hasText:'Essays'}).click();
    await page.locator('#journal-leave-discard').click();
    await chapter('Quiet chapter').waitFor();
    await page.keyboard.press('n');
    await editor.fill('Unlisted private body');
    await page.locator('[data-action=journal-save]:visible').click();
    await active.filter({hasText:'Untitled entry'}).waitFor();
    if((await list.innerText()).includes('Unlisted private body'))throw Error('Disabled previews leaked a chapter body.');
    await search.fill('unlisted PRIVATE');
    if(await action('chapter').count()!==1||!await active.isVisible())throw Error('Book-only body was not searchable inside the book.');
    await search.press('Escape');
    await action('open').filter({hasText:'Field notes'}).click();await checkPage(19);
    await page.setViewportSize({width:390,height:740});
    await page.getByRole('button',{name:'Contents',exact:true}).click();
    await search.fill('NOTEBOOK');
    await chapter(pages[22]).scrollIntoViewIfNeeded();
    const scroll=await page.evaluate(()=>window.scrollY);
    await chapter(pages[22]).click();
    if(await list.count()||await shelf.isVisible())throw Error('Phone reader did not hide the navigation.');
    await back();await search.waitFor();
    await page.waitForFunction(top=>Math.abs(window.scrollY-top)<3,scroll);
    if(!scroll||await search.inputValue()!=='NOTEBOOK'||!await chapter(pages[22]).evaluate(el=>el===document.activeElement))
      throw Error('Phone Back lost the title filter, selection or list context.');
    return 'Verified book visibility, ordering, Unicode, sharing, navigation, reading positions, draft protection and phone drill-down.';
  }finally{if(startViewport)await page.setViewportSize(startViewport);}
}
