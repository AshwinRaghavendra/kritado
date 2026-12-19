// Walk the same sample tasks as the guide, using only the app's controls.
export default async function({page,open,shot}){
  const el=selector=>page.locator(selector);
  const click=selector=>el(selector).click();
  const action=name=>click('#sheet [data-action="'+name+'"]');
  const task=id=>click('#agenda [data-action=task][data-id="'+id+'"]');
  const scope=id=>click('#rail [data-action=scope][data-id="'+id+'"]');
  const field=name=>el('#task-form [name="'+name+'"]');
  const close=()=>action('close');
  const menu=async name=>{
    await click('#day-actions > summary');
    await click('#day-actions [data-action="'+name+'"]');
  };
  const scrollTo=selector=>el(selector).evaluate(node=>node.scrollIntoView({block:'start'}));
  const saveEdit=async()=>{
    await click('#task-form [type=submit]');
    await el('#sheet').waitFor({state:'hidden'});
  };
  const project=async(size='desktop')=>{
    await open(size,'weekend-project');
    await el('#agenda [data-id=balcony].task-body').waitFor();
  };
  const files=()=>click('#task-form .detail-extra > summary');

  await open('phone','list-notes');
  await el('.pin-open').waitFor();
  await shot('list-notes');
  await scrollTo('#list-checklists');
  await shot('reusable-checklist');
  await open('desktop','list-notes');
  await el('.pin-open').waitFor();
  await shot('project-plan');

  await open('desktop');
  await click('#agenda [data-action=star][data-id=drill]');
  await el('#agenda [data-id=drill].starred').waitFor();
  await shot('today');
  await click('#today-attention [data-action=suggest-today]');
  await click('#planning-tools > summary');
  await click('[data-group=undated] summary');
  await shot('suggestions');

  await open('phone','brief');
  await el('.brief-note').waitFor();
  await shot('daily-brief');
  await open('phone');
  await click('.nav-item[data-action=tasks-home]');
  await scope('home');
  await el('#inline-title').fill('Call tomorrow at 9am #ask');
  await shot('quick-add');

  await open('desktop');
  await scope('inbox');
  await click('#rail [data-action=add]');
  await el('#capture-title').fill('Find a clay pot for the mint\nCheck the watering can\nAsk about compost');
  await click('#capture-form summary');
  await shot('new-task');
  // Use a single capture for review so tasks with identical timestamps never shuffle.
  await el('#capture-title').fill('Find a clay pot for the mint');
  await click('#capture-form [type=submit]');
  await el('#sheet').waitFor({state:'hidden'});
  await menu('review-inbox');
  await el('#review-list').selectOption('projects');
  await shot('review-inbox');

  await open('phone');
  await click('#inline-form [data-action=expand-capture]');
  await action('capture-content');
  await el('#intake-body').fill('Garden workshop\nAppointment on December 21, 2026 at 10:30 AM.');
  await el('[data-choices] button').first().waitFor();
  await el('#intake-body').blur();
  await scrollTo('#sheet-title');
  await shot('smart-capture');
  await close();
  await task('soil');
  await field('notes').fill('Bring reusable bags.');
  await close();
  await click('#drafts-button');
  await shot('drafts');

  await open('desktop');
  await task('soil');
  await click('#task-schedule > summary');
  await field('planned').fill('2026-12-18');
  await field('plannedTime').fill('14:30');
  await field('duration').fill('20');
  await field('reminder').fill('2026-12-18T14:15');
  await click('#add-task-reminder');
  await field('extraReminder').first().fill('2026-12-18T15:30');
  await field('extraReminder').first().blur();
  await scrollTo('#task-schedule');
  await shot('schedule');

  await open('phone');
  await task('water:1825');
  await click('#task-schedule > summary');
  await click('#task-repeat > summary');
  await field('repeat').selectOption('weekly');
  await field('interval').fill('2');
  await click('[name=repeatDays][value="1"]');
  await click('[name=repeatDays][value="5"]');
  await scrollTo('#task-repeat');
  await shot('repeat');

  await open('phone');
  await task('drill');
  await field('notes').fill('Meet at the garden gate.');
  await click('#task-checklist > summary');
  for(const step of ['Charge the battery','Pack the drill bits','Bring the case']){
    await action('step-add');
    await el('#step-rows input[type=text]').last().fill(step);
  }
  await el('#step-rows input[type=checkbox]').first().check();
  await shot('checklist');
  await saveEdit();
  await task('drill');
  await field('notes').fill('Meet by the side entrance.');
  await saveEdit();
  await task('drill');
  await files();
  await el('#task-form summary').filter({hasText:'Recent edits'}).click();
  await scrollTo('#task-form .detail-extra');
  await shot('history');

  await project();
  await click('#rail [data-action=toggle-sections][data-id=projects][aria-expanded=false]');
  await click('#agenda [data-action=expand-steps][data-id=balcony]');
  await click('#agenda [data-action=expand-steps][data-id=plants]');
  await shot('sections');
  await task('balcony');
  await el('#task-form summary').filter({hasText:'Organize'}).click();
  await field('tags').fill('garden, weekend');
  await field('priority').check();
  await el('#task-form summary').filter({hasText:'Subtasks'}).click();
  page.once('dialog',dialog=>dialog.accept('Check the planter drainage'));
  await action('subtask-add');
  await el('#pending-subtasks .file-row').waitFor();
  await scrollTo('#task-schedule');
  await shot('organize');

  await project('phone');
  await click('#add-section');
  await el('#section-name').fill('Watering');
  await shot('new-section');
  await close();
  await menu('bulk');
  await click('#bulk-form input[value=sill]');
  await click('#bulk-form input[value=soil]');
  await shot('bulk');

  await open('desktop');
  await click('#edit-lists');
  await click('#list-order [aria-label="Edit Weekend project"]');
  await el('#list-order [name=location]').selectOption('new');
  await el('#list-order [name=newGroup]').fill('Garden');
  await shot('groups');
  await close();
  await click('#rail [data-action=add]');
  await action('task-templates');
  await click('.template-categories summary');
  await shot('templates');

  await open('desktop');
  await click('.top-actions [data-action=search]');
  const taskSearch=el('[data-action=search-scope][data-id=tasks]');
  if(await taskSearch.isVisible())await taskSearch.click();
  await click('#search-filters summary');
  await el('[name=filterList]').selectOption('projects');
  await el('[name=filterStatus]').selectOption('open');
  await el('#search-field').fill('window');
  await el('#search-results .task-body[data-id=soil]').waitFor({state:'detached'});
  await el('#search-results .task-body[data-id=sill]').waitFor();
  await shot('search');
  await click('#search-filters summary');
  await click('#save-search summary');
  await el('[name=filterName]').fill('Window box');
  await shot('save-filter');

  await open('phone');
  await task('plants');
  await action('start-task-focus');
  await el('#focus-form [name=minutes]').fill('15');
  await shot('focus');

  await project('phone');
  await menu('share');
  await shot('share');
  await project();
  await menu('share');
  await action('share-list-copy');
  await el('#copy-panel [data-field=selected]').first().check();
  await el('#copy-panel [data-field=selected]').nth(1).check();
  await el('#copy-panel summary').nth(1).click();
  await shot('editable-copy');

  await open('desktop');
  await click('#rail-library summary');
  await scope('completed');
  await menu('repeat-cleanup');
  await el('#repeat-cleanup-form [name=list]').selectOption('home');
  await shot('repeat-cleanup');

  await open('phone');
  await task('drill');
  await files();
  await action('trash');
  await click('.nav-item[data-action=tasks-home]');
  await click('#rail-library summary');
  await scope('trash');
  await task('drill');
  await files();
  await scrollTo('#task-form .detail-extra');
  await shot('restore');
}
