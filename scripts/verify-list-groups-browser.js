import assert from 'node:assert/strict';

export default async page=>{
  const el=selector=>page.locator(selector);
  const tap=selector=>el(selector).click();
  const rows=()=>page.evaluate(async()=>(await import('./native.js')).native('load'));
  const tasks=()=>tap('.nav-item[data-action=tasks-home]');
  const save=async(form='#list-order')=>{
    await tap(form+' [type=submit]');
    await el('#sheet').waitFor({state:'hidden'});
  };
  const group=name=>el('[data-list-group="'+name+'"]');
  const edit=name=>tap('[data-action=group-edit][data-group="'+name+'"]');
  const create=async name=>{
    await tap('[data-action=group-new]');
    await el('#group-name').fill(name);
    await save('#group-form');
  };
  const groups=()=>el('[data-list-group]').evaluateAll(nodes=>nodes.map(node=>node.dataset.listGroup));
  const member=()=>el('#list-order [name=member]');
  const remove=()=>tap('[data-step=remove-group]');
  await page.setViewportSize({width:320,height:700});
  await page.goto(new URL('./sample.html#welcome',page.url()).href);
  await tap('#welcome-flow [data-action=welcome-finish]');
  await tasks();
  await create('  Home & garden  ');
  assert.deepEqual(await groups(),['Home & garden']);
  assert((await rows()).every(r=>r.kind!=='list'&&r.kind!=='task'));
  await tap('#toast-undo');
  await el('[data-list-group]').waitFor({state:'detached'});
  assert(!await el('#edit-lists').isVisible());
  await create('Projects');
  await tap('[data-action=group-new]');
  for(const invalid of ['   ','Projects']){
    await el('#group-name').fill(invalid);
    await tap('#group-form [type=submit]');
    await el('#group-form .form-error').waitFor();
  }
  await tap('#group-form [data-action=cancel]');
  await edit('Projects');
  await remove();
  await tap('#list-order [data-action=cancel]');
  assert.deepEqual(await groups(),['Projects']);
  await group('Projects').locator('summary').click();
  await tap('[data-action=group-list-new]');
  assert.equal(await el('#list-form [name=group]').inputValue(),'Projects');
  await el('#list-name').fill('Repairs');
  await save('#list-form');
  await tasks();
  assert.equal(await group('Projects').locator('[data-action=scope]').getAttribute('title'),'Repairs');
  await group('Projects').locator('summary').click();
  await page.waitForFunction(()=>localStorage.getItem('kritado.lists.expanded')==='[]');
  await create('Empty');
  assert(!await group('Projects').evaluate(node=>node.open));
  await tap('#edit-lists');
  await tap('[aria-label="Move group Projects up"]');
  await save();
  assert.deepEqual(await groups(),['Projects','Empty']);
  await edit('Empty');
  await member().selectOption({label:'Repairs · Projects'});
  await save();
  assert.equal(await group('Projects').locator('[data-action=scope]').count(),0);
  assert.equal(await group('Empty').locator('[data-action=scope]').count(),1);
  assert.equal(await el('#rail-collections').evaluate(node=>node.scrollWidth<=node.clientWidth),true);

  // Start the desktop check with a legacy group, a pinned member and a task.
  await page.route('**/trial-workspace.js',route=>route.fulfill({contentType:'text/javascript',body:
    'export const trialRecords=()=>'+JSON.stringify([
      {kind:'list',value:{id:'a',name:'Calls',group:'Legacy',favorite:true}},
      {kind:'list',value:{id:'b',name:'Yard',group:'Legacy',sections:[{id:'s',name:'Plants'}]}},
      {kind:'task',value:{id:'t',title:'Water',listId:'b',section:'s',steps:[],tags:[],attachments:[]}}
    ])+';'}));
  await page.setViewportSize({width:1040,height:720});
  await page.goto(new URL('./sample.html?legacy',page.url()).href);
  await group('Legacy').locator('summary').click();
  await edit('Legacy');
  const task=(await rows()).find(row=>row.kind==='task');
  await el('.order-fields [name=label]').fill('Renamed');
  await save();
  assert(await group('Renamed').evaluate(node=>node.open));
  const lists=async()=>(await rows()).filter(row=>row.kind==='list').map(row=>row.value);
  const before=await lists();
  assert(before.every(list=>list.group==='Renamed'));
  await edit('Renamed');
  await remove();
  await save();
  assert.deepEqual(await groups(),[]);
  assert((await lists()).every(list=>list.group===''));
  assert((await lists()).find(list=>list.id==='a').favorite);
  assert.deepEqual((await rows()).find(row=>row.kind==='task'),task);
  await tap('#toast-undo');
  await group('Renamed').waitFor();
  assert(await group('Renamed').evaluate(node=>node.open));
  assert.deepEqual(await lists(),before);
  assert.deepEqual((await rows()).find(row=>row.kind==='task'),task);
};
