# What Kritado Journal can learn from Google Keep

## One entry worth keeping in sight

Keep offers three Android widgets. Quick capture starts a note. Single note displays one chosen note and opens Keep for text edits. Note collection displays a set selected by the user, such as notes with a particular label. For Kritado, think of a caregiver who wants today's instructions on the Home Screen, or someone who wants a meeting agenda visible on the desktop while on a call. Each needs the same entry they wrote in Journal. [Google Keep widget guide](https://support.google.com/keep/answer/13302793?hl=en)

Kritado already has Write entry widgets and journal favorites and tags. A favorite helps you find an entry inside the app. Showing its text to anyone who can see a device is a separate decision. Keep also distinguishes pinning inside the app from installing a Home Screen widget. [Organizing notes in Keep](https://support.google.com/keep/answer/6191044?co=GENIE.Platform%3DAndroid&hl=en)

### Expected behavior

- Choose a saved journal entry, including a saved note. Confirm that its title and an excerpt may appear on the device's Home Screen or desktop. An empty widget invites selection. Choosing a favorite never installs a widget.
- Identify the entry by its stable journal ID. Opening the widget takes the reader to that entry even after a date change, a cold app launch or a change to the home workspace.
- Two pins can point to different entries. An edit or incoming sync refreshes the affected preview. An unavailable or trashed entry stops displaying its writing. Removing the pin preserves the journal entry.
- Keep the device-specific selection local. Display plain text. Keep attachments, earlier versions, and unrelated entries out of the widget. The operating system or launcher controls placement and refresh timing.

## Finding something you remember seeing

Keep can narrow notes by content such as images, recordings and URLs. A reader looking for “the entry with a voice memo from last month” may remember the medium and approximate date, but none of the words. Kritado's Find entries should combine a content filter with the existing text and date fields before limiting results. File metadata and recognized HTTPS links are sufficient for this interaction. [Searching in Keep](https://support.google.com/keep/answer/2888263?hl=en)

## A journal collection for a trip or project

Choose **Journal → More → Tag widget**, select a journal tag, review the preview and choose **Allow this tag**. Windows opens a desktop note. Android offers **Add widget to Home Screen**. On iOS, add **Journal tag** from Kritado’s widget gallery. **Remove access** clears the collection on this device.

| Keep interaction | How it fits Kritado |
|---|---|
| Quick capture from the launcher | Keep the existing Write journal shortcut for capturing a thought immediately. Sticky note handles returning to something already written. [Keep widgets](https://support.google.com/keep/answer/13302793?hl=en) |
| Check items directly from a widget | Use the existing task checklist widget for completing work. In a meeting entry, select an action item and use **Entry tools → Create task**. A future multi-select action could turn several lines into linked tasks in one pass. [Keep widgets](https://support.google.com/keep/answer/13302793?hl=en) |
| Colors, labels and pinned notes | A travel tag or a favorite already gives an entry a place to return to. Per-note colors would add another decision when writing. A tag-based collection widget addresses a concrete need first. [Keep organization](https://support.google.com/keep/answer/6191044?co=GENIE.Platform%3DAndroid&hl=en) |

## Verified in 2611.28.39

- **Windows.** Two native desktop notes opened their respective entries and refreshed after local and simulated sync commits. The notes survived an app restart. Closing a note unpinned it. Trash, purge and workspace replacement revoked the pin, including replacement with matching IDs. Reminder-only launches kept the notes hidden.
- **Android.** On a Pixel Launcher emulator, the widget picker and the entry’s pin command each bound a separate widget. Tapping from a cold launch opened the selected entry. Editing refreshed the preview. Trashing, purging and replacing the workspace cleared the selection, including when the same ID later returned. Launcher resize gestures and physical phones still need device testing.
- **Shared search.** Windows and Android passed combined text, content-type and date checks in the installed interface. The regression check is `node scripts/verify.mjs <windows|android> --journal-sticky` against an isolated debug build.
- **iOS.** Checked project membership, entitlements and SQLite preview selection, rollback and revocation. Verify the signed build, WidgetKit refresh timing and lock/unlock on Apple hardware using the [Mac checklist](../ios-verification.md).

### Journal tag widget acceptance criteria

Journal → More → Tag widget previews one selected tag and asks for permission to display current and future matching entries on this device. All instances of this widget on the device follow that selection. Switching tags replaces the earlier grant. Removing access clears the preview, including on an empty collection. Replacing the workspace clears permission.

Show up to three active matching entries ordered by journal day, creation time and ID descending. Each line contains the day and a short title. An untitled entry shows its day. Bodies, attachments, locations and unrelated tags stay private. Edits, incoming sync, retagging and trash update the list. Opening the widget opens the selected tag in Journal. An unconfigured widget opens its setup screen. Grants and preview metadata stay outside workspace export and sync.

The isolated Windows host and Android emulator passed the consent, filtering, future-entry, trash and revocation regression with `node scripts/verify.mjs <windows|android> --journal-tag`. WidgetKit refresh and physical launcher behavior still need device testing.
