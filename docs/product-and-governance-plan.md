# Kritado product and governance plan

Proposal for maintainer review, November 20, 2026. This document defines product decisions and acceptance criteria. License adoption, repository publication and provider integrations each require a separate decision or release.

## Product promise

Kritado is a private, offline task planner and journal. Someone can use it for years exclusively to check off tasks, exclusively to keep a diary, or to connect the two when a note leads to action. Installation, everyday use, local search, export and restore require no Kritado account, subscription or network connection. Kritado operates no backend for user content. Tasks, entries and media are stored on the device. A user chooses when to give a copy to another app, person, assistant or storage provider.

## Design principle: use the device people already have

Kritado keeps track of what a person intends to do and what they want to remember. Their device already knows how to alert them, open their calendar, select a photo, share a file and save it to their chosen storage. Start each feature by identifying which of those existing services can do the work, what information the user authorizes it to receive, and what Kritado must remember when the service is unavailable.

| User action | Device or provider responsibility | Kritado responsibility |
|---|---|---|
| Block 30 minutes to prepare for Friday's review | The installed calendar editor lets the user choose the calendar, revise the time and save. A configured calendar provider can distribute the event to its other clients. | Keep Friday's deadline, completion state and journal notes private. Send the selected title and time by default. Label the first release as a one-time handoff. Opening an editor proves only that it opened. Cancellation leaves the task intact. |
| Remind me to submit the review at 4 pm | The OS schedules or presents the alert using the person's notification settings. Use device scheduling where verified for the app's packaging and permissions. | Persist the requested time and occurrence, replace or cancel the pending alert after an edit, completion or snooze, and surface outstanding overdue reminders on return. Expose permission and timing limitations. For an exported calendar event, let the user review calendar alerts to avoid two alerts for the same intention. |
| Save a backup to storage I already use | A system picker presents available folders and document providers. A configured provider handles authentication, quota and upload for that destination. A local folder works offline. | Create a consistent, versioned backup, support recovery on a fresh device, and distinguish a local save or provider handoff from confirmed remote availability. Kritado 1.10 supports both readable JSON backups and portable passphrase-protected backups. |
| Continue editing on a second device | A common provider transports data and can supply change listings. | Own record IDs, conflict resolution, encryption, retries and independent recovery. Exchange changes with attachments fetched separately. Copying a live SQLite file cannot reconcile two offline edits. Calendar sync transfers only calendar events. |
| Add a photo or send a checklist PDF | Use the photo or file picker, camera, system share targets and print dialog where available. Let users keep their existing tools and destinations. | Keep a durable copy of an attached item when the user expects it in their journal backup. Show exactly which task fields, entries or media an export includes. |
| Capture from outside the app | Widgets, launcher actions, keyboard shortcuts and supported assistant interfaces bring capture to the surface already in use. | Run every action through the same app operations, permission checks and undo behavior. Keep private journal text out of notifications and widgets by default. |

### Platform decisions and acceptance checks

- **Windows now.** Add to Calendar saves and opens an iCalendar file. The portable app can use a per-user Task Scheduler trigger after Quit when enabled in Settings. The trigger starts a native reminder process at the next due time while the user is signed in. The local store tracks delivery and overdue recovery. [Implementation and verification](device-first-refactor.md)
- **Android now.** The calendar insert intent opens the user's editor, document creation uses the system picker and reminders use AlarmManager with an inexact fallback. Verify reminder behavior after a reboot, notification denial and denial of exact-alarm access. The editor handoff needs no broad calendar permission. [Android calendar intents](https://developer.android.com/identity/providers/calendar-provider) · [Android alarms](https://developer.android.com/develop/background-work/services/alarms) · [Document providers](https://developer.android.com/training/data-storage/shared/documents-files)
- **iOS on the Mac.** Use the EventKitUI event editor, system document picker and local notifications. On iOS 17 and later the editor can add an event without calendar access. Verify with notification permission denied and with an iCloud Drive or local destination on real hardware. Apple Reminders integration would be a separately enabled exchange of task records with its own completion and deletion rules. [Apple calendar editor](https://developer.apple.com/videos/play/wwdc2023/10052/) · [Apple local notifications](https://developer.apple.com/documentation/usernotifications/scheduling-a-notification-locally-from-your-app)
- **Calendar context later.** A user may choose to see busy time from selected calendars beside their tasks. Request calendar read access only when enabling this feature. Prefer a local busy-time overlay with details hidden by default. The journal stays useful when the person declines. Keep continuous two-way calendar editing a separate commitment with explicit event mapping, conflict and deletion rules.

Prioritize simple user-initiated handoffs in Phase 1, personal cross-device data transport in Phase 2, then permissioned reading, linked updates and assistants in Phase 3. A native integration earns its place when it removes setup or duplicate work and leaves a clear recovery path if permission is revoked, the app is missing or a provider is offline.

## Official releases and forks

Recommend MPL-2.0 for project-owned code and a separate brand-use policy for the Kritado name, icon and store artwork. MPL permits commercial redistribution and requires distributors to make covered source files, including their modifications, available under the license. Fork authors may publish independent branded builds, including competing paid builds. Attribution and truthful references to Kritado should remain possible. Only the maintainer authorizes official Kritado releases under their developer identity. If exclusive publication of every derivative is essential, choose a source-available license and describe the project accordingly. [Open Source Definition](https://opensource.org/osd) · [Mozilla MPL FAQ](https://www.mozilla.org/en-US/MPL/2.0/FAQ/)

1. Before applying a license or publishing the repository, inventory project-owned code, upstream contributions, fonts, icons, dependencies and bundled binaries. Preserve their notices and check redistribution terms for each target store. Review tracked history for signing material and credentials before making it public.
2. Accept issue reports, feature proposals and pull requests. Document that contributions use the project license and contributors retain their copyright. The sole maintainer decides scope, approves merges, tags releases and handles security reports privately.
3. Publish local build instructions with a development identity that contributors can use. Reserve production signing, store accounts, identifiers and release workflows for the official publisher. Isolate contributor builds from publishing credentials. Link official builds to their source tags and publish artifact checksums.
4. Keep recovery instructions and backups of release credentials in the maintainer's custody. Contributors and users should be able to build the app and recover exported data even if official releases pause.

## Three ways to use one app

| Start preference | First useful action | What the user should experience |
|---|---|---|
| Tasks | Type “Pick up bread tomorrow” in Today | Capture, check off, plan and search tasks. The agenda, widgets and first-run examples need no journal prompts. |
| Journal | Open today's entry and start writing | A private editor, journal calendar, timeline and gallery. Opening a blank day creates no task or empty saved entry. Search and export default to journal content. |
| Both | Select “Confirm the minimum order” in an entry and create a follow-up | Preview the task title, list and date. Keep a private link back to the entry. Completing the task can appear in that day's review. Sharing the task exposes only its selected task fields. |

Make this a reversible home preference. Offer it in the existing welcome guide and Settings. Skipping the guide keeps Today as the starting screen. Switching home preserves records and links. A widget, notification, shortcut or shared item still opens its requested destination. Adding an entry to a day or linking it to a task never grants access to journal text through a shared list, widget or task integration. Verify all three paths in airplane mode on Windows and Android, then on iOS during the Mac implementation. [Existing welcome guide](first-run-spec.md) · [Journal workflows](journal-follow-through-spec.md)

## Local data, recovery and sync

- **Everyday use.** Commit to the private local workspace before reporting success. Use platform-native pickers, notifications, share sheets and calendar handoffs. Ask for each platform permission when the person uses its feature. Keep the app's planning calendar usable even when calendar access is denied.
- **Recovery.** Keep human-readable exports and a separate, complete versioned backup including journal media and task links. Offer a portable encrypted backup for cloud storage with a user-held recovery secret. Show what will be restored before replacing data. A working recovery test starts on a fresh device with the backup and recovery secret alone.
- **Personal sync.** Each device owns its SQLite database. Exchange encrypted, immutable batches with stable IDs through one storage location chosen for the workspace. Keep attachments separate, fetch changes incrementally and bootstrap from snapshots. Retain both versions of simultaneous edits to the same journal paragraph for user resolution. A deletion synced to every device makes independently recoverable backup history essential.
- **Provider choice.** Start by validating OneDrive on Windows and Android as a mixed-device pair. Users can use available space in their own account. Manual transfer remains available without a cloud account. Google Drive, an Apple-specific option and other user-provided storage can follow the same recovery and performance tests. Require all devices in a synced workspace to use a common accessible provider. Apple storage on one device and Google storage on another are separate destinations.
- **Release gate.** Test two offline editors, duplicate deliveries, quota exhaustion, revoked provider access, a lost device and a photo-heavy journal. Apply the existing targets of p95 under 100 ms for durable local edits and under 5 seconds to pull an uploaded change on resume under the specified conditions. Include independent restore and concurrent long-entry recovery. [Storage protocol and benchmark conditions](storage-sync-calendar.md)

## Microsoft To Do compatibility

Maintain a dated parity matrix against the standalone To Do experience. Record the source, exact scenario, supported platforms, phase and result for each row. Use the existing research inventory as the starting point. Only mark a workflow supported after it passes on each claimed platform. Treat migration as a separate user workflow with preview, field mappings, duplicate detection and a report of skipped data. [Existing feature inventory](research/task-app-research.md)

| Commitment | Example acceptance scenario | Delivery |
|---|---|---|
| Personal task workflows | Pick a task for My Day, move its plan, keep its deadline and reminder, complete a recurring occurrence and find it in history. Cover smart lists, groups, steps, notes, files, reminders, suggestions, sorting and search individually. | Phase 1 on each supported platform |
| Cross-device continuity | Edit a phone task offline while changing another field on the PC. Reconnect in either order and recover both edits. | Phase 2 |
| Shared lists and assignments | Invite a second person, assign a task, revoke access, then verify which subsequent changes each person may read or write. A shared list has its own permissions and contains no journal records. | Phase 3 candidate after personal sync. Select a provider with membership and revocation support. Document that previously downloaded copies can persist. |
| Microsoft-connected workflows | Flag an Outlook message, follow the task back to that message, and reconcile completion. Verify Planner assignment identity and access separately. | Phase 3 where the user authorizes the Microsoft service and its API supports the workflow. Document gaps explicitly. |

Microsoft documents different workflows across To Do, Outlook and Planner. Scope public parity claims by client and workflow. A calendar export or screenshot meets a sharing use case, while live collaboration additionally requires membership, access control and conflict handling. [Microsoft My Day and flagged mail](https://support.microsoft.com/en-us/todo/plan-and-connect-with-microsoft-to-do) · [Microsoft task details and smart lists](https://support.microsoft.com/en-us/outlook/calendar/manage-tasks-with-to-do-in-outlook) · [Shared assignments](https://support.microsoft.com/en-us/todo/assign-tasks-in-shared-lists) · [Planner tasks](https://support.microsoft.com/en-us/planner/see-planner-tasks-in-microsoft-to-do)

## Assistant access

Make assistant interoperability a product requirement. Keep model installation and assistant use optional. Define a small set of shared operations for the UI, shortcuts and future assistant adapters. Start with listing today's task titles, creating a task, rescheduling its plan and completing an occurrence. Add journal append as a separate permission. Reading an entry requires a separate grant for that entry. Keep bulk deletion and workspace export outside the first assistant release.

For example, “Move my pricing draft to tomorrow” resolves the specific task, previews the new planned date and preserves the deadline and reminder. Ask the user to choose if multiple tasks match. Use the normal app validation, a revision check and a request ID so stale or repeated requests cannot overwrite a later edit or create a second task. Offer undo and a local record of the caller, operation and time without copying sensitive note bodies into logs.

Authorize each caller and scope access by operation and list. Treat task and note text as data. Return the minimum fields for the request, enforce permission checks in Kritado and confirm sensitive changes in trusted app UI. Honor a device lock and revoked access. For a hosted assistant, explain what leaves the device before sharing. A local connector describes where the action executes. The assistant provider may process its inputs remotely.

| Target | First integration to validate |
|---|---|
| Windows | A local Model Context Protocol (MCP) adapter over standard input/output with a supported desktop client. Test creating, previewing and undoing a task in Claude Desktop. A local model with a compatible tool client can use the same contract and qualify for offline support after airplane-mode verification. [Local MCP guide](https://modelcontextprotocol.io/docs/develop/connect-local-servers) |
| Android | Keep existing shortcuts and share capture available. Prototype Android AppFunctions on eligible devices. Google currently documents an experimental preview on Android 16 and later with caller restrictions. [Android AppFunctions](https://developer.android.com/ai/appfunctions) |
| iOS | On the Mac, expose the same narrow operations through App Intents and verify Shortcuts on a real device. Test each assistant separately before claiming compatibility. [Apple App Intents](https://developer.apple.com/documentation/appintents) |
| ChatGPT | Treat this as a separate cloud-client compatibility decision. OpenAI documents remote MCP connections and an optional secure tunnel for supported setups. Verify the target plan, device and write capability. A user-operated tunnel would be an explicit advanced opt-in with disclosed data flow. [ChatGPT MCP requirements](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt) |

## Delivery order

1. **Before public release:** settle fork publication rights, audit provenance and signing, then adopt a license, contribution guide, brand policy and verifiable official release process.
2. **Phase 1:** finish and test the three home preferences, task-only and journal-only export boundaries, complete local recovery, and publish a measured personal To Do parity matrix. Specify the shared assistant operations and exercise them through existing local shortcuts.
3. **Phase 2:** ship one encrypted personal sync provider on one phone/desktop pair after correctness and performance verification. Evaluate optional on-device models independently of sync.
4. **Phase 3:** ship one end-to-end assistant write workflow, then additional verified clients, Microsoft integrations and provider-backed shared lists. Update the privacy policy and store disclosures alongside each user-authorized external data flow.
