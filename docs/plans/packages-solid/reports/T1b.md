# T1b — handoff package fix-ups

## Changes

- `viewer/app/handoff.js`: member export now remembers the coordinator and repository inside the member lock, returns `{ bytes, filename }` unchanged, then queues a best-effort coordinator stamp after the member lock is released. The coordinator update checks `ownedHere`.
- `viewer/app/handoff-ops.js`: import/undo package catch-up is best effort; failures are swallowed so they do not fail the completed request.
- `machine/API.md`: moved the slugless status/inspect note to the end of the Handoff actions section.
- `viewer/test/app-handoff.spec.js`: removed the `/tmp/t1-logs/slugless-coordinator.png` screenshot line.
- `viewer/test/app-handoff.test.js`: added a held-coordinator-lock regression test and a coordinator-lock barrier for repository stamp assertions.

## Tests

- Brief item 5: `member export resolves before a held coordinator lock and stamps its repository after release` — `viewer/test/app-handoff.test.js`. Temporarily restored the old in-lock stamp and observed this test fail with `member export waited on coordinator lock`; restored the fix and the requested suite passed.

## Validation

`node --test viewer/test/app-handoff.test.js viewer/test/app-handoff-import.test.js viewer/test/app-handoff-ops.test.js viewer/test/app-handoff-restart.test.js`

```text
exit 0
# tests 105
# pass 105
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 11752.72586
```

`npm --prefix viewer run test:browser -- app-handoff.spec.js`

```text
exit 0
18 passed (27.4s)
```

## Choices

none
