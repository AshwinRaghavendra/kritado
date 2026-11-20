# v1 build and verification

The Windows and Android packages are installable development builds of Daybook 1.0.0. They open a fresh local workspace on a fresh install. The screenshots from verification contain fictional tasks.

| Platform | Artifact | Distribution status |
|---|---|---|
| Windows x64 | `dist/Daybook-Windows-x64.zip` | Portable, unsigned executable. Extract the complete folder and run Daybook.exe with the Microsoft Edge WebView2 Runtime installed. |
| Android 8+ | `dist/Daybook-Android-1.0.0.apk` | Non-debuggable APK with a local development signature. Use a distribution signing key for public releases. |

## Behavior checked

- Launched the Windows native host and the Android app in the API 36.1 emulator. Installed and opened the non-debuggable release APK separately.
- Created tasks on both platforms, including multiline capture. Switched Calendar modes, verified the selected date, and exercised typo-tolerant search.
- Completed a repeating task, checked that one next occurrence existed, undid it, and completed the original again. Replanned a task through bulk edit and undo while preserving the deadline.
- Checked the share preview and confirmed it omitted notes. Verified backup serialization and validation with a 2 MB attachment and checked that the normal load avoided reading attachment data. Supplied an invalid record in a transaction and verified rollback removed the partial write.
- Restarted both app processes and verified task data survived. Verified an Android reminder through a system notification and a Windows reminder through the tray scheduler’s delivery record. Windows keeps running in the notification area after closing its window. Android can deliver inexact reminders late when precise alarms are restricted.
- Verified that the native app’s WebView blocked a network fetch in the test. Android declares no internet permission. Both apps load packaged assets and keep task data in local SQLite.
- Inspected screenshots of Day, Month, and Quick Add from the native WebViews. The design still needs user testing and a formal accessibility audit.

## Local measurements

The debug builds were measured on this Windows host and its Android emulator using a fixture that loaded 10,015 records. These are baseline measurements, not a physical-device or production benchmark.

| Measurement | Windows | Android emulator |
|---|---:|---:|
| Import 10,000 tasks into SQLite | 608 ms | 2,204 ms |
| Load 10,015 records through the native bridge | 626 ms | 932 ms |
| Durable single-record write p95 over 20 writes | 8 ms | 11 ms |

## Remaining Phase 1 work

The [first-build specification](v1-spec.md) is a subset of the wider [Phase 1 inventory](release-phases.md). Remaining areas include Windows widgets, saved filters, manual ordering and list sections, nested subtasks, advanced recurrence and notification controls, focus and habit workflows, voice or photo capture, and formal screen reader and physical-device testing. The Android widget currently shows Today and provides Quick Add. Check-off in the widget remains open. This build has the app’s own Calendar. Cross-device sync and external integrations are later phases, and iOS is a follow-on platform.

## Task-first redesign 1.0.1

- The updated Windows ZIP and Android APK are versioned 1.0.1. The original Windows package remains available.
- Tested the design in the Windows host and an Android emulator with existing fixture data. Verified Today without a large calendar, inline dated and undated capture, undo, Month navigation, visible Save in task details, and dark mode.
- Ran `npm run build:windows` and `npm run android -- emulator-5554` from Git Bash. Opened the resulting Android release and verified its Today screen and preserved data. The Windows build uses the system archive tool so Git Bash's tar variant cannot shadow it.
- The [README](../README.md#run-a-local-build) has the local build and launch commands and a short manual checklist.
