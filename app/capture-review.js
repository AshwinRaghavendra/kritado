import {dayKey,dateOf,localMomentAt,localPlan} from './model.js';
import {readCapture,captureSchedule,matchingTasks,galleryTimestamp} from './smart-capture.js';
import {escape,formatClock,icon} from './ui.js';
import {captureSource} from './capture-source.js';

function choicesRow(name,label,options){
  return '<fieldset class="review-'+name+'"><legend class="sr-only">'+label+'</legend><div>'+
    options.map(([value,title,symbol],i)=>'<label><input type="radio" name="'+name+'" value="'+value+'"'+(i?'':' checked')+'>'+
      (symbol?icon(symbol):'')+title+'</label>').join('')+'</div></fieldset>';
}

export function captureReviewFields(file,installed){
  const image=file?.mime.startsWith('image/');
  return choicesRow('destination','Save as',[['task','Task','circle-check'],['journal','Journal','notebook-pen'],['note','Note','sticky-note']])+
    '<p class="hint" role="status" data-scan hidden></p>'+
    '<p class="hint" data-note-help hidden>Saved in Journal with the tag #saved-note.</p>'+
    '<label class="review-title"><span class="sr-only">Title</span><input spellcheck="true" name="title" maxlength="160" placeholder="Add a title"></label>'+
    '<div data-task-only>'+choicesRow('schedule','Schedule',[['','No date'],['plan','Plan for'],['due','Due by']])+'</div>'+
    '<section data-schedule hidden>'+
      '<div data-dates><strong id="review-prompt" data-prompt></strong>'+
        '<div data-choices role="group" aria-labelledby="review-prompt"></div></div>'+
      '<p data-correction hidden></p>'+
      '<details data-edit-date><summary>Change date or time</summary>'+
        '<div class="form-grid"><label>Date<input type="date" name="eventDay"></label><label>Time<input type="time" name="eventTime"></label></div></details>'+
      '<p class="hint" data-zone></p>'+
      '<label class="review-alert">Remind me<select name="lead"><option value="">No reminder</option><option value="0">At the start</option><option value="5">5 minutes before</option><option value="15">15 minutes before</option><option value="30">30 minutes before</option><option value="60">1 hour before</option><option value="1440">24 hours before</option></select></label>'+
      '<label hidden>Similar task<select data-duplicate></select><small class="hint" data-previous></small></label>'+
      (installed?'<label class="check-label"><input type="checkbox" name="calendar"> Review in Calendar after saving</label>':'')+
    '</section>'+
    '<label hidden>Location in notes<input spellcheck="false" autocorrect="off" autocapitalize="none" name="place" maxlength="600"></label>'+
    '<label class="check-label" hidden><input type="checkbox" name="includeLink"><span data-link></span></label>'+
    '<details class="task-disclosure" data-message open><summary>'+(image?'Text from image':'Message')+'</summary>'+
      '<textarea spellcheck="true" aria-label="Message text" id="intake-body" name="body" rows="4" maxlength="40000" placeholder="Paste an email, link, or note"></textarea></details>'+
    '<div class="review-includes"><label class="check-label" hidden><input type="checkbox" name="includeText"> Include text in notes</label>'+
    (image?'<label class="check-label"><input type="checkbox" name="includeImage"> Attach original image</label>':file?'<p>'+escape(file.name)+'</p>':'')+'</div>'+
    '<input type="hidden" name="subject"><input type="hidden" name="reviewed"><input type="hidden" name="suggestion">'+
    '<input type="hidden" name="galleryStamp">';
}

const localZone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone||'device time';
// Some locales render even "long" months as numbers. In that case use
// written English months to keep the two readings of 04/05 distinct.
const monthName=new Intl.DateTimeFormat(undefined,{month:'long'}).format(new Date(2020,3,1));
const dateFormat=new Intl.DateTimeFormat(/\p{N}/u.test(monthName)?'en':undefined,
  {weekday:'long',month:'long',day:'numeric',year:'numeric',calendar:'gregory'});
const dateLabel=(day,time)=>[dateFormat.format(dateOf(day)),formatClock(day,time)].filter(Boolean).join(' · ');
const stampLabel=stamp=>dateLabel(...stamp.split('T'));
const keyFor=item=>JSON.stringify([item.day,item.time,item.zone,item.instant]);
const past=item=>item.time?item.day+'T'+item.time<localMomentAt(Date.now()):item.day<dayKey();
const defaultLead=(day,time,instant)=>day&&time&&(instant??Date.parse(day+'T'+time))>Date.now()+900000?'15':'';
const canMove=(task,mode)=>task&&task.repeat==='none'&&!task.series&&!task.calendarSource&&!task.extraReminders?.length&&
  (mode==='plan'?task.planned&&!task.due:task.due&&!task.planned);

// Each review owns its preview and its image. Drop any late OCR response if
// the dialog was closed or replaced while the native reader was working.
export function reviewCapture(form,{file,picked,restore,tasks,recognize,active,stash}){
  const f=form.elements, get=name=>form.querySelector('[data-'+name+']');
  const image=!!file?.mime.startsWith('image/'), scanned=image||f.reviewed.value==='photo';
  const choices=get('choices'), duplicate=get('duplicate'), status=get('scan');
  const save=form.querySelector('[type=submit]');
  const clearError=()=>{form.querySelector('#form-error').hidden=true;};
  let parsed=readCapture(''), previous, busy=false,manual=restore,customTitle=restore;
  const selected=()=>parsed.choices.find(item=>keyFor(item)===f.suggestion.value);
  const showStatus=(text,spokenOnly=false)=>{
    status.textContent=text;
    status.hidden=!text;
    status.classList.toggle('sr-only',spokenOnly);
  };
  const isTask=()=>f.destination.value==='task';
  const saveLabel=()=>{
    save.textContent=isTask()?(duplicate.value==='move'?'Update task':'Save task'):
      f.destination.value==='journal'?'Save entry':'Save note';
  };
  const scheduled=()=>isTask()&&!!f.schedule.value;
  const needsConsent=()=>scanned||scheduled()||!!parsed.choices.length;
  function optionalDetails(){
    saveLabel();
    const move=duplicate.value==='move';
    if(f.destinationList)f.destinationList.closest('[data-task-list]').hidden=move||!isTask();
    f.includeText.parentElement.hidden=move||!isTask()||!needsConsent()||!f.body.value;
    if(f.includeImage)f.includeImage.parentElement.hidden=move;
    f.place.parentElement.hidden=move||!scheduled()||!(parsed.location||f.place.value);
    f.includeLink.parentElement.hidden=move||!scheduled()||!parsed.link;
    if(parsed.link)get('link').textContent='Include meeting link from '+new URL(parsed.link).hostname;
  }
  function choose(item){
    f.suggestion.value=item?keyFor(item):'';
    f.eventDay.value=item?.day||'';
    f.eventTime.value=item?.time||'';
    f.lead.value=defaultLead(item?.day,item?.time,item?.instant);
    if(!item&&f.calendar)f.calendar.checked=false;
  }
  function showChoices(){
    const {choices:items,recommended}=parsed;
    get('dates').hidden=!items.length;
    choices.replaceChildren(...items.map((item,i)=>{
      const button=document.createElement('button');
      button.type='button';
      button.dataset.index=String(i);
      const label=document.createElement('span'),detail=document.createElement('small');
      label.textContent=dateLabel(item.day,item.time);
      const reason=item.unknownZone?'Check time zone '+item.zone:past(item)?'Past date':
        item.yearless?'Year inferred':item.uncertain?'Check the date':items.length>1&&recommended===i?'Recommended':'';
      detail.textContent=[item.role,reason].filter(Boolean).join(' · ');
      button.append(label,detail);
      if(items.length>1&&item.role==='Date in message'&&item.excerpt){
        const excerpt=document.createElement('small');
        excerpt.textContent=item.excerpt;
        button.append(excerpt);
      }
      return button;
    }));
  }
  choices.addEventListener('click',event=>{
    const button=event.target.closest('button[data-index]');
    if(!button)return;
    if(button.getAttribute('aria-pressed')==='true'){
      get('edit-date').open=true;
      f.eventDay.focus();
      return;
    }
    clearError();
    manual=true;
    choose(parsed.choices[Number(button.dataset.index)]);
    get('edit-date').open=!!selected()?.unknownZone;
    render();
    stash();
  });
  function analyze(initial){
    const message=f.body.value, title=f.title.value;
    if(initial&&!restore&&!customTitle&&!scanned&&title&&title!==file?.name&&title!==message.split('\n')[0].slice(0,160))f.subject.value=title;
    const previousLink=parsed.link,wasCancelled=parsed.cancelled;
    const stamp=f.galleryStamp.value;
    const content=stamp&&(message===stamp||message.endsWith('\n'+stamp))?message.slice(0,-stamp.length):message;
    parsed=readCapture(content,f.subject.value,dayKey(),file?.name);
    if(!initial&&parsed.link!==previousLink)f.includeLink.checked=false;
    const results=parsed.choices;
    showChoices();
    if(!manual){
      f.schedule.value=results.length&&!parsed.cancelled?parsed.mode:'';
      const best=results[parsed.recommended];
      choose(best&&!past(best)?best:null);
      // Keep the explicit capture date for undated text. Never preselect it
      // over dates from the message, including ambiguous dates.
      if(!results.length&&!parsed.cancelled&&f.originDay?.value){
        f.schedule.value='plan';f.eventDay.value=f.originDay.value;
      }
      f.place.value=parsed.location;
    }else if(!initial&&parsed.cancelled&&!wasCancelled){
      f.schedule.value='';
      choose(null);
    }else if(f.suggestion.value!=='manual'&&!selected()){
      // Older drafts stored a positional index. Never apply it to new results.
      if(initial&&restore&&f.eventDay.value)f.suggestion.value='manual';
      else choose(null);
    }
    get('edit-date').open=!results.length||f.suggestion.value==='manual'||!!selected()?.unknownZone;
    if(!customTitle)f.title.value=results.length||scanned?parsed.title:f.subject.value||message.split('\n')[0].slice(0,160);
    f.reviewed.value=picked||f.reviewed.value==='photo'?'photo':(message||f.title.value||file?'yes':'');
    if(initial)get('message').open=!scheduled()||!message;
    if(parsed.cancelled)showStatus('This may be a cancellation. Check the message before saving.');
    else if(!scanned)showStatus('');
    render();
  }
  function match(){
    previous=null;
    duplicate.replaceChildren();
    duplicate.parentElement.hidden=true;
    if(!scheduled()||!f.eventDay.value)return;
    const matches=matchingTasks(tasks(),f.title.value,{planned:f.eventDay.value},parsed.rescheduled);
    if(!matches.length)return;
    duplicate.parentElement.hidden=false;
    duplicate.add(new Option('Choose what to do',''));
    duplicate.add(new Option('Save a separate task','create'));
    const first=localPlan(matches[0]), when=dateLabel(first.planned||first.due,first.plannedTime||first.dueTime);
    if(matches.length===1&&canMove(matches[0],f.schedule.value)){
      previous=matches[0];
      duplicate.add(new Option('Update date and reminder','move'));
    }
    get('previous').textContent=matches.length>1?'Several tasks have this title. Check them before adding another.':
      'Already scheduled for '+when+(first.reminder?' · Reminder '+stampLabel(first.reminder):'')+'.';
  }
  function render(){
    const task=isTask(), schedule=scheduled(), time=f.eventTime.value, day=f.eventDay.value, item=selected();
    get('note-help').hidden=f.destination.value!=='note';
    get('task-only').hidden=!task;
    get('schedule').hidden=!schedule;
    if(!parsed.choices.length)get('edit-date').open=true;
    get('prompt').textContent=!day?'Choose a date':parsed.choices.length>1?'Dates found':'Suggested date';
    for(const button of choices.children)button.setAttribute('aria-pressed',String(parsed.choices[button.dataset.index]===item));
    get('edit-date').querySelector('summary').textContent=day?'Change date or time':'Enter a date and time';
    const correction=get('correction');
    correction.hidden=!day||!!item;
    correction.textContent=day&&!item?dateLabel(day,time):'';
    f.lead.parentElement.hidden=!day||!time;
    if(f.calendar)f.calendar.parentElement.hidden=!day;
    get('zone').hidden=!day;
    get('zone').textContent=!day?'':!time?'No time selected. This task will appear on the day.':
      (item?.unknownZone?'Check '+item.zone+'. The time shown uses your device zone. ':
        item?.original?'Converted from '+stampLabel(item.original)+' '+item.zone+' · ':'')+'Local time · '+localZone();
    match();
    optionalDetails();
  }
  form.addEventListener('input',event=>{
    clearError();
    const control=event.target;
    if(control===duplicate){optionalDetails();return;}
    if(control===f.body){
      if(!busy)analyze(false);
      return;
    }
    if(control===f.title)customTitle=true;
    if(control.name==='schedule'||[f.eventDay,f.eventTime,f.lead].includes(control))manual=true;
    if([f.eventDay,f.eventTime].includes(control)){
      f.suggestion.value='manual';
      f.lead.value=defaultLead(f.eventDay.value,f.eventTime.value);
    }
    if(['destination','schedule'].includes(control.name)||[f.title,f.eventDay,f.eventTime].includes(control))render();
  });
  async function scan(){
    busy=true;
    save.disabled=true;
    f.body.readOnly=true;
    showStatus('Reading the image on this device…');
    try{
      const text=await recognize();
      if(!active())return;
      if(typeof text!=='string'||!text.trim()||text.length>40000)throw Error('No readable text found. Enter the details manually.');
      const input=[text,f.body.value].filter(Boolean).join('\n');
      if(input.length>40000)throw Error('Too much text. Try a smaller crop or enter the details manually.');
      f.body.value=input.trim();
      showStatus('Check the details against your screenshot.',true);
      analyze(true);
      stash();
    }catch(error){
      if(active()){
        analyze(true);
        showStatus(error.message||'Cannot read this image. Enter the details manually.');
      }
    }finally{
      busy=false;
      save.disabled=false;
      f.body.readOnly=false;
    }
  }
  if(!file&&!restore&&!f.body.value)form.querySelector('.review-title').before(get('message'));
  if(image&&!restore){
    f.galleryStamp.value=galleryTimestamp(f.body.value.trim(),file.name);
    f.title.value=captureSource('',f.title.value,file.name).subject;
    render();
    void scan();
  }else{
    analyze(true);
    if(!image&&scanned)showStatus('Only the recognized text was kept in this draft. Scan again to attach the original image.');
  }
  return ()=>{
    if(busy)throw Error('Wait for the image to finish reading.');
    const text=f.body.value.trim(),task=isTask(),schedule=scheduled();
    const includeText=!task||!needsConsent()||f.includeText.checked;
    const title=f.title.value.trim()||(!scanned&&includeText?text.split('\n')[0].slice(0,160):'');
    if(!title)throw Error('Enter a title before saving.');
    const fields={};
    let update;
    if(schedule){
      if(!f.eventDay.value){
        (choices.querySelector('button')||f.eventDay).focus();
        throw Error('Choose a date or enter one yourself.');
      }
      Object.assign(fields,captureSchedule({mode:f.schedule.value,day:f.eventDay.value,time:f.eventTime.value,alert:f.lead.value,choice:selected()}));
      const matches=matchingTasks(tasks(),title,fields,parsed.rescheduled);
      if(matches.length&&(!duplicate.value||duplicate.parentElement.hidden)){
        match();
        throw Error('Check the similar task before saving.');
      }
      if(duplicate.value==='move'){
        if(!previous||matches.length!==1||previous!==matches[0]){
          match();
          throw Error('That task changed. Review it again.');
        }
        update=previous;
      }
    }
    const details=schedule?[f.place.value.trim(),f.includeLink.checked?parsed.link:'']:[];
    const message=includeText?text:'';
    const notes=update?'':[...details.filter(value=>value&&!message.includes(value)),message].filter(Boolean).join('\n\n');
    if(notes.length>40000)throw Error('Shorten the message to 40,000 characters or fewer.');
    return {title,notes,fields,update,attach:!update&&!!file&&(!image||f.includeImage.checked),calendar:schedule&&f.calendar?.checked};
  };
}
