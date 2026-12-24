import {seedWorkspace} from './browser-bridge.js';
import assert from 'node:assert/strict';

export default async page=>{
  const sample=new URL('./sample.html',page.url()).href;
  const first=s=>page.locator(s).first(), click=s=>first(s).click();
  const launch=detail=>page.evaluate(detail=>dispatchEvent(new CustomEvent('kritado-native',{detail})),detail);
  const close=()=>page.keyboard.press('Escape');
  await page.setViewportSize({width:390,height:844});
  await page.clock.setFixedTime(new Date('2030-02-01T20:00:00Z'));
  await page.goto(sample);
  await first('#inline-title').fill('Check windows tomorrow at 9am');
  await click('#inline-chips [aria-label*="tomorrow"]');
  await click('#mobile-inline .expand-capture');
  assert.match(await first('#capture-chips [aria-label*="9am"]').innerText(),/Feb 2/);
  const due=first('#capture-due');
  await due.fill('2030-02-05');
  await click('#capture-clear-due');
  assert.ok(await due.isVisible());
  await due.fill('2030-02-06');
  await click('#capture-form [type=submit]');
  await page.locator('#sheet').waitFor({state:'hidden'});
  const saved=await page.evaluate(async()=>(await (await import('./native.js')).native('load'))
    .find(r=>r.kind==='task'&&r.value.title.startsWith('Check windows')).value);
  assert.equal(saved.planned,'2030-02-01');
  assert.equal(saved.reminder,'2030-02-02T09:00');
  assert.equal(saved.due,'2030-02-06');
  await page.keyboard.press('n');
  await first('#capture-title').fill('Call tomorrow at 9am');
  await close();
  await first('[data-action=drafts]:visible').waitFor();
  await page.clock.setFixedTime(new Date('2030-02-02T20:00:00Z'));
  await click('[data-action=drafts]:visible');
  await click('[data-action=open-draft]');
  assert.equal(await first('#capture-plan').inputValue(),'2030-02-02');
  assert.match(await first('#capture-chips').innerText(),/In the past/);
  await first('#capture-title').fill('Call back tomorrow at 10am');
  assert.equal(await first('#capture-plan').inputValue(),'2030-02-02');
  await first('#capture-title').fill('Call back next week at 10am');
  assert.equal(await first('#capture-plan').inputValue(),'2030-02-09');
  await click('#capture-form [data-action=cancel]');

  // Native launches must wait their turn, including after validation fails.
  await launch({event:'showTask',id:saved.id});
  await click('[data-action=journal-task-note]');
  await first('#journal-note-text').fill('Ready to review');
  await launch({event:'quickAdd',text:'Check the forecast'});
  await launch({event:'showTask',id:saved.id});
  assert.equal(await first('#journal-note-text').inputValue(),'Ready to review');
  await click('#journal-note-form [type=submit]');
  assert.equal(await first('#capture-title').inputValue(),'Check the forecast');
  await first('#capture-title').fill(' ');
  await click('#capture-form [type=submit]');
  await first('#capture-form:not([inert])').waitFor();
  await close();
  await first('#task-form').waitFor();
  assert.equal(await first('#task-form').getAttribute('data-id'),saved.id);
  await close();
  await page.locator('#sheet').waitFor({state:'hidden'});
  assert.equal(await page.evaluate(async()=>(await (await import('./native.js')).native('load'))
    .filter(r=>r.kind==='journal'&&r.value.body==='Ready to review').length),1);

  await seedWorkspace(page,({dayKey,makeTask,makeJournal})=>{
    const day=dayKey();
    return [
      ...Array.from({length:52},(_,i)=>({kind:'task',value:makeTask('Plan '+i,{
        id:'row'+i,planned:day,agendaOrderDay:day,agendaRank:1+Math.floor(i/2),created:1+i})})),
      {kind:'task',value:makeTask('Priority',{id:'pick',priority:true,planned:day,dailySelection:day})},
      ...Array.from({length:21},(_,i)=>({kind:'task',value:makeTask('Child '+i,{id:'child'+i,parentId:'pick',created:100+i})})),
      {kind:'attachment',value:{id:'old',name:'Notes <1>.txt',mime:'text/plain'}},
      {kind:'attachment',value:{id:'new',name:'Notes 2.pdf',mime:'application/pdf'}},
      {kind:'journal',value:makeJournal(day,{id:'j:history',body:'New version',attachments:['new'],
        history:[{at:123456,body:'',attachments:['old']}]})}
    ];
  });
  await page.setViewportSize({width:1366,height:768});
  await page.goto(sample);
  const plan=async id=>{
    const row=page.locator('[data-plan-row="'+id+'"]');
    await row.hover();
    await row.locator('[data-action=plan-task]').click();
    await first('#plan-form').waitFor();
  };
  await plan('pick');
  assert.equal(await page.locator('[data-action=plan-up]').count(),0);
  await close();
  const visible=()=>page.locator('[data-plan-row^=row]').evaluateAll(ns=>ns.map(n=>n.dataset.planRow));
  const expected=await visible();
  assert.equal(expected.length,50);
  await plan(expected[48]);
  await first('#plan-form [name=day]').fill('2031-01-01');
  await click('[data-action=plan-down]');
  await first('[data-action=plan-down]:disabled').waitFor();
  assert.equal(await first('#plan-form [name=day]').inputValue(),'2031-01-01');
  await close();
  [expected[48],expected[49]]=[expected[49],expected[48]];
  assert.deepEqual(await visible(),expected);
  await launch({event:'showJournalEntry',id:'j:history'});
  await click('[data-action=journal-history]:visible');
  const earlier=page.locator('.journal-history [data-version="1"]');
  await earlier.locator('summary').click();
  assert.equal(await earlier.locator('.journal-file-name').innerText(),'Notes <1>.txt');
  assert.match(await earlier.innerText(),/Restoring removes Notes 2.pdf/);
  await earlier.locator('[data-restore-version]').click();
  await page.locator('#sheet').waitFor({state:'hidden'});
  const entry=await page.evaluate(async()=>(await import('./workspace.js')).data.journal.get('j:history'));
  assert.deepEqual(entry.attachments,['old']);
  assert.deepEqual(entry.history[0].attachments,['new']);
  await click('#rail [data-action=scope][data-id=inbox]');
  await click('#agenda [data-action=expand-steps][data-id=pick]');
  const more=first('#agenda [data-action=more-subtasks]');
  assert.equal(await more.evaluate(el=>el.previousElementSibling.querySelector('.task-body')?.dataset.id),'child19');
  await more.press('Enter');
  assert.equal(await first('#agenda .task-body:focus').getAttribute('data-id'),'child20');
}
