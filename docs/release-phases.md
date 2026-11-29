# Release phases

The launch sequence is local use, cross-device sync and optional on-device models, then integrations. The [feature research](research/task-app-research.md) supplies the inventory. Use the phase boundaries below when specifying each feature and its acceptance criteria. Launch platforms and the detailed behavior of individual features remain open.

The product and governance plan records the adopted fork policy and describes the roadmap for independent task and journal experiences, parity and assistant access. [Product and governance plan](product-and-governance-plan.md)

## Phase 1 — Standalone app

See the [November 2026 acceptance audit](phase-1-closeout.md) for implementation coverage and the remaining device checks.

Build the features that work without sign-in and without sync. A user can install the app, manage their tasks offline, and move their data manually using local export and restore.

| Area | Phase 1 scope |
|---|---|
| Capture | Quick add, inbox, shortcuts, multiline and bulk entry, local date parsing with preview and correction, widgets, system share capture, and local dictation or image capture where supported on launch platforms. Photo-to-list text recognition fits here when it meets the lightweight model criteria below. |
| Tasks and organization | Task lifecycle and bulk edits, undo and recovery, notes, links, attachments and previews, voice notes, checklist steps, subtasks, custom fields, local activity history, groups, lists, sections, tags, favorites, manual ordering, templates, and private work/personal organization. |
| Planning and views | Calendar is the main workspace, with Day, Week, and Month modes and a Today shortcut. Use list, Inbox, Unscheduled, and Completed controls within it. Include overdue work, daily selection and carryover, planned dates, deadlines, time blocks, search, and saved filters. Evaluate alternate layouts only as secondary views within a list. |
| Recurrence and reminders | Local recurrence rules, occurrence history, missed-task handling, notification actions, snooze, quiet hours, and diagnostics. |
| Household and focus | Personal grocery and chore lists, reusable templates, offline shopping, focus timer and Pomodoro, time tracking, weekly summaries, habits, streaks, vacation mode, and other local productivity features in the inventory. |
| Files and recovery | Local SQLite storage, crash recovery, Trash, history, export, file import with preview and reporting, local backups, and restore. Importing an existing file fits here when its format is supported and can be parsed offline. |
| Device experience | App shortcuts and deep links, native widgets, notification actions, accessibility, localization, appearance, and local storage and performance safeguards on supported platforms. Built-in rules that operate on local task data also fit here. |

User-initiated handoffs to the platform calendar editor, print dialog, file picker, and launcher fit Phase 1. They use the installed apps and the local workspace.

Phase 1 includes local date parsing with a visible preview, list suggestions based on local history, search with partial matches and typo tolerance, prompts to replan unfinished work, and a shareable recap built from completed tasks. Rules and ordinary local search are sufficient for these features.

A model-based feature qualifies for Phase 1 on a supported platform if its model is bundled or already available on the device, works offline from first use without sign-in or sync, and stays within the app’s size, responsiveness, and resource budgets on representative devices. Keep a manual path available. Confirm these conditions in airplane mode and measure first-use latency, memory, and install size before committing.

**Exit criteria.** On a fresh installation with networking off, a user can capture tasks, plan their day, search, complete and recur tasks, receive supported local reminders, and export and restore their data. An unexpected app exit preserves committed edits. Stable IDs and versioned exports prepare the data for Phase 2.

## Phase 2 — Cross-device sync and optional on-device models

Add optional sync for one person's workspace across their devices. Keep SQLite on each device and use a chosen storage provider to exchange changes. Start with one provider and one phone/desktop pair, then expand after verification. This phase covers provider authorization, device bootstrap, incremental sync, conflict handling, snapshots, recovery, quota errors, and sync status. If supported, attachment sync runs separately from task data.

**Exit criteria.** Two devices can edit offline, reconnect in either order, and converge while preserving edits and avoiding duplicate recurring occurrences. A new device can restore from a snapshot and catch up. Pending changes survive restart, retries, and full storage. The chosen provider meets the [sync performance and correctness gates](storage-sync-calendar.md#performance-and-correctness-gates), including local save latency, incremental fetches, and first sync.

**On-device model candidates.** Evaluate photo-to-list recognition that exceeds the Phase 1 limits, model-assisted list suggestions, and turning pasted paragraphs into editable task drafts. Check model availability on each device and keep these features usable without sync or a task app account where the model is supported. Review and confirm drafts before saving them, especially when dates or reminders are involved. Evaluate latency, resource use, and how often users need to correct the output.

Multi-user sharing, invitations, and assignments need a separate scope decision after personal sync. They depend on access control and membership behavior across different users.

## Phase 3 — Integrations

Connect the app to external apps and services. Candidates include reading calendar events or two-way calendar sync, email capture and reminders, direct Microsoft To Do migration through Graph, Outlook/Gmail, Teams/Slack, browser extensions, external automation, public APIs, webhooks, and remote calendar or task interoperability.

**Exit criteria.** Each integration has its own setup and permission boundary. It uses the app's existing task operations, preserves offline use, and handles revoked access or provider errors without affecting the local workspace.

The task calendar and one-way handoff to a user-reviewed native event editor belong to Phase 1. Reading calendar events and two-way calendar sync belong to Phase 3. Cloud storage used to transfer our task data belongs to Phase 2. Local file import stays in Phase 1 even when another app produced the file.
