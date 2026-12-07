# Remediation 2

Attempt 2 passed on `698d5476f710ee927620d00a98b8e71a16ccb659`. While its
pre-push run was waiting for the repository lock, the starter checked mock Hubs
in other viewer suites and reproduced two failures on that commit:

- `viewer/test/app-questions.test.js`, “agents hides raw activity state” —
  `TypeError: hub.pollingThreads is not a function`.
- `viewer/test/app-slug.test.js`, “target PR threads never discover a local
  plan” — `TypeError: hub.pollingThreads is not a function`.

The queued run for that commit was cancelled before any suite started.
The tests need the same read-only polling interface now used by Agents and Features.

## T6 — Update Agents and Features test doubles

Supply actual compact projections through `pollingThreads` in the affected
fixtures. Preserve the existing assertions. No production changes.

Validation: `npm --prefix viewer test -- test/app-questions.test.js test/app-slug.test.js`.
