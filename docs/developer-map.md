# Where to change Kritado

Kritado ships one task and journal interface inside three native hosts. A wording, layout or scheduling change usually starts in `app/`. A feature that opens a system picker, receives a shared file, schedules a reminder or saves to SQLite crosses into a platform host. The [source build guide](build-your-own-app.md) walks through a first edit and the [contribution guide](../CONTRIBUTING.md) explains how to propose one.

## Trace a saved edit

Suppose you add a note to an existing task and select **Save changes**.

1. The task editor collects the changed fields. Draft recovery and the saved task have distinct lifecycles. [Editor actions](../app/app.js) · [Draft handling](../app/drafts.js)
2. The workspace prepares the records and calls the native `commit` operation. It updates the in-memory records after the native write succeeds. [Workspace operations](../app/workspace.js) · [Platform bridge](../app/native.js)
3. The installed host persists to its device's workspace. To verify a storage change, quit and reopen the native app with a synthetic task. The browser trial substitutes an in-memory implementation and resets on refresh. [Windows store](../windows/Store.cs) · [Android store](../android/src/app/kritado/planner/Store.java) · [iOS store](../ios/Kritado/Store.swift) · [Trial bridge](../trial/native.js)
4. If personal sync is enabled, the sync layer reconciles saved fields across devices. One acceptance example is editing the note offline on Windows and completing the task on Android. Both the new text and completion should survive reconnection. [Sync protocol and verification](onedrive-sync.md)

## Find the right entry point

| I want to change… | Start here | Verify the behavior |
| --- | --- | --- |
| Navigation, editors or appearance | [Workspace HTML](../app/index.html), [screen actions](../app/app.js), [styles](../app/app.css) | Open the screen at desktop and phone widths. Check focus, keyboard navigation and return to the originating view. [Workspace design](workspace-design.md) |
| Dates, repeats, list order or suggestions | [Task model](../app/model.js), [agenda](../app/agenda.js), [planning](../app/planning.js) | Try undated, overdue and recurring tasks. Preserve the distinction between a plan, a deadline and a Today pick. [Task guide](task-feature-guide.md) |
| Journal capture or timestamps | [Journal logic](../app/journal.js), [recorded time](../app/record-time.js), [journal screens](../app/app.js) | Save, reopen, and read a dated entry. For a time-related change, verify the captured time after changing the viewing time zone. [Journal guide](journal-and-data-guide.md) |
| Sharing or Calendar handoff | [Content parsing](../app/handoff.js), [calendar handoff](../app/calendar-handoff.js), [native bridge](../app/native.js) | Try canceling the system handoff and completing it. On an incoming share, verify the draft destination. [Platform-specific behavior](sharing-integrations.md) |
| Backup, restore or OneDrive | [Backup](../app/backup.js), [sync](../app/sync.js), [attachment transfer](../app/sync-files.js) and each host's `SyncStore` | Use disposable data. Check an interrupted operation, an existing workspace and recovery on another installation. [Recovery guide](journal-and-data-guide.md#restore-safely) · [Sync checks](onedrive-sync.md) |
| Packaging or a new bundled asset | [Shared asset list](../scripts/app-assets.mjs), [Windows/Android builder](../scripts/build.mjs), [iOS builder](../scripts/ios.mjs) | Add a new shared module to the packaged assets, rebuild and open the installed app offline. [Store packaging](store-builds.md) |

The native entry points are [Program.cs on Windows](../windows/Program.cs), [MainActivity.java on Android](../android/src/app/kritado/planner/MainActivity.java) and [App.swift on iOS](../ios/Kritado/App.swift). For an OS-specific problem, start with the host that receives the action. Review the other hosts if you change the shared command or its payload.

## Choose a specification and verification path

For example, a proposal to include checklist steps in printed output should define which steps appear, what happens with completed steps, and what remains visible on a long list. Agree on that behavior in the issue, then implement it. Run `npm test` and exercise the relevant print preview on the affected native hosts. An example proposal and the link to submit it are in [Contributing](../CONTRIBUTING.md#request-a-feature).

- For the intended behavior of established features, start with the [feature review](feature-review.md), [planning overview](overview-spec.md), [journal library](journal-library-spec.md) or [Microsoft To Do import](microsoft-todo-import.md).
- For prior platform results and remaining manual checks, read the [Windows and Android review](platform-parity.md), [iOS verification log](ios-verification.md) and [reliability review](code-review-2611.28.41.md). Dated entries describe the build that was tested.
- For controls around private data, native inputs and build dependencies, see the [security policy](../SECURITY.md), [release security review](open-source-security-review.md) and [Source checks workflow](../.github/workflows/security.yml).
