import {quickCapture,shiftDay,showDate,moveOccurrence} from './model.js';
import {escape,formatClock} from './ui.js';

const welcomeSteps=[
  {title:'Welcome to Kritado', action:'Recognize date',
    instructions:'In Today, type a task as you’d say it. Kritado can pick up a planned date from your words.'},
  {title:'Move a plan', action:'Plan for tomorrow',
    instructions:'Use Plan for on a task to move it on your calendar. Its deadline and reminder keep their dates.'},
  {title:'Turn a note into a task', action:'Create follow-up',
    instructions:'In Journal, select a next step and choose Create task. Journal references in task details takes you back to the original note.'}
];
const journalWelcomeSteps=[
  {title:'Welcome to Kritado',action:'Preview timeline entry',instructions:'In Journal, write about your day and choose Save. Your entry appears in the timeline, where you can open it to read or edit.'},
  {title:'Find a day again',action:'Try a search',instructions:'Find entries searches your writing. A tag can help you revisit a related day.'}
];
export function activeWelcomeSteps(welcomeHome){
  if(welcomeHome==='journal')return journalWelcomeSteps;
  if(welcomeHome==='tasks')return welcomeSteps.slice(0,2);
  return welcomeSteps;
}
export function welcomeExample(welcomeHome,welcomeStep,welcomeDate,welcomeTried) {
  if(welcomeHome==='journal'){
    const tried=welcomeTried.has(welcomeStep);
    if(welcomeStep===0){
      if(tried)return '<div class="welcome-result"><span>Timeline preview</span><strong>A walk by the lake</strong><span>The heron was back at the same spot.</span></div>';
      return '<div class="welcome-entry"><strong>A walk by the lake</strong><p>The heron was back at the same spot.</p></div>';
    }
    return '<p class="welcome-typed">heron</p>'+(tried?'<div class="welcome-result"><strong>A walk by the lake</strong><span>The heron was back at the same spot.</span></div>':'');
  }
  const tried=welcomeTried.has(welcomeStep), tomorrow=shiftDay(welcomeDate,1);
  const planLabel=day=>day===welcomeDate?'Today':day===tomorrow?'Tomorrow':showDate(day);
  if(welcomeStep===0){
    const sample='Pick up bread tomorrow', capture=quickCapture(sample,[],[],welcomeDate);
    return '<p class="welcome-typed">'+escape(sample)+'</p>'+
      (tried?'<div class="welcome-result"><strong>'+escape(capture.title)+'</strong>'+
        '<span class="welcome-plan">Planned · '+escape(planLabel(capture.planned))+'</span></div>':'');
  }
  if(welcomeStep===1){
    const due=shiftDay(welcomeDate,3);
    const task={planned:welcomeDate,due,reminder:due+'T09:00',repeat:'none'};
    const plan=tried?moveOccurrence(task,tomorrow,'plan',false,welcomeDate):task;
    return '<strong class="welcome-example-title">Send pricing draft</strong><dl class="welcome-dates">'+
      '<div><dt>Plan for</dt><dd class="welcome-plan">'+escape(planLabel(plan.planned))+'</dd></div>'+
      '<div><dt>Due</dt><dd>'+escape(showDate(plan.due))+'</dd></div>'+
      '<div><dt>Reminder</dt><dd>'+escape(showDate(plan.reminder.slice(0,10))+' · '+formatClock(plan.reminder.slice(0,10),plan.reminder.slice(11)))+
      '</dd></div></dl>';
  }
  return '<div class="welcome-entry"><strong>Why the draft slipped</strong><p>The supplier hasn’t confirmed the minimum order.</p>'+
    '<mark>Confirm the minimum order</mark></div>'+
    (tried?'<div class="welcome-result"><strong>Confirm the minimum order</strong><span class="welcome-plan">'+
      'Journal reference · Why the draft slipped</span></div>':'');
}
