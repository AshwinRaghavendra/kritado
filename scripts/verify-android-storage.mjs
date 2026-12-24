// Exercise the Android attachment and sync statements on isolated in-memory databases.
// Device tests separately cover Keystore and authenticated frame I/O.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';

const read=name=>readFileSync(new URL('../android/src/app/kritado/planner/'+name+'.java',import.meta.url),'utf8');
const sync=read('SyncStore');
const statements=[read('Store'),read('AttachmentParts'),sync].flatMap(source=>source.replace(/"\s*\+\s*"/g,'').split('"'));
function sql(prefix){
  const query=statements.find(value=>value.startsWith(prefix));
  assert.ok(query,'Missing Android SQL for '+prefix);
  return query;
}
function current(db){
  return Boolean(db.prepare(sql("SELECT 1 FROM sqlite_master WHERE type='table' AND name='sync_rows'")).get());
}
function syncSchema(db){
  for(const name of ['sync_control','sync_seen','sync_chunks','sync_excluded'])
    db.exec(sql('CREATE TABLE IF NOT EXISTS '+name));
  if(db.prepare(sql('SELECT workspace FROM sync_control')).get()&&!current(db))return;
  if(db.prepare(sql("SELECT 1 FROM sqlite_master WHERE type='table' AND name IN")).get()){
    const triggers=sync.match(/for\(String trigger:new String\[\]\{([^}]+)\}/)[1];
    for(const [,name] of triggers.matchAll(/"(sync_\w+)"/g))db.exec(sql('DROP TRIGGER IF EXISTS ')+name);
    for(const name of ['sync_scope','sync_shadow','sync_dirty'])db.exec(sql('DROP TABLE IF EXISTS '+name));
  }
  db.exec(sql('CREATE TABLE IF NOT EXISTS sync_rows'));
  db.exec(sql('CREATE INDEX IF NOT EXISTS sync_dirty_rows'));
  for(const [event,row] of [['INSERT','NEW'],['DELETE','OLD']])
    db.exec(sql('CREATE TRIGGER IF NOT EXISTS sync_rows_').replaceAll('@event',event).replaceAll('@row',row));
}
function bind(db){
  db.prepare(sql('INSERT INTO sync_control')).run('test','actor');
  db.exec(sql('INSERT INTO sync_rows(k) SELECT kind'));
}
const dirty=db=>db.prepare(sql('SELECT k FROM sync_rows WHERE dirty=1')).all('').map(row=>row.k);
function fixture(t){
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec(sql('CREATE TABLE records '));
  db.exec(sql('CREATE TABLE IF NOT EXISTS file_parts'));
  for(const prefix of ['CREATE TABLE IF NOT EXISTS file_objects','CREATE TABLE IF NOT EXISTS file_refs',
    'CREATE INDEX IF NOT EXISTS file_ref_hash','CREATE VIEW IF NOT EXISTS saved_files'])db.exec(sql(prefix));
  const inline=db.prepare(sql('INSERT OR REPLACE INTO records(kind,id,payload,content,reminder)'));
  const object=db.prepare(sql('INSERT INTO file_objects'));
  const ref=db.prepare(sql('INSERT INTO file_refs'));
  const legacy=db.prepare(sql("SELECT id FROM records WHERE kind='attachment' AND (content"));
  const clear=db.prepare(sql("UPDATE records SET content=NULL WHERE kind='attachment'"));
  const owned=db.prepare(sql('SELECT token FROM file_parts WHERE token=? UNION ALL'));
  const dereference=db.prepare(sql('DELETE FROM file_objects WHERE token='));
  const size=db.prepare(sql('SELECT coalesce(sum(length(content)),0)'));
  return {db,inline,object,ref,clear,owned,dereference,legacy:()=>legacy.all().map(row=>row.id).sort(),
    size:()=>Object.values(size.get())[0]};
}

test('Android upgrade detection leaves old data readable and a failed conversion rolls back',t=>{
  const {db,inline,object,ref,clear,owned,legacy,size}=fixture(t);
  inline.run('attachment','a','{"id":"a"}','YWJj',null);
  inline.run('attachment','b','{"id":"b","byteLength":3}',null,null);
  db.exec("INSERT INTO file_parts VALUES('b','original',3)");
  syncSchema(db);
  bind(db);
  db.exec('UPDATE sync_rows SET dirty=0');
  const hash=createHash('sha256').update('abc').digest('base64');
  const read=()=>db.prepare('SELECT id,payload,content FROM records ORDER BY id').all();
  const original=read();
  assert.deepEqual(legacy(),['a','b']);
  assert.deepEqual(read(),original);
  assert.equal(size(),8);
  assert.ok(owned.get('original','original'));
  const moveInline=()=>{
    object.run(hash,'new-token',3);
    ref.run('a',hash);
    clear.run('a');
  };
  db.exec('BEGIN');moveInline();
  assert.deepEqual(legacy(),['b']);
  assert.throws(()=>object.run(hash,'duplicate',3));
  db.exec('ROLLBACK');
  assert.deepEqual(read(),original);
  assert.equal(owned.get('new-token','new-token'),undefined);
  assert.ok(owned.get('original','original'));
  db.exec('BEGIN');moveInline();
  ref.run('b',hash);
  db.exec("DELETE FROM file_parts WHERE owner='b'");
  assert.deepEqual(legacy(),[]);
  db.exec('COMMIT');
  assert.equal(size(),8,'The backup counts logical files even when encrypted bytes are shared');
  assert.equal(db.prepare('SELECT count(*) AS n FROM file_objects').get().n,1);
  assert.equal(db.prepare('SELECT rev FROM sync_control').get().rev,0);
  assert.deepEqual(dirty(db),[]);
  assert.deepEqual(read(),original.map(row=>Object.assign(Object.create(null),row,{content:null})));
});

test('Android first link seeds all kinds atomically, edits retain their base and exclusions recheck owners',t=>{
  const {db,inline}=fixture(t);
  syncSchema(db);
  const kinds=['attachment','book','journal','list','settings','task','template'];
  const replace=kind=>inline.run(kind,'x','{}',null,null);
  kinds.forEach(replace);
  assert.deepEqual(dirty(db),[]);
  db.exec('BEGIN');bind(db);db.exec('ROLLBACK');
  assert.deepEqual(dirty(db),[]);
  assert.equal(db.prepare('SELECT * FROM sync_control').get(),undefined);
  db.exec('BEGIN');bind(db);db.exec('COMMIT');
  assert.deepEqual(dirty(db),kinds.map(k=>k+'/x'));
  const plan=db.prepare('EXPLAIN QUERY PLAN '+sql('SELECT k FROM sync_rows WHERE dirty=1')).all('');
  assert.ok(plan.some(row=>row.detail.includes('sync_dirty_rows')));
  const write=db.prepare(sql('INSERT OR REPLACE INTO sync_rows(k,value,dirty)'));
  const ack=(key,value,keepDirty=0)=>write.run(key,value,keepDirty,key);
  const base=key=>db.prepare(sql('SELECT value FROM sync_rows WHERE k=?')).get(key)?.value;
  for(const kind of kinds)ack(kind+'/x','prior');
  syncSchema(db);
  assert.deepEqual(dirty(db),[]);
  replace('task');
  assert.equal(base('task/x'),'prior');
  ack('task/x','sent',1);
  ack('book/x','clean',1);
  ack('journal/deleted','orphan',1);
  assert.deepEqual(dirty(db),['task/x']);
  assert.equal(base('task/x'),'sent');
  ack('task/x','clean');
  for(const operation of [()=>replace('attachment'),()=>db.exec("DELETE FROM records WHERE kind='attachment'")]){
    db.prepare(sql('INSERT OR IGNORE INTO sync_excluded')).run('x');
    db.exec("UPDATE sync_rows SET dirty=1 WHERE k='attachment/x'");
    assert.deepEqual(dirty(db),[]);
    operation();
    assert.deepEqual(dirty(db),['attachment/x','journal/x','task/x']);
    assert.equal(base('attachment/x'),'prior');
    assert.equal(base('journal/x'),'prior');
    db.exec('UPDATE sync_rows SET dirty=0');
  }
  replace('book');
  inline.run('task','no-base','{}',null,null);
  db.exec("DELETE FROM records WHERE kind='book'");
  const cleanup=db.prepare(sql('SELECT s.k, CASE WHEN s.dirty=0')).all('');
  assert.ok(cleanup.every(row=>row.k!=='task/no-base'));
  assert.deepEqual(cleanup.filter(row=>Object.values(row)[1]!=null).map(row=>row.k),['attachment/x','journal/deleted']);
  assert.equal(db.prepare('SELECT rev FROM sync_control').get().rev,6);
});

test('Android requeues an interrupted comparison before reading the first page',t=>{
  const {db,inline}=fixture(t);
  syncSchema(db);
  for(let i=0;i<21;i++)inline.run('task','t'+i,'{}',null,null);
  bind(db);
  const first=dirty(db);
  const write=db.prepare(sql('INSERT OR REPLACE INTO sync_rows(k,value,dirty)'));
  for(const key of first)write.run(key,'base',0,key);
  assert.equal(dirty(db).length,1);
  const interrupted=db.prepare(sql('SELECT 1 FROM sync_rows WHERE value IS NOT NULL'));
  assert.ok(interrupted.get());
  db.exec(sql('UPDATE sync_rows SET value=NULL,dirty=1'));
  assert.deepEqual(dirty(db),first);
  assert.equal(interrupted.get(),undefined);
  assert.equal(db.prepare('SELECT count(*) AS n FROM records').get().n,21);
});

test('Android keeps the old queue and triggers until disconnect and rolls back an interrupted switch',t=>{
  const {db,inline}=fixture(t);
  db.exec(sql('CREATE TABLE IF NOT EXISTS sync_control'));
  db.exec(`CREATE TABLE sync_dirty(k TEXT PRIMARY KEY);
    CREATE TABLE sync_shadow(k TEXT PRIMARY KEY,value TEXT NOT NULL);
    CREATE TABLE sync_scope(workspace TEXT PRIMARY KEY);
    INSERT INTO sync_control(singleton,workspace,actor,pending) VALUES(1,'old','writer','outgoing');
    INSERT INTO sync_shadow VALUES('task/x','base');
    CREATE TRIGGER sync_insert AFTER INSERT ON records BEGIN INSERT OR REPLACE INTO sync_dirty VALUES(NEW.kind||'/'||NEW.id); END;
    CREATE TRIGGER sync_book_delete AFTER DELETE ON records BEGIN INSERT OR REPLACE INTO sync_dirty VALUES('book/'||OLD.id); END;`);
  syncSchema(db);
  assert.equal(current(db),false);
  assert.equal(db.prepare("SELECT 1 FROM sqlite_master WHERE name='sync_rows'").get(),undefined);
  inline.run('task','x','{}',null,null);
  const disconnect=()=>{
    db.exec('BEGIN; DELETE FROM sync_control');
    syncSchema(db);
    assert.equal(current(db),true);
  };
  disconnect();db.exec('ROLLBACK');
  assert.equal(db.prepare('SELECT pending FROM sync_control').get().pending,'outgoing');
  assert.equal(db.prepare('SELECT k FROM sync_dirty').get().k,'task/x');
  assert.equal(db.prepare('SELECT value FROM sync_shadow').get().value,'base');
  assert.equal(current(db),false);
  disconnect();db.exec('COMMIT');
  assert.deepEqual(db.prepare("SELECT name FROM sqlite_master WHERE name IN ('sync_dirty','sync_scope','sync_shadow','sync_insert','sync_book_delete')").all(),[]);
  assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='trigger' AND tbl_name='records'").get().n,2);
  assert.deepEqual(dirty(db),[]);
  bind(db);
  assert.deepEqual(dirty(db),['task/x']);
});

test('Android shared files survive a partial removal and a rolled-back replacement',t=>{
  const {db,inline,ref,object,legacy,owned,dereference}=fixture(t);
  assert.deepEqual(legacy(),[]);
  object.run('hash','token',20);
  for(const id of ['a','b']){
    inline.run('attachment',id,JSON.stringify({id}),null,null);
    ref.run(id,'hash');
  }
  assert.deepEqual(legacy(),[]);
  db.exec("DELETE FROM file_refs WHERE owner='a'");
  dereference.run('token');
  assert.ok(owned.get('token','token'));
  assert.deepEqual(legacy(),['a'],'A missing disk reference must prevent successful verification');
  db.exec('BEGIN; DELETE FROM file_refs; DELETE FROM file_objects; ROLLBACK');
  assert.ok(owned.get('token','token'));
  db.exec("DELETE FROM file_refs WHERE owner='b'");
  dereference.run('token');
  assert.equal(owned.get('token','token'),undefined);
});
