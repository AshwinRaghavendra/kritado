# Check settings, journal books and local recovery on iOS

Use an iPhone simulator running iOS 17 or later on a Mac with Node.js 24 and Xcode. Boot a simulator with disposable data. Run these commands from the repository root.

```sh
npm test
npm run ios
```

`npm run ios` packages the current shared interface, builds the native iOS host and launches Kritado on the booted simulator. To select a specific booted simulator, pass its UDID with `npm run ios -- --device <UDID>`. To compile without launching, use `npm run build:ios`. To move a saved workspace onto another device, see [iPhone transfer and recovery](iphone-sync-and-restore.md).

## Verify Settings

1. Open **Settings → Appearance**. Check that Display mode, Font and Density each show a short explanation as soon as the page opens.
2. Open **Font** and read its explanation above the choices. Go back and check that your current font is still selected.
3. For the book checks, choose **Tasks + Journal** or **Journal** under **Home workspace** and save the change.

## Verify a recitation book

Use two fictional entries. A new installation has its own local workspace.

1. Create two journal entries on different dates. Give each a title and paste several paragraphs of text in the script you read, including verse breaks. Tap **Save**. Reopen each entry from its date and check the text and line breaks.
2. Open **Journal → Books**, create a book named **Nitya Stotra**, choose **Add entries**, select both entries and tap **Add to book**. Under **Reorder**, move the second entry above the first. Open it from the table of contents.
3. Add one of these entries to a second book. Edit a line from the first book and save. Check the new line in the second book and in the original dated entry. Check that **Version history** contains the previous text. Change another line, cancel the edit, and verify that the saved text survives.
4. Close and relaunch Kritado. Check the book order and each entry’s original date in Journal and Calendar. Choose **Manage entry → Remove from book** in the second book if it has just one entry. For multiple entries, choose **Reorder → Remove from book**. The entry should remain in the first book and in Journal.
5. With the entry still in the first book, move it to Trash from Journal. It should disappear from the table of contents. Restore it from Trash and check that it returns to its previous position.

## Check the rest of the workflow offline

1. In **Tasks + Journal**, create two lists. Open **Tasks**, choose **Edit** beside **My lists** and move a list into a new group. Drag the other list onto the group heading and save. Verify the order after relaunch. Try another move and choose **Cancel**. The saved order should remain.
2. In **Calendar → Month** and **Week**, tap two dates. The preview should follow the selection. Choose **Open day** with **Tasks + Journal** selected. Check that tasks appear above entries. Go back and confirm the same date is selected.
3. Insert a photo or PDF in the first chapter and save. In **Settings → Backups and imports**, save a protected backup to Files. Leave the original and its backup in place.
4. Preview the backup and choose **Recover one item**. Locate the chapter, check its text and filename, then choose **Keep both copies**. Verify both entries open with the correct file and the book still contains its original chapter once.
5. In a separate empty test workspace, follow [the full restore steps](iphone-sync-and-restore.md#preview-and-recover). Open the book offline and compare the order, verse breaks, file and saved versions. A simulator run covers local behavior only.
