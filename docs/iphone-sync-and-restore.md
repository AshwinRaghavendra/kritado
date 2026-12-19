# Move or restore an iPhone workspace

[Illustrated recovery workflow](guide/data.md#preview-and-restore) · [Compare sync options](guide/data.md#sync-across-devices)

The backup guide shows the shared controls in an Android layout. The file picker and account prompts on iPhone come from iOS.

Choose the method that matches what you want to keep.

| Goal | Method |
| --- | --- |
| Keep working on two devices | Connect both to the same workspace in **Settings → Workspace sync**. |
| Move your saved library once or keep a copy from a particular date | Export a **protected backup**. You can open it offline. |
| Get back a single task or entry | Choose **Recover one item** from a backup or a local recovery point. |
| Send a book to someone | [Share an editable copy](journal-books.md#give-someone-an-editable-copy) with just the chapters and details you select. |

## Keep devices in sync

1. Update Kritado on **every device** using the workspace. Save open edits. Back up any existing work you want to preserve before combining two libraries.
2. In **Settings → Workspace sync**, use **Connect OneDrive** with the same personal Microsoft account for iPhone, iPad, Windows and Android. For Apple devices only, you can use **Connect iCloud** with the same Apple Account. Availability depends on the installed build. Google Drive is available on supported Windows and Android builds.
3. When creating a workspace, choose **Include supported attachments** to sync photos, recordings and PDFs. **UTF-8 text attachments only** keeps other files on their original device. This choice applies to all devices using that workspace.
4. On the first device, choose **Sync now** and check the result. Connect the second device to the same provider and account. Its existing work merges with synced work. Check a recent task, a book’s reading order and an attachment before retiring the first device.

Keep the app open and online for transfers. After an interruption, reopen it and choose **Sync now**. If an older workspace pauses after you rearrange lists or attach a large file, update each installation before confirming the prompt. Cancel keeps those changes local for now.

Your cloud account holds the encrypted workspace and its recovery key. Protect access to that account. Deletions sync too. A separate protected backup preserves a point in time.

## Save a portable backup

1. Save the drafts you want to include. A Kritado backup includes saved tasks, lists, journal entries, books and attachment contents. If some files stay local, make the backup on the device that has them.
2. Open **Settings → Backups and imports → Save protected backup**. Enter and confirm a passphrase of at least 12 characters. Keep it somewhere safe. Kritado cannot recover a lost backup passphrase.
3. Save the `.kritado` file in Files somewhere you can reach without the original phone. Leave room on the receiving device for the backup and the restored files.

## Preview and recover

On the receiving device, update Kritado and open **Settings → Backups and imports → Restore backup**. Select the file and enter its passphrase. Check the counts in the preview. For a snapshot already on this device, open **Recovery points** and select the saved date instead.

**Recover one item** lets you search by title, text, tag or date. Preview the match and its attachments. If that item already exists, **Keep both copies** is the default. Replacing just that item leaves unrelated records in place.

**Warning — Replace entire workspace removes saved records that are absent from the backup.**

1. Review editor drafts. Save what you need. New captures and incoming shares stay on the receiving device.
2. Finish syncing pending edits, save a separate protected backup of the current workspace and disconnect this device from sync.
3. In the restore preview, expand **Replace entire workspace**. Check the file and counts again before choosing **Replace workspace**.
4. Reopen a task with notes, a book and a file while offline. When reconnecting to a cloud workspace, review any conflicts before deciding which changes to keep.

## Restoring a whole phone

An iPhone device backup can also include Kritado. Open the updated app once before the next device backup. Check whether Kritado is included in your backup settings. Local recovery points stay on the original device. [Apple’s device backup instructions](https://support.apple.com/en-us/108796)
