import test from 'node:test';
import assert from 'node:assert/strict';
import {captureSchedule,readCapture,matchingTasks,galleryTimestamp} from '../app/smart-capture.js';
import {calendarChoices} from '../app/handoff.js';
import {localMomentAt,makeTask} from '../app/model.js';

const sample='8:49\nRiverside Studio\nAppointment Reminder for AB\n(Dec 15 11:50 AM)\nInbox\n4 days ago\n'+
  'Upcoming routine virtual/phone appointment appointment with Riverside Studio on December 15, 2031\nat 11:50 AM.\n'+
  'Address: 101 Example Street\nPlease read our cancellation policy. To reschedule or cancel, call us.';

const title='Phone appointment · Riverside Studio';
// Keep future and expired examples stable as the real clock advances.
const scanText=(text,subject='',today='2031-01-01',filename='')=>readCapture(text,subject,today,filename);

test('a phone appointment carries its alert and time through matching and calendar handoff',()=>{
  const result=scanText(sample,'','2031-12-14');
  assert.equal(result.title,title);
  assert.equal(result.location,'');
  assert.equal(result.rescheduled,false);
  assert.equal(result.cancelled,false);
  assert.equal(result.choices.length,1);
  const item=result.choices[0];
  assert.equal(item.uncertain,false);
  assert.equal(item.time,'11:50');
  assert.equal(item.day,'2031-12-15');
  const fields=captureSchedule({...item,mode:'plan',alert:'15'},0);
  assert.deepEqual(fields,{planned:'2031-12-15',plannedTime:'11:50',reminder:'2031-12-15T11:35'});
  const task=makeTask(result.title,fields);
  assert.equal(calendarChoices(task)[0].time,'11:50');
  assert.deepEqual(matchingTasks([task,{...task,completed:1},{...task,deleted:1}],task.title,fields,false),[task]);
  assert.equal(matchingTasks([task],task.title,{planned:'2031-12-14'},false).length,0);
  assert.equal(matchingTasks([task],task.title,{planned:'2031-12-14'},true).length,1);
  assert.throws(()=>captureSchedule({...item,mode:'plan',alert:'15'},Date.parse('2032-01-01')),/passed/);
});

test('dates, locations and meeting links exclude invalid or unrelated details',()=>{
  assert.equal(scanText('Meeting on Feb 31, 2031 at 4 PM').choices.length,0);
  assert.equal(scanText('No dates here, call 555-1111').choices.length,0);
  assert.equal(scanText('Invoice due on 2 March 2031').mode,'due');
  assert.equal(scanText('Your subscription renews 2031-01-19').mode,'due');
  assert.equal(scanText('Table for two on July 2nd, 2031 at 7 pm\nVenue: The Maple').location,'The Maple');
  const visit=scanText('Appointment with The Studio on May 12, 2031 at 16:00\nLocation: Riverside\nPhone: 555-0100');
  assert.equal(visit.title,'Appointment · The Studio');
  assert.equal(visit.location,'Riverside');
  assert.equal(scanText('Online meeting on 2031-01-01 at 15:00 https://meet.google.com/abc-defg-hij').link,'https://meet.google.com/abc-defg-hij');
  assert.equal(scanText('Online meeting on 2031-01-01 at 15:00 https://meet.google.com.example.com/fake').link,'');
  assert.equal(scanText('8:49\nPackage arriving 2031-01-05\nReference 10:35').choices[0].time,'');
  assert.equal(scanText('Webinar on 04/05/2031 at 4pm').choices.length,2);
  assert.equal(scanText('Webinar on 04/04/2031 at 4pm').choices.length,1);
  assert.equal(scanText('Delivery tomorrow','', '2031-12-31').choices[0].day,'2032-01-01');
  assert.ok(scanText('New booking on May 8').choices[0].uncertain);
  assert.ok(scanText('Flight on 2031-01-05 at 9 AM (PST)').choices[0].unknownZone);
  assert.equal(scanText('Meeting moved to Dec 18, 2031 at 11:30 am from Dec 16, 2031 at 3pm').choices.length,2);
  assert.ok(scanText('Your appointment was cancelled on December 15, 2031').cancelled);
  assert.ok(scanText('2031-01-01 at 13:00 UTC '.repeat(1700)).choices.length<=12);
});

test('only unambiguous time ranges suggest a start time',()=>{
  for(const [range,time] of [['09:30-11:00','09:30'],['09:30 – 11:00','09:30'],['1:00-2:00 PM','13:00'],['1 to 2 pm','13:00'],['12:30—1:30 PM','12:30'],['9:30 am-11:00 am','09:30']]){
    const scan=scanText('Meeting on 2031-12-21 at '+range,'','2031-01-01');
    assert.equal(scan.recommended,0,range);
    assert.equal(scan.choices[0].zone,'',range);
    assert.equal(scan.choices[0].time,time,range);
  }
  for(const range of ['11:30-1:00 PM','2:30-2:15 PM','09:30-09:30','6:45 PM-6:30 PM','23:45–00:15']){
    assert.equal(scanText('Meeting on 2031-12-21 at '+range,'','2031-01-01').recommended,null,range);
  }
});

test('offsets and named zones preserve the instant unless the user changes the date',()=>{
  const zoned=scanText('Meet on 2031-02-01T09:15:00Z').choices[0];
  for(const stamp of ['T09:30:00-11:00','T09:30:00.000-11:00',' at 09:30 UTC-11:00']){
    assert.equal(scanText('Meeting on 2031-12-21'+stamp).choices[0].instant,Date.parse('2031-12-21T20:30:00Z'));
  }
  assert.equal(zoned.instant,Date.parse('2031-02-01T09:15:00Z'));
  assert.equal(scanText('Meeting on 2031-02-01 at 2:45 PM GMT+05:30').choices[0].instant,zoned.instant);
  assert.equal(scanText('Meeting on 2031-02-01 at 2:15 PM UTC+05').choices[0].instant,zoned.instant);
  assert.equal(scanText('Meeting on 2031-02-01 at 10:15 Europe/Berlin').choices[0].instant,zoned.instant);
  for(const wall of ['2031-03-09 at 02:30','2031-11-02 at 01:30']){
    assert.ok(scanText('Meeting on '+wall+' America/New_York').choices[0].unknownZone);
  }
  const converted=captureSchedule({...zoned,mode:'plan',alert:'15',choice:zoned},0);
  assert.equal(converted.calendarStart.instant,zoned.instant);
  assert.equal(converted.reminder,localMomentAt(zoned.instant-900000));
  assert.equal(converted.calendarAlarms[0].instant,zoned.instant-900000);
  assert.ok(!captureSchedule({...zoned,day:'2031-02-03',mode:'plan',alert:'',choice:zoned},0).calendarStart);
  assert.deepEqual(captureSchedule({day:'2031-02-01',mode:'due',time:'',alert:'15'},0),{due:'2031-02-01',dueTime:''});
});

test('gallery filenames and capture times cannot override the event in the image',()=>{
  const gallery='Screenshot 2026-12-14 at 08.49';
  for(const subject of [gallery,gallery+'.png','Screenshot_20261214_084900.png','IMG-2026-12-14','Google Photos']){
    const scan=scanText([subject,'Date taken: December 14, 2026 at 08:49',sample].join('\n'),subject,'2026-12-14',gallery+'.png');
    assert.equal(scan.title,title,subject);
    assert.equal(scan.choices.length,1);
    assert.equal(scan.choices[scan.recommended].day,'2031-12-15');
  }
  const noEvent=scanText('Name: '+gallery+'.png\nCaptured on December 14, 2026',gallery,'2026-12-14',gallery+'.png');
  assert.equal(noEvent.choices.length,0);
  assert.equal(noEvent.title,'');
  for(const stamp of ['2026-12-14 08:49','Mon, December 14, 2026 at 8:49 AM','14/12/2026']){
    assert.equal(galleryTimestamp(stamp,'picture.png'),stamp);
  }
  assert.equal(galleryTimestamp('Appointment on May 4, 2031','picture.png'),'');
  assert.equal(scanText('2031-05-04 08:49').choices[0].time,'08:49');
});

test('invoice dates, cancellations and ambiguous invitations have distinct recommendations',()=>{
  const invoice=scanText('From: Acme\nDate: Dec 15, 2031 at 7:45 AM\nSubject: Power bill\nInvoice issued Dec 14, 2031\nPayment due Dec 15, 2031');
  assert.equal(invoice.choices[invoice.recommended].time,'');
  assert.equal(invoice.choices[invoice.recommended].day,'2031-12-15');
  assert.equal(scanText('Appointment on Dec 15, 2031\nCancellation policy').recommended,0);
  for(const text of [
    'Appointment cancellation notice\nDec 15, 2031',
    'Webinar on 04/05/2031 at 4pm',
    'Consultation on May 4, 2031 or May 5, 2031',
    'Meeting on 2031-01-05 at 9 AM CST',
    'Meeting on 2021-01-05 at 9 AM'
  ])assert.equal(scanText(text).recommended,null,text);
});

test('rescheduling distinguishes the new date from a previous date or a date range',()=>{
  for(const wording of ['rescheduled from Dec 17, 2031 at 10 AM to Dec 18, 2031 at 11:50 AM',
    'moved to Dec 18, 2031 at 11:50 AM from Dec 17, 2031 at 10 AM']){
    const tour=scanText('Studio tour '+wording);
    assert.equal(tour.title,'Studio tour');
    assert.equal(tour.choices[tour.recommended].day,'2031-12-18');
    assert.equal(tour.choices[1].role,'Previous date');
  }
  const rental=scanText('Bicycle rental\nPickup: May 4, 2031 at 9 AM\nReturn: May 6, 2031 at 2:30 PM');
  assert.equal(rental.recommended,null);
  assert.deepEqual(rental.choices.map(item=>item.role),['Pickup','Return']);
  const range=scanText('Stay\nFrom: May 4, 2031\nTo: May 6, 2031');
  assert.deepEqual(range.choices.map(item=>item.role),['Start','End']);
  assert.equal(range.recommended,null);
});
