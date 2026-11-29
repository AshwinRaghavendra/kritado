# Task app replacement research

Research snapshot: November 19, 2026.

For a later comparison with the implemented app, see the [November 28 Microsoft To Do switcher gap analysis](microsoft-todo-switchers.md).

## Purpose and status

Research Microsoft To Do's current capabilities, user pain points, and the feature space for a replacement before implementation.

The strongest opportunity is a simple, dependable task app with reliable reminders, predictable scheduling, and an easy exit path for users' data. This is an inference from the research, not an accepted product decision.

Sources include Microsoft documentation, user discussions, and the official feature sets of Todoist, TickTick, Things, Apple Reminders, Tasks.org, and Vikunja.

This is a comprehensive planning inventory for a personal and shared task app, not an exhaustive inventory of every task-management product or a commitment to build every feature. It includes existing To Do functionality, capabilities elsewhere in the market, and proposed requirements. User reports establish problems worth investigating; they do not establish how frequently those problems occur.

No application implementation is authorized by this document. Scope, architecture, and acceptance criteria remain to be decided.

## 1. Pain points users have today

| Pain point | Evidence and distinction | Implication for our planning |
|---|---|---|
| Losing a trusted app and workflow | Microsoft confirms retirement across platforms. Personal accounts cannot move to Planner; existing tasks will not migrate there. [Microsoft announcement](https://support.microsoft.com/en-us/planner/to-do-to-planner) | Continued usability, portability, and maintenance need to be product requirements. |
| Unclear data migration | Microsoft's retirement export instructions, supported data, and limitations are still pending. An export will not necessarily import elsewhere. [Export guidance](https://support.microsoft.com/en-us/planner/to-do-to-planner) | Import preview, field mapping, loss reporting, and repeatable imports matter. We cannot promise full migration fidelity yet. |
| Tasks appear inconsistent across devices | Users report different task counts, stale lists, and tasks reappearing after signing in again. This does not prove permanent deletion. [User reports](https://www.reddit.com/r/microsofttodo/comments/1muz14r/inconsistent_and_missing_tasks/) | Show whether changes are saved locally, waiting to sync, synchronized, or failing. Provide recovery. |
| Missed recurring tasks become hard to notice | Users describe a missed occurrence remaining overdue while the next day's expected occurrence is absent. [Recurrence discussion](https://www.reddit.com/r/microsofttodo/comments/1sye0r7/microsoft_to_do_repeating_tasks_not_rolling_over/) | Specify missed-occurrence behavior separately for chores, habits, bills, and scheduled obligations. |
| My Day and Today mean different things | Microsoft documents My Day as a fresh daily selection; unfinished tasks remain saved and can be suggested again. Some users want overdue tasks automatically included. [Documented behavior](https://support.microsoft.com/en-us/todo/plan-and-connect-with-microsoft-to-do), [user requests](https://www.reddit.com/r/microsofttodo/comments/1ux297w/what_did_you_need_that_microsoft_to_do_could_not/) | Distinguish tasks due today from tasks selected for today. Decide carryover explicitly. |
| Reminders can fail silently | Microsoft documents notification permissions, Android suppression, and third-party interference. [Reminder troubleshooting](https://support.microsoft.com/en-au/todo/troubleshoot-reminder-issues-in-microsoft-to-do-for-android) | Include permission checks and notification diagnostics. State platform delivery limits accurately. |
| Recurring schedules lack needed flexibility | Users request rules such as the last weekday or first Monday of a month. Microsoft supports custom recurrence, but its general help page does not establish every advanced rule available. [User requests](https://www.reddit.com/r/microsofttodo/comments/1ux297w/what_did_you_need_that_microsoft_to_do_could_not/), [documented recurrence](https://support.microsoft.com/en-us/todo/add-due-dates-and-reminders-in-microsoft-to-do) | Evaluate concrete recurrence examples instead of a checkbox labelled custom recurrence. |
| Planning lacks a useful calendar overview | Users request a month overview, calendar placement, and easier coordination with other work systems. [User discussion](https://www.reddit.com/r/microsofttodo/comments/1ux297w/what_did_you_need_that_microsoft_to_do_could_not/) | Evaluate calendar views and time blocking without making calendar setup mandatory. |
| Capture takes too many interactions | Users describe mobile suggestions getting between opening the app and entering a task. [Capture feedback](https://www.reddit.com/r/microsofttodo/comments/1ux297w/what_did_you_need_that_microsoft_to_do_could_not/) | Fast capture should work directly from the keyboard, widget, and system share menu. |
| Recovery is difficult to discover | Users describe difficulty finding accidentally completed tasks. Microsoft's documented deleted-task recovery uses Outlook. [User feedback](https://www.reddit.com/r/microsofttodo/comments/1ux297w/what_did_you_need_that_microsoft_to_do_could_not/), [recovery instructions](https://support.microsoft.com/en-us/todo/create-edit-delete-and-restore-tasks) | Immediate undo, recently completed, and an accessible trash view deserve explicit consideration. |
| Platform behavior differs | Natural-language entry has documented platform/language restrictions; rich-text notes are documented as web-only; shared-list notifications are documented for Windows, Android, and iOS. [Smart entry](https://support.microsoft.com/en-us/todo/smart-due-date-reminder-recognition-in-microsoft-to-do), [formatting](https://support.microsoft.com/en-us/todo/add-steps-importance-notes-tags-and-categories-to-your-tasks), [notifications](https://support.microsoft.com/en-us/todo/get-notifications-for-shared-lists) | Maintain a platform capability matrix and define which differences are acceptable. |
| Sharing has account boundaries | Microsoft documents sharing between personal accounts or accounts within the same workplace/education organization. [Sharing documentation](https://support.microsoft.com/en-us/todo/create-and-share-lists) | Decide whether households and collaborators can participate independently of their identity provider. |
| Email integration has hidden limits | Flagged-email integration initially includes up to 100 recent flagged messages from the preceding 30 days. Shared mailboxes and folders are unsupported. [Microsoft documentation](https://support.microsoft.com/en-au/todo/using-microsoft-to-do-with-flagged-email-from-outlook) | Define supported mailbox types and import scope visibly. |
| Accumulated history can become cumbersome | Users report sluggishness with many completed tasks and difficulty navigating large histories. These are reports, not measured benchmarks. [User discussion](https://www.reddit.com/r/microsofttodo/comments/1muz14r/inconsistent_and_missing_tasks/) | Validate performance with years of recurring-task history, not just a small demo list. |
| Subscription changes undermine value | Todoist users report leaving after price changes or objecting to paying for features they do not use. Other users still find it valuable. [User discussion](https://www.reddit.com/r/todoist/comments/1sthn82/cancelled_my_subscription_after_8_long_years_today/) | Pricing, free capabilities, and ongoing hosting costs need a deliberate model. |

Missing capability, confusing behavior, and broken behavior require different solutions. A task disappearing from My Day can be intentional daily reset behavior; inconsistent task counts across clients are a different problem.

## 2. Microsoft To Do replacement baseline

Availability can depend on platform and account type.

| Area | Documented capabilities |
|---|---|
| Task lifecycle | Create, rename, complete, reopen, delete, bulk delete, deletion confirmation, and recovery through Outlook. [Task management](https://support.microsoft.com/en-us/todo/create-edit-delete-and-restore-tasks) |
| Task details | Checklist steps, step completion counts, importance/star, notes, hashtags, Outlook categories; web documentation also covers rich-text notes. [Task details](https://support.microsoft.com/en-us/todo/add-steps-importance-notes-tags-and-categories-to-your-tasks) |
| Dates and reminders | Due dates, reminder date/time, common date shortcuts, daily/weekday/weekly/monthly/yearly/custom repetition. [Scheduling](https://support.microsoft.com/en-us/todo/add-due-dates-and-reminders-in-microsoft-to-do) |
| Smart entry | Recognize dates, reminder times, and recurrence in task titles; correct recognition, disable it, and retain/remove recognized text. Documented platform and language restrictions apply. [Natural-language entry](https://support.microsoft.com/en-us/todo/smart-due-date-reminder-recognition-in-microsoft-to-do) |
| Attachments | Images, documents, and other files; Microsoft documents a 25 MB limit per task and access to files added through Outlook Tasks. [Attachments](https://support.microsoft.com/en-us/todo/add-files-to-your-tasks) |
| Lists and groups | Create and rename lists, organize lists into groups, and duplicate lists on Windows/web. [Groups](https://support.microsoft.com/en-us/todo/organize-your-lists), [duplication](https://support.microsoft.com/en-us/todo/duplicating-lists-on-windows-and-web) |
| Organization | Move tasks between lists, select multiple tasks, drag to reorder, and sort by importance, due date, My Day membership, alphabetically, or creation date. [Moving](https://support.microsoft.com/en-us/todo/move-tasks-between-or-within-lists), [sorting](https://support.microsoft.com/en-us/todo/sort-and-search-in-lists) |
| Search | Search across task titles, steps, tags, and notes. [Search documentation](https://support.microsoft.com/en-us/todo/sort-and-search-in-lists) |
| Daily planning | My Day, daily selection, suggested tasks, and preservation of unfinished tasks in their underlying lists. [Daily planning](https://support.microsoft.com/en-us/todo/plan-and-connect-with-microsoft-to-do) |
| Built-in views | My Day, Important, Planned, All, Completed, Assigned to me, Flagged Email; Microsoft also documents Due Today in the Outlook experience. [Outlook task views](https://support.microsoft.com/en-us/outlook/calendar/manage-tasks-with-to-do-in-outlook) |
| Collaboration | Shared lists, invitation links, restrict new membership, stop sharing, task assignment, and selected activity notifications. [Sharing](https://support.microsoft.com/en-us/todo/create-and-share-lists), [assignment](https://support.microsoft.com/en-us/todo/assign-tasks-in-shared-lists), [activity](https://support.microsoft.com/en-us/todo/get-notifications-for-shared-lists) |
| Microsoft integration | Outlook tasks, flagged-email tasks, source-email links, and tasks assigned through Planner. [Outlook integration](https://support.microsoft.com/en-us/todo/plan-and-connect-with-microsoft-to-do), [Microsoft's app listing](https://play.google.com/store/apps/details?id=com.microsoft.todos) |
| Access and personalization | Desktop/mobile/web access, synchronization, account switching on documented platforms, widgets, keyboard shortcuts, themes, dark mode, and emoji list personalization. [Accounts](https://support.microsoft.com/en-au/todo/using-multiple-accounts-with-microsoft-to-do), [shortcuts](https://support.microsoft.com/en-us/todo/using-keyboard-shortcuts-in-microsoft-to-do), [app listing](https://play.google.com/store/apps/details?id=com.microsoft.todos) |
| Other workflows | Printing and emailing lists are existing capabilities referenced in Microsoft's comparison with Planner. Their replacement equivalents are not currently planned there. [Microsoft comparison](https://support.microsoft.com/en-us/planner/to-do-to-planner) |

Validate baseline behavior on actual clients before calling the eventual product feature-compatible. Documentation alone cannot establish every platform detail.

## 3. Capabilities worth studying in other apps

These provide concrete references for feature design.

| Product | Relevant capabilities |
|---|---|
| Todoist | Projects and sections, subtasks, labels, saved filters, priorities, deadlines, task duration, list/board/calendar/table layouts, comments, attachments, reminders, templates, and productivity history. [Official feature documentation](https://www.todoist.com/help/todoist/features) |
| TickTick | Multiple reminders, persistent reminders, calendar views, time-zone support, list/board/timeline layouts, global capture shortcut, voice entry, habits, Pomodoro, Eisenhower matrix, and statistics. Some capabilities have platform restrictions. [Official features](https://ticktick.com/features) |
| Things | Separate start dates and deadlines; Today, Upcoming, Anytime, and Someday; project headings and structured personal planning. [Scheduling model](https://culturedcode.com/things/support/articles/2803579/), [features](https://culturedcode.com/things/features/) |
| Apple Reminders | Time/location alerts, subtasks, attachments, Siri and system capture, recently deleted recovery, calendar creation, messaging-context reminders, and grocery organization. [Official guide](https://support.apple.com/en-us/102484), [list organization](https://support.apple.com/en-ie/119953) |
| Tasks.org | Offline use, multiple synchronization options, advanced recurrence, recurrence end conditions, and repeating from either the due date or completion date. Its documentation explicitly shows that different sync providers preserve different fields. [Recurrence](https://tasks.org/docs/recurrence/), [sync compatibility](https://tasks.org/docs/sync/) |
| Vikunja | Open source, self-hosting, shared projects, assignments, subtasks, quick-entry syntax, and list/table/Kanban/Gantt views. [Official features](https://vikunja.io/features/), [hosting options](https://vikunja.io/) |

## 4. Comprehensive candidate feature inventory

This is the candidate universe. Existing features above supply the baseline; everything beyond that remains a proposal.

| Domain | Features and behaviors to evaluate |
|---|---|
| Capture | Inline task entry; dedicated inbox; global shortcut; quick-entry window; multiline paste; bulk creation; natural-language dates; recognition preview and correction; voice dictation; mobile share target; browser capture; email-to-task; widgets; camera/image capture; optional OCR under the release phase criteria. |
| Task content | Title; plain/rich/Markdown description; URLs; attachments and previews; checklist steps; independently scheduled subtasks; nested subtasks; comments; voice notes; custom fields; task links/backlinks; creation/modification/completion timestamps. |
| Task lifecycle | Complete/reopen; cancel; skip; defer; duplicate; move; convert checklist step into task; bulk edits; undo/redo; soft deletion; restore; archive; permanent deletion; activity history; version recovery. |
| Organization | Lists/projects; folders/groups; sections/headings; tags; colors/icons; favorites; manual ordering; configurable sorting/grouping; templates; archived projects; work/personal separation; multiple accounts; optional combined views. |
| Daily planning | Selected-for-today list; due-today list; overdue view; configurable carryover; daily reset time; suggestions; evening section; tomorrow planning; weekly review; waiting-for; next actions; someday/maybe; unscheduled work. |
| Dates and scheduling | Date-only deadlines; exact-time deadlines; start/available dates; planned work date; estimated duration; scheduled work blocks; all-day tasks; time zones; floating local times; rescheduling; date shortcuts; working hours; locale-specific calendars. |
| Recurrence | Every N days/weeks/months/years; selected weekdays; nth weekday; last day/weekday of month; completion-based intervals; fixed schedules; start/end dates; occurrence count; skip/pause/resume; exceptions; holiday handling; overdue policies; next-occurrence preview; checklist reset rules; occurrence history. |
| Reminders | Absolute and relative reminders; multiple reminders; default reminders; recurring alerts; snooze; complete from notification; persistent/urgent alerts where supported; email reminders; location alerts; daily digest; quiet hours; per-list settings; cross-device dismissal; permission checks; diagnostic notification. |
| Views and search | List; compact list; board; agenda; day/week/month calendar; table; timeline/Gantt; global search; completed/archive search; structured filters; saved smart lists; AND/OR/NOT conditions; customizable columns; task counts; search highlighting. |
| Calendar behavior | Display external events; display tasks on calendars; drag to schedule; duration editing; calendar subscription; one-way export; two-way integration; conflict handling; recurring-instance mapping; prevent duplicate events; distinguish deadlines from work blocks. |
| Collaboration | Shared lists/projects; invitations; membership approval; revoke invitations; owner/editor/viewer roles; assignment; assignment acceptance; comments/mentions; activity feed; notification preferences; ownership transfer; leave/remove member; guest access; private personal priority; shared task priority. |
| Household workflows | Groceries; quantity/unit; categories or aisles; recently purchased items; reusable shopping lists; shared chores; rotating assignments; recurring maintenance; household templates; easy capture while shopping; offline access in stores. |
| Focus and productivity | Focus mode; timer/Pomodoro; stopwatch; time estimates; actual time tracking; daily capacity; completion history; weekly summaries; habit tracking; streaks; vacation mode; optional gamification; optional Eisenhower matrix. |
| Integrations and automation | Outlook/Gmail capture; calendar providers; Teams/Slack capture; browser extensions; system shortcuts; task deep links; public API; webhooks; automation rules; CLI; CalDAV/iCalendar interoperability; integration permissions and revocation. |
| Offline and synchronization | Offline reading/writing/search; durable local saves; background synchronization; explicit pending/error state; retry; reconnect recovery; concurrent edits; conflicting moves; deletion conflicts; duplicate prevention; attachment sync; initial sync; device replacement; supported-client compatibility. |
| Migration and portability | Microsoft To Do import; other-app imports; CSV/JSON/text/iCalendar options; import preview; field mapping; preserve dates and time zones; preserve steps/notes/files/recurrence where available; duplicate detection; resumable imports; reconciliation report; full export; documented schema; backup/restore. |
| Privacy and account control | Accountless local use; optional cloud account; supported identity providers; authentication recovery; device/session management; app lock; notification-content privacy; encryption requirements; optional end-to-end encryption; telemetry controls; data export/deletion; retention rules; self-hosting. |
| Accessibility and localization | Keyboard-only operation; screen readers; logical focus; non-color status cues; high contrast; scalable text; reduced motion; configurable density; large touch targets; remappable shortcuts; localization; right-to-left layouts; regional date/time formats; configurable first weekday. |
| Platform integration | Windows/macOS/Linux; web/PWA; Android/iOS; tablet layouts; widgets; notification actions; system share menu; app shortcuts; tray/menu-bar presence; optional always-on-top window; multiwindow; deep links; watch support; installation and update paths. |
| Appearance and interaction | Light/dark/system theme; list colors/backgrounds; typography/density; sounds/haptics; configurable start screen; hide unused features; gesture settings; predictable drag-and-drop; discoverable menus; completion animation controls. |
| Reliability and operation | Startup and interaction performance; large-history performance; crash recovery; storage limits; backup integrity; service health; diagnostics; accessible support; update rollback; data/schema migration; hosting cost; billing transparency; maintenance and shutdown policy. |

## 5. Domain distinctions

- Checklist step vs. subtask: a checkbox inside a task versus a task with its own dates, reminders, and assignee.
- Due date vs. planned date: when something must be finished versus when the user intends to work on it.
- Recurring task vs. recurring reminder: repeated work versus repeated prompting about the same work.
- Completion vs. skipping: doing the work versus deliberately missing an occurrence.
- Calendar subscription vs. two-way sync: displaying information versus permitting changes in both systems.
- Backup vs. sync: recovering an earlier state versus distributing the current state.

## 6. Behavioral cases to settle before implementation

Feature names are insufficient. These examples should become specification scenarios, followed by verification after implementation.

| Scenario | Required decision |
|---|---|
| Yesterday's selected task is unfinished | Clear the daily selection, carry it forward, or use a user preference? |
| A daily routine is missed for three days | Keep one overdue occurrence, create three occurrences, or skip to today? |
| Water plants every seven days is completed late | Count from the original schedule or the completion date? |
| A monthly task falls on the 31st | Skip shorter months or use their final day? |
| Two offline devices complete the same recurring task | How do we ensure only one next occurrence is created? |
| One person edits a task while another deletes it | Which state wins, what is retained, and how can it be recovered? |
| A reminder is set for 9 a.m. and the user travels | Follow local time or preserve the original time zone? |
| An imported feature cannot be represented | Preserve original metadata, warn, transform it, or reject the import? |
| A collaborator loses access while offline | What happens to cached content and unsynchronized edits? |
| The hosted service shuts down | What continues working, and how can users move their complete data? |

## 7. Microsoft integration and migration constraints

Microsoft confirms that To Do apps retire on June 30, 2027, including personal accounts. The underlying service, APIs, and synchronization support retire on separate, later timelines whose dates were not announced in the researched guidance. App retirement does not itself schedule existing task data for deletion. [Retirement notice](https://support.microsoft.com/en-us/planner/to-do-to-planner)

Microsoft Graph currently exposes task lists, tasks, checklist items, source links, and incremental change tracking. That makes an import or transitional integration plausible, but does not establish full fidelity for every app feature. Its separate retirement timeline also makes it unsuitable as an unquestioned permanent dependency. [Graph overview](https://learn.microsoft.com/en-us/graph/api/resources/todo-overview?view=graph-rest-1.0), [task resource](https://learn.microsoft.com/en-us/graph/api/resources/todotask?view=graph-rest-1.0)

Microsoft had not finalized its retirement export format, supported data, or limitations in the researched guidance. Migration promises must wait for verified input formats and client/API behavior.

## 8. Release phases

1. **Standalone app.** Deliver the features that work without sign-in or sync.
2. **Cross-device sync and optional on-device models.** Sync one user’s workspace across devices. Evaluate model-dependent features here unless they meet the lightweight offline criteria for Phase 1.
3. **Integrations.** Connect with external apps and services, including the phone calendar.

See the [release phases](../release-phases.md) for feature placement and exit criteria.

## 9. Next planning artifact

See the [storage, sync, and calendar design](../storage-sync-calendar.md) for the proposed offline model, provider options, and performance targets.

Assign each candidate a user need, evidence, expected behavior, platform scope, priority, and acceptance criteria. Define expected behavior before implementation, then verify changes against the specification after implementation. Do not use TDD.

Outstanding product decisions include the initial audience, launch platforms, essential personal workflows, open-source and self-hosting requirements, pricing, and the boundary between personal tasks and team project management.

## 10. Additional platform features to consider

These ideas reuse the operating system and the existing task, reminder, or file workflows. The order reflects how much friction each can remove before sync.

| Idea | Platforms and smallest useful version | Reference |
|---|---|---|
| Quick Settings capture | **Android.** A user-added Quick Settings tile opens the existing Quick Add draft over the normal app entry point. Good for a thought that would otherwise be lost while switching apps. | [Android Quick Settings tiles](https://developer.android.com/develop/ui/views/quicksettings-tiles), [Tasks.org tile code](https://github.com/tasks/tasks/blob/a79b55c544853bb1b3345ceb310559e883f48902/app/src/main/java/org/tasks/widget/TileService.kt) |
| Paste a link as a task | **Windows and Android.** An explicit paste action takes the selected text and detects an HTTPS link. Keep the link with the task and let the user edit its title. Fetching page metadata or running a browser extension can follow the basic capture path. | [OpenTodo page capture](https://open-todo.app/capture/), [Joplin Web Clipper](https://joplinapp.org/help/apps/clipper/) |
| Photo picker for attachments | **Android and iOS.** A dedicated Photo option opens the system media picker. Keep the existing file picker for documents. Android and iOS grant access to the selected media. | [Android Photo Picker](https://developer.android.com/training/data-storage/shared/photopicker), [Apple Photos picker](https://developer.apple.com/documentation/photosui) |
| Focus end alert | **Windows and Android.** Reuse the existing native reminder scheduler for the persisted focus-session end time. Windows can deliver while Kritado is in the tray. The future iOS host can schedule a local notification. | [OpenTodo focus mode](https://open-todo.app/docs/focus/), [TickTick features](https://ticktick.com/features), [Apple local notifications](https://developer.apple.com/documentation/usernotifications/scheduling-a-notification-locally-from-your-app) |
| Windows Share picker | **Windows.** Share the selected text or a checklist image into the Windows share sheet. Keep the current copy and save actions available. Desktop Win32 interop can show the picker for the existing app window. | [Microsoft desktop sharing](https://learn.microsoft.com/en-us/windows/apps/develop/windows-integration/integrate-sharesheet-send) |
| Import a calendar or task file | **Windows and Android.** Let the user choose an iCalendar file and preview events or tasks before adding. Map supported dates, alerts, and recurrence. Report unsupported fields and use the source UID to flag duplicates. Use the same mapping with Files on iOS. | [iCalendar RFC](https://www.rfc-editor.org/rfc/rfc5545.html), [Tasks.org VTODO model](https://github.com/tasks/tasks/blob/a79b55c544853bb1b3345ceb310559e883f48902/kmp/src/commonMain/kotlin/org/tasks/icalendar/VTodo.kt) |
| Taskbar actions and task links | **Windows.** Add Quick Add and Today to a Jump List after the app can route a second launch to the current instance. A separately registered task link could open the right task from a calendar event or document on the same device. | [Windows Jump Lists](https://learn.microsoft.com/en-us/windows/apps/develop/windows-integration/jump-list), [Current Windows launcher](../../windows/Program.cs) |
| Local backup reminders | **Windows and Android.** Remind users to export after a chosen interval and show the last successful export. Start with the existing file pickers. Automatic writes into a chosen folder need separate consent, permission recovery, and retention behavior. | [Diarium backup and export](https://diariumapp.com/help), [Android document picker](https://developer.android.com/training/data-storage/shared/documents-files) |
| Device automation | **Android and iOS.** Explore a Tasker action and an Apple App Intent for creating a task with title and date. Keep the first action narrowly scoped and avoid putting task text on a lock-screen action. | [Tasks.org Tasker plugins](https://tasks.org/docs/tasker/), [Apple App Intents](https://developer.apple.com/documentation/appintents/getting-started-with-the-app-intents-framework) |
| Text capture from the system scanner | **iOS on the Mac build.** Use VisionKit on supported devices to select text from a label, receipt, or printed checklist and review it as an editable task draft. Offer ordinary text sharing and paste on other devices. | [Apple VisionKit scanner](https://developer.apple.com/documentation/visionkit/scanning-data-with-the-camera), [Diarium capture patterns](https://diariumapp.com/help) |

After the four 1.3 handoffs, the most immediate candidates are the Quick Settings tile, explicit paste-as-task, and a focus end alert. Prototype calendar-file import separately because recurrence, time zones, and duplicate detection need format fixtures.

## 11. Crowdsourced feature requests

Research snapshot from November 19, 2026. This backlog draws on public posts from Microsoft To Do, Todoist, TickTick, Things, Tasks.org, Joplin, and Apple Reminders communities. Each row describes a user workflow and a possible Kritado response. The sample favors people who post publicly, and several sources describe older releases. Links are evidence of the reported need at the time. Priority reflects fit with Kritado, how often the workflow comes up, and the size of the first useful change. The sample cannot estimate demand across the full user base.

The baseline is Kritado 1.3.0 on Windows and Android. Phase 1 candidates work locally. Phase 2 covers personal cross-device sync. Phase 3 covers ongoing external integrations. Proposed behavior below is a starting point for specification and testing. [Current app](../../README.md), [phase boundaries](../release-phases.md)

| ID | What users are trying to do | Kritado today | Proposed behavior and priority | Public requests |
|---|---|---|---|---|
| FR-01 | Scan today's work by context, such as Work, Home, or Shopping. Date and priority alone make a mixed list hard to scan. | Today groups items by schedule and completion. Named lists and saved filters exist. | **Phase 1 · first.** Add a remembered **Group by list** option in Today. Show each task once and keep late or time-sensitive items identifiable in each group. | [Microsoft To Do list grouping](https://learn.microsoft.com/en-us/answers/questions/5618421/why-can-you-not-sort-by-list-in-to-do-my-day-or-pl), [TickTick grouping request](https://www.reddit.com/r/ticktick/comments/1q6z8pg/new_features_we_got_vs_the_ones_we_keep_asking_for/) |
| FR-02 | Arrange untimed work in the order it should happen. Calendar ordering can stay fixed even when the user reorders the list. | Tasks can be reordered in a list and replanned in the editor or in bulk. The calendar has no direct reorder or move gesture. | **Phase 1 · first.** Reorder items within a day. Move tasks between days in Week view and update their planned date. Preserve deadlines and reminders, offer Undo, and give touch and keyboard users an equivalent move action. Apply FR-03 rules when moving repeating items. | [TickTick untimed ordering discussion](https://www.reddit.com/r/ticktick/comments/1tu2tif/what_features_do_you_wish_ticktick_had/), [Todoist calendar ordering](https://www.reddit.com/r/todoist/comments/1wy4vx4/sorting_tasks_with_same_start_time_in_calendar/) |
| FR-03 | Move one recurring task, such as this month's appointment, while keeping the usual date for later months. | Kritado supports repeat rules, future previews, and skipping the current occurrence. There is no explicit occurrence-only reschedule. | **Phase 1 · first.** Offer **This occurrence** and **This and future occurrences** where scope matters. Moving this month's task keeps next month's original anchor and preserves completion history. Show which reminders move before saving. Define collisions with the next scheduled occurrence before enabling calendar drag for repeats. | [Todoist postpone workaround](https://www.reddit.com/r/todoist/comments/1nwvxwh), [Microsoft To Do series edits](https://learn.microsoft.com/en-gb/answers/questions/5338933/microsoft-todo-how-can-i-update-all-occurrences-of) |
| FR-04 | See and check more tasks on the home screen. Some users treat the widget as their main task surface. | The widgets support checking off tasks and opening existing views or lists. Row counts are fixed. | **Phase 1 · next.** On Android, show more compact rows when widget dimensions and host limits allow. Keep a predictable path to the rest of the list. Verify resize and check-off on representative launchers. Review Windows widget sizing separately. | [Tasks.org widget row limit](https://github.com/tasks/tasks/issues/4482), [Todoist widget workflow](https://www.reddit.com/r/todoist/comments/1wl62ja/year_2_of_asking_for_better_widgets/) |
| FR-05 | Estimate how full a day is without assigning every task a start time. Users work around this with duration tags and manual totals. | A task can store duration with a planned date. Today has no planned workload total. | **Phase 1 · next.** Let users estimate untimed and unscheduled tasks. Show the total estimated time and count of unestimated tasks for the visible day. Count a task once when it is both due and planned that day. | [Todoist community feedback](https://www.reddit.com/r/todoist/comments/1h7y57e/), [TickTick time estimates](https://www.reddit.com/r/ticktick/comments/1mmi2x4/feature_suggestion_task_time_estimation/) |
| FR-06 | Check off a subtask while scanning a parent task. Opening a different screen for every item adds friction. | Kritado supports checklist steps and child tasks. Child tasks show parent context and can be opened from the parent's detail view. | **Phase 1 · validate.** Let users expand a parent's checklist in place and complete items with Undo. Check whether testers need checklist steps, dated child tasks, or both before designing the control. | [Todoist inline subtasks and parent context](https://www.reddit.com/r/todoist/comments/1h7y57e/) |
| FR-07 | Fit a habit into a different slot each day and still get streak credit. Shift workers described a daily replanning workflow. | A repeating task can be tracked as a habit and contribute to its streak. | **Phase 1 · validate after FR-03.** Allocate a slot to today's habit occurrence and keep future repeat dates and streak identity intact. Test it with a variable shift schedule. | [TickTick habit scheduling discussion and follow-up](https://www.reddit.com/r/ticktick/comments/1j681gs/we_really_still_cant_schedule_our_habits_in_the/) |
| FR-08 | Bring an existing task history along when switching apps. Users ask for complete, machine-readable exports. | Kritado has a local JSON backup and restore, plus CSV and text import with a preview. There is no dedicated Microsoft To Do importer. | **Phase 1 · format dependency.** When a verified export sample is available, preview which lists, tasks, steps, dates, repeats, and history can be imported. Explain any field losses and flag duplicates before writing. Provider API imports belong in Phase 3. | [Microsoft To Do export request](https://techcommunity.microsoft.com/discussions/to-do/a-tool-for-exporting-all-to-do-items-to-a-data-file-such-as-csv-or-json/3904223) |
| FR-09 | Keep private or work material on selected devices. Joplin users describe juggling profiles and manual imports to control where content goes. | All data is local. Phase 2 proposes one person's workspace synced through chosen storage. | **Phase 2 · discovery.** Confirm whether users need workspace separation, selective list sync, or an attachments-on-demand option. Establish data visibility and behavior when a device scope changes before promising selective sync. | [Joplin selective sync request](https://discourse.joplinapp.org/t/split-sync-by-tags/39948) |
| FR-10 | Plan tasks around existing appointments. Users also want their calendar edits preserved when linked tasks change. | The calendar shows Kritado tasks. Add to Calendar hands a copy to the calendar editor or saves an iCalendar file. | **Phase 3 · lead integration candidate.** Show selected external calendars as read-only overlays, with event names hidden on request. Define ownership, update rules, and provider coverage before linking editable events. | [TickTick calendar events](https://www.reddit.com/r/ticktick/comments/1tu2tif/what_features_do_you_wish_ticktick_had/), [Things time-blocking request](https://www.reddit.com/r/thingsapp/comments/1w3vdi6/list_of_things_things_4_should_have_megathread/), [Tasks.org placement and external edits](https://github.com/tasks/tasks/issues/3154) |
| FR-11 | Share a running checklist with another person. A screenshot or export is useful for a one-time handoff. | Kritado can share text or an image of a checklist. | **After personal sync · separate scope.** Start discovery with two people checking off a small household list. Specify invitations, offline concurrent edits, membership changes, and recovery before committing to shared lists. | [Things collaboration discussion](https://www.reddit.com/r/thingsapp/comments/1w3vdi6/list_of_things_things_4_should_have_megathread/) |

### Existing features to put in front of testers

- **Quick capture and a month-level view.** Microsoft To Do users report interruptions when adding a task on a phone and difficulty checking what is coming up across a whole month. Test Kritado's Quick Add and Month view with those two workflows on a real device. [Microsoft To Do switching discussion](https://www.reddit.com/r/microsofttodo/comments/1ux297w/what_did_you_need_that_microsoft_to_do_could_not/)
- **Printable checklists.** Apple Reminders users described stitching together screenshots for long lists. Test a multipage checklist on Windows and Android, with legible checkboxes and page breaks. [Apple Reminders print question](https://discussions.apple.com/thread/252561852)
- **Repeating reminders.** Joplin requests cover notifications that repeat on schedule. Kritado has repeating tasks and local reminders. Test whether people want the next *task* to recur when they finish it, or an *alert* to keep nudging about an unfinished task. Those behaviors need distinct acceptance criteria. [Joplin repeating alert request](https://github.com/laurent22/joplin/issues/14391)

### Collect requests directly from Kritado testers

Use FR-01 to FR-05 as starting choices and leave room for a new request. Ask testers to choose the one or two workflows they would use most and describe the last time they needed each. Invite people who keep paper lists as well as people switching apps. A public tracker could show a single issue per need, its status, and the release that ships it. A TickTick user specifically asked for a place to submit, discuss, and track requests. [TickTick feedback board proposal](https://www.reddit.com/r/ticktick/comments/1nt6jdb/feature_idea_a_community_voting_system_for/)

```text
App and device:
I was trying to:
What happened:
What I did instead:
How often this happens:
What would make it easier:
```

Accept feedback in text and ask contributors to remove private task details before posting. Link duplicate reports to the same request and record how many independent testers describe the same problem. Consider frequency, severity, platform, and implementation effort alongside votes. Use **New**, **Exploring**, **Planned**, **Shipped**, or **Closed** with a brief reason so contributors can follow the outcome.
