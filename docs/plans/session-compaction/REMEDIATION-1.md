# Remediation 1 — session-compaction

Attempt 1 verified commit: `07c13599644c685233f69f41d04046ff488d68db`
Verifiers: `wc-d1205f545b2a-verifier` (Claude, PASS), `wc-d1205f545b2a-verifier-2` (GPT, FAIL — 2 gaps).

## Gaps (verbatim)

- `GAP: Spec §4 restart recovery and §6 unsupported connectors — Restarting the machine can lose a spooled Pi verifier report. Startup forwards the event before the transcript endpoint is listening. The hub acknowledged the event after four ECONNREFUSED responses, leaving an empty spool and zero result cards. The comparison commit delivered one result card. [Startup drain](machine/service.js:489)`
- `GAP: Spec §5 terminal input and queue delivery — Pressing Enter on a terminal draft while compaction waits for an idle pane starts a real turn on the machine. The hub keeps the turn marked ended and submits queued chat into the active turn when the compaction request fails. [Terminal route](viewer/app/routes.js:1070) · [Queue release](viewer/app/sessions.js:685)`

## Remediation tasks

### R1-1 (GAP 1 — startup spool drain ordering)
- **Provider / tier:** `--provider gpt --tier standard` (same provider that built T3)
- **Ownership boundary:** `machine/service.js`, `machine/test/session-compaction.test.js`, `docs/plans/session-compaction/reports/R1-1.md`
- **Fix:** Remove the premature `await this.drainSpool('events');` call from `init()` (`machine/service.js:489`) so `init()` runs `prepareOfflineHooks()` and `recoverCompactions()` while `drainSpool('events')` runs only after `this.server.listen(...)` in `start()` (`machine/service.js:2784`). Add a regression test in `machine/test/session-compaction.test.js` proving spooled events are not delivered before the HTTP server is listening (and that offline compaction hooks still prepare before `recoverCompactions()`).
- **Validation:** `node --test machine/test/session-compaction.test.js machine/test/name-guard.test.js`

### R1-2 (GAP 2 — terminal Enter during idle gate vs cancellation)
- **Provider / tier:** `--provider gpt --tier standard` (same provider that built T3/T4), runs after R1-1 merges
- **Ownership boundary:** `machine/service.js` (`raw()` and `POST /v1/sessions/:name/keys`), `viewer/app/routes.js` (`/keys`), `viewer/test/app-compaction.test.js`, `docs/plans/session-compaction/reports/R1-2.md`
- **Fix:** Have `machine/service.js` `raw()` return `{ ok: true, compacting: Boolean(session.compacting) }` and have `POST /v1/sessions/:name/keys` send that response. In `viewer/app/routes.js:1070`, skip setting `target.turn_ended = false` only when `sent?.compacting === true` (i.e. machine is actually in `cancelling` compaction), NOT when `isCompacting(target)` is true on the hub while the machine is still in the idle gate (`sent.compacting === false`). Add regression tests in `viewer/test/app-compaction.test.js` covering both (a) Enter during the idle gate (`compacting: false`) setting `turn_ended = false` so a failed `/compact` does not inject queued chat into the active turn, and (b) Enter during cancellation (`compacting: true`) keeping `turn_ended = true` so delivery is not wedged after `compact-ended`.
- **Validation:** `node --test viewer/test/app-compaction.test.js machine/test/session-compaction.test.js machine/test/name-guard.test.js`
