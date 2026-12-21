import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';

// Exercise the actual Android statements, including the query used both when rendering
// and when checking a completion inside its write transaction.
const store=readFileSync(new URL('../android/src/app/kritado/planner/Store.java',import.meta.url),'utf8');
function sql(fragment){
  const statement=store.split('"').find(value=>value.includes(fragment));
  assert.ok(statement,'Missing widget SQL for '+fragment);
  return statement;
}

for(const legacy of [false,true])test('Android widget bindings expire on restore and reselection ('+(legacy?'upgrade':'fresh')+')',t=>{
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  if(legacy){
    db.exec("CREATE TABLE task_widgets(widgetId INTEGER PRIMARY KEY,source TEXT NOT NULL,overdue INTEGER NOT NULL)");
    db.exec("INSERT INTO task_widgets VALUES(1,'today',0),(2,'today',0)");
  }
  db.exec(sql('CREATE TABLE IF NOT EXISTS task_widgets'));
  if(legacy)db.exec(sql('ALTER TABLE task_widgets ADD COLUMN selection'));
  else db.exec("INSERT INTO task_widgets(widgetId,source,overdue) VALUES(1,'today',0),(2,'today',0)");
  db.exec(sql('CREATE TABLE IF NOT EXISTS widget_scope'));
  db.exec(sql('INSERT INTO widget_scope'));
  const read=db.prepare(sql('AS binding FROM task_widgets'));
  const binding=(id=1)=>read.get(id)?.binding;
  const initial=binding();
  assert.ok(initial);
  assert.notEqual(initial,binding(2));
  assert.equal(binding(3),undefined);

  // Changing the selection, even back to the original source, retires the first grant.
  const save=db.prepare('UPDATE task_widgets SET source=?,overdue=?,selection=? WHERE widgetId=1');
  save.run('today',1,'a');
  const selected=binding();
  assert.notEqual(initial,selected);
  save.run('list/work',1,'b');
  assert.notEqual(selected,binding());
  save.run('today',1,'c');
  assert.notEqual(selected,binding());

  // Hold every selection field fixed to check that workspace replacement alone is sufficient.
  const before=binding();
  db.exec('BEGIN');
  db.exec(sql('UPDATE widget_scope SET token='));
  assert.notEqual(before,binding());
  db.exec('ROLLBACK');
  assert.equal(before,binding());
  db.exec(sql('UPDATE widget_scope SET token='));
  assert.notEqual(before,binding());
  db.exec('DELETE FROM task_widgets');
  assert.equal(binding(),undefined);
});
