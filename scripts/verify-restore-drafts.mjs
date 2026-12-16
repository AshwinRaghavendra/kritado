import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {encodeDrafts,retainedOnRestore} from '../app/drafts.js';
import {partBytes} from '../app/file-parts.js';

const source=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('iOS replacement retains complete capture originals and rolls back on missing bytes',t=>{
  // Replay the host's own SQL, including the trigger that retires file parts.
  const swift=source('ios/Kritado/Store.swift');
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  for(const [,sql] of swift.matchAll(/execute\("(CREATE (?:TABLE|TRIGGER) IF NOT EXISTS (?:file_streams|file_parts|retire_parts)\b[^"]+)"/g))db.exec(sql);
  const retained=swift.match(/let retained = """([\s\S]+?)"""/)[1];
  const incomplete=db.prepare(retained+swift.match(/syncRows\(retained \+ """([\s\S]+?)"""/)[1]);
  const prune=db.prepare(retained+swift.match(/execute\(retained \+ "([^"]+)"/)[1]);
  const id=randomUUID(),unrelated=randomUUID(),original=randomBytes(8*1024*1024);
  const file={id,name:'scan.png',mime:'image/png',staged:true,byteLength:original.length};
  const drafts=new Map([
    ['share:'+randomUUID(),{label:'Scan',snapshot:{values:{sharedFile:[JSON.stringify(file)]}}}],
    ['capture',{label:unrelated,snapshot:{values:{sharedFile:['']}}}],
    ['task:retired',{label:'Replaced edit'}]
  ]);
  const args={'?1':encodeDrafts(retainedOnRestore(drafts))};
  const add=db.prepare('INSERT INTO file_streams(draft,size,touched) VALUES(?,?,0)');
  const stream=add.run(id,original.length).lastInsertRowid;
  const put=db.prepare('INSERT INTO file_parts VALUES(?,?,?)');
  for(let n=0;n*partBytes<original.length;n++)put.run(stream,n,original.subarray(n*partBytes,(n+1)*partBytes));
  put.run(add.run(unrelated,1).lastInsertRowid,0,Buffer.of(1));
  db.exec("INSERT INTO file_streams(asset,size,touched) VALUES('old',1,0)");
  function replace(){
    db.exec("BEGIN IMMEDIATE; DELETE FROM file_streams WHERE asset IS NOT NULL");
    if(incomplete.get({...args,'?2':String(partBytes)})){db.exec('ROLLBACK');return false;}
    prune.run(args);
    db.exec('COMMIT');
    return true;
  }
  db.prepare('DELETE FROM file_parts WHERE stream=? AND seq=2').run(stream);
  assert.equal(replace(),false);
  assert.equal(db.prepare("SELECT count(*) n FROM file_streams WHERE asset='old'").get().n,1);
  put.run(stream,2,original.subarray(2*partBytes,3*partBytes));
  assert.equal(replace(),true);
  assert.equal(db.prepare('SELECT count(*) n FROM file_streams').get().n,1);
  assert.equal(db.prepare('SELECT draft FROM file_streams').get().draft,id);
  const hash=createHash('sha256');
  for(const {bytes} of db.prepare('SELECT bytes FROM file_parts ORDER BY seq').iterate())hash.update(bytes);
  assert.equal(hash.digest('hex'),createHash('sha256').update(original).digest('hex'));
  db.exec('UPDATE file_parts SET bytes=zeroblob(1) WHERE seq=(SELECT max(seq) FROM file_parts)');
  assert.equal(replace(),false);
  db.exec('DELETE FROM file_streams');
  assert.equal(replace(),false);
});

test('the app and Share extension bundle privacy reasons for shared and selected files',()=>{
  const manifest=source('ios/PrivacyInfo.xcprivacy');
  assert.match(manifest,/NSPrivacyAccessedAPICategoryFileTimestamp/);
  for(const reason of ['C617.1','3B52.1'])assert.ok(manifest.includes('<string>'+reason+'</string>'));
  const project=source('ios/Kritado.xcodeproj/project.pbxproj');
  const rows=new Map([...project.matchAll(/^(\w+) = \{(isa = PBX.*)\};/gm)].map(([,key,row])=>[key,row]));
  const list=(row,property)=>row.match(new RegExp(property+' = \\(([^)]+)\\)'))[1].split(', ').map(id=>rows.get(id));
  for(const name of ['Kritado','KritadoShare']){
    const target=[...rows.values()].find(row=>row.startsWith('isa = PBXNativeTarget;')&&row.includes('name = '+name+';'));
    const resources=list(target,'buildPhases').filter(row=>row.includes('PBXResourcesBuildPhase'));
    const files=resources.flatMap(row=>list(row,'files')).map(row=>rows.get(row.match(/fileRef = (\w+)/)[1]));
    assert.equal(files.filter(row=>row.includes('path = PrivacyInfo.xcprivacy;')).length,1,name);
  }
});
