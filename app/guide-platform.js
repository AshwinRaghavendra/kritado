export const platformLessons = [
  {
    id:'assistant-access', title:'Share lists and project books with an assistant', requires:['assistant'],
    steps:[
      'Open Settings → Help & privacy → Assistant access → Choose access. Your assistant may send shared content to its provider. It can make changes you allow without asking each time.',
      'Check items under Task lists and Project books. Use Select all, or filter by name and choose Select matches. Clear unchecks the whole group. New lists and books stay private until you select them.',
      'Start with read-only access. Add tasks and Plan and complete apply to every selected list. If the assistant omits the list, it uses your Default list for new tasks. Siri needs a default when you share several lists and enable Add tasks.',
      'Selected books share existing and future book-only chapters. Save updates applies to all selected books. Questions for me sends follow-up tasks to one list. Personal journal access is separate.',
      'Choose Connect. On Windows or Mac, open Set up client and copy the configuration. Close Settings and keep Kritado open. Confirm the program’s identity before approving its first request. On phones and tablets, access covers the system integration.',
      'Use Edit access → Save changes to update permissions immediately on this device without pairing again. Review Recent changes, undo an eligible action or disconnect in Assistant access.',
      'Open Daily brief → Project updates to catch up. Hide from Daily brief leaves selected books out of the summary while keeping them shared.'
    ]
  },
  {
    id: 'settings-workspace', title: 'Choose what opens when you start Kritado',
    steps: [
      'Open Settings → Home workspace. Choose Tasks to start in Today, Journal to open your timeline or Tasks + Journal to use both.',
      'Choose Save settings. Switching workspaces keeps your existing tasks and entries.'
    ]
  },
  {
    id: 'settings-appearance', title: 'Adjust colors, fonts and spacing',
    steps: [
      'In Settings → Appearance, try the Nakshatra theme for a crescent mandala, suns and stars. To follow your device’s light or dark mode, set Display mode to System.',
      'Use Font to change the typeface and Density to adjust spacing. Try Larger text for easier reading or High contrast for stronger outlines and labels.',
      'Preview the result, then choose Save settings to keep it or Cancel to return to the previous appearance.'
    ]
  },
  {
    id: 'settings-spelling', title: 'Check spelling while you write',
    steps: [
      'While editing a task or journal entry, right-click an underlined word on a computer. On a phone, tap the word or look above the keyboard for suggestions.',
      'If suggestions are missing, check the spelling and language settings on your device or keyboard. Kritado leaves tags, links and search terms alone.'
    ]
  },
  {
    id: 'settings-planning', title: 'Set defaults for new tasks and unfinished plans', requires: ['tasks'],
    steps: [
      'Open Settings → Planning. Set First day of the week and Default list for Quick Add. Under Unfinished plans, choose whether to show missed plans, move them to today or hide them from Today.',
      'Turn on Recognize fields in new task titles to turn words like “tomorrow” into a date. To keep the original wording too, select Keep recognized words in the task title.',
      'To show list colors in Calendar, open Appearance and select List colors on calendar. Choose Save settings.'
    ]
  },
  {
    id: 'settings-journal-privacy', title: 'Choose how much writing appears in previews', requires: ['journal'],
    steps: [
      'In Settings → Journal, turn on Show journal previews to see excerpts in Calendar, Daily brief and search. Turn it off to hide excerpts. Calendar previews will show only the number of entries.',
      'If your workspace is Journal, choose Settings → Calendar → First day of the week to set when each week starts. Choose Save settings and check the result in Calendar.'
    ]
  },
  {
    id: 'settings-activity', title: 'Explore your last four weeks',
    steps: [
      'Choose Activity in Daily brief, Calendar → Review or Settings. The charts show the last four weeks of tasks, journal entries or both, depending on your home workspace.',
      'Select a week to see its tasks, or a highlighted date to see that day’s journal entries. Select an item to open it.'
    ]
  },
  {
    id: 'settings-reminders', title: 'Choose when to receive reminders', requires: ['tasks', 'native'],
    steps: [
      'Choose Settings → Reminders → Check reminders to see whether notifications are allowed. For privacy on the lock screen, turn on Hide task titles in reminder notifications.',
      'Set the start and end of quiet hours, such as 10 p.m. to 7 a.m. For a longer break, use Pause reminders through to choose the last day of the pause. Choose Save settings.'
    ]
  },
  {
    id: 'windows-alarms', title: 'Get reminders when Kritado is closed', requires: ['tasks', 'windows'],
    steps: [
      'In Settings → Reminders, choose Enable reminders after Quit. Windows can then start Kritado for a reminder while you’re signed in. Keep the app in the same folder.',
      'In the reminder window, choose Open, Snooze 10 min or Complete. In Today → Missed reminders, open a task to review it or choose Dismiss to clear the missed alert.'
    ]
  },
  {
    id: 'android-alarms', title: 'Act on an Android notification', requires: ['tasks', 'android'],
    steps: [
      'Swipe down to see your notifications and expand a Kritado reminder. Complete the task there or choose Snooze 10 min.',
      'Open Today → Missed reminders to review alerts you missed. Choose Dismiss to clear an alert and keep the task.'
    ]
  },
  {
    id: 'task-calendar-handoff', title: 'Send a task to your calendar app', requires: ['tasks', 'native'],
    steps: [
      'Open a saved task and choose Schedule → Add to Calendar. Pick a date and set an all-day event or choose a time and duration. Set an alert and decide whether to include notes.',
      'Choose Open Calendar, check the event and alert, then save the event in your calendar app. For an .ics file, choose Save calendar file. Later changes to the task and event stay separate.'
    ]
  },
  {
    id: 'calendar-file-import', title: 'Turn calendar events into tasks', requires: ['tasks', 'native'],
    steps: [
      'Export an .ics file from your calendar app. In Calendar, show Tasks or Tasks + Journal and choose Import events. You can also choose Settings → Backups and imports → Import calendar file.',
      'Check which events Kritado skipped or flagged as duplicates. Select the ones you want and choose Import tasks.'
    ]
  },
  {
    id: 'task-file-import', title: 'Import a text checklist or CSV file', requires: ['tasks', 'native'],
    steps: [
      'Under Tasks or in the desktop sidebar, choose Import tasks → Import CSV or text and select the file. For a plain-text checklist, put one task on each line.',
      'Select the tasks you want to import. Choose Clear selection to start over. Kritado creates a new list only if one of the selected tasks uses it.'
    ]
  },
  {
    id: 'todo-file-import', title: 'Import a Microsoft To Do snapshot', requires: ['tasks', 'native'],
    steps: [
      'Open Import tasks → Microsoft To Do → Open To Do JSON. Choose a snapshot saved by Kritado or a JSON file exported from MS To Do Alternative.',
      'Expand a list to review its tasks. Select the lists to copy, then choose Import selected lists. Importing again preserves changes you made in Kritado.'
    ]
  },
  {
    id: 'todo-account-import', title: 'Copy lists directly from Microsoft To Do', requires: ['tasks', 'todoImport'],
    steps: [
      'In Import tasks → Microsoft To Do, choose Read from Microsoft and grant read access to your personal task lists.',
      'Review the lists and choose Import selected lists. To keep a copy of the original data, choose Save readable source snapshot and store it privately. OneDrive sync uses a separate connection.'
    ]
  },
  {
    id: 'todo-trial-import', title: 'Try importing a sample To Do list', requires: ['tasks', 'trial'],
    steps: [
      'In Import tasks → Microsoft To Do, choose Preview a sample import.',
      'Expand a list to review its tasks. Choose Import selected lists to try them in this tab.'
    ]
  },
  {
    id: 'share-checklist', title: 'Print a list or share a PDF, image or text', requires: ['tasks', 'native'],
    steps: [
      'Choose List actions → Share tasks. Select a list or day to preview. In a list or Inbox, choose Editable copy to select tasks that someone else can import into Kritado.',
      'Choose PDF to print or share the entire checklist, or Image to save or share one page at a time.',
      'Choose Text for a plain checklist. To include task notes, use Export tasks with notes.'
    ]
  },
  {
    id: 'task-text-export', title: 'Export tasks with their notes',
    requires: ['tasks'],
    steps: [
      'In Settings → Backups and imports, choose Export task CSV for a spreadsheet or Export tasks with notes for a readable document.',
      'For a document, choose Plain text or Markdown, then Save export. To export one task, open it and choose More task actions → Export saved task.'
    ]
  },
  {
    id: 'phone-share-in', title: 'Save an email, link or file from another app', requires: ['mobile'],
    steps: [
      'In your mail app, browser or photo viewer, choose Share → Kritado. Open Kritado to review the item.',
      'Choose Task, Journal or Note. Check the title and text before saving. If you were already editing something, look in Drafts for the shared item.',
      'For a screenshot, share the image or choose Add task → Scan screenshot. Select the correct date, check the local time and reminder, then save. You can also attach the image or select Review in Calendar after saving to create a separate event.'
    ]
  },
  {
    id: 'windows-share-in', title: 'Save content from another Windows app', requires: ['windows'],
    steps: [
      'If you installed Kritado from the Microsoft Store, choose Kritado in the Windows Share dialog. If you use the portable app, drag text, a link or a supported email or text file onto its window.',
      'Check the title and text, choose a destination if prompted, then save. If you’re editing something else, find the shared item in Drafts when you’re ready.',
      'For screenshots, choose New task → Scan screenshot. Select a date or choose Change date or time. To create a separate event, select Review in Calendar after saving. Kritado saves the screenshot with the task only if you attach it.'
    ]
  },
  {
    id: 'windows-task-shortcuts', title: 'Add and reopen tasks quickly on Windows', requires: ['tasks', 'windows'],
    steps: [
      'Right-click Kritado on the taskbar and choose Quick Add or Today. Ctrl+Shift+N opens Quick Add when the global shortcut is available.',
      'If your device supports offline speech recognition, choose New task → Dictate offline to speak the title. You can also paste a link or open an email or text file.',
      'Open a task and choose More task actions → Enable task links on Windows. Choose Copy task link to create a shortcut. The link works on devices that already have the task.'
    ]
  },
  {
    id: 'android-task-shortcuts', title: 'Add a task from the Android Home Screen', requires: ['tasks', 'android'],
    steps: [
      'Touch and hold the Kritado icon and choose Quick Add. You can also add Kritado Quick Add to your Quick Settings tiles. Enter a task and save it.',
      'To speak a task title, choose New task → Dictate offline on a device with offline speech recognition. For email, choose Paste text in New task or choose Open email or text.',
      'On your Home Screen, open the widget picker and choose Kritado → Add task. To create a shortcut to a saved task, open More task actions → Copy task link. The link works on devices that already have the task.'
    ]
  },
  {
    id: 'ios-task-reminders', title: 'Open a task from an iPhone reminder', requires: ['tasks', 'ios'],
    steps: [
      'In Settings → Reminders, choose Check reminders and allow notifications. Set a reminder on a task.',
      'Tap the notification to open the task. On iOS, you can complete the task or change its reminder in Kritado. Complete and Snooze aren’t available on the lock screen.'
    ]
  },
  {
    id: 'ios-task-shortcuts', title: 'Add a task from the iPhone Home Screen', requires: ['tasks', 'ios'],
    steps: [
      'Open the Home Screen widget gallery and choose Kritado → Add task. Add the widget to your Home Screen.',
      'Tap the widget, type or dictate the title and choose Add task.'
    ]
  },
  {
    id: 'ios-task-widget', title: 'Show a task list on the iPhone or iPad Home Screen', requires: ['tasks', 'ios'],
    steps: [
      'Open a list you created and choose Task list widget → Allow this list.',
      'Add Task list or Next up from the widget gallery. Touch and hold the widget, choose Edit Widget and select your list. Next up uses your manual order, then shows the oldest tasks first.',
      'To stop showing titles from a list, open the list and choose Task list widget → Remove from widget choices.'
    ]
  },
  {
    id: 'windows-task-widget', title: 'Keep a checklist on the Windows desktop', requires: ['tasks', 'windows'],
    steps: [
      'Open a list and choose Task list widget. In the desktop checklist, choose Today, one of your lists or a saved search.',
      'Complete a task in the widget or open it in Kritado. You can switch lists directly in the widget.'
    ]
  },
  {
    id: 'android-task-widget', title: 'Keep a live list on the Android Home Screen', requires: ['tasks', 'android'],
    steps: [
      'Open a list and choose Task list widget for a checklist. For the first open task, choose Settings → Widgets → Next up widget.',
      'Tap Choose a list on the widget. Select Today, one of your lists or a saved filter, then save. Lists use your manual order, then show the oldest tasks first.',
      'To add a widget for an open list, choose Task list widget. You can complete a task from the widget or open it in Kritado.'
    ]
  },
  {
    id: 'ios-journal-shortcut', title: 'Start writing from the iPhone Home Screen', requires: ['journal', 'ios'],
    steps: [
      'Open Settings → Widgets → Write journal widget for instructions. To add tasks and write entries from the same widget, choose Quick capture widget instead.',
      'Add the widget from the iPhone widget gallery. Tap it, write an entry and choose Save. You’ll find it in your journal timeline.'
    ]
  },
  {
    id: 'android-journal-shortcut', title: 'Start writing from the Android Home Screen', requires: ['journal', 'android'],
    steps: [
      'Touch and hold Kritado and choose Write in journal. For a shortcut, add the Write journal widget to your Home Screen. Choose Quick capture to add tasks and write entries from the same widget.',
      'Write and save the entry, then open the timeline to find it again.'
    ]
  },
  {
    id: 'windows-journal-sticky', title: 'Display an entry as a desktop sticky note', requires: ['journal', 'windows'],
    steps: [
      'Open a saved timeline entry and choose Sticky note. Choose a paper color or select Show title only, then choose Show on desktop. These settings apply to all your desktop notes.',
      'Open the note to return to its saved entry.'
    ]
  },
  {
    id: 'android-journal-sticky', title: 'Pin an entry as a Home Screen sticky note', requires: ['journal', 'android'],
    steps: [
      'Open a saved timeline entry and choose Sticky note → Add to Home Screen. Follow the prompt to add the widget.',
      'Tap the widget to reopen the entry. In Settings → Widgets → Sticky note appearance, choose a paper color or Show title only for all your notes.'
    ]
  },
  {
    id: 'ios-sticky-choice', title: 'Choose the entry shown on an iPhone sticky note', requires: ['journal', 'ios'],
    steps: [
      'Open a saved timeline entry and choose Sticky note → Make available to widgets.',
      'In Settings → Widgets → Sticky note appearance, choose a paper color or Show title only for all sticky notes on this device.',
      'In the widget gallery, add Kritado’s Sticky note. Edit the widget to choose your entry. To stop sharing the entry with widgets, open its Sticky note options and choose Remove from widget choices.'
    ]
  },
  {
    id: 'journal-tag-widget', title: 'Show recent entries with a shared tag', requires: ['journal', 'widgets'],
    steps: [
      'Tag one or more entries, then choose Settings → Widgets → Tag widget. Select a tag and check the preview before allowing access.',
      'Open the desktop widget or add Journal tag from your phone’s widget gallery. The widget shows the dates and titles of up to three recent entries. Return to Tag widget to change the tag or remove access.'
    ]
  },
  {
    id: 'workspace-icloud', title: 'Sync iPhone and iPad with iCloud', requires: ['ios'],
    steps: [
      'Sign in with the same Apple Account on your iPhone and iPad. Choose Settings → Workspace sync → Connect iCloud on each device. The first sync combines the data on both devices.',
      'Choose Sync now to check progress. Offline edits stay on your device until you reopen Kritado online. If iCloud is full, free up space and try again.',
      'Before switching providers, sync pending changes, save a protected backup and disconnect. Choose OneDrive to sync with Windows or Android.'
    ]
  },
  {
    id: 'workspace-sync', title: 'Sync your workspace across devices', requires: ['sync'],
    steps: [
      'Open Settings → Workspace sync. Use OneDrive across platforms or Google Drive where available on Windows and Android. Choose the same provider and account on both devices. Your cloud account stores your encrypted data and recovery key.',
      'Check the example alert before you connect. Turn on Hide task titles in reminder notifications on each device where you want generic reminders.',
      'Use the sync icon at the top to check progress or review a file that stayed on this device. If Sync paused appears above your workspace, choose Review changes. To protect both copies before resolving a conflict, pause and save a protected backup on each device first.',
      'Moving from an earlier version? Check every device for unsent edits and files that stayed local. On the device with the complete library, choose Back up and update storage if offered. Keep your protected backup and passphrase.',
      'Missing journal files? Cancel and try to recover the originals first. A recovery copy saves your writing, revisions and available files. It cannot authorize the update.',
      'Once downloads finish, you may be asked separately to remove unavailable links from saved entries and their history. This changes your journal on this device. Cancel to keep the links. If you remove them, save a new, complete protected backup before confirming the update.',
      'Check your files before creating the new workspace on this device. The old cloud copy stays separate. Wait for Synced before connecting the other updated devices.',
      'When creating a workspace, choose Include supported attachments to sync photos, recordings and PDFs. If you choose UTF-8 text attachments only, other files stay on the device where you added them.',
      'Under Sync on this device, choose how often to sync. Automatic sends saved edits promptly and checks every 2 to 15 seconds while Kritado is visible and online. Incoming changes wait until you finish editing. You can also choose every minute, every five minutes or only when you select Sync now.',
      'Where available, choose Clean up sync history to remove redundant changes. To stop syncing and keep the cloud copy, choose Disconnect this device. To delete the Google Drive copy, choose Clear Google Drive workspace, save a protected backup and confirm. Local tasks and entries stay on your device.'
    ]
  },
  {
    id: 'ios-device-backup', title: 'Back up your iPhone or iPad workspace', requires: ['ios'],
    steps: [
      'Deleting Kritado also deletes your workspace and local recovery points on this device. Save a backup before you delete the app.',
      'Open Kritado after updating it and before the next device backup. If you use iCloud Backup, check that Kritado is included. A computer backup can also include your workspace. To recover your tasks, entries and books from either backup, restore the whole device.',
      'For a backup you can restore directly in Kritado, choose Settings → Backups and imports → Save protected backup. Keep the passphrase safe and save the file somewhere you can reach if you lose your device. After reinstalling, choose Restore backup and enter the passphrase.',
      'Use recovery points to undo changes on this device. Device backups exclude recovery points.',
      'If you use sync, choose Sync now and wait for it to finish before switching phones. On the new iPhone, reconnect to the same provider and account. Deletions sync too, so keep a protected backup to recover deleted items.'
    ]
  },
  {
    id: 'workspace-backup', title: 'Save a protected workspace backup', requires: ['native'],
    steps: [
      'Save any drafts you want to include. Open Settings → Backups and imports → Save protected backup. Enter and confirm a passphrase of at least 12 characters, then choose where to save the file.',
      'Keep the passphrase safe. You’ll need it to restore the backup. To export unencrypted JSON, choose Export readable backup and store the file privately.',
      'Leave room for the original files and a temporary copy. Choose Cancel to stop an export in progress. Before restoring on another device, update Kritado there.'
    ]
  },
  {
    id: 'workspace-restore', title: 'Restore from a backup', requires: ['native'],
    steps: [
      'Choose Settings → Backups and imports → Restore backup and select the file. For a protected backup, enter the passphrase you used to save it. Check the item counts. You can cancel the preview without changing your saved work.',
      'To restore a single item, choose Recover one item. Find it and preview its text and attachments. If it already exists on this device, choose whether to keep both copies or replace the local one.',
      'Replacing your entire workspace removes items missing from the backup. First save or discard drafts, finish syncing, export a separate protected backup and disconnect this device. Check the preview again before choosing Replace workspace.'
    ]
  },
  {
    id: 'workspace-recovery', title: 'Keep local recovery points', requires: ['native'],
    steps: [
      'In Settings → Backups and imports → Recovery points, choose Capture now. To schedule automatic recovery points, select an interval and choose Save schedule.',
      'Choose a date to preview the workspace as it was then. Kritado keeps the three most recent distinct recovery points on this device. Export a separate backup in case you lose the device.'
    ]
  },
  {
    id: 'backup-reminder', title: 'Get a reminder to export a backup', requires: ['tasks', 'native'],
    steps: [
      'In Settings → Backups and imports, find “Remind me to export” and choose Weekly, Every 30 days or Every 90 days. Choose Save settings.',
      'The interval syncs. Each device shows its own next reminder date in Backups and imports. When the reminder appears in Today, export a backup or choose Tomorrow to postpone it.'
    ]
  },
  {
    id: 'trial-data', title: 'Keep a copy of your work in the browser demo', requires: ['trial'],
    steps: [
      'Refreshing or leaving the demo clears your changes. To keep a copy, choose Settings → Backups and imports → Export readable backup before leaving.',
      'The JSON file includes sample data and is unencrypted. Keep it private. Open it in the installed app to preview the items before choosing what to recover.',
      'To try an editable list, choose Import editable list under Tasks. For a book, choose Journal → Books → Import book. For illustrated instructions, open Demo help in the app header.'
    ]
  },
  {
    id: 'settings-help', title: 'Look up a setting or read the privacy policy',
    steps: [
      'Choose ? for help with the current screen. Search for what you want to do, such as “recover a deleted task”. On a keyboard, F1 opens help where available.',
      'Choose Settings → Appearance. The text beside Density explains how Compact fits more tasks on screen without changing the text size.',
      'Open Settings → Help & privacy → Privacy policy to read how Kritado handles your data. The explanations and policy are available offline.'
    ]
  }
];
