# Import from Microsoft To Do

For Microsoft time-zone names, Kritado bundles the 139 default-territory Windows-to-IANA mappings from Unicode CLDR. The device's time-zone database resolves the clock offset for the date of the task. The preview flags unknown zones and ambiguous reminder times. [Unicode mapping](https://github.com/unicode-org/cldr/blob/release-47/common/supplemental/windowsZones.xml)

## Expected behavior

Settings → Backups and imports → Microsoft To Do opens a one-time copy workflow. The user can read personal task lists through Microsoft Graph or open a portable JSON snapshot saved by this importer. The Microsoft account picker asks for delegated `Tasks.Read` independently of OneDrive sync. Graph calls read lists, tasks and checklist items. Preview and cancellation leave the workspace and scheduled alarms untouched. Only confirmation creates local tasks and schedules their enabled reminders.

The review shows new lists, tasks, duplicates, possible moves and conversions that lose detail. Matching uses source IDs. Existing local tasks, including edits or completions, survive repeated imports. Microsoft can change an ID when moving a task. Changed IDs with matching source creation times are held for review. Source data, including names that coincide with local lists, must never overwrite existing records. Imported data follows the same backup and optional sync rules as other local tasks.

The JSON snapshot contains private task text and source identifiers. Saving one uses the system file picker. The snapshot format is specific to Kritado and distinct from Outlook mailbox archives or Microsoft's announced retirement export. [Microsoft Graph task model](https://learn.microsoft.com/en-us/graph/api/resources/todotask?view=graph-rest-1.0) · [Delegated task permissions](https://learn.microsoft.com/en-us/graph/api/todotasklist-list-tasks?view=graph-rest-1.0) · [Microsoft’s export announcement](https://support.microsoft.com/en-us/planner/to-do-to-planner)

## What transfers

| Source | Imported result |
|---|---|
| Named lists, duplicate titles, completed items | Distinct lists and tasks, including completed occurrences. An item with an unusable completion timestamp is reported and skipped. |
| Body, categories, checklist | Text notes, tags, ordered steps and their checks. HTML notes are retained as plain source text. Preview flags size limits. |
| Dates and reminders | Date-only midnight deadlines retain their civil date. Timed fields convert to local minutes. A disabled reminder stays off. Unsupported or ambiguous time zones are reported. Future recurrences and alarms follow the device’s local clock. |
| Daily, weekly, absolute monthly or yearly repeats | Supported intervals, weekdays and end dates transfer. Numbered repeats transfer when the remaining count is known. Unsupported patterns are marked and become single tasks. |
| Files, linked resources, list groups, My Day, collaborators | Excluded. Import never opens source links or copies permission grants. |

Import processes a complete snapshot before offering confirmation. Limits are 2,000 lists, 30,000 tasks and 32 MB. Checklist expansion falls back to the separate collection where necessary. Every page must stay on the corresponding Microsoft Graph collection. A failed page leaves the workspace untouched. Reimport skips records that still exist locally, including records in Trash. After permanent removal they can be copied again. Source changes never erase local work.

The offline picker also accepts the “JSON” download from MS To Do Alternative. Its sample produced three lists, 18 tasks, nine steps and two completed tasks in Kritado. The file omits stable IDs, original timestamps, alarms and repeat rules. Completed tasks use the export timestamp, disclosed in review. Reopening an identical file skips existing copies. New or changed rows in a subsequent export require explicit selection because its source identity cannot be proven. This third-party format is independent of Microsoft's own retirement export. [MS To Do Alternative export tool](https://mstodoalternative.com/tool)

Run the synthetic mapping, paging and permission checks with `node scripts/verify-ms-todo.mjs`. The Windows test host supports `node scripts/verify.mjs windows --ms-todo` using a fresh test profile and its debug port. The native smoke test exercises cancellation, selected lists, offline storage and a second import. A real account-consent test remains separate. iOS live access follows the Microsoft integration capability in the signed build.

On the Android emulator, the installed debug app opened the actual Android system document picker three times using the alternative site's public sample. Cancellation wrote zero records. Confirmation created 18 tasks and three lists. Reimport identified all 18 copies and offered zero new tasks or lists. Every pre-existing workspace record matched its value before the test. The check ran with Wi-Fi and mobile data disabled. The test document was removed, networking restored, and the standard app returned as the sole enabled installation. The Android verification entry point is `scripts/verify.mjs android --ms-todo-android`; it requires the isolated debug instance, its WebView port and the generated QA filename on the device.
