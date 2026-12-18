import {DEFAULT_LIST_COLOR,makeJournal,makeTask,validDay,MAX_FILE} from './model.js';
import {MAX_BOOK_ENTRIES,MAX_JOURNAL_BODY,journalTags} from './phase1.js';
import {mediaToken} from './journal-media.js';

export const COPY_LIMIT=16*1024*1024;
export const copyTypes={
  'kritado-book':{file:'Book.kritadobook',label:'book'},
  'kritado-entry':{file:'Entry.kritadoentry',label:'entry'},
  'kritado-list':{file:'List.kritadolist',label:'list'}
};
function requireValue(valid,message){if(!valid)throw Error(message);}
function object(value,keys){
  requireValue(value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).every(k=>keys.includes(k)),'Unexpected fields in shared file.');
}
function text(value,max,required=false){
  requireValue(typeof value==='string'&&value.length<=max&&(!required||value.trim()),'Missing or oversized text in shared file.');
}
function array(value,max,min=0){
  requireValue(Array.isArray(value)&&value.length>=min&&value.length<=max,'Unsupported number of items in shared file.');
}
export function validateCopy(doc){
  const list=doc?.format==='kritado-list';
  object(doc,list?['format','version','title','tasks']:['format','version','title','chapters','images']);
  requireValue(Object.hasOwn(copyTypes,doc.format)&&doc.version===1,'Unsupported shared file format or version.');
  text(doc.title,list?70:160,true);
  if(list){
    array(doc.tasks,2000,1);
    const sections=new Set();
    for(const [i,row] of doc.tasks.entries()){
      object(row,['title','parent','section','steps','notes','due','dueTime']);
      if(row.parent!==undefined)requireValue(Number.isInteger(row.parent)&&row.parent>=0&&row.parent<i,'Invalid parent task.');
      text(row.title,500,true);
      if(row.section!==undefined){text(row.section,60,true);sections.add(row.section);}
      if(row.steps!==undefined){array(row.steps,200);row.steps.forEach(step=>text(step,500,true));}
      if(row.notes!==undefined)text(row.notes,40000);
      if(row.due!==undefined)requireValue(validDay(row.due),'Invalid task deadline.');
      if(row.dueTime!==undefined)requireValue(row.due&&typeof row.dueTime==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(row.dueTime),'Invalid due time.');
    }
    requireValue(sections.size<=20,'Choose at most 20 list sections.');
    return doc;
  }
  const images=doc.images===undefined?[]:doc.images;
  array(images,4096);
  for(const image of images){
    object(image,['mime','base64']);
    requireValue(['image/png','image/jpeg'].includes(image.mime),'Unsupported shared image.');
    text(image.base64,Math.ceil(MAX_FILE/3)*4,true);
  }
  const used=new Set();
  array(doc.chapters,doc.format==='kritado-entry'?1:MAX_BOOK_ENTRIES,1);
  for(const ch of doc.chapters){
    object(ch,['title','parts','tags','day','formatted']);
    text(ch.title,160);
    if(ch.day!==undefined)requireValue(validDay(ch.day),'Invalid journal date.');
    if(ch.formatted!==undefined)requireValue(typeof ch.formatted==='boolean','Invalid journal format.');
    if(ch.tags!==undefined){
      array(ch.tags,12);ch.tags.forEach(t=>text(t,32,true));
      requireValue(JSON.stringify(ch.tags)===JSON.stringify(journalTags(ch.tags)),'Invalid chapter tags.');
    }
    array(ch.parts,2*images.length+1,1);
    let length=0;const localImages=new Set();
    for(const [i,part] of ch.parts.entries()){
      object(part,['text','image']);
      requireValue(Object.keys(part).length===1,'Invalid chapter content.');
      if(Object.hasOwn(part,'text')){text(part.text,MAX_JOURNAL_BODY);length+=part.text.length;}
      else{
        requireValue(Number.isInteger(part.image)&&part.image>=0&&part.image<images.length,'Missing chapter image.');
        requireValue(!localImages.has(part.image),'A chapter references an image twice.');
        localImages.add(part.image);used.add(part.image);
        length+=45+Number(i>0&&!ch.parts[i-1].text?.endsWith('\n'))+Number(Boolean(ch.parts[i+1]?.text)&&!ch.parts[i+1].text.startsWith('\n'));
      }
    }
    requireValue(length<=MAX_JOURNAL_BODY,'Chapter exceeds the journal text limit.');
  }
  requireValue(used.size===images.length,'Shared file contains unreferenced images.');
  return doc;
}
export function pack(doc){
  validateCopy(doc);
  const value=JSON.stringify(doc);
  requireValue(new TextEncoder().encode(value).length<=COPY_LIMIT,'This copy exceeds 16 MiB. Choose fewer items or images.');
  return value;
}
export function parseCopy(raw){
  requireValue(raw.length<=COPY_LIMIT&&new TextEncoder().encode(raw).length<=COPY_LIMIT,'Shared files support up to 16 MiB.');
  let doc;
  try{doc=JSON.parse(raw);}catch{throw Error('This file is not a readable Kritado copy.');}
  return validateCopy(doc);
}
export const heading=text=>text.replace(/[\r\n]+/g,' ').replace(/[\\\x60*_[\]<>#]/g,c=>'\\'+c);
// Ordinary books stay plain Markdown. Mark ambiguous chapter boundaries
// without changing the writer's own headings or code examples.
export function chapterMarker(texts){
  const used=new Set();
  let needed=false;
  for(const text of texts){
    if(/^ {0,3}(?:#{1,2}[ \t]|\x60{3}|~{3})/m.test(text))needed=true;
    for(const match of text.matchAll(/^<!-- kritado-chapter-(\d+) -->$/gm))used.add(match[1]);
  }
  if(!needed&&!used.size)return '';
  let n=1;
  while(used.has(String(n)))n++;
  return '<!-- kritado-chapter-'+n+' -->\n';
}
export function readableCopy(doc,markdown=false){
  // A compact package may reference one image many times. Bound its expanded Markdown before joining it.
  if(markdown&&doc.images){
    let bytes=0;
    for(const ch of doc.chapters)for(const part of ch.parts){
      bytes+=Object.hasOwn(part,'text')?new TextEncoder().encode(part.text).length:doc.images[part.image].base64.length+48;
      requireValue(bytes<=COPY_LIMIT,'This Markdown exceeds 16 MiB. Save the editable file or select fewer images.');
    }
  }
  const lines=[markdown?'# '+heading(doc.title):doc.title,''];
  const marker=markdown&&doc.chapters?chapterMarker(doc.chapters.flatMap(c=>c.parts.map(p=>p.text||''))):'';
  if(doc.tasks){
    for(const task of doc.tasks){
      lines.push((markdown?'- [ ] ':'☐ ')+task.title);
      if(task.parent!==undefined)lines.push('  Under: '+doc.tasks[task.parent].title);
      if(task.section)lines.push('  Section: '+task.section);
      if(task.due)lines.push('  Due: '+task.due+(task.dueTime?' '+task.dueTime:''));
      for(const step of task.steps||[])lines.push('  '+(markdown?'- [ ] ':'☐ ')+step);
      if(task.notes)lines.push(task.notes);
    }
  }else for(const [index,ch] of doc.chapters.entries()){
    const title=ch.title||'Chapter '+(index+1);
    if(doc.format!=='kritado-entry')lines.push(markdown?marker+'## '+heading(title):title,'');
    if(ch.day)lines.push(ch.day,'');
    if(ch.tags?.length)lines.push(ch.tags.map(tag=>'#'+tag).join(' '),'');
    lines.push(ch.parts.map(part=>{
      if(Object.hasOwn(part,'text'))return part.text;
      const image=doc.images[part.image];
      return markdown?'![Shared image](data:'+image.mime+';base64,'+image.base64+')':'[Image]';
    }).join(''),'');
  }
  const output=lines.join('\n');
  requireValue(new TextEncoder().encode(output).length<=COPY_LIMIT,'This export exceeds 16 MiB. Select fewer items.');
  return output;
}

// Only line-start ATX headings outside fenced code divide chapters. The reader can choose the level.
export function markdownBook(raw,fileTitle,level='auto'){
  let lineCount=1;
  for(let i=0;i<raw.length;i++)if((raw[i]==='\n'||raw[i]==='\r'&&raw[i+1]!=='\n')&&++lineCount>120000)throw Error('Choose a Markdown file with fewer lines.');
  const lines=raw.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').split('\n');
  const boundary=/^# .+/.test(lines[0])&&!lines[1]&&/^<!-- kritado-chapter-\d+ -->$/.test(lines[2])&&
    /^## .+/.test(lines[3])?lines[2]:null;
  const headings=new Map();let fence='';
  for(const [i,line] of lines.entries()){
    if(boundary&&level==='auto'&&i!==0&&lines[i-1]!==boundary)continue;
    const marker=/^ {0,3}(\x60{3,}|~{3,})(.*)$/.exec(line);
    if(marker){
      if(!fence)fence=marker[1];
      else if(marker[1][0]===fence[0]&&marker[1].length>=fence.length&&!marker[2].trim())fence='';
      continue;
    }
    const h=!fence&&/^ {0,3}(#{1,6})[ \t]+(.+)$/.exec(line);
    if(h)headings.set(i,{level:h[1].length,title:h[2].trim().replace(/\\([\\\x60*_[\]<>#])/g,'$1')});
  }
  const first=lines.findIndex(line=>line.trim()),counts=[0,0,0,0,0,0,0];
  for(const h of headings.values())counts[h.level]++;
  const tops=counts[1];
  const cover=headings.get(first)?.level===1&&tops===1;
  const title=(cover?headings.get(first).title:fileTitle)||'Imported book';
  const split=level==='auto'?([1,2,3,4,5,6].find(n=>counts[n]>(cover&&n===1?1:0)&&counts[n]<=MAX_BOOK_ENTRIES)||7):Number(level);
  const chapters=[],images=[];let name='',body=[],started=false;
  function finish(){
    if(!started&&!body.some(s=>s.trim()))return;
    if(chapters.length>=MAX_BOOK_ENTRIES)throw Error('Too many chapters. Choose a different heading level.');
    const value=body.join('\n').replace(/^\n|\n$/g,'');
    const parts=[];let start=0,inside='';
    for(const m of value.matchAll(/^ {0,3}(\x60{3,}|~{3,})([^\n]*)$|^!\[Shared image\]\(data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/]+=*)\)$/gm)){
      if(m[1]){
        if(!inside)inside=m[1];
        else if(m[1][0]===inside[0]&&m[1].length>=inside.length&&!m[2].trim())inside='';
      }else if(!inside){
        parts.push({text:value.slice(start,m.index)},{image:images.length});
        images.push({mime:m[3],base64:m[4]});start=m.index+m[0].length;
      }
    }
    parts.push({text:value.slice(start)});
    chapters.push({title:name,formatted:true,parts});
  }
  for(const [i,line] of lines.entries()){
    if(cover&&i===first)continue;
    if(line===boundary)continue;
    const h=headings.get(i);
    if(h&&h.level===split){finish();name=h.title;body=[];started=true;}
    else body.push(line);
  }
  finish();
  if(!chapters.length)throw Error('This Markdown file has no chapters or text.');
  return {format:'kritado-book',version:1,title,chapters,...(images.length?{images}:{})};
}

export function importRecords(doc,selected,title,defaultDay){
  validateCopy(doc);
  requireValue(Array.isArray(selected)&&new Set(selected).size===selected.length&&selected.every(i=>Number.isInteger(i)&&i>=0&&i<(doc.tasks||doc.chapters).length),'Invalid selection.');
  const rows=[],add=(kind,value)=>{rows.push({kind,value});return value;};
  if(!selected.length)throw Error('Select at least one item.');
  if(doc.tasks){
    text(title,70,true);
    const sections=new Map(),taskIds=new Map(selected.map(i=>[i,crypto.randomUUID()])),listId=crypto.randomUUID();
    for(const [rank,index] of selected.entries()){
      const t=doc.tasks[index];
      if(t.section&&!sections.has(t.section))sections.set(t.section,crypto.randomUUID());
      add('task',makeTask(t.title,{id:taskIds.get(index),parentId:taskIds.get(t.parent)||'',listId,rank:rank+1,section:sections.get(t.section)||'',notes:t.notes||'',due:t.due||'',dueTime:t.dueTime||'',
        steps:(t.steps||[]).map(text=>({text,done:false}))}));
    }
    rows.unshift({kind:'list',value:{id:listId,name:title,color:DEFAULT_LIST_COLOR,sort:'manual',sections:[...sections].map(([name,id])=>({name,id}))}});
    return {rows,id:listId};
  }
  text(title,160,true);
  const ranks={},imageIds=new Map();
  for(const [rank,index] of selected.entries()){
    const ch=doc.chapters[index],attachments=[];
    const body=ch.parts.map((part,i)=>{
      if(Object.hasOwn(part,'text'))return part.text;
      if(!imageIds.has(part.image)){
        const img=doc.images[part.image],id=crypto.randomUUID();
        add('attachment',{id,name:'Image '+(part.image+1)+(img.mime==='image/png'?'.png':'.jpg'),mime:img.mime,content:img.base64});
        imageIds.set(part.image,id);
      }
      const id=imageIds.get(part.image);attachments.push(id);
      const before=i>0&&!ch.parts[i-1].text?.endsWith('\n')?'\n':'';
      const after=ch.parts[i+1]?.text&&!ch.parts[i+1].text.startsWith('\n')?'\n':'';
      return before+mediaToken(id)+after;
    }).join('');
    const entry=add('journal',makeJournal(ch.day||defaultDay,{
      bookOnly:doc.format==='kritado-book',
      title:doc.format==='kritado-entry'?title:ch.title.trim()||'Chapter '+(index+1),
      body,tags:ch.tags||[],formatted:ch.formatted===true,attachments:[...new Set(attachments)]
    }));
    ranks[entry.id]=(rank+1)*1024;
  }
  if(doc.format==='kritado-entry')return {rows,id:Object.keys(ranks)[0]};
  const book=add('book',{id:'b:'+crypto.randomUUID(),name:title,entries:ranks});
  return {rows,id:book.id};
}
