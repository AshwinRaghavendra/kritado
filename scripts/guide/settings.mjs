import {readFileSync} from 'node:fs';

export default async function({page,open,shot}){
  const button=name=>page.getByRole('button',{name,exact:true}).click();
  const action=name=>page.locator('[data-action="'+name+'"]:visible').first().click();
  const panel=name=>page.locator('[data-panel="'+name+'"] > summary').click();
  const preference=name=>page.locator('#preference-'+name).click();
  const settings=async(size,section)=>{
    await open(size);
    await action('settings');
    if(section)await panel(section);
  };

  await settings('desktop');
  await shot('settings');
  await preference('home');
  await shot('home');

  await settings('desktop','appearance');
  await page.locator('.palette-choice[data-palette="nakshatra"]').click();
  await preference('theme');
  await button('Dark');
  await shot('appearance');
  await preference('fontFamily');
  await shot('font');

  await settings('desktop','planning');
  await shot('planning');
  await preference('completionSound');
  await shot('sound');
  await settings('phone','planning');
  await preference('carry');
  await shot('unfinished');

  await settings('phone','reminders');
  await page.locator('input[name="private"]').check();
  await page.locator('input[name="quietStart"]').fill('22:00');
  await page.locator('input[name="quietEnd"]').fill('07:00');
  await page.getByRole('heading',{name:'Reminders'}).click();
  await shot('reminders');

  await settings('phone','journal');
  await page.locator('input[name="journalPreviews"]').check();
  await shot('previews');
  await settings('desktop');
  await action('activity');
  await shot('activity');
  await page.locator('.activity-linked').click();
  await shot('linked');

  await settings('phone','help');
  await shot('help');
  await action('welcome-open');
  await button('Create task');
  await shot('practice');
  await button('Browse feature guide');
  await page.locator('#guide-search').fill('template');
  await shot('guide');

  await open('desktop');
  await page.keyboard.press('n');
  await button('Templates');
  await page.locator('.template-categories summary').click();
  await shot('templates');
  await page.getByLabel('Options for Prepare for a meeting').click();
  await button('Customize Prepare for a meeting');
  await shot('customize');

  await settings('phone','backups');
  await page.locator('.notes-export > summary').click();
  await page.locator('.settings-choice-trigger:visible').filter({hasText:'File format'}).click();
  await shot('format');

  await settings('desktop','backups');
  async function sampleImport(){
    await button('Microsoft To Do');
    await button('Preview a sample import');
  }
  await sampleImport();
  await page.locator('#ms-todo-lists summary').click();
  await page.locator('#ms-todo-lists li').first().waitFor();
  await shot('review');
  await button('Import selected lists');
  await action('settings');
  await panel('backups');
  await sampleImport();
  await page.locator('#ms-todo-apply:disabled').waitFor();
  await shot('duplicate');

  // Preview Android layouts using the generated trial's in-memory bridge.
  // Feed the trial's own readable backup to the preview. No device, accounts,
  // system picker, permissions, cloud transfers or restore writes are involved.
  const sample=readFileSync(new URL('../../.build/trial/native.js',import.meta.url),'utf8');
  const preview=sample.replace('isAndroid=false','isAndroid=true').replace('switch(command){',`
    if(command==='pick'&&data.purpose==='backup'){
      const {writeBackup}=await import('./model.js');
      const {base64Bytes}=await import('./backup.js');
      const bytes=new TextEncoder().encode(writeBackup([...store.values()]));
      return {name:'sample-kritado-2026-12-18.json',content:base64Bytes(bytes)};
    }
    switch(command){`);
  await page.route('**/native.js',route=>route.fulfill({contentType:'text/javascript',body:preview}));
  await settings('phone','widgets');
  await shot('widgets');
  await settings('phone');
  await action('sync-open');
  await page.locator('#onedrive-cadence').waitFor();
  await shot('sync');
  await settings('desktop','backups');
  await shot('backups');
  await button('Save protected backup');
  await shot('protect');
  await settings('desktop','backups');
  await button('Restore backup');
  await page.getByText('Replace entire workspace',{exact:true}).click();
  await shot('restore');
  await button('Recover one item');
  await page.locator('#recover-query').fill('balcony');
  await page.locator('#recover-results button').filter({hasText:'A plan for the balcony'}).click();
  await shot('recover');
}
