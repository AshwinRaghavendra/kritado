import test from 'node:test';
import assert from 'node:assert/strict';
import {pack,parseCopy,importRecords,markdownBook,readableCopy,COPY_LIMIT} from '../app/shared-copy.js';
import {mediaParts} from '../app/journal-media.js';
import {pageNumbers} from '../app/share-media.js';

const day='2026-12-08';
const chapter={title:'शान्तिः',parts:[{text:'First line  \n\nಕೊನೆಯ ಸಾಲು'}]};
const book={format:'kritado-book',version:1,title:'Morning',chapters:[chapter,{title:'Second',day:'2026-02-03',tags:['chant'],parts:[{text:'End'}]}]};
test('a selective import preserves order and text and assigns fresh local identities',()=>{
  const decoded=parseCopy(pack(book));
  const receive=()=>importRecords(decoded,[1,0],'My copy',day);
  const first=receive(),second=receive(),[a,b,c]=first.rows.map(row=>row.value);
  assert(a.bookOnly&&b.bookOnly,'Imported books stay out of the personal timeline.');
  const standalone=importRecords({...decoded,format:'kritado-entry',chapters:[chapter]},[0],'My note',day);
  assert(!Object.hasOwn(standalone.rows[0].value,'bookOnly'));
  assert.deepEqual(Object.keys(c.entries),[a.id,b.id]);
  assert.deepEqual([a.day,b.day],[book.chapters[1].day,day]);
  assert.equal(b.body,chapter.parts[0].text);
  assert.equal(a.tags[0],'chant');
  assert.ok(second.rows.every(r=>first.rows.every(s=>s.value.id!==r.value.id)));
  assert.throws(()=>importRecords(decoded,[0,0],'My copy',day));
});
test('files omit private fields by contract and reject invalid metadata',()=>{
  for(const bad of [{...book,history:[]},{...book,version:2},{...book,chapters:[{...chapter,taskIds:['private']}]},
    {...book,chapters:[{...chapter,day:'2026-02-30'}]},{...book,images:[{mime:'image/png',base64:'AAAA'}]},
    {...book,chapters:[{...chapter,parts:[{image:0}]}]}])assert.throws(()=>parseCopy(JSON.stringify(bad)));
});
test('images remain in the text and media from omitted chapters is never staged',()=>{
  const file={...book,chapters:[{...chapter,parts:[{text:'verse'},{image:1},{text:'after'}]}, {...chapter,parts:[{image:0}]}],
    images:[{mime:'image/png',base64:'AAAA'},{mime:'image/png',base64:'BBBB'}]};
  const {rows}=importRecords(file,[0],'Illustrated',day);
  const asset=rows.find(r=>r.kind==='attachment').value,entry=rows.find(r=>r.kind==='journal').value;
  assert.equal(asset.content,'BBBB');
  assert.deepEqual(mediaParts(entry.body,entry.attachments),[{text:'verse\n'},{id:asset.id},{text:'\nafter'}]);
  assert.equal(rows.length,3);
  assert.deepEqual(pageNumbers('3-5, 1, 3'),[1,3,4,5]);
  assert.throws(()=>pageNumbers('1-8000'));
});
test('Markdown chapter choices respect fences, Unicode and interior verse breaks',()=>{
  const source='# Prayers\r\n\r\n## First\r\n\r\nಒಂದು  \r\n\r\nಎರಡು\r\n~~~\r\n## Literal\r\n~~~\r\n\r\n## Second\r\n\r\nEnd';
  const doc=markdownBook(source,'file');
  assert.deepEqual(doc.chapters.map(ch=>ch.title),['First','Second']);
  assert.equal(doc.chapters[0].parts[0].text,'ಒಂದು  \n\nಎರಡು\n~~~\n## Literal\n~~~');
  assert.equal(markdownBook(source,'file','7').chapters.length,1);
  assert.match(readableCopy(doc,true),/ಎರಡು/);
});
test('editable lists recreate sections and start unchecked without alerts',()=>{
  const item={format:'kritado-list',version:1,title:'Pack',tasks:[{title:'Bag',section:'Travel',steps:['Passport'],notes:'Bring charger',due:day,dueTime:'09:00'},{title:'Tea',section:'Travel',parent:0}]};
  const {rows}=importRecords(parseCopy(pack(item)),[0,1],'Trip',day);
  const [list,a,b]=rows.map(r=>r.value);
  assert.equal(list.sections.length,1);assert.equal(a.section,list.sections[0].id);assert.equal(b.listId,list.id);
  assert.equal(b.parentId,a.id);assert.equal(importRecords(item,[1],'Child only',day).rows[1].value.parentId,'');
  assert.ok(a.rank<b.rank);assert.equal(a.completed,0);assert.equal(a.reminder,'');assert.deepEqual(a.steps,[{text:'Passport',done:false}]);
  assert.equal(a.dueTime,'09:00');assert.equal(a.notes,'Bring charger');assert.equal(a.repeat,'none');
});
test('expanded Markdown is size bounded when chapters reuse the same package image',()=>{
  const doc={...book,chapters:Array(20).fill({...chapter,parts:[{image:0}]}),images:[{mime:'image/png',base64:'A'.repeat(Math.ceil(COPY_LIMIT/16))}]};
  assert.doesNotThrow(()=>pack(doc));
  assert.throws(()=>readableCopy(doc,true),/exceeds/);
});
