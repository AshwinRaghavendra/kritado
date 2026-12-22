import {seedWorkspace} from './browser-bridge.js';
import assert from 'node:assert/strict';

export default async page=>{
  const sample=new URL('./sample.html',page.url()).href;
  let home='both';
  await seedWorkspace(page,({makeJournal,makeTask},{home})=>[
    {kind:'settings',value:{id:'preferences',home,welcomeSeen:true,journalPreviews:false}},
    {kind:'task',value:makeTask('Garden supplies',{id:'supplies',tags:['garden']})},
    {kind:'journal',value:makeJournal('2026-12-01',{id:'j:chapter',title:'Garden chapter',body:'Private garden text',tags:['garden'],bookOnly:true})},
    {kind:'journal',value:makeJournal('2026-12-01',{id:'j:garden',title:'My garden',body:'Private text',tags:['garden']})},
    {kind:'journal',value:makeJournal('2026-11-15',{id:'j:walk',title:'Garden walk',body:'Private text',tags:['walk']})}
  ],()=>({home}));
  const el=selector=>page.locator(selector);
  const action=name=>el('[data-action="'+name+'"]:visible').first();
  const both=el('[data-action=search-scope][data-id=both]');
  await page.setViewportSize({width:360,height:760});
  await page.goto(sample);
  await action('search').click();
  assert(!await el('#search-in-journal').isVisible());
  assert(!await el('#save-search').isVisible());
  await el('#search-field').fill('walk');
  await action('search-elsewhere').waitFor();
  assert((await el('#search-status').boundingBox()).y<(await action('search-elsewhere').boundingBox()).y);
  assert.equal(await el('#journal-search-results .journal-result').count(),0);
  await action('search-elsewhere').click();
  assert.equal(await el('#journal-query').inputValue(),'walk');
  await el('#journal-search-results [data-id="j:walk"]').waitFor();
  await el('#journal-query').fill('supplies');
  await action('search-elsewhere').click();
  await el('#search-results [data-id=supplies]').first().waitFor();
  assert.equal(await el('#search-field').inputValue(),'supplies');
  await el('#search-field').fill('');
  await both.click();
  assert(!await el('#journal-search-results').isVisible());
  await el('#search-field').fill('garden');
  await el('#search-results .task-body').waitFor();
  await el('#journal-search-results .journal-result').first().waitFor();
  assert.equal(await el('#journal-search-results .journal-result').count(),2);
  assert.equal(await el('#journal-search-results [data-id="j:chapter"]').count(),0);
  assert(!await el('.journal-preview').count());
  assert.equal(await el('#sheet input[type=search]:visible').count(),1);
  await el('#journal-search-results [data-id="j:garden"]').click();
  await action('journal-back').click();
  assert.equal(await both.getAttribute('aria-pressed'),'true');
  assert.equal(await el('#search-field').inputValue(),'garden');
  await el('#search-results .task-body').click();
  await action('journal-task-note').click();
  await page.keyboard.press('Escape');
  await el('#sheet .results-back').waitFor();
  await el('#task-form [data-action=cancel]').click();
  assert(await el('#journal-search-results').isVisible());
  await el('#journal-search-results [data-id="j:garden"]').click();
  await action('journal-tag').click();
  assert.equal(await el('#journal-search-results .journal-result').count(),1);
  await both.click();
  assert.equal(await el('#search-results .task-body').count(),1);
  await el('#search-results .task-body').click();
  await el('#task-form summary').filter({hasText:'Organize'}).click();
  await action('task-tag').click();
  assert.equal(await el('#search-tag').getAttribute('data-id'),'garden');
  await el('[data-action=search-scope][data-id=journal]').click();
  await action('remove-search-tag').click();
  assert.equal(await el('#journal-search-results .journal-result').count(),2);

  await page.setViewportSize({width:1250,height:820});
  await el('[data-action=search-scope][data-id=tasks]').click();
  await el('#search-field').fill('garden');
  await el('#search-filters summary').click();
  await el('#search-results .task-body').waitFor({state:'visible'});
  const match=await el('#search-results .task-body').boundingBox();
  const filters=await el('#search-filters').boundingBox();
  assert(match.x>=filters.x+filters.width&&match.y<filters.y+filters.height);
  await el('#save-search summary').click();
  await el('[name=filterName]').fill('Garden tasks');
  await el('#save-search [type=submit]').click();
  await action('search-scope').waitFor();
  await el('#save-search summary').filter({hasText:'Manage saved search'}).waitFor();

  for(home of ['tasks','journal']){
    await page.goto(sample);
    await action('search').click();
    assert.equal(await both.count(),0);
    assert.equal(await el('#search-in-'+home).count(),1);
    await el('#search-in-'+home+' input[type=search]').first().fill('missing');
    await page.getByText(home==='journal'?'0 entries':'No matching tasks.',{exact:true}).first().waitFor();
    assert.equal(await el('[data-action=search-elsewhere]').count(),0);
    if(home==='tasks'){
      // Only the related search can match. Returning must wait for its own rows.
      await el('#search-field').fill('garden supplies shopping');
      const related=el('#search-related .task-body[data-id="supplies"]');
      await related.click();
      await el('#task-form [data-action=cancel]').click();
      await el('#search-related .task-body[data-id="supplies"]:focus').waitFor();
    }else{
      await el('#journal-query').fill('Private');
      await el('#journal-search-results [data-id="j:walk"]').waitFor();
      assert.equal(await el('#journal-search-results .journal-result').count(),2);
      assert.equal(await el('#journal-search-results [data-id="j:chapter"]').count(),0);
    }
  }
};
