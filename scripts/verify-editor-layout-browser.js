import assert from 'node:assert/strict';

export default async function run(page){
  // The installed editor has extra capture and attachment actions.
  await page.route('**/native.js',async route=>{
    const source=await (await route.fetch()).text();
    await route.fulfill({contentType:'text/javascript',body:source.replace('isAndroid=false','isAndroid=true')});
  });
  const tap=selector=>page.locator(selector).first().click();
  const close=()=>page.keyboard.press('Escape');
  const checkSheet=async selector=>{
    await page.locator(selector).waitFor();
    await page.evaluate(()=>document.fonts.ready);
    const overflow=await page.locator('#sheet').evaluate(s=>s.scrollWidth-s.clientWidth);
    assert(overflow<=1,selector+' should not scroll sideways');
    const save=page.locator(selector+'>.form-actions [type=submit]');
    if(await save.count()){
      const rect=await save.boundingBox();
      assert(rect.y>=0&&rect.y+rect.height<=page.viewportSize().height,selector+' save must stay on screen');
      await save.click({trial:true});
    }
  };
  await page.setViewportSize({width:320,height:620});
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
  await page.goto(new URL('./sample.html#weekend-project',page.url()).href);
  await page.locator('#add-section').waitFor();
  await page.evaluate(()=>Object.assign(document.documentElement.dataset,{font:'noto',text:'large'}));
  await tap('#inline-form [data-action=expand-capture]');
  await tap('#capture-form .task-disclosure summary');
  await checkSheet('#capture-form');
  await page.locator('#capture-form [data-action=import-content-file]').click({trial:true});
  await close();

  await tap('#agenda-content .task-body[data-id=soil]');
  await tap('#task-form details:has(#task-list-summary)>summary');
  await checkSheet('#task-form');
  const [list,section]=await page.locator('#task-form select:is([name=list],[name=section])')
    .evaluateAll(fields=>fields.map(f=>f.getBoundingClientRect().toJSON()));
  assert(section.y>=list.bottom,'Large text needs a full row for each picker on a narrow screen');
  await close();

  await tap('#day-actions summary');
  await tap('[data-action=list-edit]');
  await checkSheet('#list-form');
  const move=page.locator('.section-edit [data-action=section-up]').nth(1);
  const target=await move.boundingBox();
  assert(target.width>=44&&target.height>=44);
  await move.press('Enter');
  assert(await page.locator('.section-edit:first-child input').evaluate(el=>
    el===document.activeElement&&el.value==='Supplies'),'Moving a section to first must retain keyboard focus');
  const remove=page.locator('#list-form [data-action=list-delete]');
  await remove.click({trial:true});
  const bar=await page.locator('#list-form>.form-actions').boundingBox();
  const button=await remove.boundingBox();
  assert(button.y+button.height<=bar.y+1,'Remove list must be reachable above the save bar');
  await close();

  await tap('[data-action=journal-open]:visible');
  await tap('.journal-timeline-entry');
  await tap('[data-action=journal-entry-menu]:visible');
  for(const width of [320,390,1120]){
    await page.setViewportSize({width,height:740});
    await checkSheet('#journal-date-form');
    const buttons=page.locator('#journal-date-form .journal-actions button');
    assert(await buttons.evaluateAll(items=>items.length>0&&items.every(b=>
      b.offsetHeight>=44&&b.scrollWidth<=b.clientWidth+1)),'Entry actions must fit at '+width);
  }
}
