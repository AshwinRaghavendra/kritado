# Security and quality audit · November 21, 2026

Scope covers the shared task and journal UI, workspace export and restore, Android intents and storage, Windows WebView and storage, and artifact packaging. Verification uses synthetic data in isolated profiles.

## Acceptance criteria

- Share, Copy and Print must use the selection the person previewed. Opening Share from Inbox, Unscheduled, Completed or a named list preserves that context. Selecting completed work preserves the chosen list and day.
- Android must read whole-workspace backups from one SQLite snapshot, including chunked attachment data. A simultaneous notification or widget transaction must appear entirely before or after the snapshot. Ordinary workspace loads must retain their existing fast path.
- A task changed by a native action must survive stale Undo or conflicting creation. Clear pending Undo on an external workspace refresh and enforce expected presence or absence inside Android's write transaction.
- A journal HTML export must enforce its UTF-8 size limit as it is assembled, including repeated references to a shared photo. An oversized request must fail before the native file dialog.
- Shipping builds must use the known application assets. Existing local files beside the Windows executable and stale Android intermediate files must stay out of the distributed archives. A failed rebuild must not publish a partial Windows ZIP.
- CSV import must preserve whitespace inside the Notes field. Restored or previously saved list templates must reject duplicate item keys and parent cycles before writing a list. Older templates with unkeyed items or unavailable parents must remain usable.

## Findings and fixes

| Area | What could go wrong | Fix |
| --- | --- | --- |
| Checklist sharing | Opening Share from Inbox or Unscheduled could select the whole agenda. A completed recap could ignore the chosen list. A background edit could change outgoing text after review. | Keep the current list, day and completion filter. Copy, share and print use the reviewed titles and completion states. The preview can show all rows and discloses the 30-row image limit. |
| Android backup | A widget or reminder write between attachment reads could put records and file chunks from different moments in one backup. | Read the full backup in one SQLite transaction. Android API 35 and above uses a read-only transaction. Earlier versions use a non-exclusive transaction, which can delay writers during backup. Ordinary loads still omit file contents. |
| Conflicting task changes | A stale Undo could replace a newer change after a refresh. A task creation could overwrite an ID created outside the WebView since it last loaded. | Invalidate Undo on workspace refresh. Android also checks expected absence or the previous value inside the batch transaction. A conflict rolls back the batch. |
| Journal export size | HTML, Markdown and text exports could allocate the complete output before discovering it exceeded the limit. Photos referenced more than once amplified the HTML cost. | Account for UTF-8 bytes while assembling the export. Stop at the 48 MiB limit before handing the file to the platform. |
| Release packaging | Extra local files and stale intermediates could enter a distributed build. A Windows ZIP could be replaced before its rebuild finished. | Stage each build in a new directory, copy an explicit list of app assets, and publish completed archives. Android verifies the APK signature before publication. |
| Import fidelity | CSV import trimmed intentional indentation and trailing newlines in task notes. Duplicate template keys could merge two tasks, and parent cycles could create unusable hierarchies. | Preserve Notes field whitespace. Validate list-template relationships on restore and use, with support for older unkeyed items and missing parents. |

## Verification and limits

- The native-host regression case is `node scripts/verify.mjs windows --audit` or `node scripts/verify.mjs android --audit` against an isolated debug instance. It checks list-scoped sharing, a change after preview, stale Undo, UTF-8 boundaries, CSV notes and template relationships. Android additionally checks transaction rollback when a task ID conflicts.
- Eight suites passed on each host in isolated workspaces: audit, platform parity, native handoffs, Phase 1 tasks and lists, fit and finish, device-first behavior, journal workflows, and Phase 1 closeout. The widget regression assumes its synthetic task fits in the limited preview, so rerun it on a fresh test profile.
- An Android instrumentation run alternated a synthetic task and its 350,000-byte attachment in atomic writes. Twelve full backups matched the task version and every attachment byte across 95 committed updates.
- Inspected the final archives and verified ZIP integrity, required application files and absence of the test sentinel or signing-key files. The Windows ZIP had 26 entries and the APK had 33. The build verified the APK signature. JavaScript syntax and Git whitespace checks passed.
- Reviewed the local WebView origin and navigation controls, Android file-access settings and permissions, Windows local-data protection, and encrypted backup handling. The authenticated backup regression includes tampering and incorrect-password rejection.
- Runtime coverage was Windows and an Android API 36.1 emulator. Physical devices, the Android 26–34 backup branch, iOS and third-party binary vulnerability analysis remain outside the tested scope. Read-only transaction availability follows the [Android SQLiteDatabase API reference](https://developer.android.com/reference/android/database/sqlite/SQLiteDatabase#beginTransactionReadOnly()).
