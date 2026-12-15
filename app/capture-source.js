// Filter a copy for interpretation only. The reviewer's original message
// stays available if the user wants to keep it or correct the OCR.
const clean=s=>s.replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g,'').trim();
const imageName=s=>s.normalize('NFKC').toLowerCase().replace(/\.(?:png|jpe?g|webp|heic)$/,'').replace(/[ _.-]+/g,' ');
const stamp=String.raw`(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*,?\s+)?(?:\d|today\b|yesterday\b|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d)`;
const generated=new RegExp(String.raw`^(?:(?:shared? )?(?:screen[ _-]?(?:shot|capture)|photo|image)|img|pxl|dsc|google photos)[ :_.–-]*(?:(?:taken|captured|saved|from|on|at)\b[ :.-]*){0,2}[([]?`+stamp,'i');
const fileInfo=/^(?:file ?name|date (?:taken|captured|created|modified)|(?:photo|image|screenshot) (?:taken|captured)|date ?time ?original|exif|capture date)\b/i;
const gallery=/^(?:(?:shared? )?(?:screen ?shot|screen capture|photo|image|media)|(?:shared? (?:from|via) )?(?:google photos|gallery|photos)|share|edit|delete|favo[u]?rites?|more|lens|details|move to trash|add to album)$/i;
const mailHeader=/^(?:(?:from|to|cc|bcc|reply-to|sent|received)\s*:|on .+ wrote:$|(?:no[ -]?reply|unsubscribe|to me)\b)/i;
const timestamp=new RegExp(String.raw`^(?:sent|received|taken|captured|modified|created|saved)(?: on| at)?[ :]+`+stamp,'i');
const mailChrome=/^(?:inbox|reply|reply all|forward|show details|(?:\d+\s+)?(?:minutes?|hours?|days?|weeks?) ago)$/i;
const sender=new RegExp(String.raw`^(?:[^<>]{0,70}<)?[^\s<>@]+@[^\s<>@]+>?(?:$|[ ,·-]+`+stamp+')','i');
const headerDate=new RegExp(String.raw`^(?:date\s*:\s*)?`+stamp,'i');
const rangeDate=new RegExp('^(?:from|to)\\s*:\\s*'+stamp,'i');
const senderDate=new RegExp(String.raw`\b`+stamp,'i');
const captureLabel=/^(?:date taken|date captured|captured on|screenshot|(?:shared? (?:from|via) )?(?:google photos|gallery|photos))[: ]*$/i;
const statusTime=/^\d{1,2}:\d{2}(?:\s*[ap]\.?m\.?)?(?:\s+(?:[^\w\s]+|\d{1,3}%?|[45]G|LTE))*$/i;

export function captureSource(body,subject='',filename=''){
  const file=filename&&imageName(clean(filename).split(/[\\/]/).pop());
  function useful(line){
    if(!line||file&&imageName(line)===file)return false;
    if(rangeDate.test(line))return true;
    if(generated.test(line.replace(/^name\s*:\s*/i,''))||fileInfo.test(line)||timestamp.test(line))return false;
    if(mailHeader.test(line)||mailChrome.test(line)||sender.test(line))return false;
    if(/^(?:content|file):\/\/\S+$/i.test(line)||/^\S+\.(?:png|jpe?g|webp|heic)$/i.test(line))return false;
    return !gallery.test(line);
  }
  const lines=body.split(/\r\n?|\n/).map(clean).filter(Boolean);
  const kept=[];
  for(const [i,raw] of lines.entries()){
    const line=raw.replace(/^subject\s*:\s*/i,'');
    if(!useful(line)||(!kept.length&&statusTime.test(line)))continue;
    const before=lines[i-1]||'',after=lines[i+1]||'';
    // Bare dates are content unless adjacent labels identify their source.
    // A booking can have its own Date: field, even inside a forwarded email.
    if(raw===line){
      if(/^to me\b/i.test(after)&&senderDate.test(line))continue;
      if(headerDate.test(line)&&(captureLabel.test(before)||/^subject\s*:/i.test(after)||
        /^from\s*:|^no[ -]?reply\b/i.test(before)||sender.test(before)||/\(\d+ (?:minutes?|hours?|days?) ago\)$/i.test(line)))continue;
    }
    kept.push(line);
  }
  const title=clean(subject).replace(/^subject\s*:\s*/i,'');
  return {body:kept.join('\n'),subject:useful(title)&&!statusTime.test(title)?title:''};
}
