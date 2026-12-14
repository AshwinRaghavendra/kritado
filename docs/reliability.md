# Data safety and release checks

## Expected behavior

* Saving a draft preserves unrelated edits. If the same field changed elsewhere, the user decides what to keep. A history restore changes only the advertised fields.
* Disconnected devices must reconcile existing records before uploading. A missing batch or unresolved choice must never appear as a completed sync. Permanent deletion removes the payload from current sync state without allowing stale edits to recreate it. Older backups and cloud history are separate copies.
* A device that receives a text-only journal must be able to back up every revision it receives. Excluded files remain local. The record budget uses the same UTF-16 units across native hosts.
* Concurrent Drive setup must converge when there is one populated workspace or only empty workspaces. If independent populated workspaces exist, keep both and require an explicit choice. Only verified, identical content can satisfy a retried upload. A reset is scoped to the confirmed account, generation and immutable file identities.
* Interrupted account setup must leave a visible recovery action. A failed sign-in must not replace a working credential. A pending remote deletion must never prevent local recovery or be reported as finished before it is verified.
* Widgets and notifications respect the selected scope after a change or restore. Share receipts remain retryable until a durable draft exists.
* Calendar, reminders, search, books and bulk actions must agree with their corresponding detail views, including non-Latin text, daylight transitions and month boundaries.

## How to check a change

Use disposable records and a fresh receiver. Compare the full saved result after a reload, including unrelated fields, links and previous versions. Repeat interrupted operations from persisted state. Try both orderings for a race. Check the contents of a restored backup as well as the return status.

Run `npm test` for offline behavior, `npm run test:browser` for browser interactions, and `node scripts/check-media-library.mjs` for the larger synthetic media round trip. Use the unsigned build checks for native code. Provider simulators cannot verify sign-in, hardware behavior, operating-system delivery or real network latency.

On Windows, run `node scripts/check-windows-workspace.mjs` for the native SQLite checks. The CI workflow also compiles the Android Play adapter and unsigned iOS simulator target. A successful source check covers compilation and offline behavior only.
