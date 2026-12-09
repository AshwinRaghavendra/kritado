// Keep the capture offset as well as the instant. This preserves the writer's
// wall-clock time even if a second device has different time-zone rules.
const clockFields={hour:'numeric',minute:'2-digit'};
const recordedClock=new Intl.DateTimeFormat(undefined,{...clockFields,timeZone:'UTC'});
const zoneName=/^[A-Za-z0-9_+-]+(?:\/[A-Za-z0-9_+-]+)*$/;

export function readZone(zone){
  if(!zone||typeof zone!=='object'||Array.isArray(zone)||!Number.isInteger(zone.offsetMinutes)||
    Math.abs(zone.offsetMinutes)>840||typeof zone.name!=='string'||zone.name.length>80||
    (zone.name!==''&&!zoneName.test(zone.name)))throw Error('Invalid capture time zone.');
  return {name:zone.name,offsetMinutes:zone.offsetMinutes};
}

export function captureZone(instant){
  const name=Intl.DateTimeFormat().resolvedOptions().timeZone||'';
  return {name:zoneName.test(name)?name:'',offsetMinutes:-new Date(instant).getTimezoneOffset()||0};
}

function offsetText(minutes){
  const absolute=Math.abs(minutes);
  return (minutes<0?'-':'+')+String(Math.floor(absolute/60)).padStart(2,'0')+':'+String(absolute%60).padStart(2,'0');
}

export function recordClock(record,withZone=false){
  if(!record.created)return 'Time unavailable';
  const zone=record.createdZone;
  if(!zone)return new Date(record.created).toLocaleTimeString(undefined,{...clockFields,...(withZone?{timeZoneName:'short'}:{})});
  const time=recordedClock.format(record.created+zone.offsetMinutes*60000);
  return withZone?time+' UTC'+offsetText(zone.offsetMinutes):time;
}

export function recordedAt(record){
  if(!record.created)return '';
  const zone=record.createdZone;
  if(!zone)return new Date(record.created).toISOString();
  const local=new Date(record.created+zone.offsetMinutes*60000).toISOString().slice(0,-1);
  return local+offsetText(zone.offsetMinutes)+(zone.name?' ['+zone.name+']':'');
}

// Keep the original civil time alongside the completion instant. UTC provides a
// stable historical date when an older record has no recorded offset.
export function completionFields(stamp){
  if(!stamp)return {completed:0,completedLocal:null};
  const offset=-new Date(stamp).getTimezoneOffset();
  return {completed:stamp,completedLocal:new Date(stamp+offset*60000).toISOString().slice(0,-1)+offsetText(offset)};
}
export function completionTime(task){
  return task.completedLocal&&Date.parse(task.completedLocal)===task.completed?task.completedLocal:new Date(task.completed).toISOString();
}
export const completionDay=task=>completionTime(task).slice(0,10);
