# Map: assistant notices

Checked against: `fa073ec815d6dca839bf80b7d9cdac625a4e2d44` (origin/main); line pointers checked at worktree HEAD `04c959eb0d64d102890200415d16fafdaf894244`, whose only diff from origin/main is `docs/plans/package-finish-notices/IDEA.md`.
Files covered: `viewer/app/assistant-notices.js`, `viewer/app/state.js`, `viewer/app/chat.js`, `viewer/app/routes.js`, `viewer/app/status.js`, `viewer/test/assistant.test.js`.

```text
source thread save or updateThread -> settings lock -> derive(previous, next, assistant on?)
  -> done / needs / stalled entries appended to thread._assistant_notices in the same atomic write
assistant chat read -> gather _assistant_notices from every thread -> sort by time, id -> render
public thread payloads (list, detail, any JSON response) -> strip the two notice fields
```

Notices are derived, not posted: no card, queue entry or model turn is involved. `derive(before, after, enabled, now)` runs inside `State.save` and `State.updateThread`, the two write paths every hub mutation uses, each inside the settings file lock so admission is serialized against durable assistant-setting changes; `enabled` is `settings.assistant === 'on'` read at that moment (`viewer/app/state.js:153-170`, `viewer/app/state.js:172-190`, `viewer/app/state.js:268`, `viewer/app/assistant-notices.js:18`). Entries and per-thread episode dedupe state live on the source thread as `_assistant_notices` and `_assistant_notice_episodes`, written in the same atomic file write as the qualifying change (`viewer/app/assistant-notices.js:66-67`, `viewer/app/state.js:162`, `viewer/app/state.js:184`); thread normalization leaves both fields alone (`viewer/app/state.js:57-77`).

An entry's id is the sha256 of `[thread id, key]`, so re-deriving the same transition is a no-op (`viewer/app/assistant-notices.js:25-27`). Keys in use: `done:<card id>`, `needs:<sorted card ids>`, `wait:<session>:<category>`, `failed:<session>`, `pause:<session>:<episode n>` (`viewer/app/assistant-notices.js:32`, `:47`, `:55-58`, `:63`).

## What qualifies today

Derivation only compares an existing previous record with the new one, and skips assistant and project-lead conversations, archived and handed-off threads, threads mid-handoff-operation, and unopened stubs (`viewer/app/assistant-notices.js:29`). Three notice families exist:

- **Done.** A newly current done card on an ordinary thread adds "Lead posted Done" (`viewer/app/assistant-notices.js:31-32`, boundary from `viewer/app/status.js:32-46`). Package coordinators are excluded from this family by `!after.package`; package members are ordinary threads here and do get Done notices (`viewer/app/assistant-notices.js:31`; fixture `viewer/test/assistant.test.js:795-801`). There is no merged notice and no package-completion notice: setting `merge_noticed_url` and adding a `merged` card, reaching `finished_at`, and posting `package_done` all record nothing (`viewer/test/assistant.test.js:800-801`, `viewer/test/app-packages.test.js:419`).
- **Needs you.** Newly actionable card IDs from `collectNeeds` (`viewer/app/status.js:6-20`), deduplicated per card and, for waiting-session blockers, per session+blocker-type episode; several new requests in one save combine into one entry with the first title and a count (`viewer/app/assistant-notices.js:33-48`). System needs cards map to fixed reason labels (`viewer/app/assistant-notices.js:6-9`).
- **Stalled.** Lead startup waits by reason category, a recorded failed/non-live lead start (distinguishing definite from uncertain), and the start of each usage-limit pause episode, with resume detected from sent history (`viewer/app/assistant-notices.js:49-64`).

Entries are retained on the source thread through archive for chat history; the archive transition itself derives nothing because archived threads are skipped (`viewer/app/assistant-notices.js:29`).

## Projection and privacy

The assistant thread's chat assembles entries from every thread, sorts by `at` then id, and renders them with the existing chat items (`viewer/app/chat.js:155-161`). The two storage fields are stripped from the public thread in chat assembly (`viewer/app/chat.js:187-188`), from lean and full list records (`viewer/app/routes.js:953-954`), from the detail payload (`viewer/app/routes.js:1212`), and from every JSON response by a global replacer that also drops consultation entries (`viewer/app/routes.js:44`).

## Focused fixtures

`viewer/test/assistant.test.js`: durable recording through both write paths (`:691`), wait/failure/replay/pause recorded once (`:717`), archived-source projection and public hiding (`:741`), settings-lock ordering with concurrent saves (`:764`), boundary exclusions including coordinators and handoff imports (`:784`), retention across hub restart while busy or stopped (`:817`).

Not checked: the browser rendering of notice rows (`viewer/pages/thread.js`, `viewer/pages/assistant-popup.js` unread/seen handling), consultation internals, and every status.js edge beyond what derive calls.
