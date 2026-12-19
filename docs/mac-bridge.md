# Codex on Mac

[Assistant permissions](guide/settings.md#assistant-access) · [Compatibility and limits](assistants.md)

## Contract

Use a signed Mac Catalyst build of Kritado and its separately signed local helper. Codex launches the helper over standard input and output. The Mac app owns the workspace, performs each operation and records writes. A Mac running only the iOS simulator, an iPad app or an iPhone cannot serve these requests. There is no network listener, automatic cloud login or second database.

- Access starts off. Only explicit desktop connections in **Settings → Help & privacy → Assistant access** can start the local listener. Tool discovery does not start the app. A missing or unusable bridge must leave ordinary local use working.
- Each connection has its own UUID and permissions. A UUID alone grants nothing. The first request requires confirmation of the actual program path in Kritado. Reject another executable on the same connection. Several clients launched by the same interpreter can share that identity. Keep a separate connection for each client.
- Require a visible, unlocked Kritado window. Never reopen the app from a disabled connection. Refuse busy, cancelled, stale, unpaired and unauthorized requests. Disable and workspace replacement invalidate access. Re-enabling requires fresh consent.
- The signed peers share a dedicated App Group for one local Unix socket and a separate Keychain access group for a random key. The helper has no workspace, widget, cloud or share-container access. The key never appears in the config, terminal arguments, logs, sync or backups. Apple device permissions and the login account are part of the trust boundary. Only use trusted clients and local executables.
- The helper reuses the desktop MCP and CLI code, the same 17 tools, validation, write IDs, pagination and structured results. The app reuses its ordinary ticket, permission, commit, receipt, undo and Daily brief paths. A client can forward data to an external model. Start with a dedicated book and read access only.
- This developer path requires native Mac validation. Windows and Android do not require any new permissions or a Mac installation.

## Build on a Mac

Use macOS 14 or later, Xcode with the Mac Catalyst SDK, the repository's Node prerequisites and the .NET 10 SDK. Use the same SDK patch as the locked helper dependencies if restore reports a version mismatch. Run from the repository root. Choose a separate macOS test account and synthetic data. Leave cloud sync disconnected.

1. Build without signing to check compilation and embedding. This build cannot pair.

   ```sh
   npm run build:mac -- --unsigned
   ```

2. For a usable development build, configure the same development team for **Kritado** and **KritadoBridge** in Xcode or set `KRITADO_MAC_TEAM` to the team ID. Both targets need their own provisioning profiles and matching bridge [App Group](https://developer.apple.com/documentation/BundleResources/Entitlements/com.apple.security.application-groups) and [data protection Keychain](https://developer.apple.com/documentation/technotes/tn3137-on-mac-keychains) access. The host keeps its own keychain group first. The helper has only the bridge groups. Forks must substitute their own identifiers consistently in the project, entitlements, scripts and Swift code.
3. Build the signed app and open the exact product path. The build checks the embedded helper, signatures and group membership and runs the helper's help command. The script targets the current Node architecture. Pass `--arch arm64` or `--arch x86_64` after `--` to override it.

   ```sh
   npm run build:mac
   open .build/mac/Build/Products/Debug-maccatalyst/Kritado.app
   ```

The script prepares the shared interface and builds the self-contained .NET helper and its Swift library first. Keep the nested `Contents/Helpers/KritadoBridge.app` intact. It uses its own signing identity and a JIT entitlement for .NET. This is a development build. Store distribution has not been validated.

## Pair Codex

1. Create a test book called **Workshop**. In **Settings → Help & privacy → Assistant access → Choose access**, name the connection **Codex** and select only Workshop. Keep updates and personal journal access off. Choose **Connect → Set up client → Codex**.
2. Copy the generated server block into your private [Codex MCP configuration](https://developers.openai.com/codex/mcp/) at `~/.codex/config.toml`. Preserve existing servers. The block contains an absolute executable path and a connection ID. Do not commit it. Moving the app requires updating the path.
3. Close Settings and leave Kritado visible. Run `codex mcp list` and start a fresh Codex session. Ask “Use Kritado to list my connected projects. Make no changes.” Discovery alone cannot confirm pairing.
4. Inspect the first request in Kritado. Only approve the expected program you just launched. A changed path requires disconnecting and pairing again. Give the terminal CLI a separate grant if testing it directly.

**Privacy**  The program binding checks the executable path, not the identity of a particular terminal session. Replacing a program at the same path can retain its access. Trust the local account and the software running there. Granting writes allows the selected operations without a prompt for every change. A connected client may send content to its provider.

## Native acceptance checks

- Pair from a standard home folder and from a longer or multibyte account name. The dedicated App Group socket uses the one-character filename `k`. Its absolute path must fit 103 UTF-8 bytes. A longer path must produce a distinct path-length message before a grant is saved. Use a shorter home path for development. Existing grants must still be removable when the helper cannot start.
- Decline the first prompt. No content should appear. Retry, approve and verify that only Workshop is visible. A task search and personal journal search must be denied. Try the same connection ID from another executable and expect rejection.
- Disconnect. Create a new connection with a disposable task list, permission to add tasks and permission to save updates to Workshop. Replace the old config block. Add a task, retry with the identical UUID and inputs and verify one task. Log a project update. Check the book, Daily brief, personal timeline and **Recent changes → Undo**.
- Close and reopen Kritado. Confirm that the paired client still works. Verify rejection with the window hidden, the Mac locked, the app quit and after turning off all access. Cancel an outstanding prompt by terminating the client or waiting for timeout. Verify there is no late write. For a lost reply, check the request ID before retrying.
- In the disposable workspace, restore a test backup and confirm the old connection no longer works. Remove the temporary MCP block. Verify the iPhone simulator still builds independently without the Mac helper.

## Implementation checks

The host and helper use a single request per socket. A fresh challenge authenticates the host before the helper sends content. A derived key protects the request and response with AES-GCM and distinct direction labels. The app checks the grant, path binding and active ticket before using the [shared tools](../assistant/tools.json). Closing the connection cancels pending approval. A write already committed can be recovered by its receipt.

Run `node --test scripts/verify-mac-host.mjs` to check the Xcode target split. Run `dotnet run --project assistant/mac/tests/MacWireTests.csproj --configuration Release` for the synthetic peer tests. Both checks can run without signing. Only a signed Mac run tests the actual Keychain, app sandbox, socket path, approval prompt and Codex together.
