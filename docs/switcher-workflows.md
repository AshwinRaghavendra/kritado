# Switching to Kritado

## Expected behavior

The browser trial uses the shipped workspace UI with an isolated in-memory store. Each visit starts with 5,475 completed daily occurrences, three current recurring tasks, nested project work and deadlines in several lists. Search, completion, list collapse, history cleanup, export and undo work on synthetic records. The trial never opens an installed workspace, signs in, schedules a notification or reads a user's files. Exiting or refreshing discards edits. Static hosting is optional.

Build with `npm run build:trial`. To try it locally, run `python -m http.server 41783 --bind 127.0.0.1 --directory .build/trial` and open [the local preview](http://127.0.0.1:41783/). The generated directory can be served as static assets over HTTPS. No site is published by the build. Any text or CSV the visitor explicitly downloads remains on their device.

The [browser acceptance script](../scripts/verify-trial-browser.js) exercises historical note search, completion and generation of the next repeat, true list collapse, and a reset on exit. The test checks that cloud, file and notification calls are unavailable, and verifies that a browser preference on the origin survives unchanged.

- **All tasks** shows open tasks across every list and Inbox. The earliest due date comes first, then the time on that date. All-day tasks precede timed tasks on the same day. Undated tasks come last. Marking a task important never moves it ahead of an earlier deadline. Sharing and bulk selection use the same order.
- In Inbox and named lists, a child of an open task in the same list appears under its parent. Collapsing a parent hides its descendants. A child with an unavailable parent stays reachable. Search and date views can still surface a child independently.
- From Completed, choose a list, a repeat series and an age to preview old completed occurrences. Export the selection or move it to Trash. Cleanup preserves the current occurrence, reminders, linked journal entries and attachment records. Trash retains the stored occurrence for recovery. Restore returns it to Completed.
- A Today checklist widget can include or hide tasks overdue before today. Other widgets and the app's Today screen keep their own settings.
- A journal widget can display dates and titles for a chosen tag, including matching future entries. Choosing a tag requires an explicit preview and approval on that device. Removing the tag permission clears the widget.
- Microsoft To Do import reads selected lists using separate read-only consent or a local export. Preview omissions before writing. Repeating an import preserves local edits.
- Personal OneDrive sync uses the same encrypted workspace and merge rules on Windows, Android and iOS Debug. The current iOS Release build uses backup transfer. Cross-device acceptance requires edits from two actual installations. [Mac verification checklist](ios-verification.md)
- Household collaboration and assignments are deferred by the maintainer. Sharing a list snapshot and syncing one's personal workspace remain available.

## Comparison site checked November 28, 2026

The directory listed 26 apps, with filters for shared lists, My Day, free access, desktop Windows, Linux and web. Its editorial cards highlighted Todoist for fast input, TickTick for daily planning and focus, Bear for tagged notes, and Zenkit for shared lists and assignments. Its rankings are editorial judgments and its prices are expressly approximate. [Alternatives directory](https://mstodoalternative.com/)

I tried the site's built-in sample through its structured JSON export. The preview reported 3 lists, 18 tasks and 9 subtasks, offered list selection, and showed dates, stars and notes. The download screen identified attachments, reminders, recurrence, My Day and sharing invitations as fields needing manual attention. A file imported from that tool can only reproduce what the exporter kept. This makes a loss preview and a read-only Graph import more valuable than a general claim of Microsoft To Do compatibility. [Exporter](https://mstodoalternative.com/tool) · [Original user discussion](https://www.reddit.com/r/microsofttodo/comments/1y3vutv/i_hate_testing_task_list_apps/)

## Verification in 2611.28.40

| Workflow | Result |
|---|---|
| Microsoft migration | The directory's actual sample JSON imported with 3 lists, 18 tasks, all 9 checklist items and both completions. Windows passed cancellation, list selection, SQLite persistence and repeat import. On Android the system document picker supplied the sample offline. Cancellation wrote nothing, confirmation copied 18 tasks, reimport skipped all 18 and every pre-existing record kept its original value. Graph paging, consent scopes and time zones used fixtures. No real Microsoft task account was used. |
| Large repeat history | A native Windows WebView2 test seeded 5,475 completed occurrences across three series. The app moved 1,825 to Trash and undid that operation, then moved all 5,475 to Trash in 3.42 seconds. After restart, restoring an occurrence returned it to Completed. All three current occurrences remained active. Completing one generated its next occurrence in 144 ms. |
| Read performance | On the same machine, warm reload with the large fixture took 4.55 seconds before the Windows read change and 2.79 seconds afterward. Three native workspace loads took 0.91, 1.07 and 0.86 seconds. Finding a note in completed history took 137 ms including debounce. These are local measurements with synthetic notes, local SQLite and sync disabled. |
| Offline cleanup | Two separate Windows installations exercised the shared sync engine with a local Graph fixture. Across both reconnect orders, an offline note edit survived moving 240 completed repeats to Trash, a lost upload acknowledgement, retry and restore. Journal links, file contents, the completion timestamp and the active successor remained intact. [Sync verification](onedrive-sync.md) |
| Daily navigation | The Windows UI showed one child only after expanding its parent, showed its child on a second expansion, and hid both on collapse. The All tasks view placed the earlier Inbox deadline and the timed task before the later important task. |
| Widgets | Windows native WebView and the Android emulator verified opt-in, newly tagged entries, retagging, trash, opening the filtered journal and revocation. Overdue filtering passed on both, including an overdue task explicitly picked for Today. |
| Recovery points | Windows restored a changed workspace with its journal and attachment bytes. Windows and Android verified three-version retention, read-back, preservation on failed writes and confirmed erasure. Capture runs while Kritado is open or when it next opens. For recovery after losing a device, save a separate portable backup. [Recovery guide](journal-and-data-guide.md) |
| iPhone | Debug cloud routes, SQLite transactions and wire-format fixtures are implemented. Xcode compilation, WidgetKit rendering, interactive sign-in and the offline Windows–iPhone reconciliation test need the Mac. [Mac checklist](ios-verification.md) |

The browser trial uses disposable data. Production Linux/browser clients and other personal cloud sync providers remain separate platform work. Store pricing, the source license and publication remain maintainer decisions.
