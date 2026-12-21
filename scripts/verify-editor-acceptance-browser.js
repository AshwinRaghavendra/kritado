import assert from 'node:assert/strict';

export default async function run(page){
  const sample=new URL('./sample.html',page.url()).href;
  await page.route('**/native.js',async route=>{
    const js=await (await route.fetch()).text();
    await route.fulfill({contentType:'text/javascript',body:js.replace('isAndroid=false','isAndroid=true').replace('switch(command){',
      "switch(command){case 'pick':if(data.purpose==='backup')return {name:'Empty.json',content:btoa(JSON.stringify({format:'kritado',version:1,records:[]}))};return {name:'Receipt.txt',mime:'text/plain',content:btoa('Train fare')};")});
  });
  await page.setViewportSize({width:390,height:844});
  await page.goto(sample);
  const action=(root,name)=>root.locator('[data-action="'+name+'"]');
  const first=page.locator('#agenda-content [data-action=task]').first();
  await first.click();
  const form=page.locator('#task-form'),id=await form.getAttribute('data-id');
  const saved=()=>page.evaluate(async id=>(await (await import('./native.js')).native('load')).find(r=>r.kind==='task'&&r.value.id===id).value,id);
  const initial=await saved(), notes='Bring the printed tickets';
  const title=form.locator('#task-title'),body=form.locator('[name=notes]');
  for(const field of [title,body])assert.equal(await field.getAttribute('spellcheck'),'true');
  assert.equal(await form.locator('[name=tags]').getAttribute('spellcheck'),'false');
  // Accepting a candidate in an input method must not submit the task.
  assert.ok(await title.evaluate(el=>el.dispatchEvent(new KeyboardEvent('keydown',
    {key:'Enter',bubbles:true,cancelable:true,isComposing:true}))));
  const before=await body.inputValue();
  await body.selectText();await body.press('x');
  await body.press('ControlOrMeta+z');assert.equal(await body.inputValue(),before);
  await body.press('ControlOrMeta+Shift+z');assert.equal(await body.inputValue(),'x');
  const files=form.getByText('Files and task actions',{exact:true});
  async function showFiles(){
    if(!await action(form,'attach').isVisible())await files.click();
  }
  async function edit(){
    await form.locator('[name=notes]').fill(notes);
    await showFiles();await action(form,'attach').click();
    await form.getByText('Receipt.txt · Added to draft',{exact:true}).waitFor();
    assert.deepEqual(await saved(),initial);
  }
  await edit();
  const childTitle='Check the return platform';
  const child=form.locator('[data-action=subtask-add]');
  const sections=child.locator('xpath=ancestor::details');
  for(const section of await sections.all()){
    if(!await section.evaluate(el=>el.open))await section.locator(':scope > summary').click();
  }
  page.once('dialog',dialog=>dialog.accept(childTitle));
  await child.click();
  await form.locator('#pending-subtasks').getByText(childTitle).waitFor();
  const childSaved=()=>page.evaluate(async title=>(await (await import('./native.js')).native('load')).some(r=>r.kind==='task'&&r.value.title===title),childTitle);
  assert.equal(await childSaved(),false);
  await form.getByRole('button',{name:'Cancel',exact:true}).click();
  await form.waitFor({state:'hidden'});
  assert.deepEqual(await saved(),initial);
  assert.equal(await childSaved(),false);
  await first.click();await edit();
  // Closing the sheet keeps an editable local draft.
  await page.getByRole('button',{name:'Close',exact:true}).click();
  await form.waitFor({state:'hidden'});
  await first.click();await showFiles();
  await form.getByText('Receipt.txt · Added to draft',{exact:true}).waitFor();
  assert.equal(await form.locator('[name=notes]').inputValue(),notes);
  await form.getByRole('button',{name:'Save changes'}).click();
  await form.waitFor({state:'hidden'});
  const committed=await saved();
  assert.equal(committed.notes,notes);assert.equal(committed.attachments.length,initial.attachments.length+1);
  assert.equal(committed.history[0].notes,initial.notes);
  const fileId=committed.attachments.at(-1);
  assert.equal(await page.evaluate(async id=>(await (await import('./native.js')).native('asset',{id})).content,fileId),Buffer.from('Train fare').toString('base64'));
  await first.click();await showFiles();
  await action(form,'attachment-remove').and(form.locator('[data-id="'+fileId+'"]')).click();
  await form.getByRole('button',{name:'Cancel',exact:true}).click();
  assert.deepEqual(await saved(),committed);
  await first.click();
  await form.locator('[name=notes]').fill('Keep this draft before restoring');
  await page.getByRole('button',{name:'Close',exact:true}).click();
  await page.locator('[data-action=settings]:visible').first().click();
  const sheet=page.locator('#sheet');
  await sheet.locator('[data-panel=backups]>summary').click();
  await sheet.locator('[data-action=import]').click();
  await sheet.getByText('Replace entire workspace',{exact:true}).click();
  assert.equal(await sheet.locator('[data-action=import-confirm]').isDisabled(),true);
  await sheet.getByRole('button',{name:'Review drafts'}).click();
  assert.ok(await sheet.getByText(initial.title,{exact:false}).count());
  assert.deepEqual(await saved(),committed);
  await page.unroute('**/native.js');
  await page.goto(sample);

  await page.setViewportSize({width:1280,height:850});
  await page.locator('.shell:not([inert]) #agenda-content [data-action=task]').first().waitFor();
  await page.getByRole('button',{name:'Journal',exact:true}).click();
  await page.locator('#journal-books-shortcut').click();
  await page.locator('[data-book-action=import]:visible').click();
  const panel=page.locator('#copy-panel');
  const titles=Array.from({length:21},(_,i)=>'Reading '+(i+1));
  const md='# Recitations\n\n'+titles.map(title=>'## '+title+'\n\nशान्तिः').join('\n\n');
  await panel.locator('input[type=file]').setInputFiles({name:'Recitations.md',mimeType:'text/markdown',buffer:Buffer.from(md)});
  await panel.getByLabel('Start chapters at').selectOption('2');
  await panel.locator('[data-row="20"]').waitFor();
  await panel.locator('[data-row="0"] summary').click();
  await panel.locator('[data-row="0"] [data-override]').fill('2020-04-02');
  await panel.locator('[data-copy=import]').click();
  await panel.waitFor({state:'hidden'});
  const rows=await page.evaluate(async()=>(await import('./native.js')).native('load'));
  const book=rows.find(r=>r.kind==='book'&&Object.keys(r.value.entries).length===titles.length).value;
  const entries=Object.entries(book.entries).sort((a,b)=>a[1]-b[1]).map(([key])=>rows.find(r=>r.kind==='journal'&&r.value.id===key).value);
  assert.deepEqual(entries.map(e=>e.title),titles);assert.equal(entries[0].day,'2020-04-02');
}
