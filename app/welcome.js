import {quickCapture,shiftDay,showDate,moveOccurrence} from './model.js';
import {escape,formatClock} from './ui.js';

const taskSteps=[
  {title:'Capture a task',action:'Recognize date',
    instructions:'In Today, type a task with a date. Kritado recognizes words like “tomorrow” and fills in the date for you.'},
  {title:'Move a plan',action:'Plan for tomorrow',
    instructions:'Plan to work on the task tomorrow. Its deadline and reminder stay the same.'}
];
const linkedStep={title:'Turn a sentence into a task',action:'Create task',returnAction:'Back to meeting notes',
  instructions:'Select a sentence in a saved journal entry and choose Create task. The task links back to that entry.'};
const journalWelcomeSteps=[
  {title:'Welcome to Kritado',action:'Preview timeline entry',instructions:'In Journal, write about your day and choose Save. Open the entry in your timeline to read or edit it.'},
  {title:'Find an earlier entry',action:'Try a search',instructions:'Remember a word from an entry? Use Find entries to search for it. Try “heron” to find the walk by the lake.'}
];
export function activeWelcomeSteps(welcomeHome){
  if(welcomeHome==='journal')return journalWelcomeSteps;
  return welcomeHome==='tasks'?taskSteps:[linkedStep,...taskSteps];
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
  const taskStep=welcomeStep-(welcomeHome==='both'?1:0);
  if(taskStep===0){
    const sample='Pick up bread tomorrow', capture=quickCapture(sample,[],[],welcomeDate);
    return '<p class="welcome-typed">'+escape(sample)+'</p>'+
      (tried?'<div class="welcome-result"><strong>'+escape(capture.title)+'</strong>'+
        '<span class="welcome-plan">Planned · '+escape(planLabel(capture.planned))+'</span></div>':'');
  }
  if(taskStep===1){
    const due=shiftDay(welcomeDate,3);
    const task={planned:welcomeDate,due,reminder:due+'T09:00',repeat:'none'};
    const plan=tried?moveOccurrence(task,tomorrow,'plan',false,welcomeDate):task;
    return '<strong class="welcome-example-title">Send pricing draft</strong><dl class="welcome-dates">'+
      '<div><dt>Plan for</dt><dd class="welcome-plan">'+escape(planLabel(plan.planned))+'</dd></div>'+
      '<div><dt>Due</dt><dd>'+escape(showDate(plan.due))+'</dd></div>'+
      '<div><dt>Reminder</dt><dd>'+escape(showDate(plan.reminder.slice(0,10))+' · '+formatClock(plan.reminder.slice(0,10),plan.reminder.slice(11)))+
      '</dd></div></dl>';
  }
  if(tried)return '<div class="welcome-result"><strong>Send the estimate</strong><span>Linked entry · Meeting notes</span></div>';
  return '<div class="welcome-entry"><strong>Meeting notes</strong><p>We agreed on a Friday delivery.</p>'+
    '<mark>Send the estimate</mark></div>';
}
