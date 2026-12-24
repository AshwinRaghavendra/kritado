import test from 'node:test';
import assert from 'node:assert/strict';
import {insertMedia,mediaParts,mediaText,mediaFileIds} from '../app/journal-media.js';
import {Journal,journalBackupRows,withJournalRevision} from '../app/journal.js';
import {makeJournal,makeTask,readBackup,writeBackup} from '../app/model.js';
import {journalDraftSnapshot,readJournalDraft} from '../app/drafts.js';
import {partBytes} from '../app/file-parts.js';
import {journalArticle,sharedJournalArticle} from '../app/journal-format.js';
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

test('a shared journal PDF includes current text and date but no private metadata or active markup',()=>{
  const entry={day:'2026-12-08',title:'River <walk>',body:'First\n[[file:private-photo]]\n**Last** <script>',
    formatted:true,attachments:['private-photo'],created:10,tags:['private-tag'],history:[{body:'private draft'}]};
  const html=sharedJournalArticle(entry);
  assert.match(html,/River &lt;walk&gt;.*2026-12-08.*First.*\[Attachment\].*<strong>Last<\/strong> &lt;script&gt;/);
  assert.doesNotMatch(html,/private|Recorded|<script>|<img/);
  assert.match(journalArticle(entry,'Journal entry',()=>'private-photo.png'),/private-tag.*private-photo\.png/);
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

function mediaWorkspace(stream,historical){
  const id=crypto.randomUUID(),file={id,name:'note.txt',mime:'text/plain'};
  const content=Buffer.alloc(stream?partBytes+19:16,65);
  const original=makeJournal('2026-12-12',{body:'Start\n[[file:'+id+']]\nEnd',attachments:[id],tags:['draft']});
  const source=historical?withJournalRevision(original,{body:'Current',attachments:[]}):original;
  const entries=new Map([[source.id,source]]),files=new Map([[id,file]]),stages=new Map();
  const call=async(op,data)=>{
    if(op==='asset')return {...files.get(data.id),...(stream?{byteLength:content.length}:{content:content.toString('base64')})};
    if(op==='filePart')return content.subarray(data.index*partBytes,(data.index+1)*partBytes).toString('base64');
    if(op==='stagePart'||op==='draftFilePut'){
      const parts=stages.get(data.id)||[];
      assert.equal(data.index??0,parts.length);
      parts.push(Buffer.from(data.content,'base64'));stages.set(data.id,parts);return;
    }
    assert.fail(op);
  };
  const build=()=>new Journal(entries,(entry,staged)=>{
    for(const item of staged){
      assert(mediaFileIds(entry).includes(item.id));
      const bytes=Buffer.concat(stages.get(item.id));
      assert.deepEqual(bytes,content);
      files.set(item.id,{...item,content:bytes.toString('base64')});
    }
    entries.set(entry.id,entry);
  },()=>{},files);
  return {build,call,entries,files,source,id,stages,content};
}

for(const order of [['journal','attachment'],['attachment','journal']]){
  for(const stream of [false,true])for(const historical of [false,true]){
    const medium=stream?'streamed':'inline',owner=historical?'revision':'current entry';
    test(`recover ${medium} file from ${owner} after remote deletion of ${order.join(' then ')}`,async()=>{
      const {build,call,entries,files,source,id,stages,content}=mediaWorkspace(stream,historical);
      const writer=build();
      writer.input(source.id,source.body+' edited offline');
      assert(!journalDraftSnapshot(writer.pending.get(source.id)).preservedHistory);
      for(const kind of order){
        await writer.preserveDraftFiles([{kind,id:kind==='journal'?source.id:id}],call);
        const before=entries.get(source.id);
        if(kind==='journal'){
          writer.recordChanged(before,null);entries.delete(source.id);
        }else{
          files.delete(id);
          if(before){
            const unlinked=historical?{...before,history:[{...before.history[0],body:'Start\n\nEnd',attachments:[]}]}:
              {...before,body:'Start\n\nEnd',attachments:[]};
            writer.recordChanged(before,unlinked);entries.set(source.id,unlinked);
          }
        }
      }
      assert.equal(stages.size,1);
      assert.equal(writer.status(source.id),'conflict');
      const key='journal:'+source.id;
      const snapshot=JSON.parse(JSON.stringify({journal:journalDraftSnapshot(writer.pending.get(source.id))}));
      const reopened=build(),draft=reopened.restoreDraft(readJournalDraft(key,snapshot));
      assert.notEqual(draft,source.id);
      assert.deepEqual(mediaFileIds(reopened.editing(draft)),[...stages.keys()]);
      assert.equal(reopened.text(draft),writer.text(source.id));
      const copy=writer.startConflictCopy(source.id,()=>assert.fail('The original is still available'));
      const entryId=stream?draft:copy.id;
      assert(await (stream?reopened:writer).saveDraft(entryId));
      assert(!entries.has(source.id));
      const rows=[{kind:'journal',value:entries.get(entryId)},...Array.from(files.values(),value=>({kind:'attachment',value}))];
      const [restored,asset]=readBackup(writeBackup(rows));
      assert.notEqual(asset.value.id,id);
      const previous='Start\n[[file:'+asset.value.id+']]\nEnd';
      assert.equal(restored.value.body,(historical?'Current':previous)+' edited offline');
      assert.deepEqual(restored.value.attachments||[],historical?[]:[asset.value.id]);
      if(historical){
        assert.equal(restored.value.history[0].body,previous);
        assert.deepEqual(restored.value.history[0].attachments,[asset.value.id]);
      }
      assert.deepEqual(restored.value.tags,['draft']);
      assert.deepEqual(Buffer.from(asset.value.content,'base64'),content);
    });
  }
}

test('unrelated conflicts keep the surviving entry’s history separate from the new copy',async()=>{
  const entry=makeJournal('2026-12-12',{body:'Old',history:[{at:1,body:'Earlier'}]});
  const entries=new Map([[entry.id,entry]]),writer=new Journal(entries,row=>entries.set(row.id,row),()=>{},new Map());
  writer.input(entry.id,'My version');
  const peer={...entry,body:'Theirs'};
  writer.recordChanged(entry,peer);entries.set(entry.id,peer);
  const copy=writer.startConflictCopy(entry.id,()=>assert.fail('No media'));
  assert(await writer.saveDraft(copy.id));
  assert.equal(entries.get(copy.id).history,undefined);
  assert.deepEqual(entries.get(entry.id).history,entry.history);
});

test('missing originals require a choice, preserve available files and cannot bypass validation',async()=>{
  const missing=crypto.randomUUID(),present=crypto.randomUUID();
  const note={id:present,name:'note.txt',mime:'text/plain',content:btoa('words')};
  const source=makeJournal('2026-12-12',{attachments:[missing,present],body:'Today\n[[file:'+missing+']]\n[[file:'+present+']]' });
  const entries=new Map([[source.id,source]]),files=new Map([[present,note]]);
  const writer=new Journal(entries,value=>entries.set(value.id,value),()=>{},files);
  const body=source.body+'\nKeep [[file:'+missing+']] in prose';
  writer.input(source.id,body);entries.delete(source.id);
  assert.equal(writer.startConflictCopy(source.id,count=>{assert.equal(count,1);return false;}),null);
  assert.equal(writer.text(source.id),body);
  assert.equal(entries.size,0);
  const copy=writer.startConflictCopy(source.id,()=>true);
  files.delete(present);
  assert.equal(await writer.saveDraft(copy.id),false);
  assert.equal(entries.size,0);
  files.set(present,note);
  assert(await writer.saveDraft(copy.id));
  const [restored]=readBackup(writeBackup([{kind:'journal',value:entries.get(copy.id)},{kind:'attachment',value:note}]));
  assert.deepEqual(restored.value.attachments,[present]);
  assert.equal(restored.value.body,'Today\n\n[[file:'+present+']]\nKeep [[file:'+missing+']] in prose');
});

test('legacy recovery exports preserve text and earlier revisions while leaving the live library untouched',()=>{
  const file={id:'kept',name:'note.txt',mime:'text/plain',content:btoa('complete')};
  const entry=makeJournal('2026-12-12',{body:'Latest\n[[file:gone]]',attachments:['gone','kept'],
    history:[{at:1,body:'Past\n[[file:old]]\n[[file:kept]]',attachments:['old','kept']}]});
  const rows=[{kind:'journal',value:entry},{kind:'attachment',value:file},{kind:'task',value:makeTask('Unrelated')}];
  const before=structuredClone(rows);
  assert.throws(()=>writeBackup(rows),/missing a journal attachment/);
  assert.equal(journalBackupRows(rows,()=>false),null);
  const recovered=journalBackupRows(rows,(count,affected)=>{
    assert.equal(count,2);
    assert.deepEqual(affected,[entry]);
    return true;
  });
  assert.deepEqual(rows,before);
  const [restored,asset,task]=readBackup(writeBackup(recovered));
  assert.equal(restored.value.body,'Latest\n');
  assert.deepEqual(restored.value.attachments,['kept']);
  assert.deepEqual(restored.value.history,[{at:1,body:'Past\n\n[[file:kept]]',attachments:['kept']}]);
  assert.deepEqual(asset.value,file);
  assert.equal(task.value.title,'Unrelated');
  assert.equal(journalBackupRows(recovered,()=>assert.fail('All links are available')),recovered);
});
