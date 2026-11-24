# Personal OneDrive workspace sync

## Full-workspace acceptance criteria

A new device signed into the same OneDrive must recover saved tasks, lists, journal entries with their history and task links, task/list templates, portable preferences (including saved filters and journal templates), and the original bytes of every supported attachment. Device credentials, permission grants, drafts, active timers and backup bookkeeping belong to the installation. Enabling sync explicitly includes journal text and files. A connection approved by the earlier task-only build needs confirmation before expanding its scope.

Concurrent journal body edits must retain the alternate text in entry history. Unrelated fields merge independently. File transfers use authenticated bounded chunks, resume after interruption, verify content, and commit the attachment atomically. Deletions propagate. Verify both native stores, a fresh installation, offline edits, an interrupted attachment transfer and exact restored file bytes.

## Expected behavior

Kritado works offline without an account. Connect OneDrive opens the Windows account picker or Microsoft's account picker in the Android browser. Approval returns directly to the app. Sync resumes after restart and reconnect, and signing in on a fresh device restores all saved workspace content described above. The user enters no Kritado passphrase or device code. Device-specific notification privacy and backup dates stay on each installation.

Windows delegates authentication to Web Account Manager through MSAL. Android accepts an authorization code only for the active sign-in attempt, with random state, S256 PKCE and the same redirect for authorization and redemption. The app requests delegated Files.ReadWrite.AppFolder and offline_access. A saved connection is bound to the OneDrive folder. Protect it using Windows current-user DPAPI or an Android Keystore AES key. No application secret or Kritado server is involved.

The account controls recovery. The OneDrive folder holds both the workspace key and the authenticated batches. Anyone who can read the folder can recover the data. Separate encrypted backup exports still require their own passphrase. Lost devices can recover changes that reached OneDrive.

## Setup

Under the Kritado Entra app registration, add public-client redirects under **Authentication → Mobile and desktop applications**. Register `ms-appx-web://microsoft.aad.brokerplugin/42fdad43-6ebc-411d-8b78-e119f6703c53` for Windows and `msal42fdad43-6ebc-411d-8b78-e119f6703c53://auth` for Android. Windows uses MSAL and Web Account Manager. No local port is opened. Android routes the callback back to the app.

In Kritado choose **Settings → OneDrive sync → Connect OneDrive**, choose a personal Microsoft account and wait for **Synced**. On the second device use the same account. An existing task-only connection shows **Enable full workspace sync**; until selected, that installation pauses sync. Upgrade each device before editing shared content. Use **Sync now** for an immediate foreground sync. Disconnecting removes local sync authorization and its queue. Sync pending local edits first.

## Sync and verification

SQLite queues local changes inside each write transaction. Immutable authenticated batches and per-field clocks preserve independent edits. Each attachment has a manifest and immutable 384 KiB chunks. Each chunk is encrypted with a random nonce, authenticated against the workspace and filename, and checked against its SHA-256 content digest. SQLite checkpoints acknowledged chunks and verified partial downloads. The native transaction installs the complete file, updates its sync state, and clears the staging data. A lost batch upload acknowledgement retries the original ciphertext and filename. Sync checks the native database revision before applying remote changes. Journal revisions appear in the existing entry history, subject to its six-version and text-size limits. During foreground sync the app checks the OneDrive folder content tag. A changed tag triggers a scan for unseen batches. Providers that omit the tag get a full scan. Deletions propagate to the apps; earlier batches and file chunks remain in OneDrive and count toward its quota.

Run `node scripts/verify-sync.mjs` against isolated debug hosts (Windows port 9323 and Android port 9324). It verifies both reconnect orders after an offline Windows note edit and Android completion and exercises interrupted uploads. Use a single Android emulator and reuse its test package. To verify restoration on an empty additional Windows installation, set `KRITADO_RESTORE_QA_PORT` to its debug port. Use `--live` for isolated QA files in a test account or `--paired` with explicit permission to add two visible QA tasks in connected workspaces.

The earlier passphrase preview passed the paired live OneDrive test on November 24, 2026. Its test files use a separate namespace.

Kritado 1.13.0 passed the Windows and Android credential-store round trip and both offline reconnect orders using the Graph fixture. A fresh Windows installation restored the two edited notes and matching completion timestamps from the fixture app folder. The Windows account picker offered the existing personal account. Android opened the browser and returned to the originating activity with a synthetic callback. The PKCE check verified the challenge and verifier and rejected unrelated state. These checks used the task-only preview.

Kritado 1.14.0 passed the full-workspace fixture on Windows and Android, including both offline task reconnect orders, same-entry journal edits, saved templates, linked files, interrupted upload and download, exact SHA-256 recovery of a 5 MiB attachment, local-only settings, deletions, and restoration on an empty third Windows installation.

The 1.14.0 Windows live QA wrote a synthetic journal and attachment to personal OneDrive under an isolated prefix and independently downloaded and authenticated both from Microsoft. The restored attachment matched byte for byte.

On November 24, 2026, both native clients authenticated to personal OneDrive and passed the full live test in an isolated QA namespace. Both reconnect orders preserved the Windows task note and Android completion. Concurrent journal body edits remained available in history, independent journal fields merged, and both native databases held a byte-identical 5 MiB attachment after interrupted upload and download. Task links, attachment references, templates, portable preferences and deletions converged. A separate live Windows recovery check restored a journal and file into an empty scratch workspace. The fixture also rejected a corrupted chunk before writing the file, and the Windows Settings screen required explicit approval before expanding an existing task-only connection.
