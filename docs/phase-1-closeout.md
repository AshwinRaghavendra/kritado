# Phase 1 acceptance audit · November 21, 2026

Scope is Windows and Android before sync. Sources are the [release inventory](release-phases.md), [standalone acceptance criteria](phase-1-spec.md), [Microsoft To Do workflow inventory](research/task-app-research.md#2-microsoft-to-do-replacement-baseline) and [product commitments](product-and-governance-plan.md).

## Expected behavior for the remaining local gaps

- Find tasks opens a cross-list inventory. It can show all, open, completed, planned or deadline-bearing tasks, and suggestions for Today. Important combines with the query, list and status. Suggestions include eligible unfinished work and exclude future plans and today's picks. Opening suggestions or a result never changes a task.
- List settings offer creation date (newest first) and Today's picks first alongside existing orders. Preserve sections, manual ranks, and the selected order in backups.
- Edit list offers a direct copy of the saved list and open tasks. Keep organization, notes, subtasks, steps and attachments. Remap parent IDs in one transaction. Start independent occurrences and omit personal history, notification subscriptions, and daily picks.
- Quick Add and inline capture recognize common English recurrence phrases locally, show an individually reversible preview, and persist the rule. Use the explicit plan or recognized date, falling back to today. Bulk capture and imports stay literal. Settings can turn recognition off across captures.
- Task notes offer basic formatting and a safe formatted preview while editing. Existing plain text, drafts, exports and backup formats stay readable.
- Build both hosts, run native regression suites against isolated data, and open regular testable releases on this PC and the attached Android target.

## Existing coverage

| Inventory area | Existing behavior and evidence |
|---|---|
| Capture and organization | Inbox, date/list/tag preview, OS capture, local list suggestions, groups, sections, ordering, templates, filters and bulk actions. [Host results](phase-1-verification.md) |
| Calendar and task lifecycle | Day/week/month, daily picks, plan vs deadline, unfinished work, recurrence and history, reopen, Trash, Undo, search across notes and steps. [Acceptance and verification](phase-1-verification.md) |
| Household and focus | Grocery and chore templates, quantity and aisle, Pomodoro, tracked time, weekly summaries, habit streaks and vacation settings. [Standalone criteria](phase-1-spec.md) |
| Local device services | Native reminders, actions, widgets, launcher shortcuts, calendar and share handoffs, OS file pickers and print. [Platform matrix](platform-parity.md) and [after-Quit reminders](device-first-refactor.md) |
| Files and recovery | CSV, text and calendar import previews, notes and checklist exports, restore preview, readable and passphrase-protected whole-workspace backup. [Protection and verification](device-first-refactor.md) |
| Journal | Independent home, calendar, timeline, gallery, attachments, task links, templates, reviews, formatting, export and launcher action. [Library](journal-library-spec.md) and [task follow-through](journal-follow-through-spec.md) |
| Accessibility and appearance | Keyboard routes, accessible labels, larger text, single font, contrast, themes, list colors, system date formats. Full screen reader and physical device checks remain open. [Verification record](phase-1-verification.md) |

## Scope and verification limits

Android power management and OEM widgets, Windows sleep/sign-out, hardware camera/microphone and end-to-end Narrator/TalkBack checks require hands-on verification. The UI is English with regional dates and times. Photo OCR is conditional on measured offline model size and latency. A Microsoft-specific migration adapter needs representative export fixtures. Existing local imports remain available. iOS requires the Mac. Live assignments, flagged email and cross-device sync belong to later phases.

The fresh Android benchmark exposed a bulk-operation gap. A large import of completed tasks must permit the next workspace read within the existing timeout. Bulk cleanup should contact Android only for currently posted task reminders, preserve unrelated notifications, and refresh the widget and schedules after the transaction.

An ordinary unscheduled task edit must keep widget data current without reinstalling unrelated OS alarms. Changes that add or remove an indexed alarm, prefer quiet hours, or replace the workspace must still update the affected services.

## Verification in 1.11.0

| Build | Fresh workspace with 10,015 records | Task workflows |
|---|---|---|
| Windows x64 on this PC | Import 5.15 s, load 4.47 s, p95 durable save 5 ms | Passed the fresh smoke suite, Phase 1 regressions and the closeout suite. |
| Android API 36.1 emulator | Import 8.26 s, load 1.97 s, p95 durable save 46 ms | Passed the fresh smoke suite and the closeout suite. Two real notifications were posted. Completing one task in a 34-task transaction removed its notification and kept the other one posted. |

The measurements use the repository smoke fixture and 20 single-task saves on each host. They measure native commit acknowledgement and exclude the initial WebView launch. Hardware, emulator load and file contents affect timings. The first Android run timed out after an archive import. Bulk notification cleanup now checks the set of posted reminders, and ordinary task edits refresh alarms when the reminder index changes.

The closeout suite exercises All/Planned/Suggested filtering, Today and creation order, copying a nested list with an independent repeating task, escaped formatting, recurring inline capture, disabled recognition and keeping recognized words. The test command is `node scripts/verify.mjs windows --closeout` or `node scripts/verify.mjs android --closeout` against dedicated debug profiles. Baseline suites include `--phase1`, `--upstream120`, `--fit160`, `--followup140`, `--handoffs130`, `--appearance150`, `--device-first` and `--journal190`.

Kritado supports local equivalents of the researched standalone workflows. Its existing attachment limit is 5 MiB per file, task note formatting uses Markdown-style text, and capture recognizes the English phrases documented in the UI. These are relevant differences when evaluating Microsoft To Do compatibility.

Both final builds passed the eight baseline suites above. Windows 1.11.0 opened from the versioned release directory using the standard Kritado profile. The earlier pre-1.6.1 workspace is still available for the [documented export and transfer](../README.md#move-a-workspace-from-a-build-before-161). The regular Android package upgraded in place on emulator-5554. Android reported version 1.11.0, code 22, with the release activity resumed. Test fixtures and benchmark records were confined to isolated profiles.

## Device verification follow-up

Expected behavior for the Android audio correction: on an offline device with a usable audio input, granting microphone access must let the existing task and journal editors record, save and reopen a WebM voice note. Denying access must prevent capture and leave existing attachments intact. Preserve the existing origin check, per-use capture action, runtime microphone permission, and local storage protections.

### Results on November 21, 2026

Windows used an isolated 1.11.0 workspace. Android used a disposable API 36.1 emulator with airplane mode enabled and Wi-Fi disabled. The media and accessibility fixtures contained synthetic content.

| Check | Observed result |
|---|---|
| Windows reminder after Quit | Enabled the scheduled reminder in Settings and quit the test host. Task Scheduler relaunched it and SQLite contained exactly one delivery token for the requested task and time. The PC stayed awake and signed in. |
| Windows accessibility | Windows UI Automation found the named Task editor field and Add task button. A task entered through those controls survived app restart. With Narrator running, Tab moved native focus through Task, List and the year field in Plan for. Narrator was returned to its original off state. Speech announcements and pronunciation still need listening review. |
| Windows media and speech | Saved a virtual-camera JPEG and virtual-microphone WebM. Both survived restart. The installed English offline recognizer produced a transcript from synthetic speech but misheard two words. The host exposed a speaker and scanner, with no physical microphone or webcam available for quality checks. |
| Android sleep and reboot | With exact alarms allowed, a reminder appeared in the notification list during forced deep Doze with the screen off. Snooze removed the notification. It returned at the ten-minute deadline across a cold emulator reboot. A separately scheduled reminder appeared after boot before reopening Kritado. Complete from its notification persisted the completion. |
| Android widget | Pinned the launcher widget, resized it from one row to three, and marked a task complete from the widget. |
| Android accessibility | The TalkBack spoken-feedback service was bound. With the service active, focused Quick Add, entered text and activated Add task using touch exploration and double-tap. The saved task survived reboot. Listening quality and real touch ergonomics remain manual. |
| Android camera and audio | A virtual camera saved JPEGs. Voice notes failed in 1.11.0 with microphone access granted. A WebView diagnostic identified the missing audio-settings permission. The 1.11.1 patch declares it while retaining the existing runtime microphone and origin checks. On 1.11.1 both task and journal editors saved WebM clips from the virtual input. Clips loaded from native storage and decoded to over one second of audio. Denying microphone permission preserved the previous attachment and displayed recovery guidance. Granting access again restored recording. On-device dictation also reported recognition failure when given no intelligible speech. |

The voice-note regression runs on isolated builds with an available input using `node scripts/verify.mjs android --voice-note` or `node scripts/verify.mjs windows --voice-note`. Both hosts passed. Android also passed the closeout and device-first suites after the patch. The regular Android package was upgraded in place and resumed on emulator-5554 at 1.11.1, version code 23. Windows 1.11.1 was packaged with the same app and native Windows code. The added Android permission covers audio settings. [Android permission reference](https://developer.android.com/reference/android/Manifest.permission#MODIFY_AUDIO_SETTINGS)

### Physical Android phone checklist

Use throwaway tasks and a journal entry. For each failure, record the phone model, Android version, relevant permission or battery setting, expected result and observed time.

- [ ] **Locked reminders.** Allow notifications and exact alarms if offered. Schedule a reminder, turn the screen off and leave the phone idle. Check delivery time, Snooze for ten minutes, then Complete. Verify a single completed task. Repeat with Battery Saver or schedule a second reminder and reboot before it is due.
- [ ] **Home-screen widget.** Pin Today, resize it taller, complete a task and tap Quick Add. Check that the widget shows more rows when more work is available and that its state agrees with the app.
- [ ] **Offline media.** In airplane mode with Wi-Fi off, take a photo and record speech in a task and journal entry. Reopen and play them back. Try Dictate offline with a locally installed speech language. Deny microphone access once and check that existing attachments survive.
- [ ] **TalkBack.** By listening and using swipe/double-tap, add a task, set a reminder, complete it, and open a journal entry. Check labels, focus order and where focus lands after closing each editor.

Remaining desktop checks require a real Windows sleep/wake and sign-out/sign-in cycle, physical camera and microphone input, and listening through a full Narrator workflow. Physical-phone results are still needed to sign off on OEM battery, launcher and hardware behavior.
