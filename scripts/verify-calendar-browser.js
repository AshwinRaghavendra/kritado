import {browserBridge,seedWorkspace} from './browser-bridge.js';
// Calendar Day is a date detail with its own range, filter and capture context.
export default async page=>{
  const check=(ok,message)=>{if(!ok)throw Error(message);};
  const range=id=>page.locator('#calendar-range [data-id="'+id+'"]');
  const layer=page.locator('#calendar-layer');
  const cell=day=>page.locator('#calendar .date-cell[data-id="'+day+'"]');
  const current='2026-12-14',picked='2026-12-17';
  const chosen=async expected=>{
    check(await page.locator('#calendar .date-cell.chosen[aria-pressed=true][tabindex="0"]').getAttribute('data-id')===expected,'Selection changed');
    check(await page.locator('#calendar .date-cell[tabindex="0"]').count()===1,'Calendar has multiple tab stops');
    check(await page.locator('.selected-agenda').getAttribute('data-id')===expected,'Preview disagrees with the selected date');
  };
  const openDay=page.locator('.calendar-agenda-heading [data-action=open-day]');
  const pageDate=async(action,date)=>{
    await page.locator('.calendar-paging [data-action="'+action+'"]').click();await chosen(date);
  };
  await page.clock.install({time:new Date('2026-12-14T09:00:00-08:00')});
  let previews=false,busyDay=false;
  await seedWorkspace(page,({makeTask,makeJournal},{picked,current,busyDay,previews})=>{
    const task=(title,fields)=>({kind:'task',value:makeTask(title,fields)});
    return [
      {kind:'settings',value:{id:'preferences',home:'both',welcomeSeen:true,defaultList:'work',journalPreviews:previews}},
      {kind:'list',value:{id:'work',name:'Work',color:'blue',sections:[]}},
      task('Check the alarm',{id:'alarm',planned:picked,plannedTime:'09:00',due:picked,dueTime:'15:00',reminder:picked+'T13:00'}),
      task('Water the herbs',{id:'herbs',due:current,repeat:'daily',series:'herbs'}),
      task('Old deadline',{id:'late',due:'2026-12-01'}),
      ...Array.from({length:busyDay?60:0},(_,i)=>task('Plan '+i,{id:'plan'+i,planned:picked,plannedTime:'08:00'})),
      ...Array.from({length:busyDay?5:0},(_,i)=>task('Done '+i,{id:'done'+i,completed:Date.parse(picked+'T21:30:00Z')})),
      {kind:'journal',value:makeJournal(picked,{id:'j:walk',title:'Walk in the hills',body:'Private body'})}
    ];
  },()=>({picked,current,busyDay,previews}));
  const sample=new URL('./sample.html',page.url()).href;
  async function calendar(){
    await page.goto(sample);
    await page.locator('[data-action=open-calendar]:visible').first().click();
    await page.locator('#calendar .month-grid').waitFor();
  }
  await page.setViewportSize({width:410,height:880});
  await calendar();
  await chosen(current);
  check(await cell(picked).locator('.month-task-count').innerText()==='1','One task counted more than once');
  await cell(picked).click();await cell(picked).click();await chosen(picked);
  check(await range('month').getAttribute('aria-pressed')==='true','Month opened Day on tap');
  const preview=page.locator('.selected-agenda');
  check(await preview.locator('.task-line .calendar-clock br').count()===1,'Missing plan time or deadline');
  await preview.getByRole('button',{name:'Complete Check the alarm'}).click();
  // A future plan leaves this date and counts as completed today.
  await preview.locator('.task-line').waitFor({state:'hidden'});
  await page.locator('#toast-undo').click();
  await preview.locator('.task-line').click();await page.locator('#task-form').waitFor();
  await page.keyboard.press('Escape');await chosen(picked);
  check(await page.locator('#calendar-write').isVisible(),'Writing must be reachable next to task creation');
  await page.locator('#capture-bar .nav-add').click();
  check(await page.locator('#capture-plan').inputValue()===picked,'Capture did not use the selected Month date');
  await page.keyboard.press('Escape');
  await preview.locator('.journal-line').click();
  check(await page.locator('#calendar-day-stream .stream-title[data-action=journal-view-entry]').evaluate(el=>el===document.activeElement),'Journal count did not take focus to the journal section');
  await page.keyboard.press('Escape');await chosen(picked);
  await openDay.click();
  await page.locator('#calendar-task-actions summary').click();
  check(await page.locator('#calendar-task-actions [data-action=share]').isVisible(),'Combined day should offer sharing');
  await page.locator('#calendar-task-actions [data-action=bulk]').click();
  await page.locator('#bulk-form').getByText('Check the alarm',{exact:false}).first().waitFor();
  check(!/Old deadline/.test(await page.locator('#bulk-form').innerText()),'Combined day added a task from a different date');
  await page.keyboard.press('Escape');await page.keyboard.press('Escape');await chosen(picked);
  // Keep the focused date above the dock when a phone rotates or a window shrinks.
  await cell('2026-12-24').click();
  await page.keyboard.press('ArrowRight');await chosen('2026-12-25');
  await page.setViewportSize({width:560,height:360});
  await page.waitForFunction(()=>{
    const date=document.querySelector('#calendar .date-cell.chosen:focus');
    if(!date)return false;
    const box=date.getBoundingClientRect();
    return box.top>=0&&box.bottom<=document.querySelector('.mobile-dock').getBoundingClientRect().top
      &&date.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2));
  });
  await page.setViewportSize({width:410,height:880});
  await cell('2026-12-31').click();
  await page.keyboard.press('PageDown');await chosen('2027-01-31');
  check(await cell('2027-01-31').evaluate(el=>el===document.activeElement),'Paging lost the selected date');
  await pageDate('next','2027-02-28');
  await pageDate('next','2027-03-31');await pageDate('previous','2027-02-28');
  await cell('2027-02-28').click();await pageDate('previous','2027-01-28');
  await pageDate('today',current);
  await range('week').click();
  const week=page.locator('.week-strip');
  check(await week.locator('.date-cell').count()===7,'Expected one week');
  check(await week.locator('.current[aria-current=date]').getAttribute('data-id')===current,'Today is not the current date');
  const pickedAgenda=page.locator('.calendar-agenda[data-id="'+picked+'"]');
  async function selectedInWeek(day){
    check(await range('week').getAttribute('aria-pressed')==='true'&&await week.isVisible(),'Selecting a date left Week');
    await chosen(day);
    check(await page.locator('.calendar-agenda').first().getAttribute('data-id')===day,'Selected date is not the first agenda');
  }
  check(await pickedAgenda.locator('.task-line[data-calendar-plan=alarm]').count()===1,'Planned task is missing or duplicated');
  check(await pickedAgenda.locator('.journal-line').innerText()==='1 journal entry','Hidden journal preview is missing its count');
  check(!/Walk in the hills|Private body/.test(await page.locator('#calendar').innerHTML()),'Hidden journal content appeared in Week');
  check(await page.locator('.week-repeats button').count()===1,'Repeated projections should share a single summary');
  await page.locator('.week-repeats button').click();
  const currentButton=page.locator('#edit-current-repeat');
  check(/Dec 14/.test(await currentButton.innerText()),'Preview must name the open task date');
  check(!await page.locator('#task-form').count(),'Forecast opened an editable task');
  await currentButton.click();
  check(/Dec 14/.test(await page.locator('[data-action=skip-occurrence]').textContent()),'Skip must name the actual date');
  await page.locator('#task-form [data-action=cancel]').click();
  check(await page.locator('.calendar-agenda').getByText('Water the herbs',{exact:true}).count()===1,'The scheduled instance should appear once');
  check(await cell('2026-12-16').locator('.icon-calendar-clock').count()===1,'Forecast day looks empty');
  check(await page.locator('.calendar-agenda').count()===2,'Week should only list days with actual work or entries');
  await cell(current).focus();
  await page.keyboard.press('PageUp');await selectedInWeek('2026-12-07');
  await page.keyboard.press('PageDown');await selectedInWeek(current);
  await page.keyboard.press('ArrowDown');await selectedInWeek('2026-12-21');
  await page.keyboard.press('ArrowUp');await selectedInWeek(current);
  await page.keyboard.press('ArrowRight');await selectedInWeek('2026-12-15');
  await cell(picked).click();await selectedInWeek(picked);
  await cell(picked).click();await selectedInWeek(picked);
  check(!await preview.getByText(/Water the herbs/).count(),'The selected preview repeated a weekly forecast title');
  await preview.locator('[data-id=repeats]').click();
  check(await page.locator('#calendar-day-stream .stream-repeats button').first().evaluate(el=>el===document.activeElement),'Repeat count did not open the forecasts');
  await page.keyboard.press('Escape');await selectedInWeek(picked);
  await page.keyboard.press('Enter');await selectedInWeek(picked);
  await page.locator('#capture-bar .nav-add').click();
  check(await page.locator('#capture-plan').inputValue()===picked,'Capture did not use the selected Week date');
  await page.keyboard.press('Escape');await selectedInWeek(picked);
  await cell(current).click();await selectedInWeek(current);
  await pickedAgenda.click();await selectedInWeek(picked);
  await range('day').click();
  check(await range('day').getAttribute('aria-pressed')==='true','Day is not active');
  check((await page.locator('#calendar-day-stream h3').allTextContents()).join('/')==='Tasks/Repeat previews/Journal','Day sections out of order');
  await page.keyboard.press('Escape');await chosen(picked);
  check(await cell(picked).evaluate(n=>n===document.activeElement),'Back lost keyboard focus');
  await layer.selectOption('tasks');
  await range('day').click();
  await page.locator('#agenda .task-body[data-id=alarm]').waitFor();
  check(!await page.locator('#agenda .task-body[data-id=late],#inline-form:visible,#today-attention:visible').count(),'Tasks Day leaked Today controls or carried work');
  check(await page.locator('[data-action=add]:visible').count()===1,'Duplicate add actions');
  await page.locator('#capture-bar .nav-add').click();
  check(await page.locator('#capture-plan').inputValue()===picked,'Capture lost its calendar date');
  await page.keyboard.press('Escape');
  await range('week').click();await selectedInWeek(picked);
  await openDay.click();
  check(await range('day').getAttribute('aria-pressed')==='true','Selected agenda did not open the full day');
  await page.keyboard.press('Escape');await selectedInWeek(picked);
  await range('month').click();await chosen(picked);
  await layer.selectOption('journal');
  check(!await page.locator('.month-task-count,.week-repeats').count(),'Journal filter leaked tasks');
  check(await page.locator('.nav-add[data-action=start-writing]').isVisible(),'Missing journal action');
  await range('week').click();
  await cell(current).click();await selectedInWeek(current);
  check(await page.locator('.calendar-agenda .calendar-empty').isVisible(),'Empty day did not replace the previous agenda');
  await cell(picked).click();await selectedInWeek(picked);
  check(await pickedAgenda.locator('.journal-line').isVisible(),'Selecting a date lost the journal entry');
  await range('day').click();
  await page.locator('#calendar-journal .journal-timeline-entry').waitFor();
  await layer.selectOption('both');
  await range('month').click();await chosen(picked);
  for(const width of [320,390,1024]){
    await page.setViewportSize({width,height:780});
    for(const view of ['week','day','month']){
      await range(view).click();
      check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Horizontal overflow in '+view+' at '+width);
      if(view!=='day')await chosen(picked);
    }
  }
  previews=true;await calendar();await range('week').click();
  check(await pickedAgenda.locator('.journal-line').innerText()==='Walk in the hills','Enabled journal title missing');
  check(!(await page.locator('#calendar').innerText()).includes('Private body'),'Week showed journal body');
  await pageDate('next','2026-12-21');await pageDate('today',current);
  await cell(picked).click();
  await preview.locator('.journal-line').click();await page.locator('#journal-back').click();
  await selectedInWeek(picked);

  await page.setViewportSize({width:390,height:830});
  busyDay=true;
  await calendar();await cell(picked).click();
  for(const type of ['both','tasks']){
    await layer.selectOption(type);
    await preview.locator('[data-id=completed]').click();
    const completed=page.locator(type==='both'?'#calendar-day-stream .completed .stream-title':'#agenda .completed .task-body').first();
    check(await completed.isVisible()&&await completed.evaluate(el=>el===document.activeElement),'Completed jump failed in '+type);
    await page.keyboard.press('Escape');await chosen(picked);
  }
  await page.locator('#period-review').click();
  await page.locator('#journal-review [data-action=activity]').click();
  await page.locator('#activity-report').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('#journal-review').waitFor();
  await page.locator('.mobile-nav [data-action=tasks-home]').click();
  await page.locator('#capture-bar .nav-add').click();
  check(await page.locator('#capture-list').inputValue()==='work','Tasks home ignored Quick Add default list');
  busyDay=false;

  // The native picker opens from the visible import command in Month.
  const ics=['BEGIN:VCALENDAR','VERSION:2.0','BEGIN:VEVENT','UID:calendar-check',
    'DTSTART:20261217T093000','SUMMARY:Studio tour','END:VEVENT','END:VCALENDAR'].join('\r\n');
  await browserBridge(page,'isAndroid',(command,data,next,file)=>command==='pick'?file:next(),{name:'studio.ics',text:ics});
  await calendar();
  await page.locator('#calendar-import').click();
  await page.locator('#calendar-import-options').getByText('Studio tour',{exact:false}).first().waitFor();

  // A custom WKWebView origin can expose secure randomness without SubtleCrypto.
  // Files and Share must resolve the same UID even after a failed preview.
  await page.unroute('**/native.js');
  await browserBridge(page,'isIOS',async(command,data,next,content)=>{
    if(command==='pick')return {name:'studio.ics',content};
    if(command==='syncDigest'){
      if(window.failOnce){
        window.failOnce=false;
        document.querySelector('#sheet').dispatchEvent(new Event('close'));
        throw Error('Try the preview again.');
      }
      const bytes=Uint8Array.from(atob(data.bytes),c=>c.charCodeAt(0));
      return btoa(String.fromCharCode(...new Uint8Array(await window.hostCrypto.digest('SHA-256',bytes))));
    }
    if(command==='discardShared'){window.released.push(data.id);return true;}
    return next();
  },Buffer.from(ics).toString('base64'));
  await calendar();
  await page.evaluate(()=>{
    window.hostCrypto=crypto.subtle;
    Object.defineProperty(crypto,'subtle',{value:undefined});
    window.released=[];
  });
  await page.locator('#calendar-import').click();
  await page.locator('#sheet [data-action=confirm-tasks]').click();
  await page.locator('#sheet').waitFor({state:'hidden'});
  const receipt=await page.evaluate(text=>{
    const id=crypto.randomUUID();
    window.failOnce=true;
    dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'sharedContent',id,mime:'text/calendar',text}}));
    return id;
  },ics);
  await page.locator('#retry-calendar').waitFor();
  check(await page.evaluate(()=>!window.released.length),'Failed preview discarded the calendar');
  await page.locator('#retry-calendar').click();
  await page.locator('#sheet').getByText('0 new tasks · 1 duplicate · 0 skipped entries').waitFor();
  await page.keyboard.press('Escape');
  await page.waitForFunction(id=>window.released.length===1&&window.released[0]===id,receipt);
};
