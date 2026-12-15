# Data safety and release checks

## Expected behavior

* Saving a draft preserves unrelated edits. If the same field changed elsewhere, the user decides what to keep. A history restore changes only the advertised fields.
* Disconnected devices must reconcile existing records before uploading. A missing batch or unresolved choice must never appear as a completed sync. Permanent deletion removes the payload from current sync state without allowing stale edits to recreate it. Older backups and cloud history are separate copies.
* A device that receives a text-only journal must be able to back up every revision it receives. Excluded files remain local. The record budget uses the same UTF-16 units across native hosts.
* Concurrent Drive setup must converge when there is one populated workspace or only empty workspaces. If independent populated workspaces exist, keep both and require an explicit choice. Only verified, identical content can satisfy a retried upload. A reset is scoped to the confirmed account, generation and immutable file identities.
* New cloud workspaces use format 5 and require updated clients. Test mixed-version workspaces before approving an upgrade. Older standard (2) and text-only (text-1) workspaces must send small originals in the original encoding. For a file over 5 MiB, pause those uploads until the user confirms all clients are updated. Format 4 already supports the newer file encoding. In all older workspaces, hold changes to custom list order for the same confirmation. Cancel must preserve local edits. After updating all devices, use **Sync now**, confirm and verify the pending changes arrive without replacing the workspace marker or recovery key.
* Interrupted account setup must leave a visible recovery action. A failed sign-in must not replace a working credential. A pending remote deletion must never prevent local recovery or be reported as finished before it is verified.
* Widgets and notifications respect the selected scope after a change or restore. Share receipts remain retryable until a durable draft exists.
* Calendar, reminders, search, books and bulk actions must agree with their corresponding detail views, including non-Latin text, daylight transitions and month boundaries.
* At phone width, open Calendar review, then Tasks and Add task. Verify the default list for Quick Add. Open a named list and repeat to check its destination takes priority.
* On a day with more than 50 open tasks and several finished tasks, choose the completed count from Month and Week. Check keyboard focus on a visible completed task in both **Tasks only** and **Tasks + Journal**. Going back should preserve the selected date.
* In **Edit my lists**, reorder lists and groups with both drag handles and arrows. Drop a list on a different group heading and back on **My lists**. Repeat with **Move to**. Verify that cancel discards the new order and saving preserves it after restart and sync, including pinned lists.

## Attachment checks

* Add a large photo or PDF, restart, edit only the journal text and sync. Confirm the original stays available offline and unchanged parts are reused. Check that previews load as they come into view. Try a large [shared screenshot](smart-capture.md) as well as one chosen in the app.
* Interrupt a large transfer and reconnect. Compare the restored bytes with the original. Check that a corrupt part or incomplete backup leaves the previous workspace intact. Try a device with little free space. Failed copies must stay retryable without silently dropping the original.
* Capture a local recovery point with attachments and export a protected backup. Verify **Recover one item** and full restore separately, including the saved file bytes. Confirm that an unchanged snapshot does not evict an earlier distinct copy.
* Interrupt the sender before all file parts arrive. An unrelated task or list edit should still arrive without an unusable attachment link. Pause the receiver after the last part and before the local save, then retry. Already verified parts should be reused.
* Cancel a large backup during preparation, then cancel a restore during preview. The saved workspace and the original backup must survive both cancellations. Replace the same item from a backup three times. Verify only one copy of the same attachment remains and files referenced by another entry still open.
* Run `node scripts/verify-file-parts.mjs` for the offline transfer checks. The 384 KiB frame size bounds work per part. Gzip is used only when a frame saves at least 10%. Already compressed media can take the raw path. Both encodings must restore identical bytes.
* Run `node scripts/verify-drive-reliability.mjs` to check Drive uploads. Each window looks up part names together. A fresh upload must match its reserved ID, name, byte count and SHA-256 digest. Missing checksums or sizes and retry conflicts require readback. Verify every copy of an existing part, even if another device encrypted it differently. An incomplete listing or contradictory response must stop the upload.

## How to check a change

Use disposable records and a fresh receiver. Compare the full saved result after a reload, including unrelated fields, links and previous versions. Repeat interrupted operations from persisted state. Try both orderings for a race. Check the contents of a restored backup as well as the return status.

Run `npm test` for offline behavior, `npm run test:browser` for browser interactions, and `node scripts/check-media-library.mjs` for the larger synthetic media round trip. Use the unsigned build checks for native code. Provider simulators cannot verify sign-in, hardware behavior, operating-system delivery or real network latency.

On Windows, run `node scripts/check-windows-workspace.mjs` for the native SQLite checks. Source checks on GitHub build Windows and the Android Play adapter and run the offline and browser suites.

Build and test iOS manually on a Mac at the same revision. Run `npm run build:ios -- --unsigned` to compile the simulator app and widget. On an iPhone, verify screenshot sharing, calendar handoff and [sync and restore](iphone-sync-and-restore.md). Record the Mac result separately from GitHub checks.
