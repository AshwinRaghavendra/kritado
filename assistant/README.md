# Kritado Windows helper

The Windows app owns the workspace. This helper carries one request at a time to that app over a local Windows named pipe. It has no workspace database connection or listening network socket. The same executable runs the terminal commands and an MCP server over standard input and output.

**Before connecting a client**, read [Assistant access](../docs/assistants.md). Content passed to a client can leave the computer. A grant applies to the program that starts the helper. Tools launched through the same shell or runtime can share that identity. Connect only trusted programs and grant the smallest scope you need.

## Development check

Use Windows x64, the .NET 10 SDK, Node.js and the [Windows app prerequisites](../README.md). These commands run from the repository root.

```sh
node scripts/build.mjs windows --test --assistant
node assistant/verify.mjs
node scripts/check-windows-workspace.mjs --assistant
```

The test executable is `dist/Kritado-Windows-test/assistant/Kritado.Assistant.exe`. Keep the accompanying files together. For a custom output directory, pass the path to this executable as the last argument to `verify.mjs`. It checks CLI and protocol handling with a fresh disabled profile. The native workspace test uses a temporary host and an in-memory store.

When testing manually, give both test processes the same absolute `KRITADO_TEST_PROFILE` path to a new disposable directory. Never point a test build at your daily workspace. Ordinary builds ignore this variable and require a matching Windows package identity.

## Using the helper

Create a connection in the open, unlocked Windows app. Use the executable and connection ID from its settings. For MCP, launch the executable directly with the arguments `mcp`, `--connection`, and the ID as separate strings. Tool discovery reads only the embedded [catalog](tools.json). The first tool call triggers an in-app check of the calling program. If you do not recognize that program, decline and disconnect it. Never add a password, pairing key or provider token to client configuration.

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
- If access is disabled, the workspace is locked or another request is active, wait for the user to resolve that condition. Only a previously paired, enabled helper can ask the app to open. The helper never uses an alternate database or network endpoint.
