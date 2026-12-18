import assert from 'node:assert/strict';

export default async function run(page){
  // A refused launcher request must not change what existing sticky notes reveal.
  await page.route('**/native.js',async route=>{
    const source=await (await route.fetch()).text();
    const mock=source.replace('isAndroid=false','isAndroid=true').replace('switch(command){',[
      'window.pinRequests ??= [];',
      'if(command==="widget"){window.pinRequests.push(data);return "Pin cancelled";}',
      'if(command==="stickyStyle"){',
      '  if(Object.keys(data).length)window.pinRequests.push({changed:data});',
      '  return {paper:"sky",titleOnly:true};',
      '}',
      'switch(command){'
    ].join('\n'));
    await route.fulfill({contentType:'text/javascript',body:mock});
  });
  await page.setViewportSize({width:360,height:740});
  await page.goto(new URL('./sample.html#weekend-project',page.url()).href);
  const tap=selector=>page.locator(selector).first().click();
  const requests=()=>page.evaluate(()=>window.pinRequests);
  await tap('#day-actions summary');
  await tap('[data-action=widget]:visible');
  await page.waitForFunction(()=>window.pinRequests?.length);
  assert.deepEqual(await requests(),[{kind:'agenda',source:'list/projects'}]);

  await tap('[data-action=journal-open]:visible');
  await tap('.journal-timeline-entry');
  await tap('[data-action=journal-entry-menu]:visible');
  await tap('[data-action=journal-sticky]:visible');
  const pin=page.locator('[data-action=journal-pin]');
  const entry=await pin.getAttribute('data-id');
  assert.match(await page.locator('#sheet').innerText(),/only the title or date/);
  assert.equal(await page.locator('.sticky-paper').count(),0);
  await pin.click();
  await page.locator('#sheet').waitFor({state:'hidden'});
  assert.deepEqual(await requests(),[{kind:'agenda',source:'list/projects'},{kind:'sticky',id:entry}]);
  await tap('#journal-back');
  await tap('[data-action=settings]:visible');
  await tap('.settings-section[data-panel=widgets]>summary');
  await tap('[data-action=widget]:visible');
  await page.waitForFunction(()=>window.pinRequests.length===3);
  assert.deepEqual((await requests())[2],{},'Settings must ask for a source even when a list is open');
  await tap('[data-action=sticky-style]:visible');
  await page.locator('.sticky-paper').waitFor();
  await tap('[data-action=save-sticky-style]');
  await page.waitForFunction(()=>window.pinRequests.length===4);
  assert.deepEqual((await requests())[3],{changed:{paper:'sky',titleOnly:true}});
}
