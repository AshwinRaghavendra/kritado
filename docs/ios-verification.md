# iOS first milestone verification

Verified November 24, 2026 with Xcode 27.2, iPhone 17 Pro simulator running iOS 26.5.

- `npm run ios`: simulator build succeeded for arm64 and x86_64; installed and launched `app.kritado.planner`.
- Bundled HTML, JavaScript modules, CSS, font, and mark loaded through the local WKURLSchemeHandler. Welcome guide appeared and Skip guide opened Today.
- Added **Verify iOS persistence** from Today. It appeared under Planned.
- Opened Journal and entered **iOS journal autosave verification.** The system keyboard capitalized the initial word to **IOS**. SQLite contained the saved entry.
- Terminated and relaunched the process. Today retained the task and showed **Journal — 1 entry**.
- SQLite `PRAGMA integrity_check` returned `ok`.
- `node --check app/native.js`, `node --check scripts/ios.mjs`, and `git diff --check` passed.

Not verified: iPad interaction, physical-device signing and file protection, draft recovery via UI, system sharing completion/cancellation, attachment round trips, backup restore, very large workspaces, or Windows/Android regression builds. The native features excluded by the specification remain unimplemented. The launcher icon and App Store packaging remain release work.

## Integration pass

### Personal OneDrive sync preview

The November 28 Windows-side checks covered the shared sync boundary and retention suites, the Swift source syntax, and the iOS SQLite statements against an in-memory database. These checks exercised revision conflicts, transaction rollback, attachment exclusion and re-admission, and bounded chunk checkpoints. Run `node scripts/verify-ios-sync-bridge.mjs` to repeat the offline WebCrypto compatibility, PKCE and scope checks with a simulated native bridge. Apple SDK compilation, Keychain access, WebKit-to-CryptoKit interoperation and live Microsoft authorization require the Mac run below.

1. On the Mac, boot a test iPhone simulator and run `npm run ios`. Open **Settings → OneDrive sync**. Cancel a sign-in, then reconnect using a dedicated Microsoft test account. The system consent screen should request access to the app folder. Use a separate test installation on the other platform. Both devices will read and write the account's Kritado workspace.
2. With the same test task on both devices, take the iPhone offline and edit its notes. Complete the task on the other device. Reconnect, sync both ways and verify both the new note and completion. Repeat with the reconnect order reversed. Edit a shared journal entry on both devices and check its history after merging.
3. Sync a supported attachment, interrupt a multipart transfer and relaunch before reconnecting. Compare the restored bytes on the other device. Edit a task before a remote batch finishes applying and confirm that the edit survives a retry.
4. Set manual sync, make a local edit and background the app. Check that the other device sees it only after **Sync now**. Repeat in automatic mode and confirm that returning to the foreground resumes sync. Disconnect and verify the local records remain usable offline.
5. Build `npm run build:ios -- --release`. Confirm that this release candidate offers backup transfer in the OneDrive panel. Enable the release capability only after recording the signed iPhone and cross-device results here.

### Native retry, picker, and reminder regression checks

- Open the app with its protected workspace temporarily unavailable. Once it becomes available, choose **Retry** in the same app session and confirm the saved workspace opens.
- Choose a large backup from Files, cancel a second picker, then choose a photo. Check that each result reaches its originating editor once. Repeat with a swipe dismissal of the Calendar and Share sheets.
- Share two distinct notes in succession, finish both captures, and verify Kritado presents them in arrival order. Verify an oversized document leaves the current draft intact.
- Schedule a reminder during quiet hours. After its original time passes, extend quiet hours and check that delivery moves to the new end time. On another pending reminder, turn quiet hours off and check that it fires once. Complete a third task with a pending reminder and confirm that it stays silent.

### Capture widgets and incoming shares on Mac

The Xcode project embeds `KritadoCaptureWidgets.appex` and `KritadoShare.appex`. Their device bundle identifiers are `com.ashwinraghavendra.kritado.widgets` and `com.ashwinraghavendra.kritado.share`. For device signing, enable both App Groups on the host. Give the widget extension `group.com.ashwinraghavendra.kritado.widgets` and the share extension `group.com.ashwinraghavendra.kritado.share`. The widget group contains the limited previews explicitly enabled on this device. Build with entitlements when testing widget access.

1. Run `npm run ios` on a booted simulator. In the Home Screen widget gallery, add Kritado’s **Add task** and **Write journal** widgets.
2. Tap each widget with the app closed and again with the app open on another screen. Check that the requested editor opens, that writing saves, and that dismissing an empty editor leaves the workspace unchanged. The Lock Screen also offers the rectangular variants.
3. Test URL routing independently with `xcrun simctl openurl booted kritado-capture://task` and `xcrun simctl openurl booted kritado-capture://journal`. A widget tap additionally verifies installation and embedding.
4. Share a synthetic note from another app, reopen Kritado, and complete capture. Verify that canceling a share never saves a task or journal entry. Check a signed archive on a physical iPhone before distribution.
5. Write two sample journal entries. Make each available through **Entry tools → Sticky note**. Add two Home Screen Sticky note widgets, then edit each widget to select a different entry. Verify the gallery preview contains no personal writing before selection. Tap each widget from a cold launch. Backdate one entry and edit its text. Check that its widget still opens that entry after WidgetKit refreshes.
6. Revoke one entry through **Remove from widget choices** and move the other to Trash. After refresh, check both widgets show the empty selection prompt. Restore the trashed entry and check it requires a new opt-in. On a signed device, check the Home Screen and lock/unlock behavior with private content hidden.
7. In **Journal → More → Tag widget**, preview a tag, allow it, and install **Journal tag**. Add a later matching entry and remove an earlier entry’s tag. Check the latest three dates and titles, open the filtered timeline, revoke access and check the empty widget after refresh.
8. In a disposable test workspace, capture a journal entry with an attachment under **Settings → Backups and imports → Recovery points**. Edit the entry, preview the earlier point and confirm restoration. On a signed device, verify Complete File Protection on the recovery file and that the folder is excluded from device backups. Turn the schedule off, cancel **Remove recovery points…**, then confirm removal and verify only the recovery list clears.

### Earlier integration results

- Rebuilt and installed in place on iPhone 17 Pro. Quick Add saved a task to Inbox, the prior journal entry reopened, and its date navigation fit on one row. Task and calendar date fields fit beside adjacent controls.
- Calendar opened the native editor with the task title and date. Canceled the event editor. Saved the calendar file to On My iPhone, reopened it from Files, and attached it to the test journal entry.
- Selected a synthetic PNG through Photos and attached it to the same entry. Both attachment records were present in SQLite. Database integrity check passed.
- Opened the iOS image share sheet and checklist print preview. The preview rendered the selected tasks on one page.

The Share extension and direct PDF sharing were added after those checks. On the Mac, use the same signing team and enable the App Group `group.com.ashwinraghavendra.kritado.share` on the Kritado host and KritadoShare targets. Share text from Safari and a PDF from Files to Kritado, reopen Kritado, choose a destination and verify the saved content after relaunch. Try a second share while another draft is open. From a list, use **Share PDF → Save to Files** and inspect the last page of a multipage list.
- Reproduced the original OneDrive sign-in failure. The updated app shows that iOS OneDrive sync is unavailable and offers backup transfer guidance.
- Launched on the iPad Pro simulator and confirmed the wide layout and welcome guide.
- Built and launched the shared UI on the Android emulator. The platform parity and 320 px Journal layout suites passed. Disabled the temporary test package afterward. The Windows host was unavailable on this Mac.

Enabled notifications on the iPhone simulator and confirmed that a one-minute focus session delivered the native “Focus session complete” banner. Physical-device notification delivery and task reminder scheduling while the app is closed were not tested. Live OneDrive sync requires an iOS authentication and storage bridge. Widgets, device task links, and direct media capture are outside this build.

## App Store build 1.15.0 (1)

Verified November 26, 2026 against upstream commit `d42466c`.

- The iOS arm64 Release archive and distribution IPA include the shared offline model, license, privacy policy, app icon, and iPhone/iPad orientation declarations.
- Xcode used a Kritado-specific App Store profile for `com.ashwinraghavendra.kritado`. Distribution signature verification passed and the exported profile disabled the development entitlement. Apple accepted the upload and build 1 was attached to the existing 1.15.0 iOS draft.
- The simulator Release build opened the existing iPhone workspace. Today and Overview were checked with synthetic task data on an isolated iPhone. A separate iPad displayed a saved journal entry and its linked task. The iPhone and iPad screenshots were uploaded to the app's Asset Library. Apple still requires product page placements.
- The App Review submission remains a draft. Apple indicated missing export compliance. Public privacy and support URLs, private review contact, copyright, and content rights also need publisher input. OneDrive remains unavailable in this iOS release candidate.

## Security boundary checks for the next iOS build

- The packaged workspace document is the only main-frame navigation that can call the native bridge. Local assets are read-only, bundled JS, styles, the app mark, or packaged fonts.
- Share a photo, calendar, and text document from Files and another app. Typed provider files must import successfully. A provider offering only a file URL needs an OS-granted read scope. Opening a file through Kritado's own document picker continues to work with its system-supplied copy.
- Verify calendar export, image sharing, copying text and protected backup export at their supported sizes. Oversize input must fail before the system handoff or file write.
