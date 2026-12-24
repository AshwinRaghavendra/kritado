import test from 'node:test';
import assert from 'node:assert/strict';
import {fitsTime,tasksForDay} from '../app/agenda.js';
import {makeTask,makeJournal,nextOccurrence,readBackup,writeBackup} from '../app/model.js';
import {settingsDetails,listTemplate} from '../app/phase1.js';
import {bookMarkdown} from '../app/books.js';
import {followUpRecords} from '../app/follow-ups.js';
// The file validator shares the native sync digest module. No OS calls run in this fixture.
globalThis.chrome={webview:{addEventListener(){}}};
const {recoverItem}=await import('../app/item-restore.js');
import {protectBackup,unlockBackup} from '../app/backup.js';

const day='2026-12-07';
test('templates and stable section references survive export and restore',()=>{
  const list={id:'shop',name:'Groceries',sections:[{id:'veg',name:'Fruit & veg'}]};
  const notes='\n ಕನ್ನಡ '.repeat(1500);
  const steps=Array.from({length:12},(_,i)=>({text:String(i+1)+'x'.repeat(250),done:true}));
  const task=makeTask('Shop',{id:'a',listId:list.id,section:'veg',rank:73,notes,steps});
  const template=listTemplate({list,items:[task]});
  const rows=[{kind:'list',value:list},{kind:'task',value:task},{kind:'template',value:{id:'market',name:'Market',...template}},
    {kind:'settings',value:{id:'preferences',journalTemplates:[{id:'reflection',name:'Reflection',body:'What mattered?'}]}}];
  const restored=readBackup(writeBackup(rows));
  assert.equal(restored[1].value.section,'veg');assert.equal(restored[1].value.rank,73);
  const copy=restored[2].value.items[0];
  assert.equal(copy.notes,notes);assert.deepEqual(copy.steps,steps.map(s=>({...s,done:false})));
  assert.equal(restored.at(-1).value.prompt,'What mattered?');
  assert(!Object.hasOwn(restored[3].value,'journalTemplates'));
  assert.deepEqual(readBackup(writeBackup(restored)),restored);
  for(const large of ['文'.repeat(40000),'<'.repeat(40000)]){
    assert.throws(()=>listTemplate({list,items:[{title:'One',notes:large},{title:'Two',notes:large}]}),/too large/);
  }
});
test('waiting is independent of deadlines, picks, recurrence and duration filters',()=>{
  const task=makeTask('Await proof',{checkBack:day,due:'2026-12-10',duration:20,repeat:'weekly'});
  assert.equal(tasksForDay([task],day,{today:true}).checkBacks[0].due,'2026-12-10');
  assert.equal(tasksForDay([task],'2026-12-08',{today:true}).checkBacks.length,1);
  assert.equal(tasksForDay([task],'2026-12-06',{today:true}).checkBacks?.length||0,0);
  assert.equal(Object.values(tasksForDay([{...task,due:day,dailySelection:day}],day,{today:true})).flat().length,1);
  assert.equal(Object.values(tasksForDay([{...task,completed:1}],day,{today:true})).flat().length,0);
  assert.equal(nextOccurrence(task,day).checkBack,'');
  assert(fitsTime(task,20));assert(!fitsTime(task,19));
  assert(fitsTime({...task,duration:0},20,true));assert(!fitsTime({...task,duration:0},20));
  assert(!fitsTime({...task,completed:1},20,true));
  assert.equal(readBackup(writeBackup([{kind:'task',value:task}]))[0].value.checkBack,day);
  const f={id:'saved',name:'Break',status:'waiting',minutes:20,includeUnknown:true};
  assert.deepEqual(settingsDetails({filters:[f]}).filters[0],{query:'',listId:'',important:false,...f});
});

test('follow-ups preserve the entry, existing links and each chosen list',()=>{
  const entry=makeJournal(day,{body:'Discuss\nCall Maya\nSend proof',taskIds:['old']});
  const items=[{title:' Call Maya ',listId:''},{title:'Send proof',listId:'work'}],lists=new Map([['work',{id:'work'}]]);
  const [first,second,linked]=followUpRecords(entry,items,lists);
  assert.equal(first.value.title,'Call Maya');assert.equal(second.value.listId,'work');
  assert.equal(entry.body,linked.value.body);assert.deepEqual(entry.taskIds,['old']);
  assert.deepEqual(linked.value.taskIds,['old',first.value.id,second.value.id]);
  assert.throws(()=>followUpRecords(entry,[...items,{title:'X',listId:'gone'}],lists));
  assert.throws(()=>followUpRecords({...entry,taskIds:Array(49).fill('x')},items,lists));
});

test('Markdown uses current chapter order and retains Unicode, spaces and verse breaks',()=>{
  const entries=new Map([['a',{title:'A',body:'  Śāntiḥ\r\n\r\nशान्तिः  '}],['b',{title:'B #2',body:'ಓಂ'}],
    ['gone',{title:'Trashed',body:'old',deleted:1}],['other',{body:'unrelated'}]]);
  assert.equal(bookMarkdown({name:'Stotra',entries:{a:20,b:10,gone:0}},entries),
    '# Stotra\n\n## B \\#2\n\nಓಂ\n\n## A\n\n  Śāntiḥ\r\n\r\nशान्तिः  \n');
});

test('recovering one entry respects book-only visibility from either version',async()=>{
  const visible=makeJournal(day,{title:'Reference',body:'Original'});
  const hidden={...visible,bookOnly:true};
  for(const [saved,local] of [[visible,hidden],[hidden,visible]]){
    const data={journal:new Map([[local.id,local]])};
    for(const mode of ['copy','replace']){
      const [row]=await recoverItem({kind:'journal',value:saved},new Map(),data,mode);
      assert.equal(row.value.bookOnly,true);
    }
  }
});

test('recover a protected backup item, preserve unrelated work and isolate colliding attachments',async()=>{
  const file={id:'original',name:'verse.txt',mime:'text/plain',content:btoa('old verse')};
  const entry=makeJournal(day,{title:'Verse',body:'Earlier draft',attachments:[file.id],taskIds:['absent']});
  const backup=writeBackup([{kind:'attachment',value:file},{kind:'journal',value:entry}]);
  const rows=readBackup(await unlockBackup(await protectBackup(backup,'test recovery phrase'),'test recovery phrase'));
  const selected=rows.find(r=>r.kind==='journal'),current={...entry,body:'Later draft'};
  const data={task:new Map(),list:new Map(),journal:new Map([[entry.id,current]]),attachment:new Map([[file.id,file]])};
  const files=new Map([[file.id,file]]),different=async()=>({...file,content:btoa('newer bytes')});
  const writes=await recoverItem(selected,files,data,'copy',different);
  assert.equal(writes.length,2);assert.notEqual(writes[0].value.id,file.id);
  assert.notEqual(writes[1].value.id,entry.id);assert.deepEqual(writes[1].value.attachments,[writes[0].value.id]);
  assert.deepEqual(writes[1].value.taskIds,[]);assert.equal(data.journal.get(entry.id).body,'Later draft');
  const replace=await recoverItem(selected,files,data,'replace',async()=>file);
  assert.equal(replace.length,1);assert.equal(replace[0].value.id,entry.id);assert.equal(replace[0].value.body,'Earlier draft');
  await assert.rejects(recoverItem(selected,files,data,'restore',different));
  await assert.rejects(recoverItem(selected,new Map(),data,'copy',different));
  const task=makeTask('Recovered task',{id:'old',listId:'missing',section:'Old',parentId:'absent',attachments:[file.id]});
  const result=await recoverItem({kind:'task',value:task},files,data,'restore',async()=>file);
  assert.equal(result.at(-1).value.listId,'');assert.equal(result.at(-1).value.parentId,'');

  const staged=new Map([[file.id,{id:file.id,name:file.name,mime:file.mime,draftFile:'staged',byteLength:9}]]);
  const readPart=async(cmd,{id,draft,index})=>{
    assert.equal(cmd,'filePart');assert.equal(index,0);
    assert.equal(id,draft?'staged':'remapped');
    return file.content;
  };
  const inline=await recoverItem(selected,staged,data,'replace',async()=>file,readPart);
  assert.equal(inline.length,1);
  const other={id:'remapped',name:file.name,mime:file.mime,byteLength:9};
  data.attachment.set(other.id,other);
  data.journal.set(entry.id,{...entry,attachments:[other.id]});
  for(let i=0;i<3;i++){
    const recovery=await recoverItem(selected,staged,data,'replace',id=>id===file.id?different():other,readPart);
    assert.equal(recovery.length,1);
    assert.deepEqual(recovery[0].value.attachments,[other.id]);
    data.journal.set(entry.id,recovery[0].value);
  }
});

test('item recovery can replace an unreadable original without masking a failed backup read',async()=>{
  const meta={id:'old',name:'notes.txt',mime:'text/plain',byteLength:5};
  const saved={...meta,draftFile:'stage'};
  const files=new Map([[meta.id,saved]]);
  const entry=makeJournal(day,{title:'Notes',attachments:[meta.id],body:'[[file:old]]',
    history:[{at:1,body:'Earlier\n[[file:old]]',attachments:[meta.id]}]});
  const selected={kind:'journal',value:entry};
  const data={task:new Map(),journal:new Map([[entry.id,entry]]),attachment:new Map([[meta.id,meta]])};
  const read=async()=>meta,broken=async()=>{throw Error('Damaged original');};
  for(const mode of ['replace','copy']){
    for(const local of [read,broken]){
      const [file,row]=await recoverItem(selected,files,data,mode,local,broken);
      assert.equal(file.recovering,true);
      assert.equal(file.value.draftFile,'stage');
      assert.notEqual(file.value.id,meta.id);
      assert.equal(row.value.id===entry.id,mode==='replace');
      for(const part of [row.value,...row.value.history]){
        assert.deepEqual(part.attachments,[file.value.id]);
        assert.ok(part.body.includes('[[file:'+file.value.id+']]'));
      }
    }
  }
  assert.deepEqual(entry.attachments,['old']);
  const readBackupPart=async(cmd,{draft})=>{
    if(draft)throw Error('Damaged backup');
    return btoa('hello');
  };
  await assert.rejects(recoverItem(selected,files,data,'replace',read,readBackupPart),/Damaged backup/);
  const cancel=async()=>{throw new DOMException('Cancelled','AbortError');};
  await assert.rejects(recoverItem(selected,files,data,'replace',read,cancel),{name:'AbortError'});
});
