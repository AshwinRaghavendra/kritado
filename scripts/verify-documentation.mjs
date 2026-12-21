import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {join,posix} from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {readGuide} from './guide/site.mjs';
import {scope} from './source-scope.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));

test('the illustrated guide resolves its chapters, screenshots and example links',()=>{
  const {guide,chapters}=readGuide(root);
  assert.ok(chapters.length>0);
  for(const {nav,page} of chapters){
    assert.ok(guide.includes(nav)&&guide.includes(page),'Missing guide navigation or chapter');
  }
});

test('relative Markdown links point to files or directories in Git',()=>{
  const files=new Set(execFileSync('git',['ls-files','-z'],{cwd:root,encoding:'utf8'}).split('\0').filter(Boolean));
  const missing=[];
  for(const file of files){
    if(!file.endsWith('.md'))continue;
    const body=readFileSync(join(root,file),'utf8').replace(/^```[^]*?^```/gm,'');
    for(const [,link] of body.matchAll(/\]\(([^)\s]+)\)/g)){
      const path=link.split(/[?#]/)[0];
      if(!path||/^(?:[a-z]+:|\/\/)/i.test(path))continue;
      const target=posix.join(posix.dirname(file),decodeURIComponent(path)).replace(/\/$/,'');
      if(!files.has(target)&&![...files].some(name=>name.startsWith(target+'/')))missing.push(file+' → '+link);
    }
  }
  assert.deepEqual(missing,[]);
});

test('only documentation changes can skip platform checks',()=>{
  const docs=['README.md','docs/guide/data.md','docs/screenshots/start/example.png','docs/guide/examples/Tasks.csv'];
  assert.equal(scope(docs),'docs');
  assert.equal(scope([]),'full');
  for(const other of ['docs/settings-guide.html','BRAND.md','app/app.js','trial/guide.html','ios/Kritado/App.swift',
    '.github/workflows/security.yml','package-lock.json','docs/unknown.svg','other.md','docs/odd\nname.md']){
    assert.equal(scope([...docs,other]),'full',other);
  }
  assert.equal(scope(['app/notes.js','docs/notes.md']),'full');
  assert.equal(scope([...Array(301).fill('README.md'),'android/build.gradle']),'full');
});
