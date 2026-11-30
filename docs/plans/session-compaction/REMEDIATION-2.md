# Remediation 2 — session-compaction

Attempt 2 verified commit: `173c6cfca3182b7dd3850d4f4c1a2c438d56afb5`
Verifiers: `wc-d1205f545b2a-verifier-3` (Claude, PASS), `wc-d1205f545b2a-verifier-4` (GPT, FAIL — 1 new gap; both Attempt 1 gaps verified fixed).

## Gaps (verbatim)

- `GAP: Spec §§4–5, stopping during compaction — The machine stops the session, but the hub returns machine timeout after five seconds and still shows the session as ready. The stop request holds the thread lock while waiting for the machine, which waits for a compact-ended callback that needs the same lock. The comparison commit stopped the same fixture successfully. [Machine stop](machine/service.js:1597) · [Hub stop](viewer/app/sessions.js:934)`

## Remediation tasks

### R2-1 (GAP 1 — deadlock when stopping a compacting session)
- **Provider / tier:** `--provider gpt --tier standard` (same provider that built T3/T4)
- **Ownership boundary:** `machine/service.js`, `machine/API.md`, `viewer/app/sessions.js`, `machine/test/session-compaction.test.js`, `viewer/test/app-compaction.test.js`, `docs/plans/session-compaction/reports/R2-1.md`
- **Fix:**
  - In `machine/service.js`, add `{ wait = true } = {}` to `finishCompaction(session, ok, error, { wait = true } = {})` so `stop()` and `stopFatal()` pass `{ wait: false }`, clearing `session.compacting = null`, stopping the watcher, persisting sessions, and dispatching `this.emitEvent(...)` via `setImmediate(...)` instead of awaiting the hub callback while `DELETE /v1/sessions/:name` is in flight.
  - In `viewer/app/sessions.js` (`stopSession()`), clear `target.compacting = false; delete target.compacting_since;` alongside marking the session stopped.
  - In `machine/API.md`, note `{ ok: true, compacting }` on `POST /v1/sessions/:name/keys`.
  - Add a regression test proving stopping a compacting session while `hub.withThread` is held completes cleanly without timing out and leaves the session stopped with `compacting` cleared.
- **Validation:** `node --test viewer/test/app-compaction.test.js machine/test/session-compaction.test.js machine/test/name-guard.test.js`
