# Settings, widgets and assistant access

Open **Settings** at the bottom of the desktop sidebar or tap the gear at the top of the phone screen. To transfer your work or bring in a file, see [Sync, backups and imports](data.md).

![Desktop Settings showing Preferences, This device, Workspace data and Support](../screenshots/settings/settings.png)

## Change a preference

1. Open a section such as **Planning**. A check box switches a feature on or off. A row with a value opens a list of choices.
2. Read the explanation beside the control or at the top of the choices. A check mark identifies the current choice. With a keyboard, use the arrow keys to move and Enter to choose.
3. Use the path above the heading to go back one or more levels. You can change other preferences before saving.
4. Choose **Save settings** when it appears. **Cancel** discards pending changes, including the appearance preview. On a keyboard, Escape backs out one level at a time.

Actions with their own confirmation take effect separately. For example, changing the sync interval, connecting an assistant, applying sticky note colors or exporting a file takes effect without **Save settings**. Cancelling pending preferences leaves those actions in place.

## Choose what opens first

In **Settings → Home workspace**, choose the tools you use and select **Save settings**. Switching workspaces keeps your existing records. Switch back to see hidden tools and their settings.

- **Tasks + Journal** opens Today with both areas available. Use this for linked tasks and entries or the combined Quick capture widget.
- **Tasks** opens Today and hides Journal tools.
- **Journal** opens the writing timeline and hides task planning, reminder controls and task imports. Look for **Calendar** in place of **Planning** to change the first day of the week.

![Home workspace choices with Tasks + Journal selected](../screenshots/settings/home.png)

A workspace choice changes what appears on screen. A workspace backup or sync can still include the hidden area.

## Appearance

[Try a different look in the demo](https://ashwinraghavendra.github.io/kritado/sample.html#appearance)

Open **Settings → Appearance**. Watch the sample task, completed task and journal line at the top as you make changes.

- **Color theme** changes highlights and actions. Choose **Blue**, **Royal Blue & Gold** (the default), **Clay**, **Plum**, **Graphite** or **Nakshatra**.
- **Nakshatra** adds celestial borders and selects **Tiro Devanagari Sanskrit**. To keep the ornaments with another font, choose the theme first and the font second.
- **Display mode** defaults to **System**, following the device. Choose **Light** or **Dark** for a fixed appearance.

![Nakshatra in Dark mode with its ornaments, task preview and Tiro font](../screenshots/settings/appearance.png)

### Make text easier to read

**Font** works offline. **Ubuntu Sans** is the default. Try **Atkinson Hyperlegible Next** to distinguish similar letters, **Noto Serif** for serif text or **Tiro Devanagari Sanskrit** for Devanagari. Reopen **Font** to change your choice independently of the color theme.

![Font picker listing all four offline fonts and showing the current selection](../screenshots/settings/font.png)

- **Density** defaults to **Comfortable**. **Compact** fits more tasks at the same type size.
- **High contrast** strengthens dividers and secondary labels. **Larger text** increases type size throughout the app. You can combine them.
- **List colors on calendar** marks tasks with their list colors. Turn it off to remove those marks while keeping the lists and their colors.

Scroll to the bottom for the last three switches. Choose **Save settings** to keep the result.

## Planning and Quick Add

[Explore planning defaults in the demo](https://ashwinraghavendra.github.io/kritado/sample.html#planning)

Open **Settings → Planning**. Under **First day of the week**, choose **System region** to follow your device, or choose **Monday** or **Sunday**. Check the new layout in Calendar after saving.

![Planning controls for the week, completion feedback, recognized fields, Quick Add and missed plans](../screenshots/settings/planning.png)

### Keep or remove recognized words

1. Turn on **Recognize fields in new task titles** to find dates, repeats, existing lists and tags as you type. Recognition starts on.
2. Choose **Default list for Quick Add**. Pick **Inbox** or a named list. Adding inside a list or Inbox uses that location first.
3. Save the settings and try typing `Water the herbs tomorrow`. Check the suggested date before adding the task.
4. To see **Water the herbs tomorrow** as the title as well as tomorrow’s plan date, turn on **Keep recognized words in the task title**. With that option off, the saved title is **Water the herbs**.

For a single task, check **New task → More options → Recognize dates, repeats, lists, and tags**. The **Paste text** and installed **Scan screenshot** tools work independently of typed-title recognition.

### Decide what happens to missed plans

Under **Unfinished plans**, consider an open task planned for yesterday with a deadline on Friday.

- **Show in Missed plans** keeps yesterday’s plan date and surfaces the task on Today.
- **Hide on Today** leaves the original plan in place and hides the missed-plan reminder on Today. A separate deadline can still bring the task into view.
- **Move to today automatically** changes the plan date. Friday’s deadline and existing reminders keep their dates. A reminder pause also suspends automatic moves. A repeating plan stays put if moving it would overlap the next occurrence or pass its end date.

![Unfinished plans choices with Show in Missed plans selected](../screenshots/settings/unfinished.png)

### Hear or feel a completion

Choose **Completion sound** and try **Soft tap** or **Chime** to hear a preview. **Silent** is the default. On supported phones, **Light haptic** adds a short tap subject to system preferences. Save the settings on each device where you want feedback.

![Completion sound choices with Silent selected](../screenshots/settings/sound.png)

Check off one task directly in the app. A successful save updates the check and progress ring. The last open item can earn a gold accent. The ring counts subtasks and excludes deleted and skipped items. Undo, reopening, bulk changes, sync, assistant actions and failed saves stay quiet. The device’s reduced motion setting skips decorative movement.

## Reminders

In **Settings → Reminders**, set when alerts can appear and what people nearby can read. The browser sample previews the settings. The installed app schedules notifications.

1. Turn on **Hide task titles in reminder notifications** for a generic alert on this device. With it off, the task title can appear on the lock screen.
2. Set both **Quiet hours start** and **Quiet hours end**. For example, a start of 10 PM and an end of 7 AM delay overnight reminders until morning. Clear both times or set matching times to turn quiet hours off.
3. For a longer break, set **Pause reminders through** to the last day away. Reminders resume the next day. Clear the date to resume sooner.
4. Choose **Save settings**. In the installed app, reopen **Reminders → Check reminders**, respond to any permission request and read the status. Test with a task that has a future reminder.

![Phone preview with task titles hidden and quiet hours running overnight from 10 PM to 7 AM](../screenshots/settings/reminders.png)

### If an alert is missing

- **Windows** can show reminders while Kritado is open or in the notification area. Choose **Enable reminders after Quit** to let Windows Task Scheduler start this copy while you are signed in. It stores the next time and app path. Keep the executable in that folder. **Disable reminders after Quit** reverses this immediately.
- **Android** needs notification access. If prompted, enable **Task reminders** in the system notification settings. If Kritado reports possible delays, check **Alarms & reminders** for Kritado in Android Settings.
- **Windows and Android** offer **Complete** and **Snooze 10 min** on supported alerts. Expand the Android notification to see the actions. Open **Today → Missed reminders** to review a missed alert. **Dismiss** clears the alert and leaves the task available.
- **iPhone and iPad** open the task when you tap the alert. Complete or reschedule it in Kritado. Reopen Kritado to queue later alerts if more than 64 are due. There is no missed-reminder list on iOS.

## Journal previews

In **Settings → Journal**, turn on **Show journal previews** and choose **Save settings** to show excerpts in Calendar, Daily brief and search. Turn it off for more privacy. Calendar previews then show entry counts. Project updates show the book and date. The entries remain readable in Journal.

![Show journal previews turned on with Save settings available](../screenshots/settings/previews.png)

Check sticky notes, tag widgets and assistant access separately. Each has its own controls for what it can display or read.

## Activity

[See activity for the past four weeks in the demo](https://ashwinraghavendra.github.io/kritado/sample.html#activity)

**Settings → Activity** uses the last 28 days, including today, from the areas enabled in your saved home workspace. Kritado calculates this report from your records on the device. The app has no tracking or advertising analytics.

![Activity with four weeks of task counts and three highlighted journal dates](../screenshots/settings/activity.png)

1. Select a week to compare **Created** with **Completed**. A task created one week and finished the next appears in the appropriate count for each week. Deleted and skipped tasks are excluded.
2. Select a highlighted date under **Journal** for that day’s entries. Multiple entries on one date count as one day with writing.
3. In a combined workspace, choose **Entries with linked tasks** when available. Open the entry to read the surrounding text or select the linked task to work on it. Choose **Show more** for longer results.

![A plan for the balcony and its linked task Choose plants for the window box](../screenshots/settings/linked.png)

## Reuse a template

Templates live where you create things. Open **New task → Templates**, **Journal → More journal options → Templates** or **New list → Browse list templates**. Expand **Template library** to switch among the available categories. Saved templates appear first. Open **Examples** if the starters are collapsed.

![Template library with Tasks, Journal and Lists and three task examples](../screenshots/settings/templates.png)

### Tasks

1. Choose **Use** beside **Prepare for a meeting**, **Send a follow-up** or **Review a document**. If a draft has a different title, review the prompt before replacing it.
2. Adjust the title, list and dates, then choose **Add task**. A task template applies to one title. Choose **Remove template** before entering several tasks.
3. For a personal version, open the three dots beside an example and choose **Customize**, or choose **New template**. Enter **Template name**, **Task title**, optional **Notes**, one checklist step per line and comma-separated **Tags**. Choose **Save template**.

![Customize a copy showing meeting notes and three separate checklist lines](../screenshots/settings/customize.png)

A template accepts up to 200 steps of 500 characters each and 30 tags of 50 characters each. To reuse a task you already have, open **Files and task actions → Save as template** and name it. It copies the title, notes, tags and unchecked steps. Set the schedule and add files when creating the new task.

### Journal

Choose **Use** beside **Daily reflection**, **Decision log**, **Weekly reflection**, **Morning plan**, **Meeting notes**, **A moment to remember** or **Gratitude**. To add the prompts below a draft, open **Writing tools → Use a template**, choose a template and confirm **Insert into this entry** when asked.

Use the three dots and **Customize** to adapt an example, **New template** to write prompts or **Entry options → Save as template** to start from a saved entry. Remove private details before saving. You can keep ten personal journal templates with up to 1,500 characters of writing prompts each.

For a personal task or journal template, open the three dots and choose **Edit**. Use **Save template** to change future copies. **Delete template** asks for confirmation. Existing tasks and entries keep their content.

### Lists

- **Grocery checklist** creates a Groceries list with Produce and Pantry sections. **Weekly chores** creates three weekly tasks starting today.
- Open a named list and choose **List actions → List templates → Save current list as template**. Enter a new name, or use the same name and confirm to update an existing template.
- Include up to 50 open tasks. If the template is too large, shorten notes or reduce the task count. Tasks keep their sections, available parent links, notes, tags, unchecked steps and repeat pattern. Repeating tasks start today. Add specific deadlines, alerts and files to the new copy.
- Select a saved template name and enter a **New list name** to create the list. **Rename** changes the template name. **Delete** removes the template after confirmation and leaves existing lists in place.

## Widgets and shortcuts

**Privacy warning** Anyone who can see your desktop or Home Screen can read widget previews. Review the source before pinning a widget. Widget choices belong to this device.

The screenshot previews the Android controls with sample data. **Widgets** appears in supported installations. The browser sample and Mac developer build omit this section.

![Android layout preview with task, capture, journal, sticky note and tag widget choices](../screenshots/settings/widgets.png)

### Task list and Next up

- On **Windows**, choose **Settings → Widgets → Task list widget**. In the desktop checklist, select Today, a named list or a saved search. For Today, choose whether to **Show overdue tasks**. Selecting an open task completes it. Use **Open in Kritado** to inspect the source or **Add task** for capture.
- On **Android**, choose **Task list widget** for a checklist or **Next up widget** for the first open task. Confirm the launcher prompt. Tap **Choose a list** if needed, select Today, a list or a saved filter and choose **Save widget**. **Show overdue tasks** is available for Today. You can also open a named list and choose **List actions → Task list widget**.
- On **iPhone and iPad**, open a named list and choose **List actions → Task list widget → Allow this list**. Add Kritado’s **Task list** or **Next up** in the Home Screen widget gallery. Touch and hold the widget, choose **Edit Widget** and select the list. Up to five open titles can appear. Reopen that list’s widget settings and choose **Remove from widget choices** to revoke access.

Mobile list widgets follow the named list’s manual order, then show unranked items oldest first. Temporary sorts in the app leave that order alone. If the source disappears or access changes, choose an available list again.

### Start a task or entry

On Android, choose **Add task widget**, **Write journal widget** or **Quick capture widget** in Settings and confirm the pin. On iPhone or iPad, press and hold the Home Screen, open the widget gallery and choose Kritado. **Quick capture** combines **Add task** and **Write entry**. Open the shortcut, write and save in Kritado.

On Android you can also long-press the app icon for **Quick Add** or **Write in journal**, or add the **Kritado Quick Add** tile in Quick Settings. On Windows, right-click the taskbar icon for **Quick Add** or **Today**. Try **Ctrl+Shift+N** if the global shortcut is available.

On Windows, **Files and task actions → Enable task links on Windows** immediately registers this copy of Kritado to open task links. Use **Copy task link** on Windows or Android for a shortcut to a task already present on the receiving device.

### Sticky notes

1. In **Settings → Widgets → Sticky note appearance**, choose **Butter**, **Sky**, **Peach** or **Linen**. Turn on **Show title only** to hide excerpts. Untitled notes show their date.
2. Choose **Apply to sticky notes**. This changes all sticky notes on this device.
3. Open a saved personal entry and choose **Entry options → Sticky note**. Deleted and book-only entries are ineligible.
4. On Windows choose **Show on desktop**. On Android choose **Add to Home Screen** and confirm. On iPhone or iPad choose **Make available to widgets**, add **Sticky note** in the widget gallery and use **Edit Widget** to select the entry.
5. Open the note to edit its source in Kritado. Removing the widget keeps the entry. On iOS choose **Remove from widget choices** in the entry’s sticky note options to withdraw access.

### Journal tag

1. Save a personal entry with a tag, then open **Settings → Widgets → Tag widget**.
2. Select a **Journal tag** and review the preview. **Allow this tag** shares up to three recent dates and titles, including future entries with that tag.
3. Use the desktop widget on Windows, choose **Add widget to Home Screen** on Android or add **Journal tag** from the iOS widget gallery.
4. All tag widgets on the device follow the same tag. Select another and choose **Replace shared tag**, or choose **Remove access** to stop sharing.

## Help and privacy

Open **Settings → Help & privacy** for offline help and the **Privacy policy**. The policy covers local storage, permissions, reminders, optional services, sharing and deletion.

![Help and privacy offering Getting started, Browse feature guide and Privacy policy in the sample](../screenshots/settings/help.png)

### Getting started

On a fresh installation, choose a **Home workspace**. Use **Add my first task** or **Write my first entry** to start real work, **Try an example** to practice or **Skip guide** to continue. The starting buttons follow your workspace.

To practice again, choose **Getting started** under **Help & privacy**. Practice leaves your records unchanged. In the combined workspace, choose **Create task** to see the link to Meeting notes. Choose **Back to meeting notes** to retry.

![Practice example after turning Send the estimate into a task linked to Meeting notes](../screenshots/settings/practice.png)

Use **Next** and **Back** to move through the examples. For tasks, try **Recognize date** and **Plan for tomorrow**. In Journal-only mode, try **Preview timeline entry** and **Try a search**. Choose **Reset example** to retry where offered. Finish with **Start using Kritado** on first launch or **Done** on replay.

### Browse feature guide

[Search in-app help in the demo](https://ashwinraghavendra.github.io/kritado/sample.html#help)

Choose **Browse feature guide**. Open **Tasks and planning**, **Journal and books** or **Settings and integrations**. The available lessons reflect this workspace and device. In **Find a feature**, type a few words such as `template`. Select a result to read the steps. Go back to **Search results** or use **Close guide** to return to your previous screen.

![Offline guide search for template returning task, list and journal lessons](../screenshots/settings/guide.png)

## Assistant access

**Privacy warning** Access starts off. A connected program can send selected content to an external AI provider and make permitted changes without asking again. Disconnecting stops future access. It cannot recall copies already shared. Check the client’s privacy settings and start with a dedicated project book or list.

### Choose permissions

1. Open **Settings → Help & privacy → Assistant access → Choose access** on a supported installation. An absent control means this integration is unavailable there. Opening the form grants nothing.
2. On desktop enter a unique **Connection name**. On mobile review the system integration named on the form.
3. Leave unrelated choices at **No access**. Pick at least one permission from the options below.
4. Check the selected destinations and recipient. Choose **Connect** to apply access immediately, or **Cancel** to leave it off.

- **Task list** lets the client read tasks, notes and checklist steps in Inbox or one named list. **Add tasks** permits creation, including requested reminders. **Plan and complete** permits rescheduling and completion, including repeats.
- **Project book** shares existing and future book-only chapters, including those synced from other devices. Ordinary timeline entries filed in the book stay private under this permission. Create the book in Journal first.
- **Save updates** lets the client write short progress notes in a daily book-only chapter. **Questions for me** lets it create tasks for new questions in a chosen list without granting general access to that list.
- **Hide from Daily brief** excludes that book from the optional **Project updates** summary. Hiding a book on any connection hides it across connections here.
- Under **Personal journal**, **Add entries** permits new writing. **Search titles** shares matching titles and dates. **Read one entry** shares the selected text and future edits. **File this entry** allows adding it to one chosen book while keeping it in your timeline.

### Connect the client

1. On Windows or a supported Mac developer installation, choose **Set up client**. Select **Codex**, **Claude Code**, **Claude Desktop**, **VS Code**, **Cursor**, **Hermes** or **CLI** and choose **Copy**.
2. Use the example in the client’s private user configuration. Run command examples in PowerShell on Windows or Terminal on Mac. Keep the configuration out of shared projects. Restart the client session if required.
3. Close Settings and keep Kritado open, visible and unlocked. Ask the client to list the authorized projects or read Today in the allowed list.
4. Verify the program path on the first request. On Windows choose **Allow** only for the program you started. Choose **Cancel** for an unexpected prompt. The Windows request expires after 25 seconds. Retry from the client if needed.
5. Use **Another connection** for each additional desktop client, up to 12 connections. Programs using the same interpreter can share its identity.

On Android 16 or later, one connection covers apps authorized by Android to use AppFunctions. On supported iPhone and iPad installations, one connection covers Siri and Shortcuts. Close Settings and keep Kritado open and unlocked. The actions offered depend on your client.

Codex CLI has been checked on a Windows development build. Other clients and the Mac setup still need verification. See [Assistant compatibility and permissions](../assistants.md) for details.

### Review or stop access

Open **Daily brief → Project updates** for the latest update per visible project book. Select the book for its history. If you only see its name and date, check **Show journal previews**.

Under **Assistant access → Recent changes**, review up to 100 changes from the last seven days. Use **Open** for a saved item. **Undo** is available for eligible changes in the current session and can refuse to overwrite newer edits.

To change permissions, choose **Disconnect** for the client and set it up again. **Turn off all access** clears connections and recent change records on this device. Tasks and entries remain. Each device needs its own permissions, including after replacing a workspace.
