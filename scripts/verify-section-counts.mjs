import test from 'node:test';
import assert from 'node:assert/strict';
import {listSummary} from '../app/agenda.js';
import {encodeDrafts,parseDrafts} from '../app/drafts.js';

const lists=new Map([
  ['work',{id:'work',sections:[{id:'next'},{id:'later'}]}],
  ['home',{id:'home',sections:[{id:'next'}]}],
  ['plain',{id:'plain',sections:[]}]
]);
const task=(id,fields={})=>({id,listId:'work',section:'next',...fields});

test('an empty list keeps zero counts for all its sections and unfiled tasks',()=>{
  const {counts,sections,membership,noDate}=listSummary([],lists);
  assert.equal(counts.size,0);
  assert.equal(membership.size,0);
  assert.equal(noDate,0);
  assert.deepEqual(Object.fromEntries(sections.get('work')),{'':0,next:0,later:0});
  assert.equal(sections.has('plain'),false);
});

test('open descendants count once in their root section regardless of input order',()=>{
  const rows=[
    task('grandchild',{parentId:'child',section:'',due:'2026-12-17'}),
    task('child',{parentId:'root',section:'later'}),
    task('done',{parentId:'root',section:'later',completed:1}),
    task('root',{planned:'2026-12-18',steps:[{text:'Checklist step',done:false}]}),
    task('separate',{section:'later'})
  ];
  const {counts,sections,membership,noDate}=listSummary(rows,lists);
  assert.equal(counts.get('work'),4);
  assert.equal(noDate,2);
  assert.deepEqual(Object.fromEntries(sections.get('work')),{'':0,next:3,later:1});
  for(const id of ['child','grandchild','done'])assert.equal(membership.get(id),'next');
});

test('closed, deleted, skipped and missing parents leave their open children visible',()=>{
  const rows=[task('done',{completed:1}),task('trash',{deleted:1}),task('skip',{skipped:1})];
  for(const parentId of ['done','trash','skip','missing']){
    rows.push(task('child-'+parentId,{parentId,section:'later'}));
  }
  const {counts,sections,membership,noDate}=listSummary(rows,lists);
  assert.equal(counts.get('work'),4);
  assert.equal(noDate,4);
  assert.deepEqual(Object.fromEntries(sections.get('work')),{'':0,next:0,later:4});
  assert.equal(membership.has('trash'),false);
  assert.equal(membership.get('child-done'),'later');
});

test('moved parents and stale section IDs cannot leak counts between lists',()=>{
  const rows=[
    task('moved',{listId:'home'}),
    task('child',{parentId:'moved',section:'later'}),
    task('stale',{section:'removed'}),
    task('nested',{parentId:'stale'}),
    task('plain-item',{listId:'plain'}),
    task('inbox',{listId:'',section:''})
  ];
  const {counts,sections,membership,noDate}=listSummary(rows,lists);
  assert.deepEqual(Object.fromEntries(counts),{work:3,home:1,plain:1,'':1});
  assert.equal(noDate,6);
  assert.deepEqual(Object.fromEntries(sections.get('work')),{'':2,next:0,later:1});
  assert.deepEqual(Object.fromEntries(sections.get('home')),{'':0,next:1});
  assert.equal(membership.get('nested'),'');
  assert.equal(membership.get('child'),'later');
});

test('inline and detailed section drafts round-trip at maximum list and section ID lengths',()=>{
  const list='ml:'+'a'.repeat(97),section='s'.repeat(60),path=list+'/'+section;
  const drafts=new Map([
    ['inline:section:'+path,{label:'Inline',inline:{title:'Inline',list}}],
    ['capture:section:'+path,{label:'Detailed',snapshot:{values:{list:[list],section:[section]}}}]
  ]);
  const stored=new Map(drafts);
  stored.set('capture:section:'+path+'x',{label:'Oversized section draft'});
  stored.set('capture:'.padEnd(121,'a'),{label:'Oversized ordinary draft'});
  assert.deepEqual(parseDrafts(encodeDrafts(stored)),drafts);
});
