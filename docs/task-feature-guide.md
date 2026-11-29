# Tasks in Kritado

Start in **Today** when deciding what to work on. Open a **list** when working on a project. Use **Calendar → Tasks** when the date matters. A task keeps its identity, notes, checklist, and completion state across these views.

## Capture a task

| What you want to do | Where to do it | What gets saved |
|---|---|---|
| Remember something quickly | Type in **Add a task** and press Enter or Add | Capture on Today or a calendar day assigns that planned date. Capture in a named list uses that list. Inbox accepts undated tasks. |
| Capture a task with context | In the composer try `Call tomorrow at 9am @Work #errands`, with an existing Work list | Inspect the recognized date, alert, list, and tag before saving. Select a recognized field to keep its words literal. Settings controls recognition and whether to retain the original title text. |
| Add several tasks | Open **New task**, enter one title per line, then review **Capture options** | The full composer accepts up to 200 lines, 500 characters per title, and 15,000 characters in the input. Recognition and task templates apply to single-title capture. Multiline capture uses the list and plan you select for the batch. |
| Resume interrupted work | Reopen the list or calendar day, or use **Drafts** | Inline drafts keep their list or date context. Task edits and the full composer also have recoverable drafts. **Save changes** commits an edit. **Cancel** discards that edit. |
| Save something from another app | Choose **Share → Kritado** on Android, iOS, or the installed Windows Store app. In Quick Add, **Capture options** also offers **Paste email or content** and **Open email or text file**. | Review the title and content, then save as a task, a journal entry, or a saved note. Saved notes appear in Journal with the `saved-note` tag. The Windows portable build accepts dropped text, links, and UTF-8 email, calendar, or text files. |

The full composer’s **Plan for** field shows whether a date will be assigned. A quick thought captured from a global shortcut can stay undated. Quick Add’s date vocabulary is limited. For an exact date, use the date picker.

## Decide what to do

| Field | Meaning | Example |
|---|---|---|
| Planned date, optional time and estimate | When you intend to do the work | Write the outline on Monday morning, allow 30 minutes. |
| Due date and optional time | The deadline | Send the finished draft by Friday at 3 p.m. |
| Reminder | A local notification request | Alert me on Thursday afternoon. Add up to four extra reminders in **Schedule → Times and alerts**. |
| Today pick | A selection for this local day | Pick the draft for Today while keeping its Friday deadline. A new recurring occurrence starts without the pick. |
| Important | A persistent flag for sorting and filtering | Flag the draft until it is delivered. |

**Today** brings together picks, plans, deadlines, reminders, overdue work, and missed plans according to the carryover preference. A task matching several groups appears once. **Calendar → Tasks** shows work selected, planned, due, reminded, or completed on the chosen date, with repeat previews where available. Switch to **Journal** to read entries on the same date. A named list shows its own tasks and sections. Choosing one task opens its editor full screen.

**Overview** on Today summarizes open work, deadlines through the next seven days, undated important work, Inbox, picks, and this week’s completions. **Suggestions** offers candidates with reasons. Add one to Today or dismiss it for that day. **Use on-device AI for related tasks** is off by default. Turning it on adds offline similarity search over English task titles. The regular overview and suggestions still use task fields. Results do not silently reschedule or complete anything.

**Select tasks** offers bulk planning, adding to Today, moving, completion, and moving to Trash. Read the selection before applying. The dialog offers up to 200 open tasks at a time. Moving a task to a different list clears its old section. Planning a task leaves its deadline independent.

## Organize and edit

On desktop, use the sidebar to switch directly between Today, Inbox, Calendar, Journal and your lists. Pin a list in its settings to keep it above other lists. Named groups, Saved filters and More views expand when you need them. On a phone, use the bottom bar for the main destinations and open **Lists** for Inbox, your lists and filters. In Journal-only home, navigation offers Journal and Calendar.

- **Lists.** Use the plus beside **Lists** to create a list. Set its color, optional group, sections, grocery mode, pinning, and sort order. Sorting includes importance, deadlines, title, newest, Today picks, and manual order. Manual ordering applies within a section. Removing a list moves its tasks to Inbox after confirmation.
- **Steps and subtasks.** Use **Checklist** for steps that belong to one task. Use a subtask when an item needs its own dates, reminders, details, or completion history. In a list, expand a parent's count to see its children. Expand a child to see the next level. Closing the parent hides the whole branch. Search and calendar can still surface a child independently.
- **All tasks.** Open **More views → All tasks** for deadlines across Inbox and every list. All-day tasks appear first on their due date, timed deadlines follow, and tasks without a due date have their own section.
- **Completed repeats.** Open **Completed → List actions → Clean up completed repeats**. Select a list, series and age, then export the selection to Markdown or move it to Trash. Restore an occurrence from Trash to bring its completion back into your history.
- **Notes and details.** Edit the title and notes directly. **Format notes** opens formatting and preview. Expand **Schedule**, **Organize**, or **Files and task actions** for dates, importance, list and section, tags, custom fields, grocery details, habits, attachments, or task actions. Recent edits can recover prior details. A history entry marked partial restores only the fields offered in the dialog.
- **Attachments.** Attach up to 25 files per task, with a 5 MiB per-file limit. Supported photos have a preview. Windows and Android offer camera and voice-note capture when permission and a suitable device are available. iOS uses system pickers. A portable workspace backup includes attachment content.
- **Reuse.** Choose **Settings → Templates → Tasks** for meeting preparation, follow-up and document review starters. Create your own or choose **Save as template** on a task. Applying a template copies its title, notes, tags and unchecked steps into an independent task. **Templates → Lists** includes grocery and chore starters.
- **Complete and recover.** Use the circle beside a task to complete it and **Undo** to reverse a recent completion. **More views → Completed** lets you revisit completed work. Tasks moved to **Trash** can be restored. Permanent deletion requires confirmation.

## Repeats, focus, and reminders

| Control | What it changes | When to use it |
|---|---|---|
| Repeat → Every and Weekly days | Every sets an interval from 1 to 99. Weekly days selects the weekdays for a weekly rule. | Set a fortnightly review or a recurring Monday/Thursday checklist. Read the next-occurrence preview before saving. |
| Count from | Scheduled date keeps a calendar rhythm. Completion calculates the next interval from when you finish. | Rent belongs to a schedule. Replacing a filter may depend on when you last changed it. |
| Stop after date and Maximum occurrences | These bound how long the series can generate successors. | Use a date for the end of a term or a count for a fixed number of sessions. |
| Missed occurrences | Keep each occurrence advances through the series in order. Advance to today or later skips past dates when generating the next scheduled occurrence. | Choose whether missed instances represent work still owed. The workspace’s Unfinished plans preference separately controls the way older plans appear on Today. |
| Pause repeat and Skip this occurrence | Pause keeps the current record and suspends successor generation. Skip advances an active series and records this occurrence as skipped. | Pause when the return date is unknown. Skip when only one occurrence should be excused. |
| Start time, Estimate and Due time | A planned start and an estimate describe intended work. The due time adds precision to the deadline. An alert has its own date and time. | A 30-minute call can be planned at 10:00, due by noon, with a separate 09:50 reminder. |
| Track as a habit | The review panel counts consecutive calendar days with a completion for the task or series, starting with today or yesterday. | Use it for a daily practice. A weekly recurrence still uses a calendar-day streak. |
| Focus minutes | A work session defaults to 25 minutes and accepts 1–180. Finish session credits elapsed whole minutes, capped at the planned session length, to the linked task. A break is five minutes. | Use an estimate for planning and the timer for recorded work. This week’s total sums focus minutes on tasks completed in the current week. |

Use **Schedule → Repeat** for daily, weekday, weekly, monthly, or yearly patterns. Set the interval, optional ending date or occurrence count, and whether the next date follows the schedule or completion. Weekly patterns can select weekdays. Pausing and skipping are distinct actions. Before rescheduling, review the proposed date and scope. Calendar projections help you plan future work. Completion-based projections are tentative. Completing or skipping creates the next eligible occurrence. Undo removes a generated successor only if it still matches the one that was created, preserving later edits.

Under **Settings → Tools → Focus and review**, start a timed work session, optionally associate it with a task, or start a five-minute break. Finishing a linked work session records elapsed focus minutes. The same panel provides completion and habit summaries. A focus session and a task’s planned duration serve different purposes.

Reminders run on the device. Check the app’s notification settings, quiet hours, and OS permission when an alert appears late or is absent. Windows can show reminders from its notification-area process and offers an optional scheduled wake after quitting. Android depends on its local notification and alarm permissions. Missed reminder review is available on Windows and Android. The iOS preview schedules upcoming notifications within the system budget and currently omits missed-reminder review and notification actions. Timestamps use local device time.

## Search and widgets

**Search tasks** searches task titles, notes, list names, tags, and steps. Search from a named list or Inbox starts with that list selected. Open **Filters** to change the list, status, or **Important only** setting, or to save a named filter. The collapsed row shows how many filters are active. Available statuses include open, completed, planned or due, and suggested for Today. Search in Journal opens entry search.

**Settings → Tools → Task widget** opens a Windows desktop checklist or requests an Android launcher widget. Choose Today, a named list, or a saved filter. Tap an open task row to complete it. A completed row from a saved filter opens that task. Today includes picks, plans, due or overdue work, reminders, and earlier plans when carryover is visible. Saved **Planned or due** filters require an open task with a plan or deadline. A saved **Suggested for Today** filter omits existing Today picks and tasks already planned for today or later. Important, undated, previously planned, or soon-due work can qualify.

The checklist widget favors Today picks, then importance, deadline, and creation order. Android adjusts the number of rows to the widget height. Windows shows up to twelve. Android and iOS also offer separate **Add task** and **Write journal** home-screen widgets. Tapping either opens its editor directly. Capture widgets keep task titles and journal text off the home screen.

### Keyboard and system shortcuts

- In a task workspace, press **N** outside a text field or dialog for the full composer. **Ctrl+K** (or **⌘K** on a connected keyboard) searches the current workspace.
- In a focused calendar grid, **Left/Right** move one day, **Up/Down** move one week, and **Home/End** move to the first or last day of that displayed week. Activate the focused date to open its agenda. **Escape** on a selected day returns to the grid.
- In Windows, right-click the taskbar icon for **Quick Add** or **Today**. The notification-area menu also offers capture and the task widget. On Android, long-press the app icon for Quick Add, or add the **Kritado Quick Add** tile through the system Quick Settings editor. These shortcuts bring you into Kritado to finish capture. [Windows shortcuts](../windows/Program.cs) · [Android Quick Settings tile](../android/src/app/kritado/planner/QuickAddTile.java)

## Share, export, or move work

| Goal | Action | Contents and limits |
|---|---|---|
| Send someone a checklist | In **List actions → Share tasks**, select the day or list. **Share PDF** creates a document and opens the system share sheet. **Print / PDF** opens print preview. Text, clipboard and PNG are also available. | Shares task titles and completion state. For PNG, choose the page to share from a long list. Each page holds up to 30 tasks. Print and PDF include up to 1,000 tasks. |
| Keep detailed notes outside the app | In the task editor choose **Export saved task**, or in Settings choose **Export tasks with notes** | TXT preserves multiline notes. Markdown groups tasks by list. Both include checklist steps, task details, and attachment names. Save pending edits before exporting. |
| Exchange task rows | Use **Settings → Backups and imports** for CSV export or CSV/TXT import | CSV requires a Title or Task column. Plain text uses one title per line. The import preview reports duplicates and proposed records before saving. CSV exchanges selected fields. Use a workspace backup for a full restore. |
| Put a task on a calendar | Open **Schedule → Add to Calendar** in the task editor | Review event title, timing, optional notes, and alert. Open the system calendar flow or save an iCalendar file. The external calendar owns the resulting event. Later edits are independent. |
| Bring calendar items into Kritado | Choose **Import calendar file** in Settings | Review the Inbox tasks, skipped entries, duplicates, and lost details before confirming. Supported calendar UIDs prevent repeated imports of the same event. |
| Move the whole workspace | Export a workspace backup in Settings and restore it on the destination | JSON includes tasks, journals, attachments, and other workspace records. Optional protected backup encrypts the file with a passphrase. A restore replaces the destination workspace after review and confirmation. Keep a copy of the existing workspace first. |

Windows and Android offer **Copy task link** for a link to the task on the same device. Windows requires the optional link handler to be enabled. The Android app also accepts supported shares from other apps. Kritado does not provide a shared assignment inbox or continuously mirror edits to an external calendar.

## Verification and implementation references

| Evidence | What it covers |
|---|---|
| Windows native WebView passes in this review | Focused navigation, inline draft recovery, reminder-only day membership, bulk/share scope, planning modes, keyboard calendar navigation, rollover and repeat previews, protected-backup handling, and native widget selection. The saved-filter widget check exercises open/completed exclusions and the seven-day suggestion boundary. |
| Android emulator pass in this review | The native widget selector passed the same Today and saved-filter tests as Windows, including reminders, carryover, the seven-day suggestion cutoff, and completion exclusions. This exercised the widget data source. Testing launcher pinning and sizing requires a launcher. |
| iOS and physical-device checks | iOS integration and simulator checks are documented separately. Device permissions, actual reminder delivery, external calendar completion, and printer/PDF availability depend on the host. |

- Shared task and calendar behavior, including recurrence, day grouping, and prioritization. [Task model](../app/model.js), [agenda selection](../app/agenda.js), [overview and suggestions](../app/planning.js)
- Capture, editing, drafts, import, export, and system interactions. [App workflows](../app/app.js), [draft handling](../app/drafts.js), [task details and import](../app/phase1.js), [export formats](../app/handoff.js)
- Native widget selection and platform-specific evidence. [Windows widget](../windows/WidgetSource.cs), [Android widget](../android/src/app/kritado/planner/WidgetSource.java), [verification runner](../scripts/verify.mjs), [platform checks](platform-parity.md), [iOS simulator checks](ios-verification.md)
