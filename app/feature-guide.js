import {taskLessons} from './guide-tasks.js';
import {journalLessons} from './guide-journal.js';
import {platformLessons} from './guide-platform.js';
import {escape,icon} from './ui.js';

const sections=[
  {id:'tasks',title:'Tasks and planning',lessons:taskLessons},
  {id:'journal',title:'Journal and books',lessons:journalLessons},
  {id:'platform',title:'Settings and integrations',lessons:platformLessons}
];

export function guideSections(home,platform,services={}){
  const enabled=new Set([platform,platform==='trial'?'trial':'native']);
  if(home!=='journal')enabled.add('tasks');
  if(home!=='tasks')enabled.add('journal');
  if(platform==='android'||platform==='ios')enabled.add('mobile');
  if(['android','ios','windows'].includes(platform))enabled.add('widgets');
  if(services.sync)enabled.add('sync');
  if(services.assistant)enabled.add('assistant');
  if(services.todoImport)enabled.add('todoImport');
  return sections.filter(section=>section.id==='platform'||enabled.has(section.id))
    .map(section=>({...section,lessons:section.lessons.filter(lesson=>lesson.requires?.every(key=>enabled.has(key))??true)}))
    .filter(section=>section.lessons.length);
}

function normalize(text){
  return text.toLocaleLowerCase().normalize('NFC').trim();
}

export function findLessons(sections,query){
  const terms=normalize(query).split(/\s+/).filter(Boolean);
  return sections.map(section=>({...section,lessons:section.lessons.filter(lesson=>{
    const text=normalize([section.title,lesson.title,...lesson.steps].join(' '));
    return terms.every(term=>text.includes(term));
  })})).filter(section=>section.lessons.length);
}

export function openFeatureGuide(trigger,home,platform,services){
  const dialog=document.getElementById('feature-guide');
  if(dialog.open)return;
  const groups=guideSections(home,platform,services);
  let section=null,lesson=null,previousScroll=0,sectionScroll=0;
  dialog.innerHTML='<div class="sheet-body"><button type="button" class="quiet" id="guide-back" hidden></button>'+
    '<header class="sheet-header"><h2 id="feature-guide-title" tabindex="-1">Feature guide</h2>'+
    '<button type="button" class="icon" id="guide-close" aria-label="Close guide">'+icon('x')+'</button></header>'+
    '<label id="guide-search-label">Find a feature<input spellcheck="false" autocorrect="off" autocapitalize="none" id="guide-search" type="search" autocomplete="off"></label>'+
    '<div id="guide-results"></div><span id="guide-status" class="sr-only" role="status"></span></div>';
  const get=id=>dialog.querySelector('#'+id);
  const title=get('feature-guide-title'),back=get('guide-back'),search=get('guide-search'),results=get('guide-results');
  function row(attribute,id,label){
    return '<button type="button" class="guide-row" '+attribute+'="'+escape(id)+'"><span>'+escape(label)+
      '</span>'+icon('chevron-right')+'</button>';
  }
  function render(){
    const query=search.value.trim();
    title.textContent=lesson?.title??section?.title??'Feature guide';
    back.hidden=!lesson&&!section;
    back.innerHTML=icon('chevron-left')+escape(lesson?(section?.title??'Search results'):'Feature guide');
    get('guide-search-label').hidden=Boolean(lesson||section);
    get('guide-status').textContent='';
    if(lesson){
      results.innerHTML='<ol class="guide-steps">'+lesson.steps.map(step=>'<li>'+escape(step)+'</li>').join('')+'</ol>';
    }else if(section||query){
      const matches=section?[section]:findLessons(groups,query);
      results.innerHTML=matches.map(group=>'<section>'+(section?'':'<h3>'+escape(group.title)+'</h3>')+
        group.lessons.map(item=>row('data-lesson',item.id,item.title)).join('')+'</section>').join('')||
        '<p class="hint">No matching features. Try another word.</p>';
      if(!section){
        const count=matches.reduce((total,group)=>total+group.lessons.length,0);
        get('guide-status').textContent=count+' matching '+(count===1?'topic':'topics');
      }
    }else{
      results.innerHTML=groups.map(group=>row('data-section',group.id,group.title)).join('');
    }
  }
  function goBack(){
    const previous=lesson||section;
    if(!previous){dialog.close();return;}
    const fromLesson=Boolean(lesson);
    if(fromLesson)lesson=null;else section=null;
    render();
    dialog.scrollTop=fromLesson?previousScroll:sectionScroll;
    results.querySelector('['+(fromLesson?'data-lesson':'data-section')+'="'+CSS.escape(previous.id)+'"]')?.focus({preventScroll:true});
  }
  results.onclick=event=>{
    const button=event.target.closest('.guide-row');
    if(!button)return;
    if(button.dataset.section){
      sectionScroll=dialog.scrollTop;
      section=groups.find(group=>group.id===button.dataset.section);
    }else{
      previousScroll=dialog.scrollTop;
      lesson=groups.flatMap(group=>group.lessons).find(item=>item.id===button.dataset.lesson);
    }
    render();dialog.scrollTop=0;title.focus({preventScroll:true});
  };
  search.oninput=render;
  back.onclick=goBack;
  get('guide-close').onclick=()=>dialog.close();
  dialog.oncancel=event=>{event.preventDefault();goBack();};
  dialog.onclose=()=>{
    if(dialog.open)return;
    dialog.replaceChildren();
    if(trigger.isConnected&&trigger.getClientRects().length)trigger.focus({preventScroll:true});
  };
  render();
  dialog.showModal();
  dialog.scrollTop=0;
  title.focus({preventScroll:true});
}
