import assert from 'node:assert/strict';
import {browserBridge,seedWorkspace} from './browser-bridge.js';

export default async page=>{
  const sample=new URL('./sample.html',page.url()).href;
  const click=selector=>page.locator(selector).first().click();
  const support=async()=>{
    await click('[data-action=settings]:visible');
    await click('[data-panel=help]>summary');
  };
  await page.goto(sample);
  await support();
  assert.equal(await page.locator('[data-action=assistant-access]').count(),0);
  assert.equal(await page.evaluate(()=>performance.getEntriesByType('resource').some(r=>r.name.includes('assistant'))),false);

  // Reuse the trial's in-memory host and exercise the installed-app surface with a fake transport.
  await browserBridge(page,'isWindows',async(command,data,next)=>{
    switch(command){
      case 'assistantInfo':return {available:true,command:'C:/Apps/Kritado.exe',state:window.grants,...window.assistantHost};
      case 'assistantConfigure':window.grants=data.state;return true;
      case 'assistantReply':window.reply=data.result;return true;
      case 'sharedInbox':return [];
    }
    const result=await next();
    if(command==='commit'&&data.assistantState)window.grants=data.assistantState;
    return result;
  });
  const id='b:abba5500-1111-4444-8000-123456789000';
  await seedWorkspace(page,({makeJournal,dayKey},{id})=>[
    {kind:'settings',value:{id:'preferences',home:'both',welcomeSeen:true}},
    {kind:'journal',value:makeJournal(dayKey(),{body:'x'.repeat(59)+'🌲 extra words'})},
    {kind:'book',value:{id,name:'Workshop',entries:{}}},
    {kind:'book',value:{id:'b:field',name:'Field notes',entries:{}}},
    ...Array.from({length:7},(_,i)=>({kind:'list',value:{id:'l:'+i,name:'List '+i}}))
  ],()=>({id}));
  await page.setViewportSize({width:360,height:760});
  await page.goto(sample);
  await support();
  await click('[data-action=assistant-access]:visible');
  await click('[data-assistant=enable]');
  const form=page.locator('#assistant-permissions');
  const consent=form.locator('p.hint').filter({hasText:'third-party AI provider'});
  assert(await consent.isVisible());
  assert.match(await consent.innerText(),/program you pair.*Disconnect here/);
  const option=await form.locator('[name=entryId] option').last().textContent();
  assert(option.endsWith('x'.repeat(59)), 'Untitled entry label must stop before a split emoji');
  await form.locator('[name=label]').fill('Client <A>');
  const lists=form.locator('[data-scope-name=listIds]');
  const books=form.locator('[data-scope-name=bookIds]');
  await books.getByLabel('Workshop').check();
  await form.locator('[name=log]').check();
  assert(await form.evaluate(f=>f.scrollWidth<=f.clientWidth+1));
  await click('[data-assistant=connect]');
  await click('[data-assistant=config]');
  assert.match(await page.locator('#assistant-config').inputValue(),/mcp_servers/);
  await page.locator('#assistant-format').selectOption('CLI');
  assert.match(await page.locator('#assistant-config').inputValue(),/^& 'C:.*projects list/);
  await click('#sheet [data-action=close]');

  // Simulate the Catalyst host identity. An executable path is configuration,
  // never shell source or an extra argument, even with spaces or apostrophes.
  const mac="/Users/Alex's Projects/Kritado.app/Contents/Helpers/KritadoBridge.app/Contents/MacOS/kritado";
  await page.evaluate(command=>window.assistantHost={mac:true,command},mac);
  await click('[data-action=settings]:visible');
  await click('#connected-assistants');
  await click('[data-assistant=add]');
  await form.locator('[name=label]').fill('Dev\u200dTeam');
  await books.getByLabel('Workshop').check();
  await click('[data-assistant=connect]');
  await page.getByText(/Use a name without hidden characters/).first().waitFor();
  assert.equal(await page.evaluate(()=>JSON.parse(window.grants).connections.length),1);
  await click('[data-assistant=cancel]');
  await click('[data-assistant=config]');
  const macId=await page.evaluate(()=>JSON.parse(window.grants).connections[0].id);
  assert.equal(await page.locator('#assistant-config').inputValue(),
    '[mcp_servers.kritado-'+macId.slice(0,8)+']\ncommand = '+JSON.stringify(mac)+'\nargs = '+JSON.stringify(['mcp','--connection',macId]));
  assert.match(await page.locator('#mac-client-hint').innerText(),/~\/\.codex\/config\.toml/);
  await page.locator('#assistant-format').selectOption('CLI');
  assert.equal(await page.locator('#assistant-config').inputValue(),
    "'"+mac.replaceAll("'","'\\''")+"' projects list --connection "+macId+' --json');
  assert.doesNotMatch(await page.locator('#assistant-detail').innerText(),/PowerShell/);
  await click('[data-assistant=cancel]');
  await click('[data-assistant=edit]');
  assert(await books.getByLabel('Workshop').isChecked());
  await lists.getByRole('searchbox').fill('list 3');
  await lists.getByText('Select matches').click();
  await lists.getByRole('searchbox').press('Enter');
  assert(await form.isVisible(),'Searching for an item must never save permissions');
  await lists.getByRole('searchbox').fill('');
  assert.equal(await lists.locator(':checked').count(),1);
  await lists.getByText('Select all').click();
  assert.equal(await lists.locator(':checked').count(),8);
  await lists.getByText('Clear').click();
  assert.equal(await lists.locator(':checked').count(),0);
  await books.getByText('Select all').click();
  assert.equal(await books.locator(':checked').count(),2);
  assert(!await form.locator('[name=search]').isChecked());
  await click('[data-assistant=connect]');
  await page.locator('[data-assistant=edit]').waitFor();
  const grants=await page.evaluate(()=>JSON.parse(window.grants).connections);
  assert.equal(grants.length,1);
  assert.equal(grants[0].id,macId);
  assert.deepEqual(grants[0].bookIds,[id,'b:field']);
  assert.equal(grants[0].log,true);
  await click('[data-assistant=edit]');
  await books.getByText('Clear').click();
  await click('[data-assistant=cancel]');
  await page.locator('[data-assistant=edit]').waitFor();
  assert.deepEqual(await page.evaluate(()=>JSON.parse(window.grants).connections),grants);
  await click('#sheet [data-action=close]');
  const invoke=async(tool,args={})=>{
    await page.evaluate(({tool,args})=>{
      window.reply=null;
      window.client??=JSON.parse(window.grants).connections[0].id;
      dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'assistant',ticket:crypto.randomUUID(),connectionId:window.client,request:{tool,args}}}));
    },{tool,args});
    await page.waitForFunction(()=>window.reply);
    return page.evaluate(()=>window.reply);
  };
  assert.equal((await invoke('list_today')).error,'denied');
  assert.equal((await invoke('list_projects')).items.length,2);
  const args={projectId:id,requestId:'a256446a-6382-4bb2-9212-44f9b5622121',status:'done',summary:'Ready for review <script>'};
  assert.equal((await invoke('log_update',args)).status,'committed');
  assert.equal((await invoke('log_update',args)).replayed,true);
  await click('#today-attention [data-action=suggest-today]');
  const brief=page.locator('#brief-content');
  assert.doesNotMatch(await brief.innerText(),/Ready for review/);
  await click('[data-action=brief-projects]');
  await brief.locator('[data-action=brief-book]').waitFor();
  assert.doesNotMatch(await brief.innerText(),/Ready for review/);
  await click('#sheet [data-action=close]');
  await click('[data-action=settings]:visible');
  await click('[data-panel=journal]>summary');
  await page.locator('[name=journalPreviews]').check();
  await click('#settings-form button[type=submit]');
  await click('#today-attention [data-action=suggest-today]');
  await click('[data-action=brief-projects]');
  await brief.getByText(/Ready for review/).waitFor();
  assert.equal(await brief.locator('script').count(),0);
  await click('[data-action=brief-book]');
  await page.locator('#journal-books').getByText(/Updates ·/).first().waitFor();
  await support();
  await click('[data-action=assistant-access]:visible');
  await click('#assistant-panel details>summary');
  await click('[data-assistant=undo]');
  await page.getByText('Undone',{exact:false}).first().waitFor({state:'attached'});
  // An older stored grant uses singular IDs, and project receipts did not
  // identify their destination separately until multiple selection.
  await click('#sheet [data-action=close]');
  await page.evaluate(id=>{
    const state=JSON.parse(window.grants),g=state.connections[0];
    delete g.bookIds;delete g.listIds;
    g.bookId=id;g.listId='inbox';
    delete state.receipts[0].bookId;
    g.filingBookId=id;
    state.receipts.push({...state.receipts[0],tool:'add_entry_to_book',requestId:crypto.randomUUID()});
    window.grants=JSON.stringify(state);
  },id);
  await support();
  await click('[data-action=assistant-access]:visible');
  await click('[data-assistant=edit]');
  assert(await lists.getByLabel('Inbox').isChecked());
  assert(await books.getByLabel('Workshop').isChecked());
  await form.getByText('Personal journal',{exact:true}).click();
  await form.locator('[name=entryId]').selectOption({index:1});
  await form.locator('[name=filingBookId]').selectOption('b:field');
  await books.getByText('Select all').click();
  await click('[data-assistant=connect]');
  await page.locator('[data-assistant=edit]').waitFor();
  const migrated=await page.evaluate(()=>JSON.parse(window.grants));
  assert.equal(migrated.connections[0].id,macId);
  assert.equal(migrated.receipts[0].bookId,id);
  assert.equal(migrated.receipts[0].undone,true);
  assert.equal(migrated.connections[0].filingBookId,'b:field');
  assert.equal(migrated.receipts[1].bookId,id,'An old filing must keep its original destination');
  await click('#sheet [data-action=close]');
  await page.evaluate(()=>{
    const state=JSON.parse(window.grants);
    Object.assign(state.connections[0],{listIds:['inbox','unavailable'],defaultListId:'unavailable',add:true});
    window.grants=JSON.stringify(state);
  });
  await support();
  await click('[data-action=assistant-access]:visible');
  await click('[data-assistant=edit]');
  const missing=lists.getByLabel('Unavailable list (default)');
  assert(await missing.isChecked());
  await books.getByLabel('Field notes').uncheck();
  await click('[data-assistant=connect]');
  await page.locator('[data-assistant=edit]').waitFor();
  const edited=await page.evaluate(()=>JSON.parse(window.grants).connections[0]);
  assert.deepEqual(edited.listIds,['inbox','unavailable']);
  assert.equal(edited.defaultListId,'unavailable');
  await click('#sheet [data-action=close]');
  assert.equal((await invoke('add_task',{title:'Never reroute',requestId:'f2c47041-83db-41a6-b9c1-264ac9c51103'})).error,'denied');
  await support();
  await click('[data-action=assistant-access]:visible');
  await click('[data-assistant=edit]');
  await lists.getByText('Clear').click();
  await lists.getByText('Select all').click();
  assert(!await missing.isChecked());
  await click('[data-assistant=cancel]');
  await click('[data-assistant=disable]');
  await page.locator('[data-assistant=enable]').waitFor();
  assert.equal((await invoke('list_projects')).error,'disabled');
  for(const [systemId,system,recipient] of [
    ['android-system','Android AppFunctions','Apps authorized by Android'],
    ['ios-system','Siri and Shortcuts','Siri and Shortcuts']
  ]){
    await click('#sheet [data-action=close]');
    await page.evaluate(host=>window.assistantHost=host,{system,systemId});
    await support();
    await click('[data-action=assistant-access]:visible');
    await click('[data-assistant=enable]');
    assert(await consent.isVisible());
    assert((await consent.innerText()).startsWith(recipient));
    assert(await form.evaluate(f=>f.scrollWidth<=f.clientWidth+1));
    await lists.getByText('Select all').click();
    await form.locator('[name=add]').check();
    const target=form.locator('[name=defaultListId]');
    assert.equal(await target.evaluate(e=>e.required),systemId==='ios-system');
    await target.selectOption('l:3');
    await click('[data-assistant=connect]');
    await page.locator('[data-assistant=edit]').waitFor();
    const grant=await page.evaluate(()=>JSON.parse(window.grants).connections[0]);
    assert.equal(grant.id,systemId);
    assert.equal(grant.listIds.length,8);
    assert.equal(grant.defaultListId,'l:3');
    assert.equal(grant.edit,false);
    const shared=page.locator('#assistant-panel section');
    assert.match(await shared.innerText(),/8 lists/);
    assert.doesNotMatch(await shared.innerText(),/List 6/);
    await shared.getByText('View lists').click();
    assert.match(await shared.innerText(),/List 6/);
    await click('[data-assistant=remove]');
    await page.locator('[data-assistant=enable]').waitFor();
  }
};
