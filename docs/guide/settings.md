# Settings, widgets and assistant access

Open **Settings** at the bottom of the desktop sidebar or tap the gear at the top of the phone screen. To transfer your work or bring in a file, see [Sync, backups and imports](data.md).

![Desktop Settings showing Preferences, This device, Workspace data and Support](../screenshots/settings/settings.png)

## Change a preference

1. Open a section such as **Planning**. Use a checkbox to turn a feature on or off. Select a row that shows a value to see the available choices.
2. Each setting has a short explanation beside it or above the choices. A check mark shows the current selection. With a keyboard, use the arrow keys to move and Enter to choose.
3. Use the path above the heading to go back one or more levels. You can change other preferences before saving.
4. Choose **Save settings** when it appears. **Cancel** discards pending changes, including the appearance preview. On a keyboard, Escape backs out one level at a time.

Changing the sync interval, connecting an assistant, applying sticky note colors and exporting a file all take effect without **Save settings**. Choosing **Cancel** afterward won’t undo those actions.

## Choose what opens first

Choose **Settings → Home workspace**, select the tools you want and choose **Save settings**. Switch back at any time to see hidden tools and their settings.

- **Tasks + Journal** opens Today with both areas available. Use this for linked tasks and entries or the combined Quick capture widget.
- **Tasks** opens Today and hides Journal tools.
- **Journal** opens your journal timeline and hides task planning, reminder controls and task imports. Look for **Calendar** in place of **Planning** to change the first day of the week.

![Home workspace choices with Tasks + Journal selected](../screenshots/settings/home.png)

Your choice changes what you see. Backups and sync can still include hidden tasks and journal entries.

## Appearance

[Try a different look in the demo](https://ashwinraghavendra.github.io/kritado/sample.html#appearance)

Open **Settings → Appearance**. The preview at the top shows how your changes affect open and completed tasks and journal text.

- **Color theme** sets the colors of highlights and buttons. Choose **Blue**, **Royal Blue & Gold** (the default), **Clay**, **Plum**, **Graphite** or **Nakshatra**.
- **Nakshatra** adds celestial borders and selects **Tiro Devanagari Sanskrit**. To keep the ornaments with another font, choose the theme first and the font second.
- **Display mode** follows your device’s theme by default (**System**). Select **Light** or **Dark** to keep the same appearance regardless of device settings.

![Nakshatra in Dark mode with its ornaments, task preview and Tiro font](../screenshots/settings/appearance.png)

### Make text easier to read

All four font choices work offline. **Ubuntu Sans** is the default. Try **Atkinson Hyperlegible Next** to distinguish similar letters, **Noto Serif** for serif text or **Tiro Devanagari Sanskrit** for a traditional book style. You can change the font independently of the color theme.

Kritado automatically uses **Shobhika** for Devanagari, **Noto Serif Kannada** for Kannada and **Noto Serif Telugu** for Telugu. You can mix scripts in one title or paragraph. Kritado matches their size to your chosen English font. Turn on **Larger text** to enlarge them together. The fonts work offline and don't change your saved text.

![Font picker listing all four offline fonts and showing the current selection](../screenshots/settings/font.png)

- **Density** defaults to **Comfortable**. **Compact** shows more tasks without changing the text size.
- **High contrast** strengthens dividers and secondary labels. **Larger text** increases type size throughout the app. You can combine them.
- **List colors on calendar** shows each task in its list’s color. Turn it off to hide these marks in Calendar without changing the list colors.

Choose **Save settings** to keep your changes.

### Check spelling while you write

Kritado uses the spelling tools available on your device. While editing a task or journal entry, right-click an underlined word on a computer. On a phone, tap the word or look above the keyboard for suggestions.

If you don’t see suggestions, check that spelling is enabled for the language you’re using in your device or keyboard settings. Kritado skips spell checking in search fields, tags, web addresses and passwords.

## Planning and Quick Add

[Explore planning defaults in the demo](https://ashwinraghavendra.github.io/kritado/sample.html#planning)

Open **Settings → Planning**. Under **First day of the week**, choose **System region** to follow your device, or choose **Monday** or **Sunday**. Check the new layout in Calendar after saving.

![Planning controls for the week, completion feedback, recognized fields, Quick Add and missed plans](../screenshots/settings/planning.png)

### Keep or remove recognized words

1. **Recognize fields in new task titles** is on by default. It identifies dates, repeats, existing lists and tags as you type.
2. Under **Default list for Quick Add**, choose **Inbox** or a named list. When you add a task from an open list or the Inbox, Kritado puts it there instead.
3. Save the settings and try typing `Water the herbs tomorrow`. Check the suggested date before adding the task.
4. To keep “tomorrow” in the title while also setting the planned date, turn on **Keep recognized words in the task title**. With that option off, the saved title is **Water the herbs**.

For one task, use **New task → Text recognition → Recognize dates, repeats, lists, and tags**. **Paste text** and **Scan screenshot** work independently of this setting. Scanning requires the installed app.

### Decide what happens to missed plans

Under **Unfinished plans**, choose what happens to a task you didn’t finish. Suppose you planned it for yesterday and it’s due on Friday.

- **Show in Missed plans** keeps yesterday’s planned date and shows the task in **Today**.
- **Hide on Today** keeps the original planned date and hides the missed plan. The task can still appear in **Today** when it’s due.
- **Move to today automatically** changes the planned date without moving Friday’s deadline or any reminders. Pausing reminders also pauses automatic moves. A repeating task stays in place if moving it would overlap the next occurrence or pass the series end date.

![Unfinished plans choices with Show in Missed plans selected](../screenshots/settings/unfinished.png)

### Hear or feel a completion

Choose **Completion sound** and select **Soft tap** or **Chime** to hear a preview. **Silent** is the default. On supported phones, **Light haptic** adds a brief vibration if your device settings allow it. Save these preferences on each device.

![Completion sound choices with Silent selected](../screenshots/settings/sound.png)

Check off a task in Kritado. Once it’s saved, the check mark and progress ring update. Finishing the last open task may briefly highlight the ring in gold. The ring counts subtasks but excludes deleted and skipped items. Undoing or reopening a task, changing several tasks at once, syncing, assistant actions and failed saves don’t play a sound. Turn on reduced motion on your device to skip decorative animations.

## Reminders

In **Settings → Reminders**, choose when you receive alerts and whether they show task titles. You can preview the settings in the browser demo. Install Kritado to receive notifications.

1. Turn on **Hide task titles in reminder notifications** for a generic “Task reminder” alert. With it off, the task title can appear on the lock screen. This choice stays on this device. You can also preview it in **Workspace sync** when connecting a new device.
2. Set both **Quiet hours start** and **Quiet hours end**. For example, a start of 10 PM and an end of 7 AM delay overnight reminders until morning. Clear both times or set matching times to turn quiet hours off.
3. For a longer break, set **Pause reminders through** to the last day away. Reminders and automatic moves of unfinished plans resume the next day. Clear the date to resume sooner.
4. Choose **Save settings**. In the installed app, reopen **Reminders → Check reminders**, respond to any permission request and read the status. Test with a task that has a future reminder.

![Phone preview with task titles hidden and quiet hours running overnight from 10 PM to 7 AM](../screenshots/settings/reminders.png)

### If an alert is missing

- **Windows** can show reminders while Kritado is open or in the notification area. Choose **Enable reminders after Quit** to let Windows Task Scheduler launch Kritado when a reminder is due and you’re signed in. Task Scheduler stores the next reminder time and the app’s location. Keep the app in that folder. Choose **Disable reminders after Quit** to turn this off immediately.
- **Android** needs notification access. If prompted, enable **Task reminders** in the system notification settings. If Kritado reports possible delays, check **Alarms & reminders** for Kritado in Android Settings.
- **Windows and Android** offer **Complete** and **Snooze 10 min** on supported alerts. Expand the Android notification to see the actions. Open **Today → Missed reminders** to review a missed alert. **Dismiss** clears the alert and leaves the task available.
- **iPhone and iPad** open the task when you tap the alert. Complete or reschedule it in Kritado. Reopen Kritado to queue later alerts if more than 64 are due. There is no missed-reminder list on iOS.

## Journal previews

In **Settings → Journal**, turn on **Show journal previews** and choose **Save settings** to show excerpts in Calendar, Daily brief and search. With previews off, Calendar shows entry counts and project updates show the book and date. A pin on a task list always shows the entry title and excerpt.

![Show journal previews turned on with Save settings available](../screenshots/settings/previews.png)

Check sticky notes, tag widgets and assistant access separately. Each has its own controls for what it can display or read.

## Activity

[See activity for the past four weeks in the demo](https://ashwinraghavendra.github.io/kritado/sample.html#activity)

Open **Settings → Activity** for a summary of the last 28 days, including today. The report covers the tools you enabled in **Home workspace**. Kritado calculates it on your device without sending your data to an analytics or advertising service.

![Activity with four weeks of task counts and three highlighted journal dates](../screenshots/settings/activity.png)

1. Select a week to compare **Created** with **Completed**. If you create a task this week and finish it next week, it counts as created this week and completed next week. Deleted and skipped tasks are excluded.
2. Select a highlighted date under **Journal** for that day’s entries. Multiple entries on one date count as one day with writing.
3. In a combined workspace, choose **Entries with linked tasks** when available. Open the entry to read the surrounding text or select the linked task to work on it. Choose **Show more** for longer results.

![A plan for the balcony and its linked task Choose plants for the window box](../screenshots/settings/linked.png)

## Reuse a template

Open **New task → Templates**, **Journal → More journal options → Templates** or **New list → List templates**. Expand **Template library** to switch categories. Your saved templates appear first. Expand **Examples** to see the built-in templates.

![Template library with Tasks, Journal and Lists and three task examples](../screenshots/settings/templates.png)

### Tasks

1. Choose **Use** beside **Prepare for a meeting**, **Send a follow-up** or **Review a document**. If a draft has a different title, review the prompt before replacing it.
2. Adjust the title, list and dates, then choose **Add task**. A template creates one task at a time. Choose **Remove template** before entering several tasks.
3. To adapt a template, select **…** beside an example and choose **Customize**, or choose **New template**. Enter **Template name**, **Task title**, optional **Notes**, one checklist step per line and comma-separated **Tags**. Choose **Save template**.

![Customize a copy showing meeting notes and three separate checklist lines](../screenshots/settings/customize.png)

A template accepts up to 200 steps of 500 characters each and 30 tags of 50 characters each. To reuse a task you already have, open **More task actions → Save as template** and name it. It copies the title, notes, tags and unchecked steps. Set the schedule and add files when creating the new task.

### Journal

Choose **Use** beside **Daily reflection**, **Decision log**, **Weekly reflection**, **Morning plan**, **Meeting notes**, **A moment to remember** or **Gratitude**. To add prompts below what you’ve already written, open **Templates**, choose a template and confirm **Insert into this entry** when asked.

Choose **… → Customize** to adapt an example, **New template** to write prompts or **Entry options → Save as template** to start from a saved entry. Remove private details before saving. You can keep ten personal journal templates with up to 1,500 characters of writing prompts each.

To revise a personal task or journal template, choose **… → Edit**. Choose **Save template** to apply your changes to future copies. **Delete template** asks for confirmation. Editing or deleting a template leaves existing tasks and entries unchanged.

### Lists

- **Grocery checklist** creates a Groceries list with Produce and Pantry sections. **Weekly chores** creates three weekly tasks starting today.
- Open a named list and choose **List actions → List templates → Save current list as template**. Enter a new name, or use the same name and confirm to update an existing template.
- Include up to 50 open tasks. If the template is too large, shorten the notes or include fewer tasks. Tasks keep their sections, links to parent tasks in the template, notes, tags, unchecked steps and repeat pattern. Repeating tasks start today. Add specific deadlines, alerts and files to the new copy.
- Select a saved template name and enter a **New list name** to create the list. **Rename** changes the template name. **Delete** removes the template after confirmation and leaves existing lists in place.

## Widgets and shortcuts

**Privacy warning. Anyone who can see your desktop or Home Screen can read widget previews.** Check what a widget displays before pinning it. Widget settings apply only to this device.

The screenshot shows Android’s widget options with sample data. You’ll see **Widgets** if your version of Kritado supports them. The browser demo and the Mac developer build don’t include this section.

![Android layout preview with task, capture, journal, sticky note and tag widget choices](../screenshots/settings/widgets.png)

### Task list and Next up

- On **Windows**, choose **Settings → Widgets → Task list widget**. In the desktop checklist, select Today, a named list or a saved search. For Today, choose whether to **Show overdue tasks**. Selecting an open task completes it. Choose **Open in Kritado** to see the list or **Add task** to create a task.
- On **Android**, choose **Task list widget** for a checklist or **Next up widget** for the first open task. Confirm the launcher prompt. Tap **Choose a list** if needed, select Today, a list or a saved filter and choose **Save widget**. **Show overdue tasks** is available for Today. You can also open a named list and choose **List actions → Task list widget**.
- On **iPhone and iPad**, open a named list and choose **List actions → Task list widget → Allow this list**. Add Kritado’s **Task list** or **Next up** in the Home Screen widget gallery. Touch and hold the widget, choose **Edit Widget** and select the list. The widget can show titles for up to five open tasks. Reopen that list’s widget settings and choose **Remove from widget choices** to revoke access.

Mobile widgets follow the order you set for the list, then show any remaining tasks oldest first. Sorting the list temporarily in Kritado doesn’t change the widget. If the list is deleted or access changes, choose another list.

### Start a task or entry

On Android, choose **Add task widget**, **Write journal widget** or **Quick capture widget** in Settings and confirm that you want to add it to your Home Screen. On iPhone or iPad, press and hold the Home Screen, open the widget gallery and choose Kritado. **Quick capture** combines **Add task** and **Write entry**. Open the shortcut, write and save in Kritado.

On Android you can also long-press the app icon for **Quick Add** or **Write in journal**, or add the **Kritado Quick Add** tile in Quick Settings. On Windows, right-click the taskbar icon for **Quick Add** or **Today**. Try **Ctrl+Shift+N** if the global shortcut is available.

On Windows, **More task actions → Enable task links on Windows** sets this copy of Kritado to open task links. Use **Copy task link** on Windows or Android for a shortcut to a task already present on the receiving device.

### Sticky notes

1. In **Settings → Widgets → Sticky note appearance**, choose **Butter**, **Sky**, **Peach** or **Linen**. Turn on **Show title only** to hide excerpts. Untitled notes show their date.
2. Choose **Apply to sticky notes**. This changes all sticky notes on this device.
3. Open a saved entry in your journal timeline and choose **Entry options → Sticky note**. You can’t pin deleted entries or book-only chapters.
4. On Windows, choose **Show on desktop**. On Android, choose **Add to Home Screen** and confirm. On iPhone or iPad, choose **Make available to widgets**, add **Sticky note** in the widget gallery and use **Edit Widget** to select the entry.
5. Open the note to edit the entry in Kritado. Removing the widget leaves the entry intact. On iOS, choose **Remove from widget choices** in the entry’s sticky note options to revoke access.

### Journal tag

1. Save a personal entry with a tag, then open **Settings → Widgets → Tag widget**.
2. Select a **Journal tag** and check the preview. **Allow this tag** shows the dates and titles of up to three recent entries. New entries with that tag can appear automatically.
3. Use the desktop widget on Windows, choose **Add widget to Home Screen** on Android or add **Journal tag** from the iOS widget gallery.
4. All tag widgets on the device follow the same tag. Select another and choose **Replace shared tag**, or choose **Remove access** to stop sharing.

## Help and privacy

Open **Settings → Help & privacy** for offline help and the **Privacy policy**. The policy covers local storage, permissions, reminders, optional services, sharing and deletion.

![Help and privacy offering Getting started, Browse feature guide and Privacy policy in the sample](../screenshots/settings/help.png)

### Getting started

When you first open Kritado, choose a **Home workspace**. Choose **Add my first task** or **Write my first entry** to get started, **Try an example** to practice or **Skip guide** to continue. The available buttons depend on your workspace.

To practice again, choose **Getting started** under **Help & privacy**. Practicing won’t change your tasks or entries. In the combined workspace, choose **Create task** to see the link to Meeting notes. Choose **Back to meeting notes** to retry.

![Practice example after turning Send the estimate into a task linked to Meeting notes](../screenshots/settings/practice.png)

Use **Next** and **Back** to move through the examples. For tasks, try **Recognize date** and **Plan for tomorrow**. In Journal-only mode, try **Preview timeline entry** and **Try a search**. If you see **Reset example**, choose it to try again. Finish with **Start using Kritado** the first time or **Done** when revisiting the guide.

### Browse feature guide

[Search in-app help in the demo](https://ashwinraghavendra.github.io/kritado/sample.html#help)

Choose **Browse feature guide**. Open **Tasks and planning**, **Journal and books** or **Settings and integrations**. The guide shows instructions for your workspace and device. In **Find a feature**, type a few words such as `template`. Select a result to read the steps. Go back to **Search results** or use **Close guide** to return to your previous screen.

![Offline guide search for template returning task, list and journal lessons](../screenshots/settings/guide.png)

## Assistant access

**Privacy warning. Assistant access is off by default.** Once connected, a program can send selected content to an external AI provider and make permitted changes without asking again. Disconnecting stops future access but can’t recall copies already shared. Check your assistant’s privacy settings and start with a dedicated project book or list.

### Choose permissions

1. Open **Settings → Help & privacy → Assistant access → Choose access**. If the option is missing, your version of Kritado doesn’t support this integration. Opening the form doesn’t grant access.
2. On a desktop, enter a unique **Connection name**. On a phone or tablet, check which system integration the form names.
3. Check one or more items under **Task lists** or **Project books**, or choose a **Personal journal** permission. **Select all** includes only the lists or books available now. New ones stay private until you select them.
4. Check the selected destinations and recipient. Choose **Connect** to apply access immediately, or **Cancel** to leave it off.

In a long collection, filter by name and use **Select matches** to add the results to your selection. **Clear** unchecks the whole group, including items hidden by the filter.

Selected lists and books are read-only by default. Review the optional permissions before connecting.

- Under **Task lists**, share tasks, notes and checklist steps in the lists you check, including Inbox if selected. **Add tasks** allows new tasks and requested reminders. **Plan and complete** allows rescheduling and completing tasks, including repeats. Each permission applies to every selected list.
- **Default list for new tasks** is the destination when the assistant omits the list. With several lists, you can leave this unset if your client specifies a list each time. Siri’s **Add a task** shortcut needs a default when you share several lists.
- Under **Project books**, share existing and future book-only chapters, including those synced from other devices. Ordinary timeline entries filed in a selected book stay private under this permission. **Save updates** allows short progress notes in every selected book.
- **Questions for me** sends questions from all selected books to one task list. The assistant can create those tasks without reading the list’s other contents.
- **Hide from Daily brief** keeps selected books out of **Project updates**. Hiding a book for one connection hides it for all connections on this device. The assistant can still read it.
- Under **Personal journal**, **Add entries** lets the assistant create entries. **Search titles** shares matching titles and dates. **Read one entry** shares the selected text and future edits. **File this entry** lets the assistant add that entry to one chosen book while keeping it in your timeline.

### Connect the client

1. On Windows or a supported Mac developer installation, choose **Set up client**. Select **Codex**, **Claude Code**, **Claude Desktop**, **VS Code**, **Cursor**, **Hermes** or **CLI** and choose **Copy**.
2. Copy the example into the client’s private settings. Run command examples in PowerShell on Windows or Terminal on Mac. Keep the configuration out of shared projects. Restart the client session if required.
3. Close Settings and keep Kritado open, visible and unlocked. Ask the assistant to list its projects or read today’s tasks from the lists you selected.
4. Verify the program path on the first request. On Windows choose **Allow** only for the program you started. Choose **Cancel** for an unexpected prompt. The Windows request expires after 25 seconds. Retry from the client if needed.
5. Use **Another connection** for each additional desktop client, up to 12 connections. Programs using the same interpreter can share its identity.

On Android 16 or later, one connection covers apps authorized by Android to use AppFunctions. On supported iPhone and iPad installations, one connection covers Siri and Shortcuts. Close Settings and keep Kritado open and unlocked. The actions offered depend on your client.

Codex CLI has been checked with Windows and signed Mac Catalyst development builds. On Mac, one connection read two selected lists and two project books. The Windows check covered the earlier single-selection setup. See [Assistant compatibility and permissions](../assistants.md) for details.

### Edit, review or stop access

Choose **Edit access** on the connection. Check the updated selections and write permissions, then choose **Save changes**. The same client gets the revised permissions immediately on this device. Its connection ID and setup stay the same. No new pairing is needed.

For long selections, **View lists** and **View books** show all the names. An unavailable default stays selected until you change it. New tasks that rely on that default are blocked. If you remove a list and only one remains, new tasks go to the remaining list.

Open **Daily brief → Project updates** for the latest update per visible project book. Select the book for its history. If you only see its name and date, check **Show journal previews**.

Under **Assistant access → Recent changes**, review up to 100 changes from the last seven days. Choose **Open** to view a saved item. You can **Undo** eligible changes from the current session unless doing so would overwrite newer edits.

Choose **Disconnect** to revoke one client’s access. **Turn off all access** clears connections and recent change records on this device. Tasks and entries remain. Each device needs its own permissions, including after replacing a workspace.
