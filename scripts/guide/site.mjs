import {readFileSync,copyFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {topics,tours,files} from '../../trial/tours.js';
import {validateCopy,copyTypes} from '../../app/shared-copy.js';

const repo='https://github.com/AshwinRaghavendra/kritado';
const privacy='https://ashwinraghavendra.github.io/kritado-privacy/';
const escape=text=>text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const slug=text=>text.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
const subjects=['start',...Object.keys(topics)];
const labelFor=key=>key==='start'?'Getting started':topics[key];

function href(path){
  const demo='https://ashwinraghavendra.github.io/kritado/';
  if(path.startsWith(demo)){
    const local=path.slice(demo.length);
    if(local==='#downloads'||local==='#explore')return 'index.html'+local;
    if(tours.some(t=>local==='sample.html#'+t.id))return local;
    throw Error('Unknown demo link '+path);
  }
  const local=/^([a-z-]+)\.md(?:#([a-z0-9-]+))?$/.exec(path);
  if(local&&subjects.includes(local[1]))return '#'+local[1]+(local[2]?'-'+local[2]:'');
  if(/^\.\.\/[a-z0-9-]+\.md(#[\w-]+)?$/.test(path))return repo+'/blob/main/docs/'+path.slice(3);
  if(/^https:\/\/[a-z0-9.-]+\//i.test(path))return escape(path);
  throw Error('Unknown guide link '+path);
}

// A deliberately small subset of Markdown for our checked-in user guides.
// Treat every line as text first. No raw HTML, dynamic scripts or remote images.
function inline(line){
  const parts=line.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^\s)]+\))/);
  return parts.map((text,i)=>{
    if(i%2===0)return escape(text);
    if(text.startsWith('**'))return '<strong>'+escape(text.slice(2,-2))+'</strong>';
    if(text.startsWith('`'))return '<code>'+escape(text.slice(1,-1))+'</code>';
    const [,label,path]=/^\[(.+)\]\((.+)\)$/.exec(text);
    return `<a href="${href(path)}">${escape(label)}</a>`;
  }).join('');
}

function screenshot(root,out,path,target=path){
  const source=join(root,'docs',path);
  const image=readFileSync(source);
  const w=image.readUInt32BE(16),h=image.readUInt32BE(20);
  if(!image.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))||!w||!h)
    throw Error('Invalid guide screenshot '+path);
  if(out){
    mkdirSync(join(out,target,'..'),{recursive:true});
    copyFileSync(source,join(out,target));
  }
  return {w,h};
}

function chapter(root,out,key,ids){
  const lines=readFileSync(join(root,'docs/guide',key+'.md'),'utf8').trim().split(/\r?\n/);
  const title=lines.shift().match(/^# (.+)$/)?.[1];
  if(!title)throw Error('Missing chapter heading for '+key);
  const sections=[];
  let list='',content='',count=0;
  function closeList(){if(list)content+='</'+list+'>';list='';}
  for(const raw of lines){
    const line=raw.trim();
    const item=/^(-|\d+\.) (.+)/.exec(line);
    if(item){
      const type=item[1]==='-'?'ul':'ol';
      if(list!==type){
        closeList();list=type;
        // A screenshot can interrupt a walkthrough. Resume at the author's step number.
        const start=type==='ol'?Number(item[1].slice(0,-1)):1;
        content+=start===1?'<'+type+'>':'<ol start="'+start+'">';
      }
      content+='<li>'+inline(item[2])+'</li>';continue;
    }
    closeList();
    if(!line)continue;
    const heading=/^(##|###) (.+)$/.exec(line);
    if(heading){
      const level=heading[1].length;
      const label=heading[2],id=key+'-'+slug(label);
      if(ids.has(id))throw Error('Repeated guide heading '+id);
      ids.add(id);sections.push({id,label,level});
      content+=`<h${level} id="${id}"><a href="#${id}">${inline(label)}</a></h${level}>`;
      continue;
    }
    const shot=/^!\[([^\]]+)\]\(\.\.\/(screenshots\/[a-z-]+\/[a-z0-9-]+\.png)\)$/.exec(line);
    if(shot){
      const [,description,path]=shot;
      const {w,h}=screenshot(root,out,path);
      count++;
      content+=`<figure class="${w<h?'phone':'desktop'}"><a class="zoom" href="${path}" aria-label="Enlarge screenshot. ${escape(description)}">
        <img loading="lazy" decoding="async" width="${w}" height="${h}" src="${path}" alt="${escape(description)}"></a>
        <figcaption>${escape(description)}</figcaption></figure>`;
      continue;
    }
    if(/^(?:#|!\[|\||```)/.test(line))throw Error('Unsupported guide markup '+line);
    content+='<p>'+inline(line)+'</p>';
  }
  closeList();
  if(!count||!sections.length)throw Error('Missing screenshots or sections in '+key);
  const next=subjects[subjects.indexOf(key)+1];
  const nav=`<details data-topic="${key}" open><summary>${labelFor(key)}</summary>
    <a href="#${key}">Overview</a>
    ${sections.map(s=>`<a class="level-${s.level}" href="#${s.id}">${escape(s.label)}</a>`).join('')}</details>`;
  const page=`<article id="${key}">
    <p class="eyebrow">${labelFor(key)} <span>·</span> ${count} ${count===1?'screenshot':'screenshots'}</p>
    <h1>${escape(title)}</h1>
    <a href="index.html#${key==='start'?'explore':'examples-'+key}" class="try">Try the examples →</a>
    ${content}
    <p class="next"><a href="${next?'#'+next:'index.html#explore'}">${next?'Next · '+topics[next]:'Back to the examples'} →</a></p></article>`;
  return {nav,page,count};
}

// Each topic opens a working example. Keep every other example one click away.
const highlights={
  tasks:['list-notes','tasks/list-notes'],
  journal:['book','journal/book-pages'],
  calendar:['week','journal/week'],
  settings:['welcome','start/welcome'],
  data:['receive-book','start/receive-book']
};

function examples(){
  const keys=Object.keys(topics);
  const nav=keys.map(key=>`<a href="#examples-${key}">${labelFor(key)}</a>`).join('');
  const panels=keys.map(key=>{
    const [id,image]=highlights[key];
    const group=tours.filter(t=>t.topic===key);
    const highlight=group.find(t=>t.id===id);
    const links=group.filter(t=>t!==highlight).map(t=>`<li><a href="sample.html#${t.id}">${escape(t.title)}</a></li>`);
    // A sixth link takes the same space as a disclosure for just one example.
    const extra=links.length>6?links.splice(5):[];
    const more=extra.length?`<details><summary>${extra.length} more examples</summary><ul>${extra.join('')}</ul></details>`:'';
    return `<section class="examples" id="examples-${key}" aria-label="${labelFor(key)}">
      <a class="spotlight" href="sample.html#${id}">
        <div><h3>${escape(highlight.title)}</h3><p>${escape(highlight.hint)}</p><span>Open example →</span></div>
        <img src="screenshots/${image}.png" alt="" loading="lazy" width="390" height="844">
      </a>
      <div class="workflows">
        <ul>${links.join('')}</ul>${more}
        <a href="guide.html#${key}" aria-label="Read the ${labelFor(key)} chapter">Read the guide →</a>
      </div>
    </section>`;
  });
  return `<nav class="topics" aria-label="Example topics">${nav}</nav>`+panels.join('');
}

// The same guide validation runs for documentation PRs without a site build.
export function readGuide(root,out){
  for(const name of ['today.png','today-mobile.png','calendar-mobile.png']){
    screenshot(root,out,'screenshots/'+name,name);
  }
  const ids=new Set(subjects);
  const chapters=subjects.map(key=>chapter(root,out,key,ids));
  const guide=readFileSync(join(root,'trial','guide.html'),'utf8')
    .replace('<!-- contents -->',()=>chapters.map(c=>c.nav).join(''))
    .replace('<!-- chapters -->',()=>chapters.map(c=>c.page).join(''));
  for(const [,id] of guide.matchAll(/href="#([^"]+)"/g)){
    if(!ids.has(id))throw Error('Unresolved chapter link #'+id);
  }
  return {guide,chapters};
}

export function buildSite(root,out){
  const version=JSON.parse(readFileSync(join(root,'package.json'),'utf8')).version;
  const header=`<a class="skip" href="#main">Skip to content</a><header class="mast">
    <a class="brand" href="index.html"><img src="kritado-mark.svg" width="34" height="34" alt="">Kritado</a>
    <nav aria-label="Site"><a href="index.html#install">Get the app</a><a href="index.html#explore">Examples</a><a href="guide.html">Guide</a></nav></header>`;
  const footer=`<footer><span>Kritado ${escape(version)}</span>
    <a href="guide.html">Illustrated guide</a><a href="${repo}-support">Support</a>
    <a href="${repo}">Source on GitHub</a><a href="${privacy}">Privacy policy</a></footer>`;
  const write=(file,content)=>writeFileSync(join(out,file),content.replace('<!-- masthead -->',header).replace('<!-- footer -->',footer));
  mkdirSync(join(out,'examples'),{recursive:true});
  for(const doc of Object.values(files)){
    validateCopy(doc);
    writeFileSync(join(out,'examples',copyTypes[doc.format].file),JSON.stringify(doc,null,2)+'\n');
  }
  for(const file of ['Herbs.md','Tasks.csv']){
    copyFileSync(join(root,'docs/guide/examples',file),join(out,'examples',file));
  }
  const ics=readFileSync(join(root,'docs/guide/examples/Workshop.ics'),'utf8');
  writeFileSync(join(out,'examples/Workshop.ics'),ics.trimEnd().replace(/\r?\n/g,'\r\n')+'\r\n');
  for(const name of ['site.css','guide.js','home.js'])copyFileSync(join(root,'trial',name),join(out,name));
  copyFileSync(join(root,'ios/Kritado/Assets.xcassets/AppIcon.appiconset/AppIcon.png'),join(out,'kritado.png'));
  const template=name=>readFileSync(join(root,'trial',name),'utf8');
  const {guide,chapters}=readGuide(root,out);
  write('guide.html',guide);
  write('index.html',template('index.html').replace('<!-- examples -->',()=>examples()));
  console.log(tours.length+' examples, '+chapters.length+' chapters, '+chapters.reduce((sum,c)=>sum+c.count,0)+' illustrated steps');
}
