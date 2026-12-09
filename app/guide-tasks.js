export const taskLessons = [
  {
    id:'task-share-editable', title:'Give someone an editable checklist',
    steps:['In a list or Inbox, choose List actions → Share editable list. Select tasks and review their sections and checklist steps. Include notes or deadlines only when you want to send them.',
      'Preview the copy, then save or share its file. On the receiving device, choose List actions → Import editable list and review the tasks. Imported tasks and steps start unchecked.']
  },
  {
    id: 'task-inbox-review', title: 'Review the Inbox one task at a time',
    steps: ['Choose Inbox → List actions → Review Inbox. For a task like “Call the plumber”, choose File task to move it to Home, Pick for Today to work on it today, or Leave for later to skip it.',
      'Undo last decision takes you back one task. Stop review at any time. Picking a task preserves its plan and deadline.']
  },
  {
    id: 'task-time-budget', title: 'Find work that fits your available time',
    steps: ['Open a task’s Schedule → Times and alerts, enter an estimate in minutes and save.',
      'In Today → List actions → Find work by time enter 20 to see open tasks estimated at 20 minutes or less. Choose Include tasks without estimates to widen the search, or save the filter.']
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
      "Open Inbox, type “Bring the library card” in Add a task, and press Enter or Add. In a named list, the same field files the task there. On Today it plans the task for today.",
      "Try “Call tomorrow at 9am #errands”. Review the recognized fields before adding. Tap a field to keep its words in the title, or choose Keep text for the whole line. An @ followed by an existing list name selects that list.",
      "Open New task and paste one title per line to add several tasks at once. Expand Capture options to pick the destination list, planned date or a template. Open a saved task to add notes and checklist steps."
    ]
  },
  {
    id: 'task-paste',
    title: "Turn a link or pasted email into a task",
    requires: ['tasks'],
    steps: [
      "Open New task → Capture options → Paste link. Paste an HTTPS address, give the task a title and choose its list. Add task saves the address in Notes. Leaving the title empty uses the website name.",
      "For copied email or text, choose Paste email or content. Paste into Content and check the title. Choose Task if a destination picker is shown, then Save. Find it in your default Quick Add list or Inbox."
    ]
  },
  {
    id: 'task-email-file',
    title: "Turn an email or text file into a task",
    requires: ['tasks', 'native'],
    steps: [
      "From New task → Capture options, choose Open email or text file and select an email (.eml) or plain text file. Review its title and content before saving it as a task. If an unfinished share is waiting, open it from Drafts."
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
      "Under Times and alerts, set Start time, Estimate (minutes) and Due time. Use Remind me for the first alert and Add reminder for extra alerts. Choose Save changes.",
      "Use Pick for Today in Schedule to pick a task while keeping its existing plan and deadline. To change a plan date, choose Set plan date to today and Save changes. The star marks a task important until you turn it off."
    ]
  },
  {
    id: 'task-calendar',
    title: "Read and change a day in Calendar",
    requires: ['tasks'],
    steps: [
      "Open Calendar and choose Week or Month. Select a date to see the tasks planned, due, selected, reminded or completed that day. Open a task title to see the details behind its date.",
      "Look for Repeat previews on future dates. A completion-based repeat shows a tentative date. Use the arrows to visit adjacent days and Back to week or Back to month to return to the grid.",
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
      "Choose tasks opens Suggestions. Choose Pick for Today or Not today. Undo reverses the last choice. For upcoming deadlines and this week’s completions, open List actions → Overview.",
      "Expand Browse undated work to find tasks without dates, or Open full suggestions search for more choices. Group by list in Today’s List actions gathers the tasks by list."
    ]
  },
  {
    id: 'task-lists',
    title: "Organize lists and sections",
    requires: ['tasks'],
    steps: [
      "Choose New list, give it a name and color, and choose Add section for each group of tasks. Rename a section to keep its tasks together. Set Group to collect related lists, or choose Pin to the top of Lists. In a task, open Organize to select its list and section.",
      "Open the list’s actions → Edit list to change its sort order. Choose Manual to move tasks up or down within a section.",
      "Duplicate saved list makes a copy of its open tasks without their reminders. Remove list moves the original list’s tasks to Inbox after you confirm."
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
      "On Windows or Android, Record voice note and Take photo can capture directly from a microphone or camera. Allow access when the system asks, then review and save the capture."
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
      "Use Search tasks to find a title, note, tag, list name or checklist step. Open Filters to choose a list, Important only or a status such as Open, Completed, Planned or due, or Suggested for Today.",
      "Enter a Saved filter name and choose Save filter. Reopen it under Saved filters in navigation. Change the criteria and save again, or choose Remove filter.",
      "Try “vehicle maintenance” when your task is called “Book the car service”. Related tasks can show other matching English titles below direct matches, even offline."
    ]
  },
  {
    id: 'task-templates',
    title: "Reuse a task or a whole list",
    requires: ['tasks'],
    steps: [
      "From New task, open Templates. Choose Use to fill in the task. You can edit it before adding it. Under Examples, Customize saves your own version.",
      "To reuse a saved task, choose Files and task actions → Save as template. Editing a personal template changes the starting point for future tasks.",
      "A list template creates an ordinary list. Edit its sections and tasks as usual. From its actions, choose List templates → Save current list as template. Use the same template name to update it, or a new name to keep both."
    ]
  },
  {
    id: 'task-bulk',
    title: "Change several tasks together",
    requires: ['tasks'],
    steps: [
      "Open a day or list, then its actions menu → Select tasks. Tick the tasks you want to change. Choose Plan for a date, Pick for Today, Move to list, Complete or Move to Trash, then Apply to selected.",
      "When moving tasks, pick the destination list. A task’s old section is cleared when it moves to a different list. Look in More views → All tasks to find deadlines across lists or Unscheduled for work without dates."
    ]
  },
  {
    id: 'task-focus',
    title: "Run a focus session and track a habit",
    requires: ['tasks'],
    steps: [
      "Open Today → List actions → Focus and review. Choose a task and the number of minutes, then Start focus. Choose Finish session to record elapsed whole minutes. Start 5-minute break starts a separate break timer.",
      "To track a daily habit, enable Track as a habit under Organize on the task and save. Open This week and habits in Focus and review to see completion streaks and focus minutes on tasks completed this week."
    ]
  },
  {
    id: 'task-completion',
    title: "Revisit completed work and recover a task",
    requires: ['tasks'],
    steps: [
      "Select the circle beside a task to complete it. Undo reverses a recent completion. Open More views → Completed to find completed work across lists.",
      "Files and task actions → Move to Trash removes a task from your active lists. Open More views → Trash, choose the task, then Restore task to bring it back. Delete permanently requires confirmation and cannot be undone.",
      "For old repeats, open Completed → List actions → Clean up completed repeats. Select the list, series and age, then inspect the occurrences before choosing which ones to move to Trash."
    ]
  },
  {
    id: 'task-journal-link',
    title: "Keep a dated note with a task",
    requires: ['tasks', 'journal'],
    steps: [
      "In a task, open Files and task actions → Journal references → Add task note. Write what happened and choose Save note. Open Journal references again to revisit that dated entry.",
      "In Calendar, choose Tasks + Journal and select its date. The day shows tasks first and entries below. Choose Tasks only or Journal only when you want to focus on one."
    ]
  },
  {
    id: 'task-keyboard',
    title: "Capture and navigate with a keyboard",
    requires: ['tasks'],
    steps: [
      "Outside an input field or dialog, press N to open New task. Press Ctrl+K or ⌘K to search.",
      "Focus a date in Calendar. Left and Right move a day, Up and Down move a week and Home or End selects the first or last day of the displayed week. Press Enter to open the day and Escape to return."
    ]
  }
];
