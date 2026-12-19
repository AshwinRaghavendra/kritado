# Sync, backups and imports

Kritado saves work on the device. Choose how you want to use it elsewhere.

- To move once or keep a copy from a particular date, save a **protected backup**. Keep a copy you can reach if the device is lost.
- To undo a bad edit or recover a missing task or entry, preview a backup or a **recovery point** and choose **Recover one item**.
- To keep working on multiple devices, use **Workspace sync**. Deletions travel too. Keep a separate backup.
- To work with a spreadsheet, calendar, Microsoft To Do or another reader, use the import and export tools. Each transfer makes a separate copy.

The illustrations use fictional records. Installed controls for backups, restore and sync are previews of Kritado’s Android layout in the sample workspace. The sample uses its own saved records for the restore preview. No account is connected.

## Where your data lives

- **Windows** protects task content, journal entries, attachments and drafts for the signed-in Windows account. Record identifiers and reminder times are stored separately for scheduling.
- **Android** uses private app storage under device protection. Automatic Android cloud backup and device transfer exclude this workspace. Export a backup or finish syncing before changing phones.
- **iPhone and iPad** use iOS file protection. Open the updated app once before the next device backup. Check Kritado’s inclusion in iCloud Backup if you use it. A computer backup can also include saved records, files and drafts. Recovery points and widget previews stay outside these device backups. Restoring a device backup restores the device as a whole.
- **Browser sample** changes last until you refresh or leave. Before leaving, choose **Settings → Backups and imports → Export readable backup** to download the sample records and your edits. Use fictional details. You can open editable Kritado lists, books, entries and Markdown books in the browser. Install the app for CSV and calendar file imports, restore, protected backups and sync.

For the offline privacy policy, open **Settings → Help & privacy → Privacy policy**. For reminder titles, journal previews and permission controls, see [Settings, widgets and assistant access](settings.md).

## Save a backup

Open **Settings → Backups and imports**. The top of the page shows the last workspace export recorded here. Scroll down for restore and import tools.

![Installed layout preview with backup reminders, protected and readable copies, exports, restore and recovery points](../screenshots/settings/backups.png)

A workspace backup includes saved tasks, lists, notes, journal entries, books, templates, settings and attachment contents available on the device. It can contain private text and older versions. Local drafts, sign-in credentials and assistant grants stay outside the workspace file. A workspace can contain up to 100,000 records in a backup, counting files and other records as well as tasks.

### Protect a portable copy

**Warning** Kritado cannot recover a lost backup passphrase. Store it separately from the file. You need that exact passphrase even when restoring on the original device.

1. Save drafts you want to keep. If some attachments stay local, make the backup on the device holding the originals. Keep enough free space for temporary files.
2. Choose **Save protected backup**. Enter at least 12 characters in **Passphrase** and repeat the same value in **Confirm passphrase**.
3. Select **Choose where to save**. In the system dialog, select a private destination and save the `.kritado` file. On iPhone or iPad you can choose a location in Files.
4. Wait for **Backup saved**, then check the destination for the dated file. For a transfer, copy the file to a location accessible from the receiving device.
5. Verify it by opening **Restore backup**, selecting the file and unlocking the preview. Check the name and counts. Close the preview to leave the current workspace alone.

![Protected backup preview with two empty passphrase fields and the destination button](../screenshots/settings/protect.png)

During **Preparing backup**, **Cancel** stops preparation. If Kritado reports missing journal attachments, cancel and sync or locate the originals before trying again. If you accept a recovery copy, it keeps the writing, revisions and available files and removes missing links from that copy. It cannot satisfy the full backup requirement for a cloud reset.

### Save readable JSON

[Open the sample export options in the demo](https://ashwinraghavendra.github.io/kritado/sample.html#export)

**Privacy warning** Anyone with the file can read its contents, including journal text and attachments. Choose **Export readable backup** only when you can keep the resulting `.json` private. This format can also be previewed in **Restore backup**. Microsoft To Do source snapshots use a separate JSON format.

### Set an export reminder

In an installed workspace that shows tasks, choose **Remind me to export**. Pick **Off**, **Weekly**, **Every 30 days** or **Every 90 days** and choose **Save settings**. When a backup is due, open **Today** and choose **Save protected backup** or **Tomorrow**. The reminder asks you to save the file yourself.

## Keep local recovery points

Use a recovery point to return to an earlier state on this device. Kritado keeps the three most recent distinct saved workspaces, including files. An unchanged copy leaves the previous three in place. A lost or erased device can take all its recovery points with it.

1. Open **Settings → Backups and imports → Recovery points**.
2. Choose **Capture now** for an immediate copy. For recurring copies, set **Automatic recovery points** to **Daily**, **Weekly** or **Every 30 days** and choose **Save schedule**. Starting or changing an active schedule captures a copy.
3. Keep Kritado open when a copy is due. If capture fails, check free space and retry **Capture now**.
4. Under **Review a recovery point**, choose a date to see the same restore preview as a file backup. If the list is empty, no local point is available yet.
5. To stop automatic capture and retain existing copies, choose **Off → Save schedule**.

Windows protects recovery files using the Windows account, Android uses a device Keystore key and iOS uses Complete File Protection.

**Permanent removal warning** Old recovery points can contain material deleted later. Removing the points erases every local recovery copy and turns off automatic capture. The active workspace stays in place.

1. Save a separate protected backup of anything you need to keep.
2. In **Recovery points**, choose **Remove recovery points…** and check the count.
3. Choose **Turn off and remove** to erase the copies, or **Cancel** to keep them.

## Preview and restore

Update Kritado on the receiving device. Allow space for the backup, temporary files and restored contents.

1. Choose **Settings → Backups and imports → Restore backup** and select the `.kritado` or readable workspace `.json` file. For a local recovery point, select its date instead.
2. If **Unlock backup** appears, enter the export passphrase and choose **Preview restore**. If it fails, check the passphrase, verify the file finished copying and retry with an intact copy.
3. During **Checking backup**, choose **Cancel** to stop. In the preview, check the file name and the counts for tasks, lists, journal entries, books and attachments. These totals can include completed tasks.
4. Choose the smallest change that recovers what you need. Opening the preview alone leaves your records unchanged.

![Restore preview of the sample JSON showing record counts and the expanded warning for replacing a workspace](../screenshots/settings/restore.png)

### Recover one task or journal entry

1. Choose **Recover one item**. In **Search backup**, enter part of the title, notes, entry text, a tag or an entry date. Use **Show more** if needed.
2. Open a result and check its text, checklist and attachment names. **Back to results** takes you back to the matches.
3. If a matching item exists, **Keep both copies** is selected. Use this to compare versions. **Replace the local task** or **Replace the local journal entry** overwrites the current item. Save any draft first.
4. Choose **Recover item** and open the recovered record to verify it. Check the files and related links. If sync is active, this saved change can reach other devices.

![Review item preview showing the sample balcony entry with Keep both copies selected](../screenshots/settings/recover.png)

Only the selected record and its required files are recovered. A task whose original list is unavailable goes to Inbox. Check the section and parent if either is missing. A book-only entry stays out of the personal timeline and Calendar. Verify the destination book separately.

### Replace this device’s entire workspace

**Data loss warning** **Replace workspace** removes current saved records that are absent from the backup. It also clears assistant access. Use **Recover one item** above to keep unrelated records.

1. Open **Drafts**. Save any pending editor changes you want to keep. If the preview shows **Review drafts**, save or discard those drafts before proceeding. New captures and incoming shares stay on the receiving device.
2. If this device syncs, choose **Workspace sync → Sync now** and check for pending changes, conflicts or files that stayed local.
3. Save and verify a separate protected backup of the current workspace. Keep it under a different file name from the one you plan to restore.
4. Choose **Workspace sync → Disconnect this device** and confirm before replacing the workspace.
5. Reopen the intended backup or recovery point. Expand **Replace entire workspace**. Check the name, counts and warning again. **Save a protected copy of the current workspace** is available here for a final copy.
6. Choose **Replace workspace** only after those checks. Wait for **Backup restored**. Open a recent task, journal entry, book and attachment before removing any earlier copies.
7. Recheck reminders, widgets and assistant permissions. Reconnecting to a cloud workspace merges saved records. Review any prompt before choosing which versions to keep.

## Sync across devices

**Account privacy warning** Your provider stores the encrypted workspace and its recovery key together. Anyone with access to both can recover the contents, including private journal text and files. Protect the account. Check the selected account on each device before merging.

Sync includes tasks, lists, journal entries, books, templates, supported attachments and portable preferences such as appearance, planning choices and quiet hours. Hidden areas of a workspace can sync. Drafts, sign-in credentials, active focus timers, assistant permissions, widget choices and local recovery points stay on their device. Set reminder title privacy, completion feedback and the sync interval on each device.

### Choose files and a provider

1. Update Kritado on every device. Save open edits. Back up each existing library separately before joining them.
2. On the first device open **Settings → Workspace sync**. In **Files for a new workspace**, choose **Include supported attachments** or **UTF-8 text attachments only**. The selection applies across the new workspace. An existing workspace shows its current policy under **Workspace files**.
3. Choose the provider both devices can use and follow its steps below. A device connects to one workspace at a time.
4. Keep Kritado open and online. Choose **Sync now** and read the status. Check for a sync time and any file exclusions before continuing.
5. On the second device, connect to the same provider and account. Its saved work merges with the shared records. Choose **Sync now** on each device. Check one recent task, a book’s chapter order and an attachment on both before retiring a device.

![Android layout preview before connecting to OneDrive, with attachment policy, sync timing and Sync is off](../screenshots/settings/sync.png)

**Include supported attachments** covers PNG, JPEG and WebP images, PDFs, WebM recordings and supported UTF-8 text files with matching extensions. **UTF-8 text attachments only** covers plain text, Markdown and CSV attachments. Photos, recordings and PDFs added to a text-only workspace stay on the originating device. Keep the originals and a separate backup.

### OneDrive

On supported Windows, Android, iPhone and iPad builds choose **Connect OneDrive**. Review the warning, confirm and select your personal Microsoft account. Complete Microsoft sign-in and return to Kritado. Use **Cancel sign-in** if you chose the wrong account and the button is available.

### Google Drive

On supported Windows and Android installations choose **Connect Google Drive**. Confirm the merge, select the intended Google account and allow access to Kritado’s private app-data folder. Android needs Google Play services.

If **Choose a Google Drive workspace** appears, check the cloud file counts. Choosing a workspace leaves the others intact. Choose **Pause sync** if you cannot identify the right copy.

### iCloud

On supported iPhone and iPad installations, sign in to the same Apple Account on both devices. Choose **Connect iCloud**, review the merge and confirm. After a device restore, **Reconnect iCloud** resumes the original workspace with that account. Workspace sync uses the app’s private iCloud database. Saving a backup in Files or enabling iCloud Backup is a separate operation.

If your installation lacks a shared provider, use a protected backup for a one-time transfer. If an older connection offers **Enable full workspace sync**, check which saved areas will be included and back them up before continuing.

### Set how often to sync

In **Workspace sync → Sync on this device**, changes take effect immediately. Automatic checks run while Kritado is open, visible and online.

- **After changes · check every 15 seconds** sends saved edits promptly and checks for other changes every 15 seconds.
- **Every minute** and **Every 5 minutes** reduce the polling frequency.
- **Only when I choose Sync now** leaves transfers to you. Sync before switching devices and again on the one you open next.

Offline changes stay on the device. Reopen Kritado online and choose **Sync now** after an interruption. If asked, finish editing or save a journal draft first. Wait out any displayed retry delay. Free space on the device or in the cloud account if a transfer stalls. If a file stays local, check the workspace policy, file format and extension.

After moving lists or attaching a large file, an older workspace may pause. Update every installation, choose **Sync now** and confirm the update prompt. **Cancel** keeps those changes local for now.

### Resolve differences

**Overwrite warning** A decision can replace changes on other devices. If either copy has work you need, choose **Pause sync** first. Save a separate protected backup on each affected device, then choose **Sync now** to return to the decision.

1. In **Which edits should stay?**, read the total and the deletion count. The preview can show only the first five conflicts. The choice covers all conflicting records.
2. Choose **Keep this device’s versions** to use the local copies, or **Use cloud versions** to use the remote copies. **Use cloud versions and deletions** also applies the listed cloud deletions to this device.
3. For **Choose a checklist**, expand **Version A** and **Version B** and compare step text and completion marks. **Keep A** uses the local checklist. **Keep B** uses the incoming checklist. The choice applies to that task’s steps on both devices and leaves other task details intact.
4. Sync each device again. Open an affected item and check the result before resuming edits.

For expired access, choose **Sign in again** where available and use the same account. If setup was interrupted, reopen Kritado and check the status before disconnecting an incomplete setup. Use **Finish disconnecting** if local cleanup needs another attempt.

### Disconnect or switch accounts

**Pending changes warning** Disconnecting keeps local records and the cloud copy. On Windows and Android it discards this device’s pending sync queue. Unsynced edits and deletions may never reach the previous account.

1. Finish editing on each device. Choose **Sync now**, resolve outstanding issues and verify the result. Save a protected backup.
2. Open **Settings → Workspace sync → Disconnect this device**. Check the prompt and confirm. **Sync is off** indicates the device has stopped syncing.
3. On iPhone or iPad, pending changes can block disconnection. Sync them first. If you cannot and intend to abandon the pending queue, choose **Save protected backup and reset connection**, finish saving the file and confirm the reset. Pending deletions will no longer reach the previous account.
4. To switch, connect to the new provider or account. The records still on this device will merge with that destination. Check for private or unrelated material before confirming.

### Clean up history or erase the cloud copy

On OneDrive and Google Drive, **Clean up sync history** checks for redundant changes and removes them. Read the result and run it again if prompted. Older cloud data may still include deleted records and files.

**Permanent cloud deletion warning** Clearing a workspace stops other devices syncing that copy. First finish pending transfers, verify a protected backup outside that workspace and check the provider and account. Follow only the steps for the provider you intend to clear.

### Clear a Google Drive workspace

1. Disconnect all devices except the one you will use for removal. On that device open **Settings → Workspace sync → Clear Google Drive workspace…**.
2. Complete the required protected backup. Check the account, confirm permanent removal and authorize the original account if asked.
3. Wait for Kritado to report that the workspace was cleared. Local records remain.
4. If interrupted, choose **Resume clearing Google Drive**. **Disconnect locally** pauses deletion and may leave files in Google Drive. Return to **Workspace sync → Finish previous Google Drive cleanup…**, confirm and sign in to the original account to finish.

### Remove a OneDrive or iCloud copy

1. Disconnect every device from the intended workspace first.
2. For **OneDrive**, remove only the intended Kritado app folder from that OneDrive account. Check the folder again before removing its copy from the recycle bin.
3. For **iCloud**, review Kritado’s storage in Apple’s iCloud settings. Verify the account and the data listed there before approving any removal.

## Export a readable copy

**Privacy warning** Anyone who receives these files can read them. Review titles, notes, tags and attached material before sharing. A recipient’s copy remains independent of your later changes.

- **Settings → Backups and imports → Export task CSV** saves Title, List, Notes, Planned, Due date, Due time, Reminder, Important, Tags and Completed. It excludes skipped tasks and Trash. Some values beginning with formula characters receive a leading apostrophe for spreadsheets.
- **Export tasks with notes → File format** offers **Plain text (.txt)** for a text editor or **Markdown (.md)** for headings and checklists. Choose **Save export**. The document includes saved tasks outside Trash, their notes, steps and attachment names. Use a workspace backup for the files themselves.
- For one task, open **Files and task actions → Export saved task**, choose the format and select **Save export**.

![File format picker for exporting task notes as plain text or Markdown](../screenshots/settings/format.png)

In **Journal → More journal options → Export journal**, set **From** and **Through**. Choose plain text, Markdown or **Web page (.html)**. Choose whether to **Include dated task notes**. HTML also offers **Embed attached photos**. Choose **Save export**. For book-only chapters, use the book’s own export.

To let another Kritado user work on a selection, choose **List actions → Share tasks → Editable copy** for a named list or Inbox. You can also share selected journal entries or chapters. Check the preview and recipient before sending. Use [Import editable list](tasks.md#give-someone-an-editable-list) for a list or **Journal → Books → Import book** for a shared entry, book or Markdown file.

## Import tasks from a file

Use an installed workspace that includes tasks. If import tools are hidden, change **Settings → Home workspace** to **Tasks** or **Tasks + Journal**, then **Save settings**. Open **Settings → Backups and imports** and scroll to **Import tasks**.

### CSV or text

1. Save a UTF-8 text file with one title per line, or prepare a CSV with a **Title** or **Task** header. Keep the file under 2 MB with at most 2,000 tasks. A title can contain up to 500 characters and notes up to 40,000.
2. Choose **Import CSV or text** and select the file. **Review task import** shows the new tasks, duplicates and invalid rows.
3. Check the proposed dates and lists. Selectable rows start checked, including additional pages. Use **Clear selection** to start empty, then check the tasks to add. Use **Show more tasks** or **Select all** as needed.
4. Choose the button displaying the selected count, such as **Import 2 tasks**. Only new lists used by your selection are created. Verify the tasks and any reminders.

For a simple CSV, put `Title,List,Planned,Important` on the first line and `Buy herb pots,Home,2026-12-19,Yes` on the next. Use double quotes around a value containing a comma. For more fields, start with a file from **Export task CSV**.

- Use `YYYY-MM-DD` for **Planned** and **Due date**. **Due time** needs a due date and a 24-hour time such as `16:00`. A **Reminder** uses a local date and time such as `2026-12-19T15:30`.
- **Important** accepts `Yes`, `true` or `1`. Separate tags with commas inside a quoted field. For **Completed**, preserve the UTC timestamp from the export or leave it empty for an open task.
- Duplicate checks compare title, list, plan date, deadline, due time, reminder and notes. Differences only in tags, importance or completion may still count as a duplicate. CSV omits attachments, checklist steps and repeat rules.

### Calendar files

1. Export a complete iCalendar `.ics` file from your calendar, under 2 MB and up to 2,000 entries.
2. Choose **Import calendar file**. You can also open **Calendar → Calendar actions → Import events** while tasks are visible.
3. In **Review calendar import**, inspect new, duplicate and skipped entries. Check local times, alerts and repeats. Duplicate event identifiers are skipped. Missing required fields, cancelled events or recurrence overrides can prevent import.
4. Use **Clear selection**, **Show more events** or **Select all** to review the set. Choose the import button with the selected task count.

Imported events become independent tasks. A start can supply the plan, an explicit due date can supply a deadline and up to five supported alerts can transfer. Complex recurrence rules, locations, attachments and other details can be lost. Keep the original calendar. See [Calendar and planning](calendar.md) for the event preview and the reverse transfer.

## Copy Microsoft To Do lists

[Preview a sample list in the demo](https://ashwinraghavendra.github.io/kritado/sample.html#import)

Open **Settings → Backups and imports → Microsoft To Do**. This is a one-time import with its own permission. OneDrive sync is separate.

- **Read from Microsoft** appears on supported Windows, Android and Apple installations. Choose your personal Microsoft account and review the read-only task permission. Continue if you intend to share those lists with Kritado. Return to the app for the preview.
- **Open To Do JSON** lets you choose a source snapshot saved by Kritado or a JSON export from MS To Do Alternative. The alternative export omits original identifiers, timestamps, reminders and repeats. Check for possible copies.
- In the browser, **Preview a sample import** opens the fictional Weekend plans list. No sign-in is involved.

![Review Microsoft To Do showing one selected list, two tasks, a checklist and source warnings](../screenshots/settings/review.png)

1. In **Review Microsoft To Do**, expand **Review tasks** under each list. Use **Show more tasks** to inspect longer lists. Check the counts of new, previously imported and flagged items.
2. Leave only the lists you want checked. **Import a separate copy** adds a possible moved or duplicate task when you deliberately want another copy.
3. For an account import, **Save readable source snapshot** keeps the original input for later offline imports. Store this JSON privately.
4. Check the totals and choose **Import selected lists**. Inspect the resulting list in Kritado. Reimporting a recognized task preserves your local edits.

![Second sample import reporting two already imported tasks, zero new tasks and a disabled import button](../screenshots/settings/duplicate.png)

The import supports snapshots up to 32 MB, 2,000 lists and 30,000 tasks. It copies up to 200 checklist steps and 30 categories per task. Enabled reminders use the device’s local clock. Review warnings about ambiguous times, unsupported repeats or shortened text. Files, source links, sharing permissions, list groups and My Day membership stay outside the import.

## Erase local data

**Permanent data loss warning** Removing local app storage erases this device’s workspace, including unsynced work and drafts. Cloud copies, device backups, exported files and copies already shared can remain elsewhere.

1. Save drafts and finish pending sync if you want those changes elsewhere. Export a protected backup and verify its preview from a location outside the app’s storage.
2. Disconnect this device from workspace sync. Check the device and account again.
3. On Android, clear Kritado’s app storage or uninstall it. On iPhone or iPad, delete the app. On Windows, quit Kritado fully and remove only the verified `%LOCALAPPDATA%\Kritado` workspace folder for the intended Windows account.
4. To start empty, open or reinstall Kritado and leave sync disconnected. Reconnecting to the old cloud workspace can bring its saved records back.
