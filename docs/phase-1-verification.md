# Phase 1 verification and security review

The Windows and Android 1.1.0 development packages use the existing Daybook workspace. The Android verification package uses a separate application ID, and the Windows verification build uses a separate profile. Test fixtures are synthetic.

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

Task and attachment storage rely on the device’s local profile or sandbox and OS storage protection. JSON backups and CSV exports are readable by anyone with access to the exported file. Exported data can include precise arrival coordinates. The Android APK uses a local development key, and the Windows executable is unsigned.

## Platform verification still open

- Physical Android testing for GPS arrival, alarm delivery across power modes, dictation, camera and microphone capture, and launcher-specific widget behavior.
- Physical Windows camera, microphone, and installed offline speech engine checks. Windows reminders require the app to be running in the window or notification area.
- Full TalkBack and Narrator audits. The UI text is English. Calendar dates and times use regional formats, and the first day of the week can follow the system region.
- Photo-to-text recognition requires an offline model that passes the Phase 1 install-size and latency criteria. Camera capture works independently of recognition.

To rerun the native smoke or new Phase 1 cases, use `node scripts/verify.mjs windows` or `node scripts/verify.mjs android` against an isolated debug build. Add `--phase1` for the new feature scenarios.

## Daybook 1.4.0 follow-up

- The `--followup140`, `--phase1`, `--upstream120`, and `--handoffs130` suites passed against isolated Windows and Android builds. The follow-up suite covers grouping and workload totals, keyboard and touch-accessible plan actions, Undo, inline checklist steps, estimates without a date, URL validation, one-off recurrence, and calendar-file parsing.
- The fresh Windows smoke test passed with 10,015 records. On this machine, the fixture took 1.24 seconds to import and the measured save p95 was 9 milliseconds.
- On Android's emulator, the actual Quick Settings tile opened Quick Add. An Android system notification completed a moved repeat and generated a next occurrence with the original schedule and reminder offset. The system document picker imported an iCalendar to-do through the preview and stored its deadline.
- The Windows share picker opened for a synthetic checklist. Command-line Quick Add and a device task link routed to the existing Windows instance. The corresponding Android task link opened the requested task. Native focus completion alerts were observed on both hosts.
- Windows and Android 1.4.0 development packages were built. Windows opened the standard profile after a graceful update, and Android upgraded and launched on the emulator using the existing package and data.

Calendar import reports entries with unsupported fields and skips input it cannot safely map. In particular, custom time zone definitions, calendar recurrence overrides, and rules that would change meaning under Daybook's date model need source-specific verification before support is expanded. A dedicated Microsoft To Do file importer needs the published export format and sample files. [Microsoft migration guidance](https://support.microsoft.com/en-us/planner/to-do-to-planner)

Physical-device photo picker and widget behavior, including launcher resizing, remain to be checked. iOS remains for the Mac build.

## Kritado 1.4.1

Windows and the Android emulator upgraded the existing installation and opened Kritado. The Android APK retained the existing application ID and signing key. A legacy workspace backup fixture loaded, and calendar exports kept their existing event UID while showing Kritado as the producer. Release packages use the Kritado name.

## Kritado 1.5.0 appearance

Both native hosts passed the appearance, planning, and Phase 1 suites. Appearance checks cover keyboard selection, cancelling a preview, persistence across reload, backup compatibility, and task and list semantics on the calendar. Text and control color pairs met 4.5:1 in the five light and five dark combinations tested. Settings fit within a simulated 320 px viewport with Larger text enabled. A synthetic checklist export on Windows used the dark Clay palette.

The Windows desktop and Android emulator were upgraded in place to 1.5.0. The visual check used synthetic tasks.

## Kritado 1.5.1 typography

Both app hosts verified that the month heading and body use the single bundled Atkinson Hyperlegible Next family. The month heading and navigation fit at 320 px with Larger text enabled. The native Windows font probe reported Atkinson in WinForms and GDI. The Windows PDF checklist embedded only Atkinson in the test fixture, and the rendered checkboxes aligned with the task text. Both release builds were upgraded in place and opened on Windows and the Android emulator. Rerun the appearance and month-title checks with `node scripts/verify.mjs windows --appearance150` or `node scripts/verify.mjs android --appearance150` against the isolated debug apps.
