# Build Kritado from source

Start with the browser sample if you want to change the interface. Build a native app when you need persistent data, widgets, sharing, calendar handoff or device notifications. The sample and all three apps use the same task and journal UI.

## Clone and check the source

Sign in with an account that has access to the private [Kritado repository](https://github.com/AshwinRaghavendra/kritado). If the link shows a 404, check the account and your repository invitation. In the repository's **Code** menu, select **Local → HTTPS** and use the copy button beside the URL. For an independent private fork, open this menu in your fork instead.

![GitHub's clone picker on Kritado, showing the HTTPS tab and the copy button beside its URL](images/guide/github-clone.png)

Install Git and Node.js 24 with npm. This matches the Node major version used by Source checks. Open Git Bash on Windows or Terminal on macOS in the directory where you keep projects. Run the commands below, substituting your fork's URL if applicable. Complete any Git credential prompt through your configured credential manager. The root project uses Node's built-in modules and has no npm packages to install.

```bash
git clone https://github.com/AshwinRaghavendra/kritado.git
cd kritado
git status --short --branch
node --version
npm test
```

On a fresh checkout the branch is `main...origin/main`. The test summary should report zero failures. The image shows a real verification run from an authorized GitHub checkout. It uses a shallow clone to download just the current revision and condenses the test output.

![Rendered terminal transcript showing a successful private HTTPS clone, a clean main branch, Node 24 and seven passing offline checks](images/clone-and-test.png)

If you prefer SSH, use the URL under **Code → SSH** with a key already registered to your GitHub account. An authorized collaborator making a change for Kritado can work on a topic branch or an eligible private fork. See [Contributing](../CONTRIBUTING.md) for the issue and pull request workflow. [GitHub cloning guide](https://docs.github.com/en/repositories/creating-and-managing-repositories/cloning-a-repository)

## Try the interface without a device

You need Python 3 for this example's local server. From the repository root run the following commands. On macOS, use `python3` if that is the name of the installed interpreter.

```bash
npm run build:trial
python -m http.server 41783 --bind 127.0.0.1 --directory .build/trial
```

Open [the sample on your computer](http://127.0.0.1:41783/) and enter the workspace. Complete a sample task, then refresh the page to reset the sample data. **Ctrl+C** stops the server. The trial builds into `.build/trial`, holds edits in memory and uses synthetic history. [Sample workflows](switcher-workflows.md)

**Try a first edit.** In [app/app.js](../app/app.js), find the two adjacent lines that set the `.search-open` control's accessible name and visible text. Change the task-side values `Find a task` and `Search tasks` to `Find tasks`, preserving the journal-side `Find entries` values. Rebuild the trial and refresh the sample at desktop width. Today should now show **Find tasks**. Click it to open task search. This edit also reaches the native apps the next time you build them.

## Build a native app

| Target | Build machine and tools | Build only | Install or launch |
| --- | --- | --- | --- |
| Windows x64 | Windows 10/11 with the Windows SDK and Windows Runtime contracts. The build uses the .NET Framework compiler. The app needs .NET Framework 4.6.2 or later and Edge WebView2 Runtime. | `npm run build:windows` | `npm run windows` |
| Android 8 or later | JDK 17, Android SDK Platform 36 and Build-Tools 36.0.0. Install Android SDK Platform-Tools for `adb`. On Windows the build locates the usual Android Studio SDK and bundled JDK. | `npm run build:android` | `npm run android` |
| iPhone/iPad | A Mac with Xcode, its command-line tools and a compatible iOS 17 or newer simulator runtime. Boot an iPhone simulator before launching. | `npm run build:ios` | `npm run ios` |

The final lines of these Windows and Android builds show where the runnable files landed. The transcript uses paths relative to the checkout and omits intermediate compiler messages.

![Rendered build output showing the Windows executable and Android APK under dist](images/native-build-output.png)

### Windows

The first build downloads pinned WebView2 and Microsoft authentication packages from NuGet and verifies their hashes. The output includes `dist/Kritado-Windows-x64-<version>.zip`. Extract the entire archive before opening `Kritado.exe`. Keep its adjacent DLLs and `app` directory together.

The standard build opens the workspace at `%LOCALAPPDATA%\Kritado`. **Quit Kritado** from its notification-area menu before relaunching an updated build. Closing its main window leaves its reminder process running. For UI development alongside an existing workspace, the test host has a separate default profile under `%LOCALAPPDATA%\Kritado.Test`. Build and launch it from Git Bash with sample data.

```bash
node scripts/build.mjs windows --test
./dist/Kritado-Windows-test/Kritado.exe
```

### Android

In Android Studio's SDK Manager, install the platform and tools listed above. If the path differs from the default, set `ANDROID_HOME` to the SDK root and `JAVA_HOME` to the JDK root. Start one emulator from Device Manager or connect one test phone, enable USB debugging and approve the device prompt. [Android SDK Manager](https://developer.android.com/studio/intro/update)

```bash
npm run android
```

The script builds, installs with `adb install -r`, then opens the app. For an explicit target, use `npm run android -- emulator-5554` with the serial shown by `adb devices`. Keep one enabled installation on the selected device. Building alone writes `dist/Kritado-Android-<version>.apk` and leaves the device untouched.

**Protect existing test data.** Android accepts an update only if the application ID and signing key match. The first local APK build creates a development key under `.build/`. A second clone may generate a different key. If installation reports `INSTALL_FAILED_UPDATE_INCOMPATIBLE`, use the original build environment and matching key, or install on a fresh emulator. Uninstalling deletes that installation's private workspace. Export a protected backup from the running app before replacing an installation that contains data.

### iPhone and iPad

On the Mac, boot a simulator in Xcode and run `npm run ios`. The script builds, installs and launches the app. To choose a particular booted simulator, run `xcrun simctl list devices booted` and pass the listed identifier to `npm run ios -- --device YOUR_SIMULATOR_UDID`. [Running an app in Simulator or on a device](https://developer.apple.com/documentation/Xcode/running-your-app-in-simulator-or-on-a-device)

For an Xcode editing session, generate the shared assets and version settings first.

```bash
node scripts/ios.mjs --prepare
open ios/Kritado.xcodeproj
```

Repeat preparation after shared UI or version changes. For a physical iPhone, configure your signing team for the host, Share extension and WidgetKit extension, and provision the corresponding App Groups. Release archives have a separate signing path. Debug includes the Microsoft integration. iOS Release keeps cloud access disabled pending live device verification. [Mac test checklist](ios-verification.md) · [Archive and signing instructions](store-builds.md#ios)

## Make an independent app

Kritado’s project-owned code uses MPL-2.0. You can build for yourself, share a modified copy, or publish an independently branded app for free or for sale. Only the upstream owner publishes official Kritado builds. The private repository setting controls access to this GitHub checkout. Recipients can exercise their MPL rights over copies they receive. [License](../LICENSE) · [Brand policy](../BRAND.md)

If you distribute source, keep the covered files under MPL-2.0 and preserve their notices. If you distribute a binary, make the matching covered source available to its recipients and tell them how to get it. For example, include a source archive with the release or provide a download link accessible to everyone who receives that build. A link to an invitation-only upstream repository works only for people with access. Honor the separate licenses of bundled fonts, model weights and other third-party material. [MPL sections 3.1–3.4](../LICENSE) · [Font notices](../app/fonts/NOTICE.txt) · [Model provenance](../models/potion/README.md)

### Start a private line of development

If your account can create a private fork, open the repository on GitHub, choose **Fork**, choose its owner and create the fork. Open **Code** on the new fork and clone that URL. Set the original repository as `upstream` so you can review subsequent Kritado changes. Use the following commands **in the clone of your fork**.

```bash
git remote add upstream https://github.com/AshwinRaghavendra/kritado.git
git remote -v
git switch -c independent-app
```

`origin` should point to your fork and `upstream` to Kritado. If access settings prevent forking, you can still use a local branch in an authorized clone. Keeping the branch local lets you build and test without uploading the source elsewhere. [GitHub fork guide](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/working-with-forks/fork-a-repo)

### Give the new app its own identity

Choose a display name, an identifier under a domain you control, and a destination for each platform's private data. Write down the intended result first. For example, installing an app called **Field Notes** beside Kritado on a clean Windows profile should show two launchers. Saving a task in one should leave the other workspace untouched.

#### Shared UI and artwork

Edit the app title and visible labels in [the workspace HTML](../app/index.html). Windows and Android generate their artwork from [the shared mark](../app/kritado-mark.svg). The renderers expect a 256 × 256 SVG with a rounded background rectangle and filled foreground paths. Set the fill color and even-odd fill rule directly on each path. If your logo uses another construction, adapt the [Android renderer](../scripts/brand.mjs) and [Windows renderer](../scripts/BrandIcon.cs). Supply the matching [iOS app icon](../ios/Kritado/Assets.xcassets/AppIcon.appiconset) separately. Update welcome, help and privacy text to describe your app. Check the launcher, task switcher and notifications on each target.

#### Windows identity and storage

Choose a new workspace folder, application user model ID and window activation message in [Program.cs](../windows/Program.cs). Give the fork a distinct [task-link scheme and handler](../windows/TaskLinks.cs) and [scheduled reminder name](../windows/ReminderWake.cs). Update the [MSIX manifest template](../windows/AppxManifest.xml.in), executable name, build and launch scripts together. With both apps closed, open a link created by the fork. Confirm that the correct window opens, a reminder uses its name, and its database lives in the new folder.

#### Android identity and components

Local APKs use `app.kritado.planner`. The store variant installs as `com.ashwinraghavendra.kritado` while keeping the original Java namespace. Update the [manifest](../android/AndroidManifest.xml), [local and store manifest generation](../scripts/build.mjs), [Gradle application ID](../release/expo/android/app/build.gradle), [launcher](../scripts/run.mjs) and [Expo config](../release/expo/app.json) together. A fork with installation ID `com.example.fieldnotes` needs provider authority `com.example.fieldnotes.share` and a distinct task-link scheme. Use a real ID you control.

Check components named with a leading dot. If you retain the existing Java namespace, make sure the generated manifest and launch command resolve the fully qualified Java classes. Inspect the resulting APK in Android Studio’s APK Analyzer. Receive a shared file, open a task link, and add a widget on the device.

#### iOS targets and shared containers

In the [Xcode project](../ios/Kritado.xcodeproj/project.pbxproj), set unique bundle IDs for the host, share and widget targets, including the simulator overrides. Update the [simulator launcher](../scripts/ios.mjs) and the [capture URL scheme](../ios/Kritado/Info.plist), including widgets that open this scheme.

Register your own share and widget App Groups with Apple. Match the [host entitlements](../ios/Kritado/Kritado.entitlements), [share entitlements](../ios/Kritado/ShareGroup.entitlements) and [widget entitlements](../ios/CaptureWidgets/WidgetGroup.entitlements) to the identifiers used by [ShareInbox](../ios/ShareExtension/ShareInbox.swift) and [StickyNotes](../ios/Kritado/StickyNotes.swift). Check the signed entitlements on the Mac. Share sample text from another app and launch a capture action from your widget.

#### Optional Microsoft sign-in

For an independent cloud-enabled app, create your own Microsoft Entra public-client registration supporting personal accounts. Put its public client ID in [the shared config](../app/sync-config.js), native sign-in, URL handlers, HTTP validation and verification fixtures. Register the Windows broker redirect and mobile callback for that ID. The registration and the callbacks in your builds must agree. Use delegated `Files.ReadWrite.AppFolder` for sync, `offline_access` for renewal and separate `Tasks.Read` consent for To Do import. A public native client has no client secret. [OneDrive setup and verification](onedrive-sync.md#setup)

Connect two installations of your app with a disposable Microsoft account. Check that consent shows the new app name. Edit a task note offline on one device, complete it on the other, and verify that both changes survive reconnection.

Use the following read-only search to find references to review in tracked source and build scripts. Some strings name a Java namespace, a backup format or a test fixture. A global text replacement can break existing component references or make earlier backups unreadable.

```bash
git grep -n -E 'com\.ashwinraghavendra\.kritado|app\.kritado\.planner|Kritado\.Planner|kritado-(task|capture)|42fdad43' -- app android ios windows scripts release/expo
```

### Build a package for your publisher account

1. Reserve your own store record and identifiers. For Windows, set `KRITADO_STORE_NAME`, `KRITADO_STORE_PUBLISHER` and `KRITADO_STORE_PUBLISHER_DISPLAY_NAME` to the three exact Product identity fields in your Partner Center account, then run `node scripts/build.mjs windows --store`.
2. For Android, run `node scripts/build.mjs android --store` to produce a validated unsigned AAB. Sign with your own upload key. If you choose EAS, replace the official Expo slug, package and `extra.eas.projectId` with your own linked EAS project before selecting any credentials or starting a build. Review `release/expo/eas.json` for the intended track before any submission.
3. For iOS, configure each target in Xcode with your own IDs and team, then run `KRITADO_IOS_TEAM=YOUR_TEAM_ID npm run archive:ios` on the Mac. Check the bundle IDs and signing team in the archive before using Organizer.
4. Keep signing keys, store service accounts, certificates and passwords out of Git, issues and pull requests. The local Android development key is for testing. The publisher controls the production signing material and the actual upload. See the [store packaging guide](store-builds.md) for the build commands, outputs and signing flow.

## Verify a change before sharing it

- Run `npm test`. For changes that affect release dependencies, also run `npm run audit:release` with Java, the Android SDK and network access. [Security checks and their coverage](open-source-security-review.md)
- On each platform you changed, add a synthetic task and a journal entry, close and relaunch, and reopen both records. Check the specific handoff you touched, such as a reminder, a share, a widget, or export and restore in a disposable workspace. Native behavior needs a device or native host.
- Record the command, OS, build version and observed result in the pull request. State which platforms still need verification. For a private derivative, review the built package identity and use a separate test account before any public release.
