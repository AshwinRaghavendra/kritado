import assert from 'node:assert/strict';

export default async function run(page){
  const sample=new URL('./sample.html',page.url()).href;
  await page.setViewportSize({width:360,height:780});
  // Test the real share, review, draft and save path with a deterministic
  // native reader. The fixture contains no copied mail or personal data.
  await page.route('**/native.js',async route=>{
    const js=await (await route.fetch()).text();
    await route.fulfill({contentType:'text/javascript',body:js.replace('isAndroid=false','isAndroid=true').replace('switch(command){',[
      "if(command==='recognizeImage'){window.lastScan=data;return window.scanResult;}",
      "if(command==='pick'&&data.purpose==='captureImage')return window.picked;",
      "if(command==='filePart'&&data.draft&&data.index===0&&data.id===window.picked?.id)return window.header;",
      "if(command==='draftFileRemove'){window.retired=data.id;return true;}",
      "if(command==='discardShared'||command==='shareHandled')return true;",
      'switch(command){'
    ].join('\n'))});
  });
  await page.goto(sample);
  await page.locator('#agenda-content .task-body').first().waitFor();
  const sheet=page.locator('#sheet'),form=page.locator('#intake-form');
  const field=name=>form.locator('[name="'+name+'"]');
  const save=()=>form.locator('[type=submit]').click();
  const rows=()=>page.evaluate(async()=>(await import('./native.js')).native('load'));
  const send=async (text,image=false,caption='')=>{
    await page.evaluate(({text,image,caption})=>{
      window.scanResult=text;
      const id=crypto.randomUUID();
      const detail={event:'sharedContent',id,text:image?caption:text,mime:'text/plain',subject:caption};
      if(image)detail.file={id:crypto.randomUUID(),name:'Screenshot_20261214_084900.png',mime:'image/png'};
      if(image==='large')Object.assign(detail.file,{id,staged:true,byteLength:8*1024*1024});
      dispatchEvent(new CustomEvent('kritado-native',{detail}));
    },{text,image,caption});
    await form.waitFor();
  };
  const raw='8:49\nRiverside Studio\nAppointment Reminder for AB (Dec 15 11:50 AM)\n4 days ago\n'+
    'Virtual/phone appointment with Riverside Studio on December 15, 2031 at 11:50 AM.\nConfirmation: abc123';
  const title='Phone appointment · Riverside Studio';
  const matching=async()=>(await rows()).filter(row=>row.kind==='task'&&row.value.title===title);
  const options=form.locator('[data-choices] button');
  await send(raw,true,'Screenshot 2026-12-14 at 08.49');
  await form.getByText(/Check the details/).waitFor();
  assert.equal(await options.count(),1);
  assert.match(await options.innerText(),/December 15, 2031/);
  assert.equal(await options.getAttribute('aria-pressed'),'true');
  assert.equal(await field('title').inputValue(),title);
  assert.equal(await field('eventDay').inputValue(),'2031-12-15');
  assert.equal(await field('eventTime').inputValue(),'11:50');
  assert.equal(await field('lead').inputValue(),'15');
  await form.getByRole('radio',{name:'Journal'}).check();
  assert.ok(!await form.locator('[data-schedule]').isVisible());
  assert.equal(await form.locator('[type=submit]').textContent(),'Save entry');
  await page.keyboard.press('ArrowRight');
  assert.ok(await form.getByRole('radio',{name:'Note'}).isChecked());
  assert.ok(await form.locator('[data-note-help]').isVisible());
  await form.getByRole('radio',{name:'Task'}).check();
  assert.ok(await form.getByRole('radio',{name:'Plan for'}).isChecked());
  assert.equal(await field('eventTime').inputValue(),'11:50');
  assert.ok(!await field('includeImage').isChecked());
  assert.ok(!await field('includeText').isChecked());
  assert.equal((await matching()).length,0);
  for(const width of [320,390,1280]){
    await page.setViewportSize({width,height:720});
    assert.ok(await sheet.evaluate(n=>n.scrollWidth<=n.clientWidth),'Overflow at '+width);
  }
  await field('calendar').check();
  await save();
  await page.locator('#event-form').waitFor();
  assert.equal(await page.locator('#event-form [name=time]').inputValue(),'11:50');
  const [{value:saved}]=await matching();
  assert.equal(saved.reminder,'2031-12-15T11:35');
  assert.equal(saved.notes,'');
  assert.deepEqual(saved.attachments,[]);
  assert.ok(!JSON.stringify(await rows()).includes('abc123'));
  await page.keyboard.press('Escape');
  await send(raw);
  await save();
  await page.locator('#form-error').getByText(/similar task/).waitFor();
  assert.equal((await matching()).length,1);
  await form.locator('[data-action=cancel]').click();
  await send('Rescheduled: Phone appointment with Riverside Studio on December 17, 2031 at 4 PM');
  await form.locator('[data-duplicate]').selectOption('move');
  await save();
  await sheet.waitFor({state:'hidden'});
  const [moved]=await matching();
  assert.equal(moved.value.id,saved.id);
  assert.equal(moved.value.planned,'2031-12-17');
  assert.equal(moved.value.reminder,'2031-12-17T15:45');
  assert.equal(moved.value.history[0].planned,'2031-12-15');
  await send('Payment due on 04/05/2031');
  assert.equal(await form.locator('[name=schedule]:checked').inputValue(),'due');
  assert.equal(await field('eventDay').inputValue(),'');
  assert.match(await options.nth(0).innerText(),/April 5, 2031/);
  assert.match(await options.nth(1).innerText(),/May 4, 2031/);
  await save();
  await page.locator('#form-error').getByText(/Choose a date/).waitFor();
  await options.nth(1).click();
  assert.ok(!await page.locator('#form-error').isVisible());
  await save();
  await sheet.waitFor({state:'hidden'});
  assert.ok((await rows()).some(({value})=>value.due==='2031-05-04'&&!value.reminder));
  await send('Studio tour\nRescheduled from Dec 17, 2031 at 10 AM to Dec 18, 2031 at 11:50 AM',true,'Screenshot 2026-12-14');
  await form.getByText(/Check the details/).waitFor();
  assert.equal(await field('title').inputValue(),'Studio tour');
  assert.equal(await options.count(),2);
  assert.match(await options.first().innerText(),/Recommended/);
  assert.equal(await field('eventDay').inputValue(),'2031-12-18');
  for(const width of [320,390,1280]){
    await page.setViewportSize({width,height:720});
    assert.ok(await sheet.evaluate(n=>n.scrollWidth<=n.clientWidth),'Date options overflow at '+width);
  }
  await options.nth(1).click();
  assert.equal(await field('eventTime').inputValue(),'10:00');
  await form.locator('[data-message] summary').click();
  await field('body').fill('Bicycle rental\nPickup: May 4, 2031 at 9 AM\nReturn: May 6, 2031');
  assert.equal(await field('eventDay').inputValue(),'');
  await options.first().click();
  assert.equal(await field('lead').inputValue(),'15');
  await options.last().click();
  assert.equal(await field('lead').inputValue(),'');
  await form.locator('[data-action=cancel]').click();
  await send('Studio tour\nDecember 18, 2031 at 11:50 AM','large','2026-12-14 08:49');
  await form.getByText(/Check the details/).waitFor();
  const shared=JSON.parse(await field('sharedFile').inputValue());
  assert.deepEqual(await page.evaluate(()=>window.lastScan),{id:shared.id,draft:true});
  assert.ok(!await field('includeImage').isChecked());
  assert.equal(await options.count(),1);
  assert.equal(await field('eventDay').inputValue(),'2031-12-18');
  assert.ok((await field('body').inputValue()).includes('2026-12-14 08:49'));
  await form.locator('[data-action=cancel]').click();
  await send('',true);
  await form.getByText(/No readable text/).waitFor();
  await field('title').fill('Manually entered');
  await form.getByRole('radio',{name:'Plan for'}).check();
  await field('eventDay').fill('2031-06-04');
  await field('includeImage').check();
  await save();
  await sheet.waitFor({state:'hidden'});
  assert.equal((await rows()).find(r=>r.value.title==='Manually entered').value.attachments.length,1);
  await send('The walk on March 9, 2031 was lovely.');
  await form.getByRole('radio',{name:'Journal'}).check();
  assert.ok(!await field('eventDay').isVisible());
  await save();
  await sheet.waitFor({state:'hidden'});
  assert.ok((await rows()).some(row=>row.kind==='journal'&&row.value.body==='The walk on March 9, 2031 was lovely.'));
  await page.locator('[data-action=add]:visible').first().click();
  const create=page.locator('#capture-form');
  for(const width of [320,390,1280]){
    await page.setViewportSize({width,height:720});
    assert.ok(await sheet.evaluate(n=>n.scrollWidth<=n.clientWidth),'New task overflow at '+width);
    for(const action of ['task-templates','capture-content','capture-image']){
      assert.ok(await create.locator('[data-action="'+action+'"]').isVisible());
    }
  }
  await create.locator('#capture-title').fill('Call the team\nSend agenda');
  assert.ok(await create.getByRole('button',{name:'Add 2 tasks'}).isVisible());
  await create.locator('#capture-title').fill('Call tomorrow @Home');
  assert.equal(await create.locator('#capture-destination').innerText(),'Home');
  assert.equal(await create.locator('#capture-list option:checked').textContent(),'Home');
  await create.getByRole('button',{name:'Clear planned date'}).click();
  assert.equal(await create.locator('#capture-plan').inputValue(),'');
  await create.locator('#capture-title').fill('Call Alex every day tomorrow at 9am @Home');
  await create.getByRole('button',{name:'Recognize tomorrow',exact:true}).click();
  assert.ok(await create.locator('#capture-plan').inputValue());
  assert.ok(await create.getByRole('button',{name:'Recognize every day'}).isVisible());
  assert.ok(await create.getByRole('button',{name:'Recognize at 9am'}).isVisible());
  await create.locator('#capture-plan').fill('2031-06-05');
  await create.locator('#capture-plan').fill('');
  assert.equal(await create.locator('#capture-when').innerText(),'No date');
  await create.locator('[type=submit]').click();
  await sheet.waitFor({state:'hidden'});
  const undated=(await rows()).find(r=>r.kind==='task'&&r.value.title.startsWith('Call Alex')).value;
  assert.ok(undated.title.includes('tomorrow')&&!undated.planned&&!undated.reminder&&undated.repeat==='none');
  await page.locator('[data-action=add]:visible').first().click();
  await page.locator('[data-action=capture-content]').click();
  await field('body').fill('Team meeting on May 12, 2031 at 2 pm\nJoin https://meet.google.com/foo-bar-test\nPrivate message');
  assert.equal(await field('eventTime').inputValue(),'14:00');
  assert.ok(!await field('includeLink').isChecked());
  await field('includeLink').check();
  await save();
  await sheet.waitFor({state:'hidden'});
  assert.ok((await rows()).some(r=>r.value.notes==='https://meet.google.com/foo-bar-test'));
  await page.locator('[data-action=add]:visible').first().click();
  const pick=page.locator('[data-action=capture-image]');
  await pick.click();
  assert.ok(await pick.isVisible(),'Cancelled picker should preserve the editor');
  // The picker returns only a native draft handle. OCR samples the original
  // on device and keeps it available until the user finishes the review.
  const pickedId=await page.evaluate(()=>{
    const canvas=document.createElement('canvas');
    const prefix=atob(canvas.toDataURL().split(',')[1]);
    window.header=btoa(prefix.padEnd(384*1024,'\0'));
    window.picked={name:'visit.png',mime:'image/png',id:crypto.randomUUID(),staged:true,byteLength:8*1024*1024};
    window.scanResult='Office visit on March 3, 2031 at 9 AM';
    return window.picked.id;
  });
  await pick.click();
  await form.getByText(/Check the details/).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.lastScan),{id:pickedId,draft:true});
  assert.equal(await field('eventDay').inputValue(),'2031-03-03');
  assert.ok(!await field('includeImage').isChecked());
  await page.keyboard.press('Escape');
  await sheet.waitFor({state:'hidden'});
  assert.notEqual(await page.evaluate(()=>window.retired),pickedId);
  await page.locator('[data-action=drafts]:visible').first().click();
  await page.locator('[data-action=open-draft][data-id^="share:"]').first().click();
  assert.equal(JSON.parse(await field('sharedFile').inputValue()).id,pickedId);
  assert.ok(await field('includeImage').isEnabled());
  await form.locator('[data-action=cancel]').click();
  await page.waitForFunction(id=>window.retired===id,pickedId);
  await page.locator('[data-action=add]:visible').first().click();
  await page.evaluate(()=>{
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=120;
    window.picked={name:'booking.png',mime:'image/png',content:canvas.toDataURL().split(',')[1]};
    window.scanResult='Flight AB222 on 2031-06-10 at 19:30';
  });
  await pick.click();
  await form.waitFor();
  await form.locator('[data-edit-date] summary').click();
  await field('eventTime').fill('20:00');
  assert.equal(await options.getAttribute('aria-pressed'),'false');
  await form.getByRole('radio',{name:'Due by'}).check();
  await form.getByRole('radio',{name:'Note'}).check();
  await page.keyboard.press('Escape');
  await sheet.waitFor({state:'hidden'});
  const draft=await page.evaluate(async()=>JSON.parse(await (await import('./native.js')).native('readDrafts')).find(([k])=>k.startsWith('share:')));
  assert.equal(draft[1].snapshot.values.eventTime[0],'20:00');
  assert.deepEqual(draft[1].snapshot.values.destination,['note']);
  assert.deepEqual(draft[1].snapshot.values.schedule,['due']);
  assert.ok(!JSON.stringify(draft).includes('iVBOR'));
  await page.locator('[data-action=drafts]:visible').first().click();
  await page.locator('[data-action=open-draft][data-id^="share:"]').first().click();
  assert.ok(await form.getByRole('radio',{name:'Note'}).isChecked());
  await form.getByRole('radio',{name:'Task'}).check();
  assert.ok(await form.getByRole('radio',{name:'Due by'}).isChecked());
  assert.equal(await field('eventTime').inputValue(),'20:00');
}
