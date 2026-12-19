import assert from 'node:assert/strict';
import {test} from 'node:test';
import {listExtras,listTemplate,settingsDetails} from '../app/phase1.js';
import {routineSteps} from '../app/list-notes.js';

test('a list template omits personal material, and malformed links or rows fail validation',()=>{
  const extras={purpose:'Read outside',pinnedEntry:'j:reading',guidance:[{id:'g',text:'Look up'}],
    routines:[{id:'r',title:'Pack',steps:[{text:'Water',done:true}]}]};
  assert.deepEqual(listExtras(extras),extras);
  assert.deepEqual(listExtras({}),{});
  const copy=listTemplate({list:{...extras,sort:'title'},items:[]});
  assert.deepEqual(copy.list,{group:'',sections:[],sort:'title'});
  for(const value of [{pinnedEntry:'../outside'},{purpose:'a\nb'},{guidance:[...extras.guidance,...extras.guidance]},
    {routines:[{id:'r',title:'Read',steps:[]}]},{guidance:[{id:'g',text:123}]}])assert.throws(()=>listExtras(value));
  assert.throws(()=>settingsDetails({briefPick:{listId:'l',kind:'pin',id:'not-an-entry'}}));
});

test('editing a reusable checklist keeps checked occurrences even after reordering',()=>{
  const rows=routineSteps('Keys\nWater\nKeys');
  rows[0].done=true;
  assert.deepEqual(routineSteps('Water\r\n Keys \n\nKeys\nBattery',rows).map(r=>r.done),[false,true,false,false]);
});
