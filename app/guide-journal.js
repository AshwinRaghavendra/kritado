export const journalLessons = [
  {
    id: 'journal-share-copy', title: 'Share chapters or a passage',
    steps: ['In Books, open the book and choose Share book. Select the chapters to send. Use Edit what is shared to shorten the text or include a date, tags, images or specific PDF pages.',
      'For one entry, open Entry options → Share a copy. Select a passage first to share only those lines. The original title is left out when you share a passage.',
      'Choose Preview shared copy to see what you’ll send. Choose Save editable file or, if available, Share file. Anyone with the file can read it and edit their own copy.']
  },
  {
    id: 'journal-import-copy', title: 'Import writing or a Markdown book',
    steps: ['Open Journal → Books → Import book. Choose a shared entry, book or Markdown file. Review the chapters, choose which to keep and add dates where they’re missing.',
      'For Markdown, choose which heading level starts a chapter. Expand Review chapter to rename a chapter or join it to the one above. Choose Import as new book when the order and contents look right.']
  },
  {
    id: 'journal-write', title: 'Write and save a diary entry',
    steps: [
      'Open Journal → Write entry. Write up to 40,000 characters and add a title if you like.',
      'Choose Save. A check mark confirms that Kritado saved the entry on your device. Open it from Timeline to read it or choose Edit to make changes.',
      'In Journal, press N to start another entry. While writing, press Ctrl+S or ⌘S to save without leaving the editor.'
    ]
  },
  {
    id: 'journal-drafts', title: 'Keep a draft or undo an accidental edit',
    steps: [
      'To pause, choose Back → Keep as draft. Open Drafts on this device or choose Resume draft on the entry to pick up where you left off. Demo drafts last until you close or reload the tab.',
      'Choose Keep editing to stay in the editor or Discard changes to remove unsaved edits. If a save fails, keep the editor open and choose Retry save.'
    ]
  },
  {
    id: 'journal-history', title: 'Read or restore an earlier version',
    steps: [
      'Open a saved entry and choose History beside the date. Expand an earlier version to compare the writing and see which files a restore would add or remove.',
      'Choose Restore this version. Kritado keeps the version it replaces in history. If you have an unfinished draft, check the confirmation before discarding it.'
    ]
  },
  {
    id: 'journal-sync-conflict', title: 'Keep two edits to the same passage', requires: ['sync'],
    steps: [
      'If you edit the same passage on two devices, you may see Save as new entry. Choose it to keep both your draft and the version from the other device.',
      'Open both entries from Timeline to compare them. Copy the lines you want to keep into one entry and save it.'
    ]
  },
  {
    id: 'journal-format', title: 'Format an entry as you write',
    steps: [
      'Select text and choose bold, italic or underline on the toolbar. On a phone, swipe the toolbar for lists, links, emoji and undo.',
      'Press Ctrl+B, Ctrl+I, Ctrl+U or Ctrl+K for bold, italic, underline or links. Ctrl+S saves as you write. Use Command in place of Ctrl on Apple devices.'
    ]
  },
  {
    id: 'journal-templates', title: 'Start with a prompt or make a template',
    steps: [
      'Open Journal → More (···) → Templates. Choose Use beside a template such as Meeting notes. To add prompts to a draft, choose Templates while editing.',
      'Under Examples, choose Customize to adapt the prompts, or choose New template to write your own. Saved templates appear first. Use Edit to change or delete one.',
      'To turn a saved entry into a template, choose Entry options → Save as template. Replace personal details with prompts before saving.'
    ]
  },
  {
    id: 'journal-dates', title: 'Browse the timeline and write for a specific date',
    steps: [
      'Timeline groups entries by day. Tap a date heading to open that day in Calendar, or use the calendar icon beside Books to browse dates. Choose Back to timeline to return to your place.',
      'In Calendar, select a date and choose Write entry to write for that day. On a saved entry, open Entry options (···) to see the original time and time zone.',
      'To move an entry to a different day, choose Edit, select the date above the title and choose Save. Kritado keeps the original time you recorded it.'
    ]
  },
  {
    id: 'journal-tags', title: 'Tag entries and revisit earlier years',
    steps: [
      'In an entry, choose Edit → Tags. Type a tag such as garden, or separate several tags with commas. Choose Apply tags, then Save.',
      'Select #garden on a saved entry to see other entries with that tag. Clear the filter to search more widely, or close Search to return to your entry.',
      'In Timeline, choose Filters → On this day to see entries from the same date in earlier years. Filter them by tag or choose Clear filters to see all entries.'
    ]
  },
  {
    id: 'journal-search', title: 'Find a passage, date or web link',
    steps: [
      'In Journal, open Search or choose More (···) → Find entries. Search for a phrase anywhere in your writing. Choose Both for grouped results. If nothing matches, switch between Tasks and Journal without retyping.',
      'In Filters, set a date range with From and Through. Choose Contains → Web link to find saved links. Choose Show more entries to see older matches.'
    ]
  },
  {
    id: 'journal-brief', title: 'Save a daily brief or write a reflection',
    steps: [
      'Open Daily brief in Today. If you use only Journal, look beside Books. The brief excludes book-only entries.',
      'Choose Preview entry to check the text, then Create journal entry from brief to include every item in the current view, even in collapsed groups. Edit the text and choose Save. To start with a blank page, choose Write a reflection. For another date, open Calendar, select the date and choose Review.'
    ]
  },
  {
    id: 'journal-books', title: 'Arrange journal entries into a book',
    steps: [
      'Open Journal → Books → New book. Enter a name, such as Kitchen herbs, and choose Create book.',
      'If you sync, update Kritado on every device before using book-only entries.',
      'In a book, choose Write entry to create a chapter that stays out of your timeline. To use existing entries, choose Add entries. Select Keep in books only to hide them from your timeline too.',
      'Choose Manage pages, set the reading order and choose Done. Search this book checks titles, text and tags, including book-only pages. Previous and Next follow reading order.',
      'In a wide window, use the top bar to show or hide each pane or use full width. Drag a divider to resize a pane or double-click it to reset. Select a title and press ↑ or ↓ to change pages. Focus mode hides all navigation.',
      'On your phone, tap a title to read it. Contents returns to your filtered list. Choose Continue reading to pick up where you left off on this device.',
      'At the top of the book, choose Share book for an editable copy or Export Markdown for the text in reading order.'
    ]
  },
  {
    id: 'journal-book-membership', title: 'Use the same entry in two books',
    steps: [
      'Open a chapter and choose Entry options → Add to book. Select another book or create one. Each book keeps its own reading order.',
      'Edits appear in every book with this page. Select In journal → Keep in books only to hide it from Timeline, Calendar, general search, widgets, pins and Daily brief. Choose Book only → Show in journal to restore it.',
      'Choose Manage pages → Remove from book to remove a chapter. Choose Book options → Delete book to remove the entire book. Your entries and attachments stay in Kritado either way.',
      'If you remove a book-only entry from its last book, find it in Books → Unfiled. Open it to add it to another book or show it in your journal.'
    ]
  },
  {
    id: 'journal-trash', title: 'Recover an entry from Trash',
    steps: [
      'Choose Entry options → Move to Trash to hide a saved entry from Journal and any books that include it. Choose Undo to bring it back immediately.',
      'To recover it later, open Journal → More (···) → Trash and choose Restore entry. The entry keeps its original date and its place in each book.',
      'Check the title and date before confirming Delete permanently. This erases the entry and removes it from every book.'
    ]
  },
  {
    id: 'journal-media', title: 'Add attachments and browse the gallery', requires: ['native'],
    steps: [
      'While editing, place the cursor between paragraphs. Choose Insert, add a photo or PDF and save. To move the attachment, put the cursor in the new spot and choose Move to cursor beside the file.',
      'Leave room on your device for the original file and recovery points. If you sync files, check the available space in your cloud account and on your other devices too.',
      'In Timeline, choose Filters → Attachment gallery. Select a photo to zoom in, a PDF to read it or a recording to play it. Select the entry title to read the full entry. Choose Clear filters to see all entries.',
      'Open a photo or PDF and choose Save original to keep a separate copy. If a recording won’t play, choose Save file and open it in another app.',
      'In Find entries, open Filters and choose Photo, PDF or Voice recording under Contains. To detach a file, edit the entry, open the attachment, choose Remove attachment, then Save.',
      'To recover an entry with its files, open Settings → Backups and imports → Recovery points. Choose a date, select Recover one item and preview the entry.'
    ]
  },
  ...['windows', 'android'].map(platform => ({
    id: 'journal-record-' + platform, title: 'Capture a photo or voice note', requires: [platform],
    steps: [
      'While writing, choose Insert, then Take photo or Record audio. Allow camera or microphone access when prompted.',
      'Take the photo or finish recording, then save the entry. Open the attachment to see the picture or play the recording.'
    ]
  })),
  {
    id: 'journal-export', title: 'Export a selection of journal entries',
    steps: [
      'Open Journal → More (···) → Export journal and choose a day, month, all dates or a custom range. Review the count. Book-only pages are excluded. Choose Export a book to include them separately.',
      'Choose Plain text for text without formatting, Markdown to keep formatting or Web page for HTML. Choose Save export. Anyone with the file can read the entries.'
    ]
  },
  {
    id: 'journal-print', title: 'Print an entry or export its photos', requires: ['native'],
    steps: [
      'Choose Entry options → Print / PDF in a saved entry. Choose Share PDF for the title, date and full text with a small Kritado footer. Choose Print to include tags and attachment names and omit the footer.',
      'To share a web page with pictures, use Journal → More (···) → Export journal, choose Web page and turn on Embed attached photos before saving the export.'
    ]
  },
  {
    id: 'journal-task-links', title: 'Connect a journal entry to a task or list', requires: ['tasks'],
    steps: [
      'Open an entry shown in Timeline and choose Entry options → Pin to list. Select a list and choose Pin entry or Replace pin. The pin opens the original entry. Book-only chapters stay in Books.',
      'Choose Link task. Select a task and save the entry. Open it under Linked tasks, then choose Return to open entry on the task. A book-only chapter links to its tasks, but tasks hide the chapter.',
      'Select a sentence in a saved entry and choose Create task beside the selection. Review the title, list and plan date, then choose Create task. Your original words stay in the entry, with the linked task below.',
      'To create several tasks at once, select the lines you want in a saved entry and choose Entry options → Create tasks from lines. Review the titles and lists, then choose Create linked tasks.',
      'In a saved task, choose Write update. Check Journal date, record what happened and choose Save update. To export updates with journal entries, select Include dated task notes in Export journal.'
    ]
  },
  {
    id: 'journal-day-review', title: 'Review your tasks alongside your writing', requires: ['tasks'],
    steps: [
      'In Calendar, choose Tasks + Journal. In Week or Month, select a date to preview it. Choose Write entry to write about that day, or Open day to see tasks followed by entries.',
      'To include the tasks you finished that day, edit the entry and choose Insert completed tasks.',
      'Choose Review → Day or Week to see what you finished and what’s still open. Choose Write a reflection to record what happened, then Back to calendar to return to the selected date.'
    ]
  }
];
