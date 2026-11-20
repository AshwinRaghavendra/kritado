# Task app UX research and design direction

### Current implementation

The [v1 task-first revision](../v1-spec.md#task-first-interface-revision) records the revised layout. Kritado 1.5.1 uses one type family, five color themes with independent light and dark settings, and optional list colors on the calendar. The [appearance specification](../phase-1-spec.md#kritado-appearance-and-planning-polish) and [1.5.1 verification](../phase-1-verification.md#kritado-151-typography) describe the shipped behavior.

Research snapshot dated November 19, 2026. The design problem is to make capture, daily planning, and recovery feel effortless even after the user has accumulated years of tasks. The existing [release phases](../release-phases.md) determine feature scope. This brief proposes how those features should surface and what to validate with users.

## What the references get right

| Reference | Observed pattern | Application to our app |
|---|---|---|
| Things | System-wide Quick Entry on Mac, a distinct Inbox, and separate start dates and deadlines. [Quick Entry](https://culturedcode.com/things/support/articles/2249437/), [scheduling](https://culturedcode.com/things/support/articles/2803579/) | Make capture available from anywhere on supported desktop platforms. Give planned work and deadlines distinct controls. |
| Todoist | Quick Add starts with the task title, then exposes details as needed. It supports natural-language dates, correcting recognized text, and a desktop shortcut. [Quick Add](https://www.todoist.com/help/todoist/features/use-task-quick-add-in-todoist-va4Lhpzz) | Keep one required field. Preview the parsed date in ordinary words and allow the user to clear it before saving. Provide visible controls for the same actions as the shortcuts. |
| Microsoft To Do | My Day creates a fresh daily selection. Unfinished tasks remain in their lists and can appear in suggestions. Some users ask to see deadlines and overdue work without reselecting it. [My Day](https://support.microsoft.com/en-us/todo/my-day-and-suggestions), [user discussion](https://www.reddit.com/r/microsofttodo/comments/1ux297w/what_did_you_need_that_microsoft_to_do_could_not/) | Keep deliberate daily selection. Give due and overdue work a reliable place the user can check immediately. |
| Diarium | Calendar jumps to a date. Timeline and tag search offer other paths into history. Templates supply an editable copy and preserve previous uses when the original changes. [Diarium guide](https://diariumapp.com/help), [prior research](diarium.md) | Make Done searchable by date, list, and tag. Let a template create independent copies of tasks and steps. |
| Linear | Its design team reduced the visual weight of the sidebar and made header actions more predictable. [Design refresh](https://linear.app/now/behind-the-latest-design-refresh) | Reserve contrast for the task list, selection, and primary actions. Keep list actions in consistent locations. |

The references establish documented behavior and design intent. Our proposed workflows still need hands-on validation with people who manage personal lists, recurring obligations, and large backlogs.

## Product structure

**Calendar is the main workspace.** Start the first prototype in Day mode on today’s date. **Day, Week, and Month** are modes of the same calendar, and **Today** is a shortcut back to the current day. Switching modes preserves the selected date and active list filter. Keep **Add** and **Search** available from every mode.

| Calendar mode or control | What the user comes here to do |
|---|---|
| **Day** | Work through the selected day’s agenda, check off tasks, and see what’s planned, due, or completed. |
| **Week** | See upcoming work across days and move planned work as the week changes. |
| **Month** | Scan the month and select a day. Keep the overview readable, with the selected day’s agenda alongside or below it. |
| **Lists and Inbox** | Filter the workspace by list or by unfiled items. Open a list’s task list and management controls from that context. |
| **Unscheduled** | Open a visible task list for work without a planned date or deadline. Add or complete tasks there without assigning dates. |
| **Completed** | Show completions by completion date in Calendar, with a date range or Search for older history. |

Search can find a task across dates, lists, and completion states. Alternate task layouts can be evaluated as secondary views within a list if they solve a specific workflow.

### How Day works

On today’s date, show **My plan** for intentional choices and **Needs attention** for due and overdue tasks outside the plan. A task planned and due on the same date appears once with its due label intact. A task planned on Wednesday and due Friday can appear on both dates with different labels, linked to the same record. Changing the plan leaves the deadline unchanged. On earlier or later dates, show that date’s planned work, deadlines, and completions without dragging today’s overdue queue along.

Global Add stays title-only and can save an undated item. An explicit Add action inside a date can prefill **Plan for** with the date visible before saving. The user chooses a deadline or reminder separately. Test whether users can find overdue work, locate an undated capture, and explain the difference between a work date, deadline, and reminder. Carryover defaults remain a product decision.

### The interaction details that matter

| Flow | Proposed behavior |
|---|---|
| First launch | Show a usable workspace and a clear Add action. A first task needs only a title. Ask for notification permission when the user sets their first reminder. Retain the reminder and explain its delivery status if permission is denied. |
| Quick capture | Desktop global shortcut where supported, plus an in-app Add action. Mobile uses a reachable Add control that opens with the text field focused when appropriate. Show the destination and any interpreted date before commit. Provide a date picker and allow undated capture. For photo-to-list or paragraph-to-tasks features, show editable drafts before saving. The [release phases](../release-phases.md) define when an on-device model qualifies for Phase 1. |
| Task row and detail | Checking a row completes it. Opening the row shows its details. Title, completion, and meaningful urgency lead the row. Notes, attachments, and advanced scheduling live in detail. Preserve list position and focus when detail closes. |
| Scheduling and repeating | Use clear labels such as **Plan for**, **Due**, and **Remind me**. Before saving a repeat, show the interpreted rule and the next occurrence where known. Define late completion, skipping, and undo behavior in the feature specification. |
| Completion and recovery | A completed task appears on its completion date when the Completed filter is enabled. Show an immediate Undo and keep reopening available in history. After removing the active row, focus moves predictably. A bulk change states how many tasks are affected and is recoverable where possible. |
| Offline and errors | Saving is local. If a save fails, keep the draft and explain how to retry. In Phase 2, pending and failed sync states are distinguishable from local save errors. A sync failure never disarms the capture control. |
| Phase 3 calendar | Start with an explicit Add to Calendar action. If external events are later shown in Calendar, give them an event label and a distinct row treatment. Keep deadlines, planned blocks, and appointments recognizable at a glance. |

Use the same task actions and terminology across layouts. On a wide desktop or tablet, show the calendar and selected day’s agenda side by side when there is room. On a narrow screen or window, give the agenda room to take focus and restore the selected date, scroll position, and filters on back. Treat window resizing and large text as layout constraints independent of device type. [Windows list/details pattern](https://learn.microsoft.com/en-us/windows/apps/develop/ui/controls/list-details), [Android adaptive list/detail](https://developer.android.com/develop/ui/compose/layouts/adaptive/list-detail)

## Proposed visual direction

Use a paper planner as a reference for visual hierarchy. A clear date heading gives Today an anchor. Tasks sit in a continuous, readable list, grouped by purpose. Use thin separators and align completion controls, titles, and due information consistently. Let titles wrap, and reserve the narrow width for content a user needs to act on.

- **Typography.** Use Atkinson Hyperlegible Next across app-owned surfaces. Give date headings a heavier weight in the same family and use size and weight to distinguish task titles, controls, and metadata. Validate numerals, wrapping, text scaling, and localized scripts. Use platform glyph fallback when the selected script requires it.
- **Color.** Try a warm background with pine-green selection and a separate overdue color. Keep status words such as **Overdue** and **Sync paused** visible alongside any color cue.
- **Spacing.** Use a 4-unit spacing scale with a more generous default touch layout. A compact desktop mode can reduce vertical whitespace and retain clear focus and hit areas.
- **Motion.** Use brief feedback for completion and transitions that preserve orientation when detail opens. Respect reduced-motion settings and keep feedback available through text or state changes.

Candidate text and background pairs checked using the WCAG relative luminance calculation. These checks cover the listed pairs only. Components still need validation in disabled, selected, hover, focus, and error states. [WCAG 2.2](https://www.w3.org/TR/WCAG22/)

| Role | Light on `#F7F3E9` | Dark on `#1A201D` |
|---|---|---|
| Primary text | `#202521` · 14.06:1 | `#F0EEE6` · 14.25:1 |
| Action accent | `#245B48` · 7.11:1 | `#96CBB3` · 9.06:1 |
| Overdue/error text | `#9E352B` · 6.32:1 | `#FFAAA0` · 9.07:1 |

## Accessibility and verification

Use WCAG 2.2 AA as the target for web surfaces and platform accessibility guidance for native controls. Ensure visible focus that stays in view, readable text at increased scaling, named controls and clear status announcements, and a menu or button path for drag and swipe actions. Use touch targets of at least 44 points on Apple platforms and 48 dp on Android. Test actual keyboard, Narrator or the screen reader for the chosen desktop platform, VoiceOver or TalkBack for the chosen phone, high contrast, and reduced motion. [WCAG 2.2](https://www.w3.org/TR/WCAG22/), [Apple design guidance](https://developer.apple.com/design/tips/), [Android accessibility guidance](https://developer.android.com/design/ui/mobile/guides/foundations/accessibility), [Nielsen’s usability heuristics](https://www.nngroup.com/articles/ten-usability-heuristics/)

Begin with a desktop and narrow-screen prototype of Calendar, Quick Add, and task detail. Include empty and populated states, dates and recurrence, an accidental completion, long titles, a save failure, and a large completion history. Use realistic tasks such as paying a bill, buying groceries, and maintaining a recurring checklist. Check whether people can switch between Day, Week, and Month and find undated or completed work without losing their place.

| Usability exercise | Evidence to record |
|---|---|
| Capture a first task and then several in a row | Time from visible Add action to save, taps or keystrokes, unexpected prompts, and whether users can tell where the task went. |
| Type a date that may also be part of the title | Whether users notice the date preview, can correct it, and can explain the saved title and date. |
| Plan a day with due, overdue, and unscheduled work | Success without prompting, misinterpretations of dates, and whether a priority obligation gets missed. |
| Complete a task by mistake and recover it | Whether users find Undo immediately and can still recover it later through Completed. |
| Navigate and edit using keyboard or screen reader | Whether each action is discoverable and operable and whether focus stays predictable. |

Proposed trial targets are a title-only desktop capture in at most 5 seconds after invoking Quick Add, one-handed mobile capture without an onboarding detour, and successful unprompted recovery from an accidental completion. Record time, failure patterns, and participant explanations. Treat the thresholds and design direction as hypotheses. Verify implementation against the agreed behavior and the existing [performance gates](../storage-sync-calendar.md#performance-and-correctness-gates).
