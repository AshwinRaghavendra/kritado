import {calendarChoices,eventDetails,calendarFile} from './handoff.js';
import {deliverCalendar,isAndroid,isWindows} from './native.js';
import {$,escape,formError,longDate,formatClock} from './ui.js';

function presetLabel(choice){
  if(choice.key==='custom')return choice.label;
  const name=choice.key.startsWith('reminder')?'Reminder':choice.label;
  const time=formatClock(choice.date,choice.time);
  return [name,longDate(choice.date),time&&choice.instant!=null?time+' local':time].filter(Boolean).join(' · ');
}

export function calendarForm(calendarTask){
  const choices=calendarChoices(calendarTask);
  return '<form id="event-form"><label>Event title<input spellcheck="true" id="event-title" name="title" maxlength="500" required value="'+escape(calendarTask.title)+'"></label>'+
    (choices.length===1?'<input type="hidden" name="preset" value="custom">':
      '<label>Start from<select name="preset">'+choices.map(choice=>'<option value="'+choice.key+'">'+escape(presetLabel(choice))+'</option>').join('')+'</select></label>')+
    '<div class="form-grid"><label>Date<input name="date" type="date" required></label>'+
    '<label class="check-label"><input name="allDay" type="checkbox"> All day</label></div>'+
    '<div class="form-grid" id="event-time"><label>Start time<input name="time" type="time"></label>'+
    '<label>Duration (minutes)<input name="eventDuration" type="number" min="1" max="1440"></label></div>'+
    '<label>Calendar alert<select name="alert"><option value="">No alert</option><option value="0">At start</option>'+
    '<option value="5">5 minutes before</option><option value="15">15 minutes before</option>'+
    '<option value="30">30 minutes before</option><option value="60">1 hour before</option>'+
    '<option value="1440">1 day before</option></select></label>'+
    (calendarTask.notes?'<label class="check-label"><input name="notes" type="checkbox"> Include task notes</label>':'')+
    '<p class="hint">'+(isWindows?'Windows opens the saved .ics file in your calendar app. This is a one-time copy.':isAndroid?'The calendar file includes your chosen alert. When opening Calendar, set the alert in the event editor.':'Review the event and its alert in Calendar. This is a one-time copy.')+'</p>'+
    formError()+'<div class="form-actions"><button type="button" class="quiet" data-action="task" data-id="'+escape(calendarTask.id)+'">Back to task</button>'+
    '<button class="outline" type="submit" value="file">Save calendar file</button>'+
    '<button class="primary" type="submit" value="calendar">Open Calendar</button></div></form>';
}

export function updateEventTime() {
  const form=$('event-form');
  const allDay=form.elements.allDay.checked;
  $('event-time').hidden=allDay;
  form.elements.time.disabled=allDay;form.elements.time.required=!allDay;
  form.elements.eventDuration.disabled=allDay;form.elements.eventDuration.required=!allDay;
}
export function updateEventPreset(calendarTask) {
  const {elements}= $('event-form');
  const preset=calendarChoices(calendarTask).find(choice=>choice.key===elements.preset.value);
  if(!preset)return;
  elements.date.value=preset.date;elements.time.value=preset.time||'09:00';
  elements.eventDuration.value=preset.length;elements.allDay.checked=!preset.time;
  elements.alert.value=preset.key.startsWith('reminder')?'0':'';
  updateEventTime();
}
export async function handOffEvent(calendarTask,form,target) {
  const input=new FormData(form);
  const event=eventDetails(calendarTask,{...Object.fromEntries(input),length:input.get('eventDuration'),allDay:input.has('allDay'),notes:input.has('notes')});
  return deliverCalendar(event,calendarFile(event),target);
}
