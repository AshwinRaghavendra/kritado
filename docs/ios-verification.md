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

- Rebuilt and installed in place on iPhone 17 Pro. Quick Add saved a task to Inbox, the prior journal entry reopened, and its date navigation fit on one row. Task and calendar date fields fit beside adjacent controls.
- Calendar opened the native editor with the task title and date. Canceled the event editor. Saved the calendar file to On My iPhone, reopened it from Files, and attached it to the test journal entry.
- Selected a synthetic PNG through Photos and attached it to the same entry. Both attachment records were present in SQLite. Database integrity check passed.
- Opened the iOS image share sheet and checklist print preview. The preview rendered the selected tasks on one page.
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
