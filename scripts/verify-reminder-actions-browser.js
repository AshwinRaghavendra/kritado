import assert from 'node:assert/strict';

export default async page=>{
  const sample=new URL('./sample.html',page.url()).href;
  const saved=()=>page.evaluate(async()=>(await import('./native.js')).native('load'));
  await page.route('**/trial-workspace.js',route=>route.fulfill({contentType:'text/javascript',body:`
    import {dayKey,makeTask} from './model.js';
    export const trialRecords=()=>[
      {kind:'settings',value:{id:'preferences',quietStart:'22:00',quietEnd:'07:00'}},
      ...['a','b'].map(id=>({kind:'task',value:makeTask(id,{id,planned:dayKey(),repeat:'daily'})}))
    ];`}));
  let platform='isIOS';
  await page.route('**/native.js',async route=>{
    const response=await route.fetch();
    const body=(await response.text()).replace(platform+'=false',platform+'=true').replace("case 'load':",`
      case 'notifications':
        window.alertRequests.push(data.focus);
        return {status:window.access,message:'Access '+window.access};
      case 'pendingReminderCompletion':return window.queue[0]||null;
      case 'load':`).replace('store=next;return true;',`
        if(data.upsert.some(row=>row.fromReminder)){
          if(window.failOnce){window.failOnce=false;throw Error('Fixture write failed');}
          window.completed.push(window.queue.shift());
        }
        store=next;return true;`);
    await route.fulfill({response,body});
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
      ['delayed','12:00','Saved. Access delayed'],['enabled','22:01','Saved. Quiet hours will delay this reminder.'],['enabled','07:00','Task saved']]){
      await page.evaluate(status=>window.access=status,status);
      await page.locator('#agenda-content .task-body[data-id=a]').first().click();
      await page.locator('#task-schedule>summary').click();
      const reminder='2032-06-01T'+time;
      await page.locator('#task-form [name=reminder]').fill(reminder);
      await page.locator('#task-form [type=submit]').click();
      await page.getByText(message,{exact:true}).waitFor();
      assert.equal((await saved()).find(r=>r.kind==='task'&&r.value.id==='a').value.reminder,reminder);
    }
    assert.deepEqual(await page.evaluate(()=>window.alertRequests),[true,false,false,false,false,false]);
  }
  platform='isWindows';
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
