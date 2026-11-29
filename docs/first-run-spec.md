# Kritado first-run experience

A new, untouched workspace on Windows or Android opens a short, skippable welcome guide. A launch through Quick Add, a widget, or a shared item opens that action directly. Existing workspaces open normally. **Settings → Help & privacy → Welcome guide** can replay the same examples at any time.

| Example | What the user can try |
| --- | --- |
| Capture | Recognize **tomorrow** in **Pick up bread tomorrow** and see the resulting task title and plan date. |
| Plan | Move **Send pricing draft** to tomorrow and see that its deadline and reminder keep their dates. |
| Journal | Turn **Confirm the minimum order** from a journal note about a delayed draft into a follow-up with a reference back to the entry. |

The guide identifies examples as practice. They run entirely in memory and do not add records, schedule reminders, or use network access. The guide works without trying every example. Back moves between guide steps. Close, Skip, Escape, Android Back, and Start using Kritado finish the guide and save a local completion preference. Leaving midway through a process exit can show the guide on the next normal launch.

Verify both layouts at 320 px and desktop width. Check example outcomes, zero example records, dismissal and restart, replay, existing workspaces, and direct Quick Add launch.

## Verification

Windows and Android passed first-launch and Quick Add checks in isolated test workspaces. The guide fit at 320 px and 1,200 px with larger text. The examples added no workspace records. Finishing persisted only the completion preference, and replay restarted the examples. The Android emulator upgraded in place to 1.9.1 and opened the regular app.
