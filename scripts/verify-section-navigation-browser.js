import assert from 'node:assert/strict';

export default async page=>{
  const fixture=`import {makeTask} from './model.js';
    export function trialRecords(){
      const task=(id,fields={})=>({kind:'task',value:makeTask(id,{id,listId:'work',section:'calls',...fields})});
      return [{kind:'list',value:{id:'work',name:'Work',sort:'manual',sections:[
        {id:'calls',name:'Calls & follow-ups'},{id:'later',name:'Later'},{id:'ideas',name:'Ideas'}]}},
        {kind:'list',value:{id:'plain',name:'Other',sections:[]}},
        task('client'),task('supplier'),task('team',{steps:[{text:'Check agenda',done:false}]}),
        ...Array.from({length:4},(_,i)=>task('member'+i,{parentId:'team',section:i?'later':''})),
        task('invoice',{section:'later'}),task('receipt',{section:'later'}),
        task('closed',{completed:1}),task('deleted',{deleted:1}),task('skipped',{skipped:1})];
    }`;
  await page.route('**/trial-workspace.js',r=>r.fulfill({contentType:'text/javascript',body:fixture}));
  await page.goto(new URL('./sample.html',page.url()).href);
  const loc=s=>page.locator(s),click=s=>loc(s).click();
  const list='#rail [data-action=scope][data-id=work]',toggle='#rail [data-action=toggle-sections][data-id=work]';
  const section=id=>'#sections-work [data-section="'+id+'"]';
  const counts=()=>loc('#sections-work small').allTextContents();
  const heading=()=>loc('#calendar-heading h1').innerText();
  const menu=async action=>{await click('#day-actions summary');await click('#day-actions [data-action='+action+']');};
  const close=()=>click('#sheet [data-action=close]');
  const active=()=>loc('#agenda-content .agenda-group:first-child .task-body').evaluateAll(rows=>rows.map(r=>r.dataset.id));
  const stored=title=>page.evaluate(async title=>[...(await import('./workspace.js')).data.task.values()].find(t=>t.title===title),title);
  await click(list);
  assert.equal(await loc(list+' small').innerText(),'9');
  assert.equal(await loc('#rail .section-toggle').count(),1);
  assert.equal(await loc('#sections-work').isVisible(),false);
  assert.deepEqual(await loc('#agenda-content .agenda-group .group-head .group-count').allTextContents(),['7','2','1','1']);
  await click(toggle);
  assert.equal(await heading(),'Work');
  assert.deepEqual(await counts(),['7','2','0']);
  await click(section('calls'));
  assert.equal(await heading(),'Calls & follow-ups');
  assert.equal(await loc(section('calls')).getAttribute('aria-current'),'page');
  assert.deepEqual((await active()).sort(),['client','supplier','team']);
  await click('#agenda [data-action=expand-steps][data-id=team]');
  assert.equal((await active()).length,7);
  // A child's independent placement returns when detached. Editing notes must not change it.
  await click('#agenda .task-body[data-id=member1]');
  await click('#task-form details:has(#task-list-summary)>summary');
  const picker=loc('#task-form [name=section]');
  assert.match(await loc('#inherited-section').innerText(),/Calls & follow-ups/);
  assert.equal(await picker.isVisible(),false);
  await click('[name=unlinkParent]');
  assert.equal(await picker.inputValue(),'later');
  await loc('#task-form [name=list]').selectOption('plain');
  await loc('#task-form [name=list]').selectOption('work');
  assert.equal(await picker.inputValue(),'later');
  await click('[name=unlinkParent]');
  assert.equal(await picker.isVisible(),false);
  await loc('#task-form textarea[name=notes]').fill('Bring the agenda');
  await click('#task-form [type=submit]');
  await loc('#sheet').waitFor({state:'hidden'});
  assert.equal((await stored('member1')).section,'later');
  assert.equal((await stored('member1')).notes,'Bring the agenda');
  assert.deepEqual(await counts(),['7','2','0']);
  await click(toggle);
  await click('#agenda [data-action=complete][data-id=member0]');
  await page.waitForFunction(()=>document.querySelector('#sections-work small')?.textContent==='6');
  assert.equal(await loc(list+' small').innerText(),'8');
  assert.equal(await loc(toggle).getAttribute('aria-expanded'),'false');
  await click(toggle);
  assert.equal(await loc('#agenda-content .agenda-group .group-head .group-count').first().innerText(),'6');
  await menu('bulk');
  assert.equal(await loc('#bulk-form [name=task]').count(),6);
  await close();
  await menu('share');
  assert.equal(await loc('#share-preview div').count(),6);
  assert.doesNotMatch(await loc('#share-preview').innerText(),/invoice|receipt/);
  await close();

  await loc('#inline-title').fill('First draft');
  await click(section('later'));
  assert.equal(await loc('#inline-title').inputValue(),'');
  await loc('#inline-title').fill('Prepare order');
  await loc('#inline-title').press('Enter');
  await loc('#agenda .task-body').getByText('Prepare order',{exact:true}).waitFor();
  assert.equal((await stored('Prepare order')).section,'later');
  await click(section('calls'));
  assert.equal(await loc('#inline-title').inputValue(),'First draft');
  await click('#inline-form [data-action=expand-capture]');
  assert.equal(await loc('#capture-section').inputValue(),'calls');
  await click('#capture-form [type=submit]');
  await loc('#agenda .task-body').getByText('First draft',{exact:true}).waitFor();
  assert.equal((await stored('First draft')).section,'calls');
  assert.deepEqual(await counts(),['7','3','0']);
  await click('.section-back');
  assert.equal(await heading(),'Work');
  assert.equal(await loc(list+' small').innerText(),'10');

  for(const width of [390,320]){
    await page.setViewportSize({width,height:740});
    await click('.mobile-nav [data-action=tasks-home]');
    if(!await loc(section('ideas')).isVisible())await click(toggle);
    assert(await loc(section('ideas')).isVisible());
    assert(await loc(toggle).evaluate(b=>b.offsetWidth>=44&&b.offsetHeight>=44));
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await click(section('ideas'));
    assert.equal(await heading(),'Ideas');
    assert.equal((await active()).length,0);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await click('.section-back');
    assert.equal(await heading(),'Work');
  }
  await page.setViewportSize({width:1200,height:850});
  await click(section('ideas'));
  await click('#rail [data-action=add]');
  assert.equal(await loc('#capture-section').inputValue(),'ideas');
  await loc('#capture-title').fill('Loose task @Other');
  await page.waitForFunction(()=>document.querySelector('#capture-list').value==='plain');
  assert.equal(await loc('#capture-section').isVisible(),false);
  await loc('#capture-title').fill('Loose task');
  assert.equal(await loc('#capture-section').inputValue(),'ideas');
  await loc('#capture-section').selectOption('');
  await click('#capture-form [type=submit]');
  await click(section(''));
  assert.equal(await heading(),'No section');
  assert.deepEqual(await active(),[(await stored('Loose task')).id]);
  await click(section('later'));
  await menu('list-edit');
  await loc('#list-sections input').nth(1).fill('');
  await click('#list-form [type=submit]');
  await loc('#sheet').waitFor({state:'hidden'});
  assert.equal(await heading(),'Work');
  assert.deepEqual(await counts(),['4','7','0']);
};
