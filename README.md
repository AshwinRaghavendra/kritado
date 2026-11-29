# Kritado

**[Try Kritado](https://ashwinraghavendra.github.io/kritado/)** in your browser with sample tasks and journal entries. No account or installation required. The sample resets when you refresh or exit.

Kritado is a local-first task planner and journal for Windows, Android and iOS. Plan a day, check off a list, or turn a line from a journal entry into a follow-up task. Choose **Tasks**, **Journal**, or **Tasks + Journal** in the welcome guide. Everyday use works offline without a Kritado account. The native apps save to a private SQLite workspace on each device.

![Kritado’s Today screen in the browser sample, with an overdue task and four tasks due today](docs/images/guide/today.png)

## Start here

| I want to… | Open |
| --- | --- |
| See how Today, the task editor, Calendar and Journal work | [Illustrated app tour](docs/app-tour.md) |
| Run the browser sample on my own computer | [Local preview instructions](docs/build-your-own-app.md#try-the-interface-without-a-device) |
| Clone the repo and run a native build | [Clone, test and build on Windows, Android or macOS](docs/build-your-own-app.md) |
| Build an independently branded app from this code | [Forks, app identity, storage isolation and signing](docs/build-your-own-app.md#make-an-independent-app) |
| Ask for a feature, report a bug or contribute a change | [Contributor walkthrough with examples](CONTRIBUTING.md) · [Open the issue chooser](https://github.com/AshwinRaghavendra/kritado/issues/new/choose) |
| Move my lists or keep a recovery copy | [Microsoft To Do import](docs/microsoft-todo-import.md) · [Export and restore](docs/journal-and-data-guide.md#choosing-an-export) · [Personal OneDrive sync](docs/onedrive-sync.md) |
| Find the code or the spec behind a feature | [Developer map](docs/developer-map.md) · [Feature and settings reference](docs/feature-review.md) |

Anyone can browse or clone Kritado over HTTPS without signing in. With a GitHub account, you can open an issue or send a pull request from your fork. Only **AshwinRaghavendra** can merge into `main`, after **Source checks** passes, and publish official Kritado builds. [Contributing](CONTRIBUTING.md)

Kritado’s project-owned code is licensed under the Mozilla Public License 2.0. You may modify it and publish your own independently branded app, free or paid. If you distribute a build, make its MPL-covered source available to recipients and tell them how to obtain it. This includes your changes to covered files. Third-party components retain their own licenses. [License](LICENSE) · [Scope and third-party notices](NOTICE) · [Brand policy](BRAND.md) · [Build a fork](docs/build-your-own-app.md#make-an-independent-app)

For information about workspace data, read the [privacy policy](docs/privacy/index.html) or open **Settings → Help & privacy → Privacy policy**. For a suspected vulnerability, use the [security reporting instructions](SECURITY.md).

## Run a local build

For private vulnerability reporting, release checks and the security review, see the [security policy](SECURITY.md).

From the repository root, run this command in Git Bash on Windows.

```bash
npm run windows
```

This builds and launches the Windows app. If an older Kritado window is running, choose **Quit Kritado** from its notification-area menu before launching the new one. Closing the window keeps it running for reminders. In **Settings → Reminders** you can enable Windows reminders after Quit for this installation. Keep the executable in its current folder. Windows builds need Node.js 22 or later and the Windows 10 or 11 SDK with the Windows Runtime contracts. Running the built app needs the Microsoft Edge WebView2 Runtime and .NET Framework 4.6.2 or later. Use **Ctrl+Shift+N** for Quick Add when the shortcut is available.

For Android, start a virtual device in Android Studio’s Device Manager or connect an authorized test phone. Then run:

```bash
npm run android
```

With multiple devices connected, select one explicitly:

```bash
npm run android -- emulator-5554
```

Use one emulator or connected phone and one active Kritado installation for testing. The command builds and opens the standard Kritado package on the selected device. An in-place update preserves app data when the installed application ID and signing key match. If you are moving from a build before 1.6.1, follow the [workspace transfer steps](#move-a-workspace-from-a-build-before-161). Android builds need JDK 17 or later, Android SDK Platform 36, and Build-Tools 36.0.0. The scripts find the standard Android Studio directories on Windows. Set `JAVA_HOME` or `ANDROID_HOME` for nondefault installations.

## iOS preview (macOS)

The first iOS milestone reuses the shared interface in a native WKWebView host with private SQLite storage. It supports offline tasks, journals, drafts, Files and Photos, system sharing and printing, Calendar handoff, and local reminders. Requires Xcode and an iOS 17 or later simulator.

```bash
npm run ios
```

The command builds, installs, and launches on the first booted iPhone simulator. To select a simulator explicitly:

```bash
npm run ios -- --device <simulator-UDID>
```

Build without launching with `npm run build:ios`. To work in Xcode, first run `node scripts/ios.mjs --prepare`, then open `ios/Kritado.xcodeproj`. Run preparation again after shared asset changes. Physical-device builds require your development team and signing configuration. See the [store build instructions](docs/store-builds.md#ios) for Release archives.

The iOS source includes task capture, journal capture, Sticky note and Journal tag widgets. Debug builds also include personal OneDrive sync and read-only Microsoft To Do import. Build and sign on the Mac to test Microsoft sign-in, offline reconciliation and WidgetKit before enabling cloud access in Release. Enable local notifications under Settings → Reminders. Use the system keyboard for dictation. See the [iOS specification](docs/ios-spec.md) and [Mac verification checklist](docs/ios-verification.md).

## Try the Phase 1 task workflows

- In Quick Add, type **Water plants every week tomorrow**. Review the repeat and date chips before saving. Settings → Planning controls recognition and whether recognized words stay in the title.
- Choose **Suggestions** on Today to review unfinished work. **Search tasks** browses across lists, including open, completed, important, or planned work. Save a filter to reopen it from the sidebar.
- In **Edit list**, sort by newest first or Today’s picks, or choose **Duplicate saved list** to copy its open tasks and subtasks. The copy omits reminders and task history.
- Open a task and expand **Format and preview notes** to apply emphasis, headings, lists or quotes. Save the task to keep the edits.

See the [Phase 1 inventory and verification](docs/phase-1-closeout.md).

## Move a workspace from a build before 1.6.1

1. Open the earlier installation. Save any drafts you want to transfer, then choose **Settings → Backups and imports → Export backup**. Save the file outside the app's storage.
2. Quit the earlier Windows app from its notification-area menu, or leave the earlier Android installation available. Launch the current Kritado build. Windows stores the workspace at `%LOCALAPPDATA%\Kritado\kritado.sqlite3`. Android uses application ID `app.kritado.planner` with its own private workspace.
3. Choose **Settings → Backups and imports → Restore backup**. Check the task and list counts before choosing **Replace workspace**. Restore replaces data in the destination workspace. Export it first if you have already added tasks there.
4. Check your tasks and attachments. Recreate widgets and launcher shortcuts, grant any reminder permissions you use, and copy new task links where needed. Keep the earlier installation and backup until you have verified the transfer.

## Export and protect your workspace

- For one task, open **Export saved task** in task details. Choose **Plain text (.txt)** or **Markdown (.md)**, then **Save export**. Both include the full saved notes, dates, tags, checklist, and attachment names. Save any edits before exporting.
- For all tasks outside Trash, go to **Settings → Backups and imports → Export tasks with notes**. Plain text is the default. Markdown groups tasks under list headings for easier reading. The same menu offers CSV for spreadsheets and a restorable JSON backup with attachment contents.
- **Settings → Backups and imports → Save protected backup** writes a portable encrypted .kritado file to the selected destination. Save its passphrase separately. **Restore backup** accepts both protected files and older JSON backups and shows a preview before replacement.
- Other exported files are readable. Keep copies containing private notes in a protected folder and share them only with the intended recipient.

Windows 1.7.0 encrypts the saved workspace content and drafts for the signed-in Windows account. Before opening 1.7.0 on an existing Windows workspace, export a JSON backup in the previous version and store it somewhere protected. The first 1.7.0 launch updates the database format. To move the workspace to another Windows account or device, restore the JSON backup in Kritado. Android stores Kritado data in the app sandbox under Android device protection and excludes it from automatic backup and device transfer.

## Welcome guide

On first launch, try **Pick up bread tomorrow**, move a pricing draft, and turn a journal note into a linked follow-up. The examples are practice. Open **Settings → Help & privacy → Welcome guide** to replay them. [Guide specification](docs/first-run-spec.md)

## Today, lists, and Calendar

Today opens with picks, plans, deadlines, reminders, overdue tasks and missed plans expanded. Opening a calendar day shows only work tied to that date. Open a list to see just its tasks and sections. Select a task to edit it full screen. In **Calendar**, switch between **Tasks** and **Journal**, then select a day. Tasks shows work planned, due, selected, or completed that day, plus reminders and recurring previews. Journal shows entries in time order. Switching keeps the selected date. **Back to month** or **Back to week** returns to the grid.

A draft in a list or on a calendar date keeps that destination when you return. The full-screen task editor puts the title, notes, and existing checklist first. Open **Schedule** for dates and repeats, **Organize** for list, section and tags, or **Files and task actions** for attachments and exports. [Workspace design](docs/workspace-design.md)

## Journal

Open **Journal** from the Windows sidebar or the mobile navigation bar. On Windows, **Ctrl+J** opens the journal for the selected calendar date. Journal opens to the newest entries across dates. Choose **Write entry** to start or select an entry to edit it. Kritado saves as you type and shows its save status. **Tasks for this day** lets you see completed and added tasks and focus minutes for that date.

Use **Find entries** to browse recent writing or filter by text and date. From an entry, **Create task** makes a follow-up with a private reference to the original, and **Entry options** can link an existing task, move the entry date, or recover a previous version. From task details, open **Journal references** to find those notes or add a dated task note. **Review** opens daily and weekly views of completed and scheduled work.

Use **Timeline** to browse entries by month and filter by tag, favorites, or **On this day**. **Calendar** marks days with entries. **Gallery** browses your saved photos, recordings, and files. An entry can include a title, formatted writing, place, mood, tags, and named trackers. **Use a template** lets you apply one of Kritado’s prompts or write your own.

Choose **Entry tools → Sticky note** on a saved entry to keep it visible on this device. Choose **Journal → More → Find entries → Contains** to search for an entry with a photo, voice recording or web link. [Google Keep research and design decisions](docs/research/google-keep-journal.md)

Journal excerpts in Calendar and search are hidden by default. **Export journal** saves entries from a date range as TXT, Markdown, or HTML. HTML can embed attached photos when selected. Dated task notes can be included explicitly. Journal entries stay in the same protected local workspace as tasks. A workspace backup includes them, and the restore preview shows how many it contains. Task TXT, Markdown, and CSV exports exclude journal entries. Kritado versions before 1.8.0 reject backups containing journal entries. Version 1.8.0 drops fields introduced in later versions, so use the corresponding or a newer build for those backups.

## Build packages without launching

```bash
npm run build:windows
npm run build:android
```

- Windows x64 outputs `dist/Kritado-Windows-x64-<version>.zip`. Extract the full folder and run `Kritado.exe`. The executable is unsigned.
- Android 8 or later outputs `dist/Kritado-Android-<version>.apk`. The APK uses a local development signature. Public distribution needs a production signing key.

For Microsoft Store MSIX and Google Play App Bundle packaging, see the [store build instructions](docs/store-builds.md).

Windows uses a pinned, hash-checked WebView2 package. Both packages include local assets and have no runtime package-manager dependencies.

## What to try

Run `npm test` for the shared editing, data recovery, time-zone, import and sync regression checks. See the [2611.28.41 reliability review](docs/code-review-2611.28.41.md) for packaged-app test results and device coverage.

1. Add a task using the inline field on Today. It should appear in Planned without acquiring a due date.
2. Add a task from Inbox. It should stay undated. Open it and try setting a plan, a deadline, and a reminder independently.
3. Open a task in Inbox and choose **Add to Today**. Check that its due date and plan are unchanged, then complete it and try Undo. Open Calendar to try Week or Month. Use the arrow keys to move between dates.
4. In **Settings**, preview a color theme and switch to Dark. Save the changes, then relaunch the app and verify that your tasks and appearance are still there. On Android, check Today, Calendar, Lists, and Journal from the bottom bar in the combined workspace.

Use **New task** on Windows or **Add task** in the Android bottom bar for the full composer. It supports one item per line, list selection, and local date recognition. **Select** applies common changes to multiple tasks. **Settings → Backups and imports** exports and restores a versioned JSON file with attachments. Restoring previews the backup and asks before replacing the workspace. Backups contain readable task data.

### Phase 1 workflows

- Edit a list to add a group, sections, and manual ordering. Open task details to set time blocks, additional reminders, recurrence, subtasks, and custom fields.
- Use **Settings → Backups and imports → Import CSV or text** to add tasks from a file. CSV files need a `Title` or `Task` header. Optional columns include `List`, `Notes`, `Planned`, `Due date`, `Due time`, `Reminder`, `Tags`, `Important`, and `Completed`. Use ISO dates and one task per line for text imports.
- Open **Settings → Tools → Focus and review** for focus sessions, weekly completion counts, and habit streaks. **Settings → Templates** holds the task, journal and list libraries.
- Open **Settings → Tools → Task widget** on either platform. Windows opens the desktop widget. Android offers a launcher confirmation where supported. Choose Today, a list, or a saved filter in the widget's source picker.

Today recognizes dates and times as you type. Use the inline controls for a deadline or list, or choose **Keep text** to save the title literally. Use **Drafts** to reopen interrupted edits. **Cancel** discards the current edit.

Quick Add recognizes dates, known list names such as `@Work`, and tags such as `#errands`. Select a suggestion to keep the original words in the title. Week and Month show projected repeats. Older unhandled alerts can be reviewed and dismissed in Today.

Open a task and choose **Add to Calendar** to review an event, open it with the installed calendar app, or save an iCalendar file. Windows asks where to save the event before opening it. **Share** offers **Print / PDF**, **Copy text**, **Save image**, **Share text**, and **Share image** on both platforms. Android also accepts a shared screenshot or PDF into a task draft and offers **Quick Add** when you long-press the launcher icon.

See the [1.3 verification](docs/v1.3-verification.md), [platform feature research](docs/research/task-app-research.md#10-additional-platform-features-to-consider), [1.2 specification](docs/v1.2-spec.md), [1.2 verification](docs/v1.2-verification.md), [1.1.1 verification](docs/v1.1.1-verification.md), [Phase 1 acceptance criteria](docs/phase-1-spec.md), [verification and security review](docs/phase-1-verification.md), and [release phases](docs/release-phases.md).

### Phase 1 planning and platform features

- **Today.** Choose **Add to Today** in task details or in the **Select** menu to pick tasks for the day. Picks expire at the next local day boundary and appear in the Today widget and share preview. Use **Group by list** to scan open tasks by list. Expand a task’s step or subtask count to complete items in place. Today shows completion progress and uses estimates from **Times and alerts** for the workload summary.
- **Calendar.** Open the plan button beside a task to set its date or move an untimed task up or down. On Windows, drag the handle to reorder the agenda, or drag a planned task preview between dates in Week. When a recurring task needs a new deadline, use **Schedule → Repeat → Reschedule repeat** and check the scope before saving.
- **Capture.** Choose **Paste link** in Quick Add to store an HTTPS link in a task's notes. On Android, add **Kritado Quick Add** in the system Quick Settings editor. Use **Choose photo** in a task on either platform to attach a supported image under 5 MB. Android automations can share text to Kritado with the system `ACTION_SEND` intent and MIME type `text/plain`, which opens a reviewable draft.
- **Handoffs.** Use **Settings → Backups and imports → Import calendar file** to import an iCalendar file into Inbox. Review unsupported entries and fields before importing. Copy a task link from its details to open the task on the same device. On Windows, enable the link handler in Settings. Windows also offers native Share, clipboard and image save actions, and **Quick Add** and **Today** in the taskbar Jump List.
- **Focus and backups.** Focus and break sessions use a local alert on Android and a tray alert while Kritado is running on Windows. To get a backup reminder in Today, select a cadence under **Settings → Backups and imports**.

### Appearance

- **Blue** is the default color theme. **Settings → Appearance → Color theme** also offers **Royal Blue & Gold**, **Clay**, **Plum**, and **Graphite**. Each theme coordinates the surfaces, actions and selection colors. **Display mode** controls System, Light or Dark. Changes preview immediately. Choose **Save settings** to keep them or **Cancel** to restore your saved appearance.
- Use **List color** in the list editor to assign a named swatch. Toggle **List colors on calendar** in Settings. Calendar markers use distinct shapes for planned work, deadlines, completed tasks, and repeat previews.
- **Larger text** and **High contrast** are available in Settings. In **Settings → Appearance → Font**, choose Ubuntu Sans (default), Atkinson Hyperlegible Next, or Noto Serif. The selected font works offline in the interface, widgets, and checklist exports. Shared images use your color theme. Printed checklists use a light background.

See the [appearance specification](docs/phase-1-spec.md#kritado-appearance-and-planning-polish) and [1.5.1 typography verification](docs/phase-1-verification.md#kritado-151-typography).

See the [Phase 1 fit and finish verification](docs/phase-1-verification.md#kritado-160-phase-1-fit-and-finish) for the workflows checked in 1.6.0.

See the [Windows and Android parity audit](docs/platform-parity.md) for shared workflows and native handoffs.

See the [security and quality audit](docs/security-quality-audit.md) for the 1.11.2 fixes, verification results and coverage limits.

## Personal OneDrive sync preview

Kritado can sync the saved workspace, including journals and attachments between Windows and Android using your personal OneDrive. Open **Settings → OneDrive sync** on both devices and sign in with the same personal Microsoft account. OneDrive also stores the workspace recovery key. See the [setup, verification and current limits](docs/onedrive-sync.md).

## Moving from Microsoft To Do

- In **Settings → Backups and imports**, choose Microsoft To Do to preview a read-only account import or a saved task export. Review omitted fields and select the lists you want.
- **More views → All tasks** puts open work from Inbox and every list in deadline order. Expand the count beside a parent in a named list to see its subtasks.
- **More views → Completed → List actions → Clean up completed repeats** lets you export old occurrences or move the selection to Trash. Restore an item from Trash to return it to Completed.
- **Journal → More → Tag widget** previews the latest entries for a tag before showing their dates and titles on this device.

See the [switching workflows and verification](docs/switcher-workflows.md).

Open **Overview** from Today to review deadlines, Today’s picks and weekly completions by list. **Suggestions** explains each candidate and lets you add it to Today or dismiss it for the day. To find related English task titles by meaning, enable **Settings → Planning → Use on-device AI for related tasks** on that device. The bundled model works offline. The switch defaults to off.
