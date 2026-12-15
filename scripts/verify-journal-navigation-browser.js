import assert from 'node:assert/strict';

export default async page=>{
  const action=name=>page.locator('[data-action="'+name+'"]:visible').first();
  const more=()=>page.locator('.journal-tools summary').click();
  await page.clock.install({time:new Date('2026-12-14T09:00:00-08:00')});
  await page.route('**/trial-workspace.js',route=>route.fulfill({contentType:'text/javascript',body:`
    import {makeJournal} from './model.js';
    export function trialRecords(){
      return [
        {kind:'settings',value:{id:'preferences',home:'both',welcomeSeen:true,journalPreviews:false}},
        ...Array.from({length:63},(_,i)=>({kind:'journal',value:makeJournal('2026-12-01',{
          id:'j:entry'+i,title:'Garden '+i,body:'Private text',tags:['garden']
        })}))
      ];
    }`}));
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
  assert.equal(await page.locator('.journal-timeline-entry time').count(),48);
  assert.equal(await page.locator('.journal-tools [data-id=day]').count(),0);
  // Date browsing must preserve pagination and not change the next writing date.
  await heading.click();
  assert.equal(await page.locator('#calendar-layer').inputValue(),'journal');
  assert.equal(await page.locator('#calendar .date-cell.chosen').getAttribute('data-id'),'2026-12-01');
  await action('journal-calendar-back').click();
  assert.ok(await heading.evaluate(button=>document.activeElement===button));
  assert.equal(await page.locator('.journal-timeline-entry').count(),48);
  await page.locator('.journal-calendar').click();await page.keyboard.press('Escape');
  await page.locator('#journal-library:visible').waitFor();
  await more();await action('journal-template').click();await action('journal-use-template').click();
  assert.equal(await page.locator('#journal-entries').getAttribute('data-day'),'2026-12-14');
  await page.locator('.journal-title-field').fill('Reflection');
  await page.locator('#journal-writing-actions>summary').click();await action('journal-details').click();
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
  await page.locator('.journal-selection-task').click();
  assert.equal(await page.locator('#journal-task-title').inputValue(),'Private text');
  assert.match(await page.locator('#journal-task-form').innerText(),/Linked to Garden/);
  await page.locator('#journal-task-title').fill('Send the estimate');
  await page.locator('#journal-task-form [type=submit]').click();
  await page.locator('.journal-link-title').waitFor();
  assert.equal(await reading.textContent(),'Private text');
  assert.equal(await page.locator('.journal-link-title').innerText(),'Send the estimate');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await action('journal-back').click();

  // Older matches are reachable, and changing the query resets pagination.
  await more();await action('journal-search').click();
  const query=page.locator('#journal-query'),hits=page.locator('.journal-result');
  await query.fill('#garden');
  assert.equal(await hits.count(),60);
  await action('journal-search-more').click();
  assert.equal(await hits.count(),63);
  assert.ok(!await hits.first().locator('.journal-preview').count());
  await query.fill('#walk');
  assert.equal(await hits.count(),1);
  await query.fill('garden');
  assert.equal(await hits.count(),60);
  await page.locator('#sheet [data-action=close]').click();

  // Trash returns to the timeline rather than a blank day with a stale header.
  const entry=page.locator('.journal-timeline-entry').filter({hasText:'Reflection'});
  await entry.click();await action('journal-entry-menu').click();await action('journal-delete').click();
  await page.locator('#journal-library:visible').waitFor();
  assert.equal(await entry.count(),0);
  await page.locator('#toast-undo:visible').click();await entry.waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
};
