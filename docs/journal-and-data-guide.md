# Journal and workspace data

Kritado opens and saves on the device. You can keep a journal without connecting an account. A journal entry belongs to a calendar date and can hold writing, files and references to tasks. Choose **Journal** when you want to browse entries, **Calendar** when you have a date in mind, and **Write entry** when you want to capture a thought immediately.

## Writing and finding entries

| Goal | Where to go | What happens |
|---|---|---|
| Read recent entries | Journal → Timeline | Entries appear newest first across dates, grouped by month. Select an entry to open its editor. Back restores the originating view. |
| Recall a particular day | Journal → Calendar → choose a date | The Journal layer lists that day's entries in time order. Switch to Tasks to see work for the same date. Write entry here records the selected day. |
| Start writing | Write entry | Give the entry an optional title and type in the body. Typing schedules a local save after about 800 ms of inactivity. Check the status below the body. If saving fails, keep the editor open and select **Retry**. An untouched blank entry creates no saved record. Each date supports 20 entries, each with up to 40,000 body characters. |
| Format or read | Entry → Format or Read | Apply bold, italic, headings, bullets, numbers or quotes to the writing. **Read** renders the saved formatting. **Write** returns to the editable text. |
| Use a prompt | Entry → Use a template or Settings → Templates → Journal | Choose a daily or weekly reflection, morning plan, gratitude prompt, memory, meeting note or decision log. Apply it to a blank or new entry. Create personal prompts in the library or choose Save as template in an entry’s Date and history menu. Editing a template preserves previous entries. |
| Record context | Entry tools → Details | Add tags, place, mood, a favorite, or up to eight named tracker values such as distance or pages read. Place is entered by hand. Save details to apply the changes. |
| Find an entry | Journal → More → Find entries | Combine a search word, date range and **Contains** filter. Choose Photo, Voice recording or Web link. For example, choose last month and Voice recording to find a memo even if you forget its title. Search shows up to 60 matching entries. |
| Keep an entry in sight | Saved entry → Entry tools → Sticky note | Show its title and excerpt on this device. Open it from the widget to continue editing the original. On Windows, close its window to unpin it. On Android, remove the widget from the Home Screen. On iOS, make the entry available, then choose it in the Sticky note widget’s configuration. Return to Entry tools to revoke access. |
| Follow a journal tag | Journal → More → Tag widget | Preview and allow the three latest dates and titles. Future matching entries appear automatically. All Journal tag widgets on this device follow the same selection. Choose **Remove access** to revoke it. |
| Browse or attach media | Journal → More → Gallery, or Entry tools → Attach | Gallery groups saved media for browsing. Choose file or Choose photo adds a local copy. Windows and Android also offer Take photo and Record audio subject to device capability and permission. iOS offers file and photo selection. Up to 25 files per entry, each up to 5 MiB. Open an attachment to view supported images, play supported recordings or save a separate file. |
| Change dates or recover writing | Entry tools → Date and history | Move the entry to another date, inspect earlier body versions, or restore one. History retains up to six versions within a combined 80,000-character budget. |
| Delete or recover an entry | Entry tools → Date and history → Move to Trash | Undo reverses the move. Open **Journal → More → Trash** to restore an entry or confirm its permanent deletion. This shows only deleted journal entries, including in Journal-only home. Closing Trash returns to the journal view you were browsing. Trashed entries retain their files. Permanent deletion can remove files whose final reference was in the deleted entry. |

### Places, trackers and timeline filters

To revisit a trip, enter a consistent place name such as *West shore* under **Entry tools → Details → Place**. Later, type that name in **Find entries**, and optionally narrow the date range. This is a text search over places you recorded. The current app offers no GPS capture, geocoding or map/Atlas view.

For a tracker, enter both a name and a value, such as *Distance* and *3 km*. Existing names are suggested on later entries. Search can find the name or value. Open the dated entry to read the measurement in context. Trackers store text and do not calculate totals or plot charts.

In **More**, combine a tag with **Favorites** or **On this day**. The active filter appears above the results. **Clear filters** restores the full view. Long timelines and galleries offer **Show more**. Opening an entry and using **Back** preserves the originating view and selection.

### Shortcuts for writing

- **Windows.** Choose **Write in journal** from the taskbar Jump List or Kritado's notification-area menu to write for today. **Ctrl+J** inside Kritado opens Journal for the currently selected date.
- **Android.** Long-press Kritado's launcher icon and choose **Write in journal** to write for today. Shortcut presentation depends on the launcher.
- **Keyboard.** With Journal open, press **N** outside an input field or dialog to start writing. Timeline capture uses today, and Calendar's Journal layer uses the selected date. In an entry body, **Escape** first leaves the text field. Back returns to the originating view. [Windows shell actions](../windows/Program.cs) · [Android launcher actions](../android/src/app/kritado/planner/MainActivity.java)

## Bringing writing and work together

A task and its journal entry keep separate text. For example, after writing a meeting note, select “Send revised estimate” and choose **Entry tools → Create task**. Review the task title, list and optional plan date, then save. The new task and the journal reference are saved together. Use **Date and history → Link existing task** for work already in a list. Open a linked task from the entry. Its **Journal references** section leads back to the writing and offers **Add task note** for a new dated log entry.

In **Journal → More → Day**, expand **Tasks for this day** to see added and completed tasks and recorded focus minutes. **Insert completed tasks** copies a snapshot into the current entry. Subsequent changes to the task list leave that writing intact. From the Day view, **More → Review** offers daily and weekly periods, linked follow-ups and dated review entries. Task context and review controls are omitted in Journal-only home. [Journal workflows](../app/app.js) · [Entry storage and search](../app/journal.js)

## Choosing an export

| What you need | Action | Output and contents |
|---|---|---|
| Read a journal outside Kritado | Journal → More → Export journal | Choose an inclusive date range and TXT, Markdown or HTML. These contain current writing and entry details. Include dated task notes explicitly. HTML can embed supported photos when selected. Other media are represented by attachment names. |
| Print one entry | Entry tools → Date and history → Print / PDF | The native print flow receives that entry. Available printers and PDF destinations depend on the operating system. |
| Share task notes | Settings → Backups and imports → task note export, or the saved task's export controls | TXT and Markdown include task notes. Journal entries and attachment bytes are kept out of task text exports. |
| Restore or transfer the entire workspace | Settings → Backups and imports → Save protected backup or Export readable backup | Both options preserve saved tasks, lists, journal entries, templates, settings and attachment contents, including records in Trash. A readable JSON file can be opened by anyone with access to it. A protected `.kritado` file requires its export passphrase. |

Use a protected backup when a workspace copy will go to a shared folder, cloud drive or removable device. The passphrase must have at least 12 characters. Store it somewhere you can recover independently. The same passphrase is needed on a new device. Microsoft sign-in cannot unlock a protected backup. The file uses AES-256-GCM with a per-file salt, nonce and a key derived by PBKDF2-SHA256 with 600,000 iterations. [Backup encryption](../app/backup.js)

**Backup reminders** can be off, weekly, every 30 days or every 90 days. They prompt you to choose and save a file. **Last exported** records a successful save on this installation. Workspace backup files have a 48 MiB ceiling, including encryption overhead for a protected backup. The restore format also supports up to 100,000 total records, 20,000 journal entries and 40 MiB of Base64 attachment data. Base64 encoding expands the original file bytes. Both backup formats check the workspace against restore limits before offering the file to the picker. [Backup format and checks](../app/model.js)

### Local recovery points

Settings → Backups and imports → Recovery points lets you keep the last three distinct saved workspaces on this device. Automatic capture is off initially. Choose daily, weekly or every 30 days. While Kritado is closed, a missed capture waits until the next time the app opens. A capture validates the workspace, verifies the new file on disk, then rotates older copies. Repeated unchanged captures keep the earlier restore points.

Review a recovery point to see its task, list and journal counts. **Replace workspace** restores that version after confirmation. Recovery points survive this replacement and turning off the schedule. They stay in device-private storage, separate from sync and the live database. Export a separate backup to recover after losing the device or uninstalling Kritado.

To erase earlier local versions, open **Recovery points → Remove recovery points…**. Review the number of copies, then choose **Turn off and remove**. The current workspace stays available.

### Restore safely

1. Save a current backup if you may need the existing workspace again. Complete any pending journal saves.
2. On a Windows or Android device connected to OneDrive, run **Sync now**, wait for **Synced**, then **Disconnect this device**. Disconnecting discards that installation's pending sync queue.
3. Select **Settings → Backups and imports → Restore backup** and choose a Kritado JSON or protected file. Enter the export passphrase when prompted. The app validates the file and shows the source and record counts before replacement.
4. **Replace workspace** replaces this device's records and discards task editor drafts. Open an entry and an attachment you recognize before relying on the restored copy. A readable journal, CSV or Markdown export cannot be used as a workspace restore file.

To add tasks to the current workspace, choose **Import CSV or text**. Review the preview, new lists and duplicates before selecting **Import tasks**. A single task import supports up to 2,000 rows. **Import calendar file** reads supported iCalendar events as tasks, checks for previously imported identifiers and reports skipped entries or omitted details. It creates local tasks when confirmed. Subsequent changes in the external calendar require separate action. [Task imports and restore flow](../app/app.js)

## OneDrive and offline changes

On Windows or Android, select **Settings → OneDrive sync → Connect OneDrive**, use a personal Microsoft account, and wait for **Synced**. Repeat on the other device with the same account. Windows uses the Microsoft account picker. Android uses browser sign-in and a verified authorization response tied to the initiating request. An older task-only connection asks for **Enable full workspace sync**. On iOS, Debug builds include Microsoft sign-in for testing. Use a protected workspace backup to transfer data in the current iOS Release build. [iOS verification](ios-verification.md)

Tasks, lists, journals, links, history, attachments, templates and portable settings participate. Sign-in credentials, native permission grants, unfinished drafts, active timers, reminder-title privacy and last-backup bookkeeping stay on each installation. Connected devices can edit offline. Kritado sends queued changes when the app is active and connectivity returns. The panel's **Sync now** takes effect when local editing permits a safe apply. Check the status on each device.

For example, one person can edit a task note offline on Windows and complete that task on Android. These fields merge independently. Journal body conflicts can retain the alternate text within the history limits. Attachments transfer in authenticated chunks and become available after verification and assembly. Deletion propagates to connected devices. Earlier change files and attachments can remain in OneDrive and use its quota.

Microsoft sign-in grants access to Kritado's app folder. It holds the encrypted data **and the recovery key**. Someone able to read that folder can recover the workspace. There is no separate sync passphrase. A separate protected export gives you a point-in-time recovery copy. To erase a cloud workspace, first disconnect every device, then remove the app folder and handle its copy in the OneDrive recycle bin. [Sync design and verification](onedrive-sync.md) · [Connection behavior](../app/sync-ui.js)

## Local protection and previews

| Platform | Protection and limits |
|---|---|
| Windows | Workspace content, attachments and drafts use protection tied to the signed-in Windows user. The native store retains record identifiers and reminder scheduling information needed outside the encrypted content. Use a workspace export to transfer data between Windows accounts. |
| Android | Private application storage uses Android's sandbox and device protection. The app excludes its workspace from Android automatic cloud backup and device transfer. |
| iOS | The workspace lives in the private app container. Its directory uses file protection until first authentication after reboot and is excluded from system backups. |

**Settings → Reminders → Hide task titles in reminder notifications** controls the wording at the notification surface. **Settings → Journal → Show journal previews in Calendar and search** controls excerpts in those surfaces. Calendar's Journal layer still shows entry titles or kinds. Readers intentionally opening Journal Timeline or the editor see the writing. OS account and device access controls protect access to the app. Saving a readable export, printing or sharing creates another copy at the selected destination. [Privacy policy](privacy/index.html) · [Windows local protection](../windows/LocalProtection.cs) · [iOS storage](../ios/Kritado/Store.swift)
