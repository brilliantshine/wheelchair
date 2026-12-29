# Split app sessions: partial map

Checked against `420b4c51699f62dc876ee6b658d4446a2c0179b9` (origin/main). This is not yet sufficient to choose ownership of every shared state field.

A start reserves and saves its session before the machine call. An input is queued, normally saved, then delivered; retries reconcile saved receipts and deferred completions before scheduling more work. Machine events update the same session and thread and save before the final delivery pass (`viewer/app/sessions.js:1450`, `viewer/app/sessions.js:1816`, `viewer/app/sessions.js:5836`, `viewer/app/sessions.js:4693`).

```text
start -> save reservation -> machine -> settle
input -> queue -> save -> deliver -> machine -> result/event -> save
                           ^                      |
                           +--- retry/reconcile --+
```

- [Declaration inventory](../../maps/split-app-sessions-inventory.md) contains mechanically extracted ranges and the repo's own function-size calculation. `event` has 893 own lines; `startSessionAttempt` 276, `deliver` 268, `deliverEnrolled` 203, `applyEnrolledResult` 158, `applyLegacyResult` 213, and `sessionRequest` 147. `pollDead` has only 16 own lines because its large nested callbacks are subtracted; its total span is 154 lines (`viewer/app/sessions.js:5526`, `test-support/code-size.js:98`).
- [Selected runtime state and ordering](../../maps/split-app-sessions-runtime.md) records module-lived registries, a preliminary event walk, selected cycles, and queue/recovery evidence. Its ordering evidence is partial.
- [External users, loading, test picker and clashes](../../maps/split-app-sessions-external.md) records current imports, export substitutions and the open PR #437 touching the same delivery paths. Its mechanically extracted consumer index needs manual confirmation.
- Size limits are measured against main, including a same-name move allowance for an existing oversized function; a new file over 1,000 lines does not get that allowance (`CONTRIBUTING.md:79`, `docs/plans/lint-and-size-limits/PLAN.md:78`).
- The finished machine split plan discovered that its initial map left load cycles, external users and route order to be traced during planning; its picker needed an explicit entry, and its comparison and prototype identity had to account for test stubs (`docs/plans/split-machine-service/PLAN.md:29`, `docs/plans/split-machine-service/PLAN.md:203`, `docs/plans/split-machine-service/PLAN.md:220`). It also corrected source-text and router references during implementation (`docs/plans/split-machine-service/COMPLETION.md:33`, `docs/plans/split-machine-service/PLAN.md:380`).

## Not checked

- Declaration responsibilities and every export individually; complete shared hub/thread/session state creators, readers, writers and clearers; all call edges and cycles.
- Full ordered `event` branches, awaits, saves, side effects and shared locals; ordered walks of every other large function and their test coverage.
- Every ordering rule and its enforcing test; all test and script source references, installer/update/handoff/cache file enumeration; all indirect and dynamically passed exports.
- All named pre-existing maps and their covered-file diffs against origin/main; remote branches outside the four paths in the external map. Existing maps with changed covered files cannot be assumed current.
