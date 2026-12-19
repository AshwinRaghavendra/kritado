import assert from 'node:assert/strict';
import {test} from 'node:test';
import {listLayout,orderedLists,keepGroups,organizationUndo} from '../app/list-order.js';
import {settingsDetails} from '../app/phase1.js';

test('empty and legacy groups coexist without duplicating lists or pinned members',()=>{
  const lists=[
    {id:'a',name:'Calls',railRank:2},
    {id:'b',name:'Reading',group:'Later',railRank:5},
    {id:'c',name:'Repairs',group:'Home',favorite:true},
    {id:'d',name:'Travel',group:'Home',railRank:4}
  ];
  const groups=[{name:'Later',railRank:1},{name:'Empty',railRank:3}];
  const {pinned,root}=listLayout(lists,groups);
  assert.deepEqual(root.map(row=>row.name),['Later','Calls','Empty','Home']);
  assert.deepEqual(root[2].items,[]);
  assert.deepEqual(root[3].items,[lists[3]]);
  assert.deepEqual(pinned,[lists[2]]);
  assert.deepEqual(orderedLists(lists,groups).map(l=>l.id),['c','b','a','d']);
  assert.deepEqual(keepGroups({listGroups:groups},'Home','Later','').listGroups,[...groups,{name:'Home'}]);
});

test('group settings contain unique names and optional positive ranks only',()=>{
  assert(!Object.hasOwn(settingsDetails({}),'listGroups'));
  assert.deepEqual(settingsDetails({listGroups:[{name:'Home',items:[{}]}]}).listGroups,[{name:'Home'}]);
  for(const listGroups of ['Home',[null],[{}],[{name:'  '}],[{name:'x'.repeat(51)}],
    [{name:'Home'},{name:'Home'}],[{name:'Home',railRank:0}],[{name:'Home',railRank:0.5}]]){
    assert.throws(()=>settingsDetails({listGroups}),/group/i);
  }
});

test('undo restores the hierarchy atomically while preserving unrelated edits',()=>{
  const pref={id:'preferences',listGroups:[{name:'Home'}],theme:'light'};
  const list={id:'a',name:'Things',group:'Home',color:'blue'};
  const after={...list,group:'',railRank:1};
  const settings={id:'preferences',theme:'light'};
  const restore=organizationUndo([{kind:'list',value:after},{kind:'settings',value:settings}],new Map([['a',list]]),pref);
  const live=new Map([['a',{...after,color:'green'}]]);
  assert.deepEqual(restore(live,{...settings,theme:'dark'}),[
    {kind:'list',value:{...list,color:'green'}},{kind:'settings',value:{...pref,theme:'dark'}}
  ]);
  assert.throws(()=>restore(live,pref),/changed/);
  live.set('a',{...after,group:'New'});
  assert.throws(()=>restore(live,settings),/changed/);
  live.delete('a');
  assert.throws(()=>restore(live,settings),/changed/);
});
