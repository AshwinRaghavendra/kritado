import {seedWorkspace} from './browser-bridge.js';
import assert from 'node:assert/strict';

function records({makeTask,makeJournal,dayKey,bookRecord}){
  const day=dayKey(),entry='j:reading',other='j:shelf';
  const list={id:'studio',name:'Studio',color:'plum',sort:'manual',sections:[{id:'ideas',name:'Ideas'},{id:'next',name:'Next'}]};
  return [
    {kind:'settings',value:{id:'preferences',welcomeSeen:true,journalPreviews:true,home:'both',palette:'blue',theme:'light'}},
    {kind:'list',value:list},
    {kind:'list',value:{id:'outside',name:'Garden',color:'ocean',sort:'manual',pinnedEntry:entry}},
    {kind:'journal',value:makeJournal(day,{id:entry,title:'A slower start',body:'Walk before breakfast. Leave room for the unexpected.'})},
    {kind:'journal',value:makeJournal(day,{id:other,title:'Book private',body:'Keep only in this book.',bookOnly:true})},
    {kind:'book',value:bookRecord({id:'b:0d47374d-401e-457b-bd56-379ce294e60a',name:'Field notes',entries:{[entry]:1,[other]:2}})},
    ...['Pick up the prints','Pack the camera','Find a frame','Check the light'].map((title,i)=>({kind:'task',value:makeTask(title,{id:'t'+i,listId:list.id,section:i===3?'next':'ideas',parentId:i===2?'t0':'',rank:i+1})}))
  ];
}

export default async page=>{
  await seedWorkspace(page,records);
  await page.goto(new URL('./sample.html',page.url()).href);
  const el=s=>page.locator(s);
  const tap=s=>el(s).click();
  const form='#list-note-form';
  const save=async(f=form)=>{
    await tap(f+' button[type=submit]');await el('#sheet').waitFor({state:'hidden'});
  };
  const label=action=>'[data-action=list-note-'+action+']';
  const note=action=>tap('#sheet '+label(action));
  const open=async action=>{await tap('#day-actions summary');await tap('#day-actions [data-action='+action+']');};
  const manage=async name=>{await tap(label('manage')+':visible');await note(name);};
  const list=id=>tap('#rail [data-action=scope][data-id='+id+']');
  const saved=()=>page.evaluate(async()=>(await import('./workspace.js')).data.list.get('studio'));
  const tint=()=>el('html').getAttribute('data-tint');
  await list('studio');
  assert.equal(await tint(),'plum');
  await open('list-edit');
  await tap('.color-choice:has([value=ocean])');
  assert.equal(await tint(),'ocean');
  await tap('#list-form [data-action=cancel]');
  await page.waitForFunction(()=>document.documentElement.dataset.tint==='plum');
  await open('list-edit');
  await el('[name=purpose]').fill('Make space for <ideas>.');
  await save('#list-form');
  assert.equal(await el('.list-purpose').innerText(),'Make space for <ideas>.');
  await manage('pin');
  assert.equal(await el('#pin-entries button').count(),1);
  const find=el('#note-find');
  await find.focus();
  await find.dispatchEvent('keydown',{key:'Enter',isComposing:true});
  assert.ok(await find.evaluate(field=>field.matches(':focus')));
  await find.press('Enter');
  assert.ok(await el('#pin-entries button').evaluate(button=>button.matches(':focus')));
  await note('choose');
  await el(form+' [name=brief]').check();await save();
  assert.match(await el('.pin-open').innerText(),/Field notes/);
  assert.match(await el('.pin-open').innerText(),/before breakfast/);
  const foldPin='[data-action=list-note-fold-pin]';
  await tap(foldPin);
  assert.match(await el('.pin-open').innerText(),/A slower start/);
  assert.equal(await el('.pin-excerpt').count(),0);
  await tap(foldPin);
  assert.match(await el('.pin-open').innerText(),/before breakfast/);
  await page.emulateMedia({reducedMotion:'reduce'});
  const contrast=await page.evaluate(async()=>{
    const {APP_PALETTES}=await import('./phase1.js'),{COLORS}=await import('./model.js');
    const root=document.documentElement,ctx=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
    const before={...root.dataset},tint=root.style.getPropertyValue('--list-tint');
    const lum=color=>{
      ctx.fillStyle=color;ctx.fillRect(0,0,1,1);
      const rgb=Array.from(ctx.getImageData(0,0,1,1).data).slice(0,3).map(c=>c/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4);
      return .05+.2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];
    };
    const failures=[];
    const style=selector=>getComputedStyle(document.querySelector(selector));
    for(const palette of Object.keys(APP_PALETTES))for(const theme of ['light','dark'])for(const color of Object.keys(COLORS)){
      Object.assign(root.dataset,{theme,palette});
      root.style.setProperty('--list-tint','var(--list-'+(color==='indigo'?'blue':color)+',var(--accent))');
      const pin=style('.list-pin').backgroundColor,workspace=style('#workspace').backgroundColor;
      for(const [element,bg] of [['.pin-source',pin],['.pin-excerpt',pin],['.list-purpose',workspace],['.task-body',workspace]]){
        const ratio=lum(style(element).color)/lum(bg);
        if(Math.max(ratio,1/ratio)<4.5)failures.push({palette,theme,color,element});
      }
    }
    Object.assign(root.dataset,before);root.style.setProperty('--list-tint',tint);
    return failures;
  });
  assert.deepEqual(contrast,[]);
  await page.emulateMedia({reducedMotion:'no-preference'});
  await tap('.pin-open');await tap('[data-action=journal-entry-menu]:visible');
  const impact=await el('.book-visibility').innerText();
  for(const label of ['Garden','Studio','Daily brief'])assert.ok(impact.includes(label));
  await tap('[data-action=journal-add-to-book]');
  assert.match(await el('#book-pin-impact').innerText(),/Daily brief/);
  await tap('#sheet .form-actions [data-action=close]');await tap('#journal-back');
  await manage('line');
  await el('#note-line').fill('Look for the light');
  await el(form+' [name=brief]').check();await save();
  await tap(label('fold'));
  assert(!await el('.note-line').isVisible());
  await tap(label('fold'));
  await manage('routine');
  await el('#routine-title').fill('Before leaving');
  await el('[name=steps]').fill('Camera\nKeys\nWater');await save();
  const step=el('.routine-step').first();
  await step.click();
  await el('.routine-step[aria-checked=true]').waitFor();
  assert.equal(await el('.list-routine progress').evaluate(p=>p.position),1/3);
  await tap(label('reset'));
  await el('.routine-step[aria-checked=true]').waitFor({state:'detached'});
  assert.equal(await el('.list-routine progress').evaluate(p=>p.position),0);
  await tap('#toast-undo');
  await el('.routine-step[aria-checked=true]').waitFor();
  await el('#toast-undo').waitFor({state:'hidden'});
  assert.deepEqual((await saved()).routines[0].steps.map(s=>s.done),[true,false,false]);
  await tap('#rail [data-action=workspace-today]');
  await tap('#today-attention [data-action=suggest-today]');
  assert.match(await el('.brief-note').innerText(),/Look for the light/);
  await tap(label('visit'));
  await el('.note-line').waitFor();
  await tap('#rail [data-action=workspace-today]');
  await tap('#today-attention [data-action=suggest-today]');
  await tap(label('skip'));
  await el('.brief-note').waitFor({state:'detached'});
  await tap('#sheet [data-action=close]');
  await list('studio');
  await tap('.list-pin '+label('pin'));await note('remove');
  await el('.pin-open').waitFor({state:'detached'});
  assert(!(await saved()).pinnedEntry);
  await list('outside');
  await el('.pin-open').waitFor();
  await tap('.pin-open');
  await el('[data-action=journal-edit]:visible').waitFor();
  await tap('[data-action=journal-entry-menu]:visible');
  await note('from-entry');
  await tap('#sheet '+label('destination')+'[data-id=studio]');
  await save();
  assert.equal((await saved()).pinnedEntry,'j:reading');
  await page.evaluate(async()=>{
    const {data}=await import('./workspace.js');
    data.settings.get('preferences').journalPreviews=false;
  });
  await list('outside');
  assert.equal(await el('.pin-open strong').innerText(),'A slower start');
  assert.match(await el('.pin-excerpt').innerText(),/before breakfast/);
  assert.doesNotMatch(await el('.pin-open').innerText(),/Field notes|Book private/);
  await tap('.pin-open');await tap('[data-action=journal-visibility-options]:visible');
  assert.match(await el('.book-visibility').innerText(),/Garden/);
  await tap('[data-action=journal-visibility]');await tap('#journal-back');
  await list('studio');await list('outside');assert(!await el('.pin-open').count());
  await manage('pin');
  assert.match(await el(form).innerText(),/Show in journal/);
  assert.doesNotMatch(await el(form).innerText(),/A slower start|before breakfast/);
  await tap('[data-action=journal-shelf]');
  await el('[data-book-action=open]:visible').filter({hasText:'Field notes'}).click();
  await tap('[data-book-action=chapter][data-id="j:reading"]:visible');
  await tap('[data-action=journal-entry-menu]:visible');await tap('[data-action=journal-visibility]');
  await el('#sheet').waitFor({state:'hidden'});
  await list('outside');await el('.pin-open').waitFor();
  await page.evaluate(async()=>{
    const entry=(await import('./workspace.js')).data.journal.get('j:reading');
    Object.assign(entry,{title:'',formatted:true,body:'\n**A headline**\nA paragraph after it.'});
  });
  await list('studio');
  assert.equal(await el('.pin-open strong').innerText(),'A headline');
  assert.equal(await el('.pin-excerpt').innerText(),'A paragraph after it.');
  await page.setViewportSize({width:320,height:650});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
};
