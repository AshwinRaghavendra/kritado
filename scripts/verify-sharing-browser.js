import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

export default async page=>{
  await page.route('**/native.js',async route=>{
    const bridge=await (await route.fetch()).text();
    await route.fulfill({contentType:'text/javascript',body:bridge.replace("case 'commit':{",
      "case 'commit':{if(window.failNextImport){window.failNextImport=false;throw Error('Could not save the import.');}")});
  });
  await page.goto(new URL('./sample.html',page.url()).href);
  await page.getByRole('heading',{name:'Today',exact:true}).waitFor();
  const panel=page.locator('#copy-panel');
  const book=action=>page.locator('[data-book-action="'+action+'"]:visible');
  const action=key=>panel.locator('[data-copy="'+key+'"]');
  const rows=()=>page.evaluate(async()=>(await import('./native.js')).native('load'));
  const openJournal=async()=>{
    await page.getByRole('button',{name:'Journal',exact:true}).click();
    await page.locator('#journal-books-shortcut').click();
  };
  const file=async(name,body)=>panel.locator('input[type=file]').setInputFiles({name,mimeType:'application/octet-stream',buffer:Buffer.from(body)});
  const download=async type=>{
    const result=page.waitForEvent('download');
    await action(type).click();
    return readFile(await (await result).path(),'utf8');
  };
  await openJournal();await book('import').click();
  await file('Prayer.md','# Recitation\n\n## Opening\n\nशान्तिः  \n\nPrivate paragraph\n\n## Closing\n\nPrivate chapter');
  await panel.getByLabel('Start chapters at').selectOption('7');
  await panel.locator('[data-row]').first().waitFor();
  assert.equal(await panel.locator('[data-row]').count(),1);
  await panel.getByLabel('Start chapters at').selectOption('2');
  await panel.locator('[data-row="1"]').waitFor();
  await action('import').click();await book('share').waitFor();
  const before=await rows();
  const original=before.find(r=>r.kind==='book'&&r.value.name==='Recitation').value;
  await book('share').click();
  assert.equal(await panel.locator('input:checked').count(),0);
  await panel.locator('[data-row="0"] input[type=checkbox]').check();
  await panel.locator('[data-row="0"] summary').click();
  await panel.locator('[data-part="0"]').fill('शान्तिः  \n\nಶಾಂತಿ');
  await action('preview').click();await action('save').waitFor();
  assert.equal(await panel.getByText('Private paragraph').count(),0);
  const raw=await download('save'),doc=JSON.parse(raw);
  assert.deepEqual(doc.chapters,[{title:'Opening',parts:[{text:'शान्तिः  \n\nಶಾಂತಿ'}],formatted:true}]);
  assert.ok(!raw.includes(original.id)&&!raw.includes('Private')&&!raw.includes('2026-'));
  const md=await download('md');assert.match(md,/ಶಾಂತಿ/);assert.ok(!md.includes('Private'));
  await page.getByRole('button',{name:'Close',exact:true}).last().click();
  await book('shelf').click();await book('import').click();
  await file('Book.kritadobook',raw);await action('import').waitFor();
  assert.equal(await panel.getByLabel('Name for your copy').inputValue(),'Recitation (2)');
  assert.deepEqual(await rows(),before);
  await page.evaluate(()=>window.failNextImport=true);
  await action('import').click();await panel.getByText('Could not save the import.').waitFor();
  assert.deepEqual(await rows(),before);
  await action('import').evaluate(button=>{button.click();button.click();});await book('share').waitFor();
  const after=await rows();
  assert.deepEqual(after.find(r=>r.value.id===original.id).value,original);
  const copies=after.filter(r=>r.kind==='book'&&r.value.name==='Recitation (2)');
  assert.equal(copies.length,1);
  assert.equal(after.length-before.length,2);
  const copy=copies[0].value;
  assert.ok(Object.keys(copy.entries).every(id=>!Object.hasOwn(original.entries,id)));
  await book('chapter').first().click();
  await page.locator('.journal-reading:visible').evaluate(el=>{
    const range=document.createRange();range.selectNodeContents(el.querySelector('p')||el);
    const selection=getSelection();selection.removeAllRanges();selection.addRange(range);
  });
  await page.locator('[data-action=journal-entry-menu]:visible').click();
  await page.locator('[data-action=share-entry-copy]').click();
  assert.equal(await panel.getByLabel('Entry title (optional)').inputValue(),'');
  await action('preview').click();await action('save').waitFor();
  assert.doesNotMatch(await panel.innerText(),/Opening|Chapter 1|1 chapter/);
  const entry=JSON.parse(await download('save'));assert.equal(entry.format,'kritado-entry');assert.equal(entry.chapters.length,1);
  assert.equal(entry.chapters[0].title,'');
  assert.doesNotMatch(await download('md'),/Opening|Chapter 1/);
  assert.match(entry.chapters[0].parts[0].text,/शान्तिः/);assert.ok(!entry.chapters[0].parts[0].text.includes('ಶಾಂತಿ'));
  await page.locator('#sheet [data-action=close]').click();
  await page.getByRole('button',{name:'Inbox',exact:true}).click();
  const menu=page.locator('.agenda-tools summary:visible').filter({hasText:'List actions'});
  await page.locator('#rail-collections [data-action=import-list-copy]:visible').click();
  await file('List.kritadolist',JSON.stringify({format:'kritado-list',version:1,title:'Trip checklist',tasks:[
    {title:'Pack charger',section:'Luggage',steps:['Check cable'],notes:'Private hotel room',due:'2027-05-12'}]}));
  await action('import').click();await page.getByRole('heading',{name:'Trip checklist',exact:true}).waitFor();
  await menu.click();await page.locator('[data-action=share]:visible').click();
  const editable=page.locator('#share-form [data-action=share-list-copy]');
  const selectList=page.locator('#share-form select[name=list]');
  const chosenList=await selectList.inputValue();
  await page.evaluate(async id=>{
    const {data}=await import('./workspace.js');
    Object.assign(data.list.get(id),{purpose:'Private purpose',pinnedEntry:'j:private',
      guidance:[{id:'g',text:'Private reminder'}],routines:[{id:'r',title:'Private routine',steps:[{text:'Private step',done:false}]}]});
  },chosenList);
  await selectList.selectOption('deadlines');
  assert(!await editable.isVisible());
  await selectList.selectOption(chosenList);
  await editable.click();
  assert.equal(await panel.locator('[data-row]').count(),1);
  await action('all').click();await action('preview').click();await action('save').waitFor();
  const list=JSON.parse(await download('save'));
  assert.deepEqual(Object.keys(list).sort(),['format','tasks','title','version']);
  assert.deepEqual(list.tasks,[{title:'Pack charger',section:'Luggage',steps:['Check cable']}]);
};
