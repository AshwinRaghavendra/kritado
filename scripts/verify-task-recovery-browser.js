import assert from 'node:assert/strict';

export default async function run(page){
  await page.goto(new URL('./sample.html',page.url()).href);
  await page.locator('#agenda-content [data-action=task]').first().click();
  const form=page.locator('#task-form'),id=await form.getAttribute('data-id');
  const open=()=>page.locator('#agenda-content [data-action=task][data-id="'+id+'"]').first().click();
  const save=()=>form.getByRole('button',{name:'Save changes'}).click();
  const close=()=>page.locator('#sheet [data-action=close]').first().click();
  const notes=form.locator('[name=notes]');
  const read=()=>page.evaluate(async id=>(await (await import('./native.js')).native('load')).find(row=>row.kind==='task'&&row.value.id===id).value,id);
  const before=await read();
  await notes.fill('Bring a torch');
  await close();
  const star=page.locator('#agenda-content [data-action=star][data-id="'+id+'"]').first();
  assert((await star.getAttribute('aria-label')).includes(before.title));
  await star.click();
  await open();
  assert.equal(await notes.inputValue(),'Bring a torch');
  await save();
  assert.equal((await read()).priority,!before.priority);
  await open();
  await form.locator('summary').filter({hasText:'Organize'}).first().click();
  await form.locator('[name=priority]').click();
  await form.getByText('Files and task actions',{exact:true}).click();
  await form.getByText('Recent edits',{exact:true}).click();
  page.once('dialog',dialog=>dialog.accept());
  await form.locator('[data-action=restore-edit]').first().click();
  assert.equal(await notes.inputValue(),before.notes);
  assert.equal((await read()).notes,'Bring a torch');
  await save();
  assert.equal((await read()).priority,before.priority);

  await open();await notes.fill('My draft');await close();
  await page.evaluate(async id=>{
    const {data,commitWorkspace}=await import('./workspace.js');
    await commitWorkspace([{kind:'task',value:{...data.task.get(id),notes:'Edited elsewhere'}}],[],()=>{});
  },id);
  await open();
  await form.getByText('Review newer changes',{exact:true}).waitFor();
  await save();
  assert.equal((await read()).notes,'Edited elsewhere');
  await form.getByRole('button',{name:'Use saved values for these fields'}).click();
  assert.equal(await notes.inputValue(),'Edited elsewhere');
  await close();

  await page.locator('[data-action=search]:visible').first().click();
  const filters=page.locator('#search-filters');
  await filters.locator('summary').click();
  await filters.locator('#search-minutes').fill('20');
  await filters.locator('[name=filterStatus]').selectOption('done');
  assert(await filters.locator('#search-minutes').isDisabled());
}
