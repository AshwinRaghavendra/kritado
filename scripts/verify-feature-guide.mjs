import assert from 'node:assert/strict';
import {guideSections,findLessons} from '../app/feature-guide.js';
import {taskLessons} from '../app/guide-tasks.js';
import {journalLessons} from '../app/guide-journal.js';
import {platformLessons} from '../app/guide-platform.js';

const catalog=[...taskLessons,...journalLessons,...platformLessons];
const ids=items=>items.flatMap(section=>section.lessons.map(lesson=>lesson.id));
assert.equal(new Set(catalog.map(lesson=>lesson.id)).size,catalog.length,'Lesson links must be unambiguous');
const reached=new Set();
for(const platform of ['trial','windows','android','ios','mac']){
  const modes=platform==='ios'?[{}, {sync:true}, {todoImport:true}, {sync:true,todoImport:true}]:
    [{sync:platform!=='trial',todoImport:platform!=='trial'}];
  if(platform!=='trial')modes.push({assistant:true});
  for(const services of modes){
    for(const home of ['tasks','journal','both']){
      const groups=guideSections(home,platform,services);
      const visible=new Set(ids(groups));
      assert.equal(visible.has('journal-books'),home!=='tasks');
      assert.equal(visible.has('task-repeat'),home!=='journal');
      assert.equal(visible.has('journal-task-links'),home==='both');
      assert.equal(visible.has('workspace-sync'),Boolean(services.sync));
      assert.equal(visible.has('assistant-access'),Boolean(services.assistant));
      assert.equal(visible.has('journal-tag-widget'),home!=='tasks'&&['ios','android','windows'].includes(platform));
      assert.equal(visible.has('todo-account-import'),home!=='journal'&&Boolean(services.todoImport));
      for(const [host,id] of [['ios','ios-sticky-choice'],['windows','windows-journal-sticky'],['android','android-journal-sticky']]){
        assert.equal(visible.has(id),home!=='tasks'&&platform===host,id);
      }
      assert.equal(visible.has('task-calendar-handoff'),home!=='journal'&&platform!=='trial');
      for(const id of visible)reached.add(id);
      if(home!=='tasks')assert(ids(findLessons(groups,'  HERBS reading  ')).includes('journal-books'));
      assert.equal(findLessons(groups,'zzzzzzzzunknown').length,0);
      if(home!=='journal')assert(ids(findLessons(groups,'How do I recover a deleted task?')).includes('task-completion'));
    }
  }
}
for(const lesson of catalog){
  assert.match(lesson.id,/^[a-z][a-z0-9-]+$/);
  assert(lesson.title.trim()&&lesson.steps.length&&lesson.steps.every(step=>typeof step==='string'&&step.trim()),lesson.id);
  assert(reached.has(lesson.id),'No workspace or build exposes '+lesson.id);
}
console.log('Verified searchable instructions and workspace/platform visibility for '+catalog.length+' topics.');
