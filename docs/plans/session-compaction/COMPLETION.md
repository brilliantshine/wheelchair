---
slug: session-compaction
date: 2026-11-30
implemented-by: standard (gpt / gpt-6.1-terra: T1, T3, T4, R1-1, R1-2, R2-1; claude / claude-sonnet-5-5: T2) + light (gpt / gpt-6-luna: R3-1)
verified-by:
  - round: 1
    lane: claude / claude-opus-5-5
    checks: standard (gpt / gpt-6.1-terra; claude / claude-sonnet-5-5)
  - round: 1
    lane: gpt / gpt-6.2-sol
    checks: standard (gpt / gpt-6.1-terra; claude / claude-sonnet-5-5)
  - round: 2
    lane: claude / claude-opus-5-5
    checks: standard (gpt / gpt-6.1-terra; claude / claude-sonnet-5-5)
  - round: 2
    lane: gpt / gpt-6.2-sol
    checks: standard (gpt / gpt-6.1-terra; claude / claude-sonnet-5-5)
  - round: 3
    lane: claude / claude-opus-5-5
    checks: standard (gpt / gpt-6.1-terra; claude / claude-sonnet-5-5)
  - round: 3
    lane: gpt / gpt-6.2-sol
    checks: standard (gpt / gpt-6.1-terra; claude / claude-sonnet-5-5)
  - round: 4
    lane: claude / claude-opus-5-5
    checks: standard (gpt / gpt-6.1-terra; claude / claude-sonnet-5-5) + light (gpt / gpt-6-luna)
  - round: 4
    lane: gpt / gpt-6.2-sol
    checks: standard (gpt / gpt-6.1-terra; claude / claude-sonnet-5-5) + light (gpt / gpt-6-luna)
---

# Completion Report — Session compaction settings

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| §1 `capabilities.runtimeCompact` in contract + `submitBaseline` requirement | this run | `connectors/contract.js:18,28` | `node --test machine/test/connectors-contract.test.js` |
| §1 `settings.compaction` manifest validation + manifest declarations (`agy`, `claude`, `codex`, `kimi`, `pi`) | this run | `connectors/contract.js:49`, `connectors/agy/manifest.js:11,37`, `connectors/claude/manifest.js:11,37`, `connectors/codex/manifest.js:10,37`, `connectors/kimi/manifest.js`, `connectors/pi/manifest.js` | `node --test machine/test/connectors-contract.test.js` |
| §1 Regenerated `connectors/registry.json` + `connectors/README.md` docs | this run | `connectors/registry.json`, `connectors/README.md` | `node connectors/export.js --check` |
| §1 Contract test updates (idle-state fixture + new `runtimeCompact` / `settings.compaction` tests) | this run | `machine/test/connectors-contract.test.js` | `node --test machine/test/connectors-contract.test.js` |
| §1 Zero hardcoded provider/CLI names outside `connectors/` | this run | All `viewer/app/`, `viewer/pages/`, `machine/` changes use `connectors.*` / `window.WHEELCHAIR_TOOLS` | `node --test machine/test/name-guard.test.js` |
| §2 Settings schema, defaults, normalization, and `describe()` snapshot | this run | `viewer/app/settings.js:67-73,348,601,616` | `node --test viewer/test/app-settings.test.js` |
| §2 `PUT /settings/preferences` `compaction_limits` validation & partial merge + `viewer/app/API.md` | this run | `viewer/app/routes.js:612-621,658`, `viewer/app/API.md:50,55` | `node --test viewer/test/app-settings.test.js` |
| §2 Settings UI Session compaction block, shorthand parsing, diff-only save, draft/live-refresh protection | this run | `viewer/pages/settings.js:13,33,76,240,286,326,391,440,2160-2161,2704-2786` | `npm --prefix viewer run test:browser -- app-settings.spec.js` |
| §3 Hub -> Machine `compaction_limit` payload for `mode === 'launch'` only | this run | `viewer/app/sessions.js:412` | `node --test viewer/test/app-compaction.test.js` |
| §3 Machine `startOptions` validation, `startIn` persistence, `runSwitch` preservation | this run | `machine/service.js:232-234,886` | `node --test machine/test/session-compaction.test.js` |
| §3 Claude `--autocompact` and Codex `-c model_auto_compact_token_limit=...` launch flags | this run | `connectors/claude/machine.js:86`, `connectors/codex/machine.js:164` | `node --test machine/test/char-lib-argv.test.js machine/test/char-redaction.test.js machine/test/session-compaction.test.js` |
| §4 Antigravity `contextTokens`, `onTurnEnded`, `compactCommand`, `compactReady`, `compactAccepted`, `compactState` | this run | `connectors/agy/machine.js:219-301`, `machine/service.js:1925` | `node --test machine/test/agy-submit-recovery.test.js machine/test/session-compaction.test.js` |
| §4 `POST /v1/sessions/:name/compact`, `watchCompaction`, cancellation (`Escape`+`C-u`), restart recovery, isolation guards (`runSubmit`, `raw`, `idleTurnState`, `hook` live & spooled) | this run | `machine/service.js:487-491,1214,1322,1375-1481,1507,1574-1577,1596,1897-1914,2621,2784`, `machine/API.md:21` | `node --test machine/test/session-compaction.test.js` |
| §4 Hide bare `/compact` with empty replies in `parseAgy` | this run | `connectors/agy/hub.js` | `node --test viewer/test/app-chat.test.js` |
| §5 Hub `isCompacting` (300s timeout), `held()`, `deliver()` silent 409 re-arm, `sendNow` 409 | this run | `viewer/app/sessions.js:21,561-574,596-601,637` | `node --test viewer/test/app-compaction.test.js` |
| §5 Hub async `setImmediate` `requestCompact` (`hub.call` outside `hub.withThread`), loop guard, `compact-ended` delivery | this run | `viewer/app/sessions.js:669-689,773,780-784,814-828` | `node --test viewer/test/app-compaction.test.js` |
| §5 `/keys` route skips `turn_ended = false` while `isCompacting` (no hub-side block) | this run | `viewer/app/routes.js:1070-1074` | `node --test viewer/test/app-compaction.test.js` |
| §5 `quiet.checkQuiet` skips sessions while `isCompacting` | this run | `viewer/app/quiet.js:37,40` | `node --test viewer/test/app-quiet.test.js` |
| §5 `term-view.js` `sendKey()` increments `generation` in `catch` to abort paste burst on 409 or network error | this run | `viewer/pages/term-view.js:101-104` | `npm --prefix viewer run test:browser -- app-views.spec.js` |

## Deviations from plan

None. (`viewer/app/API.md:50,55` was also updated to document `compaction_limits` on `GET /settings` and `PUT /settings/preferences`.)

## Routers

None — this change moved no ownership and no router (`AGENTS.md`, `viewer/AGENTS.md`, `machine/AGENTS.md`) needed structural updates. `connectors/README.md`, `machine/API.md`, and `viewer/app/API.md` were updated for the new capability, manifest field, machine route, and settings field.

## Validation evidence

All task-level targeted validations from Spec §7 were re-run by the sub-lead on each merged branch:

1. **T1 (`connectors/export.js --check`, contract/name-guard/argv/redaction/agy-submit-recovery, `app-chat.test.js`):**
   - `node connectors/export.js --check` -> exit 0
   - `node --test machine/test/connectors-contract.test.js machine/test/name-guard.test.js machine/test/char-lib-argv.test.js machine/test/char-redaction.test.js machine/test/agy-submit-recovery.test.js` -> 23 passed, 0 failed
   - `node --test viewer/test/app-chat.test.js` -> 30 passed, 0 failed
2. **T2 (`app-settings.test.js`, `name-guard.test.js`, `app-settings.spec.js`):**
   - `node --test viewer/test/app-settings.test.js` -> 32 passed, 0 failed
   - `node --test machine/test/name-guard.test.js` -> 2 passed, 0 failed
   - `npm --prefix viewer run test:browser -- app-settings.spec.js` -> 228 passed, 2 skipped, 0 failed (Chromium + Firefox)
3. **T3 (`char-lib-argv`, `char-redaction`, `agy-submit-recovery`, `session-compaction`, `name-guard`):**
   - `node --test machine/test/char-lib-argv.test.js machine/test/char-redaction.test.js machine/test/agy-submit-recovery.test.js machine/test/session-compaction.test.js machine/test/name-guard.test.js` -> 26 passed, 0 failed
   - Re-ran `node --test machine/test/session-compaction.test.js` after aligning `compact()` 409 message -> 10 passed, 0 failed
4. **T4 (`app-compaction.test.js`, `app-quiet.test.js`, `name-guard.test.js`, `app-views.spec.js`):**
   - `node --test viewer/test/app-compaction.test.js viewer/test/app-quiet.test.js machine/test/name-guard.test.js` -> 36 passed, 0 failed
   - `npm --prefix viewer run test:browser -- app-views.spec.js` -> 98 passed, 28 skipped, 0 failed (Chromium + Firefox)

## Known gaps / residual risks

- See `PLAN.md` Accepted Risks (5 accepted risks from review rounds 1–6) and Check Once Built #1 (verify first real turn after an Antigravity compaction resumes below the 200k token zone and continues following the session's role instructions).

## Remediation rounds

### Remediation 1 (after Attempt 1 on `07c13599`)

- **R1-1 (GAP 1 — startup spool drain order):** Removed premature `await this.drainSpool('events')` from `init()` in `machine/service.js` and guarded `drainSpool()` with `this.startingUp` until after `this.server.listen(...)` completes, while preserving `prepareOfflineHooks()` before `recoverCompactions()`. Added startup transcript-callback regression test in `machine/test/session-compaction.test.js`.
- **R1-2 (GAP 2 — terminal Enter during idle gate vs cancellation):** `machine/service.js` `raw()` and `POST /v1/sessions/:name/keys` now return `{ ok: true, compacting: Boolean(session.compacting) }`, and `viewer/app/routes.js:1070` skips setting `target.turn_ended = false` only when `sent?.compacting` is true (preserving anti-wedge during cancellation while marking real turns started during the idle gate). Added cancellation and idle-gate regression tests in `viewer/test/app-compaction.test.js`.
- **Validation:** `node --test viewer/test/app-compaction.test.js machine/test/session-compaction.test.js machine/test/name-guard.test.js` -> 20 passed, 0 failed.

### Remediation 2 (after Attempt 2 on `173c6cfc`)

- **R2-1 (GAP 1 — stop-during-compaction deadlock):** Updated `finishCompaction(session, ok, error, { wait = true } = {})` in `machine/service.js` so `stop()` and `stopFatal()` pass `{ wait: false }`, persisting cleared compaction state immediately and deferring `emitEvent` via `setImmediate` so `DELETE /v1/sessions/:name` never deadlocks against the hub's `withThread` lock. Also cleared `target.compacting` / `target.compacting_since` in `viewer/app/sessions.js` (`stopSession()`), updated `machine/API.md` for `/keys` returning `{ ok: true, compacting }`, and added a lock-cycle regression test in `machine/test/session-compaction.test.js`.
- **Validation:** `node --test viewer/test/app-compaction.test.js machine/test/session-compaction.test.js machine/test/name-guard.test.js` -> 21 passed, 0 failed.

### Remediation 3 (after Attempt 3 full-run failure on `72bb1467`)

- **Check Once Built #1:** Verified live during Attempt 3 by `wc-d1205f545b2a-verifier-6` (GPT): in an isolated live Antigravity session with a test role instruction, the hub triggered compaction at 170,465 tokens using the 160k default, and the first real turn after compaction used 12,550 tokens and followed the role instruction.
- **R3-1 (Full-run failure in `machine/test/accounts.test.js:123`):** Updated `stop-role.json` `onTurnEnded` expectation from `{}` to `{ context_tokens: 9430 }` to match Spec §4.
- **Validation:** `node --test machine/test/accounts.test.js machine/test/session-compaction.test.js` -> 25 passed, 0 failed.

### Full run (on verified commit `61b37fbf9dd1235faaf5634130f43927e1aa948e`)

`bash test-support/full-run.sh /tmp/wc-d1205f545b2a-full-run-2` (`summary.txt`):

```text
commit 61b37fbf9dd1235faaf5634130f43927e1aa948e
suite viewer-browser exit 0 seconds 701
suite viewer-node exit 0 seconds 183
suite machine exit 0 seconds 197
suite test-support exit 0 seconds 40
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 28
suite install exit 0 seconds 64
suite sudo-helper exit 0 seconds 10
```
