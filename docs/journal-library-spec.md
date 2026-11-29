# Kritado journal library specification

## Journal screen design

- Timeline and the selected day align each date or time with its entry title. Month headings and space group the writing. Gallery gives the image, file name and link to its entry one shared column without tile frames.
- An open entry leads with its date, title and writing in a readable column. Back returns to the originating view. Formatting, linked tasks, attachments and save status remain reachable. Reading a formatted entry hides writing controls until the user chooses Write.
- A daily or weekly review owns the day area while open. Each plan keeps its follow-up actions together. Return to day restores the timeline.
- Search, templates, entry history and Trash use flat rows. Entry details starts with saved trackers and one empty tracker when there is room. Add tracker reveals further name/value pairs up to the existing limit of eight. Inputs, images and option buttons fit a narrow screen and retain visible keyboard focus.

## Local journal experience

- Journal keeps the selected calendar date. **Day** opens the writing area and related tasks. **Calendar** marks dates with journal entries and opens the date you select. **Timeline** groups dated entries by month and can filter by tag, favorites, or On This Day. **Gallery** browses saved attachments. These views sit inside Journal on Windows and Android.
- A dated entry can have an optional title, tags, place, mood, favorite, and up to eight named text or numeric trackers. The body and title autosave together. Other details save explicitly. Search finds text and metadata. Journal previews on the agenda and in search continue to follow the journal privacy preference.
- The writing toolbar supports headings, emphasis, lists, and quotes. Existing entries remain literal unless the user explicitly applies formatting. Formatted reading and printing use a limited local renderer and never load external content. The source remains text, including in workspace backups.
- Attach photos, voice recordings, and files to the entry. The gallery loads previews only near the viewport and limits the number of media tiles initially displayed. The entry and attachment save together. Detaching an unshared file or permanently deleting its last entry removes its stored bytes. Trash retains attachments for restoration. Full workspace backup round-trips the media. The existing 5 MB per-file and workspace attachment limits apply.
- The built-in templates remain available. Add, edit, or remove personal templates. Applying a template copies its writing into a new entry. Changes to a template preserve existing entries.
- Export journal writing by date as TXT, Markdown, or HTML. Include tags, mood, place, trackers, and attachment names. HTML can embed the selected entries’ photos with explicit opt-in. Print or save a single entry to PDF through the system print flow. Readable exports exclude archived versions and contain only explicitly exported journal data.
- Task notes, follow-ups, and daily and weekly reviews retain their existing behavior. Journal descriptions, metadata, and attachments remain local and outside task widgets, reminders, task exports, and task sharing.

## Release boundary

This is an offline Windows and Android release. App lock with platform authentication, third-party import, maps, OS-backed journal reminders, device feeds, and sync have separate platform and storage requirements. iOS remains a Mac build. [Diarium reference](https://diariumapp.com/help) · [Prior journal specification](journal-follow-through-spec.md)

## Verification

Exercise legacy journal backups alongside new records. Check formatted display from user-entered markup, privacy defaults, tag filters, On This Day, the attachment lifecycle, custom templates, readable exports, and both native builds. Verify the Day and Timeline layouts at small and desktop widths.

## Verification results

The library, follow-through, legacy journal, 320 px layout, and platform parity suites passed on Windows WebView2 and the Android API 36.1 emulator.

- Verified title autosave, literal display for old entries, formatted reading for styled entries, metadata search, calendar markers, timeline filters, and personal template copies.
- Verified gallery image loading, attachment detaching and cleanup, backup validation, and HTML with embedded photos through the native export request.
- Built the Windows ZIP and Android APK. Installed Android 1.9.0 in place over 1.8.1 and opened it successfully. The original Windows 1.6.0 workspace remained on its existing build.
- Physical-device camera and microphone capture, native print output, and manual screen reader testing remain open.
