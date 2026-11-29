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

## Curled Pages audit

On November 29, 2026, the icon audit found the retired white checkbox in the public README and tour. The visible Windows app and the Android test device were also running older builds. The version 43 Windows and Android store packages contain the approved artwork. [Release checklist](store-builds.md#next-update-checklist-for-the-curled-pages-icon) · [Master SVG](../app/kritado-mark.svg)

### Documentation and GitHub

The audit covered the repository's 52 tracked Markdown files, all 11 documentation images, and the settings and privacy HTML. The public README, tour, help HTML sources and 11 image files matched the local copies at the time of inspection.

| Surface | What was found | Next update |
| --- | --- | --- |
| README and app tour | Five screenshots showed the retired checkbox. The replacement captures show Curled Pages in [Today](images/guide/today.png), [Calendar](images/guide/calendar.png), [Journal](images/guide/journal.png), [week view](images/guide/windows-week.png), and [appearance settings](images/guide/android-appearance.png). The README and tour reuse the same Today file. | Inspect both rendered pages whenever the shared artwork changes. |
| Other documentation images | Task editor and phone journal editor show focused content. GitHub clone, feature request, clone-and-test and native build output show tooling. None of these six contains a visible Kritado logo. | Retain these images unless their underlying workflows change. |
| Help, research and GitHub surfaces | The settings guide, public privacy policy and support README are text-only. The old pine-and-cream references below document release 1.8.0. The original UI research also discussed pine as a proposed selection color. GitHub supplies its own repository social preview. | Use the current master for new brand graphics. Preserve historical verification as dated evidence. [Privacy page](https://ashwinraghavendra.github.io/kritado-privacy/) · [Support](https://github.com/AshwinRaghavendra/kritado-support) · [UI research](research/ui-ux-design.md) |

### GitHub Pages and in-app screens

The initial audit of deployment `5613fe3` covered 1280 × 850 in light mode and 390 × 844 in dark mode. The landing page displayed Curled Pages at both widths, and both pages specified the master SVG as their favicon. [Live demo](https://ashwinraghavendra.github.io/kritado/) · [Pages workflow](../.github/workflows/demo.yml)

| Surface | What was found | Next update |
| --- | --- | --- |
| Desktop sample | The sidebar showed Curled Pages on Today, Inbox, a named list, Calendar month/week and its Journal layer, the journal timeline and journal editor. Search, Overview, Settings and the task editor use the shared shell or an overlay. | Exercise the same routes in the packaged hosts and check newly captured screenshots at normal display size. |
| Phone sample | In the audited deployment, **Exit sample** hid the mobile brand throughout the workspace. The updated header shows the existing Curled Pages mark and keeps the exit link accessible. | Verify the mark and exit link together at narrow widths and with larger text. [Demo style](../trial/style.css) · [Shell style](../app/app.css) |
| Secondary screens and appearance | Quick Add, task templates, Completed, Trash, Welcome, Settings guide, privacy policy, Journal Gallery, Daily review and Share tasks preview contained no separate legacy logo. Saving high contrast in the desktop sample retained the approved mark. | Recheck native-only prompts and secondary screens on installed builds. |
| Export and other shared routes | The checklist image generated in the demo had the approved mark. All 1,156 pixels of its 34 × 34 logo matched the master rendered at that size. The demo stops before the native file handoff. Source review found two shared app-identity elements, the rail and mobile header. Filters, planning, history, backup/import and sync use this shell or its shared dialog. Print layouts render document content. | Verify the saved PNG and native print/share previews on each host. Keep functional task and journal symbols recognizable. [Shell](../app/index.html) · [Screen and export code](../app/app.js) |

### Installed apps, packages and stores

| Platform | Evidence on November 29 | Remaining verification |
| --- | --- | --- |
| Windows | The installed MSIX is **2611.29.43.0**. Its 44, 50 and 150 px assets and the 32 px icon extracted from its executable show Curled Pages. The visible window belonged to portable **1.15.0**, whose packaged SVG is pine and cream. Forms, tray, Jump Lists and widget windows derive their mark from their executable. Reminder and focus balloons request Windows' information symbol. | Verify which executable a pinned shortcut opens. Walk the installed Store build after an in-place update and check Start, taskbar, tray, reminder, task and sticky widgets, and incoming share. |
| Android | The signed **2611.29.43** AAB contains the master and its seven foreground paths, including the monochrome glyph. The foreground emulator app was local build **2611.28.42**. Its header visibly displayed the retired white checkbox. | Check the signed build on one device, including splash, launcher and themed icon, shortcuts, notification, Quick Settings tile, share target, widget gallery and pinned widgets. Record the installed package and version with the screenshots. |
| iPhone and iPad | The tracked 1024 px AppIcon visually matches Curled Pages. The shared WebView loads the common mark. WidgetKit uses action symbols for adding a task, writing and sticky notes. | On the Mac and physical device, verify the signed build's Home Screen, launch and app switcher, shared screens, widgets, notifications and share extension after an upgrade. |
| Store listings | The Play listing last inspected showed the older green app icon and banner. The prepared replacements are separate from the signed AAB. Microsoft can use a separate listing tile, and App Store Connect renders artwork from its selected build. | Recheck all three listing previews for the intended version, including screenshots and feature graphics. Their current publication status was outside this audit. |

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
