# Phase 1 verification and security review

The Windows and Android 1.1.0 development packages use the existing Kritado workspace. The Android verification package uses a separate application ID, and the Windows verification build uses a separate profile. Test fixtures are synthetic.

## Verified

- The existing native smoke suite passed on Windows and the Android API 36.1 emulator. It covers capture, search, calendar navigation, recurrence, undo, transaction behavior, backup validation, and a blocked WebView network fetch.
- The Phase 1 suite passed on both native hosts. It covers list groups and sections, manual task ordering, task detail edits, saved filters, focus sessions, weekday recurrence, and backup preservation of new fields. It rejects malformed CSV and cyclic subtask relationships and verifies formula protection in CSV export.
- Android’s native document picker imported a CSV containing an embedded comma, a duplicate task, and an invalid date. The preview reported one addition, one duplicate, and one invalid row. The committed task kept its due date and literal notes.
- Choosing **Complete** on an Android system notification persisted the completion and created exactly one next occurrence with its shifted reminder. The reminder was an additional alert, independent of the primary reminder field.
- The Windows Today widget checked off a task through its native accessible button. The Windows reminder window saved a ten-minute snooze in SQLite.
- Both platforms opened fixtures using the previous SQLite record schema and retained the legacy task. Windows also verified the migrated reminder index directly.

## Secure coding review

| Boundary | Controls |
|---|---|
| WebView | Local HTTPS origin and asset allowlists, a restrictive content security policy, blocked frames and downloads, release debugging disabled, and explicit microphone/camera permission. Android transfers a native message port only to the trusted top-level document. |
| Untrusted inputs | Bounded file reads and bridge payloads, parameterized SQL, validated IDs and dates, typed backup records, duplicate and graph checks, protected CSV cells, and escaped task text. HTTPS note links open only after an explicit user action. |
| Attachments and sharing | Inline previews are limited to allowed image/audio containers. Images must pass signature and dimension checks before decoding. Android share files use temporary read-only URI grants through a non-exported provider. Windows writes exports through a temporary file and replaces the selected destination after a successful write. |
| Storage | SQLite uses write-ahead logging with full synchronization. Related changes commit atomically. Android prevents a stale editor from overwriting a completion performed by a widget or notification. Windows loads system SQLite from the system DLL search path. |
| Build | The Windows WebView2 SDK archive is pinned and SHA-256 checked. Android package signatures are verified during the build. Runtime code loads bundled assets and Android has no internet permission. |

Windows 1.7.0 protects saved task content, attachments, and drafts with per-user DPAPI. Android uses app-private storage under Android device protection. Text, JSON, and CSV export files are readable by anyone with access to them. The Android APK uses a local development key, and the Windows executable is unsigned.

## Platform verification still open

- Physical Android testing for alarm delivery across power modes, dictation, camera and microphone capture, and launcher-specific widget behavior.
- Physical Windows camera, microphone, and installed offline speech engine checks. Since 1.10, Windows also offers an opt-in scheduled wake after Quit. [Delivery and session requirements](device-first-refactor.md)
- Full TalkBack and Narrator audits. The UI text is English. Calendar dates and times use regional formats, and the first day of the week can follow the system region.
- Photo-to-text recognition requires an offline model that passes the Phase 1 install-size and latency criteria. Camera capture works independently of recognition.

To rerun the native smoke or new Phase 1 cases, use `node scripts/verify.mjs windows` or `node scripts/verify.mjs android` against an isolated debug build. Add `--phase1` for the new feature scenarios.

## Kritado 1.4.0 follow-up

- The `--followup140`, `--phase1`, `--upstream120`, and `--handoffs130` suites passed against isolated Windows and Android builds. The follow-up suite covers grouping and workload totals, keyboard and touch-accessible plan actions, Undo, inline checklist steps, estimates without a date, URL validation, one-off recurrence, and calendar-file parsing.
- The fresh Windows smoke test passed with 10,015 records. On this machine, the fixture took 1.24 seconds to import and the measured save p95 was 9 milliseconds.
- On Android's emulator, the actual Quick Settings tile opened Quick Add. An Android system notification completed a moved repeat and generated a next occurrence with the original schedule and reminder offset. The system document picker imported an iCalendar to-do through the preview and stored its deadline.
- The Windows share picker opened for a synthetic checklist. Command-line Quick Add and a device task link routed to the existing Windows instance. The corresponding Android task link opened the requested task. Native focus completion alerts were observed on both hosts.
- Windows and Android 1.4.0 development packages were built. Windows opened the standard profile after a graceful update, and Android upgraded and launched on the emulator using the existing package and data.

Calendar import reports entries with unsupported fields and skips input it cannot safely map. In particular, custom time zone definitions, calendar recurrence overrides, and rules that would change meaning under Kritado's date model need source-specific verification before support is expanded. A dedicated Microsoft To Do file importer needs the published export format and sample files. [Microsoft migration guidance](https://support.microsoft.com/en-us/planner/to-do-to-planner)

Physical-device photo picker and widget behavior, including launcher resizing, remain to be checked. iOS remains for the Mac build.

## Kritado 1.4.1

Windows and the Android emulator upgraded the existing installation and opened Kritado. The Android APK retained the existing application ID and signing key. A legacy workspace backup fixture loaded, and calendar exports kept their existing event UID while showing Kritado as the producer. Release packages use the Kritado name.

## Kritado 1.5.0 appearance

Both native hosts passed the appearance, planning, and Phase 1 suites. Appearance checks cover keyboard selection, cancelling a preview, persistence across reload, backup compatibility, and task and list semantics on the calendar. Text and control color pairs met 4.5:1 in the five light and five dark combinations tested. Settings fit within a simulated 320 px viewport with Larger text enabled. A synthetic checklist export on Windows used the dark Clay palette.

The Windows desktop and Android emulator were upgraded in place to 1.5.0. The visual check used synthetic tasks.

## Kritado 1.5.1 typography

Both app hosts verified that the month heading and body use the single bundled Atkinson Hyperlegible Next family. The month heading and navigation fit at 320 px with Larger text enabled. The native Windows font probe reported Atkinson in WinForms and GDI. The Windows PDF checklist embedded only Atkinson in the test fixture, and the rendered checkboxes aligned with the task text. Both release builds were upgraded in place and opened on Windows and the Android emulator. Rerun the appearance and month-title checks with `node scripts/verify.mjs windows --appearance150` or `node scripts/verify.mjs android --appearance150` against the isolated debug apps.

## Kritado 1.6.0 Phase 1 fit and finish

| Workflow | Verification |
|---|---|
| Today and task organization | On Windows and the Android emulator, picking a future task preserved its plan and deadline. The agenda, native widget data source, and share preview included the task. Bulk selection and Undo worked, picks from an earlier day were excluded, and the next recurring occurrence started without a pick. Inline subtasks could be expanded, completed and undone with focus and dates preserved. |
| Calendar and accessible interaction | On both hosts, arrow keys moved the selected date and focus together. Home and End went to the boundaries of the current week. The selected date was the calendar's single tab stop. Appearance and typography checks also passed at a simulated 320 px width. |
| Privacy and platform handoffs | Both builds opened the policy from bundled assets. Calendar handoff and import, task-link and capture flows, checklists, missed-reminder handling, and native widget data passed their existing host suites. |
| Durability and performance | The fresh Windows smoke suite passed capture, typo-tolerant search, recurrence and Undo, transaction rollback, attachment round trip, and blocked WebView network access. On this machine, 10,015 records took 1.34 seconds to import and the measured save p95 was 16 ms. |
| Development upgrade | Kritado 1.6.0 opened the existing Windows workspace. The Android emulator upgraded in place under the existing application ID and development signature and reported target SDK 36. |

Rerun `--fit160`, `--appearance150`, `--followup140`, `--phase1`, `--upstream120`, and `--handoffs130` with `node scripts/verify.mjs windows` or `node scripts/verify.mjs android` against the isolated builds.

Physical-device checks remain listed above. A dedicated Microsoft To Do file importer still needs representative exported files. Photo recognition still needs an offline model that meets the Phase 1 criteria. The iOS build and device verification need the Mac. Store submission needs distribution packages and signing, plus a live privacy policy URL and a privacy contact method.

## Kritado 1.6.1 internal naming

- Windows and Android built using the Kritado native namespaces, WebView origin, storage names, and link scheme. The source tree and compiled 1.6.1 packages passed a scan for the previous name.
- Both isolated native hosts restored a synthetic version-1 backup using the earlier build's metadata. The task, list, repeat rule, checklist completion, dates, and attachment survived. A native `kritado-task://` launch opened the restored task on each host.
- All six feature regression suites passed on both hosts. The Windows fresh-workspace smoke and 10,015-record benchmark passed, with a measured 6 ms save p95. The Android smoke reached the visual snapshots, then timed out during its large-workspace benchmark.
- The 1.6.1 APK opened on the Android emulator under `app.kritado.planner`. The earlier installation remained available for export. Windows builds were verified in an isolated profile. See the [workspace transfer steps](../README.md#move-a-workspace-from-a-build-before-161).

## Kritado 1.7.0 notes export and local protection

- Isolated Windows and Android builds opened their native save pickers. Each saved UTF-8 text file preserved the fixture's multiline notes, checklist state, and attachment name. Restorable backup data preserved the attachment contents.
- Windows upgraded a populated earlier SQLite schema. The task, reminder metadata, attachment, and recovered draft survived restart. A byte scan of the migrated SQLite database and WAL found none of the original fixture strings or the deleted-record marker.
- Windows passed fresh smoke and four feature checks. The 10,015-record archive took 5.0 seconds to import and 4.0 seconds to load, with a measured 5 ms p95 local save. Android passed the four feature checks on the API 36.1 emulator.
- The Android release declares exclusions for cloud backup and device transfer. Local storage protection comes from Android's app sandbox and device encryption. Kritado's explicit export files are readable on both platforms.

## Kritado 1.7.1 Markdown exports

TXT was selected by default in task details and workspace settings. The Windows native save dialog wrote the saved task as Markdown, with a follow-up check confirming the unsaved note stayed open in the editor. Android's system picker wrote a workspace export with list headings, Unicode notes, checklist states, and tasks outside Trash. A formatter check covered a 39,000-character note, escaped markup, attachment names, list grouping, and byte-for-byte compatibility with the 1.7.0 TXT export. Android 1.7.1 upgraded in place on the emulator.


The [November 21 closeout](phase-1-closeout.md) covers the remaining standalone task workflows and the current Windows and Android deployments.

### 1.11.3 reminder removal

Upgraded isolated Windows and Android 1.11.2 workspaces containing a task with coordinates, a note, two time-based reminders and an unfinished editor draft. On both hosts the two alarm rows, note and draft title survived. The saved task, new backup and draft omitted the retired coordinates. Android schema 4 also removed the old places table. The packaged APK (version code 25) declares no location permissions or GPS feature. The Phase 1 and fit-and-finish suites passed on both hosts, including older backup import, recurrence and the bundled privacy policy.
