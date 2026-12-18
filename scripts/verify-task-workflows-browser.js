import assert from 'node:assert/strict';

export default async page=>{
  const sample=new URL('./sample.html',page.url()).href;
  const fixture=`import {dayKey,shiftDay,makeTask} from './model.js';
    export function trialRecords(){
      const today=dayKey(),past=shiftDay(today,-1);
      const task=(id,fields={})=>({kind:'task',value:makeTask(id,{id,listId:'work',...fields})});
      return [{kind:'list',value:{id:'work',name:'Work',sort:'manual',sections:[{id:'calls',name:'Calls'}]}},
        task('parent',{title:'Check the building materials list',due:past,created:1,steps:[{text:'Check prices',done:false}]}),
        task('child',{parentId:'parent',created:2}),task('sibling',{planned:today,created:3}),
        task('picked',{dailySelection:today,created:4}),task('ready',{due:today,created:5,section:'calls'}),
        task('personal',{listId:'',due:past,created:6}),
        ...Array.from({length:205},(_,i)=>task('Backlog '+i,{created:10+i}))];
    }`;
  await page.route('**/trial-workspace.js',r=>r.fulfill({contentType:'text/javascript',body:fixture}));
  await page.goto(sample);
  const loc=s=>page.locator(s),click=s=>loc(s).click();
  const menu=async action=>{await click('#day-actions summary');await click('#day-actions [data-action='+action+']');};
  const close=()=>click('#sheet [data-action=close]');
  const saved=id=>page.evaluate(async id=>(await import('./workspace.js')).data.task.get(id),id);
  await click('#today-attention [data-id=picks]');
  await menu('bulk');
  assert.deepEqual(await loc('#bulk-form [name=task]').evaluateAll(ns=>ns.map(n=>n.value)),['picked']);
  await close();
  await menu('share');
  assert.equal(await loc('#share-preview div').count(),1);
  assert.match(await loc('#share-preview').innerText(),/picked/);
  await close();
  await click('#today-attention [data-id=all]');
  await click('#today-attention [data-action=suggest-today]');
  await click('#planning-tools > summary');
  await loc('#planning-scope').selectOption('work');
  await click('[data-action=all-suggestions]');
  assert.equal(await loc('#filter-form [name=filterList]').inputValue(),'work');
  assert.equal(await loc('#search-results [data-id=personal]').count(),0);
  await close();
  await click('#rail [data-action=scope][data-id=work]');
  await page.setViewportSize({width:320,height:750});
  await click('[data-order=parent] summary');
  assert(await loc('[data-action=order-up][data-id=parent]').isDisabled());
  await click('[data-action=order-down][data-id=parent]');
  assert.equal(await loc('#agenda-content .task-body').first().getAttribute('data-id'),'sibling');
  assert.equal((await saved('child')).rank,0);
  await menu('bulk');
  const choices=loc('#bulk-form [name=task]');
  assert.deepEqual((await choices.evaluateAll(ns=>ns.map(n=>n.value))).slice(0,3),['sibling','parent','child']);
  await choices.first().check();
  await click('#bulk-more');await click('#bulk-more');
  assert.equal(await choices.count(),210);
  assert(await choices.first().isChecked());
  await close();
  await click('#agenda-content .task-body[data-id=parent]');
  await click('#task-schedule>summary');
  await loc('[name=plannedTime]').fill('11:50');
  await click('#task-form [type=submit]');
  assert(await loc('[name=planned]').evaluate(field=>!field.validity.valid));
  await loc('[name=planned]').fill('2031-06-20');
  assert.match(await loc('#task-schedule-summary').innerText(),/11:50/);
  await click('#task-repeat summary');
  const repeat=loc('#task-repeat [name=repeat]');
  assert(!await loc('.repeat-days').isVisible());
  await repeat.selectOption('weekly');
  assert(await loc('.repeat-days').isVisible());
  assert(await page.evaluate(()=>document.getElementById('sheet').scrollWidth<=innerWidth+1));
  await click('#task-form [type=submit]');
  assert.equal((await saved('parent')).plannedTime,'11:50');
  await click('#mobile-inline [data-action=expand-capture]');
  await loc('#capture-plan').fill('2031-06-20');
  await click('#capture-form [data-action=capture-content]');
  await loc('#intake-body').fill('Buy wood');
  assert.equal(await loc('[name=eventDay]').inputValue(),'2031-06-20');
  assert.equal(await loc('[name=destinationList]').inputValue(),'work');
  await click('#intake-form [type=submit]');
  const captured=await page.evaluate(async()=>[...(await import('./workspace.js')).data.task.values()].find(t=>t.title==='Buy wood'));
  assert.equal(captured.listId,'work');assert.equal(captured.planned,'2031-06-20');
}
