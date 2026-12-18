import {boundedText} from './phase1.js';
import {mediaParts} from './journal-media.js';
import {recordedAt} from './record-time.js';

const escapes={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};
export const journalEscape=value=>String(value??'').replace(/[&<>"']/g,char=>escapes[char]);

function inline(text) {
  const tokens=/\\[\\*_>#.-]|\*\*[^*\n]+\*\*|\*[^*\n]+\*/g;
  let output='', start=0;
  for(const {0:match,index} of text.matchAll(tokens)){
    output+=journalEscape(text.slice(start,index));
    if(match.startsWith('\\'))output+=journalEscape(match.slice(1));
    else if(match.startsWith('**'))output+='<strong>'+journalEscape(match.slice(2,-2))+'</strong>';
    else output+='<em>'+journalEscape(match.slice(1,-1))+'</em>';
    start=index+match.length;
  }
  return output+journalEscape(text.slice(start));
}

export function journalBodyHtml(body,formatted) {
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
  let type='', lines=[];
  function flush() {
    if(!lines.length)return;
    if(type==='ul'||type==='ol')output.push('<'+type+'>'+lines.map(line=>'<li>'+inline(line)+'</li>').join('')+'</'+type+'>');
    else output.push('<'+type+'>'+lines.map(inline).join('<br>')+'</'+type+'>');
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
  yield '<article><h1>'+journalEscape(entry.title||label)+'</h1><p class="journal-meta">'+journalEscape(entry.day)+'</p>';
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
