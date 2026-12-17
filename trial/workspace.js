import {dayKey,shiftDay,makeTask,makeJournal} from './model.js';
import {listDetails,bookRecord} from './phase1.js';

export function trialRecords(today=dayKey()){
  const records=[];
  const add=(kind,value)=>records.push({kind,value});
  for(const [id,name,color] of [['routines','Daily routines','indigo'],['home','Home','ochre'],['projects','Weekend project','ocean']]){
    const sections=id==='projects'?[{id:'planting',name:'Planting'},{id:'supplies',name:'Supplies'}]:[];
    add('list',{id,name,color,...listDetails({sections})});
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
  add('task',makeTask('Measure the window sill',{id:'sill',parentId:'plants',listId:'projects',section:'planting'}));
  add('task',makeTask('Return the borrowed drill',{id:'drill',listId:'home',due:shiftDay(today,-1)}));
  add('task',makeTask('Collect potting soil',{id:'soil',listId:'projects',section:'supplies',due:today,dueTime:'16:00'}));
  const garden=[
    ['j:trial-light',-6,'The sunny corner','I moved a chair to the end of the balcony to read. By three the whole corner was warm. That might be enough light for a few herbs.'],
    ['j:trial-cuttings',-2,'Two cuttings from Maya','Maya brought over mint in a jam jar and a small pot of thyme. She warned me to keep the mint in its own pot. It took over her planter last summer.'],
    ['j:trial-garden',0,'A plan for the balcony','The afternoon light reaches the window box. The thyme can go there, with just enough space left for the watering can.\n\nFind a clay pot for the mint.']
  ];
  for(const [id,offset,title,body] of garden){
    const day=shiftDay(today,offset),created=offset?new Date(day+'T16:15').valueOf():Date.now();
    add('journal',makeJournal(day,{id,title,body,created,updated:created,tags:['garden'],taskIds:offset?[]:['plants']}));
  }
  add('book',bookRecord({id:'b:0d47374d-401e-457b-bd56-379ce294e60a',name:'Balcony garden',
    entries:Object.fromEntries(garden.map(([id],index)=>[id,index+1]))}));
  return records;
}
