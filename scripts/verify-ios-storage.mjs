// Replay the Swift host's SQLite statements without opening an Apple workspace.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';

const source=['Store','SyncStore'].map(file=>readFileSync(new URL('../ios/Kritado/'+file+'.swift',import.meta.url),'utf8')).join('\n');
const statements=[...source.matchAll(/"""([\s\S]*?)"""|"([^"\r\n]+)"/g)].map(([,block,line])=>(block??line).trim());
function sql(prefix){
  const text=statements.find(s=>s.startsWith(prefix));
  assert.ok(text,'Missing iOS SQL for '+prefix);
  return text;
}
function fixture(t){
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  for(const table of ['records','sync_control','sync_excluded'])db.exec(sql('CREATE TABLE IF NOT EXISTS '+table+'('));
  return db;
}
function install(db){
  db.exec(sql('CREATE TABLE IF NOT EXISTS sync_rows('));
  db.exec(sql('CREATE INDEX IF NOT EXISTS sync_unsent '));
  for(const [op,row] of [['INSERT','NEW'],['DELETE','OLD']]){
    db.exec(sql('CREATE TRIGGER IF NOT EXISTS sync_').replaceAll('\\(operation)',op).replaceAll('\\(row)',row));
  }
}
const connect=db=>db.prepare(sql('INSERT INTO sync_control(')).run('workspace','writer');
const pending=(db,legacy)=>!!db.prepare(sql("SELECT 1 FROM sync_control WHERE pending<>''").replace('\\(pending)',
  legacy?'sync_dirty WHERE':'sync_rows WHERE dirty=1 AND')).get();

test('iOS trigger retains the sync base across replacement, exclusion changes and rollback',t=>{
  const db=fixture(t);
  install(db);
  const save=db.prepare(sql('INSERT OR REPLACE INTO records VALUES('));
  for(const kind of ['attachment','book','journal','list','settings','task','template'])save.run(kind,'a','{}');
  assert.equal(db.prepare('SELECT count(*) n FROM sync_rows').get().n,0);
  db.exec('BEGIN IMMEDIATE');
  connect(db);
  db.exec(sql('INSERT INTO sync_rows(k) SELECT kind'));
  db.exec('COMMIT');
  const ack=db.prepare(sql('INSERT INTO sync_rows(k,value,dirty)'));
  const read=key=>db.prepare('SELECT value,dirty FROM sync_rows WHERE k=?').get(key);
  const dirty=()=>db.prepare(sql('SELECT k FROM sync_rows WHERE dirty=1')).all('').map(r=>r.k);
  assert.equal(dirty().length,7);
  for(const key of dirty())ack.run(key,'old','0');
  assert.equal(pending(db,false),false);
  save.run('task','a','{"title":"edited"}');
  assert.deepEqual(Object.values(read('task/a')),['old',1]);
  ack.run('task/a','merged','1');
  assert.deepEqual(Object.values(read('task/a')),['merged',1]);
  ack.run('task/a','sent','0');
  ack.run('book/a','still clean','1');
  assert.deepEqual(dirty(),[]);
  for(const op of ["INSERT OR REPLACE INTO records VALUES('attachment','a','{}')","DELETE FROM records WHERE kind='attachment'"]){
    db.exec("BEGIN IMMEDIATE; INSERT INTO sync_excluded VALUES('a')");
    db.exec(op);
    assert.deepEqual(dirty(),['attachment/a','journal/a','task/a']);
    assert.deepEqual(Object.values(read('task/a')),['sent',1]);
    assert.equal(read('journal/a').value,'old');
    assert.equal(pending(db,false),true);
    db.exec('ROLLBACK');
    assert.deepEqual(dirty(),[]);
  }
  db.exec("DELETE FROM records WHERE kind='task'");
  const sweep=db.prepare(sql('SELECT s.k, CASE WHEN NOT EXISTS'));
  const deleted=()=>sweep.all('').filter(row=>Object.values(row)[1]!==null).map(row=>row.k);
  assert.deepEqual(deleted(),[]);
  ack.run('task/a','tombstone','0');
  assert.deepEqual(deleted(),['task/a']);
  assert.ok(db.prepare('EXPLAIN QUERY PLAN '+sql('SELECT k FROM sync_rows WHERE dirty=1')).all('').some(plan=>plan.detail.includes('sync_unsent')));
});

test('iOS legacy queue survives a failed switch and is retired only after disconnect',t=>{
  const db=fixture(t);
  db.exec("CREATE TABLE sync_dirty(k TEXT PRIMARY KEY); CREATE TABLE sync_shadow(k TEXT PRIMARY KEY,value TEXT NOT NULL)");
  db.exec("CREATE TRIGGER sync_INSERT AFTER INSERT ON records BEGIN INSERT OR REPLACE INTO sync_dirty VALUES(NEW.kind||'/'||NEW.id); END");
  connect(db);
  db.exec("INSERT INTO records VALUES('task','one','{}'); INSERT INTO sync_shadow VALUES('task/one','old')");
  const legacy=()=>!!db.prepare(sql('SELECT 1 FROM sqlite_master WHERE type=')).get();
  assert(legacy()&&pending(db,true));
  db.exec("DELETE FROM sync_dirty; UPDATE sync_control SET pending='outgoing'");
  assert(pending(db,true));
  function disconnect(outcome){
    db.exec('BEGIN IMMEDIATE; DELETE FROM sync_control');
    for(const statement of statements.filter(s=>s.startsWith('DROP TRIGGER IF EXISTS sync_')||s.startsWith('DROP TABLE IF EXISTS sync_')))db.exec(statement);
    install(db);
    db.exec(outcome);
  }
  disconnect('ROLLBACK');
  assert(legacy()&&pending(db,true));
  assert.equal(db.prepare('SELECT value FROM sync_shadow').get().value,'old');
  db.exec("INSERT INTO records VALUES('journal','two','{}')");
  assert.equal(db.prepare('SELECT k FROM sync_dirty').get().k,'journal/two');
  disconnect('COMMIT');
  assert(!legacy());
  assert.equal(db.prepare('SELECT count(*) n FROM records').get().n,2);
  connect(db);
  db.exec(sql('INSERT INTO sync_rows(k) SELECT kind'));
  assert.equal(db.prepare('SELECT count(*) n FROM sync_rows WHERE dirty=1').get().n,2);
});

test('iOS saved originals share a digest while retaining per-stream checks and separate drafts',t=>{
  const db=fixture(t);
  for(const table of ['file_streams','file_parts','file_objects','file_checks'])db.exec(sql('CREATE TABLE IF NOT EXISTS '+table+'('));
  for(const trigger of ['retire_parts','retire_objects'])db.exec(sql('CREATE TRIGGER IF NOT EXISTS '+trigger+' '));
  const records=db.prepare(sql('INSERT OR REPLACE INTO records VALUES('));
  records.run('attachment','small','{"id":"small","content":"YWJj"}');
  records.run('attachment','large','{"id":"large","byteLength":3}');
  db.exec("INSERT INTO file_streams(asset,size,touched) VALUES('large',3,0); INSERT INTO file_streams(draft,size,touched) VALUES('draft',3,0)");
  db.exec("INSERT INTO file_parts VALUES(1,0,x'616263'), (2,0,x'78797a')");
  const checksum=bytes=>createHash('sha256').update(bytes).digest('hex');
  const digest=checksum('abc');
  const legacy=()=>db.prepare(sql('SELECT r.id FROM records r')).all().map(r=>r.id).sort();
  const lookup=db.prepare(sql('SELECT o.digest,s.size,c.digest FROM'));
  const backupSize=()=>Object.values(db.prepare(sql("SELECT coalesce(sum(length(json_extract(payload,'$.content')))")).get())[0];
  for(const finish of ['ROLLBACK','COMMIT']){
    assert.deepEqual(legacy(),['large','small']);
    assert.equal(backupSize(),8);
    db.exec('BEGIN IMMEDIATE');
    db.prepare(sql('INSERT INTO file_streams(asset,size,touched)')).run('small','3');
    for(const stream of [1,3]){
      db.prepare(sql('INSERT INTO file_checks VALUES')).run(stream,0,digest);
      db.prepare(sql('INSERT INTO file_objects(stream,digest)')).run(stream,digest);
    }
    db.prepare(sql('UPDATE records SET payload=json_remove')).run('small');
    db.prepare(sql('DELETE FROM file_parts WHERE stream=?')).run(1);
    assert.equal(backupSize(),8);
    assert.deepEqual(legacy(),[]);
    db.exec(finish);
  }
  assert.equal(lookup.get('0','1').digest,digest);
  assert.notEqual(lookup.get('0','1').digest,checksum('abd'));
  db.exec('DELETE FROM file_checks WHERE stream=1');
  assert.equal(lookup.get('0','1').digest,null);
  db.prepare(sql('DELETE FROM file_streams WHERE asset=?')).run('large');
  assert.equal(lookup.get('0','3').digest,digest);
  assert.equal(db.prepare('SELECT hex(bytes) AS content FROM file_parts WHERE stream=2').get().content,'78797A');
});
