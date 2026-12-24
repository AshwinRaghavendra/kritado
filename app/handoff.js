import {dayKey, shiftDay, validDay, dateOf,localMomentAt} from './model.js';
import {boundedText,localMoment} from './phase1.js';
import {textCopy} from './journal-format.js';
export {boundedText as joinJournalExport};

const dateLine=date=>date.replaceAll('-','');
const stamp=time=>new Date(time).toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z');
const text=value=>value.replace(/[\u0000-\u0008\u000B-\u000C\u000E-\u001F\u007F]/g,'')
  .replaceAll('\\','\\\\').replace(/\r\n|\r|\n/g,'\\n').replaceAll(',','\\,').replaceAll(';','\\;');

export function calendarChoices(task) {
  const choices=[];
  if(validDay(task.planned)){
    const source=task.calendarStart, useSource=source&&source.local===task.planned+'T'+task.plannedTime;
    const original=useSource?new Date(source.instant):null;
    choices.push({key:'plan',label:original?'Imported event · '+source.zone:'Planned date',
      date:original?dayKey(original):task.planned,time:original?original.toTimeString().slice(0,5):task.plannedTime||'',
      length:task.duration||30,...(original?{instant:source.instant}:{})});
  }
  if(validDay(task.due))choices.push({key:'due',label:'Deadline',date:task.due,time:task.dueTime||'',length:30});
  const reminders=[...new Set([task.reminder,...(task.extraReminders||[])].filter(localMoment))];
  reminders.forEach((raw,index)=>{
    const alarm=task.calendarAlarms?.find(item=>item.local===raw);
    const time=alarm?localMomentAt(alarm.instant):raw;
    choices.push({key:index?'reminder-'+index:'reminder',
      label:reminders.length===1?'Reminder time':'Reminder · '+time.replace('T',' '),date:time.slice(0,10),time:time.slice(11),length:30,
      ...(alarm?{instant:alarm.instant}:{})});
  });
  choices.push({key:'custom',label:'Choose a date',date:dayKey(),time:'',length:30});
  return choices;
}

export function eventDetails(task, fields) {
  const title=String(fields.title||'').trim();
  const date=fields.date, allDay=fields.allDay===true;
  if(!title||title.length>500||/[\r\n\u0000]/.test(title))throw new Error('Enter a one-line event title.');
  if(!validDay(date))throw new Error('Choose a valid date.');
  const tomorrow=shiftDay(date,1);
  const time=allDay?'00:00':fields.time, length=Number(fields.length);
  const local=date+'T'+time;
  if(!localMoment(local)||!validDay(tomorrow))throw new Error('Choose a valid event date and time.');
  if(!allDay&&(!Number.isInteger(length)||length<1||length>1440))throw new Error('Set a duration from 1 minute to 24 hours.');
  const preset=fields.preset?calendarChoices(task).find(item=>item.key===fields.preset):null;
  const sameInstant=!allDay&&preset?.instant!=null&&preset.date===date&&preset.time===time;
  const start=new Date(sameInstant?preset.instant:local), end=allDay?new Date(tomorrow+'T00:00'):new Date(start.getTime()+length*60000);
  const resultingTime=start.toTimeString().slice(0,5);
  if(!Number.isFinite(end.valueOf())||(!allDay&&(dayKey(start)!==date||resultingTime!==time))) {
    throw new Error('That local time does not occur on this date. Choose another time.');
  }
  const alert=['0','5','15','30','60','1440'].includes(fields.alert)?Number(fields.alert):null;
  return {uid:task.id+'@kritado.local',title,date,endDate:tomorrow,allDay,start:start.valueOf(),end:end.valueOf(),alert,
    notes:fields.notes?(task.notes||'').slice(0,40000):''};
}

function foldLine(line) {
  let result='', length=0;
  for(const char of line) {
    const code=char.codePointAt(0);
    const bytes=code<=0x7f?1:code<=0x7ff?2:code<=0xffff?3:4;
    if(length+bytes>75){result+='\r\n ';length=1;}
    result+=char;length+=bytes;
  }
  return result;
}

export function calendarFile(event,created=Date.now()) {
  const start=event.allDay?'DTSTART;VALUE=DATE:'+dateLine(event.date):'DTSTART:'+stamp(event.start);
  const end=event.allDay?'DTEND;VALUE=DATE:'+dateLine(event.endDate):'DTEND:'+stamp(event.end);
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Kritado//Offline Tasks//EN','BEGIN:VEVENT',
    'UID:'+text(event.uid),'DTSTAMP:'+stamp(created),start,end,'SUMMARY:'+text(event.title)];
  if(event.notes)lines.push('DESCRIPTION:'+text(event.notes));
  if(event.alert!==null)lines.push('BEGIN:VALARM','ACTION:DISPLAY','DESCRIPTION:'+text(event.title),
    'TRIGGER:'+(event.alert===0?'PT0M':'-PT'+event.alert+'M'),'END:VALARM');
  return [...lines,'END:VEVENT','END:VCALENDAR'].map(foldLine).join('\r\n')+'\r\n';
}

// A template's inert document keeps pasted markup detached from the app and network.
function sharedHtmlText(html){
  let count=0;
  for(let i=html.indexOf('<');i!==-1;i=html.indexOf('<',i+1)){
    if(++count>20000)throw new Error('This message is too complex to import. Share a shorter excerpt.');
  }
  const template=document.createElement('template');
  template.innerHTML=html.replace(/<br\s*\/?>|<\/(?:div|p|li|tr)>/gi,'\n');
  template.content.querySelectorAll('script,style,template,head').forEach(el=>el.remove());
  return template.content.textContent.trim();
}

function decodeMailPart(raw,encoding,charset){
  if(!/^(base64|quoted-printable)$/i.test(encoding))return raw;
  let bytes;
  if(/^base64$/i.test(encoding))bytes=Uint8Array.from(atob(raw.replace(/\s+/g,'')),c=>c.charCodeAt(0));
  else bytes=Uint8Array.from(raw.replace(/=\r?\n/g,'').replace(/=([0-9a-f]{2})/ig,(_,hex)=>String.fromCharCode(parseInt(hex,16))),c=>c.charCodeAt(0));
  return new TextDecoder(charset||'utf-8').decode(bytes);
}

function readSharedMail(raw){
  let parts=0,subject='',plain='',html='';
  function read(part,depth){
    if(++parts>128||depth>8)throw new Error('This message has too many MIME parts.');
    const split=/\r?\n\r?\n/.exec(part);
    if(!split||split.index>64000)throw new Error('The email headers could not be read.');
    const headers=new Map();
    for(const line of part.slice(0,split.index).replace(/\r?\n[ \t]+/g,' ').split(/\r?\n/)){
      const at=line.indexOf(':');
      if(at>0)headers.set(line.slice(0,at).toLowerCase(),line.slice(at+1).trim());
    }
    if(!depth)subject=(headers.get('subject')||'').replace(/=\?([^? ]+)\?([bq])\?([^?]+)\?=/ig,(_,cs,en,value)=>
      decodeMailPart(en.toLowerCase()==='q'?value.replaceAll('_',' '):value,en.toLowerCase()==='b'?'base64':'quoted-printable',cs));
    if(/^attachment\b/i.test(headers.get('content-disposition')||''))return;
    const type=headers.get('content-type')||'text/plain',body=part.slice(split.index+split[0].length);
    if(/^multipart\//i.test(type)){
      const boundary=/;\s*boundary\s*=\s*(?:"([^"]+)"|([^;\s]+))/i.exec(type);
      const token=boundary?.[1]||boundary?.[2];
      if(!token||token.length>70)throw new Error('The email has an unreadable multipart boundary.');
      const marker='--'+token, lines=body.split(/\r?\n/);
      let start=-1;
      for(let i=0;i<lines.length;i++){
        const value=lines[i].trimEnd();
        if(value!==marker&&value!==marker+'--')continue;
        if(start>=0)read(lines.slice(start,i).join('\n'),depth+1);
        if(value===marker+'--')break;
        start=i+1;
      }
    }else if(/^text\/(?:plain|html)\b/i.test(type)){
      const charset=/;\s*charset\s*=\s*"?([^;"\s]+)/i.exec(type)?.[1];
      const content=decodeMailPart(body,headers.get('content-transfer-encoding')||'',charset).trim();
      if(/^text\/plain\b/i.test(type)&&!plain)plain=content;
      if(/^text\/html\b/i.test(type)&&!html)html=content;
    }
  }
  read(raw,0);
  return {subject,text:plain||(html?sharedHtmlText(html):'')};
}

export function sharedContent(input){
  const mime=String(input.mime||'text/plain').split(';')[0].toLowerCase();
  let subject=String(input.subject||''),text=String(input.text||'');
  if(text.length>2*1024*1024)throw new Error('Share a message or calendar file smaller than 2 MB.');
  if(mime==='text/calendar'||mime==='application/ics'||/^BEGIN:VCALENDAR(?:\r?\n|$)/i.test(text.trimStart()))return {calendar:text};
  if(mime==='message/rfc822'){
    const mail=readSharedMail(text);subject=mail.subject||subject;text=mail.text;
  }else if(mime==='text/html')text=sharedHtmlText(text);
  if(typeof input.comment==='string'&&input.comment.trim()&&input.comment.trim()!==text.trim())text=input.comment.trim()+'\n'+text;
  text=text.replace(/\r\n?/g,'\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g,'').trim();
  subject=subject.replace(/[\u0000-\u001F\u007F]+/g,' ').trim();
  if(text.length>40000)throw new Error('This share exceeds 40,000 characters. Share a shorter excerpt.');
  return {title:(subject||text.split('\n')[0]||input.file?.name||'').slice(0,160),body:text};
}

export function httpsLink(raw) {
  const value=String(raw||'').trim();
  if(!value||value.length>2048||/[\s\u0000-\u001f]/.test(value))return null;
  try{
    const url=new URL(value);
    return url.protocol==='https:'&&!url.username&&!url.password?url:null;
  }catch{return null;}
}

let localZone;
const zoneFormats=new Map();
export function sourceMoment(value,params) {
  const zone=/(?:^|;)TZID=(?:"([^"]+)"|([^;]+))/i.exec(params);
  const timeZone=zone?.[1]||zone?.[2];
  if(timeZone&&(timeZone.length>80||!/^[A-Za-z0-9_+-]+(?:\/[A-Za-z0-9_+-]+)*$/.test(timeZone)))return null;
  const m=/^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)(Z)?)?$/i.exec(value);
  if(!m)return null;
  const day=m[1]+'-'+m[2]+'-'+m[3];
  if(!validDay(day))return null;
  if(!m[4])return {day,time:'',stamp:null,foreign:false};
  const local=day+'T'+m[4]+':'+m[5];
  if(!localMoment(local)||Number(m[6])>59)return null;
  const foreign=timeZone?timeZone!==localZone:!!m[7]&&!['UTC','Etc/UTC'].includes(localZone);
  if(timeZone&&m[7])return null;
  let date;
  if(timeZone){
    try{
      let format=zoneFormats.get(timeZone);
      if(!format){
        format=new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit',
          hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
        if(zoneFormats.size<32)zoneFormats.set(timeZone,format);
      }
      const expected=Date.parse(local+':'+m[6]+'Z');
      const offsetAt=instant=>{
        const p=Object.fromEntries(format.formatToParts(instant).map(part=>[part.type,part.value]));
        return Date.parse(p.year.padStart(4,'0')+'-'+p.month+'-'+p.day+'T'+p.hour+':'+p.minute+':'+p.second+'Z')-instant;
      };
      // RFC 5545 uses the earlier occurrence of a duplicated hour and the
      // pre-transition offset for a civil time inside a spring-forward gap.
      const before=offsetAt(expected-86400000), after=offsetAt(expected+86400000);
      const candidates=[expected-before,expected-after].sort((a,b)=>a-b);
      const instant=before===after?candidates[0]:candidates.find(at=>at+offsetAt(at)===expected);
      date=new Date(instant??expected-before);
    }catch{return null;}
  }else{
    date=new Date(local+':'+m[6]+(m[7]?'Z':''));
    if(!m[7]&&(dayKey(date)!==day||date.toTimeString().slice(0,5)!==local.slice(11)))return null;
  }
  if(!date||!Number.isFinite(date.valueOf())||!validDay(dayKey(date)))return null;
  return {day:dayKey(date),time:date.toTimeString().slice(0,5),stamp:date.getTime(),foreign,
    zone:timeZone||(m[7]?'UTC':'')};
}

function durationMinutes(value){
  const m=/^([+-]?)P(?:(\d{1,3})W|(?:(\d{1,3})D)?(?:T(?:(\d{1,5})H)?(?:(\d{1,5})M)?)?)$/.exec(value||'');
  if(!m||!m.slice(2).some(Boolean))return null;
  return (m[1]==='-'?-1:1)*(Number(m[2]||0)*10080+Number(m[3]||0)*1440+Number(m[4]||0)*60+Number(m[5]||0));
}
function calendarRepeat(rule,base){
  if(!rule||rule.length>512||!base||base.foreign)return null;
  const names=['MO','TU','WE','TH','FR','SA','SU'];
  const allowed=['FREQ','INTERVAL','COUNT','UNTIL','BYDAY','WKST'];
  const parts=rule.toUpperCase().split(';').map(part=>part.split('='));
  if(parts.some(([name,value,...extra])=>!allowed.includes(name)||!value||extra.length)||
    new Set(parts.map(([name])=>name)).size!==parts.length)return null;
  const {FREQ,INTERVAL,COUNT,UNTIL,BYDAY,WKST}=Object.fromEntries(parts);
  const repeat=FREQ?.toLowerCase();
  const interval=Number(INTERVAL||1), repeatCount=Number(COUNT||0);
  if(!['daily','weekly','monthly','yearly'].includes(repeat)||!Number.isInteger(interval)||interval<1||interval>99||
    !Number.isInteger(repeatCount)||repeatCount<0||repeatCount>1000000||(COUNT&&repeatCount===0)||(COUNT&&UNTIL)||
    (WKST&&!names.includes(WKST)))return null;
  const repeatDays=BYDAY?[...new Set(BYDAY.split(','))].map(day=>names.indexOf(day)+1):[];
  const until=UNTIL?sourceMoment(UNTIL,''):null;
  const weekday=(dateOf(base.day).getDay()+6)%7+1;
  if((repeat==='monthly'&&Number(base.day.slice(8))>28)||(repeat==='yearly'&&base.day.endsWith('-02-29')))return null;
  if((UNTIL&&(!until||until.day<base.day))||
    (repeatDays.length&&(repeat!=='weekly'||repeatDays.includes(0)||!repeatDays.includes(weekday)||(WKST&&WKST!=='MO'&&interval>1))))return null;
  return {repeat,interval,repeatCount,repeatDays,repeatUntil:until?.day||''};
}
function calendarReminder(alarm,start,end){
  if((alarm.get('ACTION')?.[0]||'').toUpperCase()!=='DISPLAY'||alarm.has('REPEAT'))return '';
  const [trigger,params]=alarm.get('TRIGGER')||[];
  if(!trigger)return '';
  const minutes=durationMinutes(trigger);
  if(minutes===null){
    const at=sourceMoment(trigger,params);
    return at?.time?{local:at.day+'T'+at.time,...(at.zone?{instant:at.stamp}:{})}:null;
  }
  const base=/;RELATED=END(?:;|$)/i.test(params)?end:start;
  if(!base||Math.abs(minutes)>31*1440)return '';
  const stamp=base.stamp??new Date(base.day+'T00:00').getTime();
  const instant=stamp+minutes*60000,local=localMomentAt(instant);
  return localMoment(local)?{local,...(base.zone?{instant}:{})}:null;
}
function readCalendarRecord(kind,fields,alarms) {
  const textValue=key=>fields.get(key)?.[0].replace(/\\([nN,;\\])/g,(_,c)=>/[nN]/.test(c)?'\n':c)||'';
  const title=textValue('SUMMARY').replace(/\s+/g,' ').trim(), notes=textValue('DESCRIPTION');
  const uid=fields.get('UID')?.[0].trim()||'';
  if(!title||title.length>500||notes.length>40000||!uid||uid.length>1024||
    fields.has('RECURRENCE-ID')||fields.get('STATUS')?.[0].toUpperCase()==='CANCELLED')return null;
  const moment=key=>fields.has(key)?sourceMoment(...fields.get(key)):null;
  const start=moment('DTSTART'), due=moment('DUE'), end=moment('DTEND');
  if((fields.has('DTSTART')&&!start)||(fields.has('DUE')&&!due)||(kind==='VEVENT'&&!start))return null;
  const span=fields.get('DURATION')?.[0];
  const minutes=start?.time&&end?.time?Math.round((end.stamp-start.stamp)/60000):durationMinutes(span);
  const duration=minutes>0&&minutes<=1440?minutes:0;
  const completed=moment('COMPLETED')?.stamp||0;
  const rule=fields.get('RRULE')?.[0];
  const repeat=fields.has('RDATE')||fields.has('EXDATE')||(due&&start&&due.day!==start.day)?null:calendarRepeat(rule,due||start);
  const alarmEnd=end||due||(start?.time&&duration?{...start,stamp:start.stamp+duration*60000}:null);
  const alerts=alarms.map(alarm=>calendarReminder(alarm,start||due,alarmEnd));
  const byTime=new Map(alerts.filter(Boolean).map(alarm=>[alarm.local,alarm]));
  const reminders=[...byTime.keys()].sort();
  const calendarAlarms=reminders.slice(0,5).map(key=>byTime.get(key)).filter(alarm=>alarm.instant!=null);
  const unsupported=['RDATE','EXDATE','URL','ATTACH','LOCATION'].some(key=>fields.has(key))||
    (rule&&!repeat)||(span&&!duration)||alerts.some(at=>!at)||reminders.length>5||fields.has('EXCESS-ALARMS')||
    (fields.has('DTEND')&&!duration&&(!end||Boolean(start?.time)||end.day!==shiftDay(start?.day||end.day,1)))||
    (fields.has('COMPLETED')&&!completed);
  const priority=fields.get('PRIORITY')?.[0];
  return {uid,unsupported:Boolean(unsupported),task:{title,notes,planned:start?.day||'',plannedTime:start?.time||'',duration,
    ...(start?.zone?{calendarStart:{instant:start.stamp,local:start.day+'T'+start.time,zone:start.zone}}:{}),
    ...(calendarAlarms.length?{calendarAlarms}:{}),
    due:due?.day||'',dueTime:due?.time||'',completed,priority:/^[1-4]$/.test(priority||''),
    reminder:reminders[0]||'',extraReminders:reminders.slice(1,5),...repeat}};
}

const eventProperties=new Set(['UID','SUMMARY','DESCRIPTION','RECURRENCE-ID','STATUS','DTSTART','DUE','DTEND','DURATION','COMPLETED',
  'RRULE','RDATE','EXDATE','URL','ATTACH','LOCATION','PRIORITY']);
const alarmProperties=new Set(['ACTION','REPEAT','TRIGGER']);
export function readCalendarFile(raw) {
  localZone=Intl.DateTimeFormat().resolvedOptions().timeZone;
  if(raw.length>2*1024*1024)throw new Error('Choose a calendar file under 2 MB.');
  const lines=raw.replace(/(?:\r\n|\n|\r)[ \t]/g,'').matchAll(/[^\r\n]+/g);
  const stack=[], records=[];
  let fields=null, alarms=[], alarm=null, opened=false, closed=false, skipped=0, total=0;
  const malformed=()=>new Error('Choose a complete iCalendar file.');
  for(const [line] of lines){
    if(!line.trim())continue;
    const boundary=/^(BEGIN|END):([A-Z0-9-]+)$/i.exec(line);
    if(boundary){
      const type=boundary[2].toUpperCase();
      if(boundary[1].toUpperCase()==='BEGIN'){
        if(!stack.length){
          if(type!=='VCALENDAR'||opened||closed)throw malformed();
          opened=true;
        }else if(stack.length===1&&(type==='VEVENT'||type==='VTODO')){
          if(++total>2000)throw new Error('Import at most 2,000 calendar entries at a time.');
          fields=new Map();alarms=[];
        }else if(stack.length===2&&fields&&type==='VALARM'){
          if(alarms.length<32){alarm=new Map();alarms.push(alarm);}
          else fields.set('EXCESS-ALARMS',['','']);
        }
        if(stack.length>=12)throw malformed();
        stack.push(type);
      }else{
        if(stack.pop()!==type)throw malformed();
        if(stack.length===2)alarm=null;
        if(stack.length===1&&fields){
          const item=readCalendarRecord(type,fields,alarms);
          if(item)records.push(item);else skipped++;
          fields=null;
        }
        if(!stack.length)closed=true;
      }
      continue;
    }
    if(!stack.length)throw malformed();
    const properties=stack.length===2?fields:stack.length===3?alarm:null;
    if(!properties)continue;
    const header=/^([A-Z0-9-]+)([;:])/i.exec(line);
    if(!header)continue;
    const name=header[1].toUpperCase();
    if(!(properties===alarm?alarmProperties:eventProperties).has(name)||properties.has(name))continue;
    // Scan quoted parameters once. Only an unquoted colon starts their value.
    let colon=name.length, quoted=false;
    while(colon<line.length){
      if(line[colon]==='"')quoted=!quoted;
      else if(line[colon]===':'&&!quoted)break;
      colon++;
    }
    if(colon<line.length)properties.set(name,[line.slice(colon+1),line.slice(name.length,colon)]);
  }
  if(!closed||stack.length)throw malformed();
  return {records,skipped};
}

function taskNoteFields(task, list, section) {
  const status=task.deleted?'In Trash':task.completed?'Completed':task.skipped?'Skipped':'Open';
  const fields=[['Status',status]];
  if(list)fields.push(['List',list+(section?' / '+section:'')]);
  else if(section)fields.push(['Section',section]);
  if(task.planned)fields.push(['Planned',task.planned+(task.plannedTime?' '+task.plannedTime:'')]);
  if(task.due)fields.push(['Due',task.due+(task.dueTime?' '+task.dueTime:'')]);
  if(task.tags?.length)fields.push(['Tags',task.tags.join(', ')]);
  return fields;
}

const attachmentNames=(task, name)=>(task.attachments||[]).map(name).filter(Boolean);

export function taskNotesText(tasks, listName, attachmentName, sectionName=t=>t.section) {
  function* parts(){
    yield 'Kritado task export\n\n';
    let separator='';
    for(const task of tasks){
      const lines=[task.title,...taskNoteFields(task,listName(task.listId),sectionName(task)).map(([key,value])=>key+': '+value)];
      if(task.notes)lines.push('', 'Notes', task.notesFormatted?textCopy(task.notes):task.notes);
      if(task.steps?.length)lines.push('', 'Checklist', ...task.steps.map(step=>(step.done?'[x] ':'[ ] ')+step.text));
      const names=attachmentNames(task,attachmentName);
      if(names.length)lines.push('', 'Attachment names', ...names.map(name=>'- '+name));
      lines.push('', '--------------------', '');
      yield separator+lines.join('\n');separator='\n';
    }
  }
  return boundedText(parts());
}

const markdownText=value=>value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  .replace(/[\\\x60*_\[\]#~|]/g,'\\$&');

function markdownNotes(notes) {
  return notes.split(/\r\n?|\n/).map(line=>markdownText(line)
    .replace(/^[ \t]+/g,prefix=>prefix.replaceAll(' ','&#32;').replaceAll('\t','&#9;'))
    .replace(/^[-+=]/,'\\$&')
    .replace(/^(\d+)([.)])(?=[ \t])/,'$1\\$2')).join('  \n');
}

export function journalText(entries,markdown,kind,details=()=>[]) {
  function* lines(){
    yield (markdown?'# ':'')+'Kritado journal';yield '';
    let day='';
    for(const entry of entries){
      if(entry.day!==day){
        day=entry.day;
        yield (markdown?'## ':'')+day;yield '';
      }
      const title=entry.title||kind(entry),meta=details(entry);
      yield (markdown?'### ':'')+(markdown?markdownText(title.replace(/[\r\n]+/g,' ')):title);yield '';
      if(meta.length){
        for(const line of meta)yield markdown?markdownNotes(line):line;
        yield '';
      }
      yield markdown?markdownNotes(entry.body):entry.formatted?textCopy(entry.body):entry.body;yield '';
    }
  }
  return boundedText(lines(),'\n');
}

export function taskNotesMarkdown(tasks, listName, attachmentName, sectionName=t=>t.section) {
  const groups=new Map();
  for(const task of tasks){
    if(!groups.has(task.listId))groups.set(task.listId,[]);
    groups.get(task.listId).push(task);
  }
  const inline=value=>markdownText(value.replace(/[\r\n]+/g,' '));
  function* parts(){
    yield '# Kritado task export\n';
    for(const [id,group] of groups){
      yield '## '+inline(listName(id))+'\n';
      for(const task of group){
        const lines=['### '+inline(task.title), '',...taskNoteFields(task,'',sectionName(task)).map(([key,value])=>'- **'+key+'** '+inline(value)), ''];
        if(task.notes)lines.push('#### Notes', '', markdownNotes(task.notes), '');
        if(task.steps?.length)lines.push('#### Checklist', '', ...task.steps.map(step=>'- '+(step.done?'[x] ':'[ ] ')+inline(step.text)), '');
        const names=attachmentNames(task,attachmentName);
        if(names.length)lines.push('#### Attachment names', '', ...names.map(name=>'- '+inline(name)), '');
        yield lines.join('\n');
      }
    }
  }
  return boundedText(parts(),'\n');
}
