# Kritado desktop helpers

The running Kritado app owns the workspace. The helper carries one request at a time over a Windows named pipe or Mac Unix socket. It has no workspace database connection or listening network socket. Both builds share terminal commands and an MCP server over standard input and output.

**Before connecting a client**, read [Assistant access](../docs/assistants.md). Content passed to a client can leave the computer. A grant applies to the program that starts the helper. Tools launched through the same shell or runtime can share that identity. Connect only trusted programs and grant the smallest scope you need.

## Mac development

Follow [Codex on Mac](../docs/mac-bridge.md) to build the Catalyst app and its embedded helper and repeat the signed development checks. The helper must stay in its signed bundle. Keep the app open during use.

## Windows development check

Use Windows x64, the .NET 10 SDK, Node.js and the [Windows app prerequisites](../README.md). These commands run from the repository root.

```sh
node scripts/build.mjs windows --test --assistant
node assistant/verify.mjs
node scripts/check-windows-workspace.mjs --assistant
```

The test executable is `dist/Kritado-Windows-test/assistant/Kritado.Assistant.exe`. Keep the accompanying files together. For a custom output directory, pass the path to this executable as the last argument to `verify.mjs`. It checks CLI and protocol handling with a fresh disabled profile. The native workspace test uses a temporary host and an in-memory store.

When testing manually, give both test processes the same absolute `KRITADO_TEST_PROFILE` path to a new disposable directory. Never point a test build at your daily workspace. Ordinary builds ignore this variable and require a matching Windows package identity.

### Codex CLI on Windows

In the test app choose **Settings → Help & privacy → Assistant access**, connect a disposable list, then choose **Set up client → Codex**. Use the generated server block in a temporary [Codex MCP configuration](https://developers.openai.com/codex/mcp/). For development builds only, forward the test profile to the server by adding `env_vars = ["KRITADO_TEST_PROFILE"]` to that block and starting Codex with the same environment variable as Kritado.

Keep the app open and close Settings. Ask Codex to list shared projects or search the shared list, then check the program path in Kritado’s first connection prompt. Codex may ask separately before each write. In noninteractive sessions it can cancel a write before Kritado receives it. Confirm the client’s approval outcome before retrying, and use the same request ID if the write might have reached Kritado.

### Contribute a compatibility report

Use a new test profile and fictional data. Grant two task lists and two dedicated project books. Leave personal journal access off. Check that task search covers both lists and that choosing one list limits the results. Create a new list and book and verify neither appears until you grant access. Try a write with a specific list ID, retry the same request ID, then save a project update. Verify the task appears once, the update stays in the selected book, and personal journal search is denied. Revoke one list and book, then disconnect and check that further reads are refused.

Report the client and OS versions, Kritado commit, steps and results in a [GitHub issue](https://github.com/AshwinRaghavendra/kritado/issues/new). Omit logs, client configuration, identifiers and personal content. Report unexpected access [privately](../SECURITY.md).

## Using the helper

Create a connection in the open, unlocked desktop app. Use the executable and connection ID from its settings. For MCP, launch the executable directly with the arguments `mcp`, `--connection`, and the ID as separate strings. Tool discovery reads only the embedded [catalog](tools.json). The first tool call triggers an in-app check of the calling program. If you do not recognize that program, decline and disconnect it. Never add a password, pairing key or provider token to client configuration.

Use `lists list` to find the IDs of the selected task lists. Both `tasks today` and `tasks search` cover all shared lists unless you pass `--list-id`. Results include the list ID, so duplicate titles are safe to distinguish. Inbox uses the ID `inbox`. Task access applies equally to every selected list. A task moved outside those lists becomes inaccessible.

For `tasks add`, choose an explicit destination when several lists are shared. Omit the list ID only if exactly one list is selected or the user has chosen a default. An unavailable destination stops the write. Use `projects list` for book IDs. Each project request and chapter continuation must specify the intended book. All selected books use the same update permission and the same optional task list for questions. Personal journal access remains separate.

The examples below use PowerShell. Replace the executable path, connection ID and list ID with values from your test profile. The last command creates one task if the connection permits it.

```powershell
$helper = '.\dist\Kritado-Windows-test\assistant\Kritado.Assistant.exe'
$id = '<connection UUID>'
& $helper lists list --connection $id --json
$list = '<selected list ID>'
& $helper tasks today --connection $id --list-id $list --json
$request = [guid]::NewGuid().ToString('D')
@{requestId=$request; title='Check the draft'; listId=$list} | ConvertTo-Json -Compress | & $helper tasks add --connection $id --stdin --json
```

- Run `--help` for commands and fields. A field such as `listId` accepts `--list-id` or `--listId`. The CLI prints JSON. `--json` keeps it on one line. A nonzero exit indicates a failure.
- Send private or multiline content through `--stdin` as one UTF-8 JSON object and close stdin. Avoid placing sensitive text on a command line or typing it into shell history.
- The CLI can generate a write ID automatically. For reliable retries, create and retain a lowercase UUID v4 **before** invoking a write. MCP callers always supply it. If the connection drops, use `requests status <requestId>` on that same connection. Reuse an ID only with exactly the same operation and arguments. An unknown or expired receipt does not prove the write failed.
- Inputs follow the catalog. The request limit is 64 KiB. The raw MCP line limit is 128 KiB including protocol overhead. Replies from the app are limited to 256 KiB. Use cursors to read more data.
- If access is disabled, the workspace is locked or another request is active, wait for the user to resolve that condition. On Windows a previously paired, enabled helper can ask the app to open. On Mac you open the app yourself. Neither helper uses an alternate database or network endpoint.
