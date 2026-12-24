import {seedWorkspace} from './browser-bridge.js';
export default async page=>{
  const sample=new URL('./sample.html',page.url()).href;
  const guide=page.locator('#feature-guide');
  const topic=id=>guide.locator('[data-lesson="'+id+'"]');
  const back=guide.locator('#guide-back');
  const search=guide.getByRole('searchbox',{name:'Find a feature'});
  const browse=page.getByRole('button',{name:'Browse feature guide'});
  const sheet=page.locator('#sheet');
  const rows=()=>page.evaluate(async()=>(await import('./native.js')).native('load'));
  const check=(value,message)=>{if(!value)throw Error(message);};
  const testedLessons=new Set();
  await page.goto(sample+'#month');
  await page.locator('#calendar-switch').waitFor();
  await page.locator('#workspace-help').click();
  await topic('task-calendar').click();
  await back.click();
  await topic('task-calendar').waitFor();
  await page.keyboard.press('Escape');
  await guide.waitFor({state:'hidden'});
  await page.goto('about:blank');
  const restoreSample=await seedWorkspace(page);
  try{
    await page.setViewportSize({width:320,height:720});
    for(const home of ['tasks','journal','both']){
      await page.goto(sample);
      const select=page.locator('#welcome-flow [name=home]');
      await select.selectOption(home);
      check(await sheet.locator('[data-action=welcome-import]').isVisible()===(home!=='journal'),'Import shortcut ignores workspace choice');
      if(!await browse.isVisible())await sheet.getByText('Explore the guide',{exact:true}).click();
    await browse.click();
      await guide.waitFor({state:'visible'});
      for(const [group,available] of [['tasks',home!=='journal'],['journal',home!=='tasks'],['platform',true]]){
        const groupButton=guide.locator('[data-section="'+group+'"]');
        check(await groupButton.count()===Number(available),'Incorrect '+group+' visibility in '+home);
        if(!available)continue;
        await groupButton.click();
        const topics=await guide.locator('[data-lesson]').evaluateAll(nodes=>nodes.map(node=>node.dataset.lesson));
        for(const id of topics){
          if(testedLessons.has(id))continue;
          testedLessons.add(id);
          await topic(id).click();
          check(await guide.locator('ol li').count()>0,'Missing instructions for '+id);
          check(await guide.evaluate(node=>node.scrollWidth<=node.clientWidth),'Horizontal overflow in '+id);
          await back.click();
          check(await topic(id).evaluate(node=>node===document.activeElement),'Lost focus returning from '+id);
        }
        await back.click();
      }
      await search.fill('add section');
      check(await topic('task-sections').count()===Number(home!=='journal'),'List section help visibility');
      if(home!=='journal'){
        await topic('task-sections').click();
        check((await guide.innerText()).includes('Create section'),'Missing direct section instructions');
        await back.click();
      }
      await search.fill('kitchen herbs');
      check(await topic('journal-books').count()===Number(home!=='tasks'),'Book search visibility');
      if(home!=='tasks'){
        await topic('journal-books').click();
        await page.keyboard.press('Escape');
        check(await search.inputValue()==='kitchen herbs','Lost search on Back');
      }
      await search.fill('xxx-no-such-feature');
      check(await guide.getByText('No matching features.',{exact:false}).isVisible(),'No empty search feedback');
      await guide.getByRole('button',{name:'Close guide'}).click();
      check(await select.inputValue()===home&&await browse.evaluate(node=>node===document.activeElement),'Welcome selection or focus lost');
      check((await rows()).length===0,'Tutorial changed workspace records');
    }
    await sheet.locator('[data-action=welcome-import]').click();
    await sheet.locator('[data-action=ms-todo]').waitFor();
    await page.keyboard.press('Escape');
    const nav=page.locator('.mobile-nav button:visible');
    await nav.first().waitFor();
    for(const button of await nav.all()){
      const label=await button.locator('span').innerText();
      check(label.trim()&&await button.getAttribute('aria-hidden')!=='true','Missing navigation label');
      const rendered=await button.locator('svg use').evaluate(shape=>{
        const bounds=shape.getBBox();
        return bounds.width>0&&bounds.height>0;
      });
      check(rendered,'Missing navigation icon for '+label);
    }
    await page.setViewportSize({width:1000,height:820});
    await page.locator('[data-action=settings]:visible').first().click();
    await sheet.locator('[data-panel=help]>summary').click();
    const before=await rows();
    if(!await browse.isVisible())await sheet.getByText('Explore the guide',{exact:true}).click();
    await browse.click();
    await search.fill('reading order');
    await topic('journal-books').click();
    const systemBack=()=>page.evaluate(()=>dispatchEvent(new CustomEvent('kritado-native',{detail:{event:'systemBack'}})));
    await systemBack();
    check(await search.inputValue()==='reading order','System Back lost search');
    await systemBack();
    check(!await guide.isVisible()&&await browse.isVisible(),'System Back lost Settings');
    check(JSON.stringify(await rows())===JSON.stringify(before),'Reading settings tutorial changed data');
    return 'Passed first launch in all three workspaces, every browser lesson at 320px, search, focus, Back and Settings replay.';
  }finally{
    await restoreSample();
  }
}
