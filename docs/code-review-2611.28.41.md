# Reliability review for 2611.28.41

## Expected behavior

- An installed app opens the task workspace and accepts input using only its packaged assets.
- Journal autosave keeps each edit. Earlier versions preserve the text before an editing session after ten minutes of inactivity, before major deletions, and before an explicit restore. Frequent typing pauses should leave useful versions available.
- Cancelling a backup restore while journal writes finish leaves the workspace intact. Imported list IDs cannot shadow built-in lists.
- Reopening or undoing a repeating task removes its untouched successor only while no journal entry or subtask refers to it. Undo preserves independent edits made since the action.
- Committed sync changes become visible even when a later batch fails. Reconnecting can resume incomplete transfers.
- Platform callbacks resolve the operation that initiated them. Retrying a transient storage failure can reopen the database.
- Rotating Android preserves an open editor and its system picker. Restoring a backgrounded activity after process death must identify an already delivered share, while two intentional shares of the same content remain distinct.

## Findings and fixes

| Area | Finding | Change |
| --- | --- | --- |
| Packaged startup | Windows and Android blocked the packaged time-zone module. A successful OS launch could leave a blank workspace. | Both hosts serve root-level bundled JS modules through the existing restricted local origin. The native check waits for the rendered workspace and imports the time-zone data. |
| Restore | The confirmation handler read the selected backup again after awaiting pending journal saves. Closing or replacing the review could change that selection. | Capture the reviewed records and verify that the same sheet and selection are active immediately before the native transaction. Native tests also reject malformed replacement requests and verify that existing records survive. |
| Journal | Autosave rotated the six earlier versions on typing pauses and rebuilt an unused calendar-preview index on each change. | Keep the first prior body, then checkpoint after idle time, major replacements and explicit restores. Remove the unread preview cache and unused automatic placeholder state. |
| Tasks and imports | Undo could overwrite later edits. Reopening a repeat used a JSON string comparison that depended on key order and could delete a successor referenced by a journal or child. | Restore the fields changed by the action, check references before deleting successors, and use the recorded occurrence date. Normalize imported task details once and reject a list ID that collides with Deadlines. Remove the superseded capture parser. |
| OneDrive | One missing file could block unrelated batches. Edits already committed to SQLite could remain invisible after a later failure. Interrupted disconnect and a changed recovery key could leave the device in an ambiguous state. | Expose each committed batch, resume missing files, verify the workspace key before uploading and finish interrupted disconnects on restart. |
| Native integrations | Windows could replay a startup action and one broken incoming share could affect the rest. Android could copy the imported event instant to the next occurrence. iOS could retain a failed database open, misroute picker dismissal, or drop a reminder deferred by quiet hours. | Consume launch actions once, isolate damaged shares, clear source-event metadata for new occurrences, and fix the iOS retry, picker and reminder lifecycles. |

## Verification

- `npm test` runs six regression programs covering edit integrity, time zones, Microsoft To Do import, sync boundaries, compaction and the iOS cryptography bridge fixture.
- Packaged Windows workflows passed for task and list navigation, recurring-task reopen, guarded restore, planning in both modes, calendar import, sharing, templates, widget destinations, journal search and history, exports, and task concurrency. The recovery test exercises cancellation during the journal flush as well as a successful replacement.
- The Windows journal benchmark used 10,015 tasks and 1,095 entries. Load took 1.27 seconds and p95 save time was 6 ms on this test machine.
- The rebuilt browser sample passed in a disposable Chrome profile. The acceptance script exercised 5,475 historical completions, recurrence rollover, history search, nested tasks, deadline order, preference isolation and workspace reset.
- Two isolated Windows installations used native SQLite and a simulated OneDrive transport. In both reconnect orders an offline note edit and completion survived a lost upload acknowledgement. A third empty installation restored the original five-MiB attachment, journal history, links and templates. All three databases passed SQLite integrity checks with empty outgoing queues.
- Android emulator checks exercised startup, invalid restore requests, widgets and recurring tasks across daylight-saving transitions. The standard app was updated in place and its task workspace was verified through the accessibility tree.
- One share on the previous Android build produced two drafts after rotation and the system picker lost its callback. With the fix, rotation kept the editor, receipt and picker result. Two background process terminations followed by restoration from Recents kept the same receipt. Sending identical text again intentionally created a second, distinct draft. If Android terminates the entire app during a picker operation, reopen the picker from the saved draft.
- A shared Android MediaStore PNG retained the same attachment and draft ID across process death. Its saved bytes matched the source, and its temporary staging file was removed.
- All 12 iOS Swift files and the plists and entitlements were parsed. SQLite reminder-index and transaction checks passed, including an indexed query over 5,000 undated tasks. Xcode type checking, device picker behavior and notification delivery remain Mac/device checks. Live Microsoft sign-in and OneDrive transport were outside this run.
