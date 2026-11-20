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
| Android widgets | Show compact additional rows as the host grants more height, with a predictable path to open the rest in Daybook. Keep existing widget selections and check-off actions. |
| Focus and backups | Alert once locally at the end of an active focus or break session using native notification behavior. Cancel the old alarm when stopped or replaced. Show the last successful backup and an optional local reminder based on the date of a successful export. |
| Calendar file import | Preview bounded UTF-8 iCalendar files through a local picker. Map supported event dates, durations, and to-do deadlines. Explain unsupported records and fields and skip duplicate IDs. Keep an atomic import and make no network requests. |
| Release verification | Preserve existing data and backup compatibility, rerun isolated smoke tests, and build Windows and Android development packages. |

Provider-specific Microsoft To Do import needs an actual export format and fixtures. iOS platform actions require the Mac host. Live calendar overlays, account integrations, and sharing a live list follow the existing phase boundaries.

Windows shell handoffs use explicit Share text and Share image actions. Copy text and Save image remain independently available. Jump List actions open Today or Quick Add in the existing workspace, including when Daybook is already in the tray. The development profile does not register a shell Jump List.

Local task links carry only the task ID and open an existing task on the same device. Android accepts the link through a narrow VIEW action. Windows registers its per-user handler only through an explicit Settings action. Malformed paths, unknown IDs, and launches with extra arguments never modify data. Windows widgets provide additional rows with scrolling and a link to their selected list or filter.

## Kritado rename

Show Kritado in the shared interface, app launchers, windows, widgets, notifications, and newly exported filenames. Use Kritado in release package names. Upgrade the existing installation using the same Windows workspace, WebView origin, Android package and signing key, and backup format. Keep existing task-link URLs and calendar event identifiers compatible. Refresh the Windows task-link handler only if the user previously enabled the app-owned registration.

## Kritado appearance and planning polish

| Workflow | Expected behavior |
|---|---|
| Appearance | Choose Indigo, Pine, Clay, Plum, or Graphite independently of System, Light, or Dark. Preview appearance immediately in Settings. Save to persist across launches and through workspace backup and restore. Closing or cancelling Settings restores the previous appearance. Existing workspaces default to Indigo. |
| List color | Select a named color using a visible swatch and retain it in existing list records. Show the color with the list name in navigation and grouped agendas. Calendar list colors can be turned off independently. |
| Today and Calendar | Keep task entry and complete controls in place. Show daily progress for the selected agenda when it contains tasks. Distinguish planned tasks, deadlines, completed tasks, and repeat previews by shape as well as color. Keep names and counts accessible without relying on color. |
| Share and print | Use the active palette for a shared checklist image. Preserve the printer-friendly checklist. |
| Accessibility | Verify readable light and dark palette combinations, keyboard-operable controls, mobile touch targets, and layout at narrow widths with larger text. |

## Single-family typography

Kritado uses Atkinson Hyperlegible Next for app-owned text across headings, task rows, controls, the timer, widgets, reminders, and generated checklists. Size and weight distinguish titles, labels, and body text. At larger text sizes, the month title and controls may wrap without horizontal scrolling or overlapping. Checklist completion marks use geometric shapes in images and PDF output. System-owned dialogs and system glyph fallback use the platform's typography.
