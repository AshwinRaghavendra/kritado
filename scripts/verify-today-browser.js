// Run against the isolated browser trial with playwright-cli run-code --filename=scripts/verify-today-browser.js.
async original=>{
  const sample=new URL('./sample.html',original.url()).href;
  const page=await original.context().browser().newPage({timezoneId:'America/Vancouver'});
  const panel=page.locator('#today-attention');
  const filter=id=>panel.locator('[data-action=today-filter][data-id="'+id+'"]');
  const rowIds=()=>page.locator('#agenda-content .task-body[data-action=task]').evaluateAll(nodes=>nodes.map(n=>n.dataset.id));
  const check=(value,message)=>{if(!value)throw Error(message);};
  const counts=async expected=>{
    await page.waitForFunction(values=>['overdue','due','picks'].every((key,i)=>
      document.querySelector('#today-attention [data-id="'+key+'"] strong')?.textContent===String(values[i])),expected);
  };
  const url='**/trial-workspace.js';
  const fixture=`import {dayKey,shiftDay,makeTask} from './model.js';
    export function trialRecords(){
      const today=dayKey(),past=shiftDay(today,-1),listId='work';
      const task=(title,fields={})=>({kind:'task',value:makeTask(title,{id:title.toLowerCase().replaceAll(' ','-'),listId,...fields})});
      return [{kind:'list',value:{id:listId,name:'Work'}},
        ...Array.from({length:55},(_,i)=>task('Backlog '+(i+1),{due:past})),
        task('Picked overdue',{due:past,dailySelection:today}),
        task('Earlier today',{due:today,dueTime:'09:00',dailySelection:today}),
        task('Picked due today',{due:today,dailySelection:today}),
        task('Evening deadline',{due:today,dueTime:'19:00',planned:today}),
        task('Personal pick',{dailySelection:today}),task('Important only',{priority:true}),
        task('Previous plan',{planned:past}),task('Afternoon reminder',{reminder:today+'T16:00'}),
        ...['completed','deleted','skipped'].map(key=>task(key,{due:past,dailySelection:today,[key]:1}))];
    }`;
  let empty=false;
  await page.route(url,route=>route.fulfill({contentType:'text/javascript',body:empty?'export const trialRecords=()=>[];':fixture}));
  try{
    await page.clock.install({time:new Date('2026-12-05T18:00:00-08:00')});
    await page.goto(sample);
    for(const width of [320,390,1280]){
      await page.setViewportSize({width,height:760});
      await counts([57,3,4]);
      for(const id of ['overdue','due','picks']){
        const box=await filter(id).boundingBox();
        check(box&&box.x>=0&&box.x+box.width<=width+1&&box.y>=0&&box.y+box.height<760,'Count outside initial viewport at '+width+'px: '+id);
      }
      check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Page overflow at '+width+'px');
      const firstTask=await page.locator('#agenda-content .task-title').first().boundingBox();
      check(firstTask&&firstTask.y+firstTask.height<760,'Initial viewport hides all task names at '+width+'px');
    }
    await page.locator('#agenda-content [data-action=more]').first().click();
    for(const label of ['Still due today','Other picks']){
      check(await page.getByRole('heading',{name:label,exact:true}).isVisible(),'Subset heading obscures overlapping tasks: '+label);
    }
    const all=await rowIds();
    check(new Set(all).size===all.length&&['picked-overdue','picked-due-today','earlier-today','personal-pick','previous-plan','afternoon-reminder'].every(id=>all.includes(id)),'Missing or repeated agenda rows');

    await filter('picks').focus();await page.keyboard.press('Enter');
    const picked=await rowIds();
    check(await filter('picks').getAttribute('aria-pressed')==='true'&&picked.length===4&&picked.includes('picked-overdue')&&picked.includes('picked-due-today'),'Incorrect explicit picks');
    await filter('due').click();
    check((await rowIds()).sort().join('|')==='earlier-today|evening-deadline|picked-due-today','Incorrect calendar-day deadlines');
    await page.clock.fastForward(62*60*1000);
    await counts([58,3,4]);
    await page.getByRole('button',{name:'Complete Earlier today',exact:true}).click();
    await counts([57,2,3]);
    check(!(await rowIds()).includes('earlier-today'),'Completed task still in filter');

    await page.locator('#day-actions > summary').click();
    await page.locator('#day-actions [data-action=group-today]').click();
    check(await page.locator('#agenda-content h3').first().innerText()==='Work','Filtered list grouping lost');
    await filter('all').click();
    await panel.getByRole('button',{name:'Choose tasks'}).click();
    await page.locator('#planning-facts [data-action=planner-pick][data-id=important-only]').click();
    await page.locator('#sheet [data-action=close]').click();
    await counts([57,2,4]);

    await filter('picks').click();
    await page.getByRole('button',{name:'Calendar',exact:true}).click();
    check(!await panel.isVisible(),'Today filters leaked into Calendar');
    await page.locator('#calendar [data-action=date]:not([aria-current=date])').first().click();
    check(!await panel.isVisible(),'Today filters leaked into a different calendar day');
    await page.locator('#rail [data-action=scope][data-id=inbox]').click();
    check(!await panel.isVisible(),'Today filters leaked into Inbox');
    await page.getByRole('button',{name:'Today',exact:true}).click();
    check(await filter('picks').getAttribute('aria-pressed')==='false','Returning to Today retained stale filter');

    empty=true;await page.goto(sample);
    await page.locator('#welcome-flow [data-action=welcome-finish]').click();
    await counts([0,0,0]);await filter('picks').click();
    check((await rowIds()).length===0&&await panel.getByRole('button',{name:'Choose tasks'}).isVisible(),'Empty Today lost its picker');
    return 'Verified first-viewport counts, overlapping deadlines and picks, grouping, completion, keyboard filters, direct picking and scope changes.';
  }finally{await page.close();}
}
