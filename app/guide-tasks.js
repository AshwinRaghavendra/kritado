export const taskLessons = [
  {
    id:'task-share-editable', title:'Give someone an editable checklist',
    steps:['In a list or Inbox, choose List actions → Share tasks → Editable copy. Select tasks and review their sections and checklist steps. Include notes or deadlines only when you want to send them.',
      'Preview the copy, then save or share its file. On the receiving device, choose Import editable list under Tasks and review the tasks. Imported tasks and steps start unchecked.']
  },
  {
    id: 'task-inbox-review', title: 'Review the Inbox one task at a time',
    steps: ['Choose Inbox → List actions → Review Inbox. For a task like “Call the plumber”, choose File task to move it to Home, Pick for Today to work on it today, or Leave for later to skip it.',
      'Undo last decision takes you back one task. Stop review at any time. Picking a task preserves its plan and deadline.']
  },
  {
    id: 'task-time-budget', title: 'Find work that fits your available time',
    steps: ['Open a task’s Schedule, enter an estimate in minutes and save.',
      'In Today → Daily brief, expand Plan the rest of your day. Enter 20 in Minutes available to see open tasks estimated at 20 minutes or less. Choose Include tasks without estimates to widen the results. Choose Open in Search to save the filter.']
  },
  {
    id: 'task-check-back', title: 'Check back while waiting for a reply',
    steps: ['In a task’s Schedule choose a check-back date and save. The task appears in Today from that date. Its deadline stays independent.',
      'Use Search → Filters → Status → Waiting for reply to find all waiting tasks. Clear the check-back date and save when the reply arrives.']
  },
  {
    id: 'task-capture',
    title: "Capture a task before you forget it",
    requires: ['tasks'],
    steps: [
      "On a phone, choose Tasks → Inbox. On desktop, choose Inbox in the sidebar. Type “Bring the library card” in Add a task and press Enter or Add. In a list the task goes there. In Today it’s planned for today.",
      "Try “Call tomorrow at 9am #errands”. Review the recognized fields before adding. Tap a field to keep its words in the title, or choose Keep text for the whole line. An @ followed by an existing list name selects that list.",
      "For more detail, choose the arrow beside Add a task to keep your draft in New task. Choose a list and plan date, or use Templates to fill in notes and steps. To add several tasks, enter one title per line."
    ]
  },
  {
    id: 'task-paste',
    title: "Turn a link or pasted email into a task",
    requires: ['tasks'],
    steps: [
      "Open New task → More options → Paste link. Paste an HTTPS address and check its list and plan date. Add task saves the address in Notes. Leaving the title empty uses the website name.",
      "For an email or message, choose New task → Paste text. Paste into Message, check the title and date, then choose Save task. Choose Note to keep it in Journal with the tag #saved-note."
    ]
  },
  {
    id: 'task-smart-capture',
    title: "Smart Capture from a screenshot",
    requires: ['tasks', 'native'],
    steps: [
      "In New task, choose Scan screenshot. Kritado reads the image on this device. Scanning works even if recognition in typed titles is off.",
      "Choose Task and check the suggested date. For a meeting, use Plan for. For a deadline, use Due by. Select the date you want or choose Change date or time. Check the local time and reminder.",
      "Include text in notes and Attach original image are optional. To send a separate event to your calendar app, select Review in Calendar after saving. Choose Save task and finish in the calendar app."
    ]
  },
  {
    id: 'task-email-file',
    title: "Turn an email or text file into a task",
    requires: ['tasks', 'native'],
    steps: [
      "From New task → More options, choose Open email or text file and select an email (.eml) or plain text file. Review its title and content before saving it as a task. If an unfinished share is waiting, open it from Drafts."
    ]
  },
  {
    id: 'task-drafts',
    title: "Resume an unfinished task or edit",
    requires: ['tasks'],
    steps: [
      "Leave an unfinished capture, then reopen the same list or day. Or choose Drafts → Open beside the item. To remove an unfinished draft, choose Discard and confirm.",
      "Open a task to change its title or notes. Use Save changes to apply the edit. Cancel discards the edit. To reuse a saved task as a separate item, open Files and task actions and choose Duplicate."
    ]
  },
  {
    id: 'task-plan',
    title: "Plan work, set deadlines and add reminders",
    requires: ['tasks'],
    steps: [
      "Open a task and expand Schedule. Set your workday in Plan for and your deadline in Due. For example, plan a call for Monday even if the payment is due Friday.",
      "Set Start time beside the plan date and Due time beside the deadline. Estimate how many minutes you need. Use Remind me for the first alert and Add reminder for extra alerts. Choose Save changes.",
      "Use Pick for Today in Schedule to pick a task while keeping its existing plan and deadline. To change a plan date, choose Set plan date to today and Save changes. The star marks a task important until you turn it off."
    ]
  },
  {
    id: 'task-calendar',
    title: "Read and change a day in Calendar",
    requires: ['tasks'],
    steps: [
      "Open Calendar. The filled circle marks today. A shaded date is selected. Choose Day, Week or Month to keep that date in view. The arrows move one day, week or month.",
      "Select a date for planned tasks, deadlines, reminders and completed work. Choose the completed count to jump to finished tasks. Add a task here to plan it for that date.",
      "In Week or Month, select another date to change the preview without leaving the grid. Open a task directly or choose Open day for the full agenda. Week groups repeat previews by task.",
      "In the tasks view, use a task’s Plan control to choose another day. For untimed tasks planned on the selected day, use Move up or Move down in Plan task to change their order."
    ]
  },
  {
    id: 'task-calendar-windows',
    title: "Move a plan with the mouse",
    requires: ['tasks', 'windows'],
    steps: [
      "In Calendar on Windows, drag a task’s planning handle onto a visible date to change its planned day. In the day view, drag it above or below another untimed planned task to change their order."
    ]
  },
  {
    id: 'task-overview',
    title: "Choose what deserves your attention today",
    requires: ['tasks'],
    steps: [
      "Today opens with three counts. Overdue includes tasks past their due date or time. Due today includes all open deadlines today. My picks includes every task you chose for today, even when it is also due. Select a count to see its tasks, then Show all to return.",
      "Open Daily brief to review progress, estimates and deadlines. Expand Plan the rest of your day for suggestions. If you selected a count, choose Show all first. Filter by list or minutes available. Pick for Today keeps the original plan and deadline. Not today skips a suggestion. Undo reverses the last choice.",
      "Browse undated work shows tasks without dates. Find more tasks keeps the selected list in Search. Group by list in Today’s List actions gathers tasks by list."
    ]
  },
  {
    id: 'task-lists',
    title: "Organize lists and groups",
    requires: ['tasks'],
    steps: [
      "Open Tasks on your phone or use the desktop sidebar. Under My lists, open a list or choose + to create one.",
      "Choose Edit beside My lists. Drag a list or group to reorder it, or use the arrows. Drop a list on a group heading to move it in, or on My lists to move it out.",
      "Select a name to rename it. For a list, use Move to for an existing group, New group or Pinned. Choose Done, then Save changes. Cancel leaves the saved order intact.",
      "Open the list’s actions → Edit list to change its sort order. With Manual, tap the arrows beside a task and choose Move up or Move down. Subtasks stay with their parent.",
      "Duplicate saved list makes a copy of its open tasks without their reminders. Remove list moves the original list’s tasks to Inbox after you confirm."
    ]
  },
  {
    id: 'task-sections',
    title: "Add a section to a list",
    requires: ['tasks'],
    steps: [
      "Open a list under My lists in the sidebar or under Tasks on your phone. If you’re in a section, tap the list name above it.",
      "Choose + Add section by the list title. Name it and choose Create section. It opens ready for your first task.",
      "To move an existing task, open it and choose Organize → Section. Select a section and save.",
      "Use the arrow beside a list to see its sections. Select the list name to see everything. Counts include open subtasks, even when collapsed. Checklist steps are separate.",
      "To rename, reorder or remove sections, choose List actions (… on a phone) → Edit list. Clear a section’s name to remove it. Its tasks stay in the list. Choose Save list."
    ]
  },
  {
    id: 'task-notes',
    title: "Format notes, add tags and recover an earlier edit",
    requires: ['tasks'],
    steps: [
      "Open a task and write in Notes. In Format notes, select words to make them bold or italic, or turn lines into a heading, quote, numbered list or bullets. Check the preview and choose Save changes.",
      "Under Organize, enter tags separated by commas. Keep details such as booking numbers in Notes. Save changes.",
      "After editing the task, open Files and task actions → Recent edits. Pick a version by its time. You can copy the old note or restore the fields named on its button."
    ]
  },
  {
    id: 'task-attachments',
    title: "Attach a receipt, photo or voice note",
    requires: ['tasks', 'native'],
    steps: [
      "Open the task → Files and task actions. Choose Attach file for a document or Choose photo for an existing picture. Select a supported photo or voice recording to preview it. Save file exports a copy. The × beside a filename removes the attachment.",
      "On Windows or Android, Record voice note and Take photo can capture directly from a microphone or camera. Allow access when the system asks, then review and save the capture.",
      "Leave space for the original on each device. If sync pauses after you attach a large file, update Kritado on every device, then choose Settings → Workspace sync → Sync now and confirm."
    ]
  },
  {
    id: 'task-checklists',
    title: "Break a task into steps or subtasks",
    requires: ['tasks'],
    steps: [
      "For small steps, open Checklist → Add step. For example, give “Pack for the trip” steps for a charger and passport. Save changes, then open the progress count on the task row to tick steps.",
      "For an item that needs its own dates or notes, open Organize → Subtasks → Add subtask. Open the subtask to schedule or complete it independently.",
      "Expand the parent’s progress count in its list to see its subtasks. To make a subtask stand alone, open its Organize section, select Detach from parent and save."
    ]
  },
  {
    id: 'task-repeat',
    title: "Set up and adjust a repeating task",
    requires: ['tasks'],
    steps: [
      "Open Schedule → Repeat. Choose a frequency and interval. For a fortnightly practice, choose Weekly, set Every to 2 and select the weekdays. Count from sets whether the next date follows the schedule or when you complete the task.",
      "Read the next occurrence preview. You can set a stop date or maximum number, choose how missed occurrences advance, and pause a series. Save changes to apply the rule.",
      "Reopen a saved repeating task to Skip this occurrence or Reschedule repeat. Review whether a move applies to this occurrence or to this and future occurrences, and whether the reminders should move with it."
    ]
  },
  {
    id: 'task-search',
    title: "Find tasks and keep a search as a filter",
    requires: ['tasks'],
    steps: [
      "Search finds titles, notes, tags, lists and steps. Filters narrow results by list, importance, status or time. Clear filters keeps your search words. In Tasks + Journal, choose Both to include journal entries.",
      "Open a result and save or cancel to return to the same search. For journal entries choose Back to search.",
      "In task results, expand Save this search. Name the filter and choose Save filter. Reopen it under Saved filters in Tasks or the desktop sidebar. Choose Manage saved search to update or remove it.",
      "Try “vehicle maintenance” when your task is called “Book the car service”. Related tasks can show other matching English titles below direct matches, even offline."
    ]
  },
  {
    id: 'task-templates',
    title: "Reuse a task or a whole list",
    requires: ['tasks'],
    steps: [
      "From New task, open Templates. Choose Use to fill in the task or Customize to adapt an example. Expand Template library to switch between Tasks, Lists and, in a combined workspace, Journal.",
      "To reuse a saved task, choose Files and task actions → Save as template. Editing a personal template changes the starting point for future tasks.",
      "A list template creates an ordinary list. Edit its sections and tasks as usual. From its actions, choose List templates → Save current list as template. Use the same template name to update it, or a new name to keep both."
    ]
  },
  {
    id: 'task-bulk',
    title: "Change several tasks together",
    requires: ['tasks'],
    steps: [
      "In Today or a list, open List actions → Select tasks. Today’s filters also apply to Select tasks and Share tasks. Tick the tasks, choose a change and use Apply to selected.",
      "When moving tasks, pick the destination list. The old section clears when the list changes. Open All tasks for deadlines across lists or More views → Unscheduled for work without dates."
    ]
  },
  {
    id: 'task-focus',
    title: "Run a focus session and track a habit",
    requires: ['tasks'],
    steps: [
      "Choose Focus in a saved task, or Today → Daily brief → Focus to start without a task. Choose the minutes and Start focus. Finish session records elapsed whole minutes on the selected task. Start 5-minute break starts a separate break timer.",
      "Enable Track as a habit under Organize on a repeating task and save. In Calendar, select a date and choose Review → Week to see habit streaks, focus minutes on completed tasks and plans still open that week."
    ]
  },
  {
    id: 'task-completion',
    title: "Revisit completed work and recover a task",
    requires: ['tasks'],
    steps: [
      "Select the circle beside a task to complete it. Undo reverses a recent completion. Open More views → Completed to find completed work across lists.",
      "The ring shows completed tasks on Today and in lists. For a soft tap or chime, choose Settings → Planning → Completion sound. Undo and synced changes stay quiet.",
      "Files and task actions → Move to Trash removes a task from your active lists. Open More views → Trash, choose the task, then Restore task to bring it back. Delete permanently requires confirmation and cannot be undone.",
      "For old repeats, open Completed → List actions → Clean up completed repeats. Select the list, series and age, then inspect the occurrences before choosing which ones to move to Trash."
    ]
  },
  {
    id: 'task-journal-link',
    title: "Record a dated update on a task",
    requires: ['tasks', 'journal'],
    steps: [
      "Use Notes for instructions such as “Ask for a receipt”. For a dated record, open the saved task and choose Write update. Check Journal date, enter “Receipt requested” and choose Save update.",
      "Open a linked entry from the task to read it. Choose Back to task to continue working.",
      "In Calendar, choose Tasks + Journal and select its date. The day shows tasks first and entries below. Choose Tasks only or Journal only when you want to focus on one."
    ]
  },
  {
    id: 'task-keyboard',
    title: "Capture and navigate with a keyboard",
    requires: ['tasks'],
    steps: [
      "Outside an input field or dialog, press N to open New task. Press Ctrl+K or ⌘K to search.",
      "In Week and Month, use Left or Right to move a day and Up or Down to move a week. Home and End select the first and last day of the week. Tab to Open day, then press Enter. Escape returns to the grid."
    ]
  }
];
