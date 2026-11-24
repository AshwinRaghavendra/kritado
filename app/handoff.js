import {MAX_BACKUP,dayKey, shiftDay, validDay, dateOf} from './model.js';
import {localMoment} from './phase1.js';

const dateLine=date=>date.replaceAll('-','');
const stamp=time=>new Date(time).toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z');
const text=value=>value.replace(/[\u0000-\u0008\u000B-\u000C\u000E-\u001F\u007F]/g,'')
  .replaceAll('\\','\\\\').replace(/\r\n|\r|\n/g,'\\n').replaceAll(',','\\,').replaceAll(';','\\;');

export function calendarChoices(task) {
  const choices=[];
  if(validDay(task.planned))choices.push({key:'plan',label:'Planned date',date:task.planned,time:task.plannedTime||'',length:task.duration||30});
  if(validDay(task.due))choices.push({key:'due',label:'Deadline',date:task.due,time:task.dueTime||'',length:30});
  const reminders=[...new Set([task.reminder,...(task.extraReminders||[])].filter(localMoment))];
  reminders.forEach((time,index)=>choices.push({key:index?'reminder-'+index:'reminder',
    label:reminders.length===1?'Reminder time':'Reminder · '+time.replace('T',' '),date:time.slice(0,10),time:time.slice(11),length:30}));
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
  const start=new Date(local), end=allDay?new Date(tomorrow+'T00:00'):new Date(start.getTime()+length*60000);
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

export function httpsLink(raw) {
  const value=String(raw||'').trim();
  if(!value||value.length>2048||/[\s\u0000-\u001f]/.test(value))return null;
  try{
    const url=new URL(value);
    return url.protocol==='https:'&&!url.username&&!url.password?url:null;
  }catch{return null;}
}

const localZone=Intl.DateTimeFormat().resolvedOptions().timeZone;
const zoneFormats=new Map();
function sourceMoment(value,params) {
  const zone=/(?:^|;)TZID=(?:"([^"]+)"|([^;]+))/i.exec(params);
  const timeZone=zone?.[1]||zone?.[2];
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
  if(timeZone&&foreign){
    try{
      let format=zoneFormats.get(timeZone);
      if(!format){
        format=new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit',
          hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
        if(zoneFormats.size<32)zoneFormats.set(timeZone,format);
      }
      const expected=Date.parse(local+':'+m[6]+'Z');
      let stamp=expected;
      for(let i=0;i<3;i++){
        const p=Object.fromEntries(format.formatToParts(stamp).map(part=>[part.type,part.value]));
        const offset=expected-Date.parse(p.year.padStart(4,'0')+'-'+p.month+'-'+p.day+'T'+p.hour+':'+p.minute+':'+p.second+'Z');
        if(offset===0){date=new Date(stamp);break;}
        stamp+=offset;
      }
    }catch{return null;}
  }else{
    date=new Date(local+':'+m[6]+(m[7]?'Z':''));
    if(!m[7]&&(dayKey(date)!==day||date.toTimeString().slice(0,5)!==local.slice(11)))return null;
  }
  if(!date||!Number.isFinite(date.valueOf())||!validDay(dayKey(date)))return null;
  return {day:dayKey(date),time:date.toTimeString().slice(0,5),stamp:date.getTime(),foreign};
}

function durationMinutes(value){
  const m=/^([+-]?)P(?:(\d{1,3})W|(?:(\d{1,3})D)?(?:T(?:(\d{1,5})H)?(?:(\d{1,5})M)?)?)$/.exec(value||'');
  if(!m||!m.slice(2).some(Boolean))return null;
  return (m[1]==='-'?-1:1)*(Number(m[2]||0)*10080+Number(m[3]||0)*1440+Number(m[4]||0)*60+Number(m[5]||0));
}
function calendarRepeat(rule,base){
  if(!rule||!base||base.foreign)return null;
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
    return at?.time?at.day+'T'+at.time:'';
  }
  const base=/;RELATED=END(?:;|$)/i.test(params)?end:start;
  if(!base||Math.abs(minutes)>31*1440)return '';
  const stamp=base.stamp??new Date(base.day+'T00:00').getTime();
  const at=new Date(stamp+minutes*60000);
  const result=dayKey(at)+'T'+at.toTimeString().slice(0,5);
  return localMoment(result)?result:'';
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
  const alerts=alarms.map(alarm=>calendarReminder(alarm,start||due,end||due));
  const reminders=[...new Set(alerts.filter(Boolean))].sort();
  const unsupported=['RDATE','EXDATE','URL','ATTACH','LOCATION'].some(key=>fields.has(key))||
    (rule&&!repeat)||(span&&!duration)||alerts.some(at=>!at)||reminders.length>5||fields.has('EXCESS-ALARMS')||
    (fields.has('DTEND')&&!duration&&(!end||Boolean(start?.time)||end.day!==shiftDay(start?.day||end.day,1)))||
    (fields.has('COMPLETED')&&!completed);
  const priority=fields.get('PRIORITY')?.[0];
  return {uid,unsupported:Boolean(unsupported),task:{title,notes,planned:start?.day||'',plannedTime:start?.time||'',duration,
    due:due?.day||'',dueTime:due?.time||'',completed,priority:/^[1-4]$/.test(priority||''),
    reminder:reminders[0]||'',extraReminders:reminders.slice(1,5),...repeat}};
}

export function readCalendarFile(raw) {
  if(raw.length>2*1024*1024)throw new Error('Choose a calendar file under 2 MB.');
  const lines=raw.replace(/(?:\r\n|\n|\r)[ \t]/g,'').split(/\r\n|\n|\r/);
  const stack=[], records=[];
  let fields=null, alarms=[], alarm=null, opened=false, closed=false, skipped=0, total=0;
  const malformed=()=>new Error('Choose a complete iCalendar file.');
  for(const line of lines){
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
    // Parameters can contain quoted colons. Only a colon outside quotes starts the value.
    const property=/^([A-Z0-9-]+)((?:[^:"]|"[^"]*")*):(.*)$/i.exec(line);
    if(property&&!properties.has(property[1].toUpperCase()))properties.set(property[1].toUpperCase(),[property[3],property[2]]);
  }
  if(!closed||stack.length)throw malformed();
  return {records,skipped};
}

function taskNoteFields(task, list) {
  const status=task.deleted?'In Trash':task.completed?'Completed':task.skipped?'Skipped':'Open';
  const fields=[['Status',status]];
  if(list)fields.push(['List',list+(task.section?' / '+task.section:'')]);
  else if(task.section)fields.push(['Section',task.section]);
  if(task.planned)fields.push(['Planned',task.planned+(task.plannedTime?' '+task.plannedTime:'')]);
  if(task.due)fields.push(['Due',task.due+(task.dueTime?' '+task.dueTime:'')]);
  if(task.tags?.length)fields.push(['Tags',task.tags.join(', ')]);
  return fields;
}

const attachmentNames=(task, name)=>(task.attachments||[]).map(name).filter(Boolean);

export function taskNotesText(tasks, listName, attachmentName) {
  const lines=[];
  for(const task of tasks){
    lines.push(task.title, ...taskNoteFields(task,listName(task.listId)).map(([key,value])=>key+': '+value));
    if(task.notes)lines.push('', 'Notes', task.notes);
    if(task.steps?.length)lines.push('', 'Checklist', ...task.steps.map(step=>(step.done?'[x] ':'[ ] ')+step.text));
    const names=attachmentNames(task,attachmentName);
    if(names.length)lines.push('', 'Attachment names', ...names.map(name=>'- '+name));
    lines.push('', '--------------------', '');
  }
  return 'Kritado task export\n\n'+lines.join('\n');
}

const markdownText=value=>value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  .replace(/[\\\x60*_\[\]#~|]/g,'\\$&');

function markdownNotes(notes) {
  return notes.split(/\r\n?|\n/).map(line=>markdownText(line)
    .replace(/^[ \t]+/g,prefix=>prefix.replaceAll(' ','&#32;').replaceAll('\t','&#9;'))
    .replace(/^[-+=]/,'\\$&')
    .replace(/^(\d+)([.)])(?=[ \t])/,'$1\\$2')).join('  \n');
}

export function joinJournalExport(parts,separator='',limit=MAX_BACKUP) {
  const encoder=new TextEncoder(), chunks=[];
  const separatorBytes=encoder.encode(separator).byteLength;
  let remaining=limit;
  for(const part of parts){
    if(chunks.length)remaining-=separatorBytes;
    remaining-=encoder.encode(part).byteLength;
    if(remaining<0)throw new Error('This export is too large. Choose a shorter date range.');
    chunks.push(part);
  }
  return chunks.join(separator);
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
      yield markdown?markdownNotes(entry.body):entry.body;yield '';
    }
  }
  return joinJournalExport(lines(),'\n');
}

export function taskNotesMarkdown(tasks, listName, attachmentName) {
  const groups=new Map();
  for(const task of tasks){
    if(!groups.has(task.listId))groups.set(task.listId,[]);
    groups.get(task.listId).push(task);
  }
  const inline=value=>markdownText(value.replace(/[\r\n]+/g,' '));
  const lines=['# Kritado task export', ''];
  for(const [id,group] of groups){
    lines.push('## '+inline(listName(id)), '');
    for(const task of group){
      lines.push('### '+inline(task.title), '');
      lines.push(...taskNoteFields(task).map(([key,value])=>'- **'+key+'** '+inline(value)), '');
      if(task.notes)lines.push('#### Notes', '', markdownNotes(task.notes), '');
      if(task.steps?.length)lines.push('#### Checklist', '', ...task.steps.map(step=>'- '+(step.done?'[x] ':'[ ] ')+inline(step.text)), '');
      const names=attachmentNames(task,attachmentName);
      if(names.length)lines.push('#### Attachment names', '', ...names.map(name=>'- '+inline(name)), '');
    }
  }
  return lines.join('\n');
}
