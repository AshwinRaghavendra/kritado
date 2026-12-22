// A checklist and the text a user writes deserve finer-grained reconciliation
// than ordinary scalar preferences. Keep edit clocks in encrypted changes and
// sync shadows, never on saved tasks, lists, journal entries or in backups.
const metadata=new WeakMap();
const journalText=['title','body'],taskText=['title','notes'];
const textFields=key=>key.startsWith('journal/')?journalText:taskText;

// Context is carried only inside the encrypted edit metadata. Sending an
// unchanged title as an ordinary field would overwrite a concurrent rename.
function taskContext(value,field){
  const {title,notes,planned,due,plannedTime,dueTime,duration}=value;
  return {...(field==='notes'?{title}:{notes}),planned,due,plannedTime,dueTime,duration};
}
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const newer=([n,a],[m,b])=>n>m||n===m&&a>b;
const covers=(seen,[n,a])=>seen.some(([m,b])=>a===b&&m>=n);
const sameLayout=(a,b)=>a.length===b.length&&a.every((row,i)=>row.text===b[i].text);
const prior=(base,field)=>base.edits?.[field]?.seen??(base.stamps[field]?[base.stamps[field]]:[]);
function union(a,b){
  const clocks=new Map(a.map(([n,id])=>[id,n]));
  for(const [n,id] of b)clocks.set(id,Math.max(n,clocks.get(id)||0));
  if(clocks.size>256)throw Error('Sync paused. Too many writers for this record. Save a protected backup before reconnecting to a new workspace.');
  return Array.from(clocks,([id,n])=>[n,id]);
}

// Old readers already project steps and history to their allowed fields. Put
// optional wire data on the first row so they can still read the ordinary value.
// With an empty array a metadata-only row projects to no steps or revisions.
const attach=(rows,edits)=>[{...rows[0],syncEdits:edits},...rows.slice(1)];

// A mark records when a section joined this order and when its name last
// changed. A reorder starts a new layout. A clear stays [] on the wire:
// old readers require a real section in every row, even the first one.
function sectionEdit(base,rows,version){
  // Older list creations could omit an empty sections field.
  const old=base.edits?.sections,stamp=base.stamps.sections??base.stamps.name;
  const before=base.values.sections||[],seen=union(old?.seen??[stamp],[version]);
  const root=old?.root??stamp;
  let last=-1;
  const marks=[];
  for(const row of rows){
    const index=before.findIndex(s=>s.id===row.id);
    if(index===-1){
      marks.push([version,version]);last=before.length;
    }else{
      if(index<last)return {root,layout:version,seen,marks:rows.map(()=>[version,version])};
      const [added,changed]=old?.marks[index]??[stamp,stamp];
      marks.push([added,row.name===before[index].name?changed:version]);
      last=index;
    }
  }
  return {root,layout:old?.layout??stamp,seen,marks};
}

// Each payload is a complete section snapshot. Comparing its per-writer
// clocks works even if the common ancestor arrives last or was compacted.
function mergeSections(base,change,version){
  const left={rows:base.values.sections||[],edit:base.edits?.sections,stamp:base.stamps.sections};
  const right={rows:change.fields.sections,edit:metadata.get(change)?.sections,stamp:version};
  if(!left.stamp)return right;
  const latest=newer(version,left.stamp)?right:left;
  if(!left.edit&&!right.edit)return latest;
  const known=prior(base,'sections');
  if(covers(known,version))return left;
  if(right.edit&&known.every(stamp=>covers(right.edit.seen,stamp)))return right;
  // A plain snapshot is a legacy layout reset. A strictly later clear
  // supersedes an earlier order, while simultaneous edits need review.
  const root=side=>side.edit?.root??side.stamp;
  if(left.stamp[0]<root(right)[0]&&(right.edit||!right.rows.length))return right;
  if(version[0]<root(left)[0]&&(left.edit||!left.rows.length))return left;
  const a=left.edit,b=right.edit;
  if(!a||!b||newer(a.layout,b.layout)||newer(b.layout,a.layout)){
    if(left.rows.length!==right.rows.length||left.rows.some((row,i)=>
      row.id!==right.rows[i].id||row.name!==right.rows[i].name))return null;
    const selected=latest.edit?latest:left.edit?left:right;
    return {...latest,edit:{...selected.edit,seen:union(known,b?.seen??[version])}};
  }
  const combined=[];
  for(const id of new Set([...left.rows,...right.rows].map(row=>row.id))){
    const i=left.rows.findIndex(row=>row.id===id),j=right.rows.findIndex(row=>row.id===id);
    const x=a.marks[i],y=b.marks[j];
    if(!x||!y){
      const mark=x??y,absent=x?b:a;
      if(covers(absent.seen,mark[1]))continue; // Deleted after seeing this name.
      if(covers(absent.seen,mark[0]))return null; // Deleted versus renamed.
    }else if(left.rows[i].name!==right.rows[j].name&&
      !covers(a.seen,y[1])&&!covers(b.seen,x[1]))return null;
    combined.push(!y||x&&newer(x[1],y[1])?{row:left.rows[i],mark:x}:{row:right.rows[j],mark:y});
  }
  if(combined.length>20)return null;
  // Stable sort keeps the writer's order for multiple additions in one save.
  combined.sort((x,y)=>newer(x.mark[0],y.mark[0])?1:newer(y.mark[0],x.mark[0])?-1:0);
  return {rows:combined.map(it=>it.row),stamp:latest.stamp,
    edit:{...a,seen:union(a.seen,b.seen),marks:combined.map(it=>it.mark)}};
}

// Reusable checks have no step IDs. An edit to the ordered lists of routines
// or labels starts a new layout, as does removing or editing a reminder.
// Ordinary checks and appended reminders retain their layout's revision.
const listFields=['routines','guidance'];
function sameRoutines(a,b){
  return a.length===b.length&&a.every((row,i)=>row.id===b[i].id&&row.title===b[i].title&&sameLayout(row.steps,b[i].steps));
}
function encodeList(change,base,version){
  const fields={...change.fields},edits={};
  if(fields.sections?.length&&(base.stamps.sections||base.stamps.name)){
    edits.sections=sectionEdit(base,fields.sections,version);
    fields.sections=attach(fields.sections,edits.sections);
  }
  for(const field of listFields){
    const rows=fields[field],before=base.values[field]||[];
    if(!rows?.length)continue;
    const previous=base.edits?.[field],stamp=base.stamps[field];
    const layout=previous?previous.layout:stamp??null;
    const priorMark=i=>previous?.marks[i]??stamp;
    let marks;
    if(field==='routines'){
      if(!sameRoutines(before,rows))continue;
      let index=0;
      marks=rows.flatMap((row,i)=>row.steps.map((step,j)=>{
        const prior=priorMark(index++);
        return before[i].steps[j].done===step.done?prior:version;
      }));
    }else{
      if(!before.every((line,i)=>line.id===rows[i]?.id&&line.text===rows[i].text))continue;
      marks=rows.map((_,i)=>i<before.length?priorMark(i):version);
    }
    edits[field]={layout,marks};
    fields[field]=attach(rows,edits[field]);
  }
  metadata.set(change,edits);
  return {...change,fields};
}
export function encodeEdits(change,base,value,version){
  if(value&&!change.revive&&change.key.startsWith('list/'))return encodeList(change,base,version);
  if(!value||change.revive||!/^(task|journal)\//.test(change.key))return change;
  const {fields}=change,edits={},keys=textFields(change.key);
  // A normal save explicitly archives the competing snapshots. Acknowledge
  // both halves of those snapshots, even when editing just one field, so an
  // old note never resurfaces later under a title it did not belong to.
  if(fields.history&&keys.some(key=>Object.hasOwn(fields,key)))for(const key of keys){
    if(base.edits?.[key]?.others?.length)fields[key]=value[key]??null;
  }
  if(typeof fields.body==='string')change.bodyAt??=value.updated||value.created||1;
  const wire={...fields};
  if(fields.steps&&base.stamps.steps){
    const old=base.values.steps||[],ordered=sameLayout(old,fields.steps);
    const checks=fields.steps.map((row,i)=>ordered&&row.done===old[i].done?
      base.edits?.steps?.checks[i]??base.stamps.steps:version);
    const layout=ordered?base.edits?.steps?.layout??base.stamps.steps:version;
    edits.steps={seen:union(prior(base,'steps'),[version]),checks,layout};
    wire.steps=attach(fields.steps,edits.steps);
  }
  const text={};
  for(const field of keys){
    if(!Object.hasOwn(fields,field)||!base.stamps[field]&&!base.stamps.body)continue;
    text[field]={seen:union(prior(base,field),[version]),at:field==='body'?change.bodyAt:Date.now()};
    if(change.key.startsWith('task/')&&(field==='notes'||!Object.hasOwn(fields,'notes'))){
      text[field].context=taskContext(value,field);
    }else if(field==='body'){
      // Ordinary journal checkpoints can expire. A concurrent body must survive
      // independently until a writer observes and supersedes both heads.
      const {title='',formatted=false,attachments=[]}=value;
      text.body.context={title,formatted,attachments};
    }
    if(field==='title'&&base.stamps.body&&!Object.hasOwn(fields,'body'))text[field].basis=base.stamps.body;
    edits[field]=text[field];
  }
  if(Object.keys(text).length){
    // A direct edit can omit history. Don't replace a peer's checkpoints just
    // to send causal information.
    if(!Object.hasOwn(fields,'history'))text.unchanged=true;
    wire.history=attach(value.history||[],text);
  }
  metadata.set(change,edits);
  return {...change,fields:wire};
}

export function decodeEdits(change,version,steps,text,list){
  if(!steps&&!text&&!list)return;
  const edits={};
  function invalid(){throw Error('Invalid edit revision.');}
  const valid=stamp=>Array.isArray(stamp)&&stamp.length===2&&Number.isSafeInteger(stamp[0])&&stamp[0]>0&&
    typeof stamp[1]==='string'&&uuid.test(stamp[1])&&(stamp[0]<version[0]||stamp[0]===version[0]&&stamp[1]===version[1]);
  function vectors({seen}){
    if(!Array.isArray(seen)||seen.length>256||!seen.every(valid)||!covers(seen,version)||
      new Set(seen.map(v=>v[1])).size!==seen.length)invalid();
    return seen;
  }
  if(list?.sections!==undefined){
    const {root,layout,marks}=list.sections||{},seen=vectors(list.sections||{});
    const known=stamp=>valid(stamp)&&covers(seen,stamp);
    if(!known(root)||!known(layout)||newer(root,layout)||!Array.isArray(marks)||marks.length!==change.fields.sections.length||
       marks.some((mark,i)=>!Array.isArray(mark)||mark.length!==2||!mark.every(known)||
         newer(mark[0],mark[1])||newer(i?marks[i-1][0]:layout,mark[0])))invalid();
    edits.sections={root,layout,marks,seen};
  }
  if(list)for(const field of listFields){
    if(list[field]===undefined)continue;
    const {layout,marks}=list[field]||{},rows=change.fields[field];
    const count=field==='routines'?rows.reduce((n,row)=>n+row.steps.length,0):rows.length;
    if(!(layout===null&&field==='guidance')&&(!valid(layout)||!newer(version,layout))||
      !Array.isArray(marks)||marks.length!==count||!marks.every(mark=>valid(mark)&&(!layout||!newer(layout,mark))))invalid();
    edits[field]={layout,marks};
  }
  if(steps){
    const seen=vectors(steps),{checks,layout}=steps;
    if(!Array.isArray(checks)||!Array.isArray(change.fields.steps)||checks.length!==change.fields.steps.length||
      !checks.every(mark=>valid(mark)&&covers(seen,mark))||layout&&(!valid(layout)||!covers(seen,layout)))invalid();
    edits.steps={seen,checks,layout};
  }
  if(text){
    for(const field of textFields(change.key))if(text[field]){
      const {at,basis,context}=text[field];
      if(!Object.hasOwn(change.fields,field)||!Number.isSafeInteger(at)||at<=0||at>=253402300799000||basis&&!valid(basis))invalid();
      edits[field]={seen:vectors(text[field]),at,basis};
      if(context!==undefined&&change.key.startsWith('task/')){
        if(!context||typeof context!=='object')invalid();
        const snapshot=taskContext(context,field);
        if((field==='notes'?typeof snapshot.title!=='string'||!snapshot.title.trim()||snapshot.title.length>500:
            typeof snapshot.notes!=='string'||snapshot.notes.length>40000)||
          ![snapshot.planned,snapshot.due].every(s=>typeof s==='string'&&(!s||/^\d{4}-\d{2}-\d{2}$/.test(s)))||
          ![snapshot.plannedTime,snapshot.dueTime].every(s=>typeof s==='string'&&(!s||/^([01]\d|2[0-3]):[0-5]\d$/.test(s)))||
          !Number.isInteger(snapshot.duration)||snapshot.duration<0||snapshot.duration>1440)invalid();
        edits[field].context=snapshot;
      }
      if(field==='body'){
        if(at!==change.bodyAt||typeof context?.title!=='string'||context.title.length>160||
          typeof context.formatted!=='boolean'||!Array.isArray(context.attachments)||
          !context.attachments.every(id=>typeof id==='string'&&/^[a-zA-Z0-9:_-]{1,100}$/.test(id)))invalid();
        const {title,formatted,attachments}=context;
        edits.body.context={title,formatted,attachments};
      }
    }
    if(text.unchanged===true)delete change.fields.history;
  }
  metadata.set(change,edits);
}

// Before per-field metadata, each update was a single stamped snapshot. Once
// an annotated writer is involved, merge a plain snapshot in either replay
// order. Its known predecessors are skipped by the same covers() check.
function revision(base,change,field,version){
  const edit=metadata.get(change)?.[field];
  if(edit||!base.edits?.[field]?.seen)return edit;
  if(field==='steps')return change.fields?.steps&&{seen:[version],checks:change.fields.steps.map(()=>version)};
  return {seen:[version],at:0};
}

// Different layouts are not safe to align by label. A later explicit choice
// supersedes both versions, including on devices replaying in reverse order.
export function layoutConflict(base,change,version){
  if(base.removed&&!newer(version,base.removed))return;
  if(change.fields?.sections&&!mergeSections(base,change,version))return 'sections';
  if(checklistConflict(base,change,version))return 'steps';
}
function checklistConflict(base,change,version){
  if(!change.fields?.steps)return false;
  const incoming=revision(base,change,'steps',version);
  if(!incoming)return false;
  const seen=prior(base,'steps');
  if(covers(seen,version)||seen.every(stamp=>covers(incoming.seen,stamp)))return false;
  const previous=base.values.steps||[],next=change.fields.steps,layout=base.edits?.steps?.layout;
  if(!sameLayout(previous,next))return true;
  // Two independent layout edits can produce identical labels while resetting
  // all per-step clocks. Never guess which of the checks were intentional.
  return !!(layout&&incoming.layout&&(layout[0]!==incoming.layout[0]||layout[1]!==incoming.layout[1])&&
    previous.some((row,i)=>row.done!==next[i].done));
}
export function chooseLayout(base,change,field,choice,version,incoming){
  if(field==='sections'){
    const sections=choice==='local'?base.values.sections:change.fields.sections;
    const seen=union(prior(base,field),metadata.get(change)?.sections?.seen??[incoming]);
    // Supersede only the versions reviewed, not an unseen offline addition.
    const root=sections.length?base.edits?.sections?.root??base.stamps.sections:version;
    const edit={root,layout:version,seen:union(seen,[version]),marks:sections.map(()=>[version,version])};
    base.values.sections=sections;base.stamps.sections=version;
    (base.edits??={}).sections=edit;
    return {key:change.key,fields:{sections:sections.length?attach(sections,edit):[]}};
  }
  const seen=union(prior(base,'steps'),revision(base,change,'steps',incoming).seen);
  const steps=choice==='local'?base.values.steps||[]:change.fields.steps;
  const edit={seen:union(seen,[version]),checks:steps.map(()=>version),layout:version};
  base.values.steps=steps;base.stamps.steps=version;
  (base.edits??={}).steps=edit;
  return {key:change.key,fields:{steps:attach(steps,edit)}};
}

// Plain snapshots (including clears and old writers) replace a layout. Resolve
// competing layouts by their revisions before comparing individual check marks,
// so a late edit against a removed layout cannot reintroduce its contents.
function mergeList(base,change,field,version){
  const incoming=metadata.get(change)?.[field],old=base.edits?.[field];
  if(!incoming&&!old)return false;
  const stamp=base.stamps[field],rows=change.fields[field],before=base.values[field]||[];
  const layout=incoming?incoming.layout:version,previous=old?old.layout:stamp;
  if(previous&&(!layout||newer(previous,layout)))return true;
  const replace=!stamp||layout&&(!previous||newer(layout,previous));
  if(replace){
    if(incoming)(base.edits??={})[field]=incoming;
    else delete base.edits[field];
    base.values[field]=rows;base.stamps[field]=version;
    return true;
  }
  if(!incoming)return true; // Original layout replayed after one of its edits.
  let marks=incoming.marks.slice();
  if(field==='routines'){
    if(!sameRoutines(before,rows))throw Error('Invalid checklist layout.');
    let index=0;
    base.values.routines=rows.map((row,i)=>({...row,steps:row.steps.map((step,j)=>{
      const k=index++,prior=old?.marks[k]??stamp;
      if(!newer(prior,marks[k]))return step;
      marks[k]=prior;
      return before[i].steps[j];
    })}));
  }else{
    // Stable sorting keeps the writer's order for lines added in one save.
    const lines=new Map(before.map((line,i)=>[line.id,{line,mark:old?.marks[i]??stamp}]));
    rows.forEach((line,i)=>{
      const known=lines.get(line.id);
      if(!known||newer(marks[i],known.mark))lines.set(line.id,{line,mark:marks[i]});
    });
    const ordered=[...lines.values()].sort((a,b)=>newer(a.mark,b.mark)?1:newer(b.mark,a.mark)?-1:0);
    base.values.guidance=ordered.map(({line})=>line);
    marks=ordered.map(({mark})=>mark);
  }
  (base.edits??={})[field]={layout,marks};
  if(newer(version,stamp))base.stamps[field]=version;
  return true;
}

export function mergeEdit(base,change,field,version){
  if(field==='sections'){
    const {rows,stamp,edit}=mergeSections(base,change,version);
    base.values.sections=rows;base.stamps.sections=stamp;
    if(edit)(base.edits??={}).sections=edit;
    else if(base.edits)delete base.edits.sections;
    return true;
  }
  if(change.key.startsWith('list/'))return mergeList(base,change,field,version);
  const edit=revision(base,change,field,version),stamp=base.stamps[field];
  // Older clients sent a before-edit checkpoint plus only the changed fields.
  // Combine those two from the same writer, never the other device's rename.
  const previous=field==='notes'&&change.key.startsWith('task/')&&!metadata.get(change)?.notes&&change.fields.history?.[0];
  const snapshot=previous&&{at:previous.at,context:taskContext({...previous,...change.fields},field)};
  if(!edit){
    if(!stamp||newer(version,stamp)){
      // Keep the context for reverse replay without inventing a causal clock.
      if(snapshot)(base.edits??={}).notes=snapshot;
      else if(base.edits)delete base.edits[field];
    }
    return false;
  }
  if(snapshot)Object.assign(edit,snapshot);
  const known=prior(base,field);
  if(covers(known,version))return true;
  const seen=union(known,edit.seen),old=base.edits?.[field],value=change.fields[field];
  base.edits??={};
  if(field==='steps'){
    // One version per position makes duplicate labels safe. A layout edit resets
    // all positions. An incomparable layout must go through explicit review.
    const checks=edit.checks.slice(),annotated=!!metadata.get(change)?.steps;
    base.values.steps=value.map((row,i)=>{
      const previous=old?.checks[i]??stamp;
      if(!previous||!base.values.steps?.[i])return row;
      // On a clock tie prefer a known change over a legacy whole-list write.
      const mixedTie=previous[0]===checks[i][0]&&!!old!==annotated;
      if(mixedTie?annotated:!newer(previous,checks[i]))return row;
      checks[i]=previous;
      return base.values.steps[i];
    });
    base.edits.steps={seen,checks,layout:edit.layout??old?.layout};
    if(!stamp||newer(version,stamp))base.stamps.steps=version;
    return true;
  }
  const contenders=[{version,at:edit.at,basis:edit.basis,context:edit.context,value}];
  if(stamp&&!covers(edit.seen,stamp))contenders.push({version:stamp,at:old?.at||0,basis:old?.basis,context:old?.context,value:base.values[field]});
  for(const row of old?.others||[])if(!covers(edit.seen,row.version))contenders.push(row);
  contenders.sort((a,b)=>newer(a.version,b.version)?-1:1);
  const [winner,...others]=contenders;
  base.values[field]=winner.value;base.stamps[field]=winner.version;
  base.edits[field]={seen,at:winner.at,basis:winner.basis,context:winner.context,...(others.length?{others}:{})};
  return true;
}

export function discardOldEdits(base,tombstone){
  if(!base.edits)return;
  for(const [key,edit] of Object.entries(base.edits)){
    if(!base.stamps[key])delete base.edits[key];
    else if(edit.others)edit.others=edit.others.filter(v=>newer(v.version,tombstone));
  }
  if(!Object.keys(base.edits).length)delete base.edits;
}

// Keep one recoverable snapshot per competing edit, pairing title with body
// when the writer changed both. A later normal edit carries history forward.
export function recoverText(base,value,journal){
  const text=journal?'body':'notes';
  if(!base.edits?.[text]?.others&&!base.edits?.title?.others)return [];
  const copies=new Map();
  for(const field of ['title',text])for(const row of base.edits[field]?.others||[]){
    if(row.value===value[field])continue;
    const [clock,actor]=row.basis||row.version,key=row.version.join('/');
    if(!copies.has(key)){
      const {title,notes,planned,due,plannedTime,dueTime,duration}=value;
      const body=base.versions?.find(v=>v.clock===clock&&v.actor===actor)?.body??value.body;
      const at=row.at||base.edits[field].at||value.updated||value.created||1;
      copies.set(key,journal?{at,title,body,formatted:value.formatted,attachments:value.attachments}:
        {at,title,notes,notesComplete:true,planned,due,plannedTime,dueTime,duration});
    }
    Object.assign(copies.get(key),row.context,{[field]:row.value??''});
  }
  const alternate=[];
  for(const copy of copies.values()){
    if(alternate.some(h=>sameRevision(h,copy,journal)))continue;
    alternate.push(copy);
  }
  return alternate;
}

// Equal text can represent different restores (e.g. a date or formatting edit).
export function sameRevision(a,b,journal){
  if(a.title!==b.title)return false;
  if(journal)return a.body===b.body&&!!a.formatted===!!b.formatted&&
    JSON.stringify(a.attachments||[])===JSON.stringify(b.attachments||[]);
  return a.notes===b.notes&&a.planned===b.planned&&a.due===b.due&&
    a.plannedTime===b.plannedTime&&a.dueTime===b.dueTime&&a.duration===b.duration;
}
