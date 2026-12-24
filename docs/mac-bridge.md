# Codex on Mac

[Assistant permissions](guide/settings.md#assistant-access) · [Compatibility and limits](assistants.md)

## Contract

Use a signed Mac Catalyst build of Kritado and its separately signed local helper. Codex launches the helper over standard input and output. The Mac app owns the workspace, performs each operation and records writes. The iOS simulator, an iPad app running on a Mac and an iPhone cannot handle these requests. There is no network listener, automatic cloud login or second database.

- Access is off by default. Only desktop connections you set up in **Settings → Help & privacy → Assistant access** can start the local listener. Tool discovery doesn’t launch the app. You can still use Kritado locally if the bridge is missing or unavailable.
- Each connection has its own UUID and permissions. Knowing the UUID alone grants no access. Confirm the program’s path in Kritado on the first request. Kritado must reject attempts to use a different executable on that connection. Several clients launched by the same interpreter can share that identity. Keep a separate connection for each client.
- Keep Kritado visible and unlocked. A disabled connection must never reopen the app. Reject requests if the app is busy or the request is canceled, stale, unpaired or unauthorized. Turning off access or replacing the workspace revokes permissions. To reconnect, grant access again.
- The signed app and helper share a dedicated App Group for one local Unix socket. They store a random key in a separate Keychain access group. The helper has no workspace, widget, cloud or share-container access. The key never appears in the config, terminal arguments, logs, sync or backups. Apple device permissions and the login account are part of the trust boundary. Only use trusted clients and local executables.
- The helper uses the same 17 tools, validation, write IDs, pagination and structured results as the Windows MCP and CLI helper. Kritado handles permissions, writes, receipts, Undo and Daily brief through the same code it uses for other assistant requests. A client can forward data to an external model. Start with a dedicated book and read access only.
- On a signed Catalyst development build, Codex CLI read two selected task lists and two project books on one connection. Removing one of each denied subsequent requests immediately, with no client setup changes. A separate single-book check covered a two-page chapter, restart, a write and identical retry, Undo and revocation.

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
4. Inspect the first request in Kritado. Approve the request only if the path matches the program you just launched. A changed path requires disconnecting and pairing again. Give the terminal CLI a separate grant if testing it directly.
5. To change what that same program can access, choose **Edit access**, adjust **Task lists** and **Project books**, then choose **Save changes**. Permissions apply immediately on this Mac. Keep the existing connection ID and server configuration.

**Privacy**

Kritado checks the executable path. Its approval applies across terminal sessions. Replacing a program at the same path can retain its access. Trust the local account and the software running there. Granting writes allows the selected operations without a prompt for every change. A connected client may send content to its provider.

## Native acceptance checks

- Test pairing with a standard home folder, then repeat with a long account name or one containing multibyte characters. The dedicated App Group socket uses the one-character filename `k`. Its absolute path must fit 103 UTF-8 bytes. A longer path must produce a distinct path-length message before a grant is saved. Use a shorter home path for development. Existing grants must still be removable when the helper cannot start.
- Decline the first prompt. No content should appear. Retry, approve and verify that only Workshop is visible. A task search and personal journal search must be denied. Try the same connection ID from another executable and expect rejection.
- Edit the same connection to add two disposable task lists and another project book. Confirm that the existing client sees only the selected items. Choose a default list, allow task creation and enable updates. Add a task without a list, retry with the identical UUID and inputs and verify one task in the default list. Log a project update. Check the book, Daily brief, personal timeline and **Recent changes → Undo**. Remove the extra book and confirm the client loses access.
- Close and reopen Kritado. Confirm that the paired client still works. Verify that Kritado denies requests when the window is hidden, the Mac is locked, the app is closed or all access is off. Check that a pending prompt closes if you quit the client or let the request time out. Verify there is no late write. For a lost reply, check the request ID before retrying.
- In the disposable workspace, restore a test backup and confirm the old connection no longer works. Remove the temporary MCP block. Verify the iPhone simulator still builds independently without the Mac helper.

## Implementation checks

The host and helper use a single request per socket. A fresh challenge authenticates the host before the helper sends content. A derived key protects the request and response with AES-GCM and distinct direction labels. The app checks the grant, path binding and active ticket before using the [shared tools](../assistant/tools.json). Closing the connection cancels pending approval. A write already committed can be recovered by its receipt.

Run `node --test scripts/verify-mac-host.mjs` to check the Xcode target split. Run `dotnet run --project assistant/mac/tests/MacWireTests.csproj --configuration Release` for the synthetic peer tests. Both checks can run without signing. Only a signed Mac run tests the actual Keychain, app sandbox, socket path, approval prompt and Codex together.
