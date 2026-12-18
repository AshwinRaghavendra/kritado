import assert from 'node:assert/strict';
import test from 'node:test';
import {newlyReadableChapters} from '../app/books.js';

test('Filing checks every book and client once for newly readable chapters only',()=>{
  const data={
    journal:new Map([['first',{id:'first'}],['hidden',{id:'hidden',bookOnly:true}],['gone',{id:'gone',bookOnly:true,deleted:1}]]),
    book:new Map([['a',{id:'a',name:'Team',entries:{first:1}}],['b',{id:'b',name:'Notes',entries:{first:1,hidden:2}}]])
  };
  const grants=[{bookId:'a',label:'Desktop',muted:true},{bookId:'b',label:'Phone'},{bookId:'a',label:'CLI'}];
  const file={kind:'book',value:{...data.book.get('a'),entries:{first:1,hidden:2,gone:3}}};
  const hide={kind:'journal',value:{id:'first',bookOnly:true}};
  assert.deepEqual(newlyReadableChapters(data,[hide,file],grants),[
    {name:'Team',count:2,clients:new Set(['Desktop','CLI'])},
    {name:'Notes',count:1,clients:new Set(['Phone'])}
  ]);
  assert.deepEqual(newlyReadableChapters(data,[file],grants),[{name:'Team',count:1,clients:new Set(['Desktop','CLI'])}]);
  assert.deepEqual(newlyReadableChapters(data,[hide],[]),[]);
  assert.deepEqual(newlyReadableChapters(data,[{kind:'journal',value:{id:'hidden',bookOnly:true,title:'Renamed'}}],grants),[]);
});
