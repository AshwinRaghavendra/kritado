import assert from 'node:assert/strict';
import {topics,tours} from '../trial/tours.js';

export default async page=>{
  const home=page.url(),guide=new URL('guide.html',home).href;
  const fits=async label=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),label);
  const loc=selector=>page.locator(selector);
  await page.setViewportSize({width:320,height:660});
  await loc('.intro-actions a[href="#install"]').click();
  assert.equal(new URL(page.url()).hash,'#install');
  await loc('#install-title').waitFor();
  await fits('Get Kritado');
  const urls=selector=>loc(selector).evaluateAll(links=>links.map(a=>a.href));
  assert.deepEqual(await urls('#install .store'),[
    'https://apps.apple.com/app/id6837053131',
    'https://apps.microsoft.com/detail/9NPT457PXFN4'
  ]);
  // The Play Store listing is gated until the tester joins the group and opts in.
  assert.deepEqual(await urls('#install #android ol li a'),[
    'https://groups.google.com/g/kritadotester',
    'https://play.google.com/apps/testing/com.ashwinraghavendra.kritado',
    'https://play.google.com/store/apps/details?id=com.ashwinraghavendra.kritado'
  ]);
  await page.emulateMedia({reducedMotion:'reduce'});
  await loc('.preview:not(.playing)').waitFor();
  for(const [i,id] of ['today','month','linked-task'].entries()){
    await loc('.preview-controls [aria-pressed]').nth(i).click();
    const scene=loc('.scenes a:visible');
    assert.equal(await scene.getAttribute('href'),'sample.html#'+id);
    await scene.locator('img').evaluate(img=>img.decode());
    await fits(id+' preview');
  }
  await loc('.playback').click();
  await loc('.preview.playing').waitFor();
  await loc('.playback').click();
  await loc('.preview:not(.playing)').waitFor();
  await page.emulateMedia({reducedMotion:null});
  const examples=[];
  for(const topic of Object.keys(topics)){
    const id='#examples-'+topic;
    await loc('.topics a[href="'+id+'"]').click();
    assert.equal(await loc('.trial-tour .examples:visible').count(),1);
    // A hidden topic's lazy image has no current request until it enters the viewport.
    const shot=id+' .spotlight img';
    await loc(shot).scrollIntoViewIfNeeded();
    await page.waitForFunction(selector=>{
      const img=document.querySelector(selector);
      return img?.complete&&img.naturalWidth===390&&img.naturalHeight===844;
    },shot);
    await loc(shot).evaluate(img=>img.decode());
    if(await loc(id+' summary').count()){
      assert(await loc(id+' details li').count()>1,'A single example should be visible directly');
      await loc(id+' summary').click();
    }
    const ids=await loc(id+' a[href^="sample.html#"]:visible').evaluateAll(links=>links.map(a=>a.hash.slice(1)));
    assert.deepEqual([...ids].sort(),tours.filter(t=>t.topic===topic).map(t=>t.id).sort());
    examples.push(...ids);
    await fits(topic+' examples');
  }
  await page.goto(new URL('#downloads',home).href);
  await loc('#downloads[open]').waitFor();
  for(const path of await loc('a[download]').evaluateAll(a=>a.map(l=>l.href))){
    const response=await page.request.get(path);
    assert(response.ok()&&(await response.body()).length>0,path);
  }
  await page.goto(guide);
  // The first three steps precede the task screenshot. The next instruction is step four.
  assert.equal(await loc('#start figure:has(img[src$="/create.png"]) + ol').evaluate(list=>list.start),4);
  const assets=await loc('article figure img').evaluateAll(images=>images.map(i=>({src:i.src,alt:i.alt})));
  assert(assets.length>0);
  for(const {src,alt} of assets){
    assert(alt.trim()&&src.startsWith(new URL('screenshots/',home).href));
    assert((await page.request.get(src)).ok(),src);
  }
  for(const width of [320,768,1280]){
    await page.setViewportSize({width,height:780});
    await page.goto(guide+'#tasks');
    await loc('#tasks').waitFor();
    await fits('Guide '+width);
    await loc('#lookup').fill('Restore');
    await loc('#matches a[href^="#data-"]').first().click();
    await loc('#data').waitFor();
    await fits('Data '+width);
    await loc('#data .zoom').first().click();
    await loc('#viewer[open]').waitFor();
    await page.keyboard.press('Escape');
    await loc('#lookup').fill('absent-search-term-zzz');
    assert.match(await loc('#matches p').innerText(),/No matches/);
    await page.keyboard.press('Escape');
    if(width<=840)await loc('#contents-toggle').click();
    await loc('#contents [data-topic="journal"] summary').click();
    await loc('#contents a[href="#journal"]').click();
    await loc('#journal').waitFor();
    await fits('Journal '+width);
  }

  // Check the destination itself. A click that only opens the parent menu is a failure.
  const destinations={
    today:'#today-attention',brief:'.brief-note','list-notes':'.pin-open','weekend-project':'#add-section',
    checklist:'#task-checklist[open] #step-rows input[type=text]',inbox:'#review-list',
    schedule:'#task-schedule[open]',repeat:'#task-repeat[open]',bulk:'#bulk-form',
    trash:'#agenda-content [data-id=tray]','quick-add':'#capture-title','smart-capture':'[data-choices] button',
    templates:'.template-categories',search:'#search-field',focus:'#focus-form',lists:'#list-order',
    timeline:'.journal-timeline-entry',write:'.journal-writing-field .rich-input',prompts:'#sheet-title:has-text("Journal templates")',
    'follow-ups':'#follow-up-lines','linked-task':'.journal-reading:has-text("Find a clay pot")',
    history:'.journal-history [data-version="1"]',book:'#book-search',
    reorder:'[data-book-action=arrange][aria-pressed=true]',reference:'.journal-reading:has-text("runners")',
    'share-book':'#copy-panel [data-row]',month:'#calendar-range [data-id=month][aria-pressed=true]',
    week:'#calendar-range [data-id=week][aria-pressed=true]',day:'#calendar-range [data-id=day][aria-pressed=true]',
    review:'#journal-review-title:has-text("Weekly review")',invitation:'#calendar-import-options',
    appearance:'.palette-choice',planning:'#preference-carry',activity:'.activity-linked',
    help:'#guide-search',welcome:'#sheet-title:has-text("Welcome")',import:'#ms-todo-lists',
    'receive-list':'#sheet:has-text("Pack the seed envelopes")','receive-book':'#sheet:has-text("Mint tea")',
    'receive-entry':'#sheet:has-text("bottom pair of leaves")','journal-export':'#journal-export-form',
    'share-list':'#sheet-title:has-text("Share tasks")',export:'[data-action=backup]'
  };
  const failures=[];
  await page.setViewportSize({width:390,height:844});
  for(const id of examples){
    await page.goto('about:blank'); // changing just the fragment would reuse the previous workspace
    await page.goto(new URL('sample.html#'+id,home).href);
    try{
      await loc(destinations[id]).first().waitFor({timeout:4500});
      assert.equal(await loc('#sample-help[open]').count(),0);
      await fits(id);
      if(id==='brief'){
        assert.match(await loc('.brief-note').innerText(),/Keep the mint in its own pot/);
        await loc('.brief-note [data-action=list-note-visit]').click();
        await loc('.pin-open:has-text("A plan for the balcony")').waitFor();
      }
      if(id==='list-notes'){
        const checked=loc('.routine-step[aria-checked=true]');
        assert.equal(await checked.count(),1);
        await loc('.routine-step:has-text("Fill the pot with soil")').click();
        await checked.nth(1).waitFor();
        await loc('[data-action=list-note-reset]').click();
        await checked.first().waitFor({state:'detached'});
        await loc('#toast-undo').click();
        await checked.nth(1).waitFor();
        await loc('.pin-open').click();
        await loc('.journal-reading:has-text("Find a clay pot")').waitFor();
      }
      if(id==='book'){
        await loc('#book-search').fill('Maya');
        const result=loc('.book-chapter:visible');
        assert.equal(await result.count(),1);
        assert.match(await result.innerText(),/Two cuttings from Maya/);
        await result.click();
        await loc('[aria-label="Next chapter"]').click();
        await loc('.journal-read-title:has-text("A plan for the balcony")').waitFor();
      }
    }catch(error){failures.push(id+' '+error.message.slice(0,160));}
  }
  assert.deepEqual(failures,[]);
  await page.goto('about:blank');
  await page.goto(new URL('sample.html#unknown',home).href);
  await loc('#today-attention').waitFor();
  await loc('.trial-exit').click();
  assert.equal(await loc('#sample-title').innerText(),tours[0].title);
  await page.keyboard.press('Escape');
  await loc('#inline-title').fill('A disposable example');
  await loc('#inline-title').press('Enter');
  await page.getByText('A disposable example',{exact:true}).first().waitFor();
  await page.reload();
  await loc('#today-attention').waitFor();
  assert.equal(await page.getByText('A disposable example',{exact:true}).count(),0);
};
