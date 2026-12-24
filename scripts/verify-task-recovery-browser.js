import assert from 'node:assert/strict';

export default async function run(page){
  await page.goto(new URL('./sample.html',page.url()).href);
  await page.setViewportSize({width:1100,height:780});
  await page.locator('#inline-title').fill('Undo guard');
  await page.locator('#inline-title').press('Enter');
  await page.locator('#toast-undo').waitFor();
  const added=await page.evaluate(async()=>{
    const {data,commitWorkspace}=await import('./workspace.js');
    const task=[...data.task.values()].find(t=>t.title==='Undo guard');
    await commitWorkspace([{kind:'task',value:{...task,planned:'2030-09-21'}}],[],()=>{});
    return task.id;
  });
  await page.locator('#toast-undo').click();
  await page.getByRole('button',{name:'Open task',exact:true}).click();
  assert.equal(await page.locator('#task-form').getAttribute('data-id'),added);
  assert.equal(await page.locator('#task-form [name=planned]').inputValue(),'2030-09-21');
  await page.locator('#sheet [data-action=close]').first().click();
  await page.reload();
  await page.locator('#agenda-content [data-action=task]').first().click();
  const form=page.locator('#task-form'),id=await form.getAttribute('data-id');
  const open=()=>page.locator('#agenda-content [data-action=task][data-id="'+id+'"]').first().click();
  const save=()=>form.getByRole('button',{name:'Save changes'}).click();
  const close=()=>page.locator('#sheet [data-action=close]').first().click();
  const notes=form.locator('[name=notes]'),body=form.locator('.rich-input');
  const read=()=>page.evaluate(async id=>(await (await import('./native.js')).native('load')).find(row=>row.kind==='task'&&row.value.id===id).value,id);
  const before=await read();
  await body.fill('Bring a torch');
  await close();
  const star=page.locator('#agenda-content [data-action=star][data-id="'+id+'"]').first();
  assert((await star.getAttribute('aria-label')).includes(before.title));
  await star.click();
  await open();
  assert.equal(await notes.inputValue(),'Bring a torch');
  await save();
  assert.equal((await read()).priority,!before.priority);
  await open();
  await form.locator('[name=priority]').click();
  await form.locator('summary').filter({hasText:'Recent edits'}).click();
  page.once('dialog',dialog=>dialog.accept());
  await form.locator('[data-action=restore-edit]').first().click();
  assert.equal(await notes.inputValue(),before.notes);
  assert.equal(await body.innerText(),before.notes);
  assert.equal((await read()).notes,'Bring a torch');
  await save();
  assert.equal((await read()).priority,before.priority);

  await open();await body.fill('My draft');await close();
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
  assert.equal(await body.innerText(),'Edited elsewhere');

  // Another device can remove a task while this editor has a local draft.
  await open();await body.fill('Keep these unsaved instructions');await close();
  await page.evaluate(async id=>{
    const {commitWorkspace}=await import('./workspace.js');
    await commitWorkspace([],[{kind:'task',id}],()=>{});
  },id);
  await page.locator('[data-action=drafts]:visible').first().click();
  await page.locator('[data-action=open-draft][data-id="task:'+id+'"]').click();
  assert.equal(await notes.inputValue(),'Keep these unsaved instructions');
  await form.getByRole('button',{name:'Save as new task'}).click();
  await form.waitFor({state:'hidden'});
  const recovered=await page.evaluate(async()=>
    [...(await import('./workspace.js')).data.task.values()].filter(t=>t.notes==='Keep these unsaved instructions'));
  assert.equal(recovered.length,1);
  assert.notEqual(recovered[0].id,id);

  await page.locator('[data-action=search]:visible').first().click();
  const filters=page.locator('#search-filters');
  await filters.locator('summary').click();
  await filters.locator('#search-minutes').fill('20');
  await filters.locator('[name=filterStatus]').selectOption('done');
  assert(await filters.locator('#search-minutes').isDisabled());
}
