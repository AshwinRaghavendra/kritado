# Standalone release acceptance criteria

The Windows and Android release builds must support a complete local workflow in airplane mode with no app account. Verify on a fresh workspace and an existing 1.0.1 workspace. Preserve the Today checklist, calendar modes, SQLite workspace path, and existing backup format.

| Workflow | Expected behavior |
|---|---|
| Capture | Enter or paste tasks, preview recognized dates, share text into Android, capture local files, and offer on-device voice or camera where supported. Imported text remains literal. |
| Organize | Name and group lists, define ordered sections, move and reorder tasks with keyboard and touch controls, nest independently editable subtasks, save task and list templates, and add custom fields. A list move must clear an incompatible section. |
| Plan | Keep planned and due dates independent. Show optional start times, durations, exact deadlines, carryover settings, and notices for missed plans without rewriting due dates. Save and reopen simple search filters. |
| Repeat and remind | Preserve the existing frequency rules and recurrence history. Add selected weekdays, stop dates and counts, pause and skip, multiple local alerts, quiet hours, snooze, action buttons, and system permission diagnostics. Capture missed occurrences without creating duplicates. |
| Recover and move files | Preview offline CSV or plain-text imports, report duplicates, and add atomically. Preserve attachments and the new fields in backups. Review changes and recover prior task details without reviving stale recurrence links. Explicitly confirm destructive replacement and permanent deletion. |
| Household and focus | Make repeatable grocery and chore lists, grocery quantity and aisle fields, a persisted focus timer, time tracking, weekly summaries, habits, streaks, and vacation controls available through secondary entry points. |
| Device | Provide keyboard and touch paths, meaningful focus and accessible control labels, platform-local date formatting, appearance preferences, and native widget actions. Test OS-specific behavior on the supported build. |

## Task and journal presentation

Use the gold Curled Pages mark on royal blue for the app icon and header. A clean install uses Ubuntu Sans throughout. Today opens directly to task capture and the checklist. Keep planning and list management within reach through secondary actions. In Journal, lead with the newest entries across days. Open one writing surface when the user selects or creates an entry. Expose formatting and date controls on demand. A named list contains only its tasks and sections. Task editing fills the viewport. Calendar shows a single Tasks or Journal layer in both the date grid and the selected day. Opening a date shows its tasks or a chronological journal timeline. Switching layers keeps the date. Returning from an entry or task restores the originating view. Both surfaces must work at phone widths, with keyboard navigation, and in dark appearance.

### Focus and selection

A day, a named list, and a task each have one selection. Share, print, and bulk selection start from the same open tasks that the view displays. Calendar day includes work selected, planned, due, or scheduled for a reminder that day. A task appears once even when several of its dates match. Completed tasks belong to their completion date. Calendar previews of future repeats can open their source task but cannot be bulk edited as saved occurrences.

Today opens with all work needing attention visible, including overdue deadlines, missed plans and outstanding reminder notices. The explicit preference to hide missed plans is respected. Journal opens on a newest-first timeline with direct access to Calendar. Today provides direct capture. Calendar owns date navigation. List navigation and task editing preserve the list being worked on and restore keyboard focus when returning. Render the calendar grid only while browsing dates. Opening a named list or a journal day must not construct a hidden grid.

## Security and durability

Allow only bundled WebView resources and a trusted main-frame bridge. Validate external intent arguments, file sizes and types, and imported record shape. Escape user text before rendering and keep active file types out of attachment previews. Bind all SQLite parameters and write related task and recurrence changes in one transaction. Treat exported backups as readable user files. A sync or integration feature requires its own release phase.


## Phase 1 follow-up acceptance criteria

The follow-up keeps the calendar as the main workspace. Grouping, arranging, and checklist expansion use the existing typography and controls. Planning changes work offline and persist independently of list ordering.

| Workflow | Expected behavior |
|---|---|
| Today by list | Remember the user's choice. Show each open task once, with late deadlines still visible. Keep completed tasks separate. |
| Calendar ordering and moves | Reorder untimed planned tasks within the visible group. Use a desktop drag handle or the same keyboard and touch actions in the Plan task sheet. Move across dates through Week cells or the date picker. Preserve deadlines and alerts, and offer Undo. Use a stable order after relaunch. |
| Recurrence and habits | Plan one repeating occurrence without rewriting the original recurring schedule. An explicit reschedule action can move the current occurrence's date fields and optionally alerts. A series change adopts the new schedule. For scheduled repeats, reject moves to or beyond the next occurrence. Honor end dates, completion-relative rules, and Undo. Native Android notification and widget completion use the same schedule. A one-off plan for a habit retains its streak identity. |
| Estimate and checklist | Save a duration with or without a date or time. Show the total for the open tasks displayed on a day, deduplicated, and the number with no estimate. Expand checklist steps in place and complete or undo them independently. |
| Local capture | Review a pasted HTTPS link as a task with the URL in notes. Land in the existing empty Quick Add draft from the Android Quick Settings tile. Pick one photo through Android's system picker or its document picker fallback. |
| Android widgets | Show compact additional rows as the host grants more height, with a predictable path to open the rest in Kritado. Keep existing widget selections and check-off actions. |
| Focus and backups | Alert once locally at the end of an active focus or break session using native notification behavior. Cancel the old alarm when stopped or replaced. Show the last successful backup and an optional local reminder based on the date of a successful export. |
| Calendar file import | Preview bounded UTF-8 iCalendar files through a local picker. Map supported event dates, durations, and to-do deadlines. Explain unsupported records and fields and skip duplicate IDs. Keep an atomic import and make no network requests. |
| Release verification | Preserve existing data and backup compatibility, rerun isolated smoke tests, and build Windows and Android development packages. |

Provider-specific Microsoft To Do import needs an actual export format and fixtures. iOS platform actions require the Mac host. Live calendar overlays, account integrations, and sharing a live list follow the existing phase boundaries.

Windows shell handoffs use explicit Share text and Share image actions. Copy text and Save image remain independently available. Jump List actions open Today or Quick Add in the existing workspace, including when Kritado is already in the tray. The development profile does not register a shell Jump List.

Local task links carry only the task ID and open an existing task on the same device. Android accepts the link through a narrow VIEW action. Windows registers its per-user handler only through an explicit Settings action. Malformed paths, unknown IDs, and launches with extra arguments never modify data. Windows widgets provide additional rows with scrolling and a link to their selected list or filter.

## Kritado 1.4.1 branding

This release introduced the Kritado name in the interface, app launchers, windows, widgets, notifications, and exported filenames. It used the existing platform identifiers and workspace to support in-place updates. For the current identifiers and workspace transfer behavior, see [Kritado 1.6.1 internal naming](#kritado-161-internal-naming).

## Kritado appearance and planning polish

| Workflow | Expected behavior |
|---|---|
| Appearance | Choose Blue, Royal Blue & Gold, Clay, Plum, or Graphite independently of System, Light, or Dark. Blue is the default and replaces saved Pine selections for themes and list colors. Preview appearance immediately in Settings. Save to persist across launches and through workspace backup and restore. Closing or cancelling Settings restores the previous appearance. |
| List color | Select a named color using a visible swatch and retain it in existing list records. Show the color with the list name in navigation and grouped agendas. Calendar list colors can be turned off independently. |
| Today and Calendar | Keep task entry and complete controls in place. Show daily progress for the selected agenda when it contains tasks. Distinguish planned tasks, deadlines, completed tasks, and repeat previews by shape as well as color. Keep names and counts accessible without relying on color. |
| Share and print | Use the active palette for a shared checklist image. Preserve the printer-friendly checklist. |
| Accessibility | Verify readable light and dark palette combinations, keyboard-operable controls, mobile touch targets, and layout at narrow widths with larger text. |

## Single-family typography

Kritado uses the selected offline font (Ubuntu Sans by default, Atkinson Hyperlegible Next, or Noto Serif) for app-owned text across headings, task rows, controls, the timer, widgets, reminders, and generated checklists. Size and weight distinguish titles, labels, and body text. At larger text sizes, the month title and controls may wrap without horizontal scrolling or overlapping. Checklist completion marks use geometric shapes in images and PDF output. System-owned dialogs and system glyph fallback use the platform's typography.

## Phase 1 fit and finish pass

- **Today's picks.** Pin an open task from its details or select several tasks and choose **Add to Today**. Pinning gives the task a place on today's agenda without changing its planned date, deadline, or reminders. It appears once, including with list grouping enabled. Today's widget and share preview include it. Undo removes the pick, and the pick expires at the next local day boundary. Successor occurrences start without a pick.
- **Calendar keyboard navigation.** Tab enters the visible calendar at the selected date. Arrow keys move by a day or week. Home and End go to the start and end of the week under the user's first-day preference. Selection updates the agenda and moves keyboard focus to the selected date. Escape closes the open mobile list drawer and returns focus to Lists.
- **Privacy in the app.** Settings opens the privacy policy offline. Builds embed the body from the same source as the public-facing policy. The app presents selectable text using its current font and theme.
- **Android build target.** Test the app against API 36 behavior on the Android emulator while preserving the same application ID and development update path.
- **Inline subtasks.** Expand an open parent in Today or a list to see checklist steps and direct subtasks. Each subtask opens independently and can be completed or reopened through the existing task actions, including Undo on completion. Include scheduled and unscheduled subtasks, keep their dates and reminder behavior, and exclude deleted and skipped rows. Inline rows leave agenda totals and ordering unchanged.

## Kritado 1.6.1 internal naming

Use Kritado in source paths, native namespaces, release artifacts, and documentation.

| Surface | Identifier |
|---|---|
| Android application ID | `app.kritado.planner` for releases and `app.kritado.planner.test` for verification |
| Windows shell identity | `Kritado.Planner` |
| Windows workspace | `%LOCALAPPDATA%\Kritado\kritado.sqlite3` |
| Local WebView origin | `https://kritado.local` |
| Task links | `kritado-task://open/` |
| Workspace backup format | `kritado` |

A timestamped version-1 workspace backup from an earlier build remains restorable through the existing preview and validation. Its source installation and data remain available during the transfer. Previous platform links, widgets, permissions, and drafts require recreation in the new installation.

## Notes export and local data protection

- Task details export a saved task as a UTF-8 text file. Settings export all tasks outside Trash as one UTF-8 text file. Include full multiline notes, task status, dates, tags, checklist steps, and attachment names. Keep CSV and the full restorable JSON backup available. Tell users the exported copy is readable and that only the backup includes attachment data.
- Windows encrypts record payloads, attachment contents, and saved drafts with DPAPI scoped to the signed-in Windows user. Record types, IDs, attachment sizes, and reminder times remain available as SQLite metadata. Migrate existing database rows in a transaction, scrub SQLite free pages and WAL, and fail without falling back to plaintext if protection is unavailable. Migrate the current WebView draft key only after the protected copy has been written.
- Android keeps the workspace and drafts in app-private storage under Android's device and credential protection. Exclude app data from automatic cloud backup and device transfer. Explicit exports and restores through the system file picker remain available.
- Verify round-trip exports, a populated Windows upgrade, a process restart, and plaintext absence in current Windows SQLite and WAL files. Earlier copies and exports stay under the user's control.

### TXT and Markdown exports

- The saved-task and workspace export controls offer TXT and Markdown. TXT is selected when the task or Settings sheet opens. Saving uses the platform file picker and the extension for the selected format.
- Markdown groups a workspace by list. It includes task headings, statuses, dates, tags, checked and unchecked steps, full multiline notes, and attachment names. Render user-entered text literally so a title, note, or attachment name cannot insert headings, images, or raw HTML.
- Exporting a task uses the saved record and leaves any edits in progress in the editor. Workspace notes exports exclude Trash. CSV and the restorable JSON backup keep their existing formats.

### Reminder scope in 1.11.3

Across Windows, Android and the planned iOS app, reminders are scheduled by date and time. Task editors and platform hosts omit coordinate entry, location permission requests and background arrival monitoring. Upgrading a workspace or restoring an older backup discards the retired task location field while preserving tasks, notes, timed alarms and snoozes. New backups must omit the field. Task editor drafts retain unrelated edits.
