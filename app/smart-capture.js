import {dayKey,shiftDay,validDay,localMomentAt,localPlan} from './model.js';
import {sourceMoment} from './handoff.js';
import {captureSource} from './capture-source.js';

const months='jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
const month='(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const ordinal='(\\d{1,2})(?:st|nd|rd|th)?';
const datePattern=new RegExp('\\b(?:(\\d{4})-(\\d{2})-(\\d{2})|'+
  '(?:('+month+')\\.?\\s+'+ordinal+'|'+ordinal+'\\s+('+month+')\\.?)(?:,?\\s+(\\d{4}))?'+
  '|(\\d{1,2})[/-](\\d{1,2})[/-](\\d{4})|(today|tomorrow))(?=\\b|T\\d)','gi');
const two=n=>String(n).padStart(2,'0');
const dateKey=(year,m,d)=>year+'-'+two(+m)+'-'+two(+d);

// Only use this on the separate text supplied by a gallery. A date alone
// inside the image or in a pasted message may be the entire event.
export function galleryTimestamp(caption,filename){
  if(!caption||caption.length>200)return '';
  const {body}=captureSource(caption,'',filename);
  const stamp=body.replace(/^(?:mon|tue|wed|thu|fri|sat|sun)\w*,?\s+/i,'');
  const date=stamp.matchAll(datePattern).next().value;
  if(!date||date.index!==0)return '';
  const suffix=stamp.slice(date[0].length);
  return /^(?:[,\s·-]*(?:at\s+|T)?\d{1,2}[:.]\d{2}(?::\d{2})?\s*(?:[ap]\.?m\.?)?)?$/i.test(suffix)?caption:'';
}

function dates(m,today){
  if(m[1])return [dateKey(m[1],m[2],m[3])];
  if(m[12])return [shiftDay(today,m[12].toLowerCase()==='today'?0:1)];
  if(m[11])return [...new Set([dateKey(m[11],m[9],m[10]),dateKey(m[11],m[10],m[9])])];
  const number=months.indexOf((m[4]||m[7]).toLowerCase().slice(0,3))+1;
  const day=m[5]||m[6], year=Number(today.slice(0,4));
  const value=dateKey(m[8]||year,number,day);
  return !m[8]&&value<today? [dateKey(year+1,number,day)]:[value];
}

// Only bind a clock next to the date. A phone status bar, sender time or
// address elsewhere in an email must not supply the appointment time.
function adjacentTime(text,start,end){
  const after=text.slice(end,end+100), before=text.slice(Math.max(0,start-64),start);
  const clock='(\\d{1,2})(?:[:.]([0-5]\\d)(?::[0-5]\\d(?:\\.\\d{1,9})?)?)?(?:\\s*([ap])\\.?m\\.?)?(?!\\d|[:.]\\d)';
  const zone='(?:\\s*\\(?((?:UTC|GMT)\\s*[+-]\\d{1,2}(?::?\\d{2})?|[+-]\\d{2}:?\\d{2}|[a-z_]+/[a-z_]+(?:/[a-z_]+)?|[PEMC][SD]?T|[A-Z]{1,3}[SD]T|CET|UTC|GMT|Z)\\b)?';
  // In prose "09:30-11:00" is a range. ISO timestamps and explicit
  // UTC/GMT offsets keep their original instant. Read only the start.
  const range='(?:\\s*(?:[-–—]|to)\\s*'+clock+')?';
  const iso=new RegExp('^T'+clock+zone,'i').exec(after);
  const match=iso||new RegExp('^[\\s,·|–-]+(?:(?:at|from|time)[:\\s]+)?'+clock+range+zone,'i').exec(after)||
    new RegExp('(?:^|\\b(?:at|from)\\s+)'+clock+range+zone+'(?:,?\\s+on|,)\\s*$','i').exec(before);
  if(!match||(!match[2]&&!match[3]&&!match[6]))return {};
  const h=Number(match[1]), endHour=Number(match[4]);
  let period=match[3]?.toLowerCase(), uncertain=false;
  if(!period&&match[6]&&h>=1&&h<=12){
    period=match[6].toLowerCase();
    if(h%12>endHour%12){
      period=period==='p'?'a':'p';
      uncertain=true;
    }
  }
  if(period?(h<1||h>12):h>23)return {uncertain:true};
  const hour24=(hour,meridiem)=>meridiem?hour%12+(meridiem==='p'?12:0):hour;
  const startHour=hour24(h,period);
  if(!iso&&match[4]){
    const endPeriod=match[6]?.toLowerCase()||(endHour<=12?period:null);
    if(endPeriod?(endHour<1||endHour>12):endHour>23)uncertain=true;
    if(hour24(endHour,endPeriod)*60+Number(match[5]||0)<=startHour*60+Number(match[2]||0))uncertain=true;
  }
  const time=two(startHour)+':'+(match[2]||'00');
  const raw=(match.at(-1)||'').replace(/\s+/g,'');
  const zoneName=/^(?:utc|gmt|z)$/i.test(raw)?'UTC':raw;
  return {time,zone:zoneName,uncertain};
}

function candidate(day,clock,uncertain){
  const {time='',zone=''}=clock;
  const value={day,time,zone,uncertain:!!(uncertain||clock.uncertain)};
  if(!zone||!time)return value;
  const wall=day+'T'+time, offset=/^(?:GMT|UTC)?([+-])(\d{1,2})(?::?(\d{2}))?$/i.exec(zone);
  let instant;
  if(offset&&+offset[2]<15&&+(offset[3]||0)<60){
    const minutes=Number(offset[3]||0);
    instant=Date.parse(wall+':00Z')-(offset[1]==='-'?-1:1)*(+offset[2]*60+minutes)*60000;
    value.zone='UTC'+offset[1]+two(offset[2])+two(minutes);
  }else if(zone==='UTC'||zone.includes('/')){
    const source=sourceMoment(wall.replace(/[-:]/g,'')+'00','TZID='+zone);
    if(source){
      instant=source.stamp;
      // A gap or repeated hour needs the user's own local time, not an
      // automatic decision about which daylight-saving offset to use.
      const fmt=new Intl.DateTimeFormat('en-GB',{timeZone:zone,hourCycle:'h23',hour:'2-digit',minute:'2-digit'});
      if(fmt.format(instant)!==time||fmt.format(instant+3600000)===time)instant=undefined;
    }
  }
  if(!Number.isFinite(instant))return {...value,unknownZone:true,uncertain:true};
  const local=localMomentAt(instant);
  return {...value,day:local.slice(0,10),time:local.slice(11),original:wall,instant};
}

const kinds=[
  [/\b(?:appointment|check[- ]?up|consultation)\b/i,'Appointment'],
  [/\b(?:payment|bill|invoice|payable|pay by)\b/i,'Payment due','due'],
  [/\b(?:subscription|renewal|renews?|expires?)\b/i,'Renewal','due'],
  [/\b(?:due|deadline|submit by)\b/i,'Deadline','due'],
  [/\b(?:flight|boarding|departure|departs?)\b/i,'Flight'],
  [/\b(?:parcel|delivery|delivered|arriving|shipment)\b/i,'Delivery'],
  [/\b(?:reservation|booking|table for)\b/i,'Reservation'],
  [/\b(?:pick[- ]?up|rental)\b/i,'Pickup'],
  [/\b(?:meeting|conference|webinar|interview)\b/i,'Meeting'],
  [/\b(?:school|parent.teacher|field trip)\b/i,'School event']
];
function describe(text,subject){
  const [,kind,mode='plan']=kinds.find(([re])=>re.test(text))||[];
  const phone=/\b(?:phone|telephone)[\s/-]+(?:appointment|call|consultation)\b|\b(?:by|via|over the)\s+phone\b/i.test(text);
  const virtual=phone||/\b(?:virtual|video call|online (?:meeting|appointment))\b/i.test(text);
  const location=virtual?'':/(?:^|\n)\s*(?:where|location|venue|address)\s*:\s*([^\r\n]{1,160})/i.exec(text)?.[1]?.trim()||'';
  const link=/https:\/\/(?:[a-z0-9-]+\.)?(?:zoom\.us|meet\.google\.com|teams\.microsoft\.com)\/[^\s<>"']{1,400}(?![^\s<>"'])/i.exec(text)?.[0]?.replace(/[.,;]+$/,'')||'';
  const lines=text.split('\n').map(s=>s.trim()).filter(Boolean);
  const first=subject||lines.find(s=>s.length>4&&!/^(?:\d{1,2}:\d\d|inbox|unsubscribe|to me|noreply|reply|forward|sent|received|issued|printed|previous date|old date)\b/i.test(s)&&
    !/^(?:\d{1,4}[./-]\d|(?:mon|tue|wed|thu|fri|sat|sun)\w*,? \d)/i.test(s)&&s.search(datePattern)!==0)||'';
  let title=first.replace(/^(?:(?:re|fw|fwd|updated|rescheduled|reminder):\s*)+/i,'')
    .replace(/\s+(?:appointment reminder|appointment confirmation|(?:has been |was )?(?:rescheduled|moved (?:to|from)))\b.*/i,'')
    .split(datePattern)[0].replace(/(?:\s+(?:on|at|for|by))?[\s,:(·–-]*$/i,'').trim();
  if(kind==='Appointment'){
    const provider=/\bappointment(?:\s+appointment)?\s+(?:with|at)\s+([^,\n]{2,70}?)\s+on\b/i.exec(text.replace(/\s+/g,' '))?.[1];
    const label=phone?'Phone appointment':virtual?'Virtual appointment':'Appointment';
    const name=provider||(!/\b(?:appointment|reminder|scheduled)\b/i.test(title)?title:'');
    title=label+(name?' · '+name:'');
  }
  return {mode,title:(title||kind||first).slice(0,160),location,link,
    rescheduled:/\b(?:rescheduled|new (?:date|time|appointment)|moved (?:from|to))\b/i.test(text),
    cancelled:/\b(?:cancelled|canceled|cancellation (?:notice|confirmation)|(?:appointment|booking|reservation|meeting) cancellation)\b(?!\s+policy)/i.test(text)};
}

// Read cues only up to the preceding date. "From … to …" and "to … from …"
// must give the same result, independent of line breaks and ordering.
function dateRole(before,rescheduled){
  const cue=before.trim().replace(/\s+/g,' ');
  if(!rescheduled&&/\bfrom\s*:$|^from$/i.test(cue))return ['Start',3];
  if(!rescheduled&&/\bto\s*:$|^to$/i.test(cue))return ['End',3];
  if(/\b(?:previous|original|old|formerly|was scheduled for)\b[^.!?]{0,35}$/i.test(cue)||rescheduled&&/\bfrom\s*:?$/i.test(cue))return ['Previous date',0];
  if(/\b(?:new (?:date|time|appointment)|now scheduled|rescheduled|moved to)\b[^.!?]{0,40}$/i.test(cue)||rescheduled&&/\bto\s*:?$/i.test(cue))return ['New date',4];
  if(/\b(?:issued|printed|received|invoice date|statement date|order date|sent|booked|purchased)\s*(?:on|at)?\s*:?$/i.test(cue))return ['Reference date',1];
  const roles=[
    [/\b(?:due|deadline|pay by|payable|submit by|expires?|renew(?:s|al)?)\b/i,'Deadline'],
    [/\b(?:pick[- ]?up|collection)\b/i,'Pickup'],
    [/\b(?:return|drop[- ]?off)\b/i,'Return'],
    [/\b(?:appointment|consultation|check[- ]?up)\b/i,'Appointment'],
    [/\b(?:meeting|conference|interview|webinar)\b/i,'Meeting'],
    [/\b(?:depart(?:s|ure)?|flight)\b/i,'Departure'],
    [/\b(?:arriv(?:al|es?|ing)|delivery)\b/i,'Arrival'],
    [/\b(?:reservation|booking|scheduled|event date|starts?)\b/i,'Scheduled']
  ];
  for(const [re,label] of roles)if(re.test(cue.split(/[.!?]/).at(-1)))return [label,3];
  return ['Date in message',2];
}

export function readCapture(body,subject='',today=dayKey(),filename=''){
  const source=captureSource(body.slice(0,40000),subject.slice(0,160),filename);
  const text=[source.subject,source.body].filter(Boolean).join('\n');
  const description=describe(text,source.subject);
  const found=[];
  let last=0;
  for(const m of text.matchAll(datePattern)){
    if(found.length>=128)break;
    const before=text.slice(Math.max(last,m.index-100),m.index);
    last=m.index+m[0].length;
    const alternative=found.length&&/\b(?:or|and|alternatively)\s*$/i.test(before);
    const [role,rank]=alternative?['Alternative date',found.at(-1).rank]:dateRole(before,description.rescheduled);
    const excerpt=(before.split('\n').at(-1).trim().slice(-45)+' '+m[0]).trim();
    const choices=dates(m,today).filter(validDay);
    const clock=adjacentTime(text,m.index,last);
    for(const day of choices){
      const yearless=!!(m[4]||m[7])&&!m[8];
      found.push({...candidate(day,clock,choices.length>1||yearless||!!m[12]),yearless,role,rank,excerpt});
    }
  }
  // Compare whole observations. Never copy the clock from a weaker mention
  // onto a date-only event, or confuse two different times on the same day.
  found.sort((a,b)=>b.rank-a.rank||Number(a.uncertain)-Number(b.uncertain)||Number(!!b.time)-Number(!!a.time));
  const results=[];
  for(const item of found){
    if(item.yearless&&found.some(r=>!r.yearless&&r.day.slice(5)===item.day.slice(5)&&(!item.time||item.time===r.time)))continue;
    if(results.some(r=>r.day===item.day&&(!item.time||r.time===item.time&&r.zone===item.zone)))continue;
    results.push(item);
    if(results.length===12)break;
  }
  const best=results[0];
  const clear=best&&best.rank>=2&&!description.cancelled&&!best.uncertain&&best.day>=today&&best.rank!==results[1]?.rank;
  return {...description,choices:results,recommended:clear?0:null};
}

export function captureSchedule({mode,day,time,alert,choice},now=Date.now()){
  if(!validDay(day))throw Error('Choose a valid date.');
  const local=day+'T'+time;
  const fixed=choice?.instant!=null&&choice.day===day&&choice.time===time;
  const instant=fixed?choice.instant:new Date(local+':00').getTime();
  if(time&&(!Number.isFinite(instant)||localMomentAt(instant)!==local))throw Error('Check the time. That hour does not exist on this date.');
  const fields=mode==='due'?{due:day,dueTime:time}:{planned:day,plannedTime:time};
  if(fixed&&mode==='plan')fields.calendarStart={instant,local,zone:choice.zone};
  if(time&&alert!==''){
    if(!['0','5','15','30','60','1440'].includes(alert))throw Error('Choose a reminder.');
    const at=instant-Number(alert)*60000;
    if(at<=now)throw Error('That reminder has passed. Choose a later time or no reminder.');
    fields.reminder=localMomentAt(at);
    if(fixed)fields.calendarAlarms=[{instant:at,local:fields.reminder}];
  }
  return fields;
}

export function matchingTasks(tasks,title,fields,rescheduled){
  const clean=s=>s.trim().toLowerCase().replace(/\s+/g,' ');
  const name=clean(title),day=fields.planned||fields.due;
  if(!name||!day)return [];
  return tasks.filter(task=>{
    if(task.deleted||task.completed||clean(task.title)!==name)return false;
    const local=localPlan(task);
    return day===local.planned||day===local.due||(rescheduled&&(local.planned||local.due));
  });
}
