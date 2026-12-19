import {dayKey,shiftDay,makeTask,makeJournal} from './model.js';
import {listDetails,listExtras,bookRecord} from './phase1.js';
import {files} from './tours.js';

export function trialRecords(today=dayKey(),tour=''){
  const records=[];
  if(tour==='welcome')return records;
  const add=(kind,value)=>records.push({kind,value});
  if(tour==='inbox'){
    add('task',makeTask('Ask Maya for the name of the nursery',{id:'nursery'}));
    add('task',makeTask('Bring the empty jars back',{id:'jars'}));
  }
  if(tour==='trash')add('task',makeTask('Return the spare tray',{id:'tray',deleted:Date.now()}));
  if(tour==='brief')add('task',makeTask('Check the nursery opening hours',{id:'hours',listId:'home',duration:10}));
  // Show the linked example in both directions, from the project and from Today.
  const showPlan=tour==='list-notes'||tour==='brief';
  if(showPlan)add('settings',{id:'preferences',home:'both',welcomeSeen:true,journalPreviews:true,
    briefPick:{listId:'projects',kind:'line',id:'mint'}});
  for(const [id,name,color] of [['routines','Daily routines','indigo'],['home','Home','ochre'],['projects','Weekend project','ocean']]){
    const sections=id==='projects'?[{id:'planting',name:'Planting'},{id:'supplies',name:'Supplies'}]:[];
    const notes=showPlan&&id==='projects'?listExtras({
      purpose:'Grow fresh herbs on the balcony.',
      pinnedEntry:'j:trial-garden',
      guidance:[{id:'mint',text:'Keep the mint in its own pot.'}],
      routines:[{id:'potting',title:'Pot a cutting',steps:[
        {text:'Check the drainage holes',done:true},
        {text:'Fill the pot with soil',done:false},
        {text:'Water the cutting',done:false}
      ]}]
    }):{};
    add('list',{id,name,color,...listDetails({sections}),...notes});
  }
  const first=shiftDay(today,-1825);
  for(const [series,title,listId] of [['read','Read a chapter','routines'],['water','Water the herbs','home'],['walk','Take an evening walk','routines']]){
    const seed=makeTask(title,{id:series,listId,series,repeat:'daily',tags:['routine']});
    for(let i=0;i<=1825;i++){
      const due=shiftDay(first,i),clock=new Date(due+'T09:00').valueOf();
      add('task',{...seed,id:i?series+':'+i:series,due,seed:due,occurrence:i,created:clock,
        createdZone:{name:'',offsetMinutes:-new Date(clock).getTimezoneOffset()},
        completed:i<1825?clock:0,nextId:i<1825?series+':'+(i+1):'',
        notes:i===360&&series==='walk'?'Spotted a kingfisher on the riverside path.':''});
    }
  }
  add('task',makeTask('Prepare the balcony garden',{id:'balcony',listId:'projects',section:'planting',due:shiftDay(today,5)}));
  add('task',makeTask('Choose plants for the window box',{id:'plants',parentId:'balcony',listId:'projects',section:'planting',dailySelection:today,due:shiftDay(today,2)}));
  add('task',makeTask('Measure the window sill',{id:'sill',parentId:'plants',listId:'projects',section:'planting',duration:10}));
  add('task',makeTask('Return the borrowed drill',{id:'drill',listId:'home',due:shiftDay(today,-1)}));
  add('task',makeTask('Collect potting soil',{id:'soil',listId:'projects',section:'supplies',due:today,dueTime:'16:00',
    tags:['garden'],notes:'The nursery keeps small bags beside the herb seedlings.',
    steps:[{text:'Check the size of the planter',done:true},{text:'Bring two reusable bags',done:false},{text:'Pick up a bag of peat-free mix',done:false}]}));
  const garden=[
    ['j:trial-light',-6,'The sunny corner','I moved a chair to the end of the balcony to read. By three the whole corner was warm. That might be enough light for a few herbs.'],
    ['j:trial-cuttings',-2,'Two cuttings from Maya','Maya brought over mint in a jam jar and a small pot of thyme. She warned me to keep the mint in its own pot. It took over her planter last summer.'],
    ['j:trial-garden',0,'A plan for the balcony','The afternoon light reaches the window box. The thyme can go there, with just enough space left for the watering can.\n\nFind a clay pot for the mint.']
  ];
  for(const [id,offset,title,body] of garden){
    const day=shiftDay(today,offset),created=offset?new Date(day+'T16:15').valueOf():Date.now();
    const history=offset?[]:[
      {at:created-600000,title:'A plan for the balcony',body:'The thyme can go in the window box. Find a clay pot for the mint.'},
      {at:created-3600000,title:'Two herbs',body:'Can I fit both herbs and the watering can on the sill?'}
    ];
    add('journal',makeJournal(day,{id,title,body,created:history.at(-1)?.at??created,updated:created,history,tags:['garden'],taskIds:offset?[]:['plants']}));
  }
  if(tour==='reference'){
    const id='j:trial-reference';
    add('journal',makeJournal(today,{id,title:'Planting notes',bookOnly:true,formatted:true,
      body:'## Mint\n\nGive it a pot of its own. The runners took over Maya’s planter in a single summer.\n\n## Thyme\n\nPut it in the sunny corner. Leave the far end of the sill free for the watering can.\n\n## Measurements\n\n- Sill width 82 cm\n- Window box 54 cm\n- Mint pot 20 cm'}));
    garden.push([id]);
  }
  add('book',bookRecord({id:'b:0d47374d-401e-457b-bd56-379ce294e60a',name:'Balcony garden',
    entries:Object.fromEntries(garden.map(([id],index)=>[id,index+1]))}));
  return records;
}

// Use the same local dates as the workspace, including across month/year ends.
export function sampleLaunch(tour,today=dayKey()){
  if(Object.hasOwn(files,tour.id))return {event:'sharedCopy',id:tour.id,text:JSON.stringify(files[tour.id])};
  const workshop=shiftDay(today,3);
  if(tour.id==='smart-capture'){
    const label=day=>new Date(day+'T12:00').toLocaleDateString('en-US',{month:'long',day:'numeric',year:'numeric'});
    return {event:'sharedContent',subject:'Garden workshop',
      text:'Your garden workshop is on '+label(workshop)+' at 10:30 AM. Bring your planter.\nPlease reply by '+label(shiftDay(today,1))+' at 5 PM.'};
  }
  if(tour.id==='invitation'){
    const stamp=workshop.replaceAll('-','');
    return {event:'sharedContent',subject:'Garden workshop.ics',mime:'text/calendar',
      text:['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Kritado//Sample//EN','BEGIN:VEVENT','UID:garden-workshop@example.invalid',
        'DTSTART:'+stamp+'T103000','DTEND:'+stamp+'T113000','SUMMARY:Garden workshop',
        'DESCRIPTION:Bring your planter to the community greenhouse.','END:VEVENT','END:VCALENDAR',''].join('\r\n')};
  }
  return tour.launch??null;
}
