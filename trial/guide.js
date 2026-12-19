const find=selector=>document.querySelector(selector);
const articles=[...document.querySelectorAll('article')];
const contents=find('#contents'),toggle=find('#contents-toggle'),lookup=find('#lookup'),matches=find('#matches');
const small=matchMedia('(max-width: 840px)');
const words=text=>text.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g,' ').trim();
const sections=[];
for(const page of articles){
  let section;
  for(const el of page.children){
    if(el.matches('h1,h2,h3')){
      section={id:el.id||page.id,title:el.textContent,
        topic:page.querySelector('.eyebrow').firstChild.textContent.trim(),body:''};
      sections.push(section);
    }else if(section)section.body+=' '+el.textContent;
  }
}
function hideResults(){
  lookup.value='';
  matches.hidden=true;
  contents.hidden=small.matches;
  toggle.hidden=!small.matches;
  toggle.setAttribute('aria-expanded',String(!contents.hidden));
}
function navigate(){
  hideResults();
  const hash=location.hash.slice(1);
  const section=sections.find(s=>s.id===hash)||sections[0];
  const target=document.getElementById(section.id);
  const chapter=target.closest('article');
  articles.forEach(a=>a.hidden=a!==chapter);
  for(const list of contents.children)list.open=list.dataset.topic===chapter.id;
  for(const link of contents.querySelectorAll('a')){
    if(link.hash==='#'+section.id)link.setAttribute('aria-current','location');
    else link.removeAttribute('aria-current');
  }
  document.title=section.title+' · Kritado guide';
  if(hash&&hash!=='main'){
    const heading=target===chapter?chapter.querySelector('h1'):target;
    heading.tabIndex=-1;
    heading.focus({preventScroll:true});
    target.scrollIntoView();
    if(!small.matches)contents.querySelector('[aria-current]')?.scrollIntoView({block:'nearest'});
  }else if(!hash)window.scrollTo(0,0);
}
function search(){
  const query=words(lookup.value);
  if(!query){matches.hidden=true;contents.hidden=small.matches;toggle.setAttribute('aria-expanded','false');return;}
  const terms=query.split(' ');
  const hits=sections.map(s=>{
    const title=words(s.title),body=words(s.body);
    let score=0;
    for(const term of terms){
      if(title.includes(term))score+=4;
      else if(body.includes(term))score++;
      else return null;
    }
    return {s,score};
  }).filter(Boolean).sort((a,b)=>b.score-a.score);
  toggle.setAttribute('aria-expanded','false');
  contents.hidden=true;matches.hidden=false;
  matches.querySelector('p').textContent=hits.length?hits.length+(hits.length===1?' match':' matches'):'No matches. Try “book”, “tag” or “restore”.';
  const list=matches.querySelector('ol');
  list.replaceChildren();
  for(const {s} of hits){
    const item=document.createElement('li'),link=document.createElement('a'),label=document.createElement('small');
    link.href='#'+s.id;label.textContent=s.topic;
    link.append(label,s.title);item.append(link);list.append(item);
  }
  matches.scrollTop=0;
}
lookup.hidden=false;
lookup.addEventListener('input',search);
lookup.addEventListener('keydown',event=>{
  if(event.key==='Enter'&&!matches.hidden)matches.querySelector('a')?.click();
});
toggle.addEventListener('click',()=>{
  const open=contents.hidden;
  hideResults();contents.hidden=!open;toggle.setAttribute('aria-expanded',String(open));
});
small.addEventListener('change',hideResults);
window.addEventListener('hashchange',navigate);
const viewer=find('#viewer');
const image=viewer.querySelector('img');
document.addEventListener('click',event=>{
  const link=event.target.closest('a');
  if(!link||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
  if(link.classList.contains('zoom')){
    event.preventDefault();
    image.src=link.href;image.alt=link.querySelector('img').alt;
    viewer.showModal();viewer.scrollTo(0,0);
  }else if(link.hash===location.hash&&link.getAttribute('href').startsWith('#')){
    event.preventDefault();navigate();
  }
});
viewer.addEventListener('click',event=>{if(event.target!==image)viewer.close();});
document.addEventListener('keydown',event=>{
  if(viewer.open)return;
  if(event.key==='Escape')hideResults();
  if(event.key==='/'&&!event.ctrlKey&&!event.metaKey&&document.activeElement!==lookup){
    event.preventDefault();lookup.focus();
  }
});
navigate();
// Print the complete selected chapter, including images far below the fold.
window.addEventListener('beforeprint',()=>{
  for(const img of document.querySelectorAll('article:not([hidden]) img'))img.loading='eager';
});
