import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planTaskMove} from '../app/task-drag.js';
import {listSummary} from '../app/agenda.js';

const list={id:'work',sort:'manual',sections:[{id:'a'},{id:'b'}]};
const task=(id,fields={})=>({id,listId:list.id,section:'a',rank:0,...fields});
const manual=(a,b)=>(a.rank||Infinity)-(b.rank||Infinity)||a.id.localeCompare(b.id);

test('moving an open branch preserves its links and independent child placement',()=>{
  const rows=[
    task('a',{rank:1,notes:'Collect pass',repeat:'weekly',attachments:['pdf']}),
    task('b',{rank:2}),task('c',{section:'b',rank:1}),
    task('child',{parentId:'a'}),task('grandchild',{parentId:'child',section:''}),
    task('other',{listId:'other'}),task('done',{completed:1}),task('deleted',{deleted:1})
  ];
  const before=structuredClone(rows);
  const {changes}=planTaskMove(rows,list,'a',{section:'b',anchor:'c'},manual);
  assert.deepEqual(changes,[{...rows[0],section:'b'},{...rows[2],rank:2}]);
  assert.deepEqual(rows,before);
  const updated=rows.map(row=>changes.find(t=>t.id===row.id)||row);
  const summary=listSummary(updated,new Map([[list.id,list]]));
  assert.equal(summary.membership.get('grandchild'),'b');
  assert.equal(summary.sections.get(list.id).get('b'),4);
  assert.equal(summary.sections.get(list.id).get('a'),1);
});

test('stale, closed, nested, adjacent and out-of-range drops make no changes',()=>{
  const rows=[task('a'),task('b'),task('child',{parentId:'a'}),task('done',{completed:1})];
  for(const [id,to] of [
    ['gone',{direction:1}],['done',{section:'b'}],['child',{section:'b'}],
    ['a',{anchor:'missing'}],['b',{section:'missing'}],['a',{anchor:'child'}],
    ['a',{anchor:'b'}],['b',{anchor:'a',after:true}],['b',{direction:1}],['a',{direction:-1}]
  ])assert.equal(planTaskMove(rows,list,id,to,manual),undefined);
});

test('manual order starts from the displayed order across hidden sections and pages',()=>{
  const rows=[task('b'),task('a'),task('c'),task('d',{parentId:'c'}),task('e',{parentId:'c'}),
    ...Array.from({length:74},(_,i)=>task('t'+i,{section:'b'}))];
  const sorted=(a,b)=>b.id.localeCompare(a.id);
  const result=planTaskMove(rows,{...list,sort:'title'},'a',{direction:-1},sorted);
  assert.equal(result.switchSort,true);
  const order=items=>items.sort(manual).map(t=>t.id);
  assert.deepEqual(order(result.changes.filter(t=>!t.parentId&&t.section==='a')),['c','a','b']);
  assert.deepEqual(order(result.changes.filter(t=>t.parentId)),['e','d']);
  assert.deepEqual(order(result.changes.filter(t=>t.section==='b')),rows.slice(5).sort(sorted).map(t=>t.id));
});
