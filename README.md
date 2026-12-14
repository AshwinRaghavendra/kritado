# Kritado

Kritado is an offline task planner and journal for Windows, Android and iOS. Organize tasks into lists, plan deadlines in Calendar, and turn a line from a journal entry into a linked task. The native apps store tasks and entries in a SQLite workspace on your device. You can export a password-protected backup from Settings.

Explore a sample workspace in your browser, or find help for the installed app. [Try Kritado](https://ashwinraghavendra.github.io/kritado/) · [App support](https://github.com/AshwinRaghavendra/kritado-support) · [Privacy policy](https://ashwinraghavendra.github.io/kritado-privacy/)

In Journal, you can arrange saved entries into a book with its own table of contents. For example, put your daily stotras in recitation order. Editing a verse updates it everywhere you read it. [Books in Journal](docs/journal-books.md)

To try the daily workflow, open **Today** in the demo. Select **Overdue** to find the borrowed drill, switch to **My picks** to see what you chose to work on, then choose **Show all**. A pick leaves the task’s deadline and planned date in place.

In the app, open **Settings → Help & privacy → Browse feature guide** and search for a word such as *template*, *waiting* or *restore*. The guide works offline and shows instructions for your device and workspace.

## Planning, journaling and sync

**Today** brings together overdue work, deadlines today and the tasks you picked. In **Journal**, you can turn a sentence from a meeting into a linked task and come back to the original notes when you do the work. [Ways to use Kritado](docs/ways-to-use-kritado.md)

| Workspace sync | Availability |
| --- | --- |
| OneDrive | The public app source supports a personal Microsoft account on Windows, Android, iPhone and iPad. |
| Google Drive | Available in Windows builds configured for Google sign-in and Android builds with Google Play services. Connect the same Google account on both devices. Older store versions may offer only OneDrive. |
| iCloud | Provisioned iOS builds offer optional workspace sync between iPhone and iPad using the same Apple Account. |

To keep a snapshot you can return to after edits or deletions, save a **protected backup**. To recover a single task or journal entry, preview the backup and choose **Recover one item**. On iPhone or iPad you can keep the file in iCloud Drive using Files. [Transfer and recovery](docs/iphone-sync-and-restore.md)

## Run from source

Install Git and Node.js 24 with npm. Clone the repository and run the shared tests.

```sh
git clone https://github.com/AshwinRaghavendra/kritado.git
cd kritado
npm test
```

From the repository root, choose your platform.

| Target | Prerequisites | Build and run |
| --- | --- | --- |
| Windows x64 | Windows 10 or 11, Windows SDK with Windows Runtime contracts, .NET Framework 4.6.2 or later and Edge WebView2 Runtime | `npm run windows` |
| Android | JDK 17, Android SDK Platform 36, Build-Tools 36.0.0, Platform-Tools and a running emulator or connected device | `npm run android` |
| iOS simulator | macOS, Xcode and a booted iPhone simulator running iOS 17 or later | `npm run ios` |

For Android, set `ANDROID_HOME` and `JAVA_HOME` to your SDK and JDK installations. With multiple Android devices connected, run `npm run android -- <device-id>`. To build without launching, use `npm run build:windows`, `npm run build:android` or `npm run build:ios`.

For browser regression tests, run `npm ci`, `npx --no-install playwright-core install chromium` and `npm run test:browser`. These tests use disposable workspaces. The [reliability checks](docs/reliability.md) cover reconnecting, recovering edits, native storage and a synthetic 72 MiB media round trip.

To test Journal and Books on the Mac, follow the [iPhone simulator walkthrough](docs/ios-journal-books.md).

The shared interface and application logic live in [app](app/). The native hosts integrate device storage, reminders and system sharing. [Windows](windows/) · [Android](android/) · [iOS](ios/)

For independently branded packages, `node scripts/build.mjs windows --layout` generates the Windows app and tile assets, `npm run build:android -- --store` builds an unsigned Android bundle, and `npm run archive:ios` builds an unsigned iOS archive. Use your own cloud registrations, app identifiers and signing identities. The maintainer manages official cloud setup and store releases separately.

## Contributing and licensing

Open an issue for a bug or feature request, or submit a pull request from your fork. Report security concerns privately. [Contributing](CONTRIBUTING.md) · [Security reporting](SECURITY.md)

The project’s code is licensed under MPL-2.0. You can distribute an independently branded fork, free or paid. Make the corresponding MPL-covered source available to recipients and preserve the applicable notices. [License](LICENSE) · [Third-party notices](NOTICE) · [Brand policy](BRAND.md)
