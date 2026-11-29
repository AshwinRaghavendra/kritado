# Sharing and calendar handoffs

## Expected behavior

- A share creates an editable local draft. The sender's subject becomes its title and the sender's plain text or URL becomes its body. A multiline message creates one item. Choose Task, Journal entry, or Saved note before saving. Saved notes are searchable journal entries tagged `saved-note`.
- Accept the content the source supplies, including email subjects, message excerpts and links. Shared HTML is reduced to plain text. A shared calendar file opens the existing event import review. Keep the existing validated single image/PDF attachment path. Surface unsupported representations and size limits.
- In the Windows portable app, pasted text or dropped text, links and calendar files work without installing a share target. A packaged Windows build can also receive the system Share contract. An iOS Share extension queues shares in a protected App Group for review in Kritado. Android uses the system Sharesheet.
- A task's Schedule opens a user-reviewed event in the device calendar or saves an iCalendar copy. Event imports review the source, retain supported scheduling fields, and skip previously imported UIDs.
- In Calendar → Tasks, **Import events** opens the system file picker for an exported calendar. Review the events, clear or select individual rows, and confirm the count. Larger imports reveal 50 events at a time.
- Lists offer the system print dialog, direct PDF sharing, PNG sharing and saving, and plain text. PDF contains the full selected checklist within the displayed 1,000-task limit. Task notes, journal text and credentials are excluded from checklist output.

## Platform behavior and verification

| Action | Implementation and limits |
| --- | --- |
| Receive an email or text | Review a sender-provided message excerpt, subject or link, or open one UTF-8 `.eml`, `.txt` or `.md` file. MIME email prefers the plain-text body and can read encoded subjects and multipart alternatives. Review accepts up to 40,000 body characters. To include an email's attachments, share each desired file separately. |
| Receive a file | Native targets accept one PNG, JPEG, WebP or PDF up to 5 MiB. Each staged file is checked against its advertised type. Android uses private app storage, Windows protects pending receipts with current-user DPAPI, and the iOS extension uses complete file protection in an App Group excluded from backup. |
| Calendar | Review the local event editor or save an iCalendar file. Windows opens the saved file via its registered calendar application. Android uses CalendarContract and the receiving editor controls the event alert. Import uses `.ics` transfer, preserving user-selected events as independent tasks. |
| Share a list | Windows and iOS paginate the print view. Android creates a searchable PDF using the selected font and shares a read-only URI. For a long list, choose a numbered PNG page with up to 30 rows. Every task is available. System print and share destinations depend on the installed apps. |

The acceptance suite runs with `node scripts/verify.mjs windows --sharing-integrations` or `android --sharing-integrations` against the isolated debug app. With a real Android SEND intent containing subject `KritadoShareQA` and text `SharedViaAndroid`, add `--received-intent`. On Windows, `scripts/verify-windows-share.ps1` accepts the compiled executable and exercises native DataPackage text, link, HTML and file input, encrypted receipts and acknowledgement. A signed MSIX installed on the test machine is required for the full external Share menu check. The portable app supports its own drop and paste routes. Apple provisioning and device checks are listed in [the iOS verification notes](ios-verification.md).

### Build 2611.28.38

Windows and Android passed email capture into all three destinations, calendar duplicate detection, selection of one meeting from a 52-event file, and preservation of the meeting instant after travel. Windows passed journal autosave, export and backup restoration, native PDF generation and sharing, and a separately named second PNG containing task 31. On the Android emulator, a real system share reached Kritado. Google Calendar, the native print service and the PDF and PNG share choosers opened. The launcher bound both capture widgets. Their cold and warm launch actions opened the correct editors. A physical launcher tap, external activation of a signed Windows package, and the new iOS extensions still require device checks.
