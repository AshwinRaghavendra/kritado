// Run with playwright-cli run-code --filename=scripts/verify-trial-browser.js in a local trial.
async page=>{
  // Disable stale browser-module caches when rerunning against a freshly rebuilt trial.
  await page.route('**/*',route=>route.continue());
  page.on('pageerror',error=>console.log('Trial page error: '+error.message));
  const link=page.getByRole('link',{name:'Open sample workspace'});
  await page.goto(new URL('./',page.url()).href);
  const before=await page.evaluate(()=>localStorage.getItem('kritado.planning.ai'));
  await page.evaluate(()=>localStorage.setItem('kritado.planning.ai','isolation-check'));
  try{
    await link.click();await page.getByRole('heading',{name:'Today',exact:true}).waitFor();
    const checks=await page.evaluate(async()=>{
      const {native}=await import('./native.js'),rows=await native('load'),tasks=rows.filter(r=>r.kind==='task').map(r=>r.value);
      const blocked=await Promise.all(['microsoftTodoSignIn','oneDriveSignIn','notifications','pick'].map(c=>native(c).then(()=>false,()=>true)));
      return [tasks.filter(t=>!!t.completed).length,tasks.filter(t=>!t.completed&&t.repeat==='daily').length,localStorage.getItem('kritado.planning.ai'),blocked.every(Boolean),navigator.mediaDevices===undefined];
    });
    if(JSON.stringify(checks)!==JSON.stringify([5475,3,null,true,true]))throw Error('Trial isolation or sample counts failed: '+JSON.stringify(checks));
    await page.getByRole('button',{name:'Complete Read a chapter',exact:true}).click();
    await page.waitForFunction(async()=>(await (await import('./native.js')).native('load')).some(r=>r.value.id==='read:1826'));
    await page.getByRole('button',{name:'Find a task'}).click();
    await page.getByRole('searchbox').fill('kingfisher');
    await page.locator('#search-results [data-action=task][data-id="walk:360"]').waitFor();
    if(await page.locator('#search-results [data-action=task]').count()!==1)throw Error('The old note search was not unique.');
    await page.getByRole('button',{name:'Close',exact:true}).click();
    await page.getByRole('button',{name:/^Weekend project/}).click();
    const parent=page.locator('#agenda [data-action=expand-steps][data-id=balcony]'),child=page.locator('#agenda [data-action=task][data-id=plants]');
    if(await child.count())throw Error('A collapsed child was visible.');
    await parent.click();await child.waitFor();await parent.click();await child.waitFor({state:'detached'});
    await page.getByText('More views',{exact:true}).click();
    await page.getByRole('button',{name:'All tasks',exact:true}).click();
    const ordered=await page.locator('#agenda [data-action=task]').evaluateAll(nodes=>nodes.map(n=>n.dataset.id));
    if(ordered[0]!=='drill'||ordered.at(-1)!=='sill'||!(ordered.indexOf('soil')<ordered.indexOf('balcony')))throw Error('Cross-list deadlines are out of order.');
    await page.getByRole('link',{name:'Exit sample workspace and discard changes'}).click();
    if(await page.evaluate(()=>localStorage.getItem('kritado.planning.ai'))!=='isolation-check')throw Error('The trial changed real origin preferences.');
    await link.click();await page.getByRole('heading',{name:'Today',exact:true}).waitFor();
    await page.getByRole('button',{name:'Complete Read a chapter',exact:true}).waitFor();
    const reset=await page.evaluate(async()=>(await (await import('./native.js')).native('load')).every(r=>r.value.id!=='read:1826'));
    if(!reset)throw Error('Previous session persisted.');
    return 'Passed 5,475 historical occurrences, next repeat, historical-note search, collapse, isolation, exit and reset.';
  }finally{
    await page.goto(new URL('./',page.url()).href);
    await page.evaluate(old=>{if(old===null)localStorage.removeItem('kritado.planning.ai');else localStorage.setItem('kritado.planning.ai',old);},before);
  }
}
