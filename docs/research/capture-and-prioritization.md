# Capturing work and choosing what to do next

Research and product proposal for Kritado, November 26, 2026. Implementation baseline: commit `8a75cdb`. This is a desk study and source audit. The proposed interaction and thresholds still need testing with Kritado users.

## Decision

Keep title-only capture. Let people file a task when they recognize its destination. Give Today a short, optional answer to “What deserves my attention?” The user decides what to do. The existing calendar, Inbox, lists, and journal provide all the destinations this needs.

## What the evidence supports

| Evidence | Implication for Kritado | Limit |
|---|---|---|
| In interviews about office desks, Malone found that classification took effort and visible piles also served as reminders. [Original study](https://simson.net/ref/1983/Malone_Desks.pdf) | Let an unfiled task survive indefinitely. Give users a predictable place to find it again. | Physical office work is an analogy for digital capture. |
| Gilbert found that people used external reminders more under memory load and interruption. [Experiments](https://doi.org/10.1080/17470218.2014.972963) | Preserve a thought immediately, including from the Android share sheet or Windows shortcut. Defer optional decisions until after save. | The experiments tested remembering intentions. They do not establish an ideal capture time or notification schedule. |
| Haraty and colleagues surveyed 178 people and interviewed 12 again. People changed their methods as their needs, tools, and circumstances changed. [Study](https://www.cs.ubc.ca/labs/edapt/papers/haraty2015.pdf) | An unstructured list must remain useful even if someone abandons daily planning or never creates a category. | Self-reported practices, with no measured abandonment rate for a specific framework. |
| Zhu, Yang, and Hsee found across five experiments that even artificial urgency could steer people toward lower-payoff tasks. A separate workplace diary study also found that urgency and priority related to completion. [Experiments](https://www.psych.purdue.edu/~gfrancis/Classes/PSY392/ZhuEtAl2018.pdf) · [Diary study](https://doi.org/10.1111/j.1464-0597.2009.00390.x) | Show genuine deadlines explicitly. Give an important, undated task a route into Today. | A personal app cannot objectively know the payoff of calling a friend or preparing a proposal. |
| A field study of emergency department work and follow-up experiments found that high workload can favor easier tasks. [Task selection and workload](https://doi.org/10.1287/mnsc.2019.3419) | Offer a time filter when asked. Optimizing the default order for shortest duration or number completed risks rewarding busywork. | The workplace and experiments differ from a personal task list. |
| Leroy and Glomb found that briefly planning a return to interrupted work reduced attention residue on the interrupting task. [Interruption study](https://doi.org/10.1287/orsc.2017.1184) | Test a one-line resumption cue on an unfinished task. | Whether it improves next-day resumption in this app is an open question. |

Two firsthand Todoist discussions expose opposing needs. People describe a Today list overwhelmed by carryover, and also describe assigning artificial dates so undated work will resurface. A single “roll everything forward” default cannot resolve both. These reports provide scenarios for testing and give no estimate of prevalence. [Overloaded Today](https://www.reddit.com/r/todoist/comments/196i3f7/any_advice_for_when_everything_backs_up_and/) · [Work without a deadline](https://www.reddit.com/r/todoist/comments/1rnydjv/how_do_you_handle_tasks_without_a_real_deadline/)

## What to borrow

| Product | Documented behavior | What transfers |
|---|---|---|
| Todoist | A task without a project lands in Inbox and can be filed later. [Inbox](https://www.todoist.com/help/todoist/get-started/use-the-inbox-in-todoist-HwHvYErS) | Fast, reversible capture. Give later filing a good interaction of its own. |
| Microsoft To Do | My Day accepts deliberate picks. Suggestions can bring unfinished items back after the daily reset. [My Day](https://support.microsoft.com/en-gb/todo/my-day-and-suggestions) | Treat selecting today's work as a lightweight decision someone can change. |
| Things | The day a user wants to start work is independent of the deadline. [Scheduling](https://culturedcode.com/things/support/articles/2803579/) | Someone can move writing to Thursday while preserving a Friday submission deadline. |
| Apple Reminders | Grocery lists remember manual category corrections. [Grocery categories](https://support.apple.com/en-ca/105086) | Learn a user's explicit filing choices in narrow, repeatable cases. General work lists have much more ambiguous boundaries than grocery aisles. |

## Where Kritado already helps, and where it gets in the way

- **Capture and filing.** Quick Add supports date chips, known lists, tags, and an optional inferred-list button. The current inference counts case-insensitive exact titles across stored tasks. One example can produce a suggestion, ties pick a winner, and recurring copies can inflate counts. This runs while the title changes. [Capture and inference](../../app/app.js#L1527) · [Entry points](../../README.md)
- **Selection.** Today already separates picks, planned work, due and overdue tasks, and unfinished plans. Picking a task updates its daily selection independently of its deadline. Today's Suggestions opens “Find tasks”, including search and saved-filter controls. Every active unplanned, undated task can qualify. Up to 60 results appear initially, sorted by importance, due date, and creation time. This answers “What is in my backlog?” much better than “Where should I start?” [Agenda](../../app/app.js#L571) · [Search form](../../app/app.js#L1638) · [Candidate filter](../../app/app.js#L1929) · [Today action](../../app/app.js#L2666)
- **Capacity and reflection.** Today already totals available estimates and counts unestimated items when some estimates exist. Batch moves, checklist steps, linked journal follow-ups, and optional daily and weekly review also exist. Reuse these rather than asking for the same information in another view. [Workload](../../app/app.js#L641) · [Batch actions](../../app/app.js#L2451) · [Journal follow-through](../journal-follow-through-spec.md)

## Proposed first release

### 1. Replace the Suggestions interaction

Keep its existing entry point on Today. On request, offer up to three distinct tasks with a factual reason and an **Add to Today** action. Keep **See all** for the existing search. Three is a prototype size, not a scientifically established optimum.

| Candidate | Example reason | Selection rule to prototype |
|---|---|---|
| A real commitment | “Due today at 4 pm” | Prefer an outstanding deadline today, then overdue, then the nearest upcoming deadline in the existing seven-day window. Keep the full due list accessible independently. |
| User-marked importance | “You marked this important” | Give a starred, undated task a chance even when there are many deadlines. |
| Unfinished intent | “Planned for yesterday” | Surface a recently missed plan that the user's carryover preferences allow. Later, test a deliberately saved next step here. |

Compute the list on-device from existing task fields. Exclude completed, skipped, deleted, already-picked, and future-planned tasks from the shortlist. A deadline that precedes a future plan still belongs in the normal due agenda. Deduplicate by task ID, keep the displayed order stable while choosing, and omit empty slots. With an empty history, offer **Choose from Inbox**. Never invent a deadline, reminder, or estimate to fill a slot. **Not today** dismisses a suggestion for the local day and leaves the underlying task and alerts intact. Support keyboard activation, touch, and Undo.

**If everything is undated and unstarred:** some people will use Kritado exactly this way. Give them **Choose from my list** with an optional list filter and a few undated items in stable order. State the reason literally, such as “In Inbox since Monday”. Let the person pick one, see a few more, or leave. Test a mix of recent and older captures, with no repeats within the session. Age alone says nothing about importance. A person can also complete a task directly from Inbox without planning it.

### 2. Make categorization cheaper than opening a task

In global capture, Enter saves to Inbox unless a destination was explicitly selected. Within a list, preserve that list. Keep the existing explicit list syntax. For inferred filing, prototype a single optional chip only after two independent, consistent manual filings of the same normalized title. Count distinct decisions, exclude generated repeat occurrences, and suppress ties or conflicts. With no evidence, silence is a valid result. An explicit list or manual correction always wins. Keep this small index on-device and off the keystroke-critical path.

Add an optional **File tasks** action inside Inbox. Show one title with recent destination lists and a searchable picker. One tap files it and exposes Undo. **Skip** leaves it in Inbox and advances for this session. Existing batch move handles a pile from the same project. Filing changes only the list and applicable section. Someone who keeps everything in Inbox can still pick, plan, search, and complete it.

### 3. Test a journal connection after the first release

Offer **Leave a next step** from an unfinished task or its linked journal review. For “Draft proposal”, the person might enter “Start with the pricing table.” Next time the task is selected, show that line. Test reusing an open checklist step before introducing another field. Writing in the journal stays optional. Only explicitly linked, user-selected text can become a task cue. Ordinary journal prose stays out of classification, ranking, widgets, and notifications.

## Two user-selectable modes

Proposed setting on Windows, Android, and iOS: **Settings → Planning → Use on-device AI**. Helper text: “Use models on this device for related tasks and summaries.” Default off for new and existing installations. Store the preference per installation, persist it across restarts, and exclude it from OneDrive sync and portable backup imports. Enabling it on a phone is independent of enabling it on a PC.

| Toggle | Expected behavior |
|---|---|
| Off · Standard | Shared code handles capture, explicit and exact-title filing, search, daily suggestions, date conflicts, and the written Overview. Kritado makes zero model inference or model-download requests. |
| On · On-device AI | The same features remain available. Where supported, semantic matches can offer a filing destination or related task. An explicit **Summarize** action can draft a summary of the selected note. Only an explicit user action applies a filing suggestion or saves generated text. |

**Overview in both modes.** Calculate dates, counts, conflicts, and today's picks once from the task data. Standard renders those facts using templates. The first AI enhancement can show related work alongside the overview. If we later add prose generation, keep factual rows and their task links authoritative and immediately available. A model response cannot write or reschedule tasks.

**Capability and consent.** Track user preference separately from device capabilities. Check matching and summarization independently. If neither is ready, show the reason beside the switch and continue with Standard behavior. If a download is available, offer it explicitly. Use on-device inference only. A journal summary receives only the entry the user explicitly selects. Ordinary task sync remains governed by the user's existing OneDrive setting.

**Switching off.** Stop scheduling inference immediately. Cancel in-flight work when supported and discard late results. Clear transient generated suggestions and summaries. Preserve any text the user explicitly saved and any list moves they confirmed. The OS manages shared system model files.

**Release checks.** Exercise off, on, partial capability, unavailable model, missing language assets, and switching off during generation. Verify identical deadline facts and counts across modes, zero inference calls while off, usable capture in airplane mode, persistence after restart, and independent settings on two synced devices. Ship the switch with the first working model-backed action.

## One realistic day

During a call, someone saves “Ask Mei about renewal” from the Windows shortcut and returns to the call. Later they file it to Clients in one tap. Opening Suggestions shows “Send revised quote — due at 4 pm” and “Draft renewal options — marked important”. They pick the draft first while they have an uninterrupted hour. A phone interruption prompts them to leave “Compare the two pricing options” on the draft. Tomorrow, that cue gets them back to the work. The quote retains its deadline throughout.

## Validation and release decision

First compare the current app with a prototype on Windows and Android, with order counterbalanced. Recruit a small mix of people who keep one running list and people who plan across projects. Use a seeded backlog with dozens of undated items, conflicting list examples, multiple real deadlines, a postponed plan, and an important task without a date. Test a fresh empty account separately. Ask participants what matters in the scenario before showing recommendations so agreement is not defined by the app's own ranking.

| Test | Proposed decision criterion |
|---|---|
| Capture during an interruption | Title-only capture needs no metadata. Median time from opening capture to save is no worse than the current app. Verify the saved task can be retrieved after restart. |
| File five tasks including ambiguous names | Measure time, incorrect moves, and successful Undo. Ambiguous and cold-start cases produce zero silent moves. Repeat copies must not strengthen an inferred category. |
| Choose a task after several days away | Target a 25% reduction in median time to a self-endorsed next task against the current Suggestions interaction. Verify participants can still identify every deadline due today. |
| Change one's mind mid-day | Picking, skipping, dismissing, or filing never changes deadlines or schedules reminders. Confirm a task can be selected on one device while a note edit survives a sync from the other. |
| Check value after the novelty wears off | Run a one-week opt-in diary trial. Ask whether suggestions surfaced forgotten work, whether people trusted Inbox, and when they reverted to paper. Collect consented observations and timings without exporting personal task or journal content. |

Implement the shortlist first if it improves selection time without increasing missed deadlines. Keep independent filing improvements if they reduce effort and mistakes. Defer priority matrices, mandatory effort or impact scores, automatic rescheduling, model-based ranking, and new top-level views. Revisit only when observed failures identify a specific need that the simpler behavior misses.
