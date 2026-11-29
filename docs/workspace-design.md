# Kritado workspace design

Every primary screen answers one question. Navigation changes the question. An editor operates on one record and returns to its origin.

| Screen | User’s question | Primary action | Selection |
|---|---|---|---|
| Today | What needs my attention? | Add or complete a task | Open picks, plans, deadlines and reminders for today, plus overdue tasks and missed plans. Earlier work starts expanded. |
| Named list | What belongs in this list? | Add to this list | Tasks in the selected list and its sections. A draft retains its destination. |
| Calendar | What happened or is scheduled on a date? | Choose a day | One layer, Tasks or Journal. Switching layers keeps the day. |
| Calendar day | What work or writing belongs to this date? | Open a task or entry | Tasks with a matching date, or a chronological journal timeline. A reminder counts even without a plan or deadline. |
| Journal | What have I written recently? | Read an entry or start writing | Entries across dates, newest first. Calendar gives a direct path to a known date. |
| Editor | What do I want to change here? | Edit this task or entry | Its text and the actions applicable to that record. |

## Decisions from the workflow review

- **Capture has a destination.** Returning to a draft must restore its list or day. Resuming from another workspace must not silently change where Add will put it.
- **Today and a date have different meanings.** A missed plan still matters today. Opening its original calendar date gives a historical view with no unrelated backlog.
- **An action inherits its screen’s selection.** Sharing and bulk editing use the same day query as the checklist. Multiple matching fields on one task produce one task. Repeating previews open their source and are excluded from operations on saved tasks.
- **Browsing and writing need different ordering.** The journal landing shows recent days first. Within a selected day, entries read in the order they happened. Opening one creates a single editing surface.
- **Build only the visible calendar.** A list or editor does not need a month of hidden date buttons. Native storage, reminders and sync continue to use the existing records and IDs.

## Appearance and settings acceptance

Offer at most eight curated color themes and eight offline font families. Ship five themes and three fonts. Each theme sets its surfaces, actions and selection colors together. System, Light and Dark control how the chosen theme responds to the display. Keep Blue, System and Ubuntu Sans as the defaults. Apply one font family throughout the interface and ship its redistribution notice. Preview changes inside Settings. Save persists them across launch and backup restore. Cancel restores the saved appearance. Older workspaces and backups retain their theme and font. Retired accent overrides yield to the selected theme. Verify readable actions in both display modes and preserve list and urgency colors.

Every Settings control must have an offline explanation of what it changes, when it takes effect and why someone might use it. Reading help must preserve the open form. Distinguish workspace preferences from device permissions, external files and immediate actions.

Settings opens to a compact index with the home workspace and a single line for each category. Opening a category gives it the sheet. Back returns to the index with pending edits intact. Appearance shows the five themes as small labeled swatches and uses plain label/value rows for display mode, font and density. Spacing separates controls. Show a clear selection mark and a keyboard focus ring. Keep Save and Cancel reachable at phone widths, with large type and in high contrast.

## Focus and choice menus

Settings uses one centered surface on desktop and phone. Opening a preference such as Unfinished plans replaces the category with a centered list of choices. It marks the current value, accepts touch or keyboard selection, and returns focus to the preference. Back or Escape leaves the value intact. Save and Cancel continue to apply to the whole Settings session. Long names wrap, and long option lists scroll within the viewport.

Task search opens at the query and results. Filters, saving a search, and weekly focus statistics expand when needed. In Overview, Suggestions, Share, templates, sync, backup, and the welcome guide, use spacing and text to group related actions. Keep one prominent next action when the workflow has one. Preserve focus indicators, error and recovery feedback, and clear distinctions between destructive and reversible actions.

## Workspace navigation

On desktop, Today, Inbox, Calendar and Journal keep their positions when a list opens. The list workspace contains only the selected list’s work. Pinned lists appear once above other lists, existing groups retain their names, and Saved filters and More views expand on request. Navigation scrolls independently so capture and Settings remain reachable. Tasks-only home omits Journal from primary navigation. Journal-only home offers Journal and Calendar.

On a phone, the bottom bar provides the main destinations. Lists opens a drawer for Inbox, user lists, saved filters and secondary task views. A visible close button, Escape and system Back dismiss it. Keyboard focus stays in the open drawer and returns to the opener on dismissal. After choosing a list, the bottom bar identifies Lists as the current destination. Widening the window restores desktop navigation.

## Reading alignment

Use spacing to group sidebar destinations, task headings and journal metadata. Task capture keeps its plus, Add action and visible focus ring.

Calendar uses seven aligned weekday columns for a month and a chronological seven-row agenda for a week. Whitespace separates dates. Only the selected date gets a filled circle. Identify today separately when browsing another date, and explain only the markers that occur in the visible range. Week rows show a readable task preview or a journal entry count. Tasks and Journal keep separate content and share the selected day. Day navigation, keyboard controls, and week drag-to-plan remain available.

The workspace heading, date, section headings and toolbar share one page frame. Choosing a list keeps that frame in place on desktop. Inside checklists a fixed leading column holds completion and add controls. Capture text and every task title start on the same reading line. A wrapped note or deadline keeps the checkbox aligned with the first line of its task. Editor labels and values use a common left edge. Journal dates and titles share a first-line baseline and use the same two columns in Timeline and Calendar.

The cross-platform acceptance workflow is in `scripts/verify.mjs --focused-views`. It covers draft recovery, day membership, sharing, bulk selection, journal ordering, and return navigation.

## Capture widgets and template setup

Two small home-screen widgets open capture directly on Android and iOS. **Add task** opens the task composer and **Write journal** opens today’s journal editor. Both pass only a fixed action into the app. The widgets show no workspace data and need no credentials or periodic refresh. Opening either widget during a cold start must arrive at the requested editor; dismissing a blank editor must leave the workspace unchanged.

**Settings → Templates** opens a separate library for tasks, journals and lists. A starter is available immediately after installation and is copied when used. A task starter can supply a title, notes, unchecked steps and tags. Applying a journal starter creates a fresh entry on the selected day and preserves existing writing. Users can create, edit and delete their own templates. Changes to a template apply to future copies. A list retains its existing saved-list and starter-list actions.

Run `node scripts/verify.mjs windows --templates-widgets` or `node scripts/verify.mjs android --templates-widgets` in an isolated debug workspace to exercise both capture routes, starter selection, personal task template editing, and independent task copies. Both native hosts passed. Android also bound both capture providers to the Pixel Launcher and opened the expected editor from each native action on a cold start. Check the actual home-screen taps on a physical launcher. Apple's widget gallery and signing checks are in [iOS verification](ios-verification.md).

## Task and list editing

Open a task on a single writing surface. Put the editable title and notes first. Checklist, Schedule, Organize, and Files and task actions each have a labeled disclosure. Keep saved checklist steps visible on entry. Use spacing, secondary text, and chevrons to distinguish sections. Expanding several sections should still read as one form. Show each step as an editable line with its checkbox and remove action. Keep the save action reachable while scrolling.

Quick Add starts with the task text. Keep its destination, recognized fields, and additional options easy to inspect. A named list uses small labeled color swatches with a visible selection mark. Use the same quiet fields and secondary actions for list editing, rescheduling, and bulk selection. Native pickers, keyboard focus, touch targets, draft recovery, and high-contrast cues must work throughout.

The inline composer reveals its date and list fields when a draft starts. Moving focus through an empty composer must leave tasks in place so one click opens the intended task.

Times and alerts shows existing additional reminders, including dates recovered from a draft. Add reminder reveals and focuses one date field at a time, up to four. Clearing a date removes that reminder when the task is saved. Custom fields likewise appear only when saved or explicitly added.
