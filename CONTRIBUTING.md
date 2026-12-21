# Contributing to Kritado

For a bug report, include the platform, app version or commit, steps to reproduce, and expected and actual behavior. For a feature request, describe the task you want to complete and an example of the desired result. Use sample tasks and journal entries in screenshots. [Open an issue](https://github.com/AshwinRaghavendra/kritado/issues/new/choose)

Report suspected vulnerabilities and exposures of private content through the project's security reporting channel. [Security policy](SECURITY.md)

## Pull requests

1. Fork the repository and create a topic branch from `main`. [Run Kritado from source](README.md#run-from-source)
2. Describe the expected behavior and keep changes focused. After implementing, run `npm test` and exercise the changed behavior on each available platform. List platforms you could not check.
3. Open a pull request against `AshwinRaghavendra/kritado` on `main`. Describe the change, link any related issue, and list the checks you ran.

## Check the experience

For documentation edits, run the [guide and link checks](docs/reliability.md#regression-checks-for-daily-use). GitHub selects the checks from all files changed in the pull request. Editing help that ships in the app also triggers platform checks.

For a change to navigation or controls, run `npm run test:browser` after following the [browser setup instructions](README.md#run-from-source). Check phone and desktop layouts, keyboard focus, Back, Cancel and a saved change after reopening. Use fictional data throughout. Browser tests cover the shared interface. Platform pickers, widgets, local storage and notifications need checks on the affected device.

For updates to attachments, backup or sync, follow the [offline reliability checks](docs/reliability.md). Include an interrupted transfer, a retry and an export you can restore. Compare the recovered file contents and links as well as the item count.

When adding or renaming a feature, update its in-app lesson in `app/guide-tasks.js`, `app/guide-journal.js` or `app/guide-platform.js`. Check the named controls in each supported workspace and platform. Run `npm test` to verify tutorial links and visibility.

Keep the [illustrated user guide](docs/guide/README.md) and interactive examples aligned with those labels. [Rebuild the sample and refresh affected screenshots](docs/guide/maintaining.md) using fictional data. Include which example you tried, what you expected and what appeared in the pull request.

For each new or changed setting, update its explanation in `docs/settings-guide.html`. Keep it brief and visible beside the control and in its choice picker. Check both at phone width and verify that screen readers can reach the description.

Use the same symbol for an action in the app and its widgets. Keep a visible label on navigation items and an accessible name on icon-only buttons. The build bundles the symbols for offline use. [Interface icons](app/ui-icons.svg) · [Icon licenses](app/Lucide-LICENSE.txt)

## Review and licensing

The maintainer merges accepted changes after the repository checks pass. Contributions to the project are licensed under MPL-2.0. Identify third-party material and preserve its license and attribution notices. [License](LICENSE) · [Brand policy](BRAND.md)
