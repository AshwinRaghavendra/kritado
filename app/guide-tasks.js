export const taskLessons = [
  {
    id:'task-share-editable', title:'Share an editable checklist',
    steps:['Open a list or Inbox and choose List actions → Share tasks → Editable copy. Select tasks. Choose Titles only for a simple list, or check the sections and steps in the preview. You can also include notes and deadlines.',
      'Preview the copy, then save or share the file. The recipient can choose Import editable list under Tasks to review it. Imported tasks and steps start unchecked.']
  },
  {
    id: 'task-inbox-review', title: 'Review the Inbox one task at a time',
    steps: ['Choose Inbox → Review Inbox. For a task like “Call the plumber”, choose File task to move it to Home, Pick for Today to add it to your day, or Leave for later to skip it.',
      'Choose Undo last decision to go back one task or Stop review to finish. Picking a task for Today keeps its planned date and deadline.']
  },
  {
    id: 'task-time-budget', title: 'Find work that fits your available time',
    steps: ['Open the task, expand Schedule and estimate how many minutes you need. Save your changes.',
      'In Today, choose What can I do in 15 minutes? when a short task is available. For other durations, open Daily brief → Plan the rest of your day. Enter 20 in Minutes available to see tasks you expect to finish in 20 minutes or less. You can also select Include tasks without estimates. To save this filter, choose Open in Search.']
  },
  {
    id: 'task-check-back', title: 'Remember to follow up',
    steps: ['Open the task and expand Schedule. Set a date under “Waiting for reply” and save. The task appears in Today from that date onward. Its deadline stays the same.',
      'Choose Waiting for reply in Task views or Waiting in Search to see tasks that need a reply. When you get a reply, clear the date and save.']
  },
  {
    id: 'task-capture',
    title: "Capture a task before you forget it",
    requires: ['tasks'],
    steps: [
      "Open Tasks → Inbox on your phone or Inbox in the desktop sidebar. Type “Bring the library card” in Add a task, then press Enter or choose Add. You can also add tasks directly to a list. Add a task in Today to put it on today’s plan.",
      "Try “Call tomorrow at 9am #errands”. Check the date, time and tag before adding the task. Tap a field to keep those words in the title, or choose Keep text for the whole line. To choose a list, type @ followed by its name.",
      "Choose the arrow beside Add a task to open your draft in New task. Choose a list, plan date or deadline. Set Remind me or Repeat, or choose Templates for notes and steps. Starting from Today also plans the task for today with New task or the N shortcut.",
      "For several tasks, enter one title per line. Check the preview for dates, lists, reminders and repeats. Use each line keeps the details you typed. Choose No reminders or Never to clear reminders or repeats for every task. Set for all gives them the same reminder."
    ]
  },
  {
    id: 'task-paste',
    title: "Turn a link or email into a task",
    requires: ['tasks'],
    steps: [
      "Open New task → Paste link. Paste an HTTPS address, then check the list and planned date. Leave the title blank to use the website name. Choose Add task to save the link in Notes.",
      "To save an email or message, choose New task → Paste text. Paste the text into Message, check the title and date, then choose Save task. If you also use Journal, choose Note to save the message there with the tag #saved-note."
    ]
  },
  {
    id: 'task-smart-capture',
    title: "Use Smart Capture to scan a screenshot",
    requires: ['tasks', 'native'],
    steps: [
      "In New task, choose Scan screenshot. Kritado reads the image on your device, even if you’ve turned off date recognition in task titles.",
      "Choose Task and check the suggested date. For meetings, choose “Plan for”. For deadlines, choose “Due by”. Select a suggested date or choose Change date or time. Check the local time and reminder.",
      "To keep the text or screenshot, select Include text in notes or Attach original image. For a separate calendar event, select Review in Calendar after saving. Choose Save task, then review and save the event in your calendar app."
    ]
  },
  {
    id: 'task-email-file',
    title: "Turn an email or text file into a task",
    requires: ['tasks', 'native'],
    steps: [
      "In New task, choose Open email or text. Select an email (.eml) or a plain text file. Check the title and text before saving the task. If you shared a file but haven’t saved it yet, look in Drafts."
    ]
  },
  {
    id: 'task-drafts',
    title: "Resume a draft or edit a task",
    requires: ['tasks'],
    steps: [
      "Return to the list or day where you started the task. You can also go to Drafts and choose Open beside the item. To delete the draft, choose Discard and confirm.",
      "To edit a task, open it and change the title or notes. Choose Save changes to keep your edits or Cancel to discard them. To make a copy instead, choose More task actions → Duplicate."
    ]
  },
  {
    id: 'task-plan',
    title: "Plan work, set deadlines and add reminders",
    requires: ['tasks'],
    steps: [
      "Open a task and expand Schedule. Use Plan for to choose when you’ll work on it and Due to set a deadline. You might plan to pay a bill on Monday even though it’s due Friday.",
      "Set Start time and Due time, then estimate how many minutes you need. Use Remind me for the first alert and Add reminder for any others. Choose Save changes.",
      "In Schedule, choose Add to My picks or Remove from My picks. Neither changes the planned date or deadline. To move the planned date, choose Set plan date to today. Choose Save changes. Use the star to mark the task as important."
    ]
  },
  {
    id: 'task-calendar',
    title: "View and rearrange tasks in Calendar",
    requires: ['tasks'],
    steps: [
      "In Calendar, a filled circle marks today and shading shows the selected date. Switch between Day, Week and Month without losing your place. Use the arrows to move forward or back.",
      "Select a date to see plans, deadlines, reminders and completed work. Select the number of completed tasks to jump to them. Tasks you add here are planned for the selected date.",
      "In Week or Month, select a date to preview it. Select a title to open the task, the circle to complete it or Open day for the full agenda. In Week, you can see upcoming repeats grouped by task.",
      "In Day, choose Calendar actions (···) to select or share tasks, even in Tasks + Journal. In the Tasks view, choose Plan task to move a task to another day. Move up and Move down reorder visible tasks in the same Planned group that have no start time."
    ]
  },
  {
    id: 'task-calendar-windows',
    title: "Move a plan with the mouse",
    requires: ['tasks', 'windows'],
    steps: [
      "In Calendar on Windows, drag a task’s planning handle to another date. In Day, you can drag tasks without a start time above or below each other to change their order."
    ]
  },
  {
    id: 'task-overview',
    title: "Choose what deserves your attention today",
    requires: ['tasks'],
    steps: [
      "Today counts each task once. A task can match several filters. Overdue lists tasks past their deadline. Due today lists open tasks due today. My picks shows tasks you chose for today, including any that are also due. Select a count to see those tasks, then choose Show all to go back.",
      "To review progress, estimates and deadlines, open Daily brief. If you selected a count, choose Show all first. Expand Plan the rest of your day for suggestions. Filter by list or time available. Choose Pick for Today to keep the original dates, Not today to skip a suggestion or Undo to reverse your last choice.",
      "Choose Browse undated work to see tasks without dates. Choose Find more tasks to search the selected list. To group tasks by list in Today, choose Group by list."
    ]
  },
  {
    id: 'task-lists',
    title: "Create a list or change its color",
    requires: ['tasks'],
    steps: [
      "Open Tasks on your phone or use the desktop sidebar. Choose + beside My lists and enter a name. The optional Purpose appears above the tasks when you open the full list.",
      "Choose a List color to preview the background tint. High contrast keeps the usual background. Choose Create list.",
      "To change the color, purpose or sort order later, open the list and choose List actions → Edit list. Make your changes and choose Save list.",
      "Choose Duplicate saved list to copy open tasks without reminders. If you choose Remove list and confirm, Kritado moves its tasks to Inbox."
    ]
  },
  {
    id: 'task-groups',
    title: "Organize lists and groups",
    requires: ['tasks'],
    steps: [
      "Choose New group (the folders beside My lists), enter a name and choose Create group. You can leave a group empty or open it and choose New list.",
      "To add an existing list, choose … beside the group, then Move a list here. Select a list, choose Done and save your changes.",
      "Choose Edit beside My lists to reorder lists and groups by dragging or using the arrows. Drop a list on a group to move it in, or on My lists to take it out.",
      "Select a list name to rename it or use Move to for another group or Pinned. Select a group name to rename it or choose Remove group. Removing a group keeps its lists and tasks. Choose Save changes."
    ]
  },
  {
    id: 'task-reorder',
    title: "Drag tasks into order or move them between sections",
    requires: ['tasks'],
    steps: [
      "Open a list under My lists. Press and hold a task title until it lifts. Drag up or down and release at the line. Subtasks move with their parent.",
      "To move between sections, open the full list and drop the task on a section heading, an empty section or No section. This keeps the current sort order.",
      "If the list sorts automatically, Kritado asks before switching to Manual for an exact position. Press Esc to cancel a drag or choose Undo after a move.",
      "You can also choose … beside the task, then Move up, Move down or Move to section."
    ]
  },
  {
    id: 'task-list-notes',
    title: "Keep list reminders and reuse a checklist",
    requires: ['tasks'],
    steps: [
      "Open a list and choose Add to list → Add to Keep in mind. Type a reminder and choose Add. It stays above the tasks without a deadline or alert.",
      "To see the reminder in Today → Daily brief, open the reminder, select Show in Daily brief and save. You can pick one item across all lists. Choose Not today to hide it for the day.",
      "For a routine like packing a gym bag, choose Add to list → New reusable checklist. Name it, enter one item per line and choose Create checklist.",
      "Check off items below the open tasks. Choose Reset to clear the checks and use the list again. These checks stay separate from task progress."
    ]
  },
  {
    id: 'task-list-pin',
    title: "Pin a journal entry to a list",
    requires: ['tasks','journal'],
    steps: [
      "Open a list and choose Add to list → Pin journal entry. Select an entry by title or date. Its title and excerpt appear on the list even when journal previews are off.",
      "Select Show in Daily brief if you want to see the entry in Today → Daily brief. This replaces any previous pick from your lists. Choose Pin entry.",
      "Open the pin above the tasks to read the original entry. To change or remove it, choose the pencil beside the pin. Unpin keeps the entry in Journal."
    ]
  },
  {
    id: 'task-sections',
    title: "Add a section to a list",
    requires: ['tasks'],
    steps: [
      "Open a list under My lists in the sidebar or under Tasks on your phone. If you’re in a section, tap the list name above it.",
      "Choose + Add section beside the list title. Name the section and choose Create section. You can now add tasks to it.",
      "To move an existing task, open it and choose Organize → Section. Select a section and save.",
      "Use the arrow beside a list to see its sections. Select the list name to see all tasks. Counts include open subtasks even when they’re collapsed, but exclude checklist steps.",
      "Choose Manage section next to a heading to rename a section, move it up or down, or remove it. Its tasks stay in the list. Choose Save sections."
    ]
  },
  {
    id: 'task-notes',
    title: "Format notes, add tags and recover an earlier edit",
    requires: ['tasks'],
    steps: [
      "Write in Notes. Select text and use the formatting bar to make it bold or italic, add a heading or quote, or create a numbered or bulleted list. Choose Save changes.",
      "Below the title, enter tags separated by commas. Keep details such as booking numbers in Notes. Save changes.",
      "Open Recent edits. Choose a version by date and time. Copy the earlier note or check which fields the Restore button will replace before you select it."
    ]
  },
  {
    id: 'task-attachments',
    title: "Attach a receipt, photo or voice note",
    requires: ['tasks', 'native'],
    steps: [
      "Open a task and find Attachments below Notes. Choose Attach file for a document or Choose photo for a picture. Select a supported photo or recording to preview it. Choose Save file to keep a copy or × beside the filename to remove the attachment.",
      "On Windows or Android, choose Record voice note or Take photo. Allow microphone or camera access when prompted, then review and save the recording or photo.",
      "Make sure each device has room for the original file. In a text-only workspace, photos, recordings and PDFs stay on the device where you added them. Save a protected backup there before moving to another device."
    ]
  },
  {
    id: 'task-checklists',
    title: "Break a task into steps or subtasks",
    requires: ['tasks'],
    steps: [
      "Select the task title to open its details. The progress count with an arrow shows or hides steps and subtasks. The circle completes the task.",
      "In the task details, choose Checklist → Add step. For “Pack for the trip”, add “Pack charger” and “Pack passport”. Choose Save changes, then select the progress count to check off each step.",
      "For an item that needs its own dates or notes, open Subtasks → Add subtask. Open the subtask to schedule or complete it independently.",
      "To turn a subtask into a separate task, open it, choose Organize → Detach from parent and save."
    ]
  },
  {
    id: 'task-repeat',
    title: "Set up and adjust a repeating task",
    requires: ['tasks'],
    steps: [
      "Open Repeat in the task, or select its frequency in the list. To repeat every other week, choose Weekly, set Every to 2 and select the days. Under Count from, choose Scheduled date or Completion to decide when the next interval starts.",
      "Check the next date, set an end date or pause the series. Choose Save changes. If you completed a paused task, clear Pause repeat, save and use its checked circle to reopen it.",
      "Open a repeat preview to see the date. To make a change, choose Edit current task and check the date on Skip, or choose Reschedule repeat. When rescheduling, choose whether to move just this occurrence or all future ones too. Decide whether to move the reminders."
    ]
  },
  {
    id: 'task-search',
    title: "Find tasks and keep a search as a filter",
    requires: ['tasks'],
    steps: [
      "Search looks through titles, notes, tags, lists and steps. Select Open, Important, Waiting or Completed for a quick filter. Select it again to clear it. For a specific list or time, choose Filters. Choose Clear filters to keep just your search words. In Tasks + Journal, choose Both to include journal entries.",
      "Open a task, then save or cancel to return to your results. From a journal entry, choose Back to search.",
      "Under Filters in task search, expand Save this search. Name the filter and choose Save filter. Reopen it under Saved filters in Tasks or the desktop sidebar. Choose Manage saved search to update or remove it.",
      "Try searching for “vehicle maintenance” to find “Book the car service”. Look below the direct matches for related English task titles. This works offline."
    ]
  },
  {
    id: 'task-templates',
    title: "Reuse a task or a whole list",
    requires: ['tasks'],
    steps: [
      "From New task, open Templates. Choose Use to fill in the task or Customize to adapt an example. Expand Template library to switch between Tasks, Lists and, in a combined workspace, Journal.",
      "To reuse a saved task, choose More task actions → Save as template. Edits to a template apply only to future tasks.",
      "A list template creates an ordinary list. Edit its sections and tasks as usual. From its actions, choose List templates → Save current list as template. Use the same template name to update it, or a new name to keep both."
    ]
  },
  {
    id: 'task-bulk',
    title: "Change several tasks together",
    requires: ['tasks'],
    steps: [
      "In Today or a list, choose Select tasks. Check the tasks, choose a change and select Apply to selected. Any filters on Today also apply when you select or share tasks.",
      "Choose a destination list to move the tasks. Moving them to a new list clears their previous section. Open All tasks to see deadlines across lists, or Task views → Unscheduled for tasks without dates."
    ]
  },
  {
    id: 'task-focus',
    title: "Run a focus session and track a habit",
    requires: ['tasks'],
    steps: [
      "Choose Focus in a saved task, or Today → Daily brief → Focus to start without a task. Set the duration and choose Start focus. Reopen the timer from the top bar. Choose Finish session to record whole minutes on the task. For a separate timer, choose Start 5-minute break.",
      "Choose Track as a habit below Repeat and save. Reopen the task and select Weekly progress. Habits shows how many scheduled days you completed through today. For another week, select a date in Calendar and choose Review → Week."
    ]
  },
  {
    id: 'task-completion',
    title: "Revisit completed work and recover a task",
    requires: ['tasks'],
    steps: [
      "Select the circle beside a task to complete it. If you make a mistake, choose Undo. Open Task views → Completed to find finished tasks across lists.",
      "The progress ring in Today and in lists shows how many tasks you’ve completed. Choose a sound in Settings → Planning → Completion sound. Undoing a task or syncing a change won’t play a sound.",
      "To remove a task, choose Move to Trash. Choose Undo to bring it back immediately. To bring it back, open Task views → Trash, select the task and choose Restore task. If you confirm Delete permanently, you can’t undo it.",
      "For old repeats, open Completed → List actions → Clean up completed repeats. Choose the list, series and age. Review the completed tasks before deciding which ones to move to Trash."
    ]
  },
  {
    id: 'task-journal-link',
    title: "Record a dated update on a task",
    requires: ['tasks', 'journal'],
    steps: [
      "Use Notes for instructions such as “Ask for a receipt”. For a dated record, open the saved task and choose Write update. Check Journal date, enter “Receipt requested” and choose Save update.",
      "Open a linked entry from the task to read it. Choose Back to task to continue working.",
      "In Calendar, choose Tasks + Journal and select the entry’s date. Tasks appear above entries. To see just one, switch to Tasks only or Journal only."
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
