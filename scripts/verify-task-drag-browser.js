import assert from 'node:assert/strict';

export default async page=>{
  const fixture=`import {makeTask} from './model.js';
    export function trialRecords(){
      const sections=[{id:'moving',name:'In progress'},{id:'later',name:'Later'},{id:'empty',name:'Ideas'}];
      const list=(id,sort)=>({kind:'list',value:{id,name:id,sort,sections}});
      let created=0;
      const task=(id,fields={})=>({kind:'task',value:makeTask(id,{id,listId:'Manual',section:'moving',created:++created,...fields})});
      return [list('Manual','manual'),list('Automatic','title'),
        task('parent',{title:'Prepare the workshop',steps:[{text:'Find materials',done:false}],priority:true}),
        task('child',{parentId:'parent',section:'later'}),task('next'),task('last'),task('later',{section:'later'}),
        task('z',{listId:'Automatic'}),task('a',{listId:'Automatic'}),task('b',{listId:'Automatic'}),
        ...Array.from({length:60},(_,i)=>task('backlog'+i,{listId:'Automatic',section:'later'}))];
    }`;
  await page.route('**/trial-workspace.js',r=>r.fulfill({contentType:'text/javascript',body:fixture}));
  await page.goto(new URL('./sample.html',page.url()).href);
  const el=s=>page.locator(s);
  const list=id=>el('#rail [data-action=scope][data-id='+id+']').click();
  const title=id=>el('#agenda .task-body[data-id='+id+']');
  const group=id=>el('[data-task-section="'+id+'"]');
  const order=()=>group('moving').locator('[data-move-task]').evaluateAll(rows=>rows.map(row=>row.dataset.moveTask));
  const saved=(id,kind='task')=>page.evaluate(async({kind,id})=>(await import('./workspace.js')).data[kind].get(id),{id,kind});
  const undo=async()=>{
    await el('#toast-undo').click();
    await el('#toast-text').getByText('Move undone',{exact:true}).waitFor();
  };
  const point=async(locator,ratio=.5)=>{
    const {x,y,width,height}=await locator.boundingBox();
    return {x:x+width/2,y:y+height*ratio};
  };
  const lift=async id=>{
    const {x,y}=await point(title(id));
    await page.mouse.move(x,y);
    await page.mouse.down();
    await el('.task-lift').waitFor();
    assert(await el('[data-move-task='+id+'].task-placeholder').isVisible());
  };
  const drag=async(id,target,ratio=.5,cancel=false)=>{
    await lift(id);
    const {x,y}=await point(target,ratio);
    await page.mouse.move(x,y,{steps:4});
    await el('.task-insertion').waitFor();
    if(cancel)await page.keyboard.press('Escape');
    await page.mouse.up();
    await el('.task-lift').waitFor({state:'detached'});
    assert(!await el('#sheet').isVisible());
  };
  await page.setViewportSize({width:1100,height:950});
  await list('Manual');
  const toggle=el('#agenda [data-action=expand-steps][data-id=parent]');
  assert.match(await toggle.innerText(),/0\/2 steps and subtasks/);
  assert(await toggle.locator('.icon-chevron-down').isVisible());
  await toggle.press('Enter');
  assert.equal(await toggle.getAttribute('aria-expanded'),'true');
  assert(await title('child').isVisible());
  assert(!await el('#sheet').isVisible());
  await title('parent').click();
  assert(await el('#task-form').isVisible());
  await el('#sheet [data-action=close]').click();
  assert(await title('child').isVisible());
  await drag('parent',title('last'),.8,true);
  assert.deepEqual(await order(),['parent','next','last']);
  assert.equal((await saved('parent')).rank,0);
  await drag('parent',title('last'),.8);
  assert.deepEqual(await order(),['next','last','parent']);
  await undo();
  assert(!await group('').isVisible());
  await drag('last',group(''));
  assert.equal((await saved('last')).section,'');
  await undo();
  await drag('parent',title('later'),.2);
  assert.deepEqual(await group('later').locator('[data-move-task]').evaluateAll(rows=>rows.map(row=>row.dataset.moveTask)),['parent','later']);
  await undo();
  await drag('parent',group('empty').locator('.group-empty'));
  assert.equal((await saved('parent')).section,'empty');
  assert(await group('empty').locator('[data-id=child].task-body').isVisible());
  const child=await saved('child');
  assert.equal(child.parentId,'parent');
  assert.equal(child.section,'later');
  assert.equal(child.rank,0);
  await undo();
  assert.equal((await saved('parent')).section,'moving');
  await el('[data-order=last] summary').press('Enter');
  await el('[data-id=last][data-action=order-section]').press('Enter');
  await el('[data-action=order-to][data-section=""]').press('Enter');
  assert.equal((await saved('last')).section,'');
  await undo();

  await list('Automatic');
  await drag('a',group('later').locator('.group-head'));
  assert.equal((await saved('a')).section,'later');
  assert.equal((await saved('Automatic','list')).sort,'title');
  await undo();
  page.once('dialog',d=>d.dismiss());
  await drag('z',title('a'),.2);
  assert.deepEqual(await order(),['a','b','z']);
  assert.equal((await saved('Automatic','list')).sort,'title');
  page.once('dialog',d=>d.accept());
  await drag('z',title('a'),.2);
  assert.deepEqual(await order(),['z','a','b']);
  assert.equal((await saved('Automatic','list')).sort,'manual');
  await undo();
  assert.equal((await saved('Automatic','list')).sort,'title');
  assert.deepEqual(await order(),['a','b','z']);
  await lift('a');
  await page.mouse.move(660,938,{steps:3});
  await page.waitForFunction(()=>scrollY>45);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  assert.equal((await saved('a')).section,'moving');
  await page.evaluate(()=>scrollTo(0,0));

  // A quick swipe on a title must still scroll, without opening or moving it.
  const touch=await page.context().newCDPSession(page);
  await touch.send('Emulation.setTouchEmulationEnabled',{enabled:true});
  const send=(type,point)=>touch.send('Input.dispatchTouchEvent',{type,touchPoints:point?[point]:[]});
  const start=await point(title('z'));
  await send('touchStart',start);
  await send('touchMove',{...start,y:start.y-110});
  await send('touchMove',{...start,y:start.y-180});
  await send('touchEnd');
  await page.waitForFunction(()=>scrollY>30);
  assert(!await el('#sheet').isVisible());
  assert.deepEqual(await order(),['a','b','z']);

  // Finish the touch fling before switching input devices. Otherwise Edge
  // can consume the first sidebar click to stop momentum scrolling.
  await page.evaluate(()=>new Promise(resolve=>{
    let last=scrollY,stable=0;
    function check(){
      stable=scrollY===last?stable+1:0;last=scrollY;
      if(stable>=4)resolve();else requestAnimationFrame(check);
    }
    requestAnimationFrame(check);
  }));
  await list('Manual');
  await title('parent').waitFor();
  await page.setViewportSize({width:320,height:850});
  // The phone breakpoint replaces task rows. Wait for Quick Add to move
  // into the phone dock before measuring the new controls or touching them.
  await el('#mobile-inline #inline-title').waitFor({state:'attached'});
  await page.evaluate(()=>document.fonts.ready);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  const controls=[el('#agenda [data-action=complete][data-id=parent]'),title('parent'),toggle];
  for(const control of controls){
    const box=await control.boundingBox();
    assert(box&&box.width>=44&&box.height>=44,control+' needs a 44 by 44 touch target');
  }
  // Use Chromium's touch input path for the hold and the OS cancellation.
  await send('touchStart',await point(title('last')));
  await el('.task-lift').waitFor();
  await send('touchMove',await point(title('next'),.1));
  await el('.task-insertion').waitFor();
  await send('touchEnd');
  await el('#toast-undo').waitFor();
  assert.deepEqual(await order(),['parent','last','next']);
  assert(!await el('#sheet').isVisible());
  await undo();
  await send('touchStart',await point(title('next')));
  await el('.task-lift').waitFor();
  await send('touchCancel');
  await el('.task-lift').waitFor({state:'detached'});
  assert.deepEqual(await order(),['parent','next','last']);
};
