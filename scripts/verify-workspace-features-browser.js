export default async page=>{
  const check=(value,message)=>{if(!value)throw Error(message);};
  const button=name=>page.getByRole('button',{name,exact:true});
  const action=id=>page.locator('[data-action="'+id+'"]:visible').first();
  const records=()=>page.evaluate(async()=>await (await import('./native.js')).native('load'));
  const url=new URL('./sample.html',page.url()).href;
  await page.setViewportSize({width:1200,height:850});
  await page.route('**/trial-workspace.js',route=>route.fulfill({contentType:'text/javascript',body:
    `import {dayKey,makeTask,makeJournal} from './model.js';
    import {listDetails} from './phase1.js';
    export function trialRecords(){
      const day=dayKey(),r=(kind,value)=>({kind,value});
      return [r('list',{id:'home',name:'Home',...listDetails({})}),r('settings',{id:'preferences',home:'both',welcomeSeen:true}),
        r('task',makeTask('Call the printer',{id:'call',created:1,duration:15})),
        r('task',makeTask('Choose paper',{id:'paper',created:2,duration:45})),
        r('task',makeTask('Check delivery',{id:'delivery',created:3})),
        r('journal',makeJournal(day,{id:'j:first',title:'Meeting',body:'Ask for the proof\\nSend the final draft'})),
        r('journal',makeJournal(day,{id:'j:second',title:'Closing verse',body:'Śāntiḥ\\nಶಾಂತಿಃ'})),
        r('book',{id:'b:reading',name:'Notebook',entries:{'j:first':1,'j:second':2}})];
    }`}));
  const backup={format:'kritado',version:1,records:[
    {kind:'task',value:{id:'call',title:'Earlier call',notes:'From backup',attachments:['qa-file']}},
    {kind:'attachment',value:{id:'qa-file',name:'details.txt',mime:'text/plain',content:'aGVsbG8='}}]};
  // Simulate the installed host and file picker. Validation, review and commits use the app.
  const csv=['Title,List',...Array.from({length:50},(_,i)=>'Ignored '+i+',Unused list'),'Buy a pen,Shopping'].join('\n');
  await page.route('**/native.js',async route=>{
    const response=await route.fetch(),body=await response.text();
    const files={tasks:{name:'tasks.csv',content:Buffer.from(csv).toString('base64')},
      backup:{name:'qa.json',content:Buffer.from(JSON.stringify(backup)).toString('base64')}};
    await route.fulfill({response,body:body.replace('isAndroid=false','isAndroid=true').replace("case 'load':","case 'pick':return "+JSON.stringify(files)+"[data.purpose];case 'load':")});
  });
  await page.goto(url);
  await page.getByRole('heading',{name:'Today',exact:true}).waitFor();
  await page.locator('[data-action=scope][data-id=inbox]:visible').click();
  await page.getByText('List actions',{exact:true}).filter({visible:true}).click();
  await action('review-inbox').click();
  await button('Pick for Today').click();await button('Undo last decision').click();
  check((await records()).find(r=>r.value.id==='call').value.dailySelection==='','Undo lost the previous pick');
  await page.locator('#review-list').selectOption('home');await button('File task').click();
  await button('Leave for later').click();await button('Stop review').click();
  await page.getByRole('button',{name:'Today',exact:true}).first().click();
  await button('Daily brief').click();
  await page.locator('#planning-tools > summary').click();
  await page.locator('#planning-minutes').fill('20');
  check(await page.locator('#planning-facts .planning-title').count()===1,'Time filter included long or unknown estimates');
  await page.locator('#planning-unknown').check();
  check(await page.locator('#planning-facts .planning-title').count()===2,'Unknown estimate missing from planner');
  await button('Open in Search').click();
  await page.locator('#search-results [data-id=call]').first().waitFor();
  check(await page.locator('#search-results .task-body').count()===2,'Time filter changed in Search');
  await page.locator('#search-results .task-body[data-id=delivery]').waitFor();
  await page.locator('#search-results .task-body[data-id=call]').click();
  check(await page.locator('#task-form [name=grocery],#task-form [name=aisle],#task-form [data-action=field-add]').count()===0,'Retired controls in task editor');
  check(await page.locator('#task-form [data-action=subtask-add]').count()===1,'Subtask creation missing');
  await page.locator('#task-schedule summary').first().click();
  const day=await page.evaluate(async()=>(await import('./model.js')).dayKey());
  await page.locator('[name=checkBack]').fill(day);await button('Save changes').click();
  await page.locator('#agenda-content .task-body[data-id=call]').waitFor();
  const task=(await records()).find(r=>r.value.id==='call').value;
  check(task.listId==='home'&&task.checkBack===day&&!task.due&&!task.planned,'Filing or check-back changed scheduling');
  await page.locator('#search-field').waitFor();
  check(await page.locator('#search-minutes').inputValue()==='20'&&await page.locator('[name=includeUnknown]').isChecked(),'Saving a search result lost the filter');
  await page.keyboard.press('Escape');
  await button('Journal').first().click();await page.locator('#journal-books-shortcut').click();
  await page.locator('[data-book-action=open]').click();await page.locator('[data-book-action=chapter][data-id="j:first"]').click();
  await page.setViewportSize({width:390,height:844});
  await button('Next chapter').click();await page.locator('.journal-read-title').filter({hasText:'Closing verse'}).waitFor();
  await page.locator('#journal-back').click();await page.locator('[data-book-action=resume]').click();
  await button('Previous chapter').click();await action('journal-entry-menu').click();await action('journal-follow-ups').click();
  await button('Review tasks').click();
  await page.locator('#follow-up-review select').last().selectOption('home');
  await button('Create linked tasks').click();await page.locator('#follow-up-review').waitFor({state:'hidden'});
  const saved=await records(),entry=saved.find(r=>r.value.id==='j:first').value;
  check(entry.taskIds.length===2&&entry.body==='Ask for the proof\nSend the final draft','Follow-up transaction lost text or links');
  check(saved.find(r=>r.value.id===entry.taskIds[1]).value.listId==='home','Follow-up destination lost');
  await page.locator('#journal-back').click();
  check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Book contents overflowed the mobile viewport');
  await page.setViewportSize({width:1200,height:850});
  await page.locator('.book-options:visible summary').click();
  const downloaded=page.waitForEvent('download');await page.locator('[data-book-action=export]').click();
  check((await downloaded).suggestedFilename().endsWith('.md'),'Book download did not produce Markdown');
  await action('settings').click();await page.getByText('Backups and imports',{exact:true}).filter({visible:true}).click();
  await action('import').click();await action('recover-item').click();
  await page.locator('#recover-query').fill('From backup');await page.locator('#recover-results button').click();
  check(await page.locator('input[value=copy]').isChecked(),'A collision should default to keeping both');
  await button('Back to results').click();
  check(await page.locator('#recover-query').inputValue()==='From backup','Back lost the backup search');
  await page.evaluate(()=>dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'systemBack'}})));
  await action('recover-item').click();
  await page.locator('#recover-results button').click();
  await page.keyboard.press('Escape');
  await page.locator('#recover-results button').click();
  await button('Recover item').click();await page.locator('#recover-item').waitFor({state:'hidden'});
  const result=await records(),copy=result.find(r=>r.value.title==='Earlier call');
  check(copy&&copy.value.id!=='call'&&copy.value.attachments.length===1,'Selective recovery lost a file or replaced the current task');
  check(result.some(r=>r.value.id==='call'&&r.value.title==='Call the printer')&&result.some(r=>r.value.id==='j:second'),'Unrelated work changed');
  await page.setViewportSize({width:320,height:720});
  await action('settings').click();await page.locator('[data-panel=backups]>summary').click();
  await action('import-tasks').click();await button('Clear selection').click();
  check(await action('confirm-tasks').isDisabled(),'Empty imports should be disabled');
  await button('Show more tasks').click();
  const buy=page.getByRole('checkbox',{name:/Buy a pen/});
  check(!await buy.isChecked(),'Clear selection missed the next page');
  await buy.check();await button('Import 1 task').click();
  await page.locator('#sheet').waitFor({state:'hidden'});
  const imported=await records(),shopping=imported.find(r=>r.kind==='list'&&r.value.name==='Shopping');
  check(shopping&&imported.some(r=>r.value.title==='Buy a pen'&&r.value.listId===shopping.value.id),'Import lost the selected task or list');
  check(!imported.some(r=>r.value.name==='Unused list'||r.value.title?.startsWith('Ignored ')),'Import added unchecked content');
  return 'Workspace workflows, selective restore navigation and paged import passed.';
}
