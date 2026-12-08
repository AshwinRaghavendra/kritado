export const journalLessons = [
  {
    id: 'journal-share-copy', title: 'Share chapters or a passage',
    steps: ['In Books, open the book and choose Share book. Select the chapters to send. Use Edit what is shared to shorten the text or include a date, tags, images or specific PDF pages.',
      'For one entry, open Entry options → Share a copy. Select a passage in the saved entry first if you want to share only those lines.',
      'Preview shared copy shows what the recipient gets. Choose Share file or Save editable file to give them their own editable copy. Save Markdown and Copy text use the same selection.']
  },
  {
    id: 'journal-import-copy', title: 'Import writing or a Markdown book',
    steps: ['Open Journal → Books → Import book. Choose a shared entry, book or Markdown file. Review the chapters, choose the ones to keep, and set dates for undated writing.',
      'For Markdown, choose which heading level starts a chapter. Expand Review chapter to rename a chapter or join it to the one above. Choose Import when the order and contents look right.']
  },
  {
    id: 'journal-write', title: 'Write and save a diary entry',
    steps: [
      'Open Journal and choose Write entry. Give it a title if you like. Write as many paragraphs as you need, up to 40,000 characters.',
      'Choose Save. The check mark and save time confirm that this version is saved. Open it from Timeline to read it. Choose Edit when you want to change it.',
      'With a keyboard, press N from Journal to start another entry. While writing, Ctrl+S or ⌘S saves and keeps the cursor in your text.'
    ]
  },
  {
    id: 'journal-drafts', title: 'Keep a draft or undo an accidental edit',
    steps: [
      'Edit a saved entry, change a line and choose Cancel. Choose Discard changes to keep the original, or Keep editing to return to the draft.',
      'To continue an unfinished edit, open Drafts or choose Resume draft on the entry. If a save fails, keep the editor open and choose Retry save.'
    ]
  },
  {
    id: 'journal-history', title: 'Read or restore an earlier version',
    steps: [
      'Open a saved entry and choose Version history. Expand an earlier save to compare its title and full text with the current version.',
      'Choose Restore this version to bring it back. The text it replaces goes into history. If you have an unfinished edit, review the confirmation before discarding it.'
    ]
  },
  {
    id: 'journal-sync-conflict', title: 'Keep two edits to the same passage', requires: ['sync'],
    steps: [
      'If the saved entry changes on another device while you are editing the same passage, the editor offers Save as new entry. Choose it to save your draft alongside the changed original.',
      'Use Timeline to open each entry and compare the wording. You can copy the lines you want to keep into one entry and save it.'
    ]
  },
  {
    id: 'journal-format', title: 'Format writing and preview it',
    steps: [
      'In the editor, select a phrase and open Writing tools → Format. Choose Bold or Italic. For a whole line, try a heading, bulleted list, numbered list or quote.',
      'Choose Writing tools → Preview to see the finished page. Close the preview to keep writing, then choose Save.'
    ]
  },
  {
    id: 'journal-templates', title: 'Start with a prompt or make a template',
    steps: [
      'Open the Journal’s More menu (···) and choose Templates. Choose Use beside a starter such as Meeting notes. To add its prompts below an existing draft, open Writing tools → Use a template.',
      'Under Examples, choose Customize to adapt the prompts, or choose New template to write your own. Saved templates appear first. Use Edit to change or delete one.',
      'To reuse the structure of something you wrote, open the saved entry and choose Entry options → Save as template. Replace the personal details with prompts before saving.'
    ]
  },
  {
    id: 'journal-dates', title: 'Browse the timeline and write for a specific date',
    steps: [
      'Use Timeline to read recent entries by month. Choose Calendar, open a date, then choose Write entry to file a memory on that date.',
      'Use More (···) → Day to read the entries for a day. The entry shows its recorded time and time zone.',
      'To correct the journal date, open the saved entry, choose Entry options, set Entry date and choose Change date. The original recording time stays with the entry.'
    ]
  },
  {
    id: 'journal-tags', title: 'Organize entries with tags and rediscover memories',
    steps: [
      'In an entry, choose Edit → Writing tools → Tags. Type a tag such as garden, or separate several tags with commas. Choose Apply tags, then Save.',
      'Tap #garden on the saved entry to see its matching timeline. Back to entry takes you back to what you were reading.',
      'In Timeline, open More (···) and choose On this day to find memories from today’s date in earlier years. You can combine it with a tag, then choose Clear filters to see all entries.'
    ]
  },
  {
    id: 'journal-search', title: 'Find a passage, date or web link',
    steps: [
      'Open Journal → More (···) → Find entries. Search for a phrase from the middle or end of a long entry. Open a result to read the full text.',
      'Narrow the search with From and Through. Choose Contains → Web link to find entries containing a link, even if you forget the title.'
    ]
  },
  {
    id: 'journal-books', title: 'Arrange journal entries into a book',
    steps: [
      'For a Nitya Stotra book, save each stotra as a titled journal entry. Paste its text in the script you read, keeping the verse breaks.',
      'Open Journal → Books → New book. Enter Nitya Stotra, choose Create book, then Add entries. Select each stotra, searching again as needed, and choose Add to book.',
      'Open Reorder. Move entries up or down into your recitation order and choose Done. Tap a title to read it, then use Next chapter or Previous chapter. Choose Continue reading from the contents to return to your place on this device. Choose Export book as Markdown to save the chapters in order with the original line breaks.'
    ]
  },
  {
    id: 'journal-book-membership', title: 'Use the same entry in two books',
    steps: [
      'Read an entry from a book and choose Entry options → Add to book. Select a second book, or create one. Each book keeps its own reading order.',
      'Edit a verse and choose Save. The correction appears in both books and on the entry’s original date in Timeline and Calendar.',
      'To take it out of just one book, open that book and choose Reorder (Manage entry for a single entry), then Remove from book. You can still read the entry in Journal and in its other books.',
      'To remove the book itself, choose Delete book and confirm. The entries and their attachments stay in Journal and in other books.'
    ]
  },
  {
    id: 'journal-trash', title: 'Recover an entry from Trash',
    steps: [
      'On a saved entry, Entry options → Move to Trash hides it from Journal and every book that includes it. Choose Undo to bring it straight back.',
      'Later, open Journal → More (···) → Trash and choose Restore entry. It returns to its date and its places in each book.',
      'Delete permanently in Trash erases the entry and removes it from every book. Check the title and date before confirming.'
    ]
  },
  {
    id: 'journal-media', title: 'Attach files and browse them in Gallery', requires: ['native'],
    steps: [
      'While editing, put the cursor between two paragraphs. Choose Insert, select a photo or PDF, then Save. To move it, place the cursor elsewhere and choose Insert → Place at cursor.',
      'Open Journal → More (···) → Gallery. Tap a photo to zoom, a PDF to read its pages or a recording to play it. Choose Save original in the reader for a separate copy. Open the entry title to read the writing around it.',
      'In Find entries, use Contains → Photo or Voice recording to narrow your search. To detach a file, edit the entry, open the attachment, choose Remove attachment, then Save.'
    ]
  },
  ...['windows', 'android'].map(platform => ({
    id: 'journal-record-' + platform, title: 'Capture a photo or voice note', requires: [platform],
    steps: [
      'While writing, choose Insert. Choose Take photo or Record audio. Allow the requested camera or microphone access if you want to capture it.',
      'Finish the capture, then save the journal entry. Open the attachment in the saved entry to see the picture or play the recording.'
    ]
  })),
  {
    id: 'journal-export', title: 'Export a selection of journal entries',
    steps: [
      'Open Journal → More (···) → Export journal and set From and Through to the dates you want.',
      'Choose Plain text for readable writing, Markdown for formatted text or Web page for HTML. Save export creates a readable file. Anyone with access to that file can read the entries.'
    ]
  },
  {
    id: 'journal-print', title: 'Print an entry or export its photos', requires: ['native'],
    steps: [
      'Open a saved entry and choose Entry options → Print / PDF. In the system print dialog, choose a printer or an available PDF destination.',
      'To share a web page with pictures, use Journal → More (···) → Export journal, choose Web page and turn on Embed attached photos before saving the export.'
    ]
  },
  {
    id: 'journal-task-links', title: 'Connect a journal entry to a task', requires: ['tasks'],
    steps: [
      'In the journal editor, choose Writing tools → Link task. Find an existing task, select it and save the entry. Open its title under Linked tasks to return to the task.',
      'To turn a sentence into a new task, select the words in a saved entry and choose Entry options → Create follow-up task. Check the title, list and plan date, then choose Create task.',
      'To create several tasks together, select the action lines in a saved entry and choose Entry options → Create tasks from lines. Review the titles and lists, then choose Create linked tasks.',
      'On a task, expand Journal references to reopen linked writing or choose Add task note to log a dated update. To export these notes with journal entries, select Include dated task notes in Export journal.'
    ]
  },
  {
    id: 'journal-day-review', title: 'Review your tasks alongside your writing', requires: ['tasks'],
    steps: [
      'In Calendar choose Tasks + Journal and open a date. The day shows tasks first and journal entries below. Open an item to see its details.',
      'Open Journal → More (···) → Day. Expand Tasks for this day to see added tasks, completions and recorded focus time. While editing an entry for a day with completions, choose Writing tools → Insert completed tasks to copy that list into your text.',
      'From Day, choose More (···) → Review and select Day or Week. For an open plan, choose Move plan, Leave scheduled or Create follow-up. Choose Write a reflection to keep a dated review.'
    ]
  }
];
