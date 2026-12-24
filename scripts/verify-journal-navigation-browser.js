import {browserBridge,seedWorkspace} from './browser-bridge.js';
import assert from 'node:assert/strict';

export default async page=>{
  const action=name=>page.locator('[data-action="'+name+'"]:visible').first();
  const more=()=>page.locator('.journal-tools summary').click();
  await page.clock.install({time:new Date('2026-12-14T09:00:00-08:00')});
  await browserBridge(page,null,(command,data,next)=>command==='writeDrafts'&&window.rejectDraftWrites?false:next());
  await seedWorkspace(page,({makeJournal})=>[
    {kind:'settings',value:{id:'preferences',home:'both',welcomeSeen:true,journalPreviews:false}},
    ...Array.from({length:63},(_,i)=>({kind:'journal',value:makeJournal('2026-12-01',{
      id:'j:entry'+i,title:'Garden '+i,body:'Private text',tags:['garden']
    })}))
  ]);
  await page.setViewportSize({width:320,height:740});
  await page.goto(new URL('./sample.html',page.url()).href);
  await page.getByRole('button',{name:'Journal',exact:true}).click();

  // One heading per day, even when a page break falls in the middle of a day.
  const heading=page.locator('.journal-date-heading button');
  assert.equal(await heading.count(),1);
  assert.equal(await page.locator('.journal-timeline-entry').count(),24);
  await action('journal-library-more').click();
  assert.equal(await page.locator('.journal-timeline-entry').count(),48);
  assert.equal(await heading.count(),1);
  assert.ok(await page.locator('.journal-timeline-entry').nth(24).evaluate(row=>row===document.activeElement));
  assert.equal(await page.locator('.journal-timeline-entry time').count(),48);
  assert.equal(await page.locator('.journal-tools [data-id=day]').count(),0);
  // Date browsing must preserve pagination and not change the next writing date.
  await heading.click();
  assert.equal(await page.locator('#calendar-layer').inputValue(),'journal');
  assert.equal(await page.locator('.journal-preview:visible').count(),0);
  assert.equal(await page.locator('#calendar .date-cell.chosen').getAttribute('data-id'),'2026-12-01');
  await action('journal-calendar-back').click();
  assert.ok(await heading.evaluate(button=>document.activeElement===button));
  assert.equal(await page.locator('.journal-timeline-entry').count(),48);
  await page.locator('.journal-calendar').click();await page.keyboard.press('Escape');
  await page.locator('#journal-library:visible').waitFor();
  await more();await action('journal-template').click();await action('journal-use-template').click();
  assert.equal(await page.locator('#journal-entries').getAttribute('data-day'),'2026-12-14');
  await page.locator('.journal-title-field').fill('Reflection');
  await action('journal-details').click();
  await page.locator('#journal-tags').fill('#Walk, walk');
  await page.locator('#journal-details-form [type=submit]').click();
  await action('journal-save').click();
  await action('journal-edit').waitFor();
  assert.match(await page.locator('.journal-status').innerText(),/Saved.*\d+:00/);
  assert.equal(await action('journal-tag').innerText(),'#Walk');
  await action('journal-back').click();

  // A selected passage seeds an editable task without touching the source prose.
  const source=page.locator('.journal-timeline-entry').filter({hasText:'Garden '}).first();
  await source.click();
  const reading=page.locator('.journal-reading');
  assert.ok(!await page.locator('.journal-status').isVisible());
  assert.ok(!await page.locator('.journal-selection-task').isVisible());
  await reading.selectText();
  await action('journal-create-task').click();
  assert.equal(await page.locator('#journal-task-title').inputValue(),'Private text');
  assert.match(await page.locator('#journal-task-form').innerText(),/Linked to Garden/);
  await page.locator('#journal-task-title').fill('Send the estimate');
  await page.locator('#journal-task-form [type=submit]').click();
  await page.locator('.journal-link-title').waitFor();
  assert.equal(await reading.textContent(),'Private text');
  assert.equal(await page.locator('.journal-link-title').innerText(),'Send the estimate');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  // A same-entry return should dismiss the task, preserve its edits, and leave
  // the original Back destination intact.
  const back=await action('journal-back').innerText();
  await page.locator('.journal-link-title').click();
  await page.locator('#task-title').fill('Send the revised estimate');
  await page.locator('.task-source').filter({hasText:'Return to open entry'}).click();
  assert.ok(!await page.locator('#sheet').isVisible());
  assert.equal(await action('journal-back').innerText(),back);
  await page.locator('.journal-link-title').click();
  assert.equal(await page.locator('#task-title').inputValue(),'Send the revised estimate');
  await page.locator('#task-form [data-action=cancel]').click();
  await action('journal-back').click();
  await page.locator('#journal-library:visible').waitFor();

  // Older matches are reachable, and changing the query resets pagination.
  await more();await action('journal-search').click();
  const query=page.locator('#journal-query'),hits=page.locator('.journal-result');
  await query.fill('#garden');
  await hits.first().filter({hasText:'Garden '}).waitFor();
  assert.equal(await hits.count(),60);
  await action('journal-search-more').click();
  assert.equal(await hits.count(),63);
  assert.ok(!await hits.first().locator('.journal-preview').count());
  await query.fill('#walk');
  await hits.first().filter({hasText:'Reflection'}).waitFor();
  assert.equal(await hits.count(),1);
  await query.fill('garden');
  await hits.first().filter({hasText:'Garden '}).waitFor();
  assert.equal(await hits.count(),60);
  await page.locator('#sheet [data-action=close]').click();

  // Trash returns to the timeline rather than a blank day with a stale header.
  const entry=page.locator('.journal-timeline-entry').filter({hasText:'Reflection'});
  await entry.click();await action('journal-entry-menu').click();await action('journal-delete').click();
  await page.locator('#journal-library:visible').waitFor();
  assert.equal(await entry.count(),0);
  await page.locator('#toast-undo:visible').click();await entry.waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));

  // Pausing requires a confirmed local write, even on retry. Neither attempt
  // should change the saved entry or expose the draft body in the list.
  await entry.click();await action('journal-edit').click();
  const field=page.locator('.journal-writing-field .rich-input:visible'),text='Local draft only.\n'.repeat(80);
  await page.evaluate(()=>{window.rejectDraftWrites=true;});
  await field.fill(text);
  const reader=page.locator('.journal-page-scroll:visible');
  const copies=await field.evaluate(el=>{
    const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
    let pos=300,node;
    while((node=walker.nextNode())){
      if(pos<=node.length){getSelection().collapse(node,pos);break;}
      pos-=node.length+1;
    }
    const clone=Range.prototype.cloneContents;
    let copies=0;
    Range.prototype.cloneContents=function(){copies++;return clone.call(this);};
    try{
      for(let i=0;i<=pos;i++){
        getSelection().collapse(node,i);
        el.dispatchEvent(new Event('pointerup'));
      }
      return copies;
    }finally{Range.prototype.cloneContents=clone;}
  });
  assert.equal(copies,0);
  await reader.evaluate(el=>{el.scrollTop=400;});
  await action('journal-cancel').click();await page.locator('#journal-leave-draft').click();
  await page.locator('#journal-leave-error').filter({hasText:'Could not keep'}).waitFor();
  assert.equal(await page.locator('.journal-text').inputValue(),text);
  await page.evaluate(()=>{window.rejectDraftWrites=false;});
  await page.locator('#journal-leave-draft').click();
  await action('journal-edit').filter({hasText:'Resume draft'}).waitFor();
  assert.doesNotMatch(await reading.innerText(),/Local draft only/);
  await action('journal-back').click();await page.locator('#drafts-button').click();
  assert.doesNotMatch(await page.locator('#sheet').innerText(),/Local draft only/);
  await page.locator('[data-action=open-draft][data-id^="journal:"]').click();
  await field.waitFor();
  assert.equal(await page.locator('.journal-text').inputValue(),text);
  assert.equal(await page.locator('.journal-text').evaluate(el=>el.selectionStart),300);
  assert.equal(await reader.evaluate(el=>el.scrollTop),400);
  await page.evaluate(()=>{
    const text=JSON.stringify({format:'kritado-list',version:1,title:'Supplies',tasks:[{title:'Pack the seeds'}]});
    dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'sharedCopy',id:'copy1',text}}));
  });
  await page.locator('#journal-leave-draft').click();
  await page.locator('#copy-panel').filter({hasText:'Pack the seeds'}).waitFor();
};
