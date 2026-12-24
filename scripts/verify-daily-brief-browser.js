import {seedWorkspace} from './browser-bridge.js';
import assert from 'node:assert/strict';

export default async page=>{
  const sample=new URL('./sample.html',page.url()).href;
  const loc=selector=>page.locator(selector);
  const click=selector=>loc(selector).click();
  const body=()=>loc('#brief-content').innerText();
  const saved=()=>page.evaluate(async()=>(await (await import('./native.js')).native('load')).filter(r=>r.kind==='journal').map(r=>r.value));
  const open=async()=>{
    await click('#today-attention [data-action=suggest-today]');
    await loc('#brief-content').waitFor();
  };
  let home='both';
  await page.clock.install({time:new Date('2026-12-05T14:00:00-08:00')});
  const restoreSample=await seedWorkspace(page,({dayKey,shiftDay,makeTask,makeJournal},{home})=>{
    const day=dayKey(),tomorrow=shiftDay(day,1);
    const task=(title,opts)=>({kind:'task',value:makeTask(title,opts)});
    const entry=(id,title,extra={})=>({kind:'journal',value:makeJournal(extra.day||day,{id:'j:'+id,title,body:'Diary text',...extra})});
    return [{kind:'settings',value:{id:'preferences',home,welcomeSeen:true,journalPreviews:false}},
      task('Confirm the new appointment',{due:day,dailySelection:day}),
      task('Replace the porch light',{planned:day,duration:20}),
      task('Return library books',{due:tomorrow}),
      task('Water the herbs',{completed:Date.now(),focusMinutes:10}),
      entry('lunch','Lunch with friends'),entry('note','',{body:'Private untitled passage'}),
      entry('evening','Evening walk'),entry('four','A quiet morning'),
      entry('year','Last year',{day:'2025-12-05'}),
      entry('hidden','Private chapter',{bookOnly:true}),entry('older','Past chapter',{day:'2025-12-05',bookOnly:true})];
  },()=>({home}));
  await page.setViewportSize({width:360,height:760});
  await page.goto(sample);
  await open();
  const count=(await saved()).length;
  const text=await body();
  assert.match(text,/From your journal/);
  assert.doesNotMatch(text,/Private chapter|Private untitled passage/);
  assert.equal((text.match(/Confirm the new appointment/g)||[]).length,1);
  assert.match(text,/Return library books/);
  assert.match(text,/Water the herbs/);
  assert.equal(await loc('#sheet').evaluate(e=>e.scrollWidth<=e.clientWidth+1),true);
  await click('[data-action=brief-preview]');
  const preview=await loc('.brief-preview:visible').innerText();
  await click('[data-action=brief-save]');
  const collapsedBody=await loc('.journal-text:has(+ .rich-input:visible)').inputValue();
  assert.equal(collapsedBody,preview);
  assert.doesNotMatch(collapsedBody,/… and \d+ more/);
  await click('[data-action=journal-cancel]:visible');
  await click('#journal-leave-discard');
  await click('[data-brief-group=entries] [data-action=brief-more]');
  assert.equal(await loc('[data-brief-group=entries] .brief-row').count(),4);
  const expanded=await loc('[data-brief-group=entries] .brief-row span').allTextContents();
  assert.equal(await loc('[data-action=brief-save]').innerText(),'Create journal entry from brief');
  assert.match(await body(),/Lunch with friends/);
  assert.doesNotMatch(await body(),/Private chapter|Private untitled passage/);
  await click('[data-action=brief-entry][data-id="j:lunch"]');
  await loc('#journal-back').waitFor();
  assert.match(await loc('#journal-back').innerText(),/Back to brief/);
  await click('#journal-back');
  await loc('#brief-content').waitFor();
  assert.equal((await saved()).length,count);
  await click('[data-action=brief-save]');
  const editor=loc('.journal-text + .rich-input:visible');
  await editor.waitFor();
  assert.equal(await loc('.journal-text:has(+ .rich-input:visible)').inputValue(),collapsedBody);
  assert.match(await editor.innerText(),/Confirm the new appointment/);
  for(const title of expanded)assert.ok((await editor.innerText()).includes(title),'Missing expanded title '+title);
  assert.doesNotMatch(await editor.innerText(),/Private|Diary text/);
  assert.equal((await saved()).length,count);
  await click('[data-action=journal-cancel]:visible');
  await click('#journal-leave-discard');
  await loc('#brief-content').waitFor();
  assert.equal((await saved()).length,count);
  await click('[data-action=brief-save]');
  await editor.fill('My own version of this day');
  await click('[data-action=journal-save]:visible');
  await loc('[data-action=journal-edit]:visible').waitFor();
  const after=await saved();
  assert.equal(after.length,count+1);
  assert(after.some(e=>e.day==='2026-12-05'&&e.body==='My own version of this day'&&!e.bookOnly));
  await click('#journal-back');
  await loc('#brief-content').waitFor();
  await page.keyboard.press('Escape');
  home='journal';
  await page.setViewportSize({width:320,height:720});
  await page.goto(sample);
  await click('#journal-brief');
  assert.match(await body(),/Last year/);
  assert.doesNotMatch(await body(),/Private|Past chapter|Return library books/);
  assert.equal(await loc('#planning-tools,#planning-progress').count(),0);
  assert(await loc('.planning-summary [data-action=activity]').isVisible());
  await click('[data-action=brief-reflect]');
  await editor.waitFor();
  assert.equal(await editor.innerText(),'');
  await click('[data-action=journal-cancel]:visible');
  await loc('#brief-content').waitFor();
  home='tasks';
  await page.setViewportSize({width:1280,height:820});
  await page.goto(sample);
  await open();
  assert.equal(await loc('#brief-content [data-action^=brief-]').count(),0);
  assert.doesNotMatch(await body(),/Lunch with friends|journal/i);
  assert.match(await body(),/Water the herbs/);
  await click('#brief-content .brief-row[data-action=task]:first-of-type >> nth=0');
  await loc('#task-form').waitFor();
  await page.keyboard.press('Escape');
  await loc('#brief-content').waitFor();
  await restoreSample();
}
