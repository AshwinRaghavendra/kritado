import {browserBridge} from './browser-bridge.js';
import assert from 'node:assert/strict';

export default async function run(page){
  const sample=new URL('./sample.html',page.url()).href;
  await page.setViewportSize({width:320,height:640});
  for(const home of ['tasks','journal']){
    await browserBridge(page,null,async(command,data,next,home)=>{
      if(command==='load')return [{kind:'settings',value:{id:'preferences',home,welcomeSeen:true}}];
      if(command==='ready'&&!window.firstReady){
        window.firstReady=true;
        throw Error('Workspace unavailable');
      }
      return next();
    },home);
    await page.goto(sample);
    const retry=page.getByRole('button',{name:'Try again',exact:true});
    await retry.waitFor();
    assert.equal(await retry.count(),1);
    await retry.click();
    await page.locator(home==='journal'?'#journal-pane':'#agenda').waitFor();
    assert.equal(await retry.count(),0);
    await page.unroute('**/native.js');
  }
  await page.goto(sample);
  const button=name=>page.getByRole('button',{name,exact:true}).first();
  const task=page.locator('#agenda-content .task-body').first();
  await task.waitFor();
  await task.click();
  assert.equal(await page.locator('[data-action=attach]:visible,[data-action=capture-photo]:visible').count(),0);
  await page.getByText(/Install Kritado to attach files/).waitFor();
  await button('Cancel').click();
  await button('Settings').click();
  await page.locator('#sheet [data-panel=appearance]>summary').click();
  await page.getByRole('checkbox',{name:'Larger text'}).check();
  await page.getByRole('radio',{name:'Nakshatra'}).check({force:true});
  await button('Save settings').click();
  await page.locator('#sheet').waitFor({state:'hidden'});
  await page.evaluate(()=>document.fonts.ready);
  const first=await task.boundingBox(),bottom=await page.locator('.mobile-dock').boundingBox();
  assert.ok(first.y+first.height<=bottom.y,'First task must remain visible above navigation with larger text');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));

  const prompt=page.locator('#sync-review');
  async function conflict(){
    await page.evaluate(async()=>{
      const {resolveConflicts}=await import('./sync-review.js');
      window.choice=resolveConflicts({count:2,deleted:1,preview:['Task · Read <notes>', 'Book · Recitations']});
    });
    await prompt.waitFor();
    assert.match(await prompt.innerText(),/Read <notes>/);
    assert.equal(await prompt.locator('button:focus').innerText(),'Pause sync');
    assert.ok(await prompt.evaluate(n=>n.scrollWidth<=n.clientWidth));
  }
  await conflict();await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(()=>window.choice),null);
  await conflict();await prompt.getByRole('button',{name:/Keep this device/}).click();
  assert.equal(await page.evaluate(()=>window.choice),'local');
  await conflict();await prompt.getByRole('button',{name:/Use cloud versions and deletions/}).click();
  assert.equal(await page.evaluate(()=>window.choice),'cloud');

  // Two deliveries while editing must resolve to one review, even after Cancel.
  await task.click();
  await page.locator('#task-form').waitFor();
  const delivered=await page.evaluate(()=>{
    const detail={event:'sharedContent',id:crypto.randomUUID(),subject:'Volunteer',mime:'text/plain',text:'Check hours'};
    for(let i=0;i<2;i++)dispatchEvent(new CustomEvent('kritado-native',{detail:{...detail}}));
    return detail;
  });
  await page.locator('#sheet-content [data-action=close]:visible').first().click();
  await page.locator('#intake-form [data-action=cancel]:visible').first().click();
  await page.locator('#sheet').waitFor({state:'hidden'});
  await page.evaluate(detail=>dispatchEvent(new CustomEvent('kritado-native',{detail})),delivered);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.equal(await page.locator('#intake-form:visible').count(),0);

  // A real share arrives through the native event handler. Fail the first
  // checkpoint, then redeliver the same receipt after storage is available.
  await browserBridge(page,'isAndroid',async(command,data,next)=>{
    if(command==='retryShared'){
      window.retried=data.id;
      return {event:'sharedContent',id:data.id,text:'Recovered text'};
    }
    if(command==='discardSharedReceipt'){window.discarded=data.id;return true;}
    if(command==='commit'&&window.holdTask&&data.upsert.some(row=>row.kind==='task')){
      window.holdTask=false;
      await new Promise(resolve=>window.release=resolve);
    }
    if(command==='writeDrafts'&&window.receipt&&data.drafts.includes(window.receipt)){
      window.receiptEvents.push('attempt');
      if(!window.canWrite)throw Error('Storage unavailable');
      const saved=await next();
      window.receiptEvents.push('durable');return saved;
    }
    if(command==='shareHandled'){window.receiptEvents?.push('ack');return true;}
    if(command==='pick'&&data.purpose==='backup'){
      return {name:'empty.json',content:btoa(JSON.stringify({format:'kritado',version:1,records:[]}))};
    }
    if(command==='commit'&&data.replace){
      if(data.drafts.includes(window.receipt))throw Error('The new share arrived before the snapshot.');
      window.deliver();
      await new Promise(requestAnimationFrame);
      window.receiptEvents.push('replacement');
    }
    return next();
  });
  await page.reload();await task.waitFor();
  const ids=await page.evaluate(()=>{
    window.holdTask=true;
    const buttons=[...document.querySelectorAll('#agenda [data-action=complete]')].filter(b=>b.getClientRects().length);
    buttons[0].click();buttons[1].click();buttons[1].click();
    return buttons.slice(0,2).map(b=>b.dataset.id);
  });
  await page.waitForFunction(()=>!!window.release);
  await page.evaluate(()=>window.release());
  await page.waitForFunction(async ids=>{
    const rows=await (await import('./native.js')).native('load');
    return ids.every(id=>rows.find(row=>row.value.id===id)?.value.completed);
  },ids);
  const unreadable=locked=>page.evaluate(locked=>{
    const id=crypto.randomUUID();
    dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'shareError',id,locked,message:'Unavailable'}}));
    return id;
  },locked);
  const locked=await unreadable(true);
  await page.locator('#drafts-button').click();
  assert.equal(await page.locator('[data-action=share-discard]').count(),0);
  await page.locator('[data-action=share-retry]').click();
  await page.locator('#intake-form').waitFor();
  assert.equal(await page.evaluate(()=>window.retried),locked);
  await page.locator('#intake-form [data-action=cancel]:visible').first().click();
  const broken=await unreadable(false);
  await page.locator('#drafts-button').click();
  page.once('dialog',d=>d.accept());
  await page.locator('[data-action=share-discard]').click();
  await page.locator('[data-unreadable]').waitFor({state:'detached'});
  assert.equal(await page.evaluate(()=>window.discarded),broken);
  await page.keyboard.press('Escape');
  await page.evaluate(()=>{
    window.receipt=crypto.randomUUID();
    window.receiptEvents=[];
    window.deliver=()=>dispatchEvent(new CustomEvent('kritado-native',{detail:{
      event:'sharedContent',id:window.receipt,subject:'Books to read',mime:'text/plain',text:'Read the introduction'
    }}));
    window.deliver();
  });
  await page.locator('#intake-form').waitFor();
  await page.waitForFunction(()=>window.receiptEvents.includes('attempt'));
  assert.ok(await page.evaluate(()=>!window.receiptEvents.includes('ack')));
  await page.evaluate(()=>{window.canWrite=true;window.deliver();});
  await page.waitForFunction(()=>window.receiptEvents.includes('ack'));
  assert.deepEqual(await page.evaluate(()=>window.receiptEvents.slice(-2)),['durable','ack']);
  assert.equal(await page.evaluate(async()=>{
    const records=JSON.parse(await (await import('./native.js')).native('readDrafts'));
    return records.filter(record=>JSON.stringify(record).includes(window.receipt)).length;
  }),1);

  // A PDF delivered after the draft snapshot must be checkpointed after
  // replacement and before acknowledgement, even if its receipt is replayed.
  await page.keyboard.press('Escape');
  await button('Settings').click();
  await page.locator('#sheet [data-panel=backups]>summary').click();
  await page.locator('#sheet [data-action=import]').click();
  await page.getByText('Replace entire workspace',{exact:true}).click();
  await page.evaluate(()=>{
    window.receiptEvents=[];
    const id=window.receipt=crypto.randomUUID();
    window.deliver=()=>dispatchEvent(new CustomEvent('kritado-native',{detail:{
      event:'sharedContent',id,text:'',file:{id,name:'receipt.pdf',mime:'application/pdf'}
    }}));
  });
  await page.locator('#sheet [data-action=import-confirm]').click();
  await page.waitForFunction(()=>window.receiptEvents.includes('ack'));
  assert.deepEqual(await page.evaluate(()=>window.receiptEvents),['replacement','attempt','durable','ack']);
  await page.evaluate(()=>window.deliver());
  await page.waitForFunction(()=>window.receiptEvents.filter(e=>e==='ack').length===2);
  assert.deepEqual(await page.evaluate(async()=>{
    const drafts=JSON.parse(await (await import('./native.js')).native('readDrafts'));
    return drafts.filter(([key])=>key==='share:'+window.receipt)
      .map(([,draft])=>JSON.parse(draft.snapshot.values.sharedFile[0]).name);
  }),['receipt.pdf']);
}
