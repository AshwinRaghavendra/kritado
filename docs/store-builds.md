# Store builds

Only **AshwinRaghavendra** publishes packages under the official Kritado store identities. To release your own app, first configure your own brand, package identifiers, signing and publisher accounts. [Independent app guide](build-your-own-app.md#make-an-independent-app) · [License](../LICENSE) · [Brand policy](../BRAND.md)

## Next update checklist for the Curled Pages icon

- [x] **README, tour and phone demo.** The five guide screenshots now show Curled Pages. The mobile demo workspace displays the mark alongside its exit link. [Illustrated tour](app-tour.md) · [Icon audit and coverage](platform-parity.md#curled-pages-audit)

- [ ] **Inside the app and browser demo.** Walk through first run, Today, lists, the task editor, Calendar, Journal and its editor, Settings, and share or print previews. Inspect desktop and mobile headers, menus, the demo favicon and a newly exported checklist image. Check visible branding in light, dark and high-contrast appearances. Keep focused screens free of extra logos.
- [ ] **Installed apps.** Check a clean install and an in-place update with existing data. On Windows inspect Start, taskbar, tray, window icons, reminders and widgets. On Android inspect the launcher, themed icon, splash, shortcuts, notifications, share target and widget picker. On iPhone or iPad inspect the Home Screen, launch, share extension and widget gallery using the signed build on the Mac and device. Where the OS applies a mask or tint, verify the curled-page silhouette.
- [ ] **Store and release images.** Verify the Play Console icon and feature graphic, any Microsoft Store listing tile override, and the App Store Connect icon from the selected build. Inspect the actual listing screenshots and previews because stores can retain artwork independently of a binary update. [Approved artwork](../app/kritado-mark.svg)
- [ ] **Published documentation and GitHub Pages.** After publication, open the public README, tour and privacy site. Check the in-app settings guide and privacy view. Open the demo landing page and sample on desktop and phone, and verify the rendered images, tab icons and mobile header in a fresh browser profile. Record the Pages deployment revision alongside the native build numbers.
- [ ] **Sign-off.** Record the tested build and platform beside screenshots from the release candidate and listing previews. Keep this item open until every visible instance of the retired logo has been replaced and verified.

## Provide the source for a release

Build from a clean commit. Once the package is in `dist/`, run the following in Git Bash or a macOS terminal from the same checkout. The ZIP contains the tracked files at that commit, including the build scripts and license notices.

```bash
git archive --format=zip --prefix=kritado/ --output="dist/Kritado-source-$(git rev-parse --short HEAD).zip" HEAD
```

Give recipients the matching source archive with the build, or link to the exact public commit or release tag in the app or its release information. Verify the link while signed out so a store user can obtain the same source. The packaged app assets also contain the MPL text, licensing notice and brand policy.

## Versioning

Update `version` in the root `package.json` for each release. Use RAM Panchanga’s `YYMM.DD.release` format and increment the Kritado release counter. For example, `2611.27.30` uses iOS build number and Android version code `30`. Windows uses the same version for the ZIP and the executable’s product version. Its MSIX and executable file version add a fourth component of `0` and omit leading zeroes from individual components.

## Android and Windows

Android store builds target the reserved Play application ID `com.ashwinraghavendra.kritado`. Local user-test APKs keep `app.kritado.planner` to preserve installed data. The two installations have separate Android storage. Store builds use release-only code, the approved Kritado artwork and the same offline assets as the tested apps. Private keys and passwords stay outside the repository.

Run `node scripts/build.mjs android --store` to generate and validate an unsigned Android App Bundle using the same Gradle project and build dependencies as EAS. The initial build needs access to the public dependency repositories. Set `KRITADO_UPLOAD_KEYSTORE` to the release upload keystore path and `KRITADO_UPLOAD_ALIAS` to its alias to sign a separate upload copy. Run signing interactively so the JDK can prompt for the keystore password. Verify the resulting signer against the upload certificate in Play Console before uploading.

Run `node scripts/build.mjs windows --store` with `KRITADO_STORE_NAME`, `KRITADO_STORE_PUBLISHER`, and `KRITADO_STORE_PUBLISHER_DISPLAY_NAME` set to the exact values from Partner Center’s Product identity page. MakeAppx validates the x64 package. Microsoft signs the MSIX for Store distribution.

Choose the submission audience in Play Console and Partner Center. Packaging alone does not upload or publish either application.

For the official Android build, run `npx eas-cli@27.11.0 build --platform android --profile production` from `release/expo`. This project uses the shared native Java sources and the same WebView asset packager. EAS injects the project’s managed upload key into the Gradle release build on its Android worker. The signed AAB is available in the Kritado project on Expo. The production submission profile sends that bundle to Google Play’s closed Alpha track. Configure the tester list and eligible countries in Play Console.
## iOS

From macOS with Xcode installed, build a Release archive for the registered bundle ID `com.ashwinraghavendra.kritado`. The build script generates the Xcode version settings from the common release version. Run `node scripts/ios.mjs --prepare` before opening the project directly in Xcode. Simulator builds use `app.kritado.planner` to preserve the existing simulator workspace.

```bash
KRITADO_IOS_TEAM=YOUR_TEAM_ID npm run archive:ios
```

Use `npm run archive:ios -- --unsigned` for a local device archive without a profile. An unsigned archive cannot be uploaded. After confirming the publisher team, use automatic signing in Xcode or add `-- --provision` to the signed command to allow Xcode to manage provisioning for the app ID.

1. Open the existing Kritado record in App Store Connect and verify its bundle ID against the signed archive. Sign in directly to Apple. Keep credentials and verification codes out of chat and the repository.
2. Open the signed archive in Xcode Organizer and choose **Distribute App → App Store Connect → Upload**. Select the processed build in the iOS version record.
3. Add the screenshots, listing, public privacy policy and support URLs, review contact, age rating, and app privacy answers. App Review can use the app without an account. The current iOS build stores workspace data on the device and supports protected backups using AES-GCM and PBKDF2 through Web Crypto. Complete Apple's export compliance questionnaire before distributing it.
4. Review the selected build and listing, choose the release option, and submit for App Review.

[Apple upload guide](https://developer.apple.com/help/app-store-connect/manage-builds/upload-builds) · [App Review submission](https://developer.apple.com/help/app-store-connect/manage-submissions-to-app-review/submit-an-app) · [Export compliance](https://developer.apple.com/help/app-store-connect/manage-app-information/overview-of-export-compliance/)

Suggested listing

- **Name** Kritado
- **Subtitle** Offline Planner & Journal
- **Category** Productivity
- **Description** Plan tasks and keep a private journal in one offline workspace. Capture tasks, organize lists, and review what’s due on your calendar. Write dated journal entries, link them to follow-up tasks, and attach files or photos. Set local reminders, track focus sessions, and export a password-protected workspace backup.
- **Review notes** No sign-in is required. Skip the welcome guide to try Today, Add task, and Journal. Files, Photos, Calendar, and notifications use iOS system controls.
