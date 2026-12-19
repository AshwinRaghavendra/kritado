export const platformLessons = [
  {
    id:'assistant-access', title:'Share a list or project book with an assistant', requires:['assistant'],
    steps:[
      'Open Settings → Help & privacy → Assistant access. Choose access on this device. A client may send shared content to its provider.',
      'For a project handoff, choose a book and allow updates. Only book-only chapters are shared. Optionally choose a list for questions that need your attention.',
      'Choose Connect. On Windows or Mac, choose Set up client and copy the configuration. Close Settings, keep Kritado visible and confirm the expected program on the first request. On mobile, access applies to the system integration.',
      'Open Project updates in Daily brief to catch up. In Assistant access, review recent changes, undo a recent action or disconnect.'
    ]
  },
  {
    id: 'settings-workspace', title: 'Choose what opens when you start Kritado',
    steps: [
      'In Settings, open Home workspace. Choose Tasks to start in Today, Journal to start in the writing timeline, or Tasks + Journal to use both.',
      'Choose Save settings. You can switch back later to find your existing work.'
    ]
  },
  {
    id: 'settings-appearance', title: 'Adjust color, type and spacing',
    steps: [
      'In Settings → Appearance, preview Nakshatra to see its crescent mandala and small sun and star ornaments. Choose System to switch between Light and Dark with your device.',
      'Choose Font and Density separately. Try Larger text for reading or High contrast for stronger outlines and labels.',
      'Preview the result, then choose Save settings to keep it or Cancel to return to the previous appearance.'
    ]
  },
  {
    id: 'settings-planning', title: 'Set defaults for capture and planning', requires: ['tasks'],
    steps: [
      'In Settings → Planning, set First day of the week and Default list for Quick Add. Unfinished plans controls whether an earlier plan stays in Missed plans, moves to today or is hidden on Today.',
      'Use Recognize fields in new task titles to turn words such as “tomorrow” into a date. Keep recognized words in the task title lets you keep the original phrasing too.',
      'In Appearance, turn List colors on calendar on or off. Choose Save settings.'
    ]
  },
  {
    id: 'settings-journal-privacy', title: 'Choose how much writing appears in previews', requires: ['journal'],
    steps: [
      'Open Settings → Journal. Show journal previews includes excerpts in Calendar, Daily brief and search. Turn it off to hide excerpts and show only entry counts in calendar previews.',
      'In a Journal-only workspace, Settings → Calendar → First day of the week sets the week boundary. Choose Save settings and open Calendar to see the result.'
    ]
  },
  {
    id: 'settings-activity', title: 'Explore your last four weeks',
    steps: [
      'Open Settings → Activity. The charts use records from the areas in your home workspace.',
      'Select a week of task activity or a highlighted journal date to see which records contributed. Select an item to open it.'
    ]
  },
  {
    id: 'settings-reminders', title: 'Control when reminders can interrupt', requires: ['tasks', 'native'],
    steps: [
      'Open Settings → Reminders → Check reminders to review notification access. Enable Hide task titles in reminder notifications if your lock screen is visible to others.',
      'Set both quiet-hours times, for example 22:00 to 07:00. For a longer break, choose Pause reminders through and the last date to pause. Choose Save settings.'
    ]
  },
  {
    id: 'windows-alarms', title: 'Handle alerts when the Windows app is closed', requires: ['tasks', 'windows'],
    steps: [
      'In Settings → Reminders, choose Enable reminders after Quit to allow Windows to start this copy of Kritado for a reminder while you are signed in. Keep it in the same folder.',
      'In the reminder window, choose Open, Snooze 10 min or Complete. In Today → Missed reminders, open a task to review it or choose Dismiss to clear the missed alert.'
    ]
  },
  {
    id: 'android-alarms', title: 'Act on an Android notification', requires: ['tasks', 'android'],
    steps: [
      'Expand a Kritado reminder in the notification shade. Complete the task there or choose Snooze 10 min.',
      'Open Today → Missed reminders to review an alert you missed. Dismiss clears the alert while leaving the task available.'
    ]
  },
  {
    id: 'task-calendar-handoff', title: 'Send a task to your device calendar', requires: ['tasks', 'native'],
    steps: [
      'In a saved task, open Schedule → Add to Calendar. Choose a starting date, all-day or timed duration, an alert and whether to include the notes.',
      'Choose Open Calendar, review the event and its alert in your calendar app, then save it there. Choose Save calendar file for an .ics copy instead. Later edits to the event and task are independent.'
    ]
  },
  {
    id: 'calendar-file-import', title: 'Turn calendar events into tasks', requires: ['tasks', 'native'],
    steps: [
      'Export an .ics file from the source calendar. In Calendar, show tasks and choose Calendar actions (···) → Import events. You can also use Settings → Backups and imports → Import calendar file.',
      'Review the event list and the counts of duplicates or skipped events. Select the events you want and choose Import tasks.'
    ]
  },
  {
    id: 'task-file-import', title: 'Bring in a text checklist or CSV', requires: ['tasks', 'native'],
    steps: [
      'Open Settings → Backups and imports → Import CSV or text and select the file. For a plain-text checklist, put one task on each line.',
      'Review the tasks and choose which ones to import. Clear selection to start with none. Only new lists used by the selected tasks will be created.'
    ]
  },
  {
    id: 'todo-file-import', title: 'Import a Microsoft To Do snapshot', requires: ['tasks', 'native'],
    steps: [
      'Open Settings → Backups and imports → Microsoft To Do → Open To Do JSON. Choose a source snapshot from Kritado or a JSON export from MS To Do Alternative.',
      'Expand a list to inspect its tasks. Select the lists to copy, then choose Import selected lists. Reimporting keeps edits you made in Kritado.'
    ]
  },
  {
    id: 'todo-account-import', title: 'Copy lists directly from Microsoft To Do', requires: ['tasks', 'todoImport'],
    steps: [
      'In Settings → Backups and imports → Microsoft To Do, choose Read from Microsoft and grant read access to your personal task lists.',
      'Review the lists and choose Import selected lists. To keep the original input, choose Save readable source snapshot and store it privately. OneDrive sync uses a separate connection.'
    ]
  },
  {
    id: 'todo-trial-import', title: 'Try importing a sample To Do list', requires: ['tasks', 'trial'],
    steps: [
      'In Settings → Backups and imports → Microsoft To Do, choose Preview a sample import.',
      'Expand a list, inspect the tasks and choose Import selected lists to try the result in this tab.'
    ]
  },
  {
    id: 'share-checklist', title: 'Print a list or share it as PDF, image or text', requires: ['tasks', 'native'],
    steps: [
      'Open List actions → Share tasks. Choose the list or day to preview. For a named list or Inbox, Editable copy lets you choose which tasks another Kritado user can import.',
      'Choose PDF to print or share the whole checklist. Image lets you save or share one page at a time.',
      'Choose Text to copy or share a plain checklist. Use Export tasks with notes to include notes.'
    ]
  },
  {
    id: 'task-text-export', title: 'Export tasks with their notes',
    requires: ['tasks'],
    steps: [
      'In Settings → Backups and imports, choose Export task CSV for spreadsheet fields, or Export tasks with notes for a readable document.',
      'Choose Plain text or Markdown and select Save export. For one item, open the task and choose Files and task actions → Export saved task.'
    ]
  },
  {
    id: 'phone-share-in', title: 'Save an email, link or file from another app', requires: ['mobile'],
    steps: [
      'From your mail app, browser or photo viewer, open the system Share menu and choose Kritado. Open Kritado to review the incoming item.',
      'Choose Task, Journal or Note. Check the title and content before saving. If you were already editing, look in Drafts for the incoming share.',
      'Share a screenshot or tap Add task → Scan screenshot. Check the suggested date or tap another one. Check the local time and reminder. Review in Calendar after saving makes a separate calendar copy. Attaching the image is optional.'
    ]
  },
  {
    id: 'windows-share-in', title: 'Capture content from another Windows app', requires: ['windows'],
    steps: [
      'In the installed Store app, choose Kritado from the Windows Share dialog. In the portable app, drop text, a link or a supported email or text file onto the window.',
      'Review the title and content, choose the destination if offered, and select Save. To keep working on an existing edit first, return to the incoming item in Drafts.',
      'Use New task → Scan screenshot. Tap the date you want, or choose Change date or time. Review in Calendar after saving makes a separate copy. The screenshot stays out of the task unless you attach it.'
    ]
  },
  {
    id: 'windows-task-shortcuts', title: 'Capture quickly and reopen tasks on Windows', requires: ['tasks', 'windows'],
    steps: [
      'Right-click Kritado on the taskbar and choose Quick Add or Today. Ctrl+Shift+N opens Quick Add when the global shortcut is available.',
      'In New task → More options, choose Dictate offline to enter a title by voice when offline speech recognition is available. You can also paste a link or open an email or text file.',
      'In a task, open Files and task actions → Enable task links on Windows. Choose Copy task link to keep a shortcut to the task on a device where it already exists.'
    ]
  },
  {
    id: 'android-task-shortcuts', title: 'Capture from the Android launcher', requires: ['tasks', 'android'],
    steps: [
      'Long-press the Kritado icon for Quick Add, or edit your Quick Settings tiles and add Kritado Quick Add. Enter a task and save it.',
      'In New task → More options, use Dictate offline on a device with offline speech recognition. For email, choose Paste text in New task or open a file in More options.',
      'For a Home Screen shortcut, add Kritado’s Add task widget from the widget picker. A saved task also has Files and task actions → Copy task link to reopen it on a device that has the task.'
    ]
  },
  {
    id: 'ios-task-reminders', title: 'Open a task from an iPhone reminder', requires: ['tasks', 'ios'],
    steps: [
      'In Settings → Reminders, choose Check reminders and allow notifications. Set a reminder on a task.',
      'Tap its notification to open the task. Complete it or change its reminder in the app. iOS reminders do not offer lock-screen Complete or Snooze actions.'
    ]
  },
  {
    id: 'ios-task-shortcuts', title: 'Open task capture from the iPhone Home Screen', requires: ['tasks', 'ios'],
    steps: [
      'Open the Home Screen widget gallery, choose Kritado and add the Add task widget.',
      'Tap the widget to start a task. Enter the title, or use dictation on the system keyboard, and choose Add task.'
    ]
  },
  {
    id: 'ios-task-widget', title: 'Show a task list on the iPhone or iPad Home Screen', requires: ['tasks', 'ios'],
    steps: [
      'Open a named list → List actions → Task list widget → Allow this list.',
      'Add Task list or Next up from the widget gallery. Choose Edit Widget and select the allowed list. Next up follows manual order, then oldest first.',
      'To stop sharing titles, reopen Task list widget in the list and choose Remove from widget choices.'
    ]
  },
  {
    id: 'windows-task-widget', title: 'Keep a checklist on the Windows desktop', requires: ['tasks', 'windows'],
    steps: [
      'Open Settings → Widgets → Task list widget. Choose Today, a named list or a saved search in the desktop checklist.',
      'Use the widget to complete a task or open it in Kritado. Change the source in the widget to follow a different list.'
    ]
  },
  {
    id: 'android-task-widget', title: 'Keep a live list on the Android Home Screen', requires: ['tasks', 'android'],
    steps: [
      'Open Settings → Widgets. Choose Task list for a checklist or Next up for just the first open task.',
      'Tap Choose a list on the widget and save Today, a named list or a saved filter. Named lists follow manual order, then oldest first.',
      'For a specific list, open it and choose List actions → Task list widget. Complete an item from the widget or open it in Kritado.'
    ]
  },
  {
    id: 'ios-journal-shortcut', title: 'Start writing from the iPhone Home Screen', requires: ['journal', 'ios'],
    steps: [
      'Open Settings → Widgets → Write journal widget. For both a task and a writing button, choose Quick capture instead.',
      'Tap the widget, write an entry and choose Save. You can reopen it from the journal timeline.'
    ]
  },
  {
    id: 'android-journal-shortcut', title: 'Start writing from the Android Home Screen', requires: ['journal', 'android'],
    steps: [
      'Long-press Kritado and choose Write in journal. Add Write journal to your Home Screen, or use Quick capture for both a task and a writing button.',
      'Write and save the entry, then open the timeline to find it again.'
    ]
  },
  {
    id: 'windows-journal-sticky', title: 'Display an entry as a desktop sticky note', requires: ['journal', 'windows'],
    steps: [
      'Open a saved entry and choose Entry options → Sticky note. Choose a paper color or Show title only, then Show on desktop. These choices apply to all your desktop notes.',
      'Open the note to return to its saved entry.'
    ]
  },
  {
    id: 'android-journal-sticky', title: 'Pin an entry as a Home Screen sticky note', requires: ['journal', 'android'],
    steps: [
      'Open a saved entry and choose Entry options → Sticky note → Add to Home Screen. Review the launcher’s widget prompt.',
      'Tap the widget to reopen the entry. In Settings → Widgets → Sticky note appearance, choose a paper color or Show title only for all your notes.'
    ]
  },
  {
    id: 'ios-sticky-choice', title: 'Choose the entry shown on an iPhone sticky note', requires: ['journal', 'ios'],
    steps: [
      'Open the entry in Journal and choose Entry options → Sticky note → Make available to widgets.',
      'In Settings → Widgets → Sticky note appearance, choose a paper color or Show title only for all sticky notes on this device.',
      'In the iPhone widget gallery, add Kritado’s Sticky note. Edit the widget to choose your entry. To withdraw an entry, reopen its Sticky note options and choose Remove from widget choices.'
    ]
  },
  {
    id: 'journal-tag-widget', title: 'Show recent entries with a shared tag', requires: ['journal', 'widgets'],
    steps: [
      'Tag one or more entries, then choose Settings → Widgets → Tag widget. Select a tag and check the preview before allowing access.',
      'Use the desktop widget or add Journal tag from your phone’s widget gallery. Up to three recent dates and titles appear. Return to Tag widget to change the shared tag or remove access.'
    ]
  },
  {
    id: 'workspace-icloud', title: 'Sync iPhone and iPad with iCloud', requires: ['ios'],
    steps: [
      'Sign in to the same Apple Account on both devices. In Settings → Workspace sync, choose Connect iCloud. The first sync merges the saved workspace on each device.',
      'Choose Sync now to check progress. Offline edits stay on the device and sync when you reopen Kritado online. If iCloud is full, free space and retry.',
      'Before switching providers, sync pending changes, save a protected backup, then disconnect. Choose OneDrive for a workspace shared with Windows or Android.'
    ]
  },
  {
    id: 'workspace-sync', title: 'Sync your workspace across devices', requires: ['sync'],
    steps: [
      'Open Settings → Workspace sync. OneDrive works across platforms. Supported Windows and Android builds also offer Google Drive. Choose the same provider and account on both devices. Its app folder holds your encrypted data and recovery key.',
      'Update every device before creating a workspace. If an older workspace pauses after a list move or a large attachment, finish updating all devices. Choose Sync now and confirm. Cancel keeps the changes on this device for now.',
      'For a new workspace, choose Include supported attachments for photos, recordings and PDFs. With UTF-8 text attachments only, other files stay on their original device.',
      'Set Sync on this device to automatic, every minute, every five minutes or manual. Automatic sends saved edits and checks every 15 seconds while Kritado is open and online. Choose Sync now to see the current result.',
      'Clean up sync history removes redundant changes. Disconnect this device keeps your cloud copy. To remove your Google Drive workspace, choose Clear Google Drive workspace, save a protected backup, then confirm. Local tasks and journals stay on this device.'
    ]
  },
  {
    id: 'ios-device-backup', title: 'Back up your iPhone or iPad workspace', requires: ['ios'],
    steps: [
      'Deleting Kritado deletes the workspace and its local recovery points from this device. Before deleting the app, save a copy you can recover.',
      'After updating, open Kritado once before your next device backup. If you use iCloud Backup, check that Kritado is included in this device’s backup settings. A computer backup can also include your workspace. To recover your tasks, journal entries and books this way, restore the whole device from a backup that contains them.',
      'To keep a copy you can restore directly in Kritado, choose Settings → Backups and imports → Save protected backup. Save the file somewhere you can reach if you lose the device, and keep the passphrase. After reinstalling, choose Restore backup and enter that passphrase.',
      'Recovery points let you undo workspace changes on this device. They are excluded from device backups.',
      'If you use workspace sync, choose Sync now and check its status before switching phones. On the new iPhone, reconnect to the same provider and account. Deletions sync too. Keep a protected backup if you want a copy from before a deletion.'
    ]
  },
  {
    id: 'workspace-backup', title: 'Save a protected workspace backup', requires: ['native'],
    steps: [
      'Save any drafts you want to include. Open Settings → Backups and imports → Save protected backup. Enter and confirm a passphrase of at least 12 characters, then choose where to save the file.',
      'Keep the passphrase somewhere safe. You need it to restore the file. For readable JSON, choose Export readable backup and save it privately.',
      'Leave room for the original files and a temporary copy. While a large backup is being prepared, Cancel stops the export. Update Kritado on the receiving device before restoring.'
    ]
  },
  {
    id: 'workspace-restore', title: 'Restore from a backup', requires: ['native'],
    steps: [
      'In Settings → Backups and imports → Restore backup, select the file. For a protected backup, enter its export passphrase. Check the counts. While Kritado checks a large backup, Cancel stops the preview without changing your saved work.',
      'Choose Recover one item. Search and preview its text and attachments. If a copy already exists, keep both or explicitly replace the local item.',
      'Replace entire workspace removes saved items missing from the backup. Save or discard editor drafts, finish syncing, export a separate protected copy and disconnect this device. Check the preview again before choosing Replace workspace.'
    ]
  },
  {
    id: 'workspace-recovery', title: 'Keep local recovery points', requires: ['native'],
    steps: [
      'In Settings → Backups and imports → Recovery points, choose Capture now, or choose an automatic interval and Save schedule.',
      'Choose a saved date to preview that workspace. Kritado keeps the three most recent distinct snapshots on this device. Export a separate backup if you also need to recover after losing the device.'
    ]
  },
  {
    id: 'backup-reminder', title: 'Get a reminder to export a backup', requires: ['tasks', 'native'],
    steps: [
      'In Settings → Backups and imports, set Remind me to export to Weekly, Every 30 days or Every 90 days. Choose Save settings.',
      'When the reminder appears on Today, export a backup and choose a destination, or choose Tomorrow to postpone it.'
    ]
  },
  {
    id: 'trial-data', title: 'Keep something you tried in the browser', requires: ['trial'],
    steps: [
      'Changes in the browser sample last for this session. To keep a copy before you reload or exit, open Settings → Backups and imports → Export readable backup.',
      'The JSON is unencrypted and includes the sample records. Keep it private. Preview it in the installed app before deciding what to recover.',
      'To try an editable copy, open Import editable list under Tasks or Import book in Journal → Books. Use Demo help in the browser header to find the illustrated steps.'
    ]
  },
  {
    id: 'settings-help', title: 'Look up a setting or read the privacy policy',
    steps: [
      'Open Settings → Appearance. The text beside Density explains how Compact fits more tasks on screen at the same text size.',
      'Open Settings → Help & privacy → Privacy policy to read how Kritado handles your data. The explanations and policy are available offline.'
    ]
  }
];
