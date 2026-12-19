import {readFile} from 'node:fs/promises';

export default async function({page,open,shot}){
  const button=name=>page.getByRole('button',{name,exact:true}).first().click();
  const action=name=>page.locator('[data-action="'+name+'"]:visible').first().click();
  const more=()=>page.locator('.journal-tools > summary').click();
  const tools=()=>page.locator('#journal-writing-actions > summary').click();
  const journal=async(size='phone')=>{await open(size);await button('Journal');};
  const garden=async(size)=>{
    await journal(size);
    await page.locator('.journal-timeline-entry[data-id="j:trial-garden"]').click();
  };
  const book=async(size)=>{
    await journal(size);await button('Books');await page.locator('.book-shelf-row').click();
  };

  await open('desktop','book');
  await page.locator('.book-chapter[data-id="j:trial-cuttings"]:visible').click();
  await page.locator('.journal-read-title:visible').filter({hasText:'Two cuttings from Maya'}).waitFor();
  await shot('book-panes');
  await open('phone','book');
  await page.locator('#book-search').fill('Maya');
  await page.locator('.book-chapter:visible').waitFor();
  await shot('book-pages');

  await journal();
  await shot('timeline');
  await action('start-writing');
  await page.locator('.journal-title-field').fill('Potting the mint');
  await page.locator('.journal-text').fill('The mint has new roots. I found a clay pot with plenty of drainage.\n\nSet it beside the thyme.');
  await tools();
  await page.locator('.journal-editor-tools summary').click();
  await shot('writing-tools');

  await journal();
  await more();
  await button('Templates');
  await page.locator('[aria-label="Options for Daily reflection"]').click();
  await shot('templates');

  await garden('desktop');
  await action('journal-tag');
  await page.locator('#journal-search-filters summary').click();
  await page.locator('#journal-search-form [name=from]').fill('2026-12-12');
  await page.locator('#journal-search-form [name=to]').fill('2026-12-18');
  await page.locator('#journal-search-form [name=to]').blur();
  await shot('tag-search');

  await garden();
  await page.locator('.journal-reading').getByText('Find a clay pot for the mint.').selectText();
  await page.locator('.journal-selection-task').waitFor();
  await shot('selected-task');
  await page.locator('.journal-selection-task').click();
  await page.locator('#journal-task-form [name=list]').selectOption('projects');
  await page.locator('#journal-task-form [name=planned]').fill('2026-12-19');
  await button('Create task');
  await page.locator('.journal-link-title').filter({hasText:'Find a clay pot for the mint.'}).waitFor();
  await page.locator('.journal-link-title[data-id="plants"]').click();
  await action('journal-task-note');
  await page.locator('#journal-note-text').fill('Maya brought a pot of thyme. It fits the sunny end of the window box.');
  await shot('task-update');
  await button('Save update');
  await page.locator('#task-form .task-source').nth(1).waitFor();

  await garden();
  await action('journal-edit');
  await tools();
  await action('journal-link-task');
  await page.locator('#journal-task-query').fill('potting');
  await shot('link-task');
  await page.locator('#journal-task-picker button').click();
  await page.clock.setFixedTime(new Date('2026-12-18T11:45:00-08:00'));
  await page.locator('.journal-text').fill('The afternoon light reaches the window box. The thyme can go there.\n\nFind a clay pot for the mint.\nMeasure space for the can.');
  await action('journal-save');
  await action('journal-entry-menu');
  await action('journal-history');
  await page.locator('[data-version="1"] summary').click();
  await shot('version-history');
  await page.keyboard.press('Escape');
  await action('journal-entry-menu');
  await action('journal-follow-ups');
  await page.locator('#follow-up-lines textarea').fill('Find a clay pot for the mint\nMeasure space for the can');
  await button('Review tasks');
  await page.locator('#follow-up-review select').first().waitFor();
  for(const select of await page.locator('#follow-up-review select').all())await select.selectOption('projects');
  await shot('follow-ups');
  await button('Create linked tasks');
  await page.locator('.journal-link-title').filter({hasText:'Measure space for the can'}).waitFor();
  await page.clock.setFixedTime(new Date('2026-12-18T11:15:00-08:00'));

  await journal();
  await more();
  await button('Export journal');
  await page.locator('#journal-export-form [name=from]').fill('2026-12-12');
  await page.locator('#journal-export-form [name=format]').selectOption('html');
  await page.locator('#journal-export-form [name=logNotes]').check();
  await shot('journal-export');

  await journal();
  await button('Books');
  await button('New book');
  await page.locator('#book-name').fill('Winter herbs');
  await button('Create book');
  await button('Add entries');
  await page.locator('#book-entry-search').fill('mint');
  await page.locator('#book-entry-results [value="j:trial-cuttings"]').check();
  await page.locator('#book-entry-results [value="j:trial-garden"]').check();
  await shot('add-chapters');
  await button('Add to book');
  await page.locator('.book-chapter').nth(1).waitFor();

  await book('phone');
  await button('Reorder');
  await shot('reorder');
  await button('Done');
  await page.locator('.book-chapter[data-id="j:trial-cuttings"]').click();
  await shot('reading');
  await book('desktop');
  await button('Share book');
  await page.locator('[data-row="1"] [data-field=selected]').check();
  await page.locator('[data-row="1"] summary').click();
  await page.locator('[data-row="1"] [data-field="tag-0"]').check();
  await shot('share-book');
  await button('Preview shared copy');
  await page.getByText('Save editable file').waitFor();
  await shot('share-preview');

  await journal('desktop');
  await button('Books');
  await button('Import book');
  await page.locator('#sheet input[type=file]').setInputFiles({
    name:'Kitchen herbs.md',mimeType:'text/markdown',
    buffer:Buffer.from('# Kitchen herbs\n\n## Mint\n\nGive mint its own pot.\n\n## Thyme\n\nPick a sunny spot with room to grow.')
  });
  await page.locator('[data-row="1"] summary').click();
  await shot('import-book');
  await button('Import as new book');
  await page.locator('.book-chapter').first().waitFor();

  await open('desktop');await button('Calendar');
  await page.locator('#calendar-layer').selectOption('both');
  await shot('month');
  await button('Open day');
  await shot('day');
  await page.locator('.stream-title[data-id=soil]').click();
  await page.locator('#task-schedule > summary').click();
  await page.locator('#task-form [name=planned]').fill('2026-12-18');
  await button('Save changes');
  await button('Week');
  await button('Review');
  await page.locator('.journal-review-row').waitFor();
  await page.locator('#toast').waitFor({state:'hidden'});
  await shot('weekly-review');
  await open('phone');await button('Calendar');
  await button('Week');
  await page.locator('.date-cell[data-id="2026-12-19"]').click();
  await shot('week');

  // Preview the installed controls in the sample. No device, file picker,
  // calendar, account or widget service is contacted.
  const bridge=await readFile(new URL('../../.build/trial/native.js',import.meta.url),'utf8');
  const calendar=['BEGIN:VCALENDAR','VERSION:2.0',
    'BEGIN:VEVENT','UID:herbs','DTSTART:20261219T103000','SUMMARY:Herb workshop','END:VEVENT',
    'BEGIN:VEVENT','UID:herbs','DTSTART:20261219T103000','SUMMARY:Herb workshop','END:VEVENT',
    'BEGIN:VEVENT','UID:exchange','DTSTART:20261220T140000','SUMMARY:Seed exchange','END:VEVENT',
    'END:VCALENDAR'].join('\r\n');
  let device='Android';
  await page.route('**/native.js',route=>route.fulfill({contentType:'text/javascript',body:bridge
    .replace('is'+device+'=false','is'+device+'=true')
    .replace("case 'load':","case 'stickyStyle':return {paper:'sky',titleOnly:false};"+
      "case 'pick':if(data.purpose==='calendar')return "+JSON.stringify({name:'garden-club.ics',text:calendar})+";return null;case 'load':")}));
  await garden();
  await action('journal-edit');
  await action('journal-add-file');
  await shot('insert');
  await open('phone');await button('Calendar');
  await page.locator('#calendar-task-actions summary').click();
  await page.locator('#calendar-import').click();
  await page.locator('#calendar-import-options').waitFor();
  await shot('import-events');
  await button('Import 2 tasks');
  await page.locator('.date-cell[data-id="2026-12-19"]').click();
  await page.locator('.selected-agenda').getByText('Herb workshop').waitFor();

  device='Windows';
  await garden('desktop');
  await action('journal-entry-menu');
  await action('journal-sticky');
  await page.locator('#title-only').check();
  await shot('sticky-note');
  await open('desktop');await button('Calendar');
  await page.locator('.selected-agenda [data-id=soil]').click();
  await page.locator('#task-schedule > summary').click();
  await action('calendar-handoff');
  await page.locator('#event-form [name=alert]').selectOption('15');
  await shot('add-event');
}
