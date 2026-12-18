export const journalLessons = [
  {
    id: 'journal-share-copy', title: 'Share chapters or a passage',
    steps: ['In Books, open the book and choose Share book. Select the chapters to send. Use Edit what is shared to shorten the text or include a date, tags, images or specific PDF pages.',
      'For one entry, open Entry options → Share a copy. Select a passage first to share only those lines. The original title is left out when you share a passage.',
      'Preview shared copy shows what the recipient gets. Choose Save editable file or, when available, Share file. Anyone with the file can read it. The recipient can edit their copy independently.']
  },
  {
    id: 'journal-import-copy', title: 'Import writing or a Markdown book',
    steps: ['Open Journal → Books → Import book. Choose a shared entry, book or Markdown file. Review the chapters, choose the ones to keep, and set dates for undated writing.',
      'For Markdown, choose which heading level starts a chapter. Expand Review chapter to rename a chapter or join it to the one above. Choose Import as new book when the order and contents look right.']
  },
  {
    id: 'journal-write', title: 'Write and save a diary entry',
    steps: [
      'Open Journal and choose Write entry. Give it a title if you like. Write as many paragraphs as you need, up to 40,000 characters.',
      'Choose Save. The check mark confirms this save on your device. Open the entry from Timeline to read it and choose Edit to change it.',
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
      'Open a saved entry and choose Entry options (···) → Version history. Expand an earlier save to compare its title and full text with the current version.',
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
      'Timeline groups entries by day. Tap a date heading, or choose the calendar icon beside Books to browse dates with Journal selected. Choose Back to timeline to return to your place.',
      'In Calendar, select a date and choose Write entry to write for that day. On a saved entry, open Entry options (···) to see the original time and time zone.',
      'To correct the journal date, open the saved entry, choose Entry options, set Entry date and choose Change date. The original recording time stays with the entry.'
    ]
  },
  {
    id: 'journal-tags', title: 'Organize entries with tags and rediscover memories',
    steps: [
      'In an entry, choose Edit → Writing tools → Tags. Type a tag such as garden, or separate several tags with commas. Choose Apply tags, then Save.',
      'Tap #garden on the saved entry to search for that tag. Clear the tag filter to broaden your search or close Search to return to your writing.',
      'In Timeline, open More (···) and choose On this day to find memories from today’s date in earlier years. You can combine it with a tag, then choose Clear filters to see all entries.'
    ]
  },
  {
    id: 'journal-search', title: 'Find a passage, date or web link',
    steps: [
      'In Journal, open Search or choose More (···) → Find entries. Search for a phrase anywhere in your writing. In a combined workspace, choose Both to see tasks and entries grouped separately.',
      'Open Filters to narrow the dates with From and Through. Choose Contains → Web link to find saved links. Use Show more entries to reach older matches.'
    ]
  },
  {
    id: 'journal-brief', title: 'Save a daily brief or write a reflection',
    steps: [
      'Choose Daily brief on Today. In the Journal workspace, choose it beside Books. Book-only entries stay out of the brief.',
      'Show more to include extra rows. Choose Draft journal entry, edit the text, then Save. For a blank page, choose Write a reflection. Calendar → Review opens a brief for the selected date.'
    ]
  },
  {
    id: 'journal-books', title: 'Arrange journal entries into a book',
    steps: [
      'Open Journal → Books → New book. Enter a name, such as Nitya Stotra, and choose Create book.',
      'If you sync, update Kritado on every device before using book-only entries.',
      'Choose Write entry in a book for a book-only chapter. For existing entries, choose Add entries. Select Keep in books only if you want them out of your diary.',
      'Open Reorder. Move entries into your recitation order and choose Done. Tap a title to read it, then use Previous, Contents or Next. Choose Continue reading on the shelf or in the contents to return to your last chapter on this device.',
      'Choose Export book as Markdown to save the chapters in order with the original line breaks.'
    ]
  },
  {
    id: 'journal-book-membership', title: 'Use the same entry in two books',
    steps: [
      'Read an entry from a book and choose Entry options → Add to book. Select a second book, or create one. Each book keeps its own reading order.',
      'Edits appear in every book. In Entry options, choose Keep in books only to remove the entry from your timeline, Calendar, search, widgets and brief. Show in journal puts it back on its original date.',
      'Choose Reorder (Manage entry for a single entry), then Remove from book to remove a chapter. Delete book removes the whole table of contents. Both actions keep your entries and attachments.',
      'Find book-only entries without a book in Books → Unfiled. Open one to add it to another book or show it in your journal.'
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
      'Keep space on this device for the original and local recovery points. If you sync files, check free space in your cloud account and on the other device too.',
      'In Timeline, choose More (···) → Attachment gallery. Tap a photo to zoom, a PDF to read its pages or a recording to play it. Open the entry title to read the writing around it. Choose Clear filters to return to all entries.',
      'In the photo or PDF reader, choose Save original for a separate copy. For a recording, choose Save file to listen in another app if playback is unavailable.',
      'In Find entries, open Filters and choose Photo, PDF or Voice recording under Contains. To detach a file, edit the entry, open the attachment, choose Remove attachment, then Save.',
      'To recover an entry with its files, open Settings → Backups and imports → Recovery points. Choose a date, select Recover one item and preview the entry.'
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
      'Open a saved entry and choose Entry options → Print / PDF. Share PDF includes the saved title, date and full text with a small Kritado footer. Print includes tags and attachment names and skips the footer.',
      'To share a web page with pictures, use Journal → More (···) → Export journal, choose Web page and turn on Embed attached photos before saving the export.'
    ]
  },
  {
    id: 'journal-task-links', title: 'Connect a journal entry to a task', requires: ['tasks'],
    steps: [
      'In the journal editor, choose Writing tools → Link task. Find an existing task, select it and save the entry. Open its title under Linked tasks to return to the task.',
      'Select a sentence in a saved entry and choose Create task beside the selection. Review the title, list and plan date, then choose Create task. Your original words stay in the entry, with the linked task below.',
      'To create several tasks together, select the action lines in a saved entry and choose Entry options → Create tasks from lines. Review the titles and lists, then choose Create linked tasks.',
      'In a saved task, choose Write update. Check Journal date, record what happened and choose Save update. To export updates with journal entries, select Include dated task notes in Export journal.'
    ]
  },
  {
    id: 'journal-day-review', title: 'Review your tasks alongside your writing', requires: ['tasks'],
    steps: [
      'In Calendar choose Tasks + Journal. In Week or Month, select dates to change the preview. Choose Write entry for the selected date or Open day to see tasks followed by entries.',
      'While editing an entry for a day with completions, choose Writing tools → Insert completed tasks to copy that list into your text.',
      'Choose Review → Day or Week to see completed work and open plans. Choose Write a reflection to record what happened. Back to calendar returns to the selected date.'
    ]
  }
];
