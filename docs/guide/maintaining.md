# Refresh the guide and sample

The six user chapters in this folder are the source for GitHub and the searchable guide on Pages. The browser sample runs the shared interface with an in-memory bridge. It has no provider credentials, device database or analytics.

## Preview locally

From the repository root with Node.js 24 and Python 3 installed, run the following commands.

```sh
npm run build:trial
python -m http.server 8080 --bind 127.0.0.1 --directory .build/trial
```

Open the [homepage](http://127.0.0.1:8080/index.html), [guide](http://127.0.0.1:8080/guide.html) and [sample](http://127.0.0.1:8080/sample.html). Stop the server with Ctrl+C. Serve only the generated directory. Pages builds that same directory from main. Leave generated files out of Git.

## Change a workflow

1. Confirm the intended behavior, actual labels, supported platforms, entry point and result in the app. Include cancellation, recovery and any irreversible effect.
2. Update the corresponding chapter here. Use one line per paragraph or list item, numbered steps for a sequence, bullets for choices, bold for controls and code formatting for literal values. Use a single title, unique second- and third-level headings, sibling guide links and standalone Markdown images with descriptive alt text. The static generator supports that subset. Use the relative path from the chapter to its screenshot.
3. For an interactive example, register a short ID, explanation and fixed launch controls in [tours.js](../../trial/tours.js). Keep sample data in [workspace.js](../../trial/workspace.js). Never pass arbitrary URL parameters to the app or simulate successful OS or cloud actions. Link to the example from the relevant guide. The generator converts the public sample URLs to local paths for preview and forks.
4. Keep the native help in the relevant [Tasks](../../app/guide-tasks.js), [Journal](../../app/guide-journal.js) or [platform](../../app/guide-platform.js) lesson. Update [inline setting descriptions](../settings-guide.html) beside the controls. The screenshot collection stays outside installed packages.
5. After implementing a change, check its final screen in [the browser suite](../../scripts/verify-illustrated-guide-browser.js). Verify imports with the app's parsers. Use only invented names, content and files.

## Reproduce the screenshots

Use a checkout with the existing screenshot files for the first build. Install the locked development dependencies and a Playwright browser. The following example uses Chromium.

```sh
npm ci
npx playwright-core install chromium
npm run build:trial
node scripts/guide/capture.mjs
npm run build:trial
npm test
npm run test:browser
```

To use an existing Edge installation, skip the browser download and set the environment variable `KRITADO_BROWSER_CHANNEL` to `msedge` for capture and browser tests. The capture script uses Playwright in temporary browser contexts, serves resources from the generated folder and blocks outside requests. It does not use a personal browser profile. It fixes the date and uses phone and desktop viewports. Line wraps and time labels can differ across browser and operating system versions.

For a smaller change, pass just the series you need. For example, `node scripts/guide/capture.mjs journal settings` refreshes the journal, calendar, settings and data images. The other series are `start`, `tasks` and `overview`. Overview contains the six README and quick-reference images. Refresh it whenever the header or sample layout changes.

Check each changed PNG for clipping, stale prompts, unintentional highlights and private information. Native-only illustrations use the installed layout with a synthetic in-memory bridge. Mark them as previews. Verify system dialogs, sharing, sync and native restore separately on the relevant devices. Rebuild after capture so the website receives the new files.

## Before publishing

Check deep links, guide search, keyboard navigation, enlarged images, empty search results and narrow screens. Open the practice files, review their contents and confirm the selected list or chapter appears. Refresh the sample and verify changes disappear. Confirm links to the public support and privacy pages. The Pages workflow publishes the generated site only from main.
