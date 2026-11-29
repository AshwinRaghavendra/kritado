# Contributing to Kritado

You can suggest a feature, report a bug, improve a guide or submit a code change. The repository is private. Sign in with the GitHub account that has access to use its issue forms and pull requests. If your account cannot open the repository, use the contact through which you received your invitation to ask the maintainer for access.

| What would you like to do? | Where to start |
| --- | --- |
| Propose a change to how Kritado works | [Feature request](https://github.com/AshwinRaghavendra/kritado/issues/new?template=feature_request.yml) |
| Report a broken or unexpected behavior | [Bug report](https://github.com/AshwinRaghavendra/kritado/issues/new?template=bug_report.yml) |
| Report a suspected vulnerability or exposure of private content | [Security policy](SECURITY.md) |
| Get the app running locally | [Build your own app](docs/build-your-own-app.md) |

## Request a feature

1. Search open **and closed** issues for the task you want to accomplish. If someone has described it, add the device, use case or constraint that their example missed. [Search Kritado issues](https://github.com/AshwinRaghavendra/kritado/issues?q=is%3Aissue)
2. Choose **Issues → New issue → Feature request**. Give the issue a title that describes the outcome. “Include task steps when printing a list” tells a reader where to look and why.
3. Explain what you do today and what makes it difficult. Name the platform if it matters. Include one example with invented content that the maintainer could use to decide whether a change works.
4. Submit the issue and follow the conversation there. The maintainer may ask for a smaller example, point you to an existing feature, or agree on the expected behavior before implementation.

The live form asks about the problem and a result someone could verify. Its placeholder text uses a packing-list example.

![Kritado’s GitHub feature request form showing the title, current workflow and desired outcome fields](docs/images/guide/feature-request.png)

**Example request**

> **Include task steps when printing a list**
>
> I print my packing list on Windows before a trip. I want “Pack camera” to print with the steps “Charge battery” and “Format card” underneath. I currently copy those steps onto paper. I’d like a choice when printing because I also use the same list as a one-page overview.
>
> I’d verify this by previewing the list once with steps included and once with steps omitted. Each preview should reflect that choice, and the original task should keep both steps.

## Report a bug

Choose **Issues → New issue → Bug report**. Include the platform, OS version, Kritado version or source commit if known, the shortest sequence that reproduces the problem, and what you expected to see. Distinguish a browser trial from an installed app. For reminders or calendar dates, include the time zone. For sync, say which device changed first and when each reconnected.

A useful sync report might say, “On Windows I changed the note on a sample task while offline. On Android I completed that same task. Both devices showed a successful sync after reconnecting. The task was complete on both, but Windows showed the previous note.” Someone can recreate that sequence using a blank workspace.

Use synthetic tasks and journal entries for screenshots. Crop account names, notifications and unrelated windows. If your evidence includes credentials, another person’s data or a way to expose private content, use the security reporting instructions. If GitHub’s private reporting button is unavailable, open a blank issue asking for a private contact and share technical details only in that channel. [Security policy](SECURITY.md)

## Prepare and submit a pull request

1. For a new feature or a change to stored data, describe the expected behavior in an issue before investing in implementation. Include one acceptance example. For a small fix, the pull request itself can record the expected behavior.
2. Work on a branch in a clone you can push to. If you use a private fork, set its repository as your push destination. Check the destination before publishing your branch. The local setup guide covers the clone and platform build commands. [Build your own app](docs/build-your-own-app.md)

   ```bash
   git remote -v
   git switch -c improve-print-preview
   ```

3. Make a focused change. Run the offline regression suite from the repository root using Node.js 24, then verify the acceptance example on each affected platform you can test. For Android, use one device or emulator and preserve its existing data. [Android testing instructions](AGENTS.md)

   ```bash
   npm test
   ```

4. Review the files you changed, commit them, then push the branch to your fork or authorized remote. On GitHub choose **Compare & pull request**. Select `AshwinRaghavendra/kritado` and `main` as the base, and your feature branch as the head.
5. In the description, link the issue and list the behavior before and after, the commands and platforms you verified, and any device or scenario you could not check. For a visual change, include a screenshot with sample data. For a change to data formats, explain how existing workspaces open and sync.
6. Check the **Source checks** result on the pull request. It scans history for secrets, checks the Android wrapper, runs the offline suite and audits release dependencies. If a run is waiting for maintainer approval, leave the pull request open for review. [Workflow definition](.github/workflows/security.yml)

## Contribution terms and releases

By submitting code for inclusion in Kritado, you license your contribution under MPL-2.0. You retain copyright in your work. If you include third-party material, identify its origin and license in the pull request and preserve its notices so the maintainer can review it. [License](LICENSE)

Only **AshwinRaghavendra**, the upstream repository owner, merges into `main` and publishes official Kritado builds. You may distribute an independently branded fork, including a paid app, under the applicable licenses. You can keep your own changes private until you distribute them. Sending a pull request is optional. [Brand policy](BRAND.md) · [Fork distribution guide](docs/build-your-own-app.md#make-an-independent-app)
