import assert from 'node:assert/strict';

export default async page=>{
  const sample=new URL('./sample.html',page.url()).href;
  const tap=selector=>page.locator(selector).first().click();
  const circle='#agenda-content .task-row [data-action=complete]';
  const ring=page.locator('#task-progress');
  const count=async n=>page.waitForFunction(n=>document.querySelector('#task-progress').dataset.open===String(n),n);
  const tones=()=>page.evaluate(()=>window.tones);
  const sound=async value=>{
    await tap('[data-action=settings]:visible');
    await tap('#settings-form [data-panel=planning]>summary');
    const explanation=await page.locator('#setting-note-completionSound').innerText();
    assert.match(explanation,/check off a task/);
    await tap('#preference-completionSound');
    assert.equal(await page.locator('#settings-choices #setting-picker-note').innerText(),explanation);
    await tap('#settings-choices [value='+value+']');
    await tap('#settings-form [type=submit]');
    await page.locator('#sheet').waitFor({state:'hidden'});
  };
  await page.addInitScript(()=>{
    window.tones=[];window.effects=[];
    const start=OscillatorNode.prototype.start;
    OscillatorNode.prototype.start=function(...args){
      window.tones.push(this.frequency.value);
      return start.apply(this,args);
    };
    document.addEventListener('animationstart',e=>window.effects.push(e.animationName));
  });
  await page.route('**/trial-workspace.js',route=>route.fulfill({contentType:'text/javascript',body:`
    import {dayKey,makeTask} from './model.js';
    export const trialRecords=()=>[
      {kind:'settings',value:{id:'preferences',home:'both',welcomeSeen:true}},
      {kind:'task',value:makeTask('Pack a lunch',{id:'pack',planned:dayKey()})}
    ];`}));
  await page.route('**/native.js',async route=>{
    const response=await route.fetch();
    const body=(await response.text()).replace("case 'commit':{","case 'commit':{if(window.failWrite)throw Error('Write rejected');");
    await route.fulfill({response,body});
  });
  await page.setViewportSize({width:320,height:680});
  await page.goto(sample);
  await ring.waitFor();
  assert.equal(await ring.getAttribute('aria-label'),'1 task remaining');
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await tap(circle);await count(0);
  await page.waitForFunction(()=>window.effects.includes('draw-check')&&window.effects.includes('cross-out')&&window.effects.includes('launch'));
  assert.deepEqual(await tones(),[]);
  await tap('#toast-undo');await count(1);
  await sound('tap');
  assert.deepEqual(await tones(),[742,1180,402]);
  await page.evaluate(()=>{window.failWrite=true;window.effects=[];});
  await tap(circle);
  await page.getByText('Write rejected').first().waitFor();
  assert.equal(await ring.getAttribute('aria-label'),'1 task remaining');
  assert.equal(await page.evaluate(()=>window.effects.includes('draw-check')),false);
  assert.equal((await tones()).length,3);
  await page.evaluate(()=>{window.failWrite=false;});
  await tap(circle);await count(0);
  assert.equal(await ring.getAttribute('aria-label'),'1 task completed');
  assert.equal((await tones()).length,6);
  await tap('#toast-undo');await count(1);
  assert.equal((await tones()).length,6);
  await sound('chime');
  assert.deepEqual((await tones()).slice(-3),[784,523,1174]);
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.reload();await ring.waitFor();
  // The trial resets its local preferences on reload. Sound and motion are independent.
  assert.equal(await page.evaluate(()=>localStorage.getItem('kritado.completion.sound')),null);
  await sound('chime');
  await page.evaluate(()=>{window.tones=[];});
  await tap(circle);await count(0);
  assert.deepEqual(await tones(),[784,523,1174]);
  assert.equal(await page.evaluate(()=>window.effects.some(name=>['launch','draw-check','cross-out','radiate'].includes(name))),false);
  assert(!JSON.stringify(await page.evaluate(async()=>(await import('./native.js')).native('load'))).includes('completionSound'));
};
