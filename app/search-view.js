import {$,now,icon} from './ui.js';
import {shiftDay,localPlan,taskMatcher,taskSearchText,hasTaskReference} from './model.js';
import {sortTasks,scopedActive,fitsTime} from './agenda.js';
import {suggestedForToday} from './planning.js';
import {journalKey} from './journal.js';
import {relatedTasks} from './semantic.js';

export function searchBoth(){return $('search-panels')?.dataset.scope==='both';}

// All transient search state belongs to the results page. Keeping the page
// while inspecting an item also keeps its scope, limit and active filter.
export function searchView({data,preferences,listName,visibleTaskRows,renderJournalSearch}){
  let timer,relatedTimer,revision=0;
  function cancel(){
    clearTimeout(timer);
    clearTimeout(relatedTimer);
    revision++;
  }
  function schedule(field){
    cancel();
    // Keep the layout stable without allowing stale matches to open while typing.
    for(const results of $('search-panels').querySelectorAll('div:not([hidden]) > .search-matches'))results.inert=true;
    if(searchBoth())$('journal-query').value=field.value;
    timer=setTimeout(()=>{
      if(!field.isConnected||!$('sheet').open)return;
      if(field.id==='search-field')render({reset:true});
      else renderJournalSearch();
    },110);
  }
  function searchElsewhere(scope){
    if(preferences().home!=='both'||searchBoth())return '';
    return '<button type="button" class="quiet search-elsewhere" data-action="search-elsewhere" data-id="'+scope+'">'+
      'Search '+(scope==='journal'?'Journal':'Tasks')+' instead'+icon('chevron-right')+'</button>';
  }
  function switchSearchScope(button) {
    if(button.getAttribute('aria-pressed')==='true')return;
    const root=$('search-panels'), scope=button.dataset.id;
    const oldInput=root.dataset.scope==='journal'?$('journal-query'):$('search-field');
    const {selectionStart,selectionEnd,value}=oldInput;
    for(const option of button.parentElement.children)option.setAttribute('aria-pressed',String(option===button));
    cancel();
    root.dataset.scope=scope;
    $('search-in-tasks').hidden=scope==='journal';
    $('search-in-journal').hidden=scope==='tasks';
    $('journal-query').parentElement.hidden=scope==='both';
    $('search-field').placeholder=scope==='both'?'Search tasks and journal':'Tasks, notes, tags or steps';
    $('search-field').previousElementSibling.textContent=scope==='both'?'Search tasks and journal':'Search tasks';
    $('journal-query').value=$('search-field').value=value;
    render({reset:true});
    renderJournalSearch();
    const input=scope==='journal'?$('journal-query'):$('search-field');
    input.focus({preventScroll:true});
    input.setSelectionRange(selectionStart,selectionEnd);
  }
  function resetRelatedSearch(){
    cancel();
    const section=$('search-related');
    if(section){
      section.hidden=true;
      $('search-related-rows').replaceChildren();
      const message=$('search-status');
      message.hidden=true;
      message.className='group-empty';
    }
  }
  async function render({reset=false,more=false,returningToRelated=false}={}) {
    const panel=$('search-in-tasks');
    if(!panel||!$('sheet').open||panel.hidden)return;
    panel.querySelector('.search-matches').inert=false;
    // A filter change can flush the task debounce before its timer fires.
    if(searchBoth()&&$('journal-search-results').parentElement.inert)renderJournalSearch();
    const origin=document.activeElement;
    const query=$('search-field').value;
    if(reset||!panel.limit)panel.limit=searchBoth()?4:60;
    const previous=panel.limit;
    if(more)panel.limit+=60;
    const searchLimit=panel.limit;
    resetRelatedSearch();
    const fields=$('filter-form').elements, list=fields.filterList.value, status=fields.filterStatus.value, important=fields.important.checked;
    fields.minutes.disabled=status==='done';
    const minutes=fields.minutes.disabled?0:fields.minutes.valueAsNumber||0;
    fields.includeUnknown.disabled=!minutes;
    for(const button of panel.querySelectorAll('[data-action=quick-filter]'))
      button.setAttribute('aria-pressed',button.dataset.id==='important'?important:button.dataset.id===status);
    const count=Number(Boolean(list))+Number(status!=='all')+Number(important)+Number(Boolean(minutes));
    $('filter-form').querySelector('.clear-search').hidden=!count&&fields.minutes.validity.valid;
    $('search-filter-count').textContent=count?[list&&(list==='inbox'?'Inbox':data.list.get(list)?.name||'List unavailable'),
      status!=='all'&&fields.filterStatus.selectedOptions[0].textContent,important&&'Important',minutes&&minutes+' min'].filter(Boolean).join(' · '):'';
    const today=now(), nextWeek=shiftDay(today,7), carry=preferences().carry;
    const accepts=t=>{
      if((!fields.minutes.disabled&&!fields.minutes.validity.valid)||!fitsTime(t,minutes,fields.includeUnknown.checked))return false;
      if(status==='all')return true;
      if(status==='done')return !!t.completed;
      if(!scopedActive(t))return false;
      if(status==='waiting')return Boolean(t.checkBack);
      if(status==='planned')return !!(t.planned||t.due);
      if(status==='suggested')return suggestedForToday(t,today,nextWeek,carry);
      return true;
    };
    const term=query.trim();
    const tag=journalKey($('search-tag')?.dataset.id||'');
    const both=searchBoth(),empty=both&&!term&&!tag;
    $('search-panels').classList.toggle('query-empty',empty);
    if(empty){
      $('search-results').replaceChildren();
      $('save-search').hidden=true;
      return;
    }
    // Typed references such as INV-2042 should only return text matches.
    const findRelated=status!=='done'&&/[a-z]{3}/i.test(term)&&!hasTaskReference(term);
    const run=revision;
    const live=()=>run===revision&&panel.isConnected&&$('sheet').open&&!panel.hidden;
    const found=[], candidates=[], matches=taskMatcher(term,panel.searchText??=taskSearchText());
    let deadline=performance.now()+8,scanned=0,yielded=false;
    for(const saved of data.task.values()){
      if(++scanned%32===0&&performance.now()>=deadline){
        if(!yielded&&!more){
          $('search-results').replaceChildren();
          $('save-search').hidden=true;
          yielded=true;
        }
        await new Promise(resolve=>setTimeout(resolve,0));
        if(!live())return;
        deadline=performance.now()+8;
      }
      const task=localPlan(saved);
      if(task.deleted||task.skipped||!accepts(task)||(important&&!task.priority))continue;
      if(list&&(list==='inbox'?Boolean(task.listId):task.listId!==list))continue;
      if(tag&&!task.tags.some(value=>journalKey(value)===tag))continue;
      if(!term||matches(saved,listName(task.listId)))found.push(task);
      else if(findRelated&&!task.completed)candidates.push(task);
    }
    found.sort((a,b)=>Number(!!a.completed)-Number(!!b.completed)||sortTasks(a,b));
    $('save-search').hidden=both||Boolean(tag)||!$('filter-form').savedFilter&&(!found.length||!count&&!term);
    const {row}=visibleTaskRows();
    const reveal=more&&origin===document.activeElement;
    $('search-results').innerHTML=found.slice(0,searchLimit).map(t=>row(t,'search')).join('')+
      (found.length>searchLimit?'<button type="button" class="quiet" data-action="more-results">Show more ('+searchLimit+' of '+found.length+')</button>':'');
    if(reveal){
      const target=$('search-results').children[previous]?.querySelector('.task-body');
      target?.focus();
    }
    const message=$('search-status');
    const countText=found.length+(found.length===1?' matching task':' matching tasks');
    if(found.length){
      message.className='sr-only';message.textContent=countText;message.hidden=false;
    }
    if(!found.length&&term)$('search-results').innerHTML=searchElsewhere('journal');
    if(!found.length){
      message.textContent=candidates.length?'Finding related tasks…':'No matching tasks.';
      message.hidden=false;
    }
    if(!candidates.length)return;
    const renderRelated=async()=>{
      try{
        const hits=await relatedTasks(term,candidates,live);
        if(!live())return;
        if(hits.length){
          $('search-related-rows').innerHTML=hits.map(({task})=>row(task,'search')).join('');
          $('search-related').hidden=false;
          message.className='sr-only';
          message.textContent=(found.length?countText+' and ':'')+hits.length+(hits.length===1?' related task':' related tasks');
          message.hidden=false;
        }else if(!found.length)message.textContent='No matching tasks.';
      }catch{
        if(live()&&!found.length)message.textContent='No text matches. Related search is unavailable.';
      }
    };
    // A related result needs to exist before its focus can be restored.
    if(returningToRelated)return renderRelated();
    relatedTimer=setTimeout(renderRelated,160);
  }
  return {render,cancel,schedule,searchElsewhere,switchSearchScope,get revision(){return revision;}};
}
