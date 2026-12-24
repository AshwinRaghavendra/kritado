import {seedWorkspace} from './browser-bridge.js';
export default async page=>{
  const sample=new URL('./sample.html',page.url()).href;
  const panel=page.locator('#today-attention');
  const filter=id=>panel.locator('[data-action=today-filter][data-id="'+id+'"]');
  const rowIds=()=>page.locator('#agenda-content .task-body[data-action=task]').evaluateAll(nodes=>nodes.map(n=>n.dataset.id));
  const check=(value,message)=>{if(!value)throw Error(message);};
  const counts=async expected=>{
    await page.waitForFunction(values=>['overdue','due','picks'].every((key,i)=>
      document.querySelector('#today-attention [data-id="'+key+'"] strong')?.textContent===String(values[i])),expected);
  };
  let home='both';
  await seedWorkspace(page,({dayKey,shiftDay,makeTask},{home})=>{
    if(!home)return [];
    const today=dayKey(),past=shiftDay(today,-1),listId='work';
    const task=(title,fields={})=>({kind:'task',value:makeTask(title,{id:title.toLowerCase().replaceAll(' ','-'),listId,...fields})});
    return [{kind:'list',value:{id:listId,name:'Work'}},{kind:'settings',value:{id:'preferences',home,welcomeSeen:true}},
      ...Array.from({length:55},(_,i)=>task('Backlog '+(i+1),{due:past})),
      task('Picked overdue',{due:past,dailySelection:today}),
      task('Earlier today',{due:today,dueTime:'09:00',dailySelection:today,habit:true,focusMinutes:20}),
      task('Picked due today',{due:today,dailySelection:today}),
      task('Evening deadline',{due:today,dueTime:'19:00',planned:today}),
      task('Personal pick',{dailySelection:today,duration:15}),task('Important only',{priority:true,duration:10}),
      task('Previous plan',{planned:past}),task('Afternoon reminder',{reminder:today+'T16:00'}),
      ...['completed','deleted','skipped'].map(key=>task(key,{due:past,dailySelection:today,[key]:1}))];
  },()=>({home}));
  await page.clock.install({time:new Date('2026-12-05T18:00:00-08:00')});
  await page.goto(sample);
  const resizeToday=async width=>{
    await page.setViewportSize({width,height:760});
    // The breakpoint listener replaces the counters. Their text can match
    // before the new layout mounts, so wait for Quick Add in its new slot.
    const slot=width<=690?'#mobile-inline':'#inline-slot';
    await page.locator(slot+' #inline-title').waitFor({state:'attached'});
    await page.evaluate(()=>document.fonts.ready);
  };
  for(const width of [320,390,1280]){
    await resizeToday(width);
    await counts([57,3,4]);
    for(const id of ['overdue','due','picks']){
      const box=await filter(id).boundingBox();
      check(box&&box.x>=0&&box.x+box.width<=width+1&&box.y>=0&&box.y+box.height<760,'Count outside initial viewport at '+width+'px: '+id+' '+JSON.stringify(box));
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
  const explanation=await panel.locator('#today-overlap').innerText();
  check(explanation.includes(all.length+' open')&&explanation.includes('56 carried over')&&
    explanation.includes('1 deadline passed today')&&explanation.includes('3 picks also due or overdue'),
    'Today should explain its unique count and overlapping filters: '+explanation);
  check(new Set(all).size===all.length&&['picked-overdue','picked-due-today','earlier-today','personal-pick','previous-plan','afternoon-reminder'].every(id=>all.includes(id)),'Missing or repeated agenda rows');

  await filter('picks').focus();await page.keyboard.press('Enter');
  const picked=await rowIds();
  check(await filter('picks').getAttribute('aria-pressed')==='true'&&picked.length===4&&picked.includes('picked-overdue')&&picked.includes('picked-due-today'),'Incorrect explicit picks');
  await filter('due').click();
  check((await rowIds()).sort().join('|')==='earlier-today|evening-deadline|picked-due-today','Incorrect calendar-day deadlines');
  await page.clock.fastForward(62*60*1000);
  await counts([58,3,4]);
  const nextDue=(await rowIds()).find(id=>id!=='earlier-today');
  await page.getByRole('button',{name:'Complete Earlier today',exact:true}).press('Enter');
  await counts([57,2,3]);
  check(!(await rowIds()).includes('earlier-today'),'Completed task still in filter');
  check(await page.evaluate(()=>document.activeElement.dataset.id)===nextDue,'Completion moved focus out of the filtered group');

  await page.locator('#calendar-heading [data-action=group-today]').click();
  check(await page.locator('#agenda-content h3').first().innerText()==='Work','Filtered list grouping lost');
  check(!await page.locator('.agenda-summary').count(),'Filtered list mentioned unrelated missed plans');
  await filter('all').click();
  check((await page.locator('.agenda-summary').innerText()).includes('1 missed plan'),'Grouping hid the missed plans total');
  for(const width of [320,1280]){
    await resizeToday(width);
    const group=page.locator('#calendar-heading [data-action=group-today]');
    const checkmark=await group.locator('.ui-icon').boundingBox();
    const button=await group.boundingBox();
    check(checkmark&&Math.abs(checkmark.y+checkmark.height/2-button.y-button.height/2)<2,'Group by list checkmark missing or on a separate line at '+width+'px');
  }
  await page.locator('[data-action=fit-today]').click();
  check(await page.locator('#planning-minutes').inputValue()==='15','Quick time filter should open with 15 minutes');
  const progress=page.locator('#planning-progress');
  check((await progress.innerText()).includes('15m estimated'),'Planner lost remaining estimates');
  await page.locator('#planning-minutes').fill('10');
  check(await page.locator('.planning-title').count()===1&&await progress.locator('progress').getAttribute('value')==='1','Time filter changed progress or included long tasks');
  await page.locator('#planning-minutes').fill('');
  await page.locator('#planning-facts [data-action=planner-pick][data-id=important-only]').click();
  check((await progress.innerText()).includes('25m estimated'),'Picking did not refresh workload');
  await page.locator('[data-action=planner-undo]').click();
  await counts([57,2,3]);
  await page.locator('#planning-facts [data-action=planner-pick][data-id=important-only]').click();
  await page.locator('#sheet [data-action=close]').click();
  await counts([57,2,4]);

  await filter('picks').click();
  await page.getByRole('button',{name:'Calendar',exact:true}).click();
  check(!await panel.isVisible(),'Today filters leaked into Calendar');
  const review=page.locator('#journal-review');
  await page.locator('#period-review').click();
  check((await review.innerText()).includes('20 focus minutes'),'Review missed completed focus time');
  await review.locator('[data-id=weekly]').click();
  check((await review.innerText()).includes('1 of 1 scheduled'),'Weekly review lost habits');
  await review.locator('[data-action=journal-review-write]').click();
  await page.locator('.journal-text + .rich-input:visible').first().waitFor();
  await page.keyboard.press('Escape');
  await review.waitFor();
  check(await review.locator('[data-id=weekly]').getAttribute('aria-pressed')==='true','Leaving the reflection lost the selected week');
  await page.keyboard.press('Escape');
  check(await page.locator('#period-review:focus').isVisible(),'Closing review lost keyboard focus');
  await page.locator('#calendar [data-action=date]:not([aria-current=date])').first().click();
  await page.locator('#calendar-range [data-id=day]').click();
  check(!await panel.isVisible(),'Today filters leaked into a different calendar day');
  await page.locator('#period-review').click();
  check(!(await review.innerText()).includes('20 focus minutes'),'Review ignored the selected date');
  await review.locator('[data-action=journal-close-review]').click();
  check(await page.locator('#calendar-range [data-id=day]').getAttribute('aria-pressed')==='true','Review lost the calendar day view');
  await page.locator('#rail [data-action=scope][data-id=inbox]').click();
  check(!await panel.isVisible(),'Today filters leaked into Inbox');
  await page.getByRole('button',{name:'Today',exact:true}).click();
  check(await filter('picks').getAttribute('aria-pressed')==='false','Returning to Today retained stale filter');

  home='tasks';await page.goto(sample);
  await page.getByRole('button',{name:'Calendar',exact:true}).click();
  await page.locator('#period-review').click();
  check(await review.locator('[data-action=plan-task]').isVisible()&&!await review.locator('[data-action=journal-review-write],[data-action=journal-review-follow-up]').count(),'Tasks-only review exposed writing or lost planning');
  home='journal';await page.goto(sample);
  await page.locator('#rail [data-action=open-calendar]').click();
  await page.locator('#period-review').click();
  check(await review.locator('[data-action=journal-review-write]').isVisible()&&
    !await review.locator('[data-action=task],[data-action=plan-task],[data-id=weekly],.planning-summary').count(),
    'Journal-only Calendar exposed task review or lost reflection');
  home='';await page.goto(sample);
  await page.locator('#welcome-flow [data-action=welcome-finish]').click();
  await counts([0,0,0]);await filter('picks').click();
  check((await rowIds()).length===0,'Empty Today showed tasks');
  await page.locator('[data-action=choose-picks]').click();
  check(await page.locator('#planning-tools[open]').isVisible(),'Empty picks should open planning directly');
  await page.locator('[data-action=focus]:visible').click();
  await page.locator('#focus-form [type=submit]').click();
  await page.locator('#sheet [data-action=close]').click();
  await page.locator('#focus-timer').click();
  await page.locator('[data-action=focus-stop]').click();
  await page.locator('#focus-timer').waitFor({state:'detached'});
  await page.keyboard.press('Escape');
  await filter('all').click();
  check(await panel.getByRole('button',{name:'Daily brief'}).isVisible(),'Empty Today lost its picker');
  return 'Verified first-viewport counts, overlapping deadlines and picks, grouping, completion, keyboard filters, direct picking and scope changes.';
}
