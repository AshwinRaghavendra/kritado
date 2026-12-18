export default async page=>{
  const sample=new URL('./sample.html',page.url()).href;
  const workspaceRoute='**/trial-workspace.js';
  const sheet=page.locator('#sheet'),font=sheet.locator('#preference-fontFamily');
  const settings=()=>page.locator('[data-action=settings]:visible').first().click();
  const panel=name=>sheet.locator('.settings-section[data-panel="'+name+'"]>summary').click();
  const settingsIndex=()=>sheet.getByRole('button',{name:'Back to Settings',exact:true}).click();
  const prefs=()=>page.evaluate(async()=>{
    const rows=await (await import('./native.js')).native('load');
    return rows.find(row=>row.kind==='settings'&&row.value.id==='preferences')?.value;
  });
  const check=(value,message)=>{if(!value)throw Error(message);};
  async function description(control){
    return control.evaluate(node=>(node.getAttribute('aria-describedby')||'').split(/\s+/)
      .map(id=>document.getElementById(id))
      .filter(help=>help?.checkVisibility({visibilityProperty:true})&&help.getClientRects().length)
      .map(help=>help.innerText.trim()).filter(Boolean).join(' '));
  }
  async function checkQuietHours(){
    await panel('reminders');
    for(const name of ['quietStart','quietEnd']){
      const time=sheet.locator('[name="'+name+'"]');
      check(await description(time),'Missing help for '+name);
      const followsControl=await time.evaluate(node=>{
        const label=node.closest('label'),note=document.getElementById(node.getAttribute('aria-describedby'));
        const row=label.getBoundingClientRect(),help=note.getBoundingClientRect();
        return Math.abs(help.left-row.left)<=2&&Math.abs(help.top-row.bottom)<=24;
      });
      check(followsControl,'The '+name+' explanation is separated from its time field');
    }
    await settingsIndex();
  }
  await page.route(workspaceRoute,route=>route.fulfill({contentType:'text/javascript',body:'export const trialRecords=()=>[];'}));
  try{
    await page.setViewportSize({width:320,height:720});
    await page.goto(sample);
    await sheet.locator('[data-action=welcome-finish]').click();
    await sheet.waitFor({state:'hidden'});
    const initial=await prefs();
    await settings();
    const home=sheet.locator('#preference-home');
    await panel('help');
    check(!await sheet.getByRole('button',{name:'Save settings'}).isVisible(),'Read-only help offered to save changes');
    await sheet.getByRole('button',{name:'Getting started'}).click();
    check(!await sheet.locator('[name=home]').count(),'Practice should leave the workspace choice in Settings');
    check((await sheet.locator('#welcome-result').innerText()).includes('Meeting notes'),'Combined practice did not start with an entry');
    await sheet.locator('#welcome-try').click();
    check((await sheet.locator('#welcome-result').innerText()).includes('Linked entry'),'Practice did not link a task to its source');
    await sheet.getByRole('button',{name:'Back to meeting notes'}).click();
    check((await sheet.locator('#welcome-result').innerText()).includes('Friday delivery'),'Practice lost the source sentence');
    await page.evaluate(()=>dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'systemBack'}})));
    await sheet.getByRole('heading',{name:'Help & privacy',exact:true}).waitFor();
    check(JSON.stringify(await prefs())===JSON.stringify(initial),'Practice changed the workspace');
    await settingsIndex();
    await panel('reminders');
    check(!await sheet.getByRole('button',{name:'Check reminders'}).isVisible(),'Trial offered a native permission prompt');
    await settingsIndex();
    check(!await sheet.getByRole('button',{name:/^(Show|Hide) explanations$/,includeHidden:true}).count(),'Settings still offers an explanation toggle');
    check(/Journal/i.test(await description(home)),'Opening Settings did not explain Home workspace');
    const homeSelect=sheet.locator('[name=home]'),initialHome=await homeSelect.inputValue();
    const color=sheet.locator('[name=calendarListColors]');
    await home.click();
    await sheet.locator('#settings-choices button[value=journal]').click();
    await panel('appearance');
    check(!await color.isVisible()&&!await description(color),'Journal workspace exposed task list-color help');
    check(!(await sheet.locator('#setting-note-palette').innerText()).includes('Nakshatra'),'An unselected theme occupied the palette description');
    await settingsIndex();
    await home.click();
    await sheet.locator('#settings-choices button[value="'+initialHome+'"]').click();
    await panel('appearance');
    check(await color.isVisible()&&await description(color),'Returning to Tasks + Journal lost list-color help');
    check(!await description(home),'Home workspace help leaked into Appearance');
    const fontHelp=await description(font);
    check(fontHelp&&await description(sheet.getByRole('checkbox',{name:'High contrast',exact:true})),'Appearance help is missing');
    const originalFont=await sheet.locator('[name=fontFamily]').inputValue();
    await font.click();
    const choices=sheet.locator('#settings-choices');
    check(await sheet.getByRole('heading',{name:'Font',exact:true}).isVisible(),'Picker heading disappeared');
    check((await description(choices)).includes(fontHelp),'Font picker did not immediately explain this choice');
    check(!await description(font),'Appearance help leaked behind the font picker');
    await sheet.getByRole('button',{name:'Back to Appearance',exact:true}).click();
    check(await sheet.locator('[name=fontFamily]').inputValue()===originalFont,'Picker Back changed the font');
    check(await font.evaluate(node=>node===document.activeElement),'Picker Back did not return focus to Font');
    await font.click();
    check((await description(choices)).includes(fontHelp),'The font choices lost their explanation');
    const newValue=await choices.locator('button[aria-pressed=false]').first().getAttribute('value');
    const choice=choices.locator('button[value="'+newValue+'"]');
    await choice.focus();await page.keyboard.press('Enter');
    check(await font.evaluate(node=>node===document.activeElement),'Selecting a font lost keyboard focus');
    check(await sheet.locator('[name=fontFamily]').inputValue()===newValue,'Font choice was lost');
    await settingsIndex();
    for(const name of ['appearance','planning','journal','reminders','appearance']){
      await panel(name);
      await page.keyboard.press('Escape');
      await sheet.getByRole('heading',{name:'Settings',exact:true}).waitFor();
      check(await sheet.locator('[name=fontFamily]').inputValue()===newValue,'Escape discarded a pending font');
    }
    await checkQuietHours();
    await panel('backups');
    check(await sheet.getByText(/You can download a readable copy/).isVisible(),'Trial backup limitations are not visible');
    check(await sheet.getByRole('button',{name:'Export readable backup'}).isVisible(),'Trial should retain readable export');
    check(!await sheet.locator('#preference-backupInterval').isVisible(),'Trial offered reminders for a temporary workspace');
    await sheet.getByRole('button',{name:'Microsoft To Do'}).click();
    await sheet.getByRole('button',{name:'Preview a sample import'}).click();
    await sheet.getByRole('heading',{name:'Review Microsoft To Do'}).waitFor();
    await page.keyboard.press('Escape');
    await sheet.getByRole('button',{name:'Preview a sample import'}).waitFor();
    await page.keyboard.press('Escape');
    await sheet.getByRole('heading',{name:'Backups and imports'}).waitFor();
    check(await sheet.evaluate(node=>node.scrollWidth<=node.clientWidth),'Settings overflow horizontally at 320px');
    await settingsIndex();
    await panel('help');
    check(!await sheet.getByText('Settings guide',{exact:true}).count(),'The standalone settings reference is still in the Help menu');
    await sheet.getByRole('button',{name:'Browse feature guide'}).click();
    await page.locator('#feature-guide').getByRole('button',{name:'Close guide'}).click();
    await settingsIndex();
    check(await sheet.locator('[name=fontFamily]').inputValue()===newValue,'The guide lost the pending font');
    check(JSON.stringify(await prefs())===JSON.stringify(initial),'Reading help changed saved settings');
    await sheet.getByRole('button',{name:'Cancel',exact:true}).click();
    await sheet.waitFor({state:'hidden'});
    check(JSON.stringify(await prefs())===JSON.stringify(initial),'Cancel persisted the font preview');
    await settings();await panel('appearance');await font.click();
    await choices.locator('button[value="'+newValue+'"]').click();
    await settingsIndex();
    await page.keyboard.press('Escape');
    await sheet.waitFor({state:'hidden'});
    check(JSON.stringify(await prefs())===JSON.stringify(initial),'Escape from the index persisted the font preview');
    await settings();await panel('appearance');await font.click();
    await choices.locator('button[value="'+newValue+'"]').click();
    await sheet.getByRole('button',{name:'Save settings'}).click();
    await sheet.waitFor({state:'hidden'});
    check((await prefs()).fontFamily===newValue,'Explicit Save did not persist the chosen font');
    await page.setViewportSize({width:1280,height:800});
    await settings();
    check(/Journal/i.test(await description(home)),'Reopening Settings on desktop lost the home explanation');
    await panel('appearance');await font.click();
    check((await description(choices)).includes(fontHelp),'Desktop picker did not explain the selected setting');
    await settingsIndex();
    await checkQuietHours();
    await sheet.getByRole('button',{name:'Workspace sync',exact:true}).click();
    await sheet.getByRole('heading',{name:'Workspace sync',exact:true}).waitFor();
    check(await sheet.getByText(/Sync is available in the installed app/).isVisible(),'Sample workspace offered unavailable sign-in');
    check(await sheet.locator('[data-action=sync-connect]').count()===0,'Sample must not offer sign-in');
    // Repeat with an installed host so the real settings and their explanations stay covered.
    await page.route('**/native.js',async route=>{
      const js=await (await route.fetch()).text();
      await route.fulfill({contentType:'text/javascript',body:js.replace('isAndroid=false','isAndroid=true')});
    });
    await page.reload();
    await sheet.locator('[data-action=welcome-finish]').click();
    await sheet.waitFor({state:'hidden'});
    await page.setViewportSize({width:320,height:720});
    await settings();
    await panel('widgets');
    for(const name of ['Task list widget','Add task widget','Next up widget','Quick capture widget',
      'Write journal widget','Tag widget','Sticky note appearance']){
      const button=sheet.getByRole('button',{name,exact:true});
      check(await button.isVisible(),'Missing Android widget control for '+name);
      check(await description(button),'Missing widget help for '+name);
    }
    await settingsIndex();
    await panel('backups');
    check(await description(sheet.getByRole('button',{name:'Save protected backup',exact:true})),'Backup action has no explanation');
    await settingsIndex();
    await sheet.getByRole('button',{name:'Workspace sync',exact:true}).click();
    await sheet.getByRole('heading',{name:'Workspace sync',exact:true}).waitFor();
    const cadence=sheet.getByRole('combobox',{name:'Sync on this device',exact:true});
    const files=sheet.getByRole('combobox',{name:'Files for a new workspace',exact:true});
    check(/15 seconds/i.test(await description(cadence)),'Missing always-visible sync cadence guidance');
    check(/UTF-8/i.test(await description(files)),'Missing always-visible attachment policy guidance');
    return 'Verified always-visible Settings and workspace sync help, workspace filtering, font picker navigation, phone and desktop layouts, Save and Cancel.';
  }finally{
    await page.unroute(workspaceRoute);
  }
}
