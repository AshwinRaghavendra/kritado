import {$,escape,formError} from './ui.js';
import {dayKey,validDay} from './model.js';
import {mediaParts} from './journal-media.js';
import {journalBodyHtml,textCopy} from './journal-format.js';
import {COPY_LIMIT,copyTypes,importRecords,markdownBook,pack,parseCopy,readableCopy,validateCopy} from './shared-copy.js';
import {cleanImage,pageNumbers} from './share-media.js';
import {openPdf} from './journal-viewer.js';

const button=(label,action,css='quiet')=>'<button type="button" class="'+css+'" data-copy="'+action+'">'+label+'</button>';
const isOpen=el=>el.isConnected&&el.closest('dialog')?.open;
const rowTitle=(item,i)=>item.title||'Chapter '+(i+1);
const labelBox=(label,field,checked=false)=>'<label class="check-label"><input type="checkbox" data-field="'+field+'"'+(checked?' checked':'')+'> <span>'+escape(label)+'</span></label>';
const input=(label,field,value,max)=>'<label>'+escape(label)+'<input data-field="'+field+'" '+
  (field.startsWith('pages-')?'spellcheck="false" autocorrect="off" autocapitalize="none"':'spellcheck="true"')+
  ' maxlength="'+max+'" value="'+escape(value)+'"></label>';
function contents(doc,row){
  if(doc.tasks)return (row.parent!==undefined?'<p>Under '+escape(doc.tasks[row.parent].title)+'</p>':'')+(row.section?'<p>'+escape(row.section)+'</p>':'')+
    (row.steps?.length?'<ul>'+row.steps.map(s=>'<li>'+escape(s)+'</li>').join('')+'</ul>':'')+
    (row.notes?'<p class="copy-text">'+escape(row.notes)+'</p>':'')+(row.due?'<p>Due '+escape(row.due+' '+(row.dueTime||''))+'</p>':'');
  return (row.day?'<time>'+escape(row.day)+'</time>':'')+(row.tags?.length?'<p>'+row.tags.map(tag=>'#'+escape(tag)).join(' ')+'</p>':'')+
    row.parts.map(part=>{
      if(Object.hasOwn(part,'text'))return journalBodyHtml(part.text,row.formatted);
      return '<img loading="lazy" alt="Shared image" data-image="'+part.image+'">';
    }).join('');
}
// Share one short object URL between references. Revoke it when the sheet closes or is replaced.
function previewImages(root,doc){
  if(!doc.images?.length)return ()=>{};
  const sheet=root.closest('dialog'),urls=new Map();
  function cleanup(){
    for(const url of urls.values())URL.revokeObjectURL(url);
    urls.clear();observer.disconnect();sheet.removeEventListener('close',closed);
  }
  function closed(){if(!isOpen(root))cleanup();}
  const observer=new MutationObserver(closed);
  observer.observe(root.parentNode,{childList:true});sheet.addEventListener('close',closed);
  return scope=>{
    for(const img of scope.querySelectorAll('img[data-image]')){
      const index=Number(img.dataset.image);
      if(!urls.has(index)){
        const {mime,base64}=doc.images[index];
        urls.set(index,URL.createObjectURL(new Blob([Uint8Array.from(atob(base64),c=>c.charCodeAt(0))],{type:mime})));
      }
      img.src=urls.get(index);
    }
  };
}
function journalRow(entry,files,selection){
  const attached=entry.attachments||[],used=new Set();
  const parts=[];
  function filePart(id){
    if(used.has(id))return;
    used.add(id);
    const f=files.get(id);
    if(f&&['image/jpeg','image/png','image/webp','application/pdf'].includes(f.mime))parts.push({file:f,included:false,pages:'1'});
  }
  if(selection)parts.push({text:selection});
  else{
    for(const part of mediaParts(entry.body,attached)){
      if(part.id)filePart(part.id);
      else parts.push({text:part.text.replace(/^\[\[file:([A-Za-z0-9:_-]{1,100})\]\]$/gm,(token,id)=>attached.includes(id)?'':token)});
    }
    for(const id of attached)filePart(id);
  }
  // A passage can be shared without revealing the entry's original title.
  return {title:selection?'':entry.title||'',parts,day:entry.day,formatted:entry.formatted===true,tags:entry.tags||[],chosenTags:new Set()};
}
function taskRow(task,sections){
  return {title:task.title,section:sections.find(s=>s.id===task.section)?.name||'',steps:task.steps.map(s=>s.text),notes:task.notesFormatted?textCopy(task.notes):task.notes||'',due:task.due||'',dueTime:task.dueTime||''};
}
function taskCopySummary(tasks){
  const count=(n,label)=>n?n+' '+label+(n===1?'':'s'):'';
  const nested=count(tasks.filter(t=>t.parent!=null).length,'subtask');
  const total=count(tasks.length,'task')+(nested?' (including '+nested+')':'');
  const details=[
    count(tasks.reduce((sum,t)=>sum+(t.steps?.length||0),0),'step'),
    count(new Set(tasks.map(t=>t.section).filter(Boolean)).size,'section'),
    count(tasks.filter(t=>t.notes).length,'note'),
    count(tasks.filter(t=>t.due).length,'due date')
  ].filter(Boolean);
  return [total,...details,...(!nested&&!details.length?['Titles only']:[])].join(' · ');
}
function editFields(item,list,single=false){
  let html=input(list?'Task title':single?'Entry title (optional)':'Chapter title','title',item.title,list?500:160);
  if(list){
    if(item.section)html+=labelBox('Section · '+item.section,'includeSection',item.includeSection);
    if(item.parentId)html+=labelBox('Keep under its parent if both tasks are shared','includeParent',item.includeParent);
    if(item.steps.length)html+='<details><summary>Checklist steps ('+item.steps.length+')</summary>'+item.steps.map((step,n)=>labelBox(step,'step-'+n,item.chosenSteps.has(n))).join('')+'</details>';
    if(item.notes)html+=labelBox('Include notes','includeNotes',item.includeNotes)+'<label>Notes for this copy<textarea spellcheck="true" data-field="notes" maxlength="40000">'+escape(item.notes)+'</textarea></label>';
    if(item.due)html+=labelBox('Due '+item.due+(item.dueTime?' · '+item.dueTime:''),'includeDue',item.includeDue);
    return html;
  }
  item.parts.forEach((part,n)=>{
    if(Object.hasOwn(part,'text')){
      html+='<label>Shared text<textarea spellcheck="true" data-part="'+n+'" maxlength="40000">'+escape(part.text)+'</textarea></label>';
    }else{
      html+=labelBox(part.file.name,'file-'+n,part.included);
      if(part.file.mime==='application/pdf')html+=input('Pages to send as images','pages-'+n,part.pages,100);
    }
  });
  if(item.day)html+=labelBox('Journal date · '+item.day,'includeDay',item.includeDay);
  item.tags.forEach((tag,n)=>{html+=labelBox('#'+tag,'tag-'+n,item.chosenTags.has(tag));});
  return html;
}
function fieldChange(item,el){
  if(el.dataset.part!==undefined){item.parts[Number(el.dataset.part)].text=el.value;return;}
  const key=el.dataset.field;
  if(!key)return;
  const [group,n]=key.split('-');
  if(group==='tag'){const tag=item.tags[Number(n)];if(el.checked)item.chosenTags.add(tag);else item.chosenTags.delete(tag);}
  else if(group==='step'){if(el.checked)item.chosenSteps.add(Number(n));else item.chosenSteps.delete(Number(n));}
  else if(group==='file')item.parts[Number(n)].included=el.checked;
  else if(group==='pages')item.parts[Number(n)].pages=el.value;
  else item[key]=el.type==='checkbox'?el.checked:el.value;
}

export function createSharing({data,native,installed,pdfSessions,dialog,sheetHeader,closeSheet,work,notify,persist,render,afterImport}){
  function panel(title,html){
    dialog(sheetHeader(title)+'<div id="copy-panel" class="copy-panel">'+html+formError()+'</div>');
    return $('copy-panel');
  }
  function shareBook(book,entries){edit('kritado-book',book.name,entries.map(e=>journalRow(e,data.attachment)));}
  function shareEntry(entry,passage){edit('kritado-entry','', [journalRow(entry,data.attachment,passage)]);}
  function shareList(list,tasks,parents){
    edit('kritado-list',list.name,tasks.map(t=>({...taskRow(t,list.sections||[]),id:t.id,parentId:parents.get(t.id),includeParent:true,
      includeSection:true,chosenSteps:new Set(t.steps.map((_,i)=>i))})));
  }

  function edit(format,name,items,titlesOnly=false){
    const list=format==='kritado-list',single=format==='kritado-entry';
    if(!items.length){notify('There is nothing to share here.');return;}
    if(single)items[0].selected=true;
    const root=panel('Share '+copyTypes[format].label,(single?'':input(list?'List name':'Book name','name',name,list?70:160)+button(items.every(row=>row.selected)?'Clear selection':'Select all','all'))+
      (list?labelBox('Titles only','titlesOnly',titlesOnly):'')+
      '<div class="copy-items">'+items.map((item,i)=>'<section data-row="'+i+'">'+
        (single?'<div class="copy-fields">'+editFields(item,false,true)+'</div>':
          labelBox(rowTitle(item,i),'selected',item.selected)+'<details><summary>Edit what is shared</summary><div class="copy-fields"></div></details>')+'</section>').join('')+
      '</div><p class="hint">'+(single?'Edits here affect only the shared copy.':'Only selected content appears in the preview.')+'</p><footer class="form-actions">'+button('Preview shared copy','preview','primary')+'</footer>');
    function setTitlesOnly(value){
      titlesOnly=value;
      for(const details of root.querySelectorAll('[data-row]>details')){
        details.hidden=value;
        if(value)details.open=false;
      }
    }
    if(titlesOnly)setTitlesOnly(true);
    for(const details of root.querySelectorAll('[data-row]>details')){
      const item=items[Number(details.closest('section').dataset.row)];
      details.ontoggle=()=>{const fields=details.querySelector('.copy-fields');if(details.open&&!fields.hasChildNodes())fields.innerHTML=editFields(item,list);};
    }
    root.oninput=e=>{
      const section=e.target.closest('[data-row]');
      if(section){
        const index=Number(section.dataset.row), item=items[index];
        fieldChange(item,e.target);
        if(!single&&e.target.dataset.field==='title'){
          section.querySelector('[data-field=selected] + span').textContent=list?item.title||'Untitled task':rowTitle(item,index);
        }
      }
      else if(e.target.dataset.field==='name')name=e.target.value;
      else if(e.target.dataset.field==='titlesOnly')setTitlesOnly(e.target.checked);
    };
    root.onclick=e=>{
      const action=e.target.closest('[data-copy]')?.dataset.copy;
      if(action==='all'){
        const checked=items.some(row=>!row.selected);
        items.forEach(row=>row.selected=checked);
        for(const box of root.querySelectorAll('[data-field=selected]'))box.checked=checked;
        e.target.textContent=checked?'Clear selection':'Select all';
      }
      if(action==='preview')void work(async()=>{
        const chosen=items.filter(row=>row.selected);
        if(!chosen.length)throw Error('Select at least one item.');
        root.inert=true;
        try{
          const title=single?(chosen[0].title.trim()||'Journal entry'):name.trim();
          const doc={format,version:1,title};
          if(list){
            const positions=new Map(chosen.map((t,i)=>[t.id,i]));
            doc.tasks=chosen.map(t=>titlesOnly?{title:t.title}:({title:t.title,...(t.includeSection&&t.section?{section:t.section}:{}),
              ...(t.includeParent&&positions.has(t.parentId)?{parent:positions.get(t.parentId)}:{}),
              ...(t.chosenSteps.size?{steps:t.steps.filter((_,i)=>t.chosenSteps.has(i))}:{}),
              ...(t.includeNotes&&t.notes?{notes:t.notes}:{}),...(t.includeDue&&t.due?{due:t.due,...(t.dueTime?{dueTime:t.dueTime}:{})}:{})}));
          }
          else Object.assign(doc,await projectChapters(chosen));
          const payload=pack(doc);
          if(isOpen(root))outgoing(doc,payload,()=>edit(format,name,items,titlesOnly));
        }finally{root.inert=false;}
      });
    };
  }
  async function projectChapters(items){
    const images=[],chapters=[],seen=new Map(),budget={pixels:0,bytes:0};
    for(const item of items){
      const parts=[];
      const appendText=text=>{
        if(parts.length&&Object.hasOwn(parts.at(-1),'text'))parts.at(-1).text+=text;
        else parts.push({text});
      };
      for(const part of item.parts){
        if(Object.hasOwn(part,'text')){appendText(part.text);continue;}
        if(!part.included)continue;
        const pdf=part.file.mime==='application/pdf';
        const pages=pdf?pageNumbers(part.pages):[1];
        const reader=pdf?openPdf(native,part.file.id,pdfSessions&&pages.length>1):null;
        try{for(const page of pages){
          const key=part.file.id+'/'+page;
          if(!seen.has(key)){
            const file=pdf?await reader.page(page-1,1600):
              part.file.byteLength?{mime:'image/jpeg',content:await native('imagePreview',{id:part.file.id,draft:false,edge:1600})}:
              await native('asset',{id:part.file.id});
            if(!file||pdf&&page>file.pages)throw Error('A selected file or page is unavailable.');
            const image=await cleanImage(pdf?'image/jpeg':file.mime,pdf?file.image:file.content,budget);
            seen.set(key,images.length);images.push(image);
          }
          // Inline file tokens must occupy their own line in the receiving journal.
          if(parts.length&&(!Object.hasOwn(parts.at(-1),'text')||!parts.at(-1).text.endsWith('\n')))appendText('\n');
          parts.push({image:seen.get(key)});
        }}finally{await reader?.close();}
      }
      chapters.push({title:item.title,parts:parts.length?parts:[{text:''}],...(item.includeDay?{day:item.day}:{}),
        ...(item.chosenTags.size?{tags:[...item.chosenTags]}:{}),...(item.formatted?{formatted:true}:{})});
    }
    return {chapters,...(images.length?{images}:{})};
  }
  function outgoing(doc,payload,back){
    const rows=doc.tasks||doc.chapters,file=copyTypes[doc.format].file;
    const count=rows.length,single=doc.format==='kritado-entry';
    const browse=count>8;
    const articles=rows.map((r,i)=>browse?'<details data-preview="'+i+'"><summary>'+escape(rowTitle(r,i))+'</summary><article></article></details>':
      '<article>'+(single?'':'<h4>'+escape(rowTitle(r,i))+'</h4>')+contents(doc,r)+'</article>').join('');
    const summary=doc.tasks?taskCopySummary(doc.tasks):[single?'':count+' chapter'+(count===1?'':'s'),doc.images?.length?doc.images.length+' image'+(doc.images.length===1?'':'s'):''].filter(Boolean).join(' · ');
    const root=panel('Preview shared copy','<h3>'+escape(doc.title)+'</h3>'+(summary?'<p class="hint">'+summary+'</p>':'')+articles+
      '<footer class="form-actions">'+button('Back','back')+button('Copy text','text')+button('Save Markdown','md')+
      button('Save editable file','save',installed?'outline':'primary')+(installed?button('Share file','share','primary'):'')+'</footer>');
    const showImages=previewImages(root,doc);
    showImages(root);
    for(const details of root.querySelectorAll('[data-preview]'))details.ontoggle=()=>{
      const article=details.querySelector('article');
      if(details.open&&!article.hasChildNodes()){
        article.innerHTML=contents(doc,rows[Number(details.dataset.preview)]);showImages(article);
      }
    };
    root.onclick=e=>{
      const action=e.target.closest('[data-copy]')?.dataset.copy;
      if(!action)return;
      if(action==='back'){back();return;}
      void work(async()=>{
        if(action==='text'){
          const value=readableCopy(doc);
          if(value.length>250000)throw Error('This copy exceeds the clipboard limit. Save it as Markdown or an editable file.');
          if(installed)await native('copyText',{text:value});else await navigator.clipboard.writeText(value);
          notify('Text copied');return;
        }
        if(action==='share'){await native('shareCopy',{name:file,text:payload});return;}
        const md=action==='md';
        if(await native('export',{name:md?file.replace(/\.[^.]+$/,'.md'):file,text:md?readableCopy(doc,true):payload}))notify('Shared copy saved');
      });
    };
  }
  async function reviewFile(raw,name,journal,root){
    if(typeof raw!=='string'||raw.length>COPY_LIMIT||new TextEncoder().encode(raw).length>COPY_LIMIT)throw Error('Choose a file under 16 MiB.');
    const md=/\.(md|markdown)$/i.test(name);
    const title=name.replace(/\.[^.]+$/,'');
    const doc=md?markdownBook(raw,title):parseCopy(raw.replace(/^\uFEFF/,''));
    if(journal!==null&&journal===Boolean(doc.tasks))throw Error(journal?'Choose a book or entry file.':'Choose a task list file.');
    if(doc.images){
      validateCopy(doc);
      const budget={pixels:0,bytes:0};
      for(const [i,image] of doc.images.entries())doc.images[i]=await cleanImage(image.mime,image.base64,budget);
    }
    if(isOpen(root))incoming(doc,md?{raw,title,level:'auto'}:null);
  }
  async function openReceived(read){
    const root=panel('Review shared file','<p role="status">Opening shared copy…</p>');
    const raw=await read();
    if(isOpen(root))await reviewFile(raw,'Shared copy',null,root);
  }
  function openImport(kind){
    const journal=kind==='journal',accept=journal?'.kritadobook,.kritadoentry,.md,.markdown':'.kritadolist';
    const root=panel(journal?'Import journal writing':'Import task list','<p>'+(journal?'Choose a shared book, entry or Markdown file.':'Choose an editable Kritado list.')+'</p>'+
      (installed?button('Choose file','pick','primary'):'<label>Choose file<input type="file" accept="'+accept+'"></label>'));
    if(installed)root.querySelector('button').onclick=()=>void work(async()=>{
      const file=await native('pick',{purpose:'sharedCopy'});
      if(!file||!isOpen(root))return;
      if(file.content.length>Math.ceil(COPY_LIMIT/3)*4)throw Error('Choose a file under 16 MiB.');
      const bytes=Uint8Array.from(atob(file.content),c=>c.charCodeAt(0));
      await reviewFile(new TextDecoder('utf-8',{fatal:true}).decode(bytes),file.name,journal,root);
    });
    else root.querySelector('input').onchange=e=>void work(async()=>{
      const file=e.target.files[0];if(!file)return;
      if(file.size>COPY_LIMIT)throw Error('Choose a file under 16 MiB.');
      await reviewFile(new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()),file.name,journal,root);
    });
  }

  function incoming(doc,markdown){
    const rows=doc.tasks||doc.chapters,single=doc.format==='kritado-entry';
    const existing=doc.tasks?data.list:doc.format==='kritado-book'?data.book:null;
    const taken=new Set(existing?[...existing.values()].map(v=>v.name):[]);
    let name=markdown?.copyName??doc.title;
    for(let n=2;!markdown?.copyName&&taken.has(name);n++){
      const suffix=' ('+n+')';name=doc.title.slice(0,(doc.tasks?70:160)-suffix.length)+suffix;
    }
    const root=panel('Review import',input('Name for your copy','name',name,doc.tasks?70:160)+
      (doc.format==='kritado-book'?'<p class="hint">Chapters will appear in Books only. To include one in your diary, open its entry options and choose Show in journal.</p>':'')+
      (markdown?'<label>Start chapters at<select data-level>'+[['auto','Suggested headings'],['1','Heading 1'],['2','Heading 2'],['3','Heading 3'],['4','Heading 4'],['5','Heading 5'],['6','Heading 6'],['7','Keep as one chapter']].map(([v,t])=>'<option value="'+v+'"'+(markdown.level===v?' selected':'')+'>'+t+'</option>').join('')+'</select></label>':'')+
      (!single&&!doc.tasks&&rows.some(ch=>!ch.day)?'<label>Date for undated entries<input type="date" data-day value="'+escape(markdown?.defaultDay||dayKey())+'"></label>':'')+
      '<div class="copy-items">'+rows.map((row,i)=>'<section data-row="'+i+'">'+(single?'<div class="copy-fields">'+
        '<label>Entry date<input type="date" data-override value="'+escape(row.day||dayKey())+'"></label>'+contents(doc,{...row,day:''})+'</div>':labelBox(rowTitle(row,i),'include',!markdown?.omitted?.has(row))+
        '<details><summary>Review '+(doc.tasks?'task':'chapter')+'</summary><div class="copy-fields"></div></details>')+'</section>').join('')+
      '</div><footer class="form-actions">'+button('Import as new '+copyTypes[doc.format].label,'import','primary')+'</footer>');
    const showImages=previewImages(root,doc);
    if(single)showImages(root);
    for(const detail of root.querySelectorAll('details')){
      const index=Number(detail.closest('section').dataset.row);
      detail.ontoggle=()=>{
        const fields=detail.querySelector('.copy-fields');
        if(!detail.open||fields.hasChildNodes())return;
        fields.innerHTML=contents(doc,rows[index])+
          (markdown?input('Chapter title','chapterTitle',rows[index].title,160)+(index?button('Join to previous chapter','join'):''):'')+
          (!doc.tasks?'<label>Entry date<input type="date" data-override value="'+escape(rows[index].day||'')+'"></label>':'');
        showImages(fields);
      };
    }
    root.oninput=e=>{
      const row=e.target.closest('[data-row]');
      if(row&&e.target.dataset.field==='chapterTitle'){
        const i=Number(row.dataset.row);rows[i].title=e.target.value;
        row.querySelector('label.check-label').lastChild.textContent=' '+rowTitle(rows[i],i);
      }
      if(row&&e.target.hasAttribute('data-override')){
        if(e.target.value)rows[Number(row.dataset.row)].day=e.target.value;
        else delete rows[Number(row.dataset.row)].day;
      }
    };
    function importChoices(){
      return {...markdown,defaultDay:root.querySelector('[data-day]')?.value,copyName:root.querySelector('[data-field=name]').value,
        omitted:new Set([...root.querySelectorAll('[data-field=include]')].flatMap((el,i)=>el.checked?[]:[rows[i]]))};
    }
    const level=root.querySelector('[data-level]');
    if(level)level.onchange=()=>void work(async()=>{
      const next=markdownBook(markdown.raw,markdown.title,level.value);
      if(next.images){validateCopy(next);const budget={pixels:0,bytes:0};for(const [i,img] of next.images.entries())next.images[i]=await cleanImage(img.mime,img.base64,budget);}
      if(isOpen(root))incoming(next,{...importChoices(),level:level.value});
    });
    root.onclick=e=>{
      const action=e.target.closest('[data-copy]')?.dataset.copy;
      if(action==='join'){
        const index=Number(e.target.closest('section').dataset.row),chapter=rows[index];
        const choices=importChoices(),parts=rows[index-1].parts;
        for(const part of [{text:'\n\n'+chapter.title+'\n\n'},...chapter.parts]){
          if(part.text!==undefined&&parts.at(-1)?.text!==undefined)parts.at(-1).text+=part.text;
          else parts.push(part);
        }
        rows.splice(index,1);incoming(doc,choices);return;
      }
      if(action!=='import')return;
      void work(async()=>{
        const indices=single?[0]:[...root.querySelectorAll('[data-field=include]')].flatMap((el,i)=>el.checked?[i]:[]);
        const day=single?root.querySelector('[data-override]').value:root.querySelector('[data-day]')?.value||dayKey();
        if(doc.chapters&&indices.some(i=>!validDay(doc.chapters[i].day||day)))throw Error('Choose a valid entry date.');
        const result=importRecords(doc,indices,root.querySelector('[data-field=name]').value.trim(),day);
        await persist(result.rows);
        if(isOpen(root)){closeSheet();afterImport(doc.format,result.id);}
        else render();
        notify('Imported '+copyTypes[doc.format].label);
      });
    };
  }
  return {shareBook,shareEntry,shareList,openImport,openReceived};
}
