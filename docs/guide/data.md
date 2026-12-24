# Sync, backups and imports

Kritado saves your work on this device. Here’s how to keep a backup or use your data elsewhere.

- To move to a new device or keep a copy from a particular date, save a **protected backup** somewhere you can reach if you lose this device.
- To undo a bad edit or recover a missing task or entry, preview a backup or a **recovery point** and choose **Recover one item**.
- To keep working on multiple devices, use **Workspace sync**. Deleting an item on one device also removes it from the others. Keep a separate backup.
- To bring in tasks from Microsoft To Do or move data between Kritado and a spreadsheet, calendar or writing app, use the import and export tools. Each transfer makes a separate copy.

The screenshots show Android’s backup, restore and sync controls with fictional data. The demo uses sample records for the restore preview and never connects to your accounts.

## Where your data lives

- **Windows** protects task content, journal entries, attachments and drafts for the signed-in Windows account. Record identifiers and reminder times are stored separately for scheduling.
- **Android** stores your data in Kritado’s private storage on the device. Android’s automatic cloud backup and device transfer exclude this workspace. Export a backup or finish syncing before changing phones.
- **iPhone and iPad** use iOS file protection. Open the updated app once before the next device backup. If you use iCloud Backup, make sure it includes Kritado. A computer backup can also include saved records, files and drafts. Device backups exclude recovery points and widget previews. Restoring a device backup restores the device as a whole.
- In the **browser demo**, refreshing or leaving the page clears your changes. Before leaving, choose **Settings → Backups and imports → Export readable backup** to download the sample records and your edits. Use fictional details. You can open editable Kritado lists, books, entries and Markdown books in the browser. Install the app for CSV and calendar file imports, restore, protected backups and sync.

For the offline privacy policy, open **Settings → Help & privacy → Privacy policy**. For reminder titles, journal previews and permission controls, see [Settings, widgets and assistant access](settings.md).

## Save a backup

Open **Settings → Backups and imports**. The top of the page shows when you last exported your workspace on this device. Scroll down to find the restore and import tools.

![Installed layout preview with backup reminders, protected and readable copies, exports, restore and recovery points](../screenshots/settings/backups.png)

A workspace backup includes saved tasks, lists, notes, journal entries, books, templates, settings and attachments available on this device. It may contain private text and older versions. It excludes local drafts, sign-in credentials and assistant permissions. A backup can hold up to 100,000 records, including tasks and files. Restoring those records requires up to 256 MiB of space for the unpacked record data, with a limit of 16 MiB per record. Attachment content stored in separate file blocks is outside those limits and needs additional disk space.

### Protect a portable copy

**Warning. Kritado cannot recover a lost backup passphrase.** Store it separately from the file. You’ll need the exact passphrase even if you restore the backup on the same device.

1. Save drafts you want to keep. If some attachments stay local, make the backup on the device holding the originals. Keep enough free space for temporary files.
2. Choose **Save protected backup**. Enter at least 12 characters in **Passphrase**, then enter the same passphrase in **Confirm passphrase**.
3. Select **Choose where to save**. In the system dialog, select a private destination and save the `.kritado` file. On iPhone or iPad you can choose a location in Files.
4. Wait for **Backup saved**, then check the destination for the dated file. For a transfer, copy the file to a location accessible from the receiving device.
5. To verify the backup, open **Restore backup**, select the file and unlock the preview. Check the file name and item counts. Close the preview without restoring to keep your current workspace unchanged.

![Protected backup preview with two empty passphrase fields and the destination button](../screenshots/settings/protect.png)

While **Preparing backup** is visible, choose **Cancel** to stop. If Kritado reports missing journal attachments, cancel and sync or locate the originals before trying again. A recovery copy keeps the text, revisions and available files but omits links to missing files. You’ll need a full backup to reset your cloud workspace.

### Save readable JSON

[Open the sample export options in the demo](https://ashwinraghavendra.github.io/kritado/sample.html#export)

**Privacy warning. Anyone with this file can read your journal and attachments.** Choose **Export readable backup** only if you can keep the `.json` file private. You can preview it in **Restore backup**. Microsoft To Do snapshots use a different JSON format.

### Set an export reminder

In the installed app, with tasks visible, choose **Remind me to export**. Pick **Off**, **Weekly**, **Every 30 days** or **Every 90 days** and choose **Save settings**. When a backup is due, open **Today** and choose **Save protected backup** or **Tomorrow**. You still need to save the backup yourself.

The interval syncs. Each device counts from its own last export or, on a fresh installation, from the day reminders turn on there. Check **Backups and imports** for the next reminder.

## Keep local recovery points

Recovery points let you return to an earlier version of your workspace on this device. Kritado keeps the three most recent versions, including files. If nothing has changed, Kritado keeps the existing copies. If you lose or erase the device, you can lose all three copies.

1. Open **Settings → Backups and imports → Recovery points**.
2. Choose **Capture now** for an immediate copy. For recurring copies, set **Automatic recovery points** to **Daily**, **Weekly** or **Every 30 days** and choose **Save schedule**. Kritado saves a copy when you start or change a schedule.
3. Keep Kritado open when a copy is due. If capture fails, check free space and retry **Capture now**.
4. Under **Review a recovery point**, choose a date to preview the saved workspace. If the list is empty, this device has no recovery points yet.
5. To stop automatic capture and retain existing copies, choose **Off → Save schedule**.

Windows protects recovery files using the Windows account, Android uses a device Keystore key and iOS uses Complete File Protection.

**Warning. Removing recovery points permanently erases all local recovery copies and turns off automatic capture.** Old copies may include items you’ve since deleted. Your active workspace stays unchanged.

1. Save a separate protected backup of anything you need to keep.
2. In **Recovery points**, choose **Remove recovery points…** and check the count.
3. Choose **Turn off and remove** to erase the copies, or **Cancel** to keep them.

## Preview and restore

Update Kritado on the receiving device. Allow space for the backup, temporary files and restored contents.

1. Choose **Settings → Backups and imports → Restore backup** and select the `.kritado` or readable workspace `.json` file. For a local recovery point, select its date instead.
2. If **Unlock backup** appears, enter the export passphrase and choose **Preview restore**. If it fails, check the passphrase, verify the file finished copying and retry with an intact copy.
3. During **Checking backup**, choose **Cancel** to stop. In the preview, check the file name and the counts for tasks, lists, journal entries, books and attachments. These totals can include completed tasks.
4. Previewing a backup leaves your workspace unchanged. If you only need one item, recover it separately.

![Restore preview of the sample JSON showing record counts and the expanded warning for replacing a workspace](../screenshots/settings/restore.png)

### Recover one task or journal entry

1. Choose **Recover one item**. In **Search backup**, enter part of the title, notes, entry text, a tag or an entry date. Use **Show more** if needed.
2. Open a result and check its text, checklist and attachment names. **Back to results** takes you back to the matches.
3. If a matching item exists, **Keep both copies** is selected. Use this to compare versions. **Replace the local task** or **Replace the local journal entry** overwrites the current item. Save any draft first.
4. Choose **Recover item** and open the recovered task or entry. Check its files and links. If sync is on, the recovered item can appear on other devices.

![Review item preview showing the sample balcony entry with Keep both copies selected](../screenshots/settings/recover.png)

Kritado recovers only the selected item and the files it needs. If the original task list no longer exists, look in **Inbox**. Check the section and parent task. A book-only entry stays out of Timeline and Calendar. Look for it in the original book or under **Books → Unfiled**.

### Replace this device’s entire workspace

**Warning. Replacing your workspace deletes any saved items on this device that aren’t in the backup.** It also clears assistant access. Choose **Recover one item** to keep unrelated items.

1. Open **Drafts**. Save any unfinished changes you want to keep. If the preview shows **Review drafts**, save or discard those drafts before proceeding. New captures and incoming shares stay on the receiving device.
2. If this device syncs, choose **Workspace sync → Sync now** and check for pending changes, conflicts or files that stayed local.
3. Save and verify a separate protected backup of the current workspace. Keep it under a different file name from the one you plan to restore.
4. Choose **Workspace sync → Disconnect this device** and confirm before replacing the workspace.
5. Reopen the backup or recovery point you want to restore. Expand **Replace entire workspace**. Check the name, counts and warning again. For a final backup, choose **Save a protected copy of the current workspace**.
6. Choose **Replace workspace** only after those checks. Wait for **Backup restored**. Open a recent task, journal entry, book and attachment before removing any earlier copies.
7. Recheck reminders, widgets and assistant permissions. Reconnecting to a cloud workspace merges saved records. Review any prompt before choosing which versions to keep.

## Sync across devices

**Privacy warning. Your cloud provider stores the encrypted workspace and its recovery key together.** Anyone with access to both can recover the contents, including private journal entries and files. Protect your account and check which account is selected on each device before merging.

Kritado syncs tasks, lists, journal entries, books, templates, supported attachments and settings such as appearance, planning preferences and quiet hours. Tasks and journal entries can sync even when you hide them. Drafts, sign-in credentials, active focus timers, assistant permissions, widget choices and recovery points stay on each device. Set reminder title privacy, completion feedback and sync frequency separately on each device.

### Move from build 62 or an earlier cloud workspace

**Keep the original device and your backups until you have checked the new workspace.** This version uses a separate cloud format. A protected `.kritado` backup transfers saved content. It cannot recover edits that exist only on another device or in the old cloud workspace.

1. Before updating, finish syncing on the earlier version. Check each device for unsent changes and files that stayed local. Stop editing on older installations. If different devices have unique changes, save a separate protected backup from each before choosing a complete copy.
2. Start on the device that has all your saved content. In **Settings → Workspace sync**, choose **Back up and update storage** if offered. Save the protected file outside the sync folder. Keep the passphrase separately. Confirm only when you have the backup and the original files. Let Kritado finish verifying the files.
3. If you are moving to an empty device, use **Settings → Backups and imports → Restore backup** to open the protected file. Check its preview and follow the replacement steps above. **Replacing the workspace removes local items missing from the backup.** You can skip restore if the complete workspace is already on this device.
4. Connect to the provider and confirm creation of a new workspace. The older cloud files stay in place for recovery. Earlier installations can still write to their own copy. Those changes will not appear here.
5. Wait for **Synced** on the first device. Update the others and join the new workspace on the same account. If asked to add items found only on another device, check the preview before continuing. This can bring back items you previously removed. Choose **Pause sync** if you need to investigate.

If the only complete copy is in the earlier cloud workspace, use a compatible earlier installation to retrieve it and save a protected backup first. Keep that installation separate. Do not point an older version at an upgraded database.

### Missing journal files during the update

1. Check the affected entries and their history. Cancel and try to recover the originals from another device or backup first. If a download is unfinished, complete it before continuing.
2. If the originals are unavailable, you can save a recovery copy with your writing, revisions and available files. It omits missing links and leaves your saved entries unchanged. **A recovery copy cannot authorize the storage update.**
3. **Removing unavailable links changes your saved entries and their history on this device.** During **Back up and update storage**, a separate prompt can offer to remove those links once downloads are complete. Cancel to leave your journal unchanged. Confirm only if you accept losing those links. The recovery copy cannot restore the missing files.
4. After removal, enter your passphrase again and save a new, complete protected backup. Only then confirm the storage update. Verify your files before connecting.

### Choose files and a provider

1. Update Kritado on every device. Save any open edits and back up each workspace separately before merging them.
2. On the first device, open **Settings → Workspace sync**. In **Files for a new workspace**, choose **Include supported attachments** or **UTF-8 text attachments only**. This setting applies to every device using the new workspace. For an existing workspace, check **Workspace files**.
3. Review the example alert. To keep task names off this device’s lock screen, turn on **Hide task titles in reminder notifications**. This local choice saves when you start connecting. Choose the provider both devices can use and follow its steps below.
4. Keep Kritado open and online. Choose **Sync now** and read the status. Check for a sync time and any file exclusions before continuing.
5. On the second device, connect to the same provider and account. Kritado merges work saved on that device with the cloud copy. Choose **Sync now** on each device. Check one recent task, a book’s chapter order and an attachment on both devices before you stop using the old one.

![Android layout preview before connecting to OneDrive, with attachment policy, sync timing and Sync is off](../screenshots/settings/sync.png)

**Include supported attachments** covers PNG, JPEG and WebP images, PDFs, WebM recordings and supported UTF-8 text files with matching extensions. **UTF-8 text attachments only** covers plain text, Markdown and CSV attachments. Photos, recordings and PDFs added to a text-only workspace stay on the originating device. Keep the originals and a separate backup.

### OneDrive

If OneDrive is available on your Windows PC, Android device, iPhone or iPad, choose **Connect OneDrive**. Review the warning, confirm and select your personal Microsoft account. Complete Microsoft sign-in and return to Kritado. Use **Cancel sign-in** if you chose the wrong account and the button is available.

### Google Drive

If Google Drive is available on your Windows PC or Android device, choose **Connect Google Drive**. Confirm the merge, select the intended Google account and allow access to Kritado’s private app-data folder. Android needs Google Play services.

If **Choose a Google Drive workspace** appears, check the cloud file counts. Choosing a workspace leaves the others intact. Choose **Pause sync** if you cannot identify the right copy.

### iCloud

To sync an iPhone or iPad with another supported Apple device, sign in to the same Apple Account on both devices. Choose **Connect iCloud**, review the merge and confirm. After a device restore, **Reconnect iCloud** resumes the original workspace with that account. Workspace sync uses the app’s private iCloud database. Saving a backup in Files or enabling iCloud Backup is a separate operation.

If your devices don’t support the same provider, use a protected backup for a one-time transfer. If an earlier connection is paused, follow the upgrade steps above.

### Set how often to sync

In **Workspace sync → Sync on this device**, changes take effect immediately. Automatic checks run while Kritado is open, visible and online.

The interval sets when Kritado checks for changes. A transfer in progress continues between checks. During a larger sync, **Workspace sync** shows the number of records and files processed in each direction. The file size shown is the approximate size of the originals. If two files share content, Kritado can reuse parts it has already sent.

- **Automatic · after changes and every 2–15 seconds** sends saved edits promptly. While active, Kritado checks for other changes every two seconds. It slows down to five seconds, then fifteen when idle. Incoming changes wait while you edit.
- **Every minute** and **Every 5 minutes** check for changes less often.
- **Only when I choose Sync now** turns off automatic sync. Choose **Sync now** before switching devices and again on the next device.

Offline changes stay on the device. Reopen Kritado online and choose **Sync now** after an interruption. If asked, finish editing or save a journal draft first. If Kritado shows a delay, wait until it ends before trying again. Free space on the device or in the cloud account if a transfer stalls. If a file stays local, check **Workspace files**, the file format and its extension.

You may see text before all its files arrive. Wait for **Synced** before relying on this device for a backup. If a transfer stops, keep the original files, check the connection and choose **Sync now**.

### Sync reusable checklists and reminders

If you check different steps of the same reusable checklist on two devices offline, both checks survive when you reconnect. Each device can also add a separate **Keep in mind** line. Sync before rewriting the steps, changing their order or removing lines. Competing changes to the layout are saved as a unit.

**A backup includes only the lines visible on that device.** If sync reports pending **Keep in mind** lines, the combined list exceeds its size limit. Copy any text you want to keep before shortening or removing items in the named list. Choose **Sync now**, check that the pending lines appear, then save a new backup.

### Resolve differences

**Warning. Resolving a conflict may overwrite edits on other devices.** If either copy has work you need, choose **Pause sync** first. Save a separate protected backup on each affected device. Choose **Sync paused · Review changes** above your workspace or **Sync now** in Workspace sync to return to the decision. The notice stays until sync succeeds or you disconnect.

1. In **Which edits should stay?**, check the total number of conflicts and deletions. The preview shows up to five conflicts, but your choice applies to all of them.
   Your choice only resolves conflicting copies. Items found on just one device or in the cloud still sync, including items in Trash.
2. Choose **Keep this device’s versions** to use the local copies, or **Use cloud versions** to use the remote copies. **Use cloud versions and deletions** also applies the listed cloud deletions to this device.
3. For **Choose a checklist**, expand **Version A** and **Version B** and compare step text and completion marks. **Keep A** uses the local checklist. **Keep B** uses the incoming checklist. The choice applies to that task’s steps on both devices and leaves other task details intact.
4. Sync each device again. Open an affected item and check the result before resuming edits.

If your sign-in expires, choose **Sign in again** when available and use the same account. If setup was interrupted, reopen Kritado and check the connection status before disconnecting. If prompted, choose **Finish disconnecting** to complete the cleanup on this device.

### Disconnect or switch accounts

**Warning. Pending changes may never reach the previous account.** Disconnecting keeps your local data and the cloud copy. On Windows and Android, it discards the queue of edits and deletions waiting to sync from this device.

1. Finish editing on each device. Choose **Sync now**, resolve outstanding issues and verify the result. Save a protected backup.
2. Open **Settings → Workspace sync → Disconnect this device**. Check the prompt and confirm. **Sync is off** indicates the device has stopped syncing.
3. On iPhone or iPad, pending changes can block disconnection. Sync them first. If you can’t sync and are willing to give up those pending transfers, choose **Save protected backup and reset connection**, finish saving the file and confirm the reset. Pending deletions will no longer reach the previous account.
4. To switch, connect to the new provider or account. Kritado will merge the data on this device with the new cloud workspace. Check for private or unrelated material before confirming.

### Clean up history or erase the cloud copy

On OneDrive and Google Drive, **Clean up sync history** checks for redundant changes and removes them. Read the result and run it again if prompted. Older cloud data may still include deleted records and files.

**Warning. Clearing the cloud workspace permanently deletes that copy and stops other devices from syncing with it.** Finish pending transfers, verify a protected backup outside that workspace and check the provider and account. Follow only the steps for the provider you intend to clear.

### Clear a Google Drive workspace

1. Disconnect all devices except the one you will use for removal. On that device, open **Settings → Workspace sync → Clear Google Drive workspace…**.
2. Complete the required protected backup. Check the account, confirm permanent removal and authorize the original account if asked.
3. Wait for Kritado to report that the workspace was cleared. Local records remain.
4. If interrupted, choose **Resume clearing Google Drive**. **Disconnect locally** pauses deletion and may leave files in Google Drive. Return to **Workspace sync → Finish previous Google Drive cleanup…**, confirm and sign in to the original account to finish.

### Remove a OneDrive or iCloud copy

1. Disconnect every device from the intended workspace first.
2. For **OneDrive**, remove only the intended Kritado app folder from that OneDrive account. Check the folder again before removing its copy from the recycle bin.
3. For **iCloud**, review Kritado’s storage in Apple’s iCloud settings. Verify the account and the data listed there before approving any removal.

## Export a readable copy

**Privacy warning. Anyone who receives these files can read them.** Check titles, notes, tags and attachments before sharing. Later edits won’t change the recipient’s copy.

- **Settings → Backups and imports → Export task CSV** saves Title, List, Notes, Planned, Due date, Due time, Reminder, Important, Tags and Completed. It excludes skipped tasks and Trash. Kritado adds an apostrophe before some values that a spreadsheet might treat as formulas.
- **Export tasks with notes → File format** offers **Plain text (.txt)** for a text editor or **Markdown (.md)** for headings and checklists. Choose **Save export**. The document includes saved tasks outside Trash, their notes, steps and attachment names. Use a workspace backup for the files themselves.
- For one task, open **More task actions → Export saved task**, choose the format and select **Save export**.

![File format picker for exporting task notes as plain text or Markdown](../screenshots/settings/format.png)

In **Journal → More journal options → Export journal**, set **From** and **Through**. Choose plain text, Markdown or **Web page (.html)**. Choose whether to **Include dated task notes**. HTML also offers **Embed attached photos**. Choose **Save export**. For book-only chapters, use the book’s own export.

To let another Kritado user work on a selection, choose **List actions → Share tasks → Editable copy** for a named list or Inbox. You can also share selected journal entries or chapters. Check the preview and recipient before sending. Use [Import editable list](tasks.md#give-someone-an-editable-list) for a list or **Journal → Books → Import book** for a shared entry, book or Markdown file.

## Import tasks from a file

Use the installed app with tasks enabled. If import tools are hidden, change **Settings → Home workspace** to **Tasks** or **Tasks + Journal**, then **Save settings**. Open **Settings → Backups and imports** and scroll to **Import tasks**.

### CSV or text

1. Save a UTF-8 text file with one title per line, or prepare a CSV with a **Title** or **Task** header. Keep the file under 2 MB with at most 2,000 tasks. A title can contain up to 500 characters and notes up to 40,000.
2. Choose **Import CSV or text** and select the file. **Review task import** shows the new tasks, duplicates and invalid rows.
3. Check the proposed dates and lists. Kritado selects all eligible rows, even on later pages. Choose **Clear selection** to start with none, then check the tasks you want. Use **Show more tasks** or **Select all** as needed.
4. Choose the button displaying the selected count, such as **Import 2 tasks**. Only new lists used by your selection are created. Verify the tasks and any reminders.

For a simple CSV, put `Title,List,Planned,Important` on the first line and `Buy herb pots,Home,2026-12-19,Yes` on the next. Use double quotes around a value containing a comma. For more fields, start with a file from **Export task CSV**.

- Use `YYYY-MM-DD` for **Planned** and **Due date**. **Due time** needs a due date and a 24-hour time such as `16:00`. A **Reminder** uses a local date and time such as `2026-12-19T15:30`.
- **Important** accepts `Yes`, `true` or `1`. Separate tags with commas inside a quoted field. For **Completed**, preserve the UTC timestamp from the export or leave it empty for an open task.
- Duplicate checks compare title, list, plan date, deadline, due time, reminder and notes. Kritado may still flag a duplicate if only tags, importance or completion status differ. CSV omits attachments, checklist steps and repeat rules.

### Calendar files

1. Export your calendar as an iCalendar `.ics` file. Keep the file under 2 MB and include no more than 2,000 entries.
2. Choose **Import calendar file**. You can also open **Calendar → Calendar actions → Import events** while tasks are visible.
3. In **Review calendar import**, inspect new, duplicate and skipped entries. Check local times, alerts and repeats. Duplicate event identifiers are skipped. Missing required fields, canceled events or changes to individual occurrences can prevent import.
4. Use **Clear selection**, **Show more events** or **Select all** to review the set. Choose the import button with the selected task count.

Imported events become independent tasks. Kritado can use an event’s start date as the planned date and an explicit due date as the deadline. It can import up to five supported alerts. Keep the original calendar because complex repeat rules, locations, attachments and other details may be missing. See [Calendar and planning](calendar.md) to preview an import or add a task to another calendar.

## Copy Microsoft To Do lists

[Preview a sample list in the demo](https://ashwinraghavendra.github.io/kritado/sample.html#import)

Open **Settings → Backups and imports → Microsoft To Do**. This is a one-time import. Kritado asks for permission to read your tasks separately from OneDrive sync.

- **Read from Microsoft** appears on supported Windows, Android and Apple installations. Choose your personal Microsoft account and review the read-only task permission. Continue if you intend to share those lists with Kritado. Return to the app for the preview.
- **Open To Do JSON** lets you choose a source snapshot saved by Kritado or a JSON export from MS To Do Alternative. Exports from MS To Do Alternative omit original identifiers, timestamps, reminders and repeats. Check for duplicates.
- In the browser, **Preview a sample import** opens the fictional Weekend plans list. No sign-in is involved.

![Review Microsoft To Do showing one selected list, two tasks, a checklist and source warnings](../screenshots/settings/review.png)

1. In **Review Microsoft To Do**, expand **Review tasks** under each list. Use **Show more tasks** to inspect longer lists. Check the counts of new, previously imported and flagged items.
2. Select only the lists you want to import. If Kritado flags a task as moved or possibly duplicated, choose **Import a separate copy** only if you want another copy.
3. For an account import, choose **Save readable source snapshot** to keep the original data for later offline imports. Store this JSON file privately.
4. Check the totals and choose **Import selected lists**. Inspect the resulting list in Kritado. Reimporting a recognized task preserves your local edits.

![Second sample import reporting two already imported tasks, zero new tasks and a disabled import button](../screenshots/settings/duplicate.png)

The import supports snapshots up to 32 MB, 2,000 lists and 30,000 tasks. It copies up to 200 checklist steps and 30 categories per task. Enabled reminders use the device’s local clock. Review warnings about ambiguous times, unsupported repeats or shortened text. Kritado skips files, source links, sharing permissions, list groups and My Day membership.

## Erase local data

**Warning. Clearing app storage permanently erases this device’s workspace, including unsynced work and drafts.** Copies in cloud storage, device backups, exported files and files you’ve shared may still exist elsewhere.

1. Save drafts and finish syncing any changes you want to keep on other devices. Save a protected backup outside the app’s storage and open its preview to verify it.
2. Disconnect this device from workspace sync. Check the device and account again.
3. On Android, clear Kritado’s app storage or uninstall it. On iPhone or iPad, delete the app. On Windows, quit Kritado fully and remove only the verified `%LOCALAPPDATA%\Kritado` workspace folder for the intended Windows account.
4. To start empty, open or reinstall Kritado and leave sync disconnected. Reconnecting to the old cloud workspace can bring its saved records back.
