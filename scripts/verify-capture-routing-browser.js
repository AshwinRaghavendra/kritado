import assert from 'node:assert/strict';

export default async page=>{
  const sample=new URL('./sample.html',page.url()).href;
  const first=s=>page.locator(s).first(),click=s=>first(s).click();
  const saved=title=>page.evaluate(async title=>[...(await import('./workspace.js')).data.task.values()].find(t=>t.title===title),title);
  const submit=async()=>{
    await click('#capture-form [type=submit]');
    await first('#sheet').waitFor({state:'hidden'});
  };
  await page.clock.setFixedTime(new Date('2030-02-01T20:00:00Z'));
  await page.goto(sample);
  await click('.rail-add');
  assert.equal(await first('#capture-plan').inputValue(),'2030-02-01');
  await first('#capture-title').fill('Buy bread');
  await submit();
  assert.equal((await saved('Buy bread')).planned,'2030-02-01');
  await page.keyboard.press('n');
  assert.equal(await first('#capture-plan').inputValue(),'2030-02-01');
  await page.setViewportSize({width:320,height:720});
  const title=first('#capture-title'),preview=first('#capture-batch');
  const lines='Call tomorrow at 9am @Home #errands\nBuy milk\nWater every day @Home';
  await title.fill(lines);
  assert.match(await preview.innerText(),/Home.*Feb 2.*9:00.*#errands/);
  assert.deepEqual(await preview.locator('strong').allTextContents(),['Call','Buy milk','Water']);
  assert.ok(await first('#sheet').evaluate(n=>n.scrollWidth<=n.clientWidth));
  await first('#capture-list').selectOption('projects');
  await first('#capture-plan').fill('2030-02-08');
  assert.match(await preview.innerText(),/Weekend project.*Feb 8.*9:00/);
  await click('[data-action=capture-defaults]');
  await submit();
  const call=await saved('Call'),milk=await saved('Buy milk'),water=await saved('Water');
  assert.deepEqual([call.listId,call.planned,call.reminder,call.tags],['home','2030-02-02','2030-02-02T09:00',['errands']]);
  assert.deepEqual([milk.listId,milk.planned,milk.reminder,milk.tags],['','2030-02-01','',[]]);
  assert.deepEqual([water.listId,water.repeat],['home','daily']);
  await click('#capture-view');
  assert.equal(await page.locator('.capture-results button').count(),3);
  await page.keyboard.press('Escape');
  await click('#toast-undo');
  await first('#capture-view').waitFor({state:'detached'});
  assert.equal(await saved('Call'),undefined);
  await click('#mobile-inline .expand-capture');
  await title.fill(lines);
  await first('#capture-list').selectOption('projects');
  await first('#capture-section').selectOption('supplies');
  await click('#capture-clear-day');
  await submit();
  for(const name of ['Call tomorrow at 9am','Buy milk','Water every day']){
    const t=await saved(name);
    assert.deepEqual([t.listId,t.section,t.planned,t.reminder,t.repeat],['projects','supplies','','','none']);
  }
  await click('#today-attention [data-id=picks]');
  await first('#inline-title').fill('Buy flour');
  await first('#inline-title').press('Enter');
  await first('#capture-view:text-is("View task")').waitFor();
  assert.ok(await first('#toast').evaluate(t=>t.scrollWidth<=t.clientWidth));
  await click('#capture-view');
  assert.equal(await first('#task-title').inputValue(),'Buy flour');
  await page.keyboard.press('Escape');
  assert.equal(await first('#today-attention [data-id=picks]').getAttribute('aria-pressed'),'true');
  await click('#toast-undo');
  await first('#capture-view').waitFor({state:'detached'});
  assert.equal(await saved('Buy flour'),undefined);

  // Removing a reminder from one line must not suppress a different task's
  // reminder merely because both phrases start at the same column.
  await click('#mobile-inline .expand-capture');
  await title.fill('Read tomorrow at 9am');
  await click('#capture-chips [aria-label*="9am"]');
  await title.fill('Read tomorrow at 9am\nWalk tomorrow at 9am');
  await submit();
  assert.equal((await saved('Read at 9am')).reminder,'');
  assert.equal((await saved('Walk')).reminder,'2030-02-02T09:00');
}
