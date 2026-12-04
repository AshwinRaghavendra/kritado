// Run against a local trial using playwright-cli run-code --filename=scripts/verify-settings-help-browser.js.
async page=>{
  const sample=new URL('./sample.html',page.url()).href;
  const workspaceRoute='**/trial-workspace.js';
  const sheet=page.locator('#sheet'),font=sheet.locator('#preference-fontFamily');
  const toggle=sheet.getByRole('button',{name:/^(Show|Hide) explanations$/});
  const settings=()=>page.locator('[data-action=settings]:visible').first().click();
  const panel=name=>sheet.locator('.settings-section[data-panel="'+name+'"]>summary').click();
  const prefs=()=>page.evaluate(async()=>{
    const rows=await (await import('./native.js')).native('load');
    return rows.find(row=>row.kind==='settings'&&row.value.id==='preferences')?.value;
  });
  const check=(value,message)=>{if(!value)throw Error(message);};
  async function description(control){
    return control.evaluate(node=>(node.getAttribute('aria-describedby')||'').split(/\s+/)
      .map(id=>document.getElementById(id))
      .filter(help=>help&&help.getClientRects().length&&getComputedStyle(help).visibility!=='hidden')
      .map(help=>help.textContent.trim()).filter(Boolean).join(' '));
  }
  async function setHelp(enabled){
    if((await toggle.getAttribute('aria-pressed'))!==String(enabled))await toggle.click();
    check(await toggle.getAttribute('aria-pressed')===String(enabled),'Explanation toggle has the wrong state');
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
    check(await toggle.getAttribute('aria-pressed')==='false','Explanations should be collapsed initially');
    check(!await description(home),'Collapsed home explanation is still visible');
    await setHelp(true);
    check(/Journal/i.test(await description(home)),'Home workspace has no associated explanation');
    const homeSelect=sheet.locator('[name=home]'),initialHome=await homeSelect.inputValue();
    const color=sheet.locator('[name=calendarListColors]');
    const workspaceAware=await sheet.locator('[data-panel=planning] [data-task-settings]').count()>0;
    if(workspaceAware){
      await home.click();
      await sheet.locator('#settings-choices button[value=journal]').click();
      await panel('appearance');
      check(!await color.isVisible()&&!await description(color),'Journal workspace exposed task list-color help');
      await page.keyboard.press('Escape');
      await home.click();
      await sheet.locator('#settings-choices button[value="'+initialHome+'"]').click();
    }
    await panel('appearance');
    if(workspaceAware)check(await color.isVisible()&&await description(color),'Returning to Tasks + Journal lost list-color help');
    const fontHelp=await description(font);
    check(fontHelp&&await description(sheet.getByRole('checkbox',{name:'High contrast',exact:true})),'Appearance help is missing');
    const originalFont=await sheet.locator('[name=fontFamily]').inputValue();
    await font.click();
    const choices=sheet.locator('#settings-choices');
    check(await sheet.getByRole('heading',{name:'Font',exact:true}).isVisible(),'Picker heading disappeared');
    await sheet.getByRole('button',{name:'Back to Appearance',exact:true}).click();
    check(await sheet.locator('[name=fontFamily]').inputValue()===originalFont,'Picker Back changed the font');
    check(await font.evaluate(node=>node===document.activeElement),'Picker Back did not return focus to Font');
    await font.click();
    check((await description(choices)).includes(fontHelp),'The font choices lost their explanation');
    await setHelp(false);
    check(!await description(choices),'Hidden picker help remained visible');
    await setHelp(true);
    const newValue=await choices.locator('button[aria-pressed=false]').first().getAttribute('value');
    const choice=choices.locator('button[value="'+newValue+'"]');
    await choice.focus();await page.keyboard.press('Enter');
    check(await font.evaluate(node=>node===document.activeElement),'Selecting a font lost keyboard focus');
    check(await sheet.locator('[name=fontFamily]').inputValue()===newValue,'Font choice was lost');
    await page.keyboard.press('Escape');
    await panel('backups');
    check(await description(sheet.getByRole('button',{name:'Save protected backup',exact:true})),'Backup action has no explanation');
    check(await sheet.evaluate(node=>node.scrollWidth<=node.clientWidth),'Settings overflow horizontally at 320px');
    await page.keyboard.press('Escape');
    await panel('help');
    check(!await sheet.getByText('Settings guide',{exact:true}).count(),'The standalone settings reference is still in the Help menu');
    await sheet.getByRole('button',{name:'Browse feature guide'}).click();
    await page.locator('#feature-guide').getByRole('button',{name:'Close guide'}).click();
    await page.keyboard.press('Escape');
    check(await sheet.locator('[name=fontFamily]').inputValue()===newValue,'The guide lost the pending font');
    check(JSON.stringify(await prefs())===JSON.stringify(initial),'Reading help changed saved settings');
    await sheet.getByRole('button',{name:'Cancel',exact:true}).click();
    await sheet.waitFor({state:'hidden'});
    check(JSON.stringify(await prefs())===JSON.stringify(initial),'Cancel persisted the font preview');
    await settings();await panel('appearance');await font.click();
    await choices.locator('button[value="'+newValue+'"]').click();
    await sheet.getByRole('button',{name:'Save settings'}).click();
    await sheet.waitFor({state:'hidden'});
    check((await prefs()).fontFamily===newValue,'Explicit Save did not persist the chosen font');
    await settings();
    check(await toggle.getAttribute('aria-pressed')==='false','Fresh session unexpectedly expanded help');
    await sheet.getByRole('button',{name:'OneDrive sync',exact:true}).click();
    await sheet.getByRole('heading',{name:'OneDrive sync',exact:true}).waitFor();
    const cadence=sheet.getByRole('combobox',{name:'Sync on this device',exact:true});
    const files=sheet.getByRole('combobox',{name:'Files for a new workspace',exact:true});
    check(/15 seconds/i.test(await description(cadence)),'Missing always-visible sync cadence guidance');
    check(/UTF-8/i.test(await description(files)),'Missing always-visible attachment policy guidance');
    return 'Verified contextual Settings and OneDrive help, workspace filtering, font picker navigation, phone layout, Save and Cancel.';
  }finally{
    await page.unroute(workspaceRoute);
  }
}
