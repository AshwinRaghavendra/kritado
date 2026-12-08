// References are inert text unless the attachment belongs to this entry.
const token=/^\[\[file:([A-Za-z0-9:_-]{1,100})\]\]$/gm;
export const mediaToken=id=>'[[file:'+id+']]';
export function mediaParts(body='',attachments=[]) {
  const owned=new Set(attachments),seen=new Set(),parts=[];
  let start=0;
  for(const match of body.matchAll(token)){
    const id=match[1];
    if(!owned.has(id)||seen.has(id))continue;
    parts.push({text:body.slice(start,match.index)},{id});
    seen.add(id);start=match.index+match[0].length;
  }
  parts.push({text:body.slice(start)});
  return parts;
}
export function mediaText(entry,name) {
  return mediaParts(entry.body,entry.attachments).map(part=>part.id?'['+(name(part.id)||'Attachment')+']':part.text).join('');
}
export function mediaFileIds(entry){
  return [...new Set([...(entry?.attachments||[]),...(entry?.history||[]).flatMap(version=>version.attachments||[])])];
}
export function insertMedia(body,id,offset){
  const before=body.slice(0,offset),after=body.slice(offset);
  return before+(before&&!before.endsWith('\n')?'\n':'')+mediaToken(id)+(after.startsWith('\n')?'':'\n')+after;
}
