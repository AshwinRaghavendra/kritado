# Device-first refactor

## Expected behavior

- The native private SQLite store remains authoritative. A shared workspace module applies acknowledged commits, preserves Android external-change checks, updates journal indexes, and keeps binary attachment content out of the UI cache. Existing workspaces and backups continue to load.
- Tasks, Journal, and Tasks + Journal are reversible home preferences. Existing installations keep the combined Today experience. Journal home opens to writing with journal navigation and search. Task-only Today omits journal prompts. Native Quick Add, widget and task links still open their explicit destinations. Changing home preserves every record.
- Calendar creation sends only the reviewed fields to the existing system editor or file picker. Editing or cancelling the calendar copy leaves the task intact. Backup files may be encrypted with a user passphrase before the operating system saves them. Both readable legacy backups and protected backups require a restore preview before replacement. A wrong passphrase or damaged file leaves the workspace intact.
- Android retains native alarm scheduling. On Windows the user can opt into a scheduled wake after quitting the portable app. Use a per-user, non-elevated task containing only the executable path, a fixed argument and the next time. Existing reminder actions, quiet hours, privacy and missed reminder recovery still apply. Report scheduling failure and permit the user to keep the tray running.
- Phase 1 stays usable offline. Provider sync and continuous calendar access remain separate releases. Windows and Android ship the same shared UI. iOS remains a Mac implementation.

## Verification

Build both production hosts. Verify isolated workspaces, home selection and restart, explicit launches, calendar handoff, backup round-trip and tamper rejection, journal regression and the Windows reminder wake path. Keep production data outside destructive restore tests.

## Pre-implementation review

Grok reviewed this plan on November 20. Adopt its transaction, versioned authenticated backup, staged restore, journal privacy and recovery-test recommendations. Keep the existing SQLite schema and transactions. Use Web Crypto PBKDF2-SHA-256 and AES-GCM to keep both hosts offline without adding a cryptography dependency. Perform format and integrity validation on restore. Full database scans on every launch would penalize large healthy workspaces.

## Delivered in 1.10.0

The shared workspace module owns the record cache, acknowledged commits and reloads. Calendar form editing and event projection live in the calendar handoff module, while the bridge delivers the reviewed event to the host. Onboarding examples and shared date formatting have their own modules. Existing database schema, platform protections, IDs and backup record format are preserved.

The protected backup format starts with the seven ASCII bytes KRITADO, version byte 1, a random 16-byte salt, and a random 12-byte IV. PBKDF2-SHA-256 with 600,000 iterations derives the 256-bit AES-GCM key from the UTF-8 passphrase. The header is authenticated as additional data and a 16-byte authentication tag terminates the ciphertext. The encrypted payload is the UTF-8 workspace backup JSON, including attachments. The existing 48 MiB file limit applies. Readable JSON remains available. Cancellation or failure before restore confirmation leaves the live workspace intact.

Windows stores the after-Quit permission in device-local state outside workspace backups. While open, the reminder checker uses the indexed next occurrence to reduce idle polling. On explicit Quit it arms one interactive, non-elevated Windows Task Scheduler trigger. The native handler checks the current protected database, respects quiet hours and deduplicates delivery. It opens the WebView only if the user requests the workspace. After reminder dismissal or timeout, it arms the next wake or removes the registration and exits. Delivery depends on the Windows user session and the executable remaining at its registered path. Android retains AlarmManager and the system document and calendar pickers.

## Verification on the development PC and Android emulator

- Both native builds passed the independent home and shortcut flow, legacy/protected backup decoding, wrong passphrase, ciphertext modification, calendar handoff, platform parity, journal library and journal follow-through checks. The dedicated regression entry points are `node scripts/verify.mjs windows --device-first` and `node scripts/verify.mjs android --device-first` on isolated debug hosts.
- Android's system document picker opened a protected backup generated outside the emulator. A wrong passphrase left the workspace intact. The correct one reached the replacement preview with one task and one journal entry. The test cancelled at the preview to retain the pre-existing test workspace.
- Windows Task Scheduler launched the isolated executable after Quit, and the alarm had exactly one delivery token in SQLite. After native reminder timeout, the test process exited and its one-shot registration was removed. Use `--arm-wake-test` with the Windows verification script and a fresh empty debug profile to arm that scenario.
- Ordinary Windows QA runs use a separate workspace and leave task and focus reminders pending without displaying desktop alerts. A scheduled reminder-wake test can deliver alerts. To test visible reminders in a foreground test host, explicitly launch it with `KRITADO_TEST_REMINDERS=1`. The release app always uses its normal reminder delivery.
- Production Android 1.10.0 was installed in place and its main activity resumed. Windows was built and exercised with a separate test profile. Physical-device Doze, Windows sleep/sign-out recovery, and iOS remain outside this verification.
- A fresh Windows test profile opened the same protected file through the system picker, restored it after preview, and retained its task title and journal body after reloading from SQLite. Phase 1 task, recurrence, widget, undo and editor regressions passed on both hosts.

## 1.10.1 native journal capture

Expected behavior before implementation

- Long-press Kritado on Android or use its Windows taskbar or tray menu to choose **Write in journal**. A cold or warm launch opens today's journal editor from any home preference. Quick Add continues to open a task draft.
- Keep a focused entry for today when already writing. Otherwise focus an unused ordinary entry or offer a fresh one. Opening or repeating the shortcut creates no stored record until the user writes. A date at capacity shows the existing limit and preserves all entries. Task drafts and journal edits for other dates survive the handoff.
- Journal, attachment and template-only transactions should not refresh task widgets or reschedule reminders. List edits refresh widgets. Task edits and workspace replacement still trigger task-dependent services, and preference changes still update reminder settings.

Verified on Windows and the Android emulator. Both native hosts accepted cold and warm journal activations. The isolated WebViews passed repeated activation, draft preservation, autosave, empty-entry suppression and the 20-entry limit. Android's launcher service registered the journal and Quick Add actions; native keyboard input reached the journal after cold and warm activation. The existing device-first, widget, recurrence and journal-library suites passed on both hosts. The regular Android package was updated in place to 1.10.1 and opened through the journal action. The Windows test used an isolated workspace.
