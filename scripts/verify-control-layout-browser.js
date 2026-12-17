import assert from 'node:assert/strict';

export default async function run(page){
  // Native-only actions change the location of Writing tools and the width of Calendar.
  await page.route('**/native.js',async route=>{
    const source=await (await route.fetch()).text();
    await route.fulfill({contentType:'text/javascript',body:source.replace('isAndroid=false','isAndroid=true')});
  });
  const resize=(width,height)=>page.setViewportSize({width,height});
  const el=selector=>page.locator(selector).first();
  const tap=selector=>el(selector+':visible').click();
  const close=()=>page.keyboard.press('Escape');
  const checkMenu=async selector=>{
    const menu=el(selector);
    await menu.waitFor();
    await page.evaluate(()=>document.fonts.ready);
    const bounds=await menu.evaluate(node=>{
      const {left,right,top,bottom}=node.getBoundingClientRect();
      return {left,right,top,bottom,overflow:node.scrollWidth-node.clientWidth};
    });
    const viewport=page.viewportSize();
    assert(bounds.left>=0&&bounds.right<=viewport.width+1&&bounds.top>=0&&bounds.bottom<=viewport.height+1&&bounds.overflow<=1,
      selector+' must fit '+JSON.stringify({viewport,bounds}));
    const buttons=menu.locator('button:visible:enabled');
    assert(await buttons.count()>0);
    for(const button of [buttons.first(),buttons.last()])await button.click({trial:true});
  };
  await resize(405,864);
  await page.goto(new URL('./sample.html',page.url()).href);
  await tap('[data-action=open-calendar]');
  await page.evaluate(()=>document.fonts.ready);
  for(const mode of ['day','week','month']){
    await tap('#calendar-range [data-id='+mode+']');
    const positions=await page.locator('#calendar-range button').evaluateAll(buttons=>buttons.map(button=>{
      const text=document.createRange();
      text.selectNodeContents(button);
      const {left,right}=text.getBoundingClientRect();
      const {width,height}=button.getBoundingClientRect();
      return {left,right,width,height};
    }));
    const [day,week,month]=positions;
    assert(positions.every(b=>b.width>=44&&b.height>=44));
    assert(Math.abs((week.left-day.right)-(month.left-week.right))<=1,'Unequal calendar label gaps');
  }
  await tap('[data-action=tasks-home]');
  await tap('#rail-list-rows .scope');
  await resize(320,340);
  await page.evaluate(async()=>{
    Object.assign(document.documentElement.dataset,{font:'noto',text:'large'});
    await document.fonts.ready;
  });
  // Inspect the first frame before the asynchronous details toggle can mask a jump.
  const firstFrame=await el('#day-actions').evaluate(async menu=>{
    menu.open=true;
    await Promise.resolve();
    const {top,bottom}=menu.querySelector('.action-items').getBoundingClientRect();
    menu.open=false;
    return {top,bottom};
  });
  assert(firstFrame.top>=0&&firstFrame.bottom<=340,JSON.stringify(firstFrame));
  await tap('#day-actions>summary');
  await checkMenu('#day-actions .action-items');
  await close();
  await resize(405,864);
  await tap('[data-action=journal-open]');
  await tap('.nav-add[data-action=start-writing]');
  const entry=el('.journal-text');
  await entry.fill('Leave the notes for Friday.');
  await tap('#journal-writing-actions>summary');
  await checkMenu('.journal-tool-palette');
  await tap('.journal-editor-tools summary');
  for(const [width,height] of [[320,360],[405,844],[1194,826]]){
    await resize(width,height);
    await checkMenu('.journal-tool-palette');
  }
  await close();
  assert.equal(await entry.inputValue(),'Leave the notes for Friday.');
  await resize(390,780);
  await tap('[data-action=journal-add-file]');
  const actions=page.locator('#journal-file-controls .journal-actions button');
  assert.deepEqual(await actions.allTextContents(),['Choose file','Choose photo','Take photo','Record audio']);
  assert.equal(await page.locator('.media-usage,[data-media-usage]').count(),0);
  for(const size of [[320,620],[390,780],[1194,826]]){
    await resize(...size);
    await checkMenu('#journal-file-controls .journal-actions');
    const cells=await actions.evaluateAll(items=>items.map(b=>b.getBoundingClientRect().toJSON()));
    assert(cells.every((r,i)=>r.x===cells[0].x&&r.height>=44&&(!i||r.y>=cells[i-1].bottom)));
  }
  await close();
  assert.equal(await entry.inputValue(),'Leave the notes for Friday.');
  // Large type stacks status under Save. The keyboard leaves little vertical space.
  await resize(320,360);
  await page.evaluate(async()=>{
    Object.assign(document.documentElement.dataset,{font:'noto',text:'large'});
    await document.fonts.ready;
  });
  const layout=await el('.writing-entry .journal-card').evaluate(card=>{
    const status=card.querySelector('.journal-status');
    return {
      status:status.offsetHeight,
      line:parseFloat(getComputedStyle(status).lineHeight),
      writing:card.querySelector('.journal-page-scroll').clientHeight,
    };
  });
  assert(layout.status>0&&layout.status<=2*layout.line+1&&layout.writing>=120,
    'Save status must leave room to write '+JSON.stringify(layout));
}
