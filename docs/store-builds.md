# Store builds

Android store builds target the reserved Play application ID `com.ashwinraghavendra.kritado`. Local user-test APKs keep `app.kritado.planner` to preserve installed data. The two installations have separate Android storage. Store builds use release-only code, the approved Kritado artwork and the same offline assets as the tested apps. Private keys and passwords stay outside the repository.

Run `node scripts/build.mjs android --store` to generate and validate an unsigned Android App Bundle. Set `KRITADO_UPLOAD_KEYSTORE` to the release upload keystore path and `KRITADO_UPLOAD_ALIAS` to its alias to sign a separate upload copy. Run signing interactively so the JDK can prompt for the keystore password. Verify the resulting signer against the upload certificate in Play Console before uploading.

Run `node scripts/build.mjs windows --store` with `KRITADO_STORE_NAME`, `KRITADO_STORE_PUBLISHER`, and `KRITADO_STORE_PUBLISHER_DISPLAY_NAME` set to the exact values from Partner Center’s Product identity page. MakeAppx validates the x64 package. Microsoft signs the MSIX for Store distribution.

Choose the submission audience in Play Console and Partner Center. Packaging alone does not upload or publish either application.

For the official Android build, run `npx eas-cli@27.11.0 build --platform android --profile production` from `release/expo`. This project uses the shared native Java sources and the same WebView asset packager. EAS injects the project’s managed upload key into the Gradle release build on its Android worker. The signed AAB is available in the Kritado project on Expo. The production submission profile sends that bundle to Google Play’s closed Alpha track. Configure the tester list and eligible countries in Play Console.
