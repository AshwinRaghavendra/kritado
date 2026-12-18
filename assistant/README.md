# Kritado desktop helpers

The running Kritado app owns the workspace. The helper carries one request at a time over a Windows named pipe or Mac Unix socket. It has no workspace database connection or listening network socket. Both builds share terminal commands and an MCP server over standard input and output.

**Before connecting a client**, read [Assistant access](../docs/assistants.md). Content passed to a client can leave the computer. A grant applies to the program that starts the helper. Tools launched through the same shell or runtime can share that identity. Connect only trusted programs and grant the smallest scope you need.

## Mac development

Follow [Codex on Mac](../docs/mac-bridge.md) to build the Catalyst app and its embedded helper. The Mac build needs native verification. The helper must stay in its signed bundle. Keep the app open during use.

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

Use a new test profile and fictional data. Grant one task list and a dedicated project book. Leave personal journal access off. Try a task search, one write, a retry with the same request ID, a project update and a personal journal search. Verify the task appears once, the update stays in the book, and journal search is denied. Disconnect and check that another read is refused.

Report the client and OS versions, Kritado commit, steps and results in a [GitHub issue](https://github.com/AshwinRaghavendra/kritado/issues/new). Omit logs, client configuration, identifiers and personal content. Report unexpected access [privately](../SECURITY.md).

## Using the helper

Create a connection in the open, unlocked desktop app. Use the executable and connection ID from its settings. For MCP, launch the executable directly with the arguments `mcp`, `--connection`, and the ID as separate strings. Tool discovery reads only the embedded [catalog](tools.json). The first tool call triggers an in-app check of the calling program. If you do not recognize that program, decline and disconnect it. Never add a password, pairing key or provider token to client configuration.

The examples below use PowerShell. Replace the executable path and connection ID with the ones for your own test profile. The first operation reads tasks. The last one creates a task if the connection permits it.

```powershell
$helper = '.\dist\Kritado-Windows-test\assistant\Kritado.Assistant.exe'
$id = '<connection UUID>'
& $helper tasks today --connection $id --json
$request = [guid]::NewGuid().ToString('D')
@{requestId=$request; title='Check the draft'} | ConvertTo-Json -Compress | & $helper tasks add --connection $id --stdin --json
```

- Run `--help` for commands and fields. A field such as `listId` accepts `--list-id` or `--listId`. The CLI prints JSON. `--json` keeps it on one line. A nonzero exit indicates a failure.
- Send private or multiline content through `--stdin` as one UTF-8 JSON object and close stdin. Avoid placing sensitive text on a command line or typing it into shell history.
- The CLI can generate a write ID automatically. For reliable retries, create and retain a lowercase UUID v4 **before** invoking a write. MCP callers always supply it. If the connection drops, use `requests status <requestId>` on that same connection. Reuse an ID only with exactly the same operation and arguments. An unknown or expired receipt does not prove the write failed.
- Inputs follow the catalog. The request limit is 64 KiB. The raw MCP line limit is 128 KiB including protocol overhead. Replies from the app are limited to 256 KiB. Use cursors to read more data.
- If access is disabled, the workspace is locked or another request is active, wait for the user to resolve that condition. On Windows a previously paired, enabled helper can ask the app to open. On Mac you open the app yourself. Neither helper uses an alternate database or network endpoint.
