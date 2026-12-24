import {boundedText} from './phase1.js';
import {mediaParts} from './journal-media.js';
import {recordedAt} from './record-time.js';

import {escape as journalEscape} from './ui.js';
import {emoticons} from './emoticons.js';
export {journalEscape};

const marks={'**':'strong','*':'em','++':'u','~~':'s'};
export function webAddress(text){
  if(!/^https:\/\/[^\s<>"\\]+$/i.test(text)||text.length>2048)return '';
  try{
    const url=new URL(text),href=url.href.replaceAll('(','%28').replaceAll(')','%29');
    return url.username||url.password||href.length>2048?'':href;
  }
  catch{return '';}
}

// Only build fixed elements. A literal or incomplete markup delimiter stays text.
function inline(text,mode='read',links=true) {
  const plain=mode==='plain'||mode==='copy', escape=plain?value=>value:journalEscape;
  const pieces=[],stack=[];
  const tokens=/\\[\\*>#.\-+~[\]]|\[((?:\\.|[^\\[\]\n]){1,4096})\]\((https?:\/\/[^\s()]{1,2048})\)|\*{1,3}|\+\+|~~/gi;
  let start=0;
  for(const {0:match,index,1:label,2:url} of text.matchAll(tokens)){
    pieces.push(escape(text.slice(start,index)));
    start=index+match.length;
    if(match.startsWith('\\')){pieces.push(escape(match.slice(1)));continue;}
    if(label){
      const href=links&&webAddress(url);
      if(!href){pieces.push(escape(match));continue;}
      const title=inline(label,mode,false);
      if(plain)pieces.push(mode==='copy'&&title!==href?title+' ('+href+')':title);
      else pieces.push('<a href="'+escape(href)+'" rel="noopener noreferrer">'+title+'</a>');
      continue;
    }
    const flags=match==='***'?(stack.at(-1)?.flag==='**'?['**','*']:stack.at(-1)?.flag==='*'?['*','**']:['**','*']):[match];
    for(const flag of flags){
      const open=stack.at(-1);
      if(open?.flag===flag){
        stack.pop();
        pieces[open.pos]=plain?'':'<'+marks[flag]+'>';
        if(!plain)pieces.push('</'+marks[flag]+'>');
      }else{
        stack.push({flag,pos:pieces.length});
        pieces.push(flag);
      }
    }
  }
  return pieces.join('')+escape(text.slice(start));
}

export function plainText(body){
  return body.split('\n').map(line=>inline(line.replace(/^(?:#{1,3}|[-+*]|\d+\.|>)\s+/,''),'plain')).join('\n');
}
// A plain-text copy still needs list structure and link destinations.
export function textCopy(body){
  return body.split('\n').map(line=>inline(line.replace(/^#{1,3}\s+/,''),'copy')).join('\n');
}
export function displayText(body='',formatted=false){
  return emoticons(formatted?plainText(body):body);
}

function listStart(marker){
  const start=parseInt(marker,10);
  return start>1&&start<=2147483647?' start="'+start+'"':'';
}

// One editable block per authored line, including deliberate empty lines.
export function editableBody(body,formatted){
  if(!body)return '';
  let list='',result='';
  for(const line of body.split(/\r\n?|\n/)){
    const prefix=formatted&&/^(#{1,3}|[-+*]|\d+\.|>)\s+/.exec(line);
    const marker=prefix?.[1]||'';
    const tag=marker.startsWith('#')?'h'+(marker.length+1):marker==='>'?'blockquote':marker?'li':'div';
    const next=tag==='li'?(/\d/.test(marker)?'ol':'ul'):'';
    if(list!==next){
      if(list)result+='</'+list+'>';
      if(next)result+='<'+next+(next==='ol'?listStart(marker):'')+'>';
      list=next;
    }
    const html=formatted?inline(line.slice(prefix?prefix[0].length:0),'edit'):journalEscape(line);
    result+='<'+tag+'>'+(html||'<br>')+'</'+tag+'>';
  }
  return result+(list?'</'+list+'>':'');
}

export function journalBodyHtml(body,formatted) {
  body=emoticons(body);
  if(!formatted){
    const text=body.replace(/\r\n?/g,'\n'), paragraphs=[];
    let start=0;
    // Keep blank lines in the preceding paragraph so authored spacing survives.
    for(const gap of text.matchAll(/\n(?:[ \t]*\n)+/g)){
      const end=gap.index+gap[0].length;
      if(end===text.length||!text.slice(start,gap.index).trim())continue;
      paragraphs.push(text.slice(start,end));
      start=end;
    }
    paragraphs.push(text.slice(start));
    return paragraphs.map(part=>'<p class="journal-literal">'+journalEscape(part)+'</p>').join('');
  }
  const output=[];
  let type='',start='',lines=[];
  function flush() {
    if(!lines.length)return;
    if(type==='ul'||type==='ol')output.push('<'+type+start+'>'+lines.map(line=>'<li>'+inline(line)+'</li>').join('')+'</'+type+'>');
    else output.push('<'+type+'>'+lines.map(line=>inline(line)).join('<br>')+'</'+type+'>');
    lines=[];
  }
  for(const line of body.split(/\r\n?|\n/)){
    if(!line.trim()){flush();continue;}
    const heading=/^(#{1,3})\s+(.+)$/.exec(line);
    const bullet=/^([-+*]|\d+\.)\s+(.+)$/.exec(line);
    const quote=/^>\s?(.*)$/.exec(line);
    if(heading){
      flush();
      const tag='h'+(heading[1].length+1);
      output.push('<'+tag+'>'+inline(heading[2])+'</'+tag+'>');
      continue;
    }
    const next=bullet?(/\d/.test(bullet[1])?'ol':'ul'):quote?'blockquote':'p';
    if(next!==type)flush();
    if(!lines.length)start=next==='ol'?listStart(bullet[1]):'';
    type=next;
    lines.push(bullet?.[2]??quote?.[1]??line);
  }
  flush();
  return output.join('');
}

export function journalDetailsText(entry,attachmentName) {
  return [
    entry.created&&'Recorded '+recordedAt(entry),
    entry.tags?.length&&'Tags '+entry.tags.join(', '),
    ...(entry.attachments||[]).map(attachmentName).filter(Boolean).map(name=>'Attachment '+name)
  ].filter(Boolean);
}

function* articleParts(entry,label,attachmentName,photoSource) {
  const details=journalDetailsText(entry,attachmentName);
  yield '<article><h1>'+journalEscape(emoticons(entry.title||label))+'</h1><p class="journal-meta">'+journalEscape(entry.day)+'</p>';
  if(details.length)yield '<p class="journal-meta">'+details.map(journalEscape).join(' · ')+'</p>';
  const placed=new Set();
  for(const part of mediaParts(entry.body,entry.attachments)){
    if(!part.id){if(part.text)yield journalBodyHtml(part.text,entry.formatted);continue;}
    placed.add(part.id);
    const source=photoSource(part.id),label=journalEscape(attachmentName(part.id)||'Attachment');
    yield source?'<figure><img src="'+journalEscape(source)+'" alt="'+label+'"></figure>':'<p>['+label+']</p>';
  }
  for(const id of entry.attachments||[]){
    if(placed.has(id))continue;
    const source=photoSource(id);
    if(source)yield '<figure><img src="'+journalEscape(source)+'" alt="'+journalEscape(attachmentName(id)||'Attached photo')+'"></figure>';
  }
  yield '</article>';
}

export function journalArticle(entry,label,attachmentName,photoSource=()=>null) {
  return boundedText(articleParts(entry,label,attachmentName,photoSource));
}

// Resolve inline media positions, without sharing files, names or private metadata.
export function sharedJournalArticle({day,title,body,formatted,attachments}) {
  return journalArticle({day,title,body,formatted,attachments},'Journal entry',()=>null);
}

export function journalHtml(entries,kind,attachmentName,photoSource=()=>null) {
  const header='<!doctype html><html lang="en"><meta charset="utf-8">'+
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'; base-uri \'none\'">'+
    '<title>Kritado journal</title><style>body{margin:3rem auto;padding:0 1.2rem;max-width:44rem;font:1rem/1.6 system-ui;color:#192c40}'+
    'article+article{border-top:1px solid #ddd;margin-top:2rem;padding-top:2rem}h1{margin:0}.journal-literal{white-space:pre-wrap;margin:0}'+
    '.journal-meta{color:#536579}blockquote{margin-inline:0;padding-inline:1rem;border-inline-start:2px solid #8096ac}'+
    'img{max-width:100%;height:auto}figure{margin:1rem 0}article{overflow-wrap:anywhere}</style>'+
    '<main>';
  function* parts(){
    yield header;
    for(const entry of entries)yield* articleParts(entry,kind(entry),attachmentName,photoSource);
    yield '</main></html>';
  }
  return boundedText(parts());
}
