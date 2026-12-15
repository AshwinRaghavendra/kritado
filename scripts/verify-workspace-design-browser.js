import assert from 'node:assert/strict';

export default async function run(page){
  const first=selector=>page.locator(selector).first();
  const task=first('#agenda-content .task-title');
  const title='Check revised plans';
  const openTask=async()=>{
    const row=page.locator('#agenda-content .task-body').filter({hasText:title}).first();
    await row.evaluate(el=>el.scrollIntoView({block:'center'}));
    await row.click();
  };
  const close=()=>page.keyboard.press('Escape');
  await page.setViewportSize({width:390,height:844});
  await page.goto(new URL('./sample.html',page.url()).href);
  await task.waitFor();
  await page.evaluate(()=>document.fonts.ready);
  assert.equal(await page.locator('.mobile-nav .nav-item:visible').count(),4);
  assert.ok((await task.boundingBox()).y<=220,'Phone queue is below the opening controls');
  await first('#mobile-inline #inline-title').fill(title);
  await first('#inline-due').fill('2031-06-20');
  const list=await first('#inline-list option:not([value=""])').getAttribute('value');
  await first('#inline-list').selectOption(list);
  await first('#mobile-inline .expand-capture').click();
  assert.equal(await first('#capture-title').inputValue(),title);
  assert.equal(await first('#capture-due').inputValue(),'2031-06-20');
  assert.equal(await first('#capture-list').inputValue(),list);
  await first('#capture-form [type=submit]').click();
  await openTask();
  const id=await first('#task-form').getAttribute('data-id');
  assert.equal(await first('#task-form [name=due]').inputValue(),'2031-06-20');
  await first('[data-action=start-task-focus]').click();
  assert.equal(await first('#focus-form [name=task]').inputValue(),id);
  await close();
  await openTask();
  await first('[data-action=journal-task-note]').click();
  await first('#journal-note-text').fill('Revised plans approved.');
  await first('#journal-note-form [type=submit]').click();
  await first('.task-source').click();
  const back=first('#journal-back');
  await back.waitFor();
  assert.match(await back.innerText(),/Back to task/);
  await back.click();
  assert.equal(await first('#task-form').getAttribute('data-id'),id);
  assert.equal(await first('#task-form [name=notes]').inputValue(),'');
  await close();
  await first('[data-action=journal-open]:visible').click();
  // The Tasks page can be taller than the viewport. Its background must never
  // intercept the fixed navigation, even when entering from Journal.
  await page.setViewportSize({width:390,height:480});
  await first('[data-action=tasks-home]:visible').click();
  await first('.mobile-nav [data-action=open-calendar]').click({trial:true});
  await first('[data-action=search]:visible').click();
  assert.equal(await first('#search-panels').getAttribute('data-scope'),'tasks');
  await close();
  await first('[data-action=workspace-today]:visible').click();
  await page.setViewportSize({width:1194,height:826});
  await first('#inline-slot #inline-title').waitFor();
  assert.ok((await task.boundingBox()).y<=220,'Desktop queue is below the opening controls');
}
