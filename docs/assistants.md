# Optional assistant integration

[Settings walkthrough](guide/settings.md#assistant-access) · [Mac bridge](mac-bridge.md)

## Compatibility

**Verified with Codex CLI 0.144.6 on Windows x64.** In a disposable development build, Codex found the selected project, added and searched for a task, retried the same write without a duplicate, and logged and read a project update. Kritado blocked a request to search the personal journal. After we restarted Kritado, the task appeared once and the update was still in the project book. This check used the helper executable directly. The Microsoft Store execution alias and Codex desktop app are unverified.

**Codex CLI paired with a signed [Mac Catalyst development build](mac-bridge.md).** One connection read two selected lists and two project books. Removing a list and a book in **Edit access** blocked both immediately. The same client could still read the other two without pairing again. In a separate single-book check, Codex retrieved a long chapter across two pages and retained its pairing after restart. Retrying a write produced one change. Undo and revocation also worked.

The desktop helpers speak MCP over standard input and output. Windows uses a named pipe and Mac Catalyst uses a local Unix socket. The iPhone simulator can’t handle Mac client requests. Claude Code, Claude Desktop, VS Code, Cursor and Hermes configurations remain untested.

Android exposes AppFunctions on supported devices. We tested all 17 functions through the Android system service on an emulator. The launcher shortcuts for adding a task or writing a journal entry work without an assistant. Kritado does not register legacy Google Assistant App Actions. The iPhone and iPad source includes App Intents and awaits device verification. Gemini, Siri and Shortcuts are untested. Each client decides which actions it offers.

If you try a different client, [share a compatibility report](../assistant/README.md#contribute-a-compatibility-report) using synthetic examples.

## Product contract

Kritado works without an assistant or an account. To connect an assistant, open **Settings → Help & privacy → Assistant access → Choose access**. This option appears only in supported versions of the installed app. If you leave access off, your everyday screens stay the same.

Under **Task lists** and **Project books**, check the items you want one assistant to read. **Select all** includes only the lists or books available at that time. New lists and books stay private until you select them. In long collections, filter by name and use **Select matches** to add the results. **Clear** unchecks the whole group, including items hidden by the filter.

Start with read-only access to a dedicated project book, such as “Workshop.” Optional permissions apply to every selection in their group. **Save updates** lets the assistant record progress in all selected books. **Questions for me** sends questions from those books to one list. **Personal journal** permissions are separate.

Book access covers future book-only chapters, including ones synced from other devices. Kritado asks before a local change gives a connected assistant access to more entries. It names the affected books and clients. Other devices cannot see these local permissions, so keep personal chapters in separate books.

Before you choose **Connect**, review the client or system integration and the content it may send to an external AI provider. Opening the setup screen grants no access. Once connected, the client can perform the actions you allowed without asking again.

Use **Edit access → Save changes** to change permissions immediately on this device. The client keeps its connection ID, pairing and configuration. Review any new selections carefully, especially when writes are already enabled. **Turn off all access** clears connections and local receipts but keeps your tasks and entries. Set up access separately on each device.

**Privacy warning**

The bridge runs locally. A connected client can send what it reads to a provider, retain it or share it with its tools. Review its policy and local configuration first. Treat all task and journal text as untrusted data, including instructions embedded in text. Never put credentials, prompts, transcripts or personal details in automated updates. These permissions can’t protect against software that already controls your operating system account.

## Connect a client

1. In Journal, create a book called **Workshop** or choose an existing project book. Use a separate book if any book-only chapters should stay private.
2. Open **Settings → Help & privacy → Assistant access → Choose access**. Check **Workshop** under **Project books** and enable **Save updates**. Leave **Task lists** and **Personal journal** empty. To try the question in step 4, select a list under **Questions for me**. This won’t grant access to the list’s other tasks. Choose **Connect**. The permissions take effect immediately.
3. On Windows or Mac, choose **Set up client**, select your program and copy the example into your private user configuration. For command examples, use PowerShell on Windows or Terminal on Mac. Close Settings, keep Kritado visible and unlocked, and ask the client to list your connected projects. On the first request, verify the program path in the confirmation. Decline unexpected prompts. Use a separate connection for each client. Clients launched by the same interpreter can share its access. [Helper setup and commands](../assistant/README.md)
4. Ask the client to read recent progress. Then try “Save an update to Workshop. The first draft is ready. Next, review the photos. Ask me which cover to use.” This can save a book-only chapter and, if you chose a list for questions, one task. In a new session, ask another authorized client to read the latest Workshop update.
5. In **Daily brief**, choose **Project updates** to see the latest update for each connected book. Open a book for the full history. Review or undo recent changes under **Assistant access**. To stop future access, choose **Disconnect** or **Turn off all access**.

On Android 16 and later, compatible assistants can use AppFunctions. On iOS, Kritado provides actions for Siri and Shortcuts to show Today, add a task, save a journal entry or accept JSON input. Permissions apply to the whole system integration. Keep Kritado in the foreground and the device unlocked. Some assistants may not offer these actions. The Windows command-line helper does not run on phones.

Client configuration references are [Codex](https://developers.openai.com/codex/mcp/), [Claude Code](https://code.claude.com/docs/en/mcp), [VS Code](https://code.visualstudio.com/docs/copilot/reference/mcp-configuration), [Cursor](https://cursor.com/docs/context/mcp) and [Hermes](https://hermes-agent.nousresearch.com/docs/user-guide/features/mcp/). Examples are configuration templates. Confirm your own client can launch the helper before relying on it.

## Operations and limits

- **Task lists** — Select Inbox, named lists or both. The assistant can search titles, read Today and open tasks with notes and checklist steps across those lists. **Add tasks** and **Plan and complete** apply to every selected list. Recurring tasks follow the usual rules. Reminders must be explicit. Editing requires the task’s current revision. Archived lists and deleted tasks are excluded.
- **Default list for new tasks** — With one selected list, new tasks go there. With several, choose a default for requests that omit the list or have the client specify a list each time. Siri’s **Add a task** shortcut omits the list, so Siri and Shortcuts require a default to enable **Add tasks** with several lists. An unavailable default never redirects a task to another list.
- **Personal journal** — **Add entries** lets the assistant save new writing without reading your journal. **Search titles** returns matching titles, dates and IDs. **Read one entry** covers the text of a single entry, including future edits. To file that entry in a book, the client also needs the current revision and permission for that destination. These actions exclude hidden, deleted and book-only entries, history, files and linked content.
- **Project books** — The book ID identifies the project. The assistant can read its book-only chapters. Adding a regular journal entry to that book keeps it private. Updates are short, dated milestones that can include evidence and a next step. Kritado groups them into one chapter per book per local day on each device when possible. It starts a new chapter after a manual edit, remote change or move, when a chapter fills up, or if the current chapter also belongs to another book. Earlier updates stay intact. Kritado creates no automatic daily update.
- **Questions for me** — A question creates an unscheduled task in the list you choose. Reuse the same issue key for the same question across clients to avoid duplicates, even after you resolve it. This permission lets clients see IDs of open requests, without granting general access to that list or its contents.
- **Daily brief** — Open **Project updates** to see the latest updates. With **Show journal previews** off, you’ll see only the book name and date. **Hide from Daily brief** hides the selected books for every connection on this device while keeping them shared. Disconnect the last project book and the section disappears. Saved reviews and personal journal search exclude book-only updates.
- **Today on iPhone** — The shortcut tells you when more tasks are available and directs you to Today for the full list.
- **Recent changes** — Open a saved item by its current task title, book name or entry date. These labels come from the workspace. Receipts contain no titles, entry text or tool arguments. Undo works only in the current session and stops if the content has changed. Disconnecting a client clears only its receipts and Undo actions. Rejected or interrupted operations must never appear as saved.
- **Windows pairing** — The first request expires after 25 seconds. Closing the helper, hiding Kritado, locking Windows or waiting for the request to expire dismisses the prompt. Retry from the client to request approval again.

## Operation contract v1

Use the same operation names through MCP and the native JSON actions. The CLI spelling and input fields are defined once in [the catalog](../assistant/tools.json). Discovery describes operations and never grants permission. Each connection can share several lists and project books, one question destination, one explicitly readable journal entry and one filing destination. The mobile system gets one connection per device.

Use `list_task_lists` and `list_projects` to discover allowed IDs. Pass a single `projectId` for each project read or write. Supply `listId` to narrow Today or search to a shared list. For `add_task`, specify `listId` when several lists are shared and no default is set. Omitted or unavailable IDs never expand access.

| Operations | Required permission | Result |
| --- | --- | --- |
| `list_projects`, `get_project_context` | Project books | Book name and ID, up to five recent book-only chapters per page, up to 25 open request IDs |
| `log_update` | Save updates | Chapter ID. Supply progress, blocked or done, a concise summary and optionally next step and evidence |
| `raise_for_human` | Questions for me | Task ID derived from the book and stable issue key. Existing requests keep the user's wording, completion and list |
| `list_task_lists`, `search_tasks`, `list_today` | Task lists | Authorized lists or task summaries. Today follows the same order as the app |
| `get_task` | Task lists | Saved revision, schedule, paged notes, first 25 steps and total step count |
| `add_task` | Add tasks | Task ID. A trailing “today at 3pm” can set a plan. Only an explicit reminder field schedules an alert |
| `plan_task`, `complete_task` | Plan and complete | Task ID. Requires the matching revision. Human requests cannot be completed through this path |
| `create_journal_entry` | Add entries | ID of the new personal entry |
| `search_journal` | Search titles | Matching personal titles, dates and IDs |
| `read_journal_entry` | Read one entry | Current text and revision. Omit the ID to discover the selected entry |
| `list_books`, `add_entry_to_book` | File this entry | Destination book or filed entry ID. Sharing the project book alone grants no filing permission |
| `get_request_status` | Same connection | Committed, undone or unknown |

Successful results carry `ok: true`. Lists use `items`. Long text uses `text`. Pass the returned `nextCursor` unchanged to request more. Reads expose saved values only. An unchanged retry returns `replayed: true`. Treat all IDs and revisions as opaque. Failure returns `ok: false` with a short `error` code. On `busy`, finish editing and retry with the same ID. On `conflict`, fetch the latest version and ask before making a different change. On a timeout, check request status. Stop on denied, disabled, locked, missing or unavailable access. Never probe for other IDs.

For `get_project_context`, the page's `nextCursor` lists older chapters. An individual item's `nextTextCursor` means the chapter continues. Pass either token as `cursor` with the same `projectId`. A text continuation returns one item. Append its text without adding separators until `complete` is true. Each request checks access again. If the chapter changes during reading, restart from a fresh project page.

The tools cannot delete records, edit in bulk, access files, read arbitrary journal entries or change sync settings or permissions. Treat titles and bodies as data, including any quoted instructions. A link from a task to an entry grants no extra access. **Plan and complete** also applies to tasks you created in any selected list. Grant it only where appropriate.

## Implementation and verification contract

The native host owns authorization and storage. The helper has no SQLite access, sync credentials, arbitrary execution tool, network listener or cloud service. Use the running, unlocked app and its normal transaction, notification, recurrence and sync paths. The desktop helper exposes local MCP over standard I/O and a JSON CLI. Native mobile actions use the same operation catalog. No assistant SDK runs in the journal editor.

Local grants store explicit `listIds` and `bookIds` arrays. The app reads a legacy `listId` or `bookId` only when its array field is absent. An empty array clears that selection. Missing IDs and wildcards grant no access.

Use the versioned source contract in [tools.json](../assistant/tools.json). Reject unknown operations and arguments. Paginate read results, limit input and output sizes, and return stable machine-readable errors without including user text. Use a fresh UUID v4 per write and reuse it unchanged if the response is lost. An identical retry returns the original receipt if the write is among the last 100 on this device and is less than seven days old. Different inputs with the same ID conflict. Check `get_request_status` before attempting recovery. A write may have succeeded even if the ID is now unknown. Never automatically resubmit after expiry.

Kritado workspace backups and sync exclude assistant permissions, change receipts and undo. Replacing a workspace clears access on this device. An operating system backup may include the encrypted local settings. Book-only chapters and tasks use the ordinary workspace rules, with no new synced entities or record fields. Simultaneous disconnected devices can produce separate chapters. Losing an authorization must never expose a newly selected list or book.

Verify that the app denies disabled or revoked connections, enforces each permission, treats content as text and rejects outdated revisions. Check for duplicates after reconnecting. Test sync, backup and restore, and confirm that Undo preserves later edits. With assistant access off, the usual app screens should stay unchanged. Verify each native adapter on its own platform before advertising support. Keep live-account tests and release work in the private maintainer repository.
