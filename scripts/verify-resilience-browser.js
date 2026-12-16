import assert from 'node:assert/strict';

export default async function run(page){
  const sample=new URL('./sample.html',page.url()).href;
  await page.setViewportSize({width:320,height:640});
  await page.goto(sample);
  const button=name=>page.getByRole('button',{name,exact:true}).first();
  const task=page.locator('#agenda-content .task-body').first();
  await task.waitFor();
  await task.click();
  await page.getByText('Files and task actions',{exact:true}).click();
  assert.equal(await page.locator('[data-action=attach]:visible,[data-action=capture-photo]:visible').count(),0);
  await page.getByText(/Use the installed app to attach files/).waitFor();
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

  // A real share arrives through the native event handler. Fail the first
  // checkpoint, then redeliver the same receipt after storage is available.
  await page.route('**/native.js',async route=>{
    const js=await (await route.fetch()).text();
    const bridge=js.replace('isAndroid=false','isAndroid=true').replace('switch(command){',`
      if(command==='writeDrafts'&&window.receipt&&data.drafts.includes(window.receipt)){
        window.receiptEvents.push('attempt');
        if(!window.canWrite)throw Error('Storage unavailable');
        drafts=data.drafts;window.receiptEvents.push('durable');return true;
      }
      if(command==='shareHandled'){window.receiptEvents.push('ack');return true;}
      if(command==='pick'&&data.purpose==='backup'){
        return {name:'empty.json',content:btoa(JSON.stringify({format:'kritado',version:1,records:[]}))};
      }
      if(command==='commit'&&data.replace){
        if(data.drafts.includes(window.receipt))throw Error('The new share arrived before the snapshot.');
        window.deliver();
        await new Promise(requestAnimationFrame);
        window.receiptEvents.push('replacement');
      }
      switch(command){`);
    await route.fulfill({body:bridge,contentType:'text/javascript'});
  });
  await page.reload();await task.waitFor();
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
