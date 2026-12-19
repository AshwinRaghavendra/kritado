# Kritado

[**Try Kritado in your browser**](https://ashwinraghavendra.github.io/kritado/) · [Get the app](https://ashwinraghavendra.github.io/kritado/#install) · [Illustrated guide](https://ashwinraghavendra.github.io/kritado/guide.html) · [Guides on GitHub](docs/guide/README.md) · [Support](https://github.com/AshwinRaghavendra/kritado-support) · [Privacy policy](https://ashwinraghavendra.github.io/kritado-privacy/)

Kritado is an offline task planner and journal for Windows, Android and iOS. Organize tasks into lists, check deadlines in Calendar and turn a sentence from your journal into a linked task. The installed apps save your work on your device in a SQLite database. You can export a password-protected backup from Settings.

Each [interactive example](https://ashwinraghavendra.github.io/kritado/#explore) opens a fresh demo with fictional data. Try [turning a sentence into a task](https://ashwinraghavendra.github.io/kritado/sample.html#linked-task). Select “Find a clay pot for the mint” and choose **Create task**.

The demo clears your changes when you refresh or leave. To keep a copy, choose **Settings → Backups and imports → Export readable backup** first. The file is unencrypted and includes the sample data.

## Start here

| I want to… | Try it in a fresh workspace | Follow the screenshots |
| --- | --- | --- |
| Start with an empty workspace | [Choose a home screen](https://ashwinraghavendra.github.io/kritado/sample.html#welcome) | [Settings and widgets](docs/guide/settings.md) |
| Review a message with two dates | [Smart Capture](https://ashwinraghavendra.github.io/kritado/sample.html#smart-capture) | [Tasks and planning](docs/guide/tasks.md) |
| Keep reference notes out of my diary | [Book-only chapter](https://ashwinraghavendra.github.io/kritado/sample.html#reference) | [Journal and books](docs/guide/journal.md) |
| See how the week went | [Weekly review](https://ashwinraghavendra.github.io/kritado/sample.html#review) | [Calendar](docs/guide/calendar.md) |
| Copy lists or move between devices | [Sample import](https://ashwinraghavendra.github.io/kritado/sample.html#import) | [Import, backup, sync and recovery](docs/guide/data.md) |

![Today in the browser demo with overdue work, deadlines and personal picks](docs/screenshots/today.png)

In **Journal → Books**, write a book-only chapter to keep reference material out of your diary. You can also arrange existing entries in a book without duplicating them. [Books in Journal](docs/journal-books.md)

Open **Today** in the demo. Select **Overdue**, **Due today** or **My picks** to narrow the list. Choose **Show all**, then **Daily brief**, to see deadlines, progress and journal highlights. Expand **Plan the rest of your day** to find tasks that fit the time you have. Use **Pick for Today** to add a task to your day without changing its deadline or planned date.

To organize a list into sections, open [Weekend project](https://ashwinraghavendra.github.io/kritado/sample.html#weekend-project) in the demo. Choose **+ Add section**, name it *Finishing touches* and choose **Create section**. Add *Hang the string lights* in the new section. [Organize a list](docs/ways-to-use-kritado.md#add-a-section-to-a-list)

In the app, open **Settings → Help & privacy → Browse feature guide** and search for a word such as *section*, *template*, *waiting* or *restore*. The guide works offline and shows instructions for your device and workspace.

## Planning, journaling and sync

<p>
  <img src="docs/screenshots/today-mobile.png" alt="Today on a phone" width="30%">
  <img src="docs/screenshots/lists-mobile.png" alt="Reorder or edit lists" width="30%">
  <img src="docs/screenshots/calendar-mobile.png" alt="Month calendar with a preview of the selected day" width="30%">
</p>

On a phone, open **Tasks**. On a computer, use the sidebar. Choose **Edit** beside **My lists** to reorder lists and groups by dragging or using the arrows. Drop a list on a group heading to add it to that group, or on **My lists** to remove it from the group. Choose **Save changes**.

In **Calendar**, choose **Week** or **Month** and select a date to preview your plans and journal entries. Choose **Review → Week** to look back at completed work and open plans.

In **Tasks + Journal**, select a sentence in a saved entry and choose **Create task**. Keep instructions in the task’s **Notes**. To record what happened, open the task, choose **Write update**, enter your notes and choose **Save update**. The dated entry stays linked to the task. [Ways to use Kritado](docs/ways-to-use-kritado.md)

Attach an original photo or PDF to a task or journal entry. Large files transfer in parts. Leave free space on each device and in your cloud account. To turn a screenshot into a task, use [Smart Capture](docs/smart-capture.md) and choose whether to keep the image.

![Reading a chapter with a linked task and a journal tag](docs/screenshots/journal.png)

| Workspace sync | Availability |
| --- | --- |
| OneDrive | Use the same personal Microsoft account on Windows, Android, iPhone and iPad. |
| Google Drive | Available in Windows builds configured for Google sign-in and Android builds with Google Play services. Connect the same Google account on both devices. Older store versions may offer only OneDrive. |
| iCloud | On supported versions of Kritado, use the same Apple Account to sync between iPhone and iPad. |

Update Kritado on every device before connecting to a new workspace. If sync pauses after you reorder lists or add a large file in an older workspace, update Kritado on every device, then choose **Settings → Workspace sync → Sync now** and confirm. If you cancel, the changes stay on this device.

**Recovery points** keep up to three distinct copies on this device, including attachments. Save a **protected backup** elsewhere in case you lose the device. To restore a single task or journal entry, preview a copy and choose **Recover one item**. On iPhone or iPad you can save backups in iCloud Drive using Files. [Transfer and recovery](docs/iphone-sync-and-restore.md)

## Run from source

[Assistant access](docs/assistants.md) is off by default. It uses the task lists and journal books you choose. We verified Codex CLI on a Windows development build. We haven’t tested the [Mac Catalyst bridge](docs/mac-bridge.md) on a signed Mac build yet. Other clients are untested. See the [desktop helper guide](assistant/README.md) to try it with a disposable workspace or contribute a compatibility report.

Install Git and Node.js 24 with npm. Clone the repository and run the shared tests.

```sh
git clone https://github.com/AshwinRaghavendra/kritado.git
cd kritado
npm test
```

To run the browser demo on your computer, build it with `npm run build:trial` and serve the generated folder locally. With Python 3 installed, run `python -m http.server 8080 --bind 127.0.0.1 --directory .build/trial` and open [the local demo](http://127.0.0.1:8080/). The demo replaces the native bridge with an in-memory workspace. It can open editable Kritado copies and Markdown books. Install Kritado to sign in to a cloud service, import CSV or calendar files, restore a backup, receive notifications or sync your data. See [how to rebuild the illustrated guide](docs/guide/maintaining.md).

From the repository root, choose your platform.

| Target | Prerequisites | Build and run |
| --- | --- | --- |
| Windows x64 | Windows 10 or 11, Windows SDK with Windows Runtime contracts, .NET Framework 4.6.2 or later and Edge WebView2 Runtime | `npm run windows` |
| Android | JDK 17, Android SDK Platform 36, Build-Tools 36.0.0, Platform-Tools and a running emulator or connected device | `npm run android` |
| iOS simulator | macOS, Xcode and a booted iPhone simulator running iOS 17 or later | `npm run ios` |
| Mac Catalyst developer build | macOS 14 or later, Xcode, .NET 10 SDK and [Mac development setup](docs/mac-bridge.md) | `npm run build:mac` |

For Android, set `ANDROID_HOME` and `JAVA_HOME` to your SDK and JDK installations. With multiple Android devices connected, run `npm run android -- <device-id>`. To build without launching, use `npm run build:windows`, `npm run build:android` or `npm run build:ios`.

For browser regression tests, run `npm ci`, `npx --no-install playwright-core install chromium` and `npm run test:browser`. These tests use disposable workspaces. The [reliability checks](docs/reliability.md) cover reconnecting, recovering edits, native storage and large attachment transfers with synthetic data.

To test Journal and Books on the Mac, follow the [iPhone simulator walkthrough](docs/ios-journal-books.md).

The shared interface and application logic live in [app](app/). The native hosts integrate device storage, reminders and system sharing. [Windows](windows/) · [Android](android/) · [iOS](ios/)

For independently branded packages, `node scripts/build.mjs windows --layout` generates the Windows app and tile assets, `npm run build:android -- --store` builds an unsigned Android bundle, and `npm run archive:ios` builds an unsigned iOS archive. Use your own cloud registrations, app identifiers and signing identities. The maintainer manages official cloud setup and store releases separately.

## Contributing and licensing

Open an issue for a bug or feature request, or submit a pull request from your fork. Report security concerns privately. [Contributing](CONTRIBUTING.md) · [Security reporting](SECURITY.md)

The project’s code is licensed under MPL-2.0. You can distribute an independently branded fork, free or paid. Make the corresponding MPL-covered source available to recipients and preserve the applicable notices. [License](LICENSE) · [Third-party notices](NOTICE) · [Brand policy](BRAND.md)
