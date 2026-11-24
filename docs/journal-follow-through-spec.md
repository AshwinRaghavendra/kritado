# Kritado journal follow-through specification

The Windows and Android apps share the same journal behavior. All features work offline with the existing local workspace and backup formats.

| Area | Expected behavior |
| --- | --- |
| Capture | Today exposes Journal directly below the date and before task capture or agenda groups. Agenda previews are off by default and can be enabled independently of reminder privacy. The date view makes writing the primary action and groups search, export, and templates away from the editor. |
| Find | Journal search starts with recent entries. Filter by a literal text phrase, start date, or end date. Results identify the date and entry type and open the exact entry. Search excerpts follow the journal preview preference. Trash and blank drafts stay out of results. |
| Follow through | Task details can create a dated task note without saving other form edits. Journal entries can create a task via a single-title form or link an existing one. Confirmed task creation saves the task and reference in one commit. A task shows date-only references. A journal entry shows linked tasks and supports unlinking. |
| Preserve context | Editing a date preserves the entry ID and links. Planning a new date preserves deadlines and alerts independently. Trash and restore recover both sides of a reference. A permanently deleted task leaves a removable placeholder in its entry. Permanently deleting an entry also removes its task backlinks. |
| Recover | Save up to six previous text versions using a bounded per-entry budget. Restoring a version keeps the current text recoverable. Autosave and retry keep the latest unsaved text available. |
| Export | TXT and Markdown export cover an inclusive date range. Task log notes are opt-in and deleted entries are excluded. Exported files contain the latest successfully saved text and are readable outside Kritado. JSON remains the full restore format. |
| Reflect | An optional daily or weekly review in Journal shows recorded completions and active tasks currently planned in the selected period. Move plan uses the existing planning flow. Leave scheduled dismisses a task for the current review session. Create follow-up uses the same task composer and links to the review note. Templates insert independent text on demand. |
| Scope | Keep mood, energy, streaks, On This Day, sync, and external integrations outside this implementation. |

Verification includes the existing journal suite on both hosts plus capture placement, search date boundaries, literal writing, follow-up cancellation and single creation, association through task and entry moves, Trash recovery, native backup round-trip, readable exports, and daily review. Use the existing development fixture for the 150 ms search budget and a physical midrange Android phone for the save budget when available.

See [competitive research](research/journal-product-direction.md) and [the original journal specification](v1.8-journal-spec.md).

## 1.8.1 verification

Verified in isolated Windows WebView2 and Android API 36.1 workspaces on 20 November 2026.

| Check | Windows | Android |
| --- | --- | --- |
| Follow-through, date changes, edit recovery, private search, export payloads, review, and backup validation | Passed | Passed |
| Follow-up cancellation and retry after an injected failed write | Passed | Passed |
| Existing autosave, Trash, backup, and platform parity regressions | Passed | Passed |
| 320 px layouts across five palettes and both display modes | Passed | Passed |
| Literal search over 1,095 entries | 1.1 ms | 2.9 ms |

The compact review check uses a long linked task title to cover text wrapping. Export tests exercise the TXT and Markdown data sent to the native save picker. The Android release upgraded in place from version code 16 to 17 and launched successfully. The running Windows 1.6.0 workspace was left on its original build.

Physical Android save timing, native soft-keyboard layout, Narrator, and TalkBack remain unverified.
