# Kritado platform parity

The app’s controls, terminology, document formats, and brand should carry across platforms. Use the same task and journal paths for the same screen width. Route device actions through the installed operating system.

## Windows and Android audit

| Surface | Difference in 1.8.0 | Expected behavior |
|---|---|---|
| Identity | The Windows launcher used a green list. Android used a blue check. The in-app mark followed the selected palette. | Use one approved mark and wordmark for the launcher, window, tray and app header. Derive platform icon files from one source. Platform masks and notification silhouettes use the same glyph. |
| Share | Checklist sharing and incoming content use native handoffs. | Windows, Android and iOS expose Print / PDF, Share PDF, Copy text, Save image, Share text and Share image. Task, journal and saved-note capture share a common review screen. Windows system share-in requires the installed MSIX. |
| Calendar handoff | Only Android offered Open Calendar. | Both offer Open Calendar and Save calendar file. Windows asks where to save the event before handing it to the default application for calendar files. Android opens the installed event editor. A missing handler gives an actionable message. |
| Photo attachment | Only Android offered Choose photo, and Windows used the generic file picker. | Both show Choose photo. The host opens its image picker and the shared app validates type, size, and image signatures. |
| Widget entry | Windows settings could open the widget. Android setup began in the home-screen launcher. | Settings → Tools → Task widget works on both. Windows opens its desktop widget, Android requests a home-screen pin or gives launcher instructions. |
| Return navigation | Android system Back returned from Journal. Other sheets and the Lists drawer did not participate. | Android system Back dismisses an open sheet, then Lists, then Journal as applicable. Windows Escape uses the same order for those surfaces. |
| Journal layout | Windows used two columns at a desktop breakpoint. Android used one column regardless of available space. | The editor and Your day panel use the same available-width rule. |

The same app assets implement Today, Calendar, task details, Journal, Trash, settings, and export formats on both hosts. Compare the same viewport when checking layout. The rail, bottom navigation, and sheet placement respond to available space.

## Native capabilities

Windows provides a tray window, desktop keyboard shortcuts, taskbar Jump List, Windows-account protection, and opt-in registration for device task links. Android provides a home-screen widget, Quick Settings and launcher shortcuts, share-in, and the Android backup exclusions. Each host uses its system pickers, clipboard, notification permissions, and local storage protection. Android registers the task link handler with its package. These capabilities require separate verification on each host.

Task and journal screens share the selected bundled typeface. Ubuntu Sans is the default. Atkinson Hyperlegible Next supports Latin and extended Latin, and Noto Serif also covers Greek, Cyrillic, and Vietnamese. The platform supplies fallback glyphs for scripts outside the selected font. Kritado distributes Ubuntu Sans under the Ubuntu Font Licence 1.0 and the two optional fonts under SIL Open Font License 1.1. All builds include the original licences, copyright notices, pinned distribution sources, and font hashes. [Bundled font provenance](../app/fonts/NOTICE.txt)

System file, calendar, share, and print dialogs draw their own chrome. Reminder actions, widget rows, and export contents are the comparison points for those routes. The Windows tray widget and the Android launcher widget each keep their platform's placement and sizing behavior. Voice and camera capture use the same entry points, with host permissions and speech engines providing access.

The iOS preview uses the shared interface and approved in-app mark. iOS handles Files, Photos, sharing, printing, Calendar, and local notifications through system UI. See the [iOS verification](ios-verification.md) for coverage and remaining gaps.

## Approved identity

The master is `app/kritado-mark.svg`. It shows gold curled journal pages (#F2CA70) on royal blue (#2348B5), with a check cut into the cover. The Kritado wordmark uses the selected interface font. The shared asset supplies the header and the checklist image. Windows builds derive a multi-size ICO for the executable, tray, and Jump List. Android builds derive the adaptive foreground and background, the monochrome silhouette, and the notification and Quick Settings glyph. The iOS app icon uses an opaque 1024 px render with a full-bleed blue background so iOS can apply its own icon mask.

Kritado 2611.29.43 introduces the Curled Pages mark across iOS, Windows, and Android.

## Verification

- `--platform-parity` passed on both isolated WebViews. It checks the shared action labels, calendar payload, clipboard and image-save routing, Back handling, and matching Journal layouts at 320 and 1,200 px.
- The calendar handoff and checklist selection suites passed on both hosts. Windows opened its image-file picker and the iCalendar save picker. The Windows test PDF preserved literal task titles and omitted private notes.
- The Android emulator's system Back closed both Lists and Settings. The widget action reached the launcher flow. Pin confirmation was left to the launcher.
- The Windows print action prepared the expected document and requested WebView2’s print preview. The preview controls were outside the inspected app accessibility tree. Calendar import into an installed Windows calendar was left unverified.

The icon preview follows the safe area used for the Android foreground and shows the mark at Windows taskbar sizes. [Android adaptive icons](https://developer.android.com/develop/ui/compose/system/icon_design_adaptive) · [Windows icon sizes](https://learn.microsoft.com/en-us/windows/apps/design/iconography/app-icon-construction)

The native handoff uses [WebView2 print preview](https://learn.microsoft.com/en-us/microsoft-edge/webview2/how-to/print) and [Android's launcher pin request](https://developer.android.com/reference/android/appwidget/AppWidgetManager#requestPinAppWidget(android.content.ComponentName,%20android.os.Bundle,%20android.app.PendingIntent)).

### Icon verification for the 1.8.0 parity release

The same master SVG decoded in both packaged WebViews and supplied the desktop and mobile headers. The pixel check matched the approved pine and cream. The checklist image export passed with the mark loaded.

Windows scans verified embedded icon frames at 16, 20, 24, 32, 40, 48, 64, 128, and 256 px. Windows shell extraction returned the pine icon from the release executable. The Android APK contained the adaptive icon, foreground and monochrome resources, and the exact master SVG. Android upgraded in place on the emulator and reported `1.8.0+parity.1` with version code 16. Both hosts passed the parity suite with the new mark. Windows passed the journal suite, and Android passed the 320 px journal layout check.
