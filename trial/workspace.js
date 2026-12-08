import {dayKey,shiftDay,makeTask,makeJournal} from './model.js';
import {listDetails} from './phase1.js';

export function trialRecords(today=dayKey()){
  const records=[];
  const add=(kind,value)=>records.push({kind,value});
  for(const [id,name,color] of [['routines','Daily routines','indigo'],['home','Home','ochre'],['projects','Weekend project','ocean']]){
    add('list',{id,name,color,...listDetails({})});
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
  add('task',makeTask('Prepare the balcony garden',{id:'balcony',listId:'projects',due:shiftDay(today,5)}));
  add('task',makeTask('Choose plants for the window box',{id:'plants',parentId:'balcony',listId:'projects',dailySelection:today,due:shiftDay(today,2)}));
  add('task',makeTask('Measure the window sill',{id:'sill',parentId:'plants',listId:'projects'}));
  add('task',makeTask('Return the borrowed drill',{id:'drill',listId:'home',due:shiftDay(today,-1)}));
  add('task',makeTask('Collect potting soil',{id:'soil',listId:'projects',due:today,dueTime:'16:00'}));
  add('journal',makeJournal(today,{id:'j:trial-garden',title:'A plan for the balcony',body:'The afternoon light reaches the window box. Start with herbs and leave space for the watering can.',tags:['garden']}));
  return records;
}
