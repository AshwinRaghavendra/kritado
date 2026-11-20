# Diarium research for the task app

Research snapshot dated November 19, 2026. Diarium is a journal for Windows, macOS, iPhone/iPad, and Android. Its strongest references for this project are the date-based history, copy-on-use templates, recoverable local data, and optional sync through an existing storage account. The recommendations below follow the [release phases](../release-phases.md).

## Phase 1 — Standalone app

| Diarium pattern | Task app adaptation | Proposed behavior to verify |
|---|---|---|
| Calendar, timeline, and On this day | Put a **Done** timeline alongside daily planning. Mark dates with completed work and let users jump to the date or filter by list and tag. A weekly review can use this history without building a separate journal. | Complete a recurring task three times. Each completion appears on its own date. Rescheduling a future occurrence leaves past completion dates alone. |
| Reusable entry templates | Let users save reusable task and list templates, including steps and default tags. A template could create a trip packing list or a monthly close checklist. | Applying a template creates independently editable tasks. Editing the template leaves existing tasks intact. Applying a template and creating recurring work remain distinct actions. |
| Rich entry details and system capture | Accept links, photos, files, and voice notes as optional task context. Provide quick Share-to-inbox capture and show attachments in the task detail view. | Sharing a link or file can create a task offline. A file copied into the app remains available after the original is moved. |
| Tags, search, and numeric/text trackers | Create tags in place and reuse them in filters. Consider a typed custom field for local workflows with a clear need, such as grocery quantity or minutes spent. | A task can carry multiple tags across lists. History search can find a completed task by its title, tag, or note. |
| App lock and export | Offer a device-supported app lock. Provide a complete restorable backup and a separate readable or portable export, with format choices driven by the task data. | Verify a complete offline restore with tasks, steps, recurrence, history, and included attachments. Show what the export contains. A restore previews what will be replaced and lets the user back up the current workspace first. |

Diarium's official guide distinguishes attached media from photos displayed from the device library. It also distinguishes its restorable backup from its export formats. Those distinctions translate directly to task files and portable exports. Timeline filters, reusable templates, and contextual attachments are higher-value references for this app than map views, mood tracking, or anniversary notifications. [Diarium getting-started guide](https://diariumapp.com/help), [feature inventory](https://diariumapp.com/en)

## Phase 2 — Cross-device sync

Diarium starts local and syncs through a provider selected by the user, without a separate Diarium account. It offers OneDrive, Google Drive, Dropbox, iCloud, and WebDAV. Its FAQ warns that iCloud use on Android or Windows needs periodic reauthentication. It also documents common setup and sync failures such as different accounts on connected devices, insufficient space, and manual changes to sync files. These are reasons to test authorization, quota handling, and recovery on the actual launch pair before offering more providers. [Diarium sync FAQ](https://forum.diariumapp.com/d/13-sync)

Diarium also provides a useful alternative to our proposed operation batches. In a 2024 explanation, the developer described transferring the full non-media database contents and merging local and remote data as needed, with media handled separately. The developer advises against editing the same entry concurrently and reports that keeping two versions of entry text can produce duplicates. Another developer post describes using a media index to avoid enumerating thousands of cloud files. These descriptions establish the approach and its reported tradeoffs. Runtime performance has not been measured in this research. [Developer explanation](https://forum.diariumapp.com/d/4449-how-does-cloud-sync-work), [media index discussion](https://forum.diariumapp.com/d/22-set-password-for-cloud-sync-encryption/39)

**Proposed comparison.** Before committing to a sync protocol, measure both approaches on the same provider, phone/desktop pair, and dataset. Treat a safe full-snapshot transfer as the comparison baseline and keep incremental batches plus periodic snapshots as the current design candidate.

| Workload | What to measure or verify |
|---|---|
| Open the app when nothing changed | Provider calls, local responsiveness, and bytes transferred. |
| Change one due date after years of task history | End-to-end latency and bytes transferred at several dataset sizes. Whole snapshots may make fewer requests but resend unchanged history. Batches should reduce transfer as history grows. |
| Set up a new device with 10,000 tasks | Time until task data is searchable. Run the existing 10 Mbps benchmark with attachments excluded. |
| Add a large attachment while making ordinary edits | Time for the task change to arrive. Attachment transfer runs separately and must not delay access to task data. |
| Edit offline on both devices, then reconnect | Preserve independent changes, retain recoverable same-field conflicts, respect explicit deletion markers, and generate one next recurring occurrence. |
| Interrupt a transfer or return from a long offline period | Resume progress and retain unpublished edits. Verify safe retry and recovery from the latest usable snapshot. |

A snapshot-based candidate would need a storage revision check or equivalent safe publication mechanism, plus the same merge guarantees as the incremental design. Choosing a file by timestamp would lose valid concurrent changes. Apply the existing [performance and correctness gates](../storage-sync-calendar.md#performance-and-correctness-gates) to both candidates. Include separate status for pending task changes and attachment transfers, plus the selected provider/account, last successful sync, and actionable errors. Diarium demonstrates a one-time purchase model tied to app stores, but pricing and license portability for this project remain open. [Diarium help on sync and purchases](https://diariumapp.com/help#use-the-same-journal-on-your-devices)

## Phase 3 — Integrations

Diarium can show calendar appointments and completed tasks from other services alongside the journal entry for that day. It treats those feeds as context separate from the user's writing. Our equivalent could be an optional, read-only calendar layer in Today or the weekly review. Provide a source label and per-calendar selection. Start with the roadmap's **Add to Calendar** action, then evaluate showing external events. Due dates, planned work blocks, and external appointments remain distinct. [Diarium help on calendar and feeds](https://diariumapp.com/help)

Diarium also shows a practical way to offer two levels of data access. Displaying information from another app can be a temporary view. An explicit user action can copy selected content into a task or attachment so it is available in export, backups, and sync. Weather, health, social, and listening feeds have a clearer purpose in a journal than in a task manager. [Diarium features](https://diariumapp.com/en)
