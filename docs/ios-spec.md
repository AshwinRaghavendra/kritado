# iOS first milestone

## Expected behavior
- Build with Xcode for iPhone and iPad, minimum iOS 17, without third-party dependencies.
- Bundle the existing task and journal interface and offline privacy policy; launch without a server or network.
- Create the app window through the UIKit scene lifecycle. Resolve the WebView’s bundle root and asset paths consistently on devices and simulators. If the main page fails to load or its web process exits, show a native retry control without changing workspace data.
- Route JavaScript requests through a main-frame-only WKWebView bridge. Reject navigation away from bundled assets.
- Save task, list, template, attachment, settings, and journal records in a private SQLite database. Apply each commit atomically. Persist drafts separately in SQLite. Exclude the workspace from device backups and apply iOS file protection.
- Reopening the app retains saved records and drafts. Existing Windows/Android bridge routes remain compatible.
- Support clipboard and system sharing. Unsupported native features return an explicit iOS availability error rather than reporting success.

## Scope
The initial baseline did not implement OneDrive authentication/sync, scheduled notifications, widgets, calendar handoff, dictation, or native attachment importing. Simulator builds do not require a development team. Physical devices require signing configuration in Xcode.

## Verification
Build for the simulator, install and launch on the booted iPhone. Verify welcome, task creation, journal editing, and persistence across termination/relaunch. Record actual results separately from acceptance criteria.

## Simulator integration pass

- Keep Quick Add, task details, and journal readable at phone widths. Match the system bars to the selected theme and use consistent monochrome action icons. Keep save and close reachable with the keyboard and avoid overlap between native date fields and adjacent controls.
- Task and journal attachments can use Files or Photos. Preserve original file bytes where supported and bound imports using the shared workspace limits. Cancel returns to the same editor without changing the workspace.
- Open the native Calendar editor with the selected title, dates, notes, and alert. Calendar writes require a user save. Export opens the Files destination picker and reports success only after a destination is chosen. Text, image sharing, and printing open iOS system sheets.
- Support local notifications for saved reminder dates, additional reminders, and focus timers. Honor privacy, quiet hours, and vacation settings. Reschedule after edits and on foreground entry. Request authorization only from the explicit Reminders setting. Explain that previously missed reminders and notification actions are not available in this build.
- The widget extension provides Add task, Write journal and configurable Sticky note widgets. Sticky note reads explicitly enabled previews through its dedicated App Group. See the [Mac verification checklist](ios-verification.md).
- Debug builds include personal OneDrive sync; release builds retain the local workspace and backup transfer until the Mac checks pass. Device task links and direct media capture remain unavailable. Use the iOS keyboard for dictation.

## OneDrive sync

- Settings connects a personal Microsoft account using the system browser, the existing public-client redirect, and S256 PKCE. The app validates the callback and stores the connection in the device-only Keychain. Canceling sign-in leaves the existing workspace and connection unchanged.
- iOS uses the existing encrypted OneDrive workspace format and sync engine. SQLite atomically tracks workspace mutations, pending batches, shadows, seen files, and attachment checkpoints. Restore from a backup requires the user to disconnect first.
- A connected app resumes sync on launch and when it comes to the foreground. Sync preserves device-only preferences and drafts. Disconnect keeps local records and OneDrive files.
- Verify the Microsoft sign-in surface on iPhone and use isolated test data for cross-platform checks. Cover interrupted transfers, concurrent journal edits, portable settings, deletions, and byte-identical attachment recovery. Report fixture and live verification separately.

The Debug configuration defines `KRITADO_MICROSOFT_PREVIEW`. It enables the native Keychain, account picker and bounded HTTPS transport for the shared sync engine. The same build gate enables a separate, interactive read-only Microsoft To Do import. The importer requests `Tasks.Read` and keeps its access token in memory. The sync connection requests `Files.ReadWrite.AppFolder` and `offline_access`. Both return through the existing public-client callback `msal42fdad43-6ebc-411d-8b78-e119f6703c53://auth`. A fresh installation requires interactive sign-in even if iOS retained a previous Keychain item.

Kritado uses the system sign-in session with PKCE and validates the expected callback and state. The Keychain item is available only while the device is unlocked and does not migrate to another device. Graph can redirect file downloads to preauthenticated URLs. Each allowed content redirect starts a new HTTPS GET without the account's bearer token. [Apple authentication sessions](https://developer.apple.com/documentation/authenticationservices/aswebauthenticationsession) · [Apple Keychain protection](https://developer.apple.com/documentation/security/ksecattraccessiblewhenunlockedthisdeviceonly) · [Microsoft authorization code flow](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow) · [Graph file download](https://learn.microsoft.com/en-us/graph/api/driveitem-get-content?view=graph-rest-1.0)

## Release archive

- Archive the current package version for a generic iOS device in Release configuration. Use the standard Kritado bundle identifier. A distribution team and matching provisioning profile are required for a signed archive.
- Bundle the same offline app assets, model weights, license, and privacy policy as the other platforms. Include the approved app icon and launch screen. Disable unfinished OneDrive sign-in in the release candidate until its native flow and cross-platform sync are verified.
- Verify the archive’s version and resources and smoke-test the Release configuration on the iPhone simulator. Upload and App Review are separate from archiving.
