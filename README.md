# Kritado

Kritado is a standalone to-do app for Windows and Android. It opens on Today with a checklist and inline task entry. Week and Month show the calendar. The app works offline and stores the workspace in a private SQLite database on each device.

## Run a local build

Open Git Bash on Windows:

```bash
cd /e/Source/todolist
npm run windows
```

This builds and launches the Windows app. If an older Kritado window is running, choose **Quit Kritado** or **Quit Daybook** from its notification-area menu before launching the new one. Closing the window keeps it running for reminders. Windows builds need Node.js 22 or later and the Windows 10 or 11 SDK with the Windows Runtime contracts. Running the built app needs the Microsoft Edge WebView2 Runtime and .NET Framework 4.6.2 or later. Use **Ctrl+Shift+N** for Quick Add when the shortcut is available.

For Android, start a virtual device in Android Studio’s Device Manager or connect an authorized test phone. Then run:

```bash
npm run android
```

With multiple devices connected, select one explicitly:

```bash
npm run android -- emulator-5554
```

The command builds, updates, and opens the app on the selected device. It uses `adb install -r` to keep app data. An update must use the same signing key as the installed build. Android builds need JDK 17 or later, Android SDK Platform 36, and Build-Tools 36.0.0. The scripts find the standard Android Studio directories on Windows. Set `JAVA_HOME` or `ANDROID_HOME` for nondefault installations.

## Build packages without launching

```bash
npm run build:windows
npm run build:android
```

- Windows x64 outputs `dist/Kritado-Windows-x64-1.5.1.zip`. Extract the full folder and run `Kritado.exe`. The executable is unsigned.
- Android 8 or later outputs `dist/Kritado-Android-1.5.1.apk`. The APK uses a local development signature. Public distribution needs a production signing key.

Windows uses a pinned, hash-checked WebView2 package. Both packages include local assets and have no runtime package-manager dependencies.

## What to try

1. Add a task using the inline field on Today. It should appear in Planned without acquiring a due date.
2. Add a task from Inbox. It should stay undated. Open it and try setting a plan, a deadline, and a reminder independently.
3. Check a task off and undo it. Open Calendar to try Week and Month, then return to Today.
4. In **Settings**, preview a color theme and switch to Dark. Save the changes, then relaunch the app and verify that your tasks and appearance are still there. On Android, check Today, Calendar, Lists, and Add task from the bottom bar.

Use **New task** on Windows or **Add task** in the Android bottom bar for the full composer. It supports one item per line, list selection, and local date recognition. **Select** applies common changes to multiple tasks. **Settings → Backups and imports** exports and restores a versioned JSON file with attachments. Restoring previews the backup and asks before replacing the workspace. Backups contain readable task data.

### Phase 1 workflows

- Edit a list to add a group, sections, and manual ordering. Open task details to set time blocks, additional reminders, recurrence, subtasks, and custom fields.
- Use **Settings → Backups and imports → Import CSV or text** to add tasks from a file. CSV files need a `Title` or `Task` header. Optional columns include `List`, `Notes`, `Planned`, `Due date`, `Due time`, `Reminder`, `Tags`, `Important`, and `Completed`. Use ISO dates and one task per line for text imports.
- Open **Settings → Tools → Focus and review** for focus sessions, weekly completion counts, and habit streaks. **List templates** is in the same section.
- Open **Task widget** from the Windows tray menu, or add the Kritado widget from your Android launcher. Choose Today, a list, or a saved filter using the Windows source picker or Android gear. Android arrival reminders also require Android location permissions.

Today recognizes dates and times as you type. Use the inline controls for a deadline or list, or choose **Keep text** to save the title literally. Use **Drafts** to reopen interrupted edits. **Cancel** discards the current edit.

Quick Add recognizes dates, known list names such as `@Work`, and tags such as `#errands`. Select a suggestion to keep the original words in the title. Week and Month show projected repeats. Older unhandled alerts can be reviewed and dismissed in Today.

Open a task and choose **Add to Calendar** to review an event or save an iCalendar file. Android can send the preview to the installed calendar editor. Android also accepts a shared screenshot or PDF into a task draft and offers **Quick Add** when you long-press the launcher icon. Use **Share → Print / PDF** on Android or **Share → Print** and **Save PDF** on Windows.

See the [1.3 verification](docs/v1.3-verification.md), [platform feature research](docs/research/task-app-research.md#10-additional-platform-features-to-consider), [1.2 specification](docs/v1.2-spec.md), [1.2 verification](docs/v1.2-verification.md), [1.1.1 verification](docs/v1.1.1-verification.md), [Phase 1 acceptance criteria](docs/phase-1-spec.md), [verification and security review](docs/phase-1-verification.md), and [release phases](docs/release-phases.md).

### Phase 1 planning and platform features

- **Today.** Use **Group by list** to see open tasks together by list. Expand the step count to check items off in place. Today shows completion progress and includes task estimates from **Times and alerts** in the workload summary.
- **Calendar.** Open the plan button beside a task to set its date or move an untimed task up or down. On Windows, drag the same handle within the agenda or onto a Week date. When a recurring task needs a new deadline, use **More details → Repeat → Reschedule repeat** and check the scope before saving.
- **Capture.** Choose **Paste link** in Quick Add to store an HTTPS link in a task's notes. On Android, add **Kritado Quick Add** in the system Quick Settings editor. Use **Choose photo** in a task to attach a supported image under 5 MB. Android automations can share text to Kritado with the system `ACTION_SEND` intent and MIME type `text/plain`, which opens a reviewable draft.
- **Handoffs.** Use **Settings → Backups and imports → Import calendar file** to import an iCalendar file into Inbox. Review unsupported entries and fields before importing. Copy a task link from its details to open the task on the same device. On Windows, enable the link handler in Settings. Windows also offers native Share, clipboard and image save actions, and **Quick Add** and **Today** in the taskbar Jump List.
- **Focus and backups.** Focus and break sessions use a local alert on Android and a tray alert while Kritado is running on Windows. To get a backup reminder in Today, select a cadence under **Settings → Backups and imports**.

### Appearance

- Choose **Indigo**, **Pine**, **Clay**, **Plum**, or **Graphite** in **Settings → Color theme**. **Appearance** separately controls System, Light, or Dark. Changes preview immediately. Choose **Save settings** to keep them or **Cancel** to restore your saved appearance.
- Use **List color** in the list editor to assign a named swatch. Toggle **List colors on calendar** in Settings. Calendar markers use distinct shapes for planned work, deadlines, completed tasks, and repeat previews.
- **Larger text** and **High contrast** are available in Settings. Kritado uses the bundled Atkinson Hyperlegible Next family for its interface, widgets, and checklist exports. Shared images use your color theme. Printed checklists use a light background.

See the [appearance specification](docs/phase-1-spec.md#kritado-appearance-and-planning-polish) and [1.5.1 typography verification](docs/phase-1-verification.md#kritado-151-typography).
