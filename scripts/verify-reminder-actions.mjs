import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';

const source=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const android='android/src/app/kritado/planner/';

test('Android commits, notification withdrawal and delivery share the receiver monitor',()=>{
  const activity=source(android+'MainActivity.java'),receiver=source(android+'ReminderReceiver.java');
  const locked=activity.match(/synchronized\(ReminderReceiver\.class\)\s*\{([^{}]+)\}/)?.[1]||'';
  assert.match(locked,/store\.commit\(d,restoreTransfer\)[\s\S]+ReminderReceiver\.refresh\(this,d\.optBoolean\("replace"\)\)/);
  assert.match(receiver,/static synchronized void refresh\(Context context,boolean replacing\)[\s\S]+if\(replacing\)nm\.cancelAll\(\)[\s\S]+nm\.notify\(id,1/);
  assert.match(receiver,/static synchronized void applyAction\(/);
});

test('reindexing expires only snoozes whose source alarm disappeared',t=>{
  for(const path of ['windows/Store.cs',android+'Store.java']){
    const store=source(path),db=new DatabaseSync(':memory:');
    t.after(()=>db.close());
    db.exec(store.match(/"(CREATE TABLE (?:IF NOT EXISTS )?alarms\(taskId[^"]+)"/)[1]);
    db.exec("INSERT INTO alarms VALUES('one','extra',0,NULL),('one','later',1,'extra'),('one','old',1,'removed'),('two','later',1,'other')");
    const cleanup=store.match(/"(?:DELETE FROM alarms WHERE )?(taskId=\? AND snoozed=1 AND NOT EXISTS[^"]+)"/)[1];
    db.prepare('DELETE FROM alarms WHERE '+cleanup).run('one');
    const rows=db.prepare('SELECT taskId,origin FROM alarms WHERE snoozed=1 ORDER BY taskId').all();
    assert.deepEqual(rows.map(r=>[r.taskId,r.origin]),[['one','extra'],['two','other']],path);
  }
});

test('iOS loads every current alarm time for delivery checks and prioritizes the running timer',t=>{
  const store=source('ios/Kritado/Store.swift'),host=source('ios/Kritado/Reminders.swift');
  const active=store.match(/let activeReminder = """([\s\S]+?)"""/)[1];
  const query=store.match(/func reminderRecords\(\)[\s\S]+?readRecords\("""([\s\S]+?)"""/)[1];
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec('CREATE TABLE records(kind TEXT,id TEXT,payload TEXT)');
  const save=db.prepare("INSERT INTO records VALUES('task',?,?)");
  const reminder='2032-01-15T11:30',extraReminders=['2032-01-15T12:00'];
  save.run('active',JSON.stringify({reminder,extraReminders}));
  save.run('extra',JSON.stringify({extraReminders}));
  save.run('cleared','{}');
  save.run('done',JSON.stringify({reminder,completed:1}));
  const rows=db.prepare(query.replace('\\(Self.activeReminder)',active)).all().map(r=>JSON.parse(r.payload));
  assert.deepEqual(rows.map(r=>[r.id,r.reminder,r.extraReminders]),[['active',reminder,extraReminders],['extra',null,extraReminders]]);
  assert.match(host,/let key = taskKey\(request\),\s*reminderTimes\(task\)\.contains/);
  assert.match(host,/let order = taskID == nil \? Date\.distantPast : date\s+scheduled\.append\(\(order,/);
});
