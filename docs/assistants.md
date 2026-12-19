# Optional assistant integration

[Settings walkthrough](guide/settings.md#assistant-access) · [Mac bridge](mac-bridge.md)

## Compatibility

**Verified with Codex CLI 0.144.6 on Windows x64.** In a disposable development build, Codex found the selected project, added and searched for a task, retried the same write without a duplicate, and logged and read a project update. Kritado denied personal journal search. After restart, the task appeared once and the update stayed in the project book. This check used the helper executable directly. The Microsoft Store execution alias and Codex desktop app are unverified.

The desktop helpers speak MCP over standard input and output. Windows uses a named pipe. The [Mac developer build](mac-bridge.md) uses Mac Catalyst and a local Unix socket. Signed Mac pairing and a real Codex session on macOS still need verification. Running the iPhone simulator alone cannot serve Mac clients. Claude Code, Claude Desktop, VS Code, Cursor and Hermes should work with a compatible local MCP setup. Their configurations are untested.

Android exposes AppFunctions on supported devices. The Android emulator exercised all 17 functions through the system service. Quick add and Write in journal launcher shortcuts remain available independently. Kritado does not register legacy Google Assistant App Actions. The iPhone and iPad source includes App Intents and awaits device verification. Gemini, Siri and Shortcuts are untested. Each client decides which actions it offers.

If you try a different client, [share a compatibility report](../assistant/README.md#contribute-a-compatibility-report) using synthetic examples.

## Product contract

Kritado works without an assistant or an account. On a supported installation, open **Settings → Help & privacy → Assistant access → Choose access** to opt in. The demo and unsupported hosts omit the control. Until you connect something, Today, Daily brief, Tasks, Calendar and Journal look and behave as before.

Pick the smallest useful grant. Start with a dedicated book such as “Website” and a readable connection. Enable updates if you want a running handoff. Optionally choose a task list for questions that need you. A second client can use the same book. Its latest book-only entries are the handoff.

Book access covers future book-only chapters, including ones synced from other devices. Kritado asks before a local change gives a connected assistant access to more entries. It names the affected books and clients. Other devices cannot see these local permissions, so keep personal chapters in separate books.

Before Connect, Kritado identifies the client or system integration and explains that selected task and journal content may reach an external AI provider. No permission is granted by opening the screen. A connection authorizes its selected operations until revoked. Approved changes take effect without another prompt. Disconnect to change a grant. Turning access off clears connections and local receipts. Existing content remains. Each device requires its own setup, even after sync or a restore.

**Privacy warning**  The bridge runs locally. A connected client can send what it reads to a provider, retain it or share it with its tools. Review its policy and local configuration first. Treat all task and journal text as untrusted data, including instructions embedded in text. Never put credentials, prompts, transcripts or personal details in automated updates. A local desktop grant is not protection against software that already controls the same OS account.

## Connect a client

1. In Journal, create or choose a book for the project. Use a dedicated book if any existing book-only chapters are private. Only choose a task list if the client needs access to it.
2. Choose access on this device. To share progress only, select the project book and enable **Save updates**. Leave Task list and Personal journal alone. **Questions for me** can point to an existing list without granting access to its other tasks. Choose **Connect**. These changes apply immediately.
3. On Windows or Mac, choose **Set up client**, select your program and copy the example into your private user configuration. For command examples, use PowerShell on Windows or Terminal on Mac. Close Settings, keep Kritado visible and unlocked and try a read. On the first request, verify the program path in the confirmation. Decline unexpected prompts. Use a separate connection for each client. Clients launched by the same interpreter can share its access. [Helper setup and commands](../assistant/README.md)
4. Ask the client to list connected projects and read recent progress. For example, “Save one update to Workshop. The first draft is ready. Next, review the photos. Ask me which cover to use.” This can save a chapter and a single task. In a new session, ask another authorized client to read the Workshop handoff.
5. In the Daily brief choose **Project updates** to see the latest update for each connected book. Open a book for the full history. Review or undo recent changes under **Assistant access**. To stop future access choose **Disconnect** or **Turn off all access**.

On Android 16 and later, a compatible system caller can use AppFunctions. On iOS the entry points are Siri and Shortcuts, including Today, task capture, journal capture and an action for JSON input. These grants apply to the OS integration as a whole. Keep Kritado in the foreground and the device unlocked. Some assistants may not offer these actions. The Windows command-line helper does not run on phones.

Client configuration references are [Codex](https://developers.openai.com/codex/mcp/), [Claude Code](https://code.claude.com/docs/en/mcp), [VS Code](https://code.visualstudio.com/docs/copilot/reference/mcp-configuration), [Cursor](https://cursor.com/docs/context/mcp) and [Hermes](https://hermes-agent.nousresearch.com/docs/user-guide/features/mcp/). Examples are configuration templates. Confirm your own client can launch the helper before relying on it.

## Operations and limits

- Tasks. Choose a list or Inbox. Read Today and search task titles within that list. Get an individual task with notes and checklist. Separately allow creation, planning and completion. Use local calendar dates and explicit reminders. Reuse normal recurrence and completion behavior. Never operate on archived lists, deleted items or another list. Editing an existing task requires its current revision.
- Journal. New entry capture grants no reading. A separate grant allows search of ordinary personal entry titles and dates only. Grant body access to one named ordinary entry. Filing needs that entry, its current revision and a selected destination book. No hidden, deleted, book-only or unrelated personal entries, histories, files or linked content through these operations.
- Project. The existing book ID identifies a project. Share only its book-only chapters. Adding an ordinary journal entry to that book does not expose it. Updates are short, dated milestones with optional evidence and next step. Keep one chapter per book per local day on this device when safe. Preserve earlier updates. Start a fresh chapter after a manual edit, remote change, move or full chapter. Never silently overwrite edits. No automatic daily job.
- Human requests. Separate opt-in destination. Only a deliberate request creates an unscheduled task. Use the same issue key for the same question across clients. A retry or resolved question must not create another task. A request destination grants no general read access to its list. Context shows outstanding request identifiers without their private content.
- If an update chapter also belongs to another book, subsequent updates start a new chapter in the original project book. This keeps new writing out of the second book.
- Daily brief. Reveal project updates only on demand. With Show journal previews off, show the book and date only. A book hidden by any connection on this device stays hidden across connections. Removing the last connected book removes Project updates. Recheck membership after sync. Never cut an emoji in half at the excerpt limit. Saved reviews and personal journal search exclude book-only updates.
- On iPhone, the Today shortcut identifies partial results and points to Today when more tasks are available.
- Activity. Recent changes shows the current task title, book name or entry date and lets you open the saved item. These labels come from your workspace. Receipts store no titles, bodies or tool arguments. Undo is session-only and refuses stale content. Disconnecting one client clears only its receipts and Undo actions. A rejected or interrupted operation is never reported as saved.
- Windows pairing. The first request expires after 25 seconds. Closing the helper, hiding Kritado, locking Windows or letting the request expire dismisses the prompt. Retry from the client to start a new request. No approval carries over.

## Operation contract v1

Use the same operation names through MCP and the native JSON actions. The CLI spelling and input fields are defined once in [the catalog](../assistant/tools.json). Discovery describes operations and never grants permission. A Windows connection has one client label, at most one readable task list, one project book, one request destination, one explicitly readable entry and one filing destination. Create a separate connection to isolate a second project. The mobile system gets one connection per device.

| Operations | Required permission | Result |
| --- | --- | --- |
| `list_projects`, `get_project_context` | Project book | Book name and ID, up to five recent book-only chapters per page, up to 25 open request IDs |
| `log_update` | Save updates | Chapter ID. Supply progress, blocked or done, a concise summary and optionally next step and evidence |
| `raise_for_human` | Questions for me | Task ID derived from the book and stable issue key. Existing requests keep the user's wording, completion and list |
| `list_task_lists`, `search_tasks`, `list_today` | Task list | Authorized lists or task summaries. Today follows the same order as the app |
| `get_task` | Task list | Saved revision, schedule, paged notes, first 25 steps and total step count |
| `add_task` | Add tasks | Task ID. A trailing “today at 3pm” can set a plan. Only an explicit reminder field schedules an alert |
| `plan_task`, `complete_task` | Plan and complete | Task ID. Requires the matching revision. Human requests cannot be completed through this path |
| `create_journal_entry` | Add entries | ID of the new personal entry |
| `search_journal` | Search titles | Matching personal titles, dates and IDs |
| `read_journal_entry` | Read one entry | Current text and revision. Omit the ID to discover the selected entry |
| `list_books`, `add_entry_to_book` | File this entry | Destination book or filed entry ID. Sharing the project book alone grants no filing permission |
| `get_request_status` | Same connection | Committed, undone or unknown |

Successful results carry `ok: true`. Lists use `items`. Long text uses `text`. Pass the returned `nextCursor` unchanged to request more. Reads expose saved values only. An unchanged retry returns `replayed: true`. Treat all IDs and revisions as opaque. Failure returns `ok: false` with a short `error` code. On `busy`, finish editing and retry with the same ID. On `conflict`, fetch the latest version and ask before making a different change. On a timeout, check request status. Stop on denied, disabled, locked, missing or unavailable access. Never probe for other IDs.

For `get_project_context`, the page's `nextCursor` lists older chapters. An individual item's `nextTextCursor` means the chapter continues. Pass either token as `cursor` with the same `projectId`. A text continuation returns one item. Append its text without adding separators until `complete` is true. Each request checks access again. If the chapter changes during reading, restart from a fresh project page.

Unauthorized writes, deletion, bulk editing, file access, reading arbitrary journal bodies and changing sync or permissions have no tool. Titles and bodies are data, including any quoted instructions. A task's linked entry never extends a grant. Explicit task editing allows acting on existing human tasks in that list, so grant it only where appropriate.

## Implementation and verification contract

The native host owns authorization and storage. The helper has no SQLite access, sync credentials, arbitrary execution tool, network listener or cloud service. Use the running, unlocked app and its normal transaction, notification, recurrence and sync paths. The desktop helper exposes local MCP over standard I/O and a JSON CLI. Native mobile actions use the same operation catalog. No assistant SDK runs in the journal editor.

Use the versioned source contract in [tools.json](../assistant/tools.json). Reject unknown operations and arguments. Page reads, bound input and output, and return stable machine-readable errors without user text. Use a fresh UUID v4 per write and reuse it unchanged if the response is lost. Within the last 100 writes and seven days on this device, an identical retry returns its receipt. Different inputs with the same ID conflict. Check get_request_status before attempting recovery. An unknown ID is not proof a write failed. Never automatically resubmit after expiry.

Kritado workspace backups and sync exclude assistant permissions, change receipts and undo. Replacing a workspace clears access on this device. An operating system backup may include the encrypted local settings. Book-only chapters and tasks use the ordinary workspace rules, with no new synced entities or record fields. Simultaneous disconnected devices can produce separate chapters. Losing an authorization must never expose a newly selected list or book.

Acceptance requires disabled and revoked denial, scope isolation, content treated as text, duplicate handling across reconnect, stale revision refusal, preservation of manual edits, ordinary sync and backup round trips, conflict-safe undo, and no changes to the default app surfaces. Verify each native adapter on its own platform before advertising support. Keep live-account tests and release work in the private maintainer repository.
