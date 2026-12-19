// Shared by the site generator and the sandbox. Never use the URL as a selector,
// native event or record ID. Every destination is a fixed, reversible UI action.
export const topics={tasks:'Tasks',journal:'Journal & books',calendar:'Calendar',settings:'Preferences',data:'Data & sync'};
const project={event:'openWidget',source:'list/projects'};
const garden={event:'showJournalEntry',id:'j:trial-garden'};
const calendar=['#rail [data-action=open-calendar]'];
const journal=['#rail [data-id=journal]'];
const settings=['.top-actions [data-action=settings]'];
const backups=[...settings,'[data-panel=backups] > summary'];
const books=[...journal,'#journal-books-shortcut'];
const menu=['#day-actions > summary'];
const entry=['[data-action=journal-entry-menu]'];
export const files={
  'receive-list':{format:'kritado-list',version:1,title:'Seed exchange',tasks:[
    {title:'Pack the seed envelopes',section:'Before the swap',steps:['Write the variety','Add the harvest year']},
    {title:'Find the folding table',section:'Before the swap'},
    {title:'Collect leftover seeds',section:'Afterwards',notes:'Leave them in the library seed drawer.'}
  ]},
  'receive-book':{format:'kritado-book',version:1,title:'Kitchen herbs',chapters:[
    {title:'Mint tea',parts:[{text:'Tear a few mint leaves into a mug. Add hot water and let it stand for five minutes.'}],tags:['tea']},
    {title:'Thyme butter',parts:[{text:'Strip the leaves from two sprigs. Stir into softened butter with a little lemon zest.'}]}
  ]},
  'receive-entry':{format:'kritado-entry',version:1,title:'Cuttings',chapters:[
    {title:'A trick for starting mint',parts:[{text:'Keep the bottom pair of leaves above the waterline. Change the water every two days.'}],tags:['garden']}
  ]}
};
export const tours=[
  ['tasks','today','Plan today','Choose My picks to see what you set aside for today. Tick a task and try Undo.'],
  ['tasks','brief','Read your daily brief','Expand Plan the rest of your day. Try a 10-minute budget to find a quick task.',null,['#today-attention [data-action=suggest-today]']],
  ['tasks','weekend-project','Organize a project','Choose + Add section. Create “Finishing touches” and add “Hang the string lights”.',project],
  ['tasks','checklist','Work through a checklist','Check the supplies, edit the notes and save the task.',{event:'showTask',id:'soil'}],
  ['tasks','inbox','Sort the Inbox','Choose a list for each idea. Leave undecided items for later.',null,['#rail [data-id=inbox]',...menu,'#day-actions [data-action=review-inbox]']],
  ['tasks','schedule','Separate a plan from a deadline','Plan when to return the drill. Keep the due date or move it separately.',{event:'showTask',id:'drill'},['#task-schedule > summary']],
  ['tasks','repeat','Adjust a routine','Open the watering schedule and try a weekly repeat on two days.',{event:'showTask',id:'water:1825'},['#task-schedule > summary','#task-repeat > summary']],
  ['tasks','bulk','Move several tasks','Select tasks from the project and review their new destination.',project,[...menu,'#day-actions [data-action=bulk]']],
  ['tasks','trash','Recover a deleted task','Open the deleted task, expand Files and task actions and choose Restore.',null,['#rail [data-id=trash]']],
  ['tasks','quick-add','Capture an idea','Check how the title becomes a date, time, list and tag before adding it.',{event:'quickAdd',text:'Call tomorrow at 9am @Home #errands'}],
  ['tasks','smart-capture','Review an invitation','Pick the workshop date from a message with two dates. Check the time before saving.',{event:'sharedContent'}],
  ['tasks','templates','Reuse a task','Choose a template, review its steps and adapt it for a new task.',{event:'quickAdd'},['#capture-form [data-action=task-templates]']],
  ['tasks','search','Find a task','Search for “window”. Open the filters to narrow your results or save the search.',null,['.top-actions [data-action=search]']],
  ['tasks','focus','Set aside time','Choose a focus duration for the window box. You can stop the timer early.',{event:'showTask',id:'plants'},['#sheet [data-action=start-task-focus]']],
  ['tasks','lists','Arrange your lists','Move Weekend project up, try a group and save the new order.',null,['#edit-lists']],
  ['journal','timeline','Look through your diary','Open an entry or search for “mint” to find the notes behind your project.',null,journal],
  ['journal','write','Write a new entry','Try a heading, add a tag and save. Reopen the entry to edit it.',{event:'writeJournal'}],
  ['journal','prompts','Write from a prompt','Choose a journal template and adapt its questions for your own reflection.',null,[...journal,'.journal-tools > summary','.journal-tools [data-action=journal-template]']],
  ['journal','follow-ups','Pick out several tasks','Keep one action per line, review the proposed tasks and choose their lists.',garden,[...entry,'#sheet [data-action=journal-follow-ups]']],
  ['journal','linked-task','Turn a sentence into a task','Select “Find a clay pot for the mint” in the entry and choose Create task.',garden],
  ['journal','history','Compare earlier drafts','Open a saved version of the balcony plan and review the text before restoring it.',garden,['[data-action=journal-entry-menu]','#sheet [data-action=journal-history]']],
  ['journal','book','Read a book','Open a chapter or choose Reorder. The original diary entries stay on their dates.',null,[...books,'.book-shelf-row']],
  ['journal','reorder','Reorder chapters','Move a chapter and check the table of contents. The diary stays chronological.',null,[...books,'.book-shelf-row','[data-book-action=arrange]']],
  ['journal','reference','Keep a reference chapter','Read the book-only planting notes. They stay out of the journal timeline.',null,[...books,'.book-shelf-row','[data-id="j:trial-reference"].book-chapter']],
  ['journal','share-book','Share selected chapters','Choose chapters and tags, then preview the copy before saving it.',null,[...books,'.book-shelf-row','[data-book-action=share]']],
  ['calendar','month','Explore the month','Pick a date to preview tasks and entries. Choose Open day for the full list.',null,calendar],
  ['calendar','week','Plan a week','Select a different day and compare upcoming repeats with scheduled tasks.',null,[...calendar,'#calendar-range [data-id=week]']],
  ['calendar','day','See tasks beside your writing','Read today’s plan and journal together. Change the view to show just one.',null,[...calendar,'#calendar-range [data-id=day]']],
  ['calendar','review','Review your progress','Change the period and see which routines you completed.',null,[...calendar,'#calendar-range [data-id=week]','#period-review']],
  ['calendar','invitation','Import a calendar event','Review the time and destination of a sample calendar invitation before importing.',{event:'sharedContent'}],
  ['settings','appearance','Make it yours','Try Nakshatra, switch to dark mode or change the typeface.',null,[...settings,'[data-panel=appearance] > summary']],
  ['settings','welcome','Start from scratch','Choose a workspace and try the first-run examples in an empty sample.'],
  ['settings','planning','Set planning defaults','Choose where new tasks land and what happens to yesterday’s plans.',null,[...settings,'[data-panel=planning] > summary']],
  ['settings','activity','See activity','Look at completed routines and follow the link between a task and an entry.',null,[...settings,'[data-action=activity]']],
  ['settings','help','Browse in-app help','Search for “section” or “template” to find a walkthrough.',null,[...settings,'[data-panel=help] > summary','[data-action=feature-guide]']],
  ['data','import','Try a sample migration','Review the sample Microsoft To Do list and its checklist before copying.',null,[...backups,'[data-action=ms-todo]','#ms-todo-example']],
  ['data','receive-list','Accept a shared list','Review the seed exchange tasks and sections before adding a separate copy.'],
  ['data','receive-book','Bring in a book','Choose the Kitchen herbs chapters to keep and check the reading order.'],
  ['data','receive-entry','Receive a journal entry','Review a friend’s tip about growing mint and choose which details to import.'],
  ['data','journal-export','Export selected dates','Choose a date range and format for a journal download.',null,[...journal,'.journal-tools > summary','.journal-tools [data-action=journal-export]']],
  ['data','share-list','Share a list','Preview the project for sharing or choose Editable copy to pick individual tasks.',project,['#day-actions > summary','#day-actions [data-action=share]']],
  ['data','export','Keep a readable copy','Choose Export readable backup for an unencrypted download of the whole sample.',null,backups]
].map(([topic,id,title,hint,launch,controls=[]])=>({topic,id,title,hint,launch,controls}));
export const tourFor=hash=>tours.find(t=>hash==='#'+t.id)??tours[0];
