# Check settings, journal books and local recovery on iOS

[Expected journal workflow](guide/journal.md) · [Example book](guide/examples/Herbs.md) · [Settings reference](guide/settings.md)

The phone screenshots show Kritado’s shared interface. Check iOS controls and system prompts on a simulator or test device.

On a Mac with Node.js 24 and Xcode, start an iPhone simulator running iOS 17 or later. Use only disposable data. Run these commands from the repository root.

```sh
npm test
npm run ios
```

`npm run ios` packages the current shared interface, builds the native iOS host and launches Kritado on the booted simulator. To select a specific booted simulator, pass its UDID with `npm run ios -- --device <UDID>`. To compile without launching, use `npm run build:ios`. To move a saved workspace onto another device, see [iPhone transfer and recovery](iphone-sync-and-restore.md).

## Verify Settings

1. Open **Settings → Appearance**. Check that Display mode, Font and Density each show a short explanation as soon as the page opens.
2. Open **Font** and read its explanation above the choices. Go back and check that your current font is still selected.
3. For the book checks, choose **Tasks + Journal** or **Journal** under **Home workspace** and save the change.

## Verify a recipe book

Use two fictional entries. A new installation has its own local workspace.

1. Create two journal entries on different dates. Give each a title and paste several paragraphs in a language you read. Keep the paragraph breaks. Tap **Save**. Reopen each entry from its date and check the text and line breaks.
2. Open **Journal → Books**, create a book named **Kitchen herbs**, choose **Add entries**, select both entries and tap **Add to book**. Under **Reorder**, move the second entry above the first and choose **Done**. Use **Search page titles** to find it. Open it, tap **Contents** and verify that the filter and your place in the list are preserved.
3. Add one of these entries to a second book. Open that same entry in the first book, edit one line and save. Check the new line in the second book and in the original dated entry. Check that **Version history** contains the previous text. Change another line, cancel the edit, and verify that the saved text survives.
4. Close and relaunch Kritado. Check the book order and each entry’s original date in Journal and Calendar. Choose **Manage entry → Remove from book** in the second book if it has just one entry. For multiple entries, choose **Reorder → Remove from book**. The entry should remain in the first book and in Journal.
5. With the entry still in the first book, move it to Trash from Journal. It should disappear from the table of contents. Restore it from Trash and check that it returns to its previous position.

## Verify Daily brief and book-only entries

Update every device before syncing book-only entries. Use fictional data for these checks.

1. In **Tasks + Journal**, give a task a deadline today and pick it for Today. Add a second task and complete it. Write a regular journal entry. Open **Today → Daily brief**. Check that the first task appears once in the summary and the second appears under **Completed**. Open the entry, then go back and verify that you return to the brief.
2. Add enough sample tasks for **Show more** to appear. Expand a group with **Show more**. Choose **Draft journal entry**, verify the expanded titles are present, edit the draft and discard it. The timeline should be unchanged. Repeat and choose **Save**. Reopen the saved text, then check **Calendar → Review** for that date.
3. Open a book and choose **Write entry**. Save a chapter with a distinctive title. Relaunch the app. The chapter should appear in the book and stay out of the timeline, Calendar, journal search, widgets and Daily brief.
4. Pin an ordinary journal entry to a widget. Also choose **Entry options → Pin to list**, select a list and tap **Pin entry**. Verify the pin opens the original. Add the entry to the book and choose **Entry options → Keep in books only**. Check that the list and refreshed widget both hide it. Try opening a stale widget shortcut.
5. Remove the chapter from its last book. Open it in **Books → Unfiled**. Choose **Entry options → Show in journal** and verify its original date and text. Check that a second book-only chapter retains its visibility after a full backup and restore.
6. In the **Journal** workspace, open **Daily brief** on the timeline and check for journal content only. In **Tasks**, check that the brief displays no journal content or writing actions.

## Check the rest of the workflow offline

1. In **Tasks + Journal**, create two lists. Open **Tasks**, choose **Edit** beside **My lists** and move a list into a new group. Drag the other list onto the group heading and save. Verify the order after relaunch. Try another move and choose **Cancel**. The saved order should remain.
2. In **Calendar → Month** and **Week**, tap two dates. The preview should follow the selection. Choose **Open day** with **Tasks + Journal** selected. Check that tasks appear above entries. Go back and confirm the same date is selected.
3. Insert a photo or PDF in the first chapter and save. In **Settings → Backups and imports**, save a protected backup to Files. Leave the original and its backup in place.
4. Preview the backup and choose **Recover one item**. Locate the chapter, check its text and filename, then choose **Keep both copies**. Verify that both entries open with the correct file and that the book still lists the original chapter exactly once.
5. In a separate empty test workspace, follow [the full restore steps](iphone-sync-and-restore.md#preview-and-recover). Open the book offline and compare the order, paragraph breaks, file and saved versions. A simulator run covers local behavior only.
