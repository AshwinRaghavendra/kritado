import {$,escape,formError} from './ui.js';
import {canParent} from './phase1.js';
import {checkedAttachment} from './sync-files.js';

import {mediaParts,mediaToken,mediaFileIds,mediaText} from './journal-media.js';

const titleOf=(kind,value)=>value.title||(kind==='journal'?value.body.split('\n',1)[0].trim().slice(0,100):'')||'Untitled entry';
const typeName=kind=>kind==='task'?'Task':'Journal entry';

// Only the selected item and its required files enter the write transaction.
export async function recoverItem({kind,value},files,data,mode,readFile){
  if(!['task','journal'].includes(kind)||!['restore','copy','replace'].includes(mode))throw Error('Choose a task or journal entry to recover.');
  const existing=data[kind].get(value.id);
  if(mode==='restore'&&existing||mode==='replace'&&!existing)throw Error('This item changed. Review the available choices again.');
  const id=mode==='copy'?(kind==='journal'?'j:':'')+crypto.randomUUID():value.id;
  const item={...value,id,deleted:0},upsert=[];
  const remap=new Map();
  for(const oldId of mediaFileIds(value)){
    if(!files.has(oldId))throw Error('An attachment is missing from this backup.');
    const file=checkedAttachment(files.get(oldId));
    const current=data.attachment.has(oldId)?await readFile(oldId):null;
    if(current&&current.content===file.content&&current.name===file.name&&current.mime===file.mime){
      remap.set(oldId,oldId);continue;
    }
    const fileId=data.attachment.has(oldId)?crypto.randomUUID():oldId;
    upsert.push({kind:'attachment',value:{...file,id:fileId}});remap.set(oldId,fileId);
  }
  if(value.attachments)item.attachments=value.attachments.map(id=>remap.get(id));
  if(kind==='journal'){
    const remapBody=version=>mediaParts(version.body,version.attachments??value.attachments).map(part=>part.id?mediaToken(remap.get(part.id)):part.text).join('');
    item.body=remapBody(value);
    if(value.history)item.history=value.history.map(version=>({...version,body:remapBody(version),
      ...(version.attachments?{attachments:version.attachments.map(id=>remap.get(id))}:{})}));
  }
  if(kind==='task'){
    const list=data.list.get(item.listId);
    if(!list||list.deleted)item.listId='';
    if(!item.listId||!list.sections?.some(s=>s.id===item.section))item.section='';
    const parent=data.task.get(item.parentId);
    if(!parent||parent.deleted||parent.listId!==item.listId||!canParent(id,item.parentId,data.task))item.parentId='';
    if(mode==='copy')Object.assign(item,{series:'',nextId:'',occurrence:0,calendarSource:''});
    else if(item.nextId&&!data.task.has(item.nextId))item.nextId='';
  }else if(item.taskIds)item.taskIds=item.taskIds.filter(id=>data.task.has(id)&&!data.task.get(id).deleted);
  return [...upsert,{kind,value:item}];
}

export function openItemRestore(records,{data,dialog,sheetHeader,work,commit,readFile,verify,closeSheet,notify}){
  const files=new Map(),items=[];
  for(const r of records){
    if(r.kind==='attachment')files.set(r.value.id,r.value);
    else if(r.kind==='task'||r.kind==='journal')items.push(r);
  }
  let query='',limit=40;
  function picker(){
    dialog(sheetHeader('Recover one item')+'<label>Search backup<input id="recover-query" type="search" maxlength="200"></label>'+
      '<div id="recover-results" class="journal-results"></div><button class="quiet" id="recover-more">Show more</button>'+formError(),'recover-query');
    const input=$('recover-query'),results=$('recover-results');
    input.value=query;
    function search(){
      const wanted=query.trim().toLocaleLowerCase(),matches=[];
      for(let i=0;i<items.length&&matches.length<=limit;i++){
        const {kind,value}=items[i];
        if(!wanted||[value.title,value.day,value.body||value.notes,...(value.tags||[])].some(text=>text?.toLocaleLowerCase().includes(wanted)))matches.push(i);
      }
      results.innerHTML=matches.slice(0,limit).map(i=>{
        const {kind,value}=items[i];
        return '<button class="journal-result" data-item="'+i+'"><strong>'+escape(titleOf(kind,value))+'</strong><small>'+typeName(kind)+' '+escape(value.day||'')+'</small></button>';
      }).join('')||'<p>No matching items.</p>';
      $('recover-more').hidden=matches.length<=limit;
    }
    input.oninput=()=>{query=input.value;limit=40;search();};
    $('recover-more').onclick=()=>{limit+=40;search();};
    results.onclick=e=>{const b=e.target.closest('[data-item]');if(b)preview(items[Number(b.dataset.item)]);};
    search();
  }
  function preview(row){
    const {kind,value}=row,current=data[kind].get(value.id);
    const attached=(value.attachments||[]).map(id=>files.get(id)?.name).filter(Boolean);
    dialog(sheetHeader('Review item',typeName(kind))+'<h3>'+escape(titleOf(kind,value))+'</h3>'+
      '<p class="hint">'+escape([value.day,value.due&&'Due '+value.due,...(value.tags||[]).map(t=>'#'+t)].filter(Boolean).join(' · '))+'</p>'+
      '<div class="recover-body">'+escape(kind==='journal'?mediaText(value,id=>files.get(id)?.name):value.notes||'')+'</div>'+
      (value.steps?.length?'<ul>'+value.steps.map(step=>'<li>'+escape(step.text)+'</li>').join('')+'</ul>':'')+
      (attached.length?'<p>Attachments</p><ul>'+attached.map(name=>'<li>'+escape(name)+'</li>').join('')+'</ul>':'')+
      (kind==='task'&&value.listId&&!data.list.has(value.listId)?'<p class="hint">This list is unavailable. The task will go to Inbox.</p>':'')+
      '<form id="recover-item">'+(current?'<fieldset><legend>A matching item is on this device</legend>'+
        '<label class="check-label"><input type="radio" name="mode" value="copy" checked> Keep both copies</label>'+
        '<label class="check-label"><input type="radio" name="mode" value="replace"> Replace the local '+typeName(kind).toLowerCase()+'</label></fieldset>':'')+
        formError()+'<footer class="form-actions"><button type="button" class="quiet" id="recover-back">Back to results</button><button class="primary">Recover item</button></footer></form>','sheet-title');
    $('recover-back').onclick=picker;
    const form=$('recover-item');
    form.onsubmit=e=>{
      e.preventDefault();e.stopPropagation();
      void work(async()=>{
        const mode=current?form.elements.mode.value:'restore';
        const validate=()=>{
          if(data[kind].get(value.id)!==current)throw Error('The local item changed. Go back and review it again.');
          verify(row,current,mode);
        };
        validate();
        const writes=await recoverItem(row,files,data,mode,readFile);
        if(!form.isConnected)return;
        validate();await commit(writes);
        closeSheet();notify(typeName(kind)+' recovered');
      });
    };
  }
  picker();
}
