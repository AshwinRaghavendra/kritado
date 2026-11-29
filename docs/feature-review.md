# Kritado feature review

This review follows each user workflow from its entry point to what it changes, how to reverse it where available, and what depends on the device. The settings reference also ships inside Kritado.

| Start with a question | Read |
|---|---|
| How do capture, drafts, parsed dates, list destinations, importance, Today picks and offline suggestions interact? | [Tasks in Kritado](task-feature-guide.md#capture-a-task) |
| What can I change in a task, list, template, grocery checklist, repeat series or focus session? | [Organize and edit](task-feature-guide.md#organize-and-edit) |
| How do I find, pin, share, print, export, import or recover work? | [Task guide](task-feature-guide.md) and [journal and workspace data](journal-and-data-guide.md) |
| Where do Timeline, Calendar, search, writing tools, media, history, Trash and reviews fit? | [Journal workflows](journal-and-data-guide.md#writing-and-finding-entries) |
| What happens when I create a task from an entry or add a dated note to a task? | [Writing and work together](journal-and-data-guide.md#bringing-writing-and-work-together) |
| What travels with a backup or a synced workspace? Who can read each copy? | [Export, restore, sync and protection](journal-and-data-guide.md#choosing-an-export) |
| What does each preference or action in Settings do? Which settings apply only to this device? | [Offline settings guide](settings-guide.html) |
| Which actions use the phone or desktop, and which require a separate device check? | [Native capabilities](platform-parity.md#native-capabilities) and [iOS verification](ios-verification.md) |

## Findings and changes

| Workflow | Finding | Change |
|---|---|---|
| Switch between lists | Opening a named list hid the desktop sidebar destinations while retaining the sidebar width. The phone drawer repeated destinations found on the bottom bar. | Desktop destinations stay visible. Pinned lists appear first with a bookmark. Named groups and saved filters expand on request. The phone drawer contains list-related destinations and restores focus to its opener when dismissed. |
| Find a setting | Theme tiles, selects and actions all competed for space in one sheet. | A flat index leads to one category at a time. Appearance uses swatches and value rows. Back keeps pending edits, and the index offers Save when something has changed. |
| Choose an appearance | A separate accent picker multiplied the number of color decisions. | Choose one of five coordinated themes and one of three fonts. Each theme works in light and dark modes. One selected family applies across app-owned text. The fonts and licenses ship with the app. |
| Understand Settings | The form mixed saved preferences, device permissions and actions with immediate effects. | An offline guide explains each control, defaults and consequences, including visible journal excerpts, overnight quiet hours, backup recovery and OneDrive key storage. Reading the guide preserves the open form. |
| Use a saved filter on a widget | Native widgets could return unrelated or already completed tasks for Planned or due and Suggested for Today. | Windows and Android now apply eligibility, day boundaries and completion rules to those saved filters. |
| Recover a deleted journal entry | Someone using Journal-only home had to change workspace to reach Trash. | Journal → More → Trash offers journal-only recovery and confirmed permanent deletion, with a return to the same journal view. |
| Back up a large workspace | A file could be written even when its attachment total or journal count exceeded the restore format’s limits. | Both export formats validate against the restore rules before opening the save picker. The [data guide](journal-and-data-guide.md#choosing-an-export) documents limits and recovery steps. |

## Screen-by-screen design review

| Screen or workflow | Design decision |
|---|---|
| Today, Inbox, named lists and task search results | Use the checkbox column, task title and metadata to define each row. Keep the capture line in place when focus moves to a task. |
| Native checklist widgets | Show the task rows on a single surface. On Windows use system colors and preserve keyboard focus and high-contrast outlines. On Android choose the widget source from the system choice dialog. |
| Task editor, Quick Add, list editor and bulk actions | Put writing first. Group scheduling, organization and attachments under labeled disclosures. Keep Save within reach on a phone. |
| Calendar month, week and selected day | Month uses aligned dates, Week gives each day a row, and selecting a day opens its tasks or its journal timeline. Mark the selected date and show a legend for the markers present. |
| Journal timeline, editor, gallery and review | Use dates and titles to group writing and captions to identify media. Keep the entry on its own page. Reveal formatting, trackers and entry tools when requested. |
| Search, Overview, Suggestions and Focus | Search starts with the query and results. Filters expand to show criteria and saving. Overview lists groups with matching work. Focus opens on the timer and puts weekly statistics in a disclosure. |
| Share, export, import, sync, templates and welcome | Show the preview, status, or example directly on the sheet. Use text for secondary actions. Keep confirmation and recovery information at the point where it matters. |
| Settings categories and preference choices | Center the content-sized sheet in the viewport. Choosing a preference replaces the category in that sheet. Selecting or going back restores focus to its row. |

## Verification

The [task guide](task-feature-guide.md) records coverage of native task flows and the [platform matrix](platform-parity.md) identifies device-specific handoffs. These regression checks exercise the changed behavior using disposable workspaces:

- `--appearance150` checks the eight-choice ceilings, preview, Cancel and persistence after reload. It also exercises the offline guide, bundled font loading, restoration of older settings, calendar markers, text and action contrast for the five themes in light and dark modes, and the Settings layout at 320 px. The [font notices](../app/fonts/NOTICE.txt) record the licenses, upstream versions and hashes.
- `--navigation` passed on Windows and the Android emulator. It exercises Tasks, Journal and combined homes, a workspace with 24 lists, pinned-list deduplication, disclosures, a stationary footer, focus restoration and resizing an open phone drawer. `--focused-views` also passed on Windows after the sidebar change.
- `--widget-focus` passed on Windows and the Android emulator. It checks native widget membership for reminder-only work, carryover and saved filters, including a deadline at the seven-day boundary.
- `--journal-trash` passed on Windows and the Android emulator. It checks Journal-only recovery, pagination, confirmation and return navigation, including a deleted task that must stay outside the journal sheet. `--journal180` passed on Windows, including an exported journal round trip and over-limit export handling.

Local browser testing uses a separate browser workspace. Use the installed app to test native alarms, launcher widgets, camera, system printing, OS file protection or live OneDrive authentication. Physical device and macOS checks are tracked separately in the [platform verification notes](platform-parity.md#verification).
