import test from 'node:test';
import assert from 'node:assert/strict';
import {insertMedia,mediaParts,mediaText,mediaFileIds} from '../app/journal-media.js';
import {withJournalRevision} from '../app/journal.js';
import {journalArticle} from '../app/journal-format.js';
import {bookMarkdown} from '../app/books.js';

test('inline placement preserves both paragraphs and only resolves owned references',()=>{
  const body=insertMedia('First\nAfter','photo',6);
  assert.deepEqual(mediaParts(body,['photo']),[{text:'First\n'},{id:'photo'},{text:'\nAfter'}]);
  assert.deepEqual(mediaParts(body,[]),[{text:body}]);
  const entry={body,attachments:['photo'],day:'2026-12-08',title:'An entry'};
  const name=()=> 'The drawing.png';
  const article=journalArticle(entry,'Journal entry',name,()=> 'data:image/png;base64,AA==');
  assert.equal(article.split('<figure>').length,2);
  assert.ok(article.indexOf('First')<article.indexOf('<figure>')&&article.indexOf('<figure>')<article.indexOf('After'));
  assert.equal(mediaText(entry,name),'First\n[The drawing.png]\nAfter');
  const exported=bookMarkdown({name:'Diary',entries:{a:1}},new Map([['a',entry]]));
  assert.ok(exported.includes('[Attachment]'));
  assert.ok(!exported.includes(name()));
});

test('restoring an earlier placement keeps each original available to the versions that use it',()=>{
  const original={id:'j:test',body:'Before\n[[file:pdf]]\nAfter',created:10,updated:20,attachments:['pdf']};
  const edited=withJournalRevision(original,{body:'Edited',attachments:[]},30);
  assert.deepEqual(edited.attachments,[]);
  assert.deepEqual(mediaFileIds(edited),['pdf']);
  const restored=withJournalRevision(edited,edited.history[0],40);
  assert.equal(restored.body,original.body);
  assert.deepEqual(restored.attachments,['pdf']);
  assert.deepEqual(restored.history[0].attachments,[]);
});
