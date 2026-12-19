// Shared by the site generator and the sandbox. Never use the URL as a selector,
// native event or record ID. Every destination is a fixed, reversible UI action.
export const topics={tasks:'Tasks',journal:'Journal & books',calendar:'Calendar',settings:'Settings',data:'Data & sync'};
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
  ['tasks','today','Plan your day','Open My picks to see the tasks you chose for today. Check one off, then select Undo.'],
  ['tasks','list-notes','Keep a plan beside your tasks','Open the pinned balcony plan to read the original journal entry. Below the tasks, try the “Pot a cutting” checklist and reset it for the next plant.',project],
  ['tasks','brief','Read your daily brief','Select the mint reminder to open Weekend project. Back in the brief, try “Not today” to hide it for the day.',null,['#today-attention [data-action=suggest-today]']],
  ['tasks','weekend-project','Organize a project','Select “Add section” and name it “Finishing touches”. Add a task called “Hang the string lights” to that section.',project],
  ['tasks','checklist','Work through a checklist','Check off “Bring two reusable bags”, edit the notes and save the task.',{event:'showTask',id:'soil'}],
  ['tasks','inbox','Sort your inbox','Choose a list for each task. If you’re unsure where a task belongs, leave it in the Inbox.',null,['#rail [data-id=inbox]',...menu,'#day-actions [data-action=review-inbox]']],
  ['tasks','schedule','Plan a task without changing its deadline','Pick a day to return the drill. You can change the planned date and the due date separately.',{event:'showTask',id:'drill'},['#task-schedule > summary']],
  ['tasks','repeat','Set a repeating schedule','Change “Water the herbs” to repeat weekly, then pick two days of the week.',{event:'showTask',id:'water:1825'},['#task-schedule > summary','#task-repeat > summary']],
  ['tasks','bulk','Move several tasks at once','Select a few tasks from Weekend project and choose which list to move them to.',project,[...menu,'#day-actions [data-action=bulk]']],
  ['tasks','trash','Restore a deleted task','Open “Return the spare tray”, expand “Files and task actions” and select “Restore task”.',null,['#rail [data-id=trash]']],
  ['tasks','quick-add','Try Quick Add','Check the date, time, list and tag Kritado found in the task title before you add it.',{event:'quickAdd',text:'Call tomorrow at 9am @Home #errands'}],
  ['tasks','smart-capture','Try Smart Capture','The invitation gives a workshop date and a reply deadline. Choose the workshop date and check the time.',{event:'sharedContent'}],
  ['tasks','templates','Start with a task template','Choose a template, then edit the steps to fit your task.',{event:'quickAdd'},['#capture-form [data-action=task-templates]']],
  ['tasks','search','Find a task','Search for “window”. Use Filters to narrow the results or save the search.',null,['.top-actions [data-action=search]']],
  ['tasks','focus','Start a focus timer','Choose how long to spend picking plants for the window box. You can stop the timer at any time.',{event:'showTask',id:'plants'},['#sheet [data-action=start-task-focus]']],
  ['tasks','lists','Organize your lists','Move Weekend project up or add it to a group, then save your changes.',null,['#edit-lists']],
  ['journal','timeline','Browse your journal','Open an entry or search for “mint” to find the notes about growing herbs.',null,journal],
  ['journal','write','Write a journal entry','Give your entry a title, add a tag and save it. Open it again to make an edit.',{event:'writeJournal'}],
  ['journal','prompts','Write from a prompt','Choose a journal template and use its questions to start an entry.',null,[...journal,'.journal-tools > summary','.journal-tools [data-action=journal-template]']],
  ['journal','follow-ups','Create tasks from a journal entry','Put each action on a separate line. Review the suggested tasks and choose a list for each one.',garden,[...entry,'#sheet [data-action=journal-follow-ups]']],
  ['journal','linked-task','Turn a sentence into a task','Select “Find a clay pot for the mint” in the entry, then choose “Create task”.',garden],
  ['journal','history','Compare saved versions','Open an earlier version of the balcony plan. Compare it with the current entry before you restore it.',garden,['[data-action=journal-entry-menu]','#sheet [data-action=journal-history]']],
  ['journal','book','Find a chapter by title','Search for “Maya” in Balcony garden. Open “Two cuttings from Maya”, then choose Next to read the balcony plan.',null,[...books,'.book-shelf-row']],
  ['journal','reorder','Reorder chapters','Move a chapter in Balcony garden. The order changes in the book, while your journal stays in date order.',null,[...books,'.book-shelf-row','[data-book-action=arrange]']],
  ['journal','reference','Keep an entry in a book only','Read the planting notes in Balcony garden. This chapter stays out of your journal timeline.',null,[...books,'.book-shelf-row','[data-id="j:trial-reference"].book-chapter']],
  ['journal','share-book','Share selected chapters','Choose which chapters and tags to include. Preview the book before saving a copy.',null,[...books,'.book-shelf-row','[data-book-action=share]']],
  ['calendar','month','Explore the month','Choose a date to preview its tasks and journal entries. Select “Open day” to see them all.',null,calendar],
  ['calendar','week','Plan your week','Select a day to see what’s scheduled and which tasks will repeat.',null,[...calendar,'#calendar-range [data-id=week]']],
  ['calendar','day','See tasks and journal entries together','See today’s tasks and journal entries on the same screen. Switch to Tasks or Journal to focus on one.',null,[...calendar,'#calendar-range [data-id=day]']],
  ['calendar','review','Review your progress','Choose a date range to see which routines you completed.',null,[...calendar,'#calendar-range [data-id=week]','#period-review']],
  ['calendar','invitation','Import a calendar event','Check the time of the garden workshop and choose a list before adding it as a task.',{event:'sharedContent'}],
  ['settings','appearance','Change the theme or font','Try the Nakshatra theme, switch to dark mode or choose a different font.',null,[...settings,'[data-panel=appearance] > summary']],
  ['settings','welcome','Choose your workspace','Start with tasks, a journal or both. Try a guided example before adding anything of your own.'],
  ['settings','planning','Set planning defaults','Choose a default list for new tasks and decide what to do with unfinished plans from yesterday.',null,[...settings,'[data-panel=planning] > summary']],
  ['settings','activity','Review recent activity','Look at the tasks you’ve completed and the journal entries you’ve written.',null,[...settings,'[data-action=activity]']],
  ['settings','help','Find a feature','Search for “section” or “template” to find step-by-step instructions.',null,[...settings,'[data-panel=help] > summary','[data-action=feature-guide]']],
  ['data','import','Try a Microsoft To Do import','Review Weekend plans and the checklist for the farmers market before importing the sample list.',null,[...backups,'[data-action=ms-todo]','#ms-todo-example']],
  ['data','receive-list','Import a shared list','Review the tasks and sections in Seed exchange, then import your own copy.'],
  ['data','receive-book','Import a shared book','Choose which chapters of Kitchen herbs to keep and check their order before importing.'],
  ['data','receive-entry','Import a shared journal entry','Read a friend’s tip about growing mint and choose which details to keep.'],
  ['data','journal-export','Export entries by date','Choose a date range and file format, then download the journal entries.',null,[...journal,'.journal-tools > summary','.journal-tools [data-action=journal-export]']],
  ['data','share-list','Share a list','Preview the project or choose “Editable copy” to select individual tasks to share.',project,['#day-actions > summary','#day-actions [data-action=share]']],
  ['data','export','Export a readable backup','Choose “Export readable backup” to download your changes and all the sample data in an unencrypted file.',null,backups]
].map(([topic,id,title,hint,launch,controls=[]])=>({topic,id,title,hint,launch,controls}));
export const tourFor=hash=>tours.find(t=>hash==='#'+t.id)??tours[0];
