import {browserBridge,seedWorkspace} from './browser-bridge.js';
import assert from 'node:assert/strict';

export default async page=>{
  const sample=new URL('./sample.html',page.url()).href;
  const saved=()=>page.evaluate(async()=>(await import('./native.js')).native('load'));
  let paused=false;
  await seedWorkspace(page,({dayKey,makeTask},{paused})=>paused?[
    {kind:'settings',value:{id:'preferences',vacationUntil:dayKey(),carry:'move'}},
    {kind:'task',value:makeTask('Paused',{id:'paused',planned:dayKey(),reminder:dayKey()+'T10:00'})}
  ]:[
    {kind:'settings',value:{id:'preferences',quietStart:'22:00',quietEnd:'07:00'}},
    ...['a','b'].map(id=>({kind:'task',value:makeTask(id,{id,planned:dayKey(),repeat:'daily'})}))
  ],()=>({paused}));
  let platform='isIOS';
  await browserBridge(page,()=>platform,async(command,data,next)=>{
    if(command==='notifications'){
      window.alertRequests.push(data.focus);
      return {status:window.access,message:'Access '+window.access};
    }
    if(command==='pendingReminderCompletion')return window.queue[0]||null;
    if(command==='commit'&&data.upsert.some(row=>row.fromReminder)){
      if(window.failOnce){window.failOnce=false;throw Error('Fixture write failed');}
      const result=await next();
      window.completed.push(window.queue.shift());
      return result;
    }
    return next();
  });
  await page.addInitScript(()=>{
    window.access='disabled';window.alertRequests=[];
    window.queue=['b','a'];window.completed=[];window.failOnce=true;
  });
  for(platform of ['isIOS','isAndroid']){
    await page.goto(sample);
    await page.locator('#today-attention [data-action=suggest-today]').click();
    await page.locator('.planning-panel [data-action=focus]').click();
    await page.locator('#focus-form [type=submit]').click();
    await page.getByText('Timer started. Access disabled',{exact:true}).waitFor();
    assert.ok((await saved()).find(r=>r.kind==='settings').value.focus.until>Date.now());
    assert.deepEqual(await page.evaluate(()=>window.alertRequests),[true]);
    await page.keyboard.press('Escape');
    for(const [status,time,message] of [['disabled','10:00','Saved. Access disabled'],['pending','11:00','Saved. Access pending'],
      ['delayed','12:00','Saved. Access delayed'],['enabled','22:01',/^Saved\. Quiet hours delay reminders until 7:00\s*AM\.$/i],['enabled','07:00','Task saved']]){
      await page.evaluate(status=>window.access=status,status);
      await page.locator('#agenda-content .task-body[data-id=a]').first().click();
      await page.locator('#task-schedule>summary').click();
      const reminder='2032-06-01T'+time;
      await page.locator('#task-form [name=reminder]').fill(reminder);
      const notice=page.locator('#task-alert-notice');
      if(time==='22:01')assert.match(await notice.innerText(),/Quiet hours delay reminders until 7:00/i);
      if(time==='07:00')assert(await notice.isHidden());
      await page.locator('#task-form [type=submit]').click();
      await page.getByText(message,{exact:true}).waitFor();
      assert.equal((await saved()).find(r=>r.kind==='task'&&r.value.id==='a').value.reminder,reminder);
    }
    assert.deepEqual(await page.evaluate(()=>window.alertRequests),[true,false,false,false,false,false]);
  }
  paused=true;
  await page.goto(sample);
  assert.match(await page.locator('#agenda-content .alert-notice').innerText(),/automatic moves of unfinished plans/);
  await page.locator('#agenda-content .task-body').first().click();
  await page.locator('#task-schedule>summary').click();
  assert.match(await page.locator('#task-alert-notice').innerText(),/paused through/);
  paused=false;platform='isWindows';
  await page.goto(sample);
  await page.locator('#today-attention').waitFor();
  const activate=()=>page.evaluate(()=>dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'reminderCompletions'}})));
  await activate();
  await page.getByText(/Reminder action pending/).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.queue),['b','a']);
  await activate();
  await page.waitForFunction(()=>window.completed.length===2);
  assert.deepEqual(await page.evaluate(()=>window.completed),['b','a']);
  const tasks=(await saved()).filter(row=>row.kind==='task').map(row=>row.value);
  assert.equal(tasks.filter(t=>t.completed).length,2);
  assert.equal(tasks.filter(t=>!t.completed).length,2);
};
