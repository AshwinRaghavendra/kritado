# Data safety and release checks

[Practice files](guide/examples) · [Review the backup and restore screens](guide/data.md) · [Check the browser guide](guide/maintaining.md)

## Expected behavior

* Saving a draft preserves unrelated edits. If the same field changed elsewhere, the user decides what to keep. Restoring a previous version changes only the fields listed in the preview.
* Disconnected devices must reconcile existing records before uploading. A missing batch or unresolved choice must never appear as a completed sync. Permanent deletion removes the payload from current sync state without allowing stale edits to recreate it. Older backups and cloud history are separate copies.
* On two offline devices, check different steps of the same reusable list checklist and add separate **Keep in mind** lines. Both checks and both lines must survive either reconnect order, a fresh device reading cloud history in reverse, and backup and restore. Repeated labels are separate steps. Unchecking and resetting must survive replay. Keep each list's saved order, resolve incompatible checklist layouts as whole revisions, and never reapply stale checks or lines to a removed item. Existing list snapshots must remain readable. Keep edit clocks out of backups and visible list data.
* If combining **Keep in mind** lines would exceed 100 lines or the list's byte limit, keep excess lines pending in sync history. Show a correction, allow unrelated changes through and keep the visible list restorable. After making room and syncing again, all remaining lines must appear, including on a fresh device.
* A device that receives a text-only journal must be able to back up every revision it receives. Excluded files remain local. The record budget uses the same UTF-16 units across native hosts.
* When several devices set up Google Drive at once, they must select the same workspace if only one contains data or all are empty. If separate workspaces already contain data, preserve them and ask the user which to use. Treat a retried upload as successful only after verifying that its contents match. A reset is scoped to the confirmed account, generation and immutable file identities.
* Test the [move from an older workspace](guide/data.md#move-from-build-62-or-an-earlier-cloud-workspace) with synthetic records. Check every device for unsent changes and local files. On the complete device, cancel **Back up and update storage** and verify that records and the old connection survive. Retry, save a complete protected backup and confirm the local update. Verify that creating a separate cloud workspace requires its own decision. The old cloud files, marker and recovery key must remain untouched.
* Check both new markers, `kritado-sync-7` and `kritado-sync-text-7`. Wait for **Synced** before joining with another updated device. Compare list order and supported file bytes, including a file over 5 MiB. Media should stay local in a text-only workspace.
* Test missing journal links in an entry and its history. A recovery copy leaves saved entries unchanged and cannot authorize an update. When downloads are complete, test canceling the separate link removal prompt, then accepting it. Verify that only unavailable links are removed, writing and available files survive and a fresh complete protected backup is still required.
* Interrupted account setup must leave a visible recovery action. A failed sign-in must not replace a working credential. A pending remote deletion must never prevent local recovery or be reported as finished before it is verified.
* Widgets and notifications respect the selected scope after a change or restore. If the app closes before saving a draft to disk, it must be able to process the incoming share again.
* Calendar, reminders, search, books and bulk actions must agree with their corresponding detail views, including non-Latin text, daylight saving transitions and month boundaries.
* At phone width, open Calendar review, then choose **Tasks → Add task**. Check that Quick Add selects the default list. Repeat from a named list to verify that Kritado selects the open list instead.
* On a day with more than 50 open tasks and several finished tasks, choose the completed count from Month and Week. Check keyboard focus on a visible completed task in both **Tasks only** and **Tasks + Journal**. Going back should preserve the selected date.
* In **Edit my lists**, reorder lists and groups with both drag handles and arrows. Drop a list on a different group heading and back on **My lists**. Repeat with **Move to**. Verify that cancel discards the new order and saving preserves it after restart and sync, including pinned lists.

## Attachment checks

* Add a large photo or PDF, restart, edit only the journal text and sync. Confirm the original stays available offline and unchanged parts are reused. Check that previews load as they come into view. Try a large [shared screenshot](smart-capture.md) as well as one chosen in the app.
* Interrupt a large transfer and reconnect. Compare the restored bytes with the original. Check that a corrupt part or incomplete backup leaves the previous workspace intact. Try a device with little free space. Failed copies must stay retryable without silently dropping the original.
* Capture a local recovery point with attachments and export a protected backup. Verify **Recover one item** and full restore separately, including the saved file bytes. Confirm that taking a snapshot with no changes preserves earlier distinct copies.
* Interrupt the sender before all file parts arrive. An unrelated task or list edit should still arrive without an unusable attachment link. Pause the receiver after the last part and before the local save, then retry. Already verified parts should be reused.
* Cancel a large backup during preparation, then cancel a restore during preview. The saved workspace and the original backup must survive both cancellations. Replace the same item from a backup three times. Verify only one copy of the same attachment remains and files referenced by another entry still open.
* Run `node scripts/verify-file-parts.mjs` for the offline transfer checks. The 384 KiB frame size bounds work per part. Use gzip only if it reduces a frame’s size by at least 10%. Already compressed media can transfer unchanged. Both encodings must restore identical bytes.
* Run `node scripts/verify-drive-reliability.mjs` to check Drive uploads. Each window looks up part names together. A fresh upload must match its reserved ID, name, byte count and SHA-256 digest. If a checksum or size is missing, or a retry reports a conflict, read the uploaded data back to verify it. Verify every copy of an existing part, even if another device encrypted it differently. An incomplete listing or contradictory response must stop the upload.

## Regression checks for daily use

* Delay a save in a new task, task editor and linked journal update. Try typing, saving twice and going back. Force the first write to fail. The draft, selection and staged files should still be usable. Oversized pasted text must be rejected as a whole with a visible explanation. Include emoji and multiline Devanagari.
* Start Quick Add in a named list, Today and a historical calendar day. Compare direct save with expanding the editor and reopening a draft. The visible destination must match the saved record. Clear a recognized date and verify it stays cleared even when the title contains a time.
* Review an appointment with a local time range such as 09:30–11:00 or 1:00-2:00 PM. Verify the start time, reminder and calendar handoff. An explicit ISO offset must retain its instant. An ambiguous time range or an end time before the start should prompt a review.
* Undo a Today pick while editing a task. Check the label and pressed state as well as the saved task. Follow a linked update across local midnight. Today should advance, while a deliberately chosen calendar date stays put. Historical creation dates use the recorded local day when available.
* Change an entry date inside a book, advance a chapter and return to contents. Verify the reader stays in the same book even if the entry belongs to two.
* For a conflict after remote deletion, save the surviving draft as a new entry, including an original used only by an older revision. Verify its bytes after export and restore. If an original is missing, review the warning before proceeding. Interrupt a 24-file transfer, add an earlier-sorting file and edit an unrelated task. The task should arrive before retry and confirmed parts should be reused.
* Restore with a pending screenshot draft. Share another file during replacement. Both originals must still open after relaunch, with each new receipt consumed once. Import the same calendar file twice and check for duplicates.
* Deny alerts and save a reminder. The task must save and explain how to enable alerts. After granting access, move and clear an alarm while it is visible and while snoozed. Verify an old action cannot change the new occurrence. On Windows, complete tasks from two different alerts during startup and check both after restarting.

## How to check a change

Use disposable records and an empty workspace on the receiving device. Compare the full saved result after a reload, including unrelated fields, links and previous versions. After interrupting an operation, reload the saved state and try again. For a race condition, test both orders of events. Check the contents of a restored backup as well as the return status.

Run `npm test` for offline behavior, `npm run test:browser` for browser interactions, and `node scripts/check-media-library.mjs` for the larger synthetic media round trip. Use the unsigned build checks for native code. Provider simulators cannot verify sign-in, hardware behavior, operating-system delivery or real network latency.

For a focused rerun, pick the smallest check that covers the change.

| Scope | Command |
| --- | --- |
| Drive reset from Settings | `node --test --test-name-pattern="Drive reset" scripts/verify-connection.mjs` |
| Offline conflicts | `node --test scripts/verify-sync-conflicts.mjs` |
| Sync protocol, including lists, media and retention | `node --test "scripts/verify-sync-*.mjs"` |
| Calendar and search with a fresh demo | `npm run test:browser -- calendar search` |
| Same checks with an already current demo | `node scripts/test-browser.mjs calendar search` |

Browser suite names come from the part of the filename between `verify-` and `-browser.js`. Omit the names to run all suites.

Give independent scenarios their own names and data. Use `syncStore()` for native sync state and keep provider faults in the transport fixture. Use `seedWorkspace()` for page data and `browserBridge()` for native responses. Wait for an observable result or advance a controlled clock.

On Windows, run `node scripts/check-windows-workspace.mjs` for the native SQLite checks.

GitHub runs **Source checks** once per pull request update. The required `check` job scans Git history for secrets on every run. Documentation-only changes run the guide, example and repository checks without installing app dependencies. Changes to packaged help, app code, workflows or unrecognized files run the full suite, including Windows, the Android Play adapter, offline checks and browser tests.

Run the documentation checks locally with `node --test scripts/verify-guide-examples.mjs scripts/verify-documentation.mjs scripts/verify-source-tree.mjs`. A manual run of **Source checks** always selects the full suite. Running it on the default branch can populate shared dependency caches. GitHub Pages publishes separately after a merge.

Build and test iOS manually on a Mac at the same revision. Run `npm run build:ios -- --unsigned` to compile the simulator app and widget. On an iPhone, verify screenshot sharing, calendar handoff and [sync and restore](iphone-sync-and-restore.md). Record the Mac result separately from GitHub checks.
