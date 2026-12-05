# Test Settings and Journal Books on iOS

On a Mac with Node.js 24 and Xcode, boot an iPhone simulator running iOS 17 or later. From the repository root, run:

```sh
npm test
npm run ios
```

`npm run ios` packages the current shared interface, builds the native iOS host and launches Kritado on the booted simulator. To select a specific booted simulator, pass its UDID with `npm run ios -- --device <UDID>`. To compile without launching, use `npm run build:ios`. For a signed Release build on a physical iPhone, follow the [OneDrive sync and restore checks](iphone-sync-and-restore.md).

## Verify Settings

1. Open **Settings → Appearance**. Check that Display mode, Font and Density each show a short explanation as soon as the page opens.
2. Open **Font** and read its explanation above the choices. Go back and check that your current font is still selected.
3. For the book checks, choose **Tasks + Journal** or **Journal** under **Home workspace** and save the change.

## Verify a recitation book

Use two original entries in a local test workspace. The Android emulator’s example is local to that installation.

1. Create two journal entries on different dates. Give each a title and paste several paragraphs of text in the script you read, including verse breaks. Tap **Save**. Reopen each entry from its date and check the text and line breaks.
2. Open **Journal → Books**, create a book named **Nitya Stotra**, choose **Add entries**, select both entries and tap **Add to book**. Under **Reorder**, move the second entry above the first. Open it from the table of contents.
3. Add one of these entries to a second book. Edit a line from the first book and save. Check the new line in the second book and in the original dated entry. Check that **Version history** contains the previous text. Change another line, cancel the edit, and verify that the saved text survives.
4. Close and relaunch Kritado. Check the book order and each entry’s original date in Journal and Calendar. Choose **Reorder → Remove from book** in the second book. The entry should remain in the first book and in Journal.
5. With the entry still in the first book, move it to Trash from Journal. It should disappear from the table of contents. Restore it from Trash and check that it returns to its previous position.
