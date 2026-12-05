# Verify iPhone sync and restore from a Mac

OneDrive is enabled in the iOS Release configuration. A signed physical-iPhone run is still needed to confirm the sign-in callback, offline merge and recovery. Use this checklist to record that result.

## Prepare the two devices

Use a physical test iPhone running iOS 17 or later, a Mac with Xcode and Node.js 24, and a second Kritado installation. Use empty test workspaces and a **dedicated personal Microsoft account** with an empty Kritado OneDrive app folder. Connecting can upload existing records. The app folder contains both the encrypted data and its recovery key. Keep it private.

1. On the Mac, start from the release candidate checkout. From the repository root, run:

   ```sh
   git rev-parse --short HEAD
   npm run build:ios -- --prepare
   open ios/Kritado.xcodeproj
   ```

2. Connect and unlock the test iPhone. Trust the Mac and enable Developer Mode if Xcode asks. In Xcode, select the **Kritado** scheme and the physical iPhone as the destination. Under **Signing & Capabilities**, select the Kritado developer team for **Kritado**, **KritadoShare** and **KritadoCaptureWidgets**. Keep their registered bundle identifiers and app groups. Choose **Product → Scheme → Edit Scheme → Run → Info → Build Configuration → Release**, then **Product → Run**. Record the commit, iOS version and build configuration. [Apple’s device signing instructions](https://developer.apple.com/documentation/xcode/running-your-app-on-simulated-or-physical-devices)
3. For the second device, use the same revision on Windows or Android, or boot a fresh iPhone simulator in Xcode. On the Mac, run `xcrun simctl list devices booted`, then `npm run ios -- --release --device <simulator-UDID>` with that simulator’s ID. Choose **Tasks + Journal** on both installations.

## OneDrive on a clean iPhone, then an offline edit

1. On the **second device**, create a task named **Book the electrician** with note **Morning visit**. Create journal entries **Hallway** and **Kitchen**. While editing **Hallway**, use **Writing tools → Link task** to select the task. Attach a small PNG you can recognize and save. Under **Journal → Books → New book**, create **Home repairs**, add both entries, and use **Reorder** to place **Kitchen** first.
2. On that device, open **Settings → OneDrive sync**. Select **Include supported attachments** before connecting. Choose **Connect OneDrive**, sign in, then **Sync now** and wait for **Synced at**. On the empty **physical iPhone**, connect the same account and sync. Open **Home repairs**. Check the chapter order, the image contents and that the link opens the task with its original note.
3. On the iPhone, turn on Airplane Mode and confirm Wi-Fi is off. Edit the task note to **Use the side entrance** and save. On the online second device, complete the same task and sync. Reconnect the iPhone, close the editor and leave Kritado open. Choose **Sync now** on the phone, then on the second device. Follow the linked task from **Hallway** on both. **Pass** when each has one copy of the task, completed with note **Use the side entrance**, and both changes survive relaunch.
4. To check automatic sync, set **Sync on this device → After changes · check every 15 seconds** on both devices. Reorder **Home repairs** on the second device so **Hallway** comes first. Leave both apps open, online and out of their editors. Reopen the book on the phone after a couple of polling intervals. The new order should appear without tapping **Sync now**. Allow extra time if Microsoft asks the app to retry.

## Restore a protected Kritado file

1. On the test iPhone, finish syncing and choose **Disconnect this device**. In **Settings → Backups and imports → Save protected backup**, enter and confirm a passphrase of at least 12 characters. Choose **Choose where to save**. Save the `.kritado` file via Files and copy it off the phone. Keep the passphrase separately. Make the file available in Files locally before going offline.
2. **Replace workspace overwrites the receiving installation’s records and clears its task and journal edit drafts.** Use only the disposable test workspace. Add a task named **After export**. Switch offline. Choose **Restore backup**, select the file, then try an incorrect passphrase. Check that the restore is refused and **After export** remains.
3. Repeat with the correct passphrase and choose **Preview restore**. Check the task, journal and book counts before choosing **Replace workspace**. Relaunch offline. **Pass** when **After export** is gone and the completed task, edited note, journal link, image and chapter order are intact.

## Restore an encrypted Finder device backup

**This replaces the receiving iPhone’s device contents. Use a separate spare iPhone whose contents you can discard. If you have only one phone, mark this check pending.**

1. On the source test iPhone, keep OneDrive disconnected. Add a journal entry named **Finder only** and save. Open **Settings → Backups and imports → Recovery points → Capture now**. After upgrading an older installation, open Kritado at least once before the device backup so its workspace is eligible.
2. In Finder select the **source iPhone → General**. Back up the iPhone to this Mac, enable **Encrypt local backup** and keep the Finder password. Click **Back Up Now**. Record the successful backup time. [Apple’s Finder backup instructions](https://support.apple.com/en-us/108796)
3. Connect the **spare iPhone** and verify its name in Finder. Choose **Restore Backup**, select the source backup by device and time, enter the Finder password and let setup finish. If the development app needs reinstalling, install the same signed build over its restored container. [Apple’s restore instructions](https://support.apple.com/en-us/118105)
4. Before signing in to Microsoft or importing a file, open Kritado on the spare. **Pass** when **Finder only**, the book order, attachment and linked task are present. Under **Recovery points**, the source’s captured point should be absent. It is deliberately local to the original installation.

Record **pass**, **fail** or **pending** for clean OneDrive recovery, offline merge, automatic sync, protected-file restore and Finder restore. Include the tested commit, device/OS, and the first unexpected screen or missing item. Omit passwords, account identifiers and journal contents.
