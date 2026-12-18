import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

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
  const trial=readFileSync(new URL('../.build/trial/native.js',import.meta.url),'utf8');
  await page.route('**/native.js',route=>route.fulfill({contentType:'text/javascript',body:trial
    .replace('isWindows=false','isWindows=true').replace('switch(command){',`switch(command){
      case 'assistantInfo':return {available:true,command:'C:/Apps/Kritado.exe',state:window.grants,...window.assistantHost};
      case 'assistantConfigure':window.grants=data.state;return true;
      case 'assistantReply':window.reply=data.result;return true;
      case 'sharedInbox':return null;`)
    .replace("case 'commit':{","case 'commit':{if(data.assistantState)window.grants=data.assistantState;")}));
  const id='b:abba5500-1111-4444-8000-123456789000';
  await page.route('**/trial-workspace.js',route=>route.fulfill({contentType:'text/javascript',body:`
    import {makeJournal,dayKey} from './model.js';
    export function trialRecords(){return [
      {kind:'settings',value:{id:'preferences',home:'both',welcomeSeen:true}},
      {kind:'journal',value:makeJournal(dayKey(),{body:'x'.repeat(59)+'🌲 extra words'})},
      {kind:'book',value:{id:'${id}',name:'Workshop',entries:{}}}
    ];}`}));
  await page.setViewportSize({width:360,height:760});
  await page.goto(sample);
  await support();
  await click('[data-action=assistant-access]');
  await click('[data-assistant=enable]');
  const form=page.locator('#assistant-permissions');
  const consent=form.locator('p.hint').filter({hasText:'third-party AI provider'});
  assert(await consent.isVisible());
  assert.match(await consent.innerText(),/program you pair.*Disconnect here/);
  const option=await form.locator('[name=entryId] option').last().textContent();
  assert(option.endsWith('x'.repeat(59)), 'Untitled entry label must stop before a split emoji');
  await form.locator('[name=label]').fill('Client <A>');
  await form.locator('[name=bookId]').selectOption(id);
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
  await support();
  await click('[data-action=assistant-access]');
  await click('[data-assistant=add]');
  await form.locator('[name=label]').fill('Dev\u200dTeam');
  await form.locator('[name=bookId]').selectOption(id);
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
  await click('[data-action=assistant-access]');
  await click('#assistant-panel details>summary');
  await click('[data-assistant=undo]');
  await page.getByText('Undone',{exact:false}).first().waitFor({state:'attached'});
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
    await click('[data-action=assistant-access]');
    await click('[data-assistant=enable]');
    assert(await consent.isVisible());
    assert((await consent.innerText()).startsWith(recipient));
    assert(await form.evaluate(f=>f.scrollWidth<=f.clientWidth+1));
    await click('[data-assistant=cancel]');
    await page.locator('[data-assistant=enable]').waitFor();
  }
};
