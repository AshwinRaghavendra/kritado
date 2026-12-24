import {browserBridge} from './browser-bridge.js';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

export default async function run(page){
  const mac=process.platform==='darwin';
  const documentEnd=mac?'Meta+ArrowDown':'Control+End';
  const documentStart=mac?'Meta+ArrowUp':'Control+Home';
  const sample=new URL('./sample.html',page.url()).href;
  // The browser fixture supplies only file selection, staging and a page bitmap.
  // Exercise the same draft, editor, viewer and settings as an installed app.
  await browserBridge(page,'isAndroid',(command,data,next)=>{
    if(command==='pick')return {name:'Field notes.pdf',mime:'application/pdf',content:btoa('%PDF-1.4\n%%EOF')};
    if(command==='pdfClose'){(window.closedSessions??=[]).push(data.session);return true;}
    if(command!=='pdfPage')return next();
    (window.testPdfPages??=[]).push(data.page);
    if(data.session)(window.viewSessions??=[]).push(data.session);
    if(data.session&&window.failPreview){window.failPreview=false;return null;}
    const canvas=document.createElement('canvas');
    canvas.width=120;canvas.height=180;
    return {pages:2,image:canvas.toDataURL('image/jpeg').split(',')[1]};
  });
  await page.setViewportSize({width:390,height:844});
  await page.goto(sample);
  await page.getByRole('heading',{name:'Today',exact:true}).waitFor();
  await page.locator('[data-action=settings]:visible').first().click();
  const sheet=page.locator('#sheet');
  await sheet.locator('[data-panel=appearance]>summary').click();
  await sheet.locator('.palette-choice[data-palette=nakshatra]').click();
  await page.waitForFunction(()=>document.documentElement.dataset.font==='tiro');
  assert.equal(await page.evaluate(()=>document.documentElement.dataset.palette),'nakshatra');
  await page.evaluate(()=>document.fonts.ready);
  assert.ok(await page.evaluate(()=>document.fonts.check('16px "Tiro Sanskrit"')));
  assert.equal(await page.evaluate(async()=>{
    const heading=document.querySelector('.appearance-preview strong');
    const style=getComputedStyle(heading);
    const family=style.fontFamily.split(',')[0].replaceAll('"','').trim();
    const faces=await document.fonts.load('italic 600 24px "Cormorant Garamond"','Books');
    return faces.length===1&&faces[0].status==='loaded'&&family==='Cormorant Garamond'&&style.fontStyle==='italic';
  }),true,'Nakshatra displays English headings in its bundled calligraphic face');
  assert.ok(await sheet.locator('.appearance-preview').isVisible());
  await sheet.getByRole('button',{name:'Save settings'}).click();
  const journal=page.locator('[data-action=scope][data-id=journal]:visible').first();
  if(await journal.count())await journal.click();
  else await page.getByRole('button',{name:'Journal',exact:true}).click();
  await page.locator('.nav-add[data-action=start-writing]:visible').click();
  const master=page.locator('.journal-text');
  const editor=page.locator('.journal-writing-field .rich-input');
  await editor.fill('Before the walk.\nAfter the walk.');
  await page.keyboard.press(documentStart);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press(mac?'Meta+ArrowLeft':'Home');
  await page.getByRole('button',{name:'Insert',exact:true}).click();
  await page.getByRole('button',{name:'Choose file',exact:true}).click();
  const fields=page.locator('.journal-segments .rich-input');
  await fields.first().waitFor();
  assert.equal(await fields.count(),2);
  for(const field of [master,...await fields.all()]){
    assert.equal(await field.getAttribute('spellcheck'),'true');
    assert.equal(await field.getAttribute('autocapitalize'),'sentences');
    assert.equal(await field.getAttribute('enterkeyhint'),'enter');
  }
  // Inserting a file should not leave us with separate per-paragraph limits.
  await fields.last().focus();
  assert.equal(await fields.last().evaluate(field=>{
    const paste=new Event('paste',{bubbles:true,cancelable:true});
    Object.defineProperty(paste,'clipboardData',{value:{getData:()=> 'x'.repeat(39990)}});
    field.dispatchEvent(paste);
    return paste.defaultPrevented;
  }),true);
  assert.match(await master.inputValue(),/After the walk/);
  // One paragraph activating formatting cannot reinterpret another, and
  // subsequent typing on either side of a file must retain both edits.
  await fields.last().fill('2*3*4 and C++ and C++');
  await fields.first().selectText();
  await page.keyboard.press('ControlOrMeta+b');
  await fields.last().press(documentEnd);
  await page.keyboard.type('!');
  assert.match(await master.inputValue(),/\*\*Before the walk\.\*\*/);
  assert.equal(await fields.last().innerText(),'2*3*4 and C++ and C++!');
  await fields.first().press(documentStart);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.getByRole('button',{name:'Move to cursor',exact:true}).click();
  assert.match(await master.inputValue(),/^\*\*Be\*\*\n\[\[file:[^\n]+\]\]\n\*\*fore the walk\.\*\*/);
  assert.equal(await fields.last().locator('strong').first().innerText(),'fore the walk.');
  assert.match(await fields.last().innerText(),/2\*3\*4 and C\+\+ and C\+\+!/);
  await fields.first().fill('Before the walk.');
  await fields.last().fill('A long sentence that wraps at different widths. '.repeat(25));
  // Visual paragraphs reflow naturally even when fonts finish loading late.
  await page.evaluate(()=>document.fonts.dispatchEvent(new Event('loadingdone')));
  for(const width of [700,320,390]){
    await page.setViewportSize({width,height:844});
    await page.waitForFunction(()=>{
      const field=document.querySelector('.journal-segments .rich-input:last-child');
      return field&&field.scrollHeight<=field.clientHeight+2;
    });
  }
  await fields.last().fill('I took the long way home.');
  await fields.last().selectText();
  await page.locator('[data-rich=heading]').click();
  assert.equal(await fields.count(),2);
  assert.match(await master.inputValue(),/\n\[\[file:[^\n]+\]\]\n## I took the long way home\./);
  await page.locator('[data-action=journal-template]:visible').click();
  await page.locator('[data-action=journal-use-template]:visible').first().click();
  await page.locator('#insert-journal-template').click();
  await page.waitForFunction(()=>document.activeElement.matches('.journal-segments .rich-input:last-child'));
  assert.ok((await fields.last().innerText()).length>40);
  await fields.last().fill('\nI took the long way home.');
  await page.locator('[data-action=journal-save]:visible').click();
  const file=page.locator('.journal-reading [data-action=journal-file]');
  await page.evaluate(()=>{window.failPreview=true;});
  await file.click();
  await sheet.getByRole('button',{name:'Retry preview'}).click();
  const status=sheet.locator('.reader-status');
  await page.waitForFunction(()=>document.querySelector('.reader-status')?.textContent==='Page 1 of 2');
  await sheet.getByRole('button',{name:'Next page'}).click();
  await page.waitForFunction(()=>document.querySelector('.reader-status')?.textContent==='Page 2 of 2');
  assert.ok(await sheet.getByRole('button',{name:'Next page'}).isDisabled());
  assert.ok(await sheet.getByRole('button',{name:'Next page'}).evaluate(b=>b===document.activeElement));
  await page.keyboard.press('ArrowLeft');
  await page.waitForFunction(()=>document.querySelector('.reader-status')?.textContent==='Page 1 of 2');
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(()=>document.querySelector('.reader-status')?.textContent==='Page 2 of 2');
  await sheet.getByRole('button',{name:'Zoom in'}).click();
  await sheet.getByRole('button',{name:'Fit page'}).waitFor();
  for(const width of [320,390,1024]){
    await page.setViewportSize({width,height:760});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    assert.ok(await status.isVisible());
    const close=await sheet.getByRole('button',{name:'Close',exact:true}).boundingBox();
    assert.ok(close.x>=0&&close.x+close.width<=width+1);
  }
  await sheet.getByRole('button',{name:'Close',exact:true}).click();
  await page.waitForFunction(()=>window.closedSessions?.length===1);
  const [first,...rest]=await page.evaluate(()=>window.viewSessions);
  assert.ok(first&&rest.length>=2&&rest.every(id=>id===first));
  assert.deepEqual(await page.evaluate(()=>window.closedSessions),[first]);
  assert.match(await page.locator('.journal-reading').innerText(),/Before the walk\.[\s\S]*Field notes\.pdf[\s\S]*I took the long way home\./);
  await page.locator('[data-action=journal-entry-menu]:visible').click();
  await page.locator('[data-action=share-entry-copy]').click();
  const panel=page.locator('#copy-panel');
  await panel.getByLabel('Field notes.pdf',{exact:true}).check();
  await panel.getByLabel('Pages to send as images').fill('2');
  await page.evaluate(()=>window.testPdfPages=[]);
  await panel.locator('[data-copy=preview]').click();
  // The preview loads on scroll. Verify the rendered page at its original size.
  const preview=panel.getByRole('img',{name:'Shared image'});
  await preview.scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>{
    const image=document.querySelector('#copy-panel img[data-image]');
    return image?.complete&&image.naturalWidth===120&&image.naturalHeight===180;
  });
  assert.deepEqual(await page.evaluate(()=>window.testPdfPages),[1]);
  const saved=page.waitForEvent('download');
  await panel.locator('[data-copy=save]').click();
  const raw=await readFile(await (await saved).path(),'utf8'),copy=JSON.parse(raw);
  assert.equal(copy.images.length,1);assert.equal(copy.images[0].mime,'image/jpeg');
  assert.equal(copy.chapters[0].parts[1].image,0);
  assert.ok(!raw.includes('Field notes.pdf')&&!raw.includes('[[file:')&&!raw.includes('JVBER'));
  await sheet.getByRole('button',{name:'Close',exact:true}).click();
  await page.locator('[data-action=journal-edit]:visible').click();
  await fields.last().fill('\nAn unsaved change');
  await page.locator('[data-action=journal-cancel]:visible').click();
  const discard=page.getByRole('button',{name:/discard/i}).last();
  if(await discard.isVisible())await discard.click();
  assert.ok(!(await page.locator('.journal-reading').innerText()).includes('An unsaved change'));
  await page.locator('#journal-back').click();
  await page.locator('#journal-filter-menu summary').click();
  await page.locator('[data-action=journal-gallery]').click();
  assert.equal(await page.locator('.journal-gallery-tile').count(),1);
  assert.ok(await page.locator('.journal-views [data-id=timeline][aria-pressed=true]').isVisible());
  await page.locator('.journal-gallery-tile [data-action=journal-view-entry]').click();
  await page.locator('#journal-back').click();
  assert.ok(await page.locator('.journal-gallery-tile').isVisible());
  await page.locator('[data-action=journal-clear-filters]').click();
  assert.ok(await page.locator('.journal-timeline').isVisible());
  await page.locator('.search-open:visible').first().click();
  await page.locator('#journal-search-filters>summary').click();
  await page.locator('#journal-search-form select[name=content]').selectOption('pdf');
  assert.equal(await page.locator('.journal-result').count(),1);
}
