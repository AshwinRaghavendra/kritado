# Storage, sync, and calendar design

The sections on provider selection and future performance gates record the original design. Windows and Android now use personal OneDrive for workspace sync. All three hosts implement calendar file handoffs. Current behavior and verification are in [OneDrive sync](onedrive-sync.md) and [sharing and calendar handoffs](sharing-integrations.md).

## Local storage and optional cloud sync

Each installed app keeps its own SQLite database in private app storage. A user can create, edit, complete, search, and schedule local reminders without signing in. The app supports export, restore, and manual device transfer from user-restorable backups. A user can opt into automatic sync using available space in a storage account they already have. Using the core app and enabling file-backed sync should require no paid storage plan from us. Provider quotas still apply.

Use the SQLite Online Backup API to make a consistent database copy for backup and restore. A live database can have committed data in its write-ahead log. A single database snapshot also cannot reconcile independent edits from two devices. For example, if a phone completes “Buy milk” offline and a PC adds “Pay rent” offline, the merged workspace needs both changes. [SQLite backup API](https://sqlite.org/backup.html), [SQLite write-ahead logging](https://sqlite.org/wal.html#the_wal_file)

Each workspace uses one sync provider and account at a time. Each device connects to that same workspace. A user can select cloud storage separately from the calendar they use. Provider changes should be explicit, with a verified export or transfer path and preservation of pending edits.

| Candidate | Where it could fit | What to verify |
|---|---|---|
| Google Drive | Mixed-platform workspaces. The application data folder and change feed are candidates for private personal sync. Google advertises up to 15 GB at no charge, shared across Drive, Gmail, and Photos. | Authorization on the launch devices, recovery and export from a hidden app folder, file creation and retry semantics, quota, and API request costs at scale. |
| OneDrive | Mixed-platform workspaces. The app folder scope limits access to the app’s own files. | Personal-account authorization, incremental listing, file creation and retry semantics, and behavior with both launch clients. |
| iCloud / CloudKit | Apple-only workspaces. Apple provides 5 GB of free iCloud storage. Private CloudKit records use the user’s storage quota. | Apple client integration, change tracking, quota handling, and whether the target device mix warrants an Apple-specific adapter. |

Provider references. [Google Drive app data](https://developers.google.com/workspace/drive/api/guides/appdata), [Google Drive changes](https://developers.google.com/workspace/drive/api/guides/manage-changes), [Google storage](https://support.google.com/googleone/answer/9004014?hl=en), [Drive API limits](https://developers.google.com/workspace/drive/api/guides/limits), [OneDrive app folders](https://learn.microsoft.com/en-us/graph/onedrive-sharepoint-appfolder), [iCloud storage](https://support.apple.com/guide/iphone/use-icloud-iphde0f868fd/ios), [CloudKit private database](https://developer.apple.com/documentation/cloudkit/ckcontainer/privateclouddatabase)

## Sync protocol

Joplin’s separation between reconciliation and the storage provider is the reference. The app owns task rules and uses the provider for transferring data. Super Productivity is a precedent for exchanging operations. Joplin documents a slow first sync for some large imports and interrupted mobile sync when the app leaves the foreground. Its server-specific delta API illustrates how cursors can reduce repeated scans. On user-provided storage, evaluate each provider’s equivalent capability. [Joplin sync design](https://joplinapp.org/help/dev/spec/sync/), [Joplin server delta sync](https://joplinapp.org/help/dev/spec/server_delta_sync/), [Joplin FAQ](https://joplinapp.org/help/faq/), [Super Productivity sync](https://github.com/super-productivity/super-productivity/blob/master/docs/wiki/3.08-Sync-Integration-Comparison.md)

1. **Commit locally.** Persist a task change and its outbound operation in a single SQLite transaction. The edit survives app exit before upload. Keep pending operations across restarts.
2. **Publish immutable batches.** Combine nearby edits into compressed, versioned batches with stable IDs. Each installation owns its own sequence, for example `changes/<installation-id>/000042.json`. Retry the original batch so an ambiguous upload cannot create duplicate changes. A restored installation needs a new writer ID before publishing its own batches.
3. **Fetch incrementally.** Store a provider cursor when available and use it to discover changed batches. Track applied batches locally and retry missing or incomplete downloads. Advance stored progress only when the associated work is safely recorded. Verify behavior when a cursor expires or the provider lists batches out of order.
4. **Apply consistently.** Identify tasks by stable IDs and identify changed fields and their base revisions. Apply verified batches in SQLite transactions with deduplication. Use the same merge rules on all devices regardless of delivery order. File modification timestamps play no part in deciding which edit wins.
5. **Bootstrap from a snapshot.** Include compressed snapshots in the first sync release. A snapshot records which batches it covers, along with the task state and sync metadata needed to merge later changes. A new device starts from a valid snapshot and fetches subsequent batches. A returning device preserves its unpublished changes while loading or reconciling with a newer snapshot. Before pruning old batches, verify that this recovery path works and that required deletion and conflict metadata survives. Preserve separate user-restorable backups.

Run foreground sync on app open or resume, shortly after edits, and on demand. Mobile background refresh is best effort and must resume after suspension or process exit. Show **Saved on this device**, **Sync pending**, **Synced**, and actionable errors. A quota or authorization failure leaves the local database and pending edits intact. Keep attachments separate from task data so a large file cannot delay text sync. Attachment transfer can be on demand or opt-in. [Apple background scheduling](https://developer.apple.com/documentation/backgroundtasks/choosing-background-strategies-for-your-app)

## Merge and recovery behavior

| Scenario | Proposed result |
|---|---|
| Devices edit different tasks or different fields of one task | Preserve both edits. |
| Devices concurrently write different values to the same field | Select the same default on every device and preserve the alternate value for recovery. The exact tie-break and recovery UI are open. |
| One device deletes a task while another edits it | Keep the task in Trash with the edit recoverable. Sync an explicit deletion marker so a stale device cannot restore it by replaying an old edit. |
| Two devices complete the same recurring occurrence | Record one completion and create at most one next occurrence. Give occurrences a stable identity based on the series and occurrence. Resolve the schedule deterministically when completion times differ. |
| Upload is retried or a batch is received twice | The operation takes effect once. |
| A device goes offline, a quota is exhausted, or authorization expires | Local work continues and pending operations remain available for retry. |
| A cloud file or the sync folder is missing | Treat the missing data as a sync or recovery problem. Task deletion requires an explicit delete operation. |

## Calendar integration

Start with **Add to Calendar** on mobile. The user selects a time and calendar and confirms in the system editor. iOS supports event creation through EventKitUI, and Android supports opening a calendar app with an insert intent. Starting with system editors avoids requesting broad calendar access for event creation. The user can use a calendar already configured on the phone while leaving task sync off or choosing a different sync provider. [Apple EventKit](https://developer.apple.com/documentation/EventKit/accessing-calendar-using-eventkit-and-eventkitui), [Android Calendar Provider](https://developer.android.com/identity/providers/calendar-provider)

A due date records when work must be finished. A calendar block records when the user plans to work on it. Keep those values separate. The user-reviewed Add to Calendar handoff belongs to Phase 1. Reading calendars for an optional busy-time overlay, managing linked event updates and two-way sync are separate Phase 3 decisions. See the [product design principle](product-and-governance-plan.md#design-principle-use-the-device-people-already-have).

## Performance and correctness gates

These are proposed acceptance targets. Benchmark the first phone and desktop pair with one provider before expanding provider or platform support. Use representative hardware, a controlled network, and a dataset with active tasks, completed history, and recurrence.

| Benchmark | Target |
|---|---|
| Save an edit offline or while sync is running | p95 under 100 ms from action to durable local save on a representative midrange phone. |
| Pull a change already uploaded by another device | p95 under 5 seconds from app resume or manual refresh on a healthy connection. |
| Set up a new device with 10,000 tasks, including completed history | Under 30 seconds from connecting an already authorized account to searchable tasks on a 10 Mbps connection. Exclude attachments. |
| Check for changes when nothing changed | One incremental query in the normal case, with zero task downloads and no full folder scan. |
| Interrupt sync, retry uploads, and reconnect after competing offline edits | Identical final task state across devices, with zero silently lost edits, duplicate tasks, or resurrected deletions. |

Measure requests, bytes transferred, and storage growth alongside elapsed time. Benchmark initial setup, ordinary incremental sync, and recovery from a long offline backlog. Exercise both reconnection orders, duplicate and out-of-order delivery, quota exhaustion, expired cursors, and interruption during upload and local application. Include snapshot recovery with unpublished edits and confirm that foreground input and search stay responsive during catch-up.

Before implementing Phase 2, settle the first sync device pair, provider, conflict tie-breaks, snapshot and retention rules, provider switch and recovery flows, and the treatment of recurring tasks completed concurrently. Verify the implementation against those agreed behaviors.
## Capture time and calendar dates

New tasks and journal entries record a creation instant in UTC milliseconds, the capture device’s time zone identifier when available, and its signed UTC offset in minutes at that instant. Journal day is the date chosen by the writer. Backdating an entry or editing it on a second device preserves its original capture time. Calendar day, Timeline, search, the entry editor and journal exports use the recorded time. Older records with only an instant display in device-local time and export in UTC. Never assign the restoring device’s zone to an older record.

Task plans, deadlines and recurring reminders use local civil dates and times. A date-only task remains date-only. When an imported calendar event supplies a UTC or named-zone start, retain that original instant for an unchanged calendar handoff, including during travel and repeated daylight-saving hours. Explicit rescheduling uses the edited date and time. Calendar file semantics follow [RFC 5545](https://www.rfc-editor.org/rfc/rfc5545#section-3.3.5).

Run `node scripts/verify-record-time.mjs` to check original capture time, legacy backup recovery and time-zone transitions. The native `--calendar-intake-time` suite imports one selected event from 52 and reopens it on a device whose time zone has changed, including after an unrelated task edit.
