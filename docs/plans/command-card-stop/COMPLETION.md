---
slug: command-card-stop
date: 2026-12-02
implemented-by: "T1: standard / gpt-6.1-terra; T2: standard (effort high) / gpt-6.1-terra; T3: standard / gpt-6.1-terra; T4: standard / gpt-6.1-terra"
verified-by:
  - round: 1
    lane: claude / claude-opus-5-5
    checks: gpt / gpt-6.1-terra
---

# Completion Report — Stop button for running command cards

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| §1.1 `resultOf(entry)` projects `cancelling`, deletes `cancelling` on terminal transitions, tracks `cancellingSent` | this run | `machine/lib/commands.js:9`, `machine/lib/commands.js:28`, `machine/lib/commands.js:65`, `machine/lib/commands.js:75` | `node --test machine/test/commands.test.js` (41/41) |
| §1.2 Process-group boundary and single `SIGTERM` via `cleanup(..., { signalFirst })` | this run | `machine/lib/commands.js:49-53` | `node --test machine/test/commands.test.js` (test 33) |
| §1.3 First-wins `stopReason` (`null \| 'timeout' \| 'cancelled'`), `beginCancel`, `canCancel`, `finalize` | this run | `machine/lib/commands.js:139-165` | `node --test machine/test/commands.test.js` (tests 33–36) |
| §1.4 Serialized `cancel(input)` with 400/409 validation, active cancel, finishing 409, recovery cancel, idempotent terminal reconciliation | this run | `machine/lib/commands.js:106-123` | `node --test machine/test/commands.test.js` (tests 36, 39–40) |
| §1.5 Restart recovery `recover(id, pgid)` reads persisted `cancelling` under lock and omits `output` on `cancelled` | this run | `machine/lib/commands.js:55-66` | `node --test machine/test/commands.test.js` (tests 38–39) |
| §1.6 `tick()` delivers `cancelling: true` on silent running commands and during `recover()` with stale-id guards | this run | `machine/lib/commands.js:167-194` | `node --test machine/test/commands.test.js` (tests 37–38) |
| §1.7 Hub-authorized `POST /v1/commands/cancel` route | this run | `machine/service.js:2909-2913` | `node --test machine/test/commands.test.js` (test 41) |
| §2.1 Hub command state machine (`COMMAND_RANK`, `COMMAND_TERMINAL_STATES`, `validCommandStatus`, `applyCommandState` monotonic `cancelling`, restart-recovery output preservation, `[card <id>] cancelled` lead message) | this run | `viewer/app/cards.js:448-449`, `viewer/app/cards.js:465-510` | `node --test viewer/test/app-command-card.test.js` (42/42) |
| §2.2 Transcript bubble strips partial output for `cancelled` | this run | `connectors/hub-common.js:27` | `node --test viewer/test/app-command-card.test.js` (test 41) |
| §2.3 `MachineClient.commandCancel(machineName, body)` | this run | `viewer/app/machine-client.js:168-186` | `node --test viewer/test/app-command-card.test.js` (test 36) |
| §2.4 `pressCommand` handles `stop` (running check, machine 409 passthrough, 502 retryable error, archive/assistant guards) | this run | `viewer/app/threads.js:434-455` | `node --test viewer/test/app-command-card.test.js` (tests 36–42) |
| §3.1 Thread page running card one-tap `Stop` / `Stopping…` button above live output and `reconcile()` focus preservation | this run | `viewer/pages/thread.js:1015-1039`, `viewer/pages/thread.js:2002-2016` | `npm --prefix viewer run test:browser -- test/app-command-card.spec.js` (46/46 Chromium+Firefox) |
| §3.2 Terminal `Cancelled` rendering with partial output and `Output cut` | this run | `viewer/pages/thread.js:1957-1958`, `viewer/pages/thread.js:2020-2025` | `npm --prefix viewer run test:browser -- test/app-command-card.spec.js` (46/46 Chromium+Firefox) |
| §3.3 `commandPress` `'refreshing-stop'`, failed `stop` retry cleanup, and `poll()` clearing `'refreshing-stop'` and terminal `cardErrors` | this run | `viewer/pages/thread.js:1291-1305`, `viewer/pages/thread.js:2316-2317` | `npm --prefix viewer run test:browser -- test/app-command-card.spec.js` (46/46 Chromium+Firefox) |
| §4.1–4.3 Protocol docs (`cards-lead.md`, `lead.md`, `cards.md`) updated for Stop and Cancelled | this run | `protocol/app/cards-lead.md:334-348`, `protocol/app/cards-lead.md:441-445`, `protocol/app/lead.md:1014`, `protocol/app/cards.md:251` | Verified in `docs/plans/command-card-stop/reports/T4.md` |
| §4.4 API docs (`viewer/app/API.md`, `machine/API.md`) updated for `stop` press and `POST /v1/commands/cancel` | this run | `viewer/app/API.md:23`, `machine/API.md:15` | Verified in `docs/plans/command-card-stop/reports/T4.md` |
| §4.5 User guide (`docs/guide/sudo.md`) updated and scripted `difflib` `Source:` line-number sweep across `docs/guide/*.md` | this run | `docs/guide/sudo.md:15-17` (+ remapped `Source:` lines in `agents-and-models.md`, `asides-diagrams-mockups.md`, `cards.md`, `handoffs.md`, `plan-modes.md`, `review-and-verification.md`) | Verified via `difflib` remap and line-text check in `docs/plans/command-card-stop/reports/T4.md` |
| §5.1–5.3 Automated tests (machine, hub, Chromium+Firefox browser) | this run | `machine/test/commands.test.js:301-405`, `viewer/test/app-command-card.test.js:368-460`, `viewer/test/app-command-card.spec.js:263-391` | All three targeted suites passing |

## Deviations from plan

None.

## Routers

None — this change moved no ownership and no router (`AGENTS.md` / `connectors/README.md`) named a file or role that became false.

## Validation evidence

### Machine command tests (`node --test machine/test/commands.test.js`)
```text
ℹ tests 41
ℹ suites 0
ℹ pass 41
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 9089.683667
```

### Hub command card tests (`node --test viewer/test/app-command-card.test.js`)
```text
ℹ tests 42
ℹ suites 0
ℹ pass 42
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 14254.048598
```

### Browser command card tests (`npm --prefix viewer run test:browser -- test/app-command-card.spec.js`, Chromium + Firefox)
```text
Running 46 tests using 2 workers
  46 passed (1.1m)
```

### Guide `Source:` sweep (`docs/guide/*.md`)
Scripted `difflib` remap from merge-base `1954d23b63506510e9392cb692b10ad3dae3c185` updated `agents-and-models.md`, `asides-diagrams-mockups.md`, `cards.md`, `handoffs.md`, `plan-modes.md`, `review-and-verification.md`, and `sudo.md`. Full verification listing is in `docs/plans/command-card-stop/reports/T4.md`.

### Pre-push full run (`bash test-support/full-run.sh` on `8ab0ebe20b4732a570eaf8d8b46c9c47c47d5e70`)

`summary.txt`:
```text
commit 8ab0ebe20b4732a570eaf8d8b46c9c47c47d5e70
suite viewer-browser exit 1 seconds 695
suite viewer-node exit 0 seconds 156
suite machine exit 0 seconds 203
suite test-support exit 0 seconds 39
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 18
suite install exit 0 seconds 52
suite sudo-helper exit 0 seconds 10
```

All 3 `viewer-browser` failures (out of 2319 tests; 2316 passed, 46 skipped) were confirmed already failing with the exact same error at comparison commit `1954d23b63506510e9392cb692b10ad3dae3c185` (`origin/main`):
1. `[chromium] › test/app-asides.spec.js:51:1 › archiving makes all aside controls read-only and hides creation controls` — `Test timeout of 30000ms exceeded` (`<nav class="col-list" aria-label="Threads">…</nav> intercepts pointer events`, `page.unrouteAll: Target page, context or browser has been closed` at `app-asides.spec.js:87:15`). Reproduced identically on `1954d23b63506510e9392cb692b10ad3dae3c185`.
2. `[chromium] › test/app-hidden-tabs.spec.js:79:1 › an aside poll pauses while hidden, and a closed aside is not polled on show` — `locator.click: Test timeout of 30000ms exceeded` at `app-hidden-tabs.spec.js:94:57` (`<nav class="col-list" aria-label="Threads">…</nav> intercepts pointer events` clicking `Aside 1 ·`). Reproduced identically on `1954d23b63506510e9392cb692b10ad3dae3c185`.
3. `[chromium] › test/app-threads.spec.js:915:5 › phone › S4: a double tap sends one press, and a card answered elsewhere shows answered with no error` — `expect(card.locator('.answered-tag')).toHaveText(/You picked Not quite/)` at `app-threads.spec.js:924:51` received `" Answered"`. Reproduced identically on `1954d23b63506510e9392cb692b10ad3dae3c185`.

## Known gaps / residual risks

Accepted risks from `PLAN.md`:
- Processes that explicitly detach into a separate process group/session (e.g., `setsid`) survive `-pgid` signalling (matches existing command-card contract).
- Service crash in the sub-millisecond window between sending `SIGTERM` and completing the `atomicWrite` rename for `cancelling: true` can report `failed` on restart recovery (rare path).
- Service restart during 10-minute timeout's 10-second kill grace followed by a user Stop press during restart recovery can finish as `cancelled` instead of `failed` (rare path).
- Service crash in the sub-millisecond window after `spawn()` and before `pgid` is persisted leaves recovery with no `pgid` to signal (rare path, pre-existing).

## Remediation rounds

*(None yet.)*
