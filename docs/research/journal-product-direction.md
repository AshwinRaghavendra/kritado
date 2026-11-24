# Kritado journal research and product direction

Research reviewed on 20 November 2026. This is a design proposal for the local, offline release. It draws on official product documentation and Kritado’s implementation and verification records. Competitor comparisons are based on documented workflows. A timed hands-on comparison is still pending.

## Product direction

**Keep the reason with the task, even when the plan changes.** The calendar is already where Kritado users go to see what they intended and what they finished. That same date should be where they can quickly write what happened, find the reason behind an earlier decision, and act on it. The test against pen and paper is whether a person can write once, recover the context from either the date or the task, and carry a decision forward without retyping it.

Kritado 1.8.0 already has autosaving dated entries, calendar markers, Trash, backup and restore, and **Your day**, which shows completed and added tasks and focus time. It can insert a copy of completed tasks into an entry. The journal and the task list share a date, but they have few ways to help each other after that day. On Today, the Journal row sits after the agenda, where a busy task list can bury it. Search, task notes, task links, templates, review, and readable journal export already have milestones in the specification. [Journal specification](../v1.8-journal-spec.md) · [Release verification](../v1.8-journal-verification.md)

## What the leading workflows teach us

| App or method | What it does well | What Kritado should take from it |
|---|---|---|
| Day One | Entry filters, templates, and readable exports help a journal stay usable over years. | Build retrieval and date-range export early. Keep a blank entry one action away even after adding templates. [Filters](https://dayoneapp.com/guides/getting-started-with-day-one/filters/) · [Templates](https://dayoneapp.com/guides/tips-and-tutorials/templates/) · [Export](https://dayoneapp.com/guides/tips-and-tutorials/exporting-entries/) |
| Diarium | One date can contain several entries. Calendar, timeline, and search serve different ways of finding one. Device context and authored material have distinct presentation. | Put a recent-entry list and search inside Journal. Keep the task context beside the prose and let users explicitly copy a snapshot. [Getting started](https://diariumapp.com/help) · [Earlier Kritado research](diarium.md) |
| Apple Journal | Offers suggestions alongside a direct writing path, with user control over what to include. Has search and a journal lock. | Show available task context on demand. Start with a private summary on the agenda and let the user choose whether it includes an excerpt. [Write in your journal](https://support.apple.com/en-ie/guide/iphone/iph9824e83ce/ios) · [Get started](https://support.apple.com/en-ae/guide/iphone/iph0e5ca7dd3/ios) |
| Journey | Offers printable output and a separate backup workflow. | Make the difference between a readable copy and a restorable workspace clear at export time. [Import, export, and publish](https://support.journey.cloud/en/categories/import-export-publish) |
| Daylio | Connects short mood and activity entries with patterns over time. | If a mood field ships, make it fast and optional. Revisit statistics after seeing whether users record enough to make them useful. [Activity and mood statistics](https://daylio.net/faq/docs/daylio-faq/about/activity-and-mood-statistics/) |
| Stoic | Puts guided check-ins and morning or evening reflection in easy reach. | Make a short review available at the moment it helps. Use one prompt tied to a real decision before offering more guidance. [Daily journaling flow](https://help.getstoic.com/stoic-user-guide/mooMJC6qGFVeG62FpCwNAw/daily-journaling-flow/6f9eBdDY7m4AnbXtALLGtM) |
| Lunatask | Gives journaling a direct entry point inside a task app and ties journal entries to mood, energy, and stress. | Match the speed of its journal entry point. Put task-specific reasoning in reach of the task it concerns. [Journal documentation](https://lunatask.app/docs/features/journal) |
| NotePlan | Schedules tasks from notes and can show linked tasks on the destination day. Synced lines mirror content across notes. | Preserve a path back to the original writing when planning changes. Give the user a review step before any text becomes a task title. [Scheduling](https://help.noteplan.co/article/110-how-to-schedule-tasks) · [Synced lines](https://help.noteplan.co/article/138-synced-blocks) |
| Amplenote | Daily Jots give quick capture a dated home. Tasks can originate inside notes. | Capture the thought where the user is and make the next action available there. [Daily Jots](https://www.amplenote.com/help/jots) · [Create a task from a jot](https://www.amplenote.com/help/create_a_task_from_a_jot) |
| Twos | Journals can share a day with to-dos. Carry-over moves unfinished items forward while top-level notes stay on their date. | Keep a note on the day it was written. Let the user decide which unfinished tasks move and preserve the task’s link to its history. [Journaling](https://twosapp.com/docs/recipes/journal) · [Carry-over](https://twosapp.com/docs/days/carry-over) |
| Sunsama | Guided planning considers workload and time. Shutdown gives users a place to reflect and write highlights. | Give an optional review real actions, such as moving a planned task or creating a follow-up, within the existing day view. [Daily planning](https://help.sunsama.com/docs/getting-started/basics/daily-planning-the-basics/) · [Shutdown and highlights](https://help.sunsama.com/docs/usage-guides/daily-highlights/) |
| Obsidian | Opens dated notes directly and supports date-based templates. | Keep chronological writing accessible and portable without asking the user to organize files. [Daily notes](https://help.obsidian.md/plugins/daily-notes) |
| Bullet Journal | Rapid logging lowers the cost of a short note, and migration makes unfinished work a deliberate choice. | Make a one-line entry as easy as a longer entry and preserve manual decisions about what carries forward. [Method](https://bulletjournal.com/pages/how-to-bullet-journal) · [Migration](https://bulletjournal.com/pages/migration) |

## The interaction to build around

| When | Proposed behavior |
|---|---|
| A task stalls | Open its details and choose **Add task note**. The dated note appears on that task and in the relevant day’s journal. A normal task check-off still takes one action. |
| A decision emerges while writing | Select a line or choose **Create task from entry**. Review the task title, list, and optional planned date in the existing task composer. Confirm explicitly. If a task already exists, **Link existing task** gives it the same connection. |
| The plan changes | Moving the planned date leaves the authored note on its original date. Due dates and reminders have their own controls. Reopening the task gives the user a private **Journal references** section with dates and a tap through to the source. |
| The day ends | An optional **Review today** shows completed work and unfinished work planned for that date. Offer **Move plan**, **Leave scheduled**, or **Create follow-up** on demand. The review can open directly from the date and can be skipped. Historical plans or changes should only appear when supported by recorded history. |

For example, **Send pricing draft** is due Friday. On Wednesday, add a task note explaining that the supplier has yet to confirm the minimum order. While journaling, turn **Confirm supplier minimum order** into a task planned for Thursday. On Thursday, the follow-up opens the Wednesday context, and the pricing draft still has its Friday deadline. The user entered the reason once and can still find it from the task or from Wednesday’s journal.

The differentiation is the whole workflow. Several competitors already do parts of it. Kritado can make the combination distinctive by giving a changing task a dependable link to dated reasoning, then making it just as easy to get a real follow-up out of that writing. Both paths should work with plain text, offline, from the existing calendar and task screens.

### Privacy and durability

- Show **Journal** and the entry count near the date on Today. Make excerpts an explicit, journal-specific preference. Calendar markers and the task’s reference list show dates or counts by default.
- Save a confirmed new task and its source reference as one operation. Use stable IDs for both. Cancel leaves the journal entry intact. A reference survives rescheduling and moving the entry’s date, and unlinking leaves both records intact.
- A trashed record follows normal restore behavior. After permanent deletion, surviving writing stays readable and any unavailable reference has a plain placeholder that contains zero deleted journal text.
- A user-approved title follows existing task visibility settings. Original journal text stays out of reminders, widgets, task exports, and shared recaps. Dedicated TXT and Markdown exports include the selected date range and explicitly selected task log notes. The app identifies these files as readable copies. Use the complete JSON backup for restore.

## Recommended implementation order

This is a proposed reprioritization of the existing journal slices.

1. **Make the journal dependable.** Put **Journal** near the date in Today. Add a recent list inside the dated journal, J6 search with date filters, private previews, and J15 date-range TXT and Markdown export. Bring the readable exports forward from the review release. Confirm failed-save feedback, screen reader navigation, and Android keyboard behavior before adding more surfaces.
2. **Build the two-way connection.** Use the planned J7 task log and J8 entry links as the base. Add task creation from an entry, links in task details, and link integrity through moves, Trash, and backup restore. Keep J11 recovery and date changes in this stage.
3. **Add reflection once follow-through is fast.** Start with one optional daily review from J12, then J10 templates and weekly review if the daily path works. Keep J13 On This Day, J9 mood and energy, and J14 counts and streaks behind the core workflow. The initial reflection should be a useful writing tool on its own. Media, external feeds, sync, and model assistance belong to later work.

## What should pass before calling it mature

- **Capture.** Open today’s journal in one action from the visible date area, even with a 20-task agenda. Type one line, leave, and reopen on both Windows and Android. Both platforms use the same labels and behavior, with native keyboard and Back handling.
- **Follow-through.** Complete the pricing-draft scenario above. Time it against the current manual copy-and-find workflow. Verify cancellation, linking an existing task, one task per confirmed create, separate planned/due/reminder behavior, navigation to the exact source entry, and link restoration from Trash or backup.
- **Retrieval and privacy.** Find an old entry by phrase and date, export only the selected range, and inspect widgets, notifications, task exports, and shared recaps for leaked journal content. Verify the default search and agenda display through TalkBack and Narrator.
- **Performance.** Repeat the existing 10,015-task and 1,095-entry fixture. Keep the specification’s 150 ms non-blocking search budget on the development machine. Verify p95 saves under 100 ms on a representative midrange Android phone. The Android emulator previously measured 147 ms p95 for a 40,000-character entry. Physical-device, soft-keyboard, and screen reader verification remain open. [Journal specification](../v1.8-journal-spec.md#j6-journal-search) · [Release verification](../v1.8-journal-verification.md)
