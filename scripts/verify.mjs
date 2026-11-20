import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

const platform=process.argv[2];
const port=platform==='windows'?9323:platform==='android'?9324:0;
if(!port)throw new Error('Specify windows or android. Connect only to an isolated debug build.');
const persistOnly=process.argv.includes('--persistence');
const marker='Smoke test grocery list';
const url='http://127.0.0.1:'+port+'/json/list';
let target;
for(let i=0;i<30;i++){
  try{target=(await(await fetch(url)).json()).find(t=>t.url==='https://daybook.local/index.html');if(target)break;}catch{}
  await delay(400);
}
if(!target)throw new Error('The Kritado webview is not reachable on port '+port);
const ws=new WebSocket(target.webSocketDebuggerUrl.replace('localhost','127.0.0.1'));
await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true});});
let count=0;
const pending=new Map();
const exceptions=[];
ws.addEventListener('message',event=>{
  const msg=JSON.parse(event.data);
  if(msg.method==='Runtime.exceptionThrown')exceptions.push(msg.params.exceptionDetails);
  if(!msg.id||!pending.has(msg.id))return;
  const {resolve,reject,timeout}=pending.get(msg.id);clearTimeout(timeout);
  pending.delete(msg.id);
  if(msg.error)reject(new Error(msg.error.message));else resolve(msg.result);
});
function send(method,params={}){
  return new Promise((resolve,reject)=>{
    const id=++count, timeout=setTimeout(()=>{pending.delete(id);reject(new Error(method+' timed out'));},30000);
    pending.set(id,{resolve,reject,timeout});ws.send(JSON.stringify({id,method,params}));
  });
}
function evaluate(fn,...args){
  return send('Runtime.evaluate',{expression:'('+fn.toString()+')('+args.map(a=>JSON.stringify(a)).join(',')+')',awaitPromise:true,returnByValue:true}).then(result=>{
    if(result.exceptionDetails)throw new Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text);
    return result.result.value;
  });
}
async function waitFor(selector){
  for(let i=0;i<40;i++){
    if(await evaluate(s=>!!document.querySelector(s),selector))return;
    await delay(120);
  }
  throw new Error('Missing element '+selector+' · '+await evaluate(()=>document.querySelector('#agenda')?.innerText));
}
const click=selector=>evaluate(s=>{const el=document.querySelector(s);if(!el)throw Error('Missing '+s);el.click();},selector);
const fill=(selector,value)=>evaluate((s,v)=>{const el=document.querySelector(s);if(!el)throw Error('Missing '+s);el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}));},selector,value);
const text=selector=>evaluate(s=>document.querySelector(s)?.innerText||'',selector);
const call=(command,data={})=>evaluate(async(c,d)=>(await import('/native.js')).native(c,d),command,data);
const submit=async id=>{await evaluate(id=>document.getElementById(id).requestSubmit(),id);await waitFor('#sheet:not([open])');};
const screenshot=async name=>{
  const png=await send('Page.captureScreenshot',{format:'png'});
  await writeFile('.build/'+platform+'-'+name+'.png',Buffer.from(png.data,'base64'));
};

try{
  await send('Runtime.enable');
  await waitFor('.date-cell');
  if(process.argv.includes('--appearance150')){
    const dataset=()=>evaluate(()=>({
      palette:document.documentElement.dataset.palette,
      theme:document.documentElement.dataset.theme,
      text:document.documentElement.dataset.text
    }));
    const prefs=async()=>(await call('load')).find(row=>row.kind==='settings')?.value||{};
    const change=(selector,value)=>evaluate((s,v)=>{
      const input=document.querySelector(s);input.value=v;input.dispatchEvent(new Event('change',{bubbles:true}));
    },selector,value);
    const choose=key=>click('#settings-form input[name=palette][value='+key+']');
    const settings=()=>click('[data-action=settings]');
    const close=async()=>{
      await click('#sheet [data-action=close]');
      await waitFor('#sheet:not([open])');
    };
    const initial=await dataset(), storedInitial=await prefs();
    await settings();await choose('clay');await change('#settings-form [name=theme]','dark');
    assert.equal((await dataset()).palette,'clay');
    assert.equal((await dataset()).theme,'dark');
    assert.equal((await prefs()).palette,storedInitial.palette);
    await close();
    assert.deepEqual(await dataset(),initial);

    await settings();await choose('pine');await change('#settings-form [name=theme]','light');
    if(await evaluate(()=>!document.querySelector('[name=calendarListColors]').checked))await click('[name=calendarListColors]');
    await submit('settings-form');
    assert.equal((await prefs()).palette,'pine');
    await send('Page.reload');
    await waitFor('#inline-title');
    assert.equal((await dataset()).palette,'pine');
    assert.equal((await dataset()).theme,'light');
    await settings();
    await evaluate(()=>document.querySelector('#settings-form input[name=palette]:checked').focus());
    await send('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
    await send('Input.dispatchKeyEvent',{type:'keyUp',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
    assert.equal((await dataset()).palette,'clay');
    await close();
    assert.equal((await dataset()).palette,'pine');
    const restored=await evaluate(async(pref)=>{
      const {readBackup}=await import('/model.js');
      const restore=value=>readBackup(JSON.stringify({format:'daybook',version:1,records:[{kind:'settings',value:{id:'preferences',...value}}]}))[0].value;
      return [restore(pref).palette,restore({palette:'unknown'}).palette,restore({}).calendarListColors,restore({calendarListColors:false}).calendarListColors];
    },await prefs());
    assert.deepEqual(restored,['pine','indigo',true,false]);

    const contrast=await evaluate(async()=>{
      const theme=document.documentElement;
      const previous={...theme.dataset};
      const luminance=hex=>{
        const digits=hex.slice(1);
        const channels=digits.length===3?[...digits].map(digit=>digit+digit):digits.match(/../g);
        const values=channels.map(value=>parseInt(value,16)/255)
          .map(value=>value<=.04045?value/12.92:((value+.055)/1.055)**2.4);
        return .2126*values[0]+.7152*values[1]+.0722*values[2];
      };
      const {APP_PALETTES}=await import('/phase1.js'), failures=[];
      for(const palette of Object.keys(APP_PALETTES)){
        for(const mode of ['light','dark']){
          theme.dataset.palette=palette;theme.dataset.theme=mode;theme.dataset.contrast='normal';
          const css=getComputedStyle(theme);
          for(const [ink,background] of [
            ['ink','bg'],['muted','bg'],['muted','surface'],['ink','rail'],['accent','bg'],
            ['accent','selected'],['on-accent','accent'],['danger','danger-bg']
          ]){
            const colors=[ink,background].map(key=>luminance(css.getPropertyValue('--'+key).trim())).sort((a,b)=>b-a);
            const ratio=(colors[0]+.05)/(colors[1]+.05);
            if(!(ratio>=4.5))failures.push({palette,mode,ink,background,ratio});
          }
        }
      }
      Object.assign(theme.dataset,previous);
      return failures;
    });
    assert.deepEqual(contrast,[]);

    await click('[data-action=list-new]');
    const name='Release prep';
    const previousLists=new Set((await call('load')).filter(row=>row.kind==='list').map(row=>row.value.id));
    await fill('#list-name',name);
    await click('#list-form [name=color][value=brick]');
    await submit('list-form');
    const list=(await call('load')).find(row=>row.kind==='list'&&row.value.name===name&&!previousLists.has(row.value.id)).value;
    assert.equal(list.color,'brick');
    const today=await evaluate(async(listId)=>{
      const m=await import('/model.js'), {native}=await import('/native.js');
      const planned=m.dayKey();
      const fixtures=[
        m.makeTask('Review printed checklist',{listId,planned,due:planned,duration:20,priority:true}),
        m.makeTask('Pack the beta build',{listId,planned,duration:45}),
        m.makeTask('Record the release notes',{listId,planned,completed:Date.now()})
      ];
      await native('commit',{drop:[],upsert:fixtures.map(value=>({kind:'task',value}))});
      dispatchEvent(new CustomEvent('daybook-native',{detail:{event:'workspaceChanged'}}));
      return planned;
    },list.id);
    await click('[data-action=mode][data-id=week]');
    const day='.date-cell[data-id="'+today+'"]';
    await waitFor(day+' .marker.plan.brick');
    assert.equal(await text('.agenda-completion span'),'1 of 3 done');
    assert(await evaluate(s=>document.querySelector(s).getAttribute('aria-label').includes('1 due'),day));
    await evaluate(()=>document.querySelector('#toast').hidden=true);
    await screenshot('appearance-week');
    await settings();
    await click('[name=calendarListColors]');
    await submit('settings-form');
    assert.equal((await prefs()).calendarListColors,false);
    assert(await evaluate(s=>!document.querySelector(s+' .marker.plan.brick')&&!!document.querySelector(s+' .marker.plan'),day));
    await evaluate(()=>dispatchEvent(new CustomEvent('daybook-native',{detail:{event:'today'}})));
    await settings();await choose('plum');await change('#settings-form [name=theme]','dark');
    await screenshot('appearance-settings');
    if(await evaluate(()=>!document.querySelector('[name=largeText]').checked))await click('#settings-form [name=largeText]');
    await send('Emulation.setDeviceMetricsOverride',{width:320,height:690,deviceScaleFactor:1,mobile:true});
    try{
      assert(await evaluate(()=>{
        const sheet=document.querySelector('#sheet'), panel=document.querySelector('#sheet-content');
        return document.documentElement.dataset.text==='large'&&
          sheet.getBoundingClientRect().width<=window.innerWidth&&panel.scrollWidth<=panel.clientWidth+1;
      }));
    }finally{await send('Emulation.clearDeviceMetricsOverride');}
    await close();
    assert.deepEqual(await dataset(),{palette:'pine',theme:'light',text:initial.text});
    await click('[data-action=open-calendar]');
    await waitFor('.month-grid');
    const typography=await evaluate(async()=>{
      await document.fonts.ready;
      const family=getComputedStyle(document.body).fontFamily;
      const heading=getComputedStyle(document.querySelector('#calendar-heading h1'));
      return {family,headingFamily:heading.fontFamily,headingWeight:heading.fontWeight,
        loaded:[...document.fonts].filter(face=>face.status==='loaded').map(face=>face.family)};
    });
    assert.match(typography.family,/Atkinson Hyperlegible Next/);
    assert.equal(typography.headingFamily,typography.family);
    assert.equal(typography.headingWeight,'700');
    assert.equal(typography.loaded.length,1);
    assert.match(typography.loaded[0],/Atkinson Hyperlegible Next/);
    await send('Emulation.setDeviceMetricsOverride',{width:320,height:690,deviceScaleFactor:1,mobile:true});
    try{
      assert(await evaluate(()=>{
        const textSize=document.documentElement.dataset.text;
        document.documentElement.dataset.text='large';
        const heading=document.querySelector('#calendar-heading'), title=heading.querySelector('h1'), tools=heading.querySelector('.calendar-tools');
        const titleBox=title.getBoundingClientRect(), toolsBox=tools.getBoundingClientRect();
        document.documentElement.dataset.text=textSize;
        return titleBox.right<=window.innerWidth&&toolsBox.right<=window.innerWidth&&
          (titleBox.bottom<=toolsBox.top||titleBox.right<=toolsBox.left);
      }));
    }finally{await send('Emulation.clearDeviceMetricsOverride');}
    await screenshot('month-typography');
    assert.equal(exceptions.length,0,exceptions.map(e=>e.exception?.description||e.text).join('\n'));
    console.log(platform+': appearance preview and cancel, persistence, backup, five palette contrast pairs, list swatches, and 320px settings passed.');
  }else if(process.argv.includes('--followup140')){
    const model=await evaluate(async()=>{
      const m=await import('/model.js'), h=await import('/handoff.js');
      const original=m.makeTask('Monthly bill',{id:'month-end',repeat:'monthly',planned:'2027-01-30',due:'2027-01-31',
        reminder:'2027-01-30T12:00',extraReminders:['2027-01-31T08:00'],habit:true});
      const moved=m.moveOccurrence(original,'2027-02-03','this',true,'2027-01-31');
      const plan=m.moveOccurrence(original,'2027-02-09','plan',false,'2027-01-31');
      const series=m.moveOccurrence(moved,'2027-02-05','series',false,'2027-02-03');
      const restored=m.readBackup(JSON.stringify({format:'daybook',version:1,records:[{kind:'task',value:moved}]}))[0].value;
      let collision=false, malformed=false;
      try{m.moveOccurrence(original,'2027-02-28','this',false,'2027-01-31');}catch{collision=true;}
      try{h.readCalendarFile('BEGIN:VCALENDAR\nBEGIN:VEVENT\nEND:VCALENDAR');}catch{malformed=true;}
      const imported=h.readCalendarFile([
        'BEGIN:VCALENDAR','VERSION:2.0','BEGIN:VEVENT','UID:meeting-id','SUMMARY:Review\\, plan',
        'DESCRIPTION:Before\\nAfter','DTSTART:20270111T090000','DTEND:20270111T094500',
        'RRULE:FREQ=WEEKLY;COUNT=3;BYDAY=MO','BEGIN:VALARM','ACTION:DISPLAY','TRIGGER:-PT15M','END:VALARM','END:VEVENT',
        'BEGIN:VTODO','UID:todo-id','SUMMARY:File the papers','DUE;VALUE=DATE:20270131','END:VTODO',
        'BEGIN:VEVENT','UID:unmappable','SUMMARY:Month end','DTSTART;VALUE=DATE:20270131','RRULE:FREQ=MONTHLY','END:VEVENT',
        'BEGIN:VEVENT','UID:time-zone','SUMMARY:Meeting','DTSTART;TZID=America/New_York:20270111T090000','END:VEVENT',
        'BEGIN:VEVENT','UID:invalid','SUMMARY:Broken date','DTSTART:20270230T090000','END:VEVENT','END:VCALENDAR'
      ].join('\r\n'));
      const utc=h.readCalendarFile('BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:time-zone\nSUMMARY:Meeting\nDTSTART:20270111T140000Z\nEND:VEVENT\nEND:VCALENDAR').records[0].task;
      return {moved,plan,next:m.nextOccurrence(restored,'2027-02-03'),series:m.nextOccurrence(series,'2027-02-05'),
        collision,malformed,imported,utc,unsafe:h.httpsLink('https://user:password@example.test')===null};
    });
    assert.equal(model.moved.due,'2027-02-03');
    assert.deepEqual(model.moved.extraReminders,['2027-02-03T08:00']);
    assert.equal(model.plan.due,'2027-01-31');
    assert.equal(model.plan.reminder,'2027-01-30T12:00');
    assert.equal(model.next.due,'2027-02-28');
    assert.equal(model.next.reminder,'2027-02-27T12:00');
    assert(model.next.habit&&model.next.occurrenceSchedule===null);
    assert.equal(model.series.due,'2027-03-05');
    assert(model.collision&&model.malformed&&model.unsafe);
    assert.equal(model.imported.skipped,1);
    assert.equal(model.imported.records[0].task.title,'Review, plan');
    assert.equal(model.imported.records[0].task.duration,45);
    assert.equal(model.imported.records[0].task.reminder,'2027-01-11T08:45');
    assert.deepEqual(model.imported.records[0].task.repeatDays,[1]);
    assert.equal(model.imported.records[1].task.due,'2027-01-31');
    assert(model.imported.records[2].unsupported&&!model.imported.records[2].task.repeat);
    assert.equal(model.imported.records[3].task.planned,model.utc.planned);
    assert.equal(model.imported.records[3].task.plannedTime,model.utc.plannedTime);

    await evaluate(()=>dispatchEvent(new CustomEvent('daybook-native',{detail:{event:'today'}})));
    const putMinutes=label=>{
      const found=label.match(/(?:(\d+)h)?\s*(?:(\d+)m)? estimated/);
      return found?Number(found[1]||0)*60+Number(found[2]||0):0;
    };
    const originalMinutes=putMinutes(await text('.agenda-estimate'));
    const prefix='follow-'+Date.now(), alpha=prefix+'-alpha', beta=prefix+'-beta', list=prefix+'-list';
    const dates=await evaluate(async(prefix,alpha,beta,list)=>{
      const m=await import('/model.js'), p=await import('/phase1.js'), {native}=await import('/native.js');
      const today=m.dayKey(), next=m.shiftDay(today,1), due=m.shiftDay(today,8);
      await native('commit',{drop:[],upsert:[
        {kind:'list',value:{id:list,name:'Field work '+prefix,color:'pine',...p.listDetails({})}},
        {kind:'task',value:m.makeTask('Alpha '+prefix,{id:alpha,listId:list,planned:today,due:today,duration:20,steps:[{text:'One step',done:false}]})},
        {kind:'task',value:m.makeTask('Beta '+prefix,{id:beta,listId:list,planned:today,due,duration:45,created:Date.now()+2})}
      ]});
      dispatchEvent(new CustomEvent('daybook-native',{detail:{event:'workspaceChanged'}}));
      return {today,next,due};
    },prefix,alpha,beta,list);
    const get=async id=>(await call('load')).find(r=>r.value.id===id)?.value;
    const check=async fn=>{
      for(let i=0;i<35;i++){if(await fn())return;await delay(100);}
      throw new Error('Timed out waiting for '+fn);
    };
    const action=(name,id)=>'[data-action="'+name+'"][data-id="'+id+'"]';
    await evaluate(()=>dispatchEvent(new CustomEvent('daybook-native',{detail:{event:'today'}})));
    await waitFor(action('plan-task',beta));
    const group='[data-action="group-today"]';
    if(await evaluate(s=>document.querySelector(s).getAttribute('aria-pressed')==='false',group))await click(group);
    await check(async()=>await evaluate(s=>document.querySelector(s).getAttribute('aria-pressed')==='true',group));
    assert.equal(await evaluate(id=>document.querySelectorAll('[data-plan-row="'+id+'"]').length,alpha),1);
    assert.equal(putMinutes(await text('.agenda-estimate')),originalMinutes+65);
    assert.match(await evaluate(id=>document.querySelector('[data-plan-row="'+id+'"]').closest('.agenda-group').querySelector('h3').innerText,alpha),/Field work/);
    await click(action('plan-task',beta));
    await click(action('plan-up',beta));
    await check(async()=>(await get(beta)).agendaRank===1);
    await click('[data-action=close]');
    await click(action('expand-steps',alpha));
    await click(action('toggle-step',alpha+':0'));
    await check(async()=>(await get(alpha)).steps[0].done);
    await click('[data-action=undo]');
    await check(async()=>!(await get(alpha)).steps[0].done);
    await click(action('plan-task',beta));
    await fill('#plan-form [name=day]',dates.next);
    await submit('plan-form');
    assert.equal((await get(beta)).planned,dates.next);
    assert.equal((await get(beta)).due,dates.due);
    await click('[data-action=undo]');
    await check(async()=>(await get(beta)).planned===dates.today);
    await click(action('task',beta));
    await fill('#task-form [name=planned]','');
    await fill('#task-form [name=due]','');
    await fill('#task-form [name=duration]','35');
    await submit('task-form');
    assert.equal((await get(beta)).duration,35);
    assert.equal((await get(beta)).planned,'');
    await evaluate(()=>dispatchEvent(new CustomEvent('daybook-native',{detail:{event:'quickAdd'}})));
    await click('[data-action=capture-link]');
    await fill('#link-form [name=url]','https://example.test/reference?section=4');
    await fill('#link-form [name=title]','Reference '+prefix);
    await submit('link-form');
    assert((await call('load')).some(r=>r.value.title==='Reference '+prefix&&r.value.notes==='https://example.test/reference?section=4'));
    await screenshot('phase1-followup-today');
    assert.equal(exceptions.length,0,exceptions.map(e=>e.exception?.description||e.text).join('\n'));
    console.log(platform+': list grouping, planning order, moves and Undo, inline steps, independent estimates, link capture, recurrence and calendar parser cases passed.');
  }else if(process.argv.includes('--handoffs130')){
    const token='handoff-'+Date.now(), listId=token+'-list';
    const model=await evaluate(async token=>{
      const m=await import('/model.js'),h=await import('/handoff.js'), date=m.dayKey(), later=m.shiftDay(date,2);
      const t=m.makeTask('Test, event; 🚀',{id:token,planned:date,plannedTime:'15:30',duration:45,
        due:later,reminder:date+'T09:15',extraReminders:[later+'T16:00'],notes:'first\nBEGIN:VEVENT\n'+ '🚀'.repeat(90)});
      const details=h.eventDetails(t,{title:t.title,date,time:'15:30',length:45,notes:true,alert:'15'});
      const ics=h.calendarFile(details,Date.UTC(2026,0,1));
      const allDay=h.calendarFile(h.eventDetails(t,{title:t.title,date,allDay:true}));
      return {date,later,choices:h.calendarChoices(t),duration:details.end-details.start,
        allDayStart:allDay.includes('DTSTART;VALUE=DATE:'+date.replaceAll('-','')),
        allDayEnd:allDay.includes('DTEND;VALUE=DATE:'+m.shiftDay(date,1).replaceAll('-','')),
        notesAbsent:!allDay.includes('DESCRIPTION:'),
        alarm:ics.includes('TRIGGER:-PT15M'),escaped:ics.includes('SUMMARY:Test\\, event\\;')&&ics.includes('first\\nBEGIN:VEVENT'),
        uid:ics.includes('UID:'+token+'@daybook.local'),
        folded:ics.split('\r\n').some(l=>l.startsWith(' '))&&ics.split('\r\n').every(l=>new TextEncoder().encode(l).length<=75),
        singleEvent:(ics.match(/^BEGIN:VEVENT$/gm)||[]).length===1};
    },token);
    assert.equal(model.duration,45*60000);
    assert.deepEqual(model.choices.map(c=>c.key),['plan','due','reminder','reminder-1','custom']);
    assert(model.allDayStart&&model.allDayEnd&&model.notesAbsent&&model.alarm&&model.escaped&&model.uid&&model.folded&&model.singleEvent);
    const waitUntil=async(fn)=>{for(let i=0;i<45;i++){const result=await fn();if(result)return result;await delay(100);}throw Error('Expected state did not arrive.');};
    await delay(200);
    await evaluate(async (token,listId,model)=>{
      const m=await import('/model.js'),n=await import('/native.js');
      await n.native('commit',{upsert:[{kind:'list',value:{id:listId,name:'Print '+token,color:'pine'}},
        {kind:'task',value:m.makeTask('Calendar sample '+token,{id:token,listId,planned:model.date,plannedTime:'15:30',duration:45,
          due:model.later,reminder:model.date+'T09:15',notes:'Hidden notes '+token})},
        {kind:'task',value:m.makeTask('Checklist <literal> '+token,{id:token+'-second',listId,planned:model.date,due:model.date})}],drop:[]});
      window.old130=true;location.reload();
    },token,listId,model);
    await waitUntil(()=>evaluate(()=>!window.old130&&Boolean(document.querySelector('.date-cell'))));
    await evaluate(id=>dispatchEvent(new CustomEvent('daybook-native',{detail:{event:'showTask',id}})),token);
    await waitFor('#task-form');
    await click('[data-action=calendar-handoff]');
    await waitFor('#event-form');
    const preset=await evaluate(()=>{const a=new FormData(document.querySelector('#event-form'));return [a.get('date'),a.get('time'),a.get('eventDuration'),a.has('notes')];});
    assert.deepEqual(preset,[model.date,'15:30','45',false]);
    const due=await evaluate(()=>{
      const select=document.querySelector('#event-form [name=preset]');select.value='due';select.dispatchEvent(new Event('change',{bubbles:true}));
      const a=new FormData(document.querySelector('#event-form'));return [a.get('date'),a.has('allDay'),a.has('time')];
    });
    assert.deepEqual(due,[model.later,true,false]);
    const reminder=await evaluate(()=>{
      const select=document.querySelector('#event-form [name=preset]');select.value='reminder';select.dispatchEvent(new Event('change',{bubbles:true}));
      const a=new FormData(document.querySelector('#event-form'));return [a.get('time'),a.get('alert')];
    });
    assert.deepEqual(reminder,['09:15','0']);
    assert.equal(await evaluate(()=>[...document.querySelectorAll('#event-form button')].some(b=>b.value==='calendar')),platform==='android');
    if(process.argv.includes('--calendar-ui')){
      await click('#event-form button[value='+ (platform==='android'?'calendar':'file') +']');
      await delay(500);
    }else{
      await click('#sheet [data-action=close]');
      await click('[data-action=scope][data-id="'+listId+'"]');
      await click('[data-action=share]');
      if(process.argv.includes('--print-ui')||process.argv.includes('--pdf-file')){
        await click(process.argv.includes('--pdf-file')?'[data-action=save-checklist-pdf]':'[data-action=print-checklist]');
        if(process.argv.includes('--pdf-file'))await waitUntil(()=>evaluate(()=>document.querySelector('#toast-text')?.textContent==='Checklist PDF saved'));
        const printed=await evaluate(()=>[...document.querySelectorAll('#print-document li')].map(row=>row.textContent));
        assert.equal(printed.length,2);
        assert(printed.some(item=>item.includes('Checklist <literal>')));
        assert(printed.every(item=>!item.includes('Hidden notes')));
      }
    }
    assert.equal(exceptions.length,0,exceptions.map(e=>e.exception?.description||e.text).join('\n'));
    console.log(platform+': calendar dates, privacy, UTF-8 iCalendar export, editor presets and checklist selection passed.');
  }else if(process.argv.includes('--upstream120')){
    await click('[data-action=workspace-today]');
    const id='review-'+Date.now(), group='Travel'+id.slice(-6), listId=id+'-list', filterId=id+'-filter';
    const dates=await evaluate(async()=>{
      const m=await import('/model.js'),today=m.dayKey();
      return {today,tomorrow:m.shiftDay(today,1),later:m.shiftDay(today,5),old:m.shiftDay(today,-9),oldest:m.shiftDay(today,-12)};
    });
    const waitUntil=async(fn)=>{for(let i=0;i<45;i++){const result=await fn();if(result)return result;await delay(100);}throw Error('Expected state did not arrive.');};
    await delay(200);
    const parser=await evaluate(async(group,listId,dates)=>{
      const m=await import('/model.js'), input='Call tomorrow at 9am @'+group+' #errands';
      const first=m.quickCapture(input,[{id:listId,name:group}],[],dates.today);
      const withoutTime=m.quickCapture(input,[{id:listId,name:group}],[first.fields.find(f=>f.kind==='reminder').key],dates.today);
      const daily=m.makeTask('Daily',{id:'check-forecast',planned:dates.today,repeat:'daily',repeatCount:3});
      const paused=m.repeatForecast([{...daily,repeatPaused:true}],dates.today,dates.later,dates.today);
      const forecasts=m.repeatForecast([daily,{...daily,id:'completion-relative',repeatFrom:'completion'}],dates.today,dates.later,dates.today);
      return {first,withoutTime,paused:paused.size,forecasts:[...forecasts]};
    },group,listId,dates);
    assert.equal(parser.first.title,'Call');assert.equal(parser.first.list,listId);
    assert.deepEqual(parser.first.tags,['errands']);
    assert.equal(parser.first.planned,dates.tomorrow);assert.equal(parser.first.reminder,dates.tomorrow+'T09:00');
    assert.equal(parser.withoutTime.title,'Call at 9am');assert.equal(parser.withoutTime.reminder,undefined);
    assert.equal(parser.withoutTime.list,listId);assert.equal(parser.paused,0);
    assert.equal(parser.forecasts.length,2);
    assert(parser.forecasts[0][1].some(item=>item.tentative));
    await evaluate(async (id,group,listId,filterId,dates)=>{
      const m=await import('/model.js'), n=await import('/native.js');
      const prior=(await n.native('load')).find(r=>r.kind==='settings')?.value||{id:'preferences',theme:'system'};
      const filter={id:filterId,name:'Important repairs',query:'cafe repar',listId,status:'all',important:true};
      const entries=[
        m.makeTask('Missed alert '+id,{id:id+'-missed',reminder:dates.old+'T09:00',extraReminders:[dates.oldest+'T08:00']}),
        m.makeTask('Tentative repeat '+id,{id:id+'-repeat',planned:dates.today,repeat:'daily',repeatFrom:'completion',repeatCount:3}),
        m.makeTask('Café repair '+id,{id:id+'-open',listId,priority:true}),
        m.makeTask('Café repair done '+id,{id:id+'-done',listId,priority:true,completed:Date.now()}),
        m.makeTask('Café repair ignored '+id,{id:id+'-ignored',listId})
      ].map(value=>({kind:'task',value}));
      entries.push({kind:'list',value:{id:listId,name:group,color:'pine'}},{kind:'settings',value:{...prior,id:'preferences',carry:'show',filters:[filter]}});
      await n.native('commit',{upsert:entries,drop:[]});
      dispatchEvent(new CustomEvent('daybook-native',{detail:{event:'workspaceChanged'}}));
    },id,group,listId,filterId,dates);
    await waitFor('.missed-reminders');
    const missed=await call('missedReminders');
    assert.deepEqual(missed.find(r=>r.id===id+'-missed'),{id:id+'-missed',title:'Missed alert '+id,at:dates.old+'T09:00',count:2});
    const selectedFilter=await call('widgetPreview',{source:'filter/'+filterId});
    assert.deepEqual(selectedFilter,{source:'filter/'+filterId,rows:[{id:id+'-open',completed:false},{id:id+'-done',completed:true}]});
    const selectedList=await call('widgetPreview',{source:'list/'+listId});
    assert.deepEqual(selectedList.rows.map(r=>r.id),[id+'-open',id+'-ignored']);
    assert.equal((await call('widgetPreview',{source:'filter/'+id+'-missing'})).source,'today');

    await fill('#inline-title','Call '+id+' tomorrow at 9am @'+group+' #errands');
    assert.equal(await evaluate(()=>document.querySelectorAll('#inline-chips button').length),4);
    await evaluate(()=>[...document.querySelectorAll('#inline-chips button')].find(e=>e.getAttribute('aria-label')?.includes('at 9am')).click());
    assert.equal(await evaluate(()=>document.querySelector('#inline-chips [aria-pressed=false]')?.textContent.includes('Reminder')),true);
    await screenshot('120-capture');
    await evaluate(()=>document.querySelector('#inline-form').requestSubmit());
    await waitUntil(()=>evaluate(()=>document.querySelector('#inline-title')?.value===''));
    const saved=(await call('load')).find(r=>r.value.title==='Call '+id+' at 9am').value;
    assert.equal(saved.listId,listId);assert.equal(saved.planned,dates.tomorrow);assert.equal(saved.reminder,'');
    assert.deepEqual(saved.tags,['errands']);
    await click('[data-action=open-calendar]');
    if(!await evaluate(day=>Boolean(document.querySelector('.date-cell[data-id="'+day+'"]')),dates.tomorrow))await click('[data-action=next]');
    await click('.date-cell[data-id="'+dates.tomorrow+'"]');
    assert.match(await text('.forecast'),/Tentative · after completion/);
    assert.equal((await call('load')).filter(r=>r.value.title==='Tentative repeat '+id).length,1);
    await screenshot('120-repeat');
    await click('[data-action=workspace-today]');
    await click('.missed-reminders summary');
    await click('[data-action=dismiss-missed][data-id="'+id+'-missed"]');
    await waitUntil(()=>evaluate(id=>!document.querySelector('[data-action=dismiss-missed][data-id="'+id+'"]'),id+'-missed'));
    await evaluate(()=>{window.old120=true;location.reload();});
    await waitUntil(()=>evaluate(()=>!window.old120&&Boolean(document.querySelector('.date-cell'))));
    await delay(350);
    assert(!(await call('missedReminders')).some(row=>row.id===id+'-missed'));
    assert.equal(exceptions.length,0,exceptions.map(e=>e.exception?.description||e.text).join('\n'));
    console.log(platform+': widgets, missed reminder grouping and durable dismissal, capture fields, and repeat forecasts passed.');
  }else if(process.argv.includes('--patch111')){
    const uid=String(Date.now());
    const prefix='Patch '+uid;
    const key='patch-'+uid, listId=key+'-list';
    const normalize=async()=>await evaluate(async()=>{
      const m=await import('/model.js');return {day:m.dayKey(), next:m.shiftDay(m.dayKey(),1), later:m.shiftDay(m.dayKey(),4)};
    });
    const initial=await normalize();
    const oldNote='  '+ 'Old note. '.repeat(700)+'  ';
    await evaluate(async (key,listId,prefix,initial,oldNote)=>{
      const m=await import('/model.js');
      const task=m.makeTask(prefix+' original',{id:key,notes:oldNote,planned:initial.day,plannedTime:'14:15',duration:30,
        due:initial.later,dueTime:'16:45',history:[{at:Date.now()-10000,title:prefix+' older',notes:'x'.repeat(4000),planned:"",due:""}]});
      const {native}=await import('/native.js');
      await native('commit',{upsert:[{kind:'task',value:task},{kind:'list',value:{id:listId,name:prefix+' list',color:'pine'}}],drop:[]});
      return task;
    },key,listId,prefix,initial,oldNote);
    const record=async id=>(await call('load')).find(r=>r.value.id===id)?.value;
    const launch=(event,id=null,body=undefined)=>evaluate((event,id,body)=>dispatchEvent(new CustomEvent('daybook-native',{detail:{event,id,text:body}})),event,id,body);
    const close=async()=>{await click('#sheet [data-action=close]');await waitFor('#sheet:not([open])');};
    const control=async(s,v)=>evaluate((s,v)=>{const el=document.querySelector(s);el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));},s,v);
    const value=s=>evaluate(s=>document.querySelector(s)?.value,s);
    const matchesTask=title=>evaluate(async title=>(await (await import('/native.js')).native('load')).find(r=>r.kind==='task'&&r.value.title===title)?.value,title);
    const waitUntil=async(fn)=>{for(let i=0;i<35;i++){const result=await fn();if(result)return result;await delay(100);}throw new Error('State change did not arrive');};
    const reloadPage=async()=>{
      await evaluate(()=>{window.patch111OldPage=true;location.reload();});
      await waitUntil(()=>evaluate(()=>!window.patch111OldPage&&Boolean(document.querySelector('.date-cell'))));
    };
    await reloadPage();
    await launch('showTask',key);await waitFor('#task-form');
    await fill('#task-form [name=notes]',prefix+' edited');
    await fill('#task-form [name=plannedTime]','15:20');
    await submit('task-form');
    const edited=await record(key);
    assert.equal(edited.history[0].notes,oldNote);
    assert.equal(edited.history[0].plannedTime,'14:15');
    const restored=await evaluate(async id=>{
      const n=await import('/native.js'),m=await import('/model.js');
      const records=await n.native('all');
      return m.readBackup(JSON.stringify({format:'daybook',version:1,records})).find(r=>r.value.id===id).value.history;
    },key);
    assert.equal(restored[0].notes,oldNote);
    assert.equal(restored[1].notesComplete,false);
    await launch('showTask',key);
    await evaluate(()=>{
      const form=document.querySelector('#task-form');
      form.querySelector('.detail-extra').open=true;
      [...form.querySelectorAll('summary')].find(e=>e.textContent==='Recent edits').parentElement.open=true;
    });
    assert.match(await text('[data-action=restore-edit][data-id="1"]'),/Restore title and dates/);
    assert.match(await text('[data-action=copy-history][data-id="1"]'),/Copy partial note/);
    await evaluate(()=>{globalThis.confirm=()=>true;});
    await click('[data-action=restore-edit][data-id="0"]');
    await waitUntil(async()=>((await value('#task-form [name=notes]'))===oldNote));
    assert.equal((await record(key)).plannedTime,'14:15');
    await click('[data-action=restore-edit][data-id="2"]');
    await waitUntil(async()=>((await value('#task-title'))===prefix+' older'));
    assert.equal((await record(key)).notes,oldNote);
    console.log(platform+': history restore finished');
    // A Quick Add launch and an incoming share both preserve the previous editor.
    await fill('#task-title',prefix+' draft task');
    await click('[data-action=step-add]');await fill('#step-rows input[type=text]',prefix+' draft step');
    await launch('quickAdd');await waitFor('#capture-form');
    await fill('#capture-title',prefix+' saved composer');
    await launch('quickAdd',null,prefix+' incoming share');
    assert.equal(await value('#capture-title'),prefix+' incoming share');
    await close();
    await reloadPage();
    await launch('showTask',key);await waitFor('#task-form');
    assert.equal(await value('#task-title'),prefix+' draft task');
    assert.equal(await value('#step-rows input[type=text]'),prefix+' draft step');
    await click('#task-form [data-action=cancel]');await waitFor('#sheet:not([open])');
    await launch('showTask',key);
    assert.equal(await value('#task-title'),prefix+' older');
    await close();
    await launch('quickAdd');assert.equal(await value('#capture-title'),prefix+' saved composer');await close();
    await click('#drafts-button');
    assert.match(await text('#sheet-content'),new RegExp(prefix+' incoming share'));
    await close();
    console.log(platform+': draft recovery finished');
    // Text recognition, literal correction, and explicit due/list choices use normal submission.
    await click('[data-action=workspace-today]');
    await fill('#inline-title',prefix+' call tomorrow at 9am');
    assert.match(await text('#inline-date-label'),/Remind at/);
    await control('#inline-list',listId);
    await control('#inline-due',initial.later);
    await evaluate(()=>document.querySelector('#inline-form').requestSubmit());
    await waitUntil(async()=>((await value('#inline-title'))===''));await delay(200);
    const scheduled=await matchesTask(prefix+' call');
    assert.equal(scheduled.planned,initial.next);assert.equal(scheduled.due,initial.later);
    assert.equal(scheduled.listId,listId);assert.equal(scheduled.reminder,initial.next+'T09:00');
    await fill('#inline-title',prefix+' literal tomorrow');
    await click('#inline-smart-toggle');
    await evaluate(()=>document.querySelector('#inline-form').requestSubmit());
    await waitUntil(async()=>((await value('#inline-title'))===''));await delay(200);
    const literal=await matchesTask(prefix+' literal tomorrow');
    assert.equal(literal.planned,initial.day);assert.equal(literal.reminder,'');
    console.log(platform+': inline capture finished');
    // Simulate the clock crossing midnight while the app remains open.
    await click('[data-action=settings]');await control('[name=carry]','move');await submit('settings-form');
    await evaluate(()=>{
      const RealDate=Date;
      window.shiftClock=days=>{
        const offset=new RealDate();offset.setDate(offset.getDate()+days);
        const shift=offset.getTime()-RealDate.now();
        window.Date=class extends RealDate{
          constructor(...args){super(...(args.length?args:[RealDate.now()+shift]));}
          static now(){return RealDate.now()+shift;}
        };
        dispatchEvent(new Event('focus'));
      };
      shiftClock(1);
    });
    assert.equal(await evaluate(()=>document.querySelector('.date-cell.chosen')?.dataset.id),initial.next);
    await waitUntil(()=>evaluate(title=>[...document.querySelectorAll('.agenda-group')].some(group=>group.querySelector('h3')?.textContent==='Planned'&&group.textContent.includes(title)),literal.title));
    assert.equal((await record(literal.id)).planned,initial.next);
    assert.equal((await record(scheduled.id)).due,initial.later);
    await fill('#inline-title',prefix+' after midnight');
    await evaluate(()=>document.querySelector('#inline-form').requestSubmit());
    await waitUntil(async()=>((await value('#inline-title'))===''));
    assert.equal((await matchesTask(prefix+' after midnight')).planned,initial.next);
    await click('[data-action=open-calendar]');
    await click('.date-cell[data-id="'+initial.later+'"]');
    await evaluate(()=>shiftClock(2));
    assert.equal(await evaluate(()=>document.querySelector('.date-cell.chosen')?.dataset.id),initial.later);
    assert.equal(exceptions.length,0,exceptions.map(e=>e.exception?.description||e.text).join('\n'));
    console.log(platform+': full and partial history, interrupted and restarted drafts, inline options and date rollover passed.');
  }else if(process.argv.includes('--phase1')){
    const model=await evaluate(async()=>{
      const m=await import('/model.js'), p=await import('/phase1.js');
      const parent=m.makeTask('Parent',{id:'parent'}), child=m.makeTask('Child',{id:'child',parentId:'parent'});
      const date=m.makeTask('Contract',{planned:'2026-11-16',due:'2026-11-16',dueTime:'15:20',repeat:'weekly',
        repeatDays:[1,3],repeatUntil:'2026-11-18',extraReminders:['2026-11-16T15:00'],location:{latitude:12.9,longitude:77.6,radius:250}});
      function load(records){return m.readBackup(JSON.stringify({format:'daybook',version:1,records:records.map(value=>({kind:'task',value}))}));}
      const next=m.nextOccurrence(date,'2026-11-16');
      let cycleRejected=false,invalidCsv=false;
      try{load([{...parent,parentId:'child'},child]);}catch{cycleRejected=true;}
      try{p.readTaskFile('Title,Notes\n"Untagged","broken\n',true);}catch{invalidCsv=true;}
      return {next,stop:m.nextOccurrence(next,'2026-11-18'),restored:load([date])[0].value,
        csv:p.readTaskFile('\uFEFFTitle,List,Notes\r\n"Pay, then call",Home,"First line\nSecond ""line"""\r\n',true)[0],
        imageRejected:!p.canPreviewImage('image/png',btoa('<svg></svg>')),
        sanitized:p.writeTaskCsv([[' =1+2','ok']]).includes("' =1+2"),cycleRejected,invalidCsv};
    });
    assert.equal(model.next.due,'2026-11-18');
    assert.deepEqual(model.next.extraReminders,['2026-11-18T15:00']);
    assert.equal(model.stop,null);
    assert.equal(model.restored.dueTime,'15:20');
    assert.equal(model.restored.location.longitude,77.6);
    assert.equal(model.csv.title,'Pay, then call');
    assert.equal(model.csv.notes,'First line\nSecond "line"');
    assert(model.cycleRejected&&model.invalidCsv&&model.sanitized&&model.imageRejected);
    await assert.rejects(()=>call('openLink',{url:'file:///example-test.txt'}),/valid HTTPS link/);
    const pick=(selector,value)=>evaluate((s,v)=>{const input=document.querySelector(s);input.value=v;input.dispatchEvent(new Event('change',{bubbles:true}));},selector,value);
    const suffix=Date.now(), listName='Field tests '+suffix;
    const closed=()=>waitFor('#sheet:not([open])');
    await click('[data-action=list-new]');
    await fill('#list-name',listName);
    await fill('[name=group]','Work');
    await fill('[name=sections]','Next\nLater');
    await pick('[name=sort]','manual');await submit('list-form');
    const list=(await call('load')).find(r=>r.kind==='list'&&r.value.name===listName).value;
    assert.deepEqual(list.sections,['Next','Later']);assert.equal(list.group,'Work');
    const titles=['Alpha '+suffix,'Bravo '+suffix];
    for(const title of titles){
      await fill('#inline-title',title);
      await evaluate(()=>document.getElementById('inline-form').requestSubmit());
      for(let attempt=0;attempt<30;attempt++){
        if((await text('#agenda')).includes(title))break;
        await delay(100);
      }
    }
    const taskOf=async title=>(await call('load')).find(r=>r.kind==='task'&&r.value.title===title)?.value;
    const alpha=await taskOf(titles[0]), bravo=await taskOf(titles[1]);
    assert(alpha&&bravo);
    await click('[data-action=order-up][data-id="'+bravo.id+'"]');
    await delay(250);
    assert.equal((await taskOf(titles[1])).rank,1);
    await click('[data-action=task][data-id="'+alpha.id+'"]');
    await pick('#task-form select[name=section]','Next');
    await fill('#task-form [name=due]','2026-12-01');
    await fill('#task-form [name=dueTime]','15:20');
    await fill('#task-form [name=notes]','Literal <strong>note</strong>');
    await submit('task-form');
    const saved=await taskOf(titles[0]);
    assert.equal(saved.section,'Next');
    assert.equal(saved.dueTime,'15:20');
    assert.equal(saved.history[0].title,titles[0]);
    await click('[data-action=search]');
    await fill('#search-field',titles[1]);
    await fill('[name=filterName]','My filter '+suffix);
    await evaluate(()=>document.querySelector('#filter-form').requestSubmit());
    for(let i=0;i<30&&!(await text('#rail')).includes('My filter '+suffix);i++)await delay(100);
    assert.match(await text('#rail'),new RegExp('My filter '+suffix));
    await click('[data-action=close]');await closed();
    await click('[data-action=settings]');
    await click('[data-action=focus]');
    await fill('#focus-form [name=minutes]','1');
    await evaluate(()=>document.querySelector('#focus-form').requestSubmit());
    await waitFor('[data-action=focus-stop]');
    assert((await call('load')).find(r=>r.kind==='settings').value.focus.until>Date.now());
    await click('[data-action=focus-stop]');
    await waitFor('#focus-form');
    await click('[data-action=close]');await closed();
    await click('[data-action=task][data-id="'+alpha.id+'"]');
    await screenshot('phase1-task-details');
    await click('[data-action=close]');
    assert.equal(exceptions.length,0,exceptions.map(e=>e.exception?.description||e.text).join('\n'));
    console.log(platform+': Phase 1 task/list editing, order, filters, timer, recurrence, portable fields and input safety passed.');
  }else if(persistOnly){
    const records=await call('load');
    assert(records.some(r=>r.kind==='task'&&r.value.title===marker),'The pre-restart task should survive');
    assert(records.filter(r=>r.kind==='task').length>=9);
    console.log(platform+': SQLite data survived process restart.');
    // UI-only checks against the isolated fixture used in the v1 smoke test.
    const redesign = process.argv.includes('--redesign');
    if (redesign) {
      assert.match(await text('h1'), /^Today$/);
      assert(await evaluate(() => document.getElementById('calendar').hidden));
      assert(await evaluate(() => document.querySelector('#agenda .task-row').getBoundingClientRect().top < innerHeight * 0.56));
      assert(await evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      const localDay=await evaluate(async()=>(await import('/model.js')).dayKey());
      const add=(suffix)=>'Redesign inline check '+suffix+' '+Date.now();
      const planned=add('planned');
      await fill('#inline-title',planned);
      await evaluate(()=>document.getElementById('inline-form').requestSubmit());
      await waitFor('#toast-undo:not([hidden])');
      const row=(await call('load')).find(r=>r.kind==='task'&&r.value.title===planned);
      assert.equal(row.value.planned,localDay);
      assert.equal(row.value.due,'');
      await click('#toast-undo');await waitFor('#toast-undo[hidden]');
      await click('[data-action=scope][data-id=inbox]');
      const unplanned=add('inbox');
      await fill('#inline-title',unplanned);
      await evaluate(()=>document.getElementById('inline-form').requestSubmit());
      await waitFor('#toast-undo:not([hidden])');
      const inboxRow=(await call('load')).find(r=>r.kind==='task'&&r.value.title===unplanned);
      assert.equal(inboxRow.value.planned,'');
      assert.equal(inboxRow.value.listId,'');
      await click('#toast-undo');await waitFor('#toast-undo[hidden]');
      await click('[data-action=workspace-today]');
      assert.match(await text('h1'),/^Today$/);
      await click('[data-action=toggle-dates]');
      assert(!await evaluate(()=>document.getElementById('calendar').hidden));
      await click('[data-action=toggle-dates]');
      await delay(4400);
      await screenshot('redesign-today');
      await click('[data-action=open-calendar]');
      assert(await evaluate(()=>document.querySelectorAll('.month-cell').length>=28));
      assert.equal(await evaluate(()=>document.querySelector('.date-cell.chosen').dataset.id),localDay);
      await screenshot('redesign-calendar');
      await click('[data-action=workspace-today]');
      await click('#agenda [data-action=task]');
      assert(await evaluate(()=>document.getElementById('sheet').classList.contains('task-editor')));
      assert(await evaluate(()=>document.getElementById('task-form').scrollWidth<=document.getElementById('task-form').clientWidth));
      assert(await evaluate(()=>{const rect=document.querySelector('#task-form [type=submit]').getBoundingClientRect();return rect.top>=0&&rect.bottom<=innerHeight+1;}),'Save stays in view');
      await screenshot('redesign-detail');
      await click('[data-action=close]');
      await click('[data-action=settings]');
      await evaluate(()=>{document.querySelector('#settings-form [name=theme]').value='dark';});
      await submit('settings-form');
      assert.equal(await evaluate(()=>document.documentElement.dataset.theme),'dark');
      await delay(4400);
      await screenshot('redesign-dark');
      await click('[data-action=settings]');
      await evaluate(()=>{document.querySelector('#settings-form [name=theme]').value='system';});
      await submit('settings-form');
      assert.equal(exceptions.length,0,exceptions.map(e=>e.exception?.description||e.text).join('\n'));
      console.log(platform+': preserved tasks, inline dated and undated capture, undo, compact Today, Month, detail panel, and dark mode passed.');
    } else {
      const active=(await call('load')).find(r=>r.kind==='task'&&r.value.title==='Prepare next week');
      assert(active);
      const today=await evaluate(async()=>(await import('/model.js')).dayKey());
      await click('[data-action=scope][data-id=unscheduled]');
      await click('[data-action=bulk]');
      await click('#bulk-form input[name=task][value="'+active.value.id+'"]');
      await fill('#bulk-form [name=date]',today);
      await submit('bulk-form');
      let recordsAfter=await call('load');
      assert.equal(recordsAfter.find(r=>r.value.id===active.value.id).value.planned,today);
      assert.equal(recordsAfter.find(r=>r.value.id===active.value.id).value.due,'');
      await click('#toast-undo');
      await waitFor('#toast-undo[hidden]');
      assert.equal((await call('load')).find(r=>r.value.id===active.value.id).value.planned,'');
      await click('[data-action=workspace-today]');
      await click('[data-action=share]');
      assert.match(await text('#share-preview'),/Review the project brief/);
      assert(!/Check yogurt/.test(await text('#share-preview')));
      await click('[data-action=close]');
      const reminder=await evaluate(async()=>{
        const {native}=await import('/native.js');
        const {makeTask,dayKey}=await import('/model.js');const current=new Date();
        const reminder=dayKey(current)+'T'+[current.getHours(),current.getMinutes()].map(n=>String(n).padStart(2,'0')).join(':');
        const task=makeTask('Kritado verification reminder',{id:'reminder-verification',reminder});
        await native('commit',{upsert:[{kind:'task',value:task}],drop:[]});return reminder;
      });
      console.log(platform+': bulk replan and undo preserve the due date, and sharing omits private notes.');
      console.log(platform+': reminder due at '+reminder);
      await screenshot('today');
      await click('[data-action=mode][data-id=month]');await screenshot('month');
      await click('[data-action=add]');await waitFor('#capture-title');await screenshot('capture');await click('[data-action=close]');
    }
  }else{
    assert.equal(await evaluate(()=>window.isSecureContext),true);
    const initial=await call('load');
    assert.equal(initial.length,0,'Use only a fresh, isolated test workspace');
    // Normal capture, navigation, and search.
    const day=await evaluate(async()=>(await import('/model.js')).dayKey());
    await click('[data-action=add]');await fill('#capture-title',marker+'\nPrepare next week');
    await submit('capture-form');
    await click('[data-action=scope][data-id=unscheduled]');
    assert.match(await text('#agenda'),/Smoke test grocery list/);
    await click('[data-action=search]');await fill('#search-field','grocary');await waitFor('#search-results .task-row');
    assert.match(await text('#search-results'),/Smoke test grocery list/);await click('[data-action=close]');
    await click('[data-action=workspace-today]');
    await click('[data-action=mode][data-id=month]');
    assert(await evaluate(()=>document.querySelectorAll('.month-cell').length>=28));
    assert.equal(await evaluate(()=>document.querySelector('.date-cell.chosen').dataset.id),day);
    await click('[data-action=mode][data-id=week]');
    assert.equal(await evaluate(()=>document.querySelector('.date-cell.chosen').dataset.id),day);
    await click('[data-action=today]');
    // A deliberate recurrence edit and completion, followed by undo and a second completion.
    const base=(await call('load')).find(r=>r.value.title===marker).value;
    await click('[data-action=scope][data-id=unscheduled]');
    await click('#agenda [data-action=task][data-id="'+base.id+'"]');
    await fill('#task-form [name=planned]',day);await fill('#task-form [name=due]',day);
    await fill('#task-form [name=repeat]','daily');await fill('#task-form [name=notes]','Check yogurt and peaches.');
    await click('[data-action=step-add]');await fill('#step-rows [type=text]','Bring a bag');
    await submit('task-form');
    await click('[data-action=workspace-today]');
    await click('#agenda [data-action=complete][data-id="'+base.id+'"]');await waitFor('#toast-undo:not([hidden])');
    let rows=await call('load');
    assert(rows.find(r=>r.value.id===base.id).value.completed>0);
    assert.equal(rows.filter(r=>r.value.id===base.id+':1').length,1);
    await click('#toast-undo');await waitFor('#toast-undo[hidden]');
    rows=await call('load');
    assert(!rows.find(r=>r.value.id===base.id).value.completed);
    assert(!rows.find(r=>r.value.id===base.id+':1'));
    await click('#agenda [data-action=complete][data-id="'+base.id+'"]');await waitFor('#toast-undo:not([hidden])');
    // Verify transaction rollback after a deliberately invalid second write.
    const bad=await evaluate(async()=>{
      const {native}=await import('/native.js');
      try{await native('commit',{upsert:[{kind:'list',value:{id:'rollback-list',name:'Rollback'}},{kind:'invalid',value:{id:'bad'}}],drop:[]});return false;}
      catch{return !(await native('load')).some(r=>r.value.id==='rollback-list');}
    });
    assert(bad,'A failing write should roll back the entire transaction');
    // A complete backup including a file larger than Android's CursorWindow.
    const content=Buffer.alloc(2*1024*1024,223).toString('base64');
    await call('commit',{upsert:[{kind:'attachment',value:{id:'binary-smoke',name:'fixture.bin',mime:'application/octet-stream',content}}],drop:[]});
    assert.equal((await call('asset',{id:'binary-smoke'})).content,content);
    assert(!(await call('load')).find(r=>r.value.id==='binary-smoke').value.content);
    const backup=await call('all');
    assert.equal(backup.find(r=>r.value.id==='binary-smoke').value.content,content);
    assert(await evaluate(async records=>{
      const {readBackup}=await import('/model.js');
      const good=readBackup(JSON.stringify({format:'daybook',version:1,records}));
      let malformed=false;
      try{readBackup(JSON.stringify({format:'daybook',version:1,records:[records[0],records[0]]}));}catch{malformed=true;}
      return good.length===records.length&&malformed;
    },backup));
    assert.equal(await evaluate(async()=>{try{await fetch('https://example.com');return false;}catch{return true;}}),true);
    // Add realistic fictional data for layout review, then capture the real native webviews.
    const demo=await evaluate(async day=>{
      const {makeTask,shiftDay}=await import('/model.js');
      const lists=[['home','Home','ochre'],['work','Work','pine'],['errands','Errands','brick'],['studio','Studio','ocean']];
      const records=lists.map(([id,name,color])=>({kind:'list',value:{id,name,color,favorite:true}}));
      const examples=[
        ['Review the project brief','work',day,day,false,0],
        ['Pick up groceries','errands',day,'',false,0],
        ['Water the balcony plants','home',day,'',false,0],
        ['Book the dentist','home','',shiftDay(day,-2),true,0],
        ['Send the revised outline','work','',day,false,0],
        ['Check the watering schedule','studio',day,'',false,Date.now()],
        ['Prepare Monday’s handover','work',shiftDay(day,3),'',false,0]
      ];
      for(const [title,listId,planned,due,priority,completed] of examples)records.push({kind:'task',value:makeTask(title,{listId,planned,due,priority,completed})});
      const {native}=await import('/native.js');await native('commit',{upsert:records,drop:[]});return records.length;
    },day);
    assert(demo>=10);
    await send('Page.reload');await waitFor('.date-cell');
    await screenshot('today');await click('[data-action=mode][data-id=month]');await screenshot('month');
    await click('[data-action=add]');await waitFor('#capture-title');await screenshot('capture');await click('[data-action=close]');
    // Benchmark one durable transaction and loading a large, realistic archive.
    const measurement=await evaluate(async day=>{
      const {native}=await import('/native.js');const {makeTask,shiftDay}=await import('/model.js');
      const records=Array.from({length:10000},(_,i)=>({kind:'task',value:makeTask('Archived task '+i,{id:'performance-'+i, planned:shiftDay(day,-(i%900)),completed:Date.now()-i*3700000})}));
      let start=performance.now();await native('commit',{upsert:records,drop:[]});const importMs=Math.round(performance.now()-start);
      start=performance.now();const loaded=await native('load');const loadMs=Math.round(performance.now()-start);
      const task=makeTask('Performance save',{id:'performance-save'});
      const saves=[];
      for(let i=0;i<20;i++){
        const start=performance.now();await native('commit',{upsert:[{kind:'task',value:{...task,priority:!!(i%2)}}],drop:[]});
        saves.push(performance.now()-start);
      }
      await native('commit',{upsert:[],drop:[...records.map(r=>({kind:r.kind,id:r.value.id})),{kind:'task',id:task.id}]});
      saves.sort((a,b)=>a-b);
      return {records:loaded.length,importMs,loadMs,saveP95Ms:Math.round(saves[18])};
    },day);
    assert(measurement.records>=10000);
    console.log(platform+': '+JSON.stringify(measurement));
    const reminders=platform==='android';
    if(reminders){
      const stamp=await evaluate(async()=>{
        const {dayKey,makeTask}=await import('/model.js');const {native}=await import('/native.js');
        const now=new Date(), minute=[now.getHours(),now.getMinutes()].map(n=>String(n).padStart(2,'0')).join(':');
        const task=makeTask('Kritado smoke reminder',{id:'smoke-reminder',reminder:dayKey(now)+'T'+minute});
        await native('commit',{upsert:[{kind:'task',value:task}],drop:[]});return task.reminder;
      });
      console.log('Android reminder scheduled for '+stamp);
    }
    assert.equal(exceptions.length,0,exceptions.map(e=>e.exception?.description||e.text).join('\n'));
    console.log(platform+': capture, search, Calendar modes, recurrence/undo, backup validation, rollback, offline boundary, and visual snapshots passed.');
  }
}finally{ws.close();}
