---
slug: faster-local-tests
date: 2026-11-28
implemented-by: "standard (gpt-6.1-terra): T1, T2, T3, T4, T5, T6; sub-lead: gemini-4-neon"
verified-by:
  - round: 1
    lane: claude / claude-opus-5-5 (verifier)
    checks: standard gpt-6.1-terra (T1-T6)
---

# Completion Report — Faster local test runs across multiple threads

Written for a hostile reviewer: every claim checkable, no claim without evidence. Task reports are in `docs/plans/faster-local-tests/reports/` (`T1.md`–`T6.md`).

Comparison commit (merge-base with `origin/main`): `5d097be234b7ed2f93ef31c4885a56813f217434`.

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| S1.1–S1.5 Full-run admission queue (`flock`, dirty checks before & after wait, `TERM`/`HUP`/`INT` trap before wait, interruptible `sleep 0.5 & wait`, fd 9 closed in children, post-wait `commit` capture & `pid=$$ commit=$commit` holder info, no-`flock` fallback) | this run | `test-support/full-run.sh:26-31` (pre-wait dirty check & stale summary removal), `:36-64` (`stop_run` + `TERM`/`HUP`/`INT` trap), `:66-92` (`flock` queue, holder stderr notice, post-wait dirty check, commit capture, lockfile info), `:110,117` (`9>&-` in children) | `node --test test-support/test/full-run.test.js` (12/12 pass); S6.3 real concurrent `full-run.sh` queue check |
| S1.6 Queue & fallback fixture tests (`full-run.test.js`) | this run | `test-support/test/full-run.test.js:11-56` (copies `node-concurrency.js`, per-fixture lock, clears `WHEELCHAIR_NODE_CONCURRENCY`, shims real node for `node-concurrency.js`), `:82-180` (serial queue + holder PID, queued `SIGTERM`, active `SIGINT`, holder `SIGKILL`, dirty-while-queued exit 2, no-`flock` fallback, `--test-concurrency` & `WHEELCHAIR_NODE_CONCURRENCY` assertions) | `node --test test-support/test/full-run.test.js` (12/12 pass) |
| S1.7 Root `AGENTS.md` queue note | this run | `AGENTS.md:82` | Read & verified |
| S2.1 `test-support/node-concurrency.js` & unit tests | this run | `test-support/node-concurrency.js:5-15` (`chooseConcurrency`, `decide`, CLI print); `test-support/test/node-concurrency.test.js:1-18` (CPU counts, overrides, `viewer/package.json` check) | `node --test test-support/test/node-concurrency.test.js test-support/test/browser-workers.test.js` (7/7 pass) |
| S2.2 Apply `--test-concurrency` to `full-run.sh`, `machine/test/run.sh`, `viewer/package.json` (leaving `pick-tests.js` untouched) | this run | `test-support/full-run.sh:93-98,137,139`; `machine/test/run.sh:13-18` (optional `"$@"` args + unquoted default glob + hooks hash check preserved); `viewer/package.json:7` | `bash machine/test/run.sh machine/test/name-guard.test.js` (2/2 pass); `node --test --test-concurrency=$(node test-support/node-concurrency.js) viewer/test/server-reset.test.js` (5/5 pass); `test-support/pick-tests.js` untouched |
| S2.3 Browser worker cap `6` & `others` fallback comment | this run | `test-support/browser-workers.js:7,56`; `test-support/test/browser-workers.test.js:10-23` | `node --test test-support/test/browser-workers.test.js` (4/4 pass) |
| S2.4 Router & comment updates (`playwright.config.js`, `viewer/AGENTS.md`, `AGENTS.md`) | this run | `viewer/playwright.config.js:9-10`, `viewer/AGENTS.md:62`, `AGENTS.md:28` | Read & verified |
| S3.1 Per-hub isolation of module-level state & sweep timer | this run | `viewer/app/handoff-ops.js:196-203` (`hub.handoffSweepTimer` & `hub.handoffSweepPromise`), `viewer/app/documents.js:52-53` (`clearCache`), `viewer/app/auto-merge.js:11-12,112-117` (`runsByHub` WeakMap + `settled(hub)`), `viewer/app/asides.js:191-194,208-211` (`pumpStates` / `cancelStates` WeakMaps), `viewer/app/remote-plan.js:29-44` (`hub.remotePlanPromises`) | `node --test viewer/test/server-reset.test.js` (5/5 pass); `node --test viewer/test/server.test.js` (50/50 pass) |
| S3.2 `Hub.close()` & timer/promise tracking | this run | `viewer/app/hub.js:55-56,95,100-149` (guards `this.closed`, tracks all background promises), `:151-160` (`async close()` clears all 8 timers, awaits all active promises/locks/writes + `auto-merge.settled(this)`, clears document cache) | `node --test viewer/test/server-reset.test.js` (5/5 pass) |
| S3.3 `--allow-test-reset`, canonical root guard, `state.inFlight`, `POST /wheelchair/api/_test/reset` fresh-dir swap, coordinated shutdown | this run | `viewer/server.js:943,969-970,985-1007` (`validateTestRoots` with `canonicalFuture` before `mkdirSync`), `:2107-2156` (reset route before lazy hub init & generic auth, `requirePutAuth`, path guard, serialized `state.resetting`, `state.inFlight` drain, re-register `ownRegistration`), `:2235-2246` (coordinated `close()`) | `node --test viewer/test/server-reset.test.js` (5/5 pass); `node --test viewer/test/server.test.js` (50/50 pass) |
| S3.4 `viewer/test/server-reset.test.js` | this run | `viewer/test/server-reset.test.js:36-106` (disabled 404 + no hub init, temp-HOME refusal matrix, auth/Origin/bad-path + clean swap, in-flight quiescence, graceful `SIGTERM` + `.server` removal) | `node --test viewer/test/server-reset.test.js` (5/5 pass) |
| S4.1–S4.4 Reusable test helpers & `helpers-reset.test.js` | this run | `viewer/test/helpers/server.js:70,81,87,108-118` (`allowReset`, `reset()`, graph baseline restore); `viewer/test/helpers/app-machine.js:35-42,221-229` (`reset()` restores all mutable closure bindings including `initialUploadsDir`); `viewer/test/helpers/app.js:24-36` (pre-seeds `run-<N>/machines.json`, `modelsCache`, unlinks `models` before `server.reset()`, resets machine after); `viewer/test/helpers/app-threads-world.js:44-51` (forwards options, clears `leads`, dynamic `ctx.state`); `viewer/test/helpers-reset.test.js:1-72` | `node --test viewer/test/helpers-reset.test.js` (3/3 pass) |
| S5 Batch A (14 pure `startWorld` specs) | this run | `viewer/test/{app-accounts,app-chat-stability,app-diagrams-uploads,app-doc,app-file-preview,app-files-followup,app-files,app-handoff,app-hidden-tabs,app-mockup-png,app-mockups,app-needs,app-peer-lines,app-permit}.spec.js` (`beforeAll` + `allowReset: true`, `beforeEach` `ctx.reset()` + `uploadsDir` rebind after reset, `afterAll` `ctx?.close()`) | Batch A browser suite: 226/226 passed (T4 report + sub-lead re-run) |
| S5 Batch B (13 pure `startWorld` specs) | this run | `viewer/test/{app-picture-download,app-pictures,app-project-lead,app-reach,app-screenshot-view,app-send-now,app-settings-hold,app-spot-comment,app-sudo,app-try,background-rendering,background-settings-surfaces,theme-rendering}.spec.js` | Batch B browser suite: 188/188 passed (T5 report + sub-lead re-run) |
| S5 Batch C (14 hybrid / `setup` / `startServer` specs) | this run | `viewer/test/{app-assistant-phone,app-assistant-popup,app-merged,app-check-card,app-threads,app-verification-options,app-ui,app-asides,app-assistant,app-new-thread,background-editor,background-network,background-readiness,theme-editor}.spec.js` | Batch C browser suite: 416 passed, 4 pre-existing skipped (T6 report + sub-lead re-run) |
| S6 Before-and-after measurements | this run | Recorded below in Validation evidence (Batch A paired baseline vs branch, `full-run.sh` wall time & `viewer-browser` seconds, `/proc/stat` CPU headroom, real concurrent queued `full-run.sh`) | Measured on Daybreak (16 cores) on `b43e7196` vs `origin/main` `5d097be2` |

## Deviations from plan

- None from Spec requirements. Minor implementation choices logged in `PLAN.md` Log:
  - `viewer/app/hub.js`: timer callbacks skip overlapping launches while a previous run of the same timer is still active so each timer has one tracked shutdown-barrier promise.
  - `viewer/app/auto-merge.js`: `settled()` keeps its no-argument global behavior for existing tests while `settled(hub)` drains a single hub on `Hub.close()`.
  - S5 specs using `startWorld` call `ctx?.close()` in `afterAll` (the existing cleanup method on `startWorld`; `ctx.stop()` is on `startServer`, not `startWorld`).
  - `viewer/test/app-doc.spec.js`: shared the resettable world at file scope so both viewport groups reuse it.
  - `viewer/test/app-threads.spec.js`: `working indicator` block shares the file-wide `ctx` initialized with `bin/gh` on `PATH` (benign; test does not invoke `gh`).

## Routers

- `AGENTS.md`: updated `test-support/` entry (line 28) to list `node-concurrency.js`, and added the `flock` admission-queue note (holder PID/commit printed to stderr, background run may wait before writing `summary.txt`, killing a stuck holder PID frees the queue) under `Test picker and full run` (line 82).
- `viewer/AGENTS.md`: updated `playwright.config.js` entry (line 62) from worker cap `8` to `6`.

## Validation evidence

### Task-level validation (all re-run by sub-lead)

- `node --test test-support/test/full-run.test.js` -> exit 0 (12/12 pass)
- `node --test test-support/test/node-concurrency.test.js test-support/test/browser-workers.test.js` -> exit 0 (7/7 pass)
- `bash machine/test/run.sh machine/test/name-guard.test.js` -> exit 0 (2/2 pass)
- `node --test --test-concurrency=$(node test-support/node-concurrency.js) viewer/test/server-reset.test.js` -> exit 0 (5/5 pass)
- `node --test viewer/test/server.test.js` -> exit 0 (50/50 pass)
- `node --test viewer/test/helpers-reset.test.js` -> exit 0 (3/3 pass)
- S5 Batch A (`npm --prefix viewer run test:browser -- <14 specs>`) -> exit 0 (226 passed, 2.2m at 2 workers)
- S5 Batch B (`npm --prefix viewer run test:browser -- <13 specs>`) -> exit 0 (188 passed, 2.0m at 2 workers)
- S5 Batch C (`npm --prefix viewer run test:browser -- <14 specs>`) -> exit 0 (416 passed, 4 skipped, 4.8m at 2 workers)

### S6.1 Paired Batch A browser benchmark (`--workers=6`, 226 tests, Daybreak 16-core)

Run sequentially at identical worker count (`--workers=6`) on clean `origin/main` (`5d097be2`) vs this branch (`b43e7196`):

- **`origin/main` (`5d097be2`):** `226 passed (2.4m)` — **147.2 s** wall time (exit 0)
- **This branch (`b43e7196`):** `226 passed (1.2m)` — **74.6 s** wall time (exit 0)
- **Improvement:** **49.3% faster (2.0× speedup)** on the 14 converted specs.

### S6.2 CPU headroom & solo `full-run.sh` timing (`b43e7196`, 16 cores)

Sampled `/proc/stat` every 2 s during `full-run.sh` Run 1 (6 browser workers + `node --test --test-concurrency=5`):

- **CPU utilization (Run 1, 206 samples):** average **55.4%** (max 86.1%), well below the **≤ 75%** target (vs ~90% saturation reported in `IDEA.md` before caps). No further cap reduction needed.
- **Full-run wall time & `viewer-browser`:** **413 s** total / **413 s** `viewer-browser` (`1657 passed, 41 skipped`, exit 0) with 6 browser workers (vs 400–422 s previously with 8 workers on an earlier, smaller test count in `docs/plans/sharper-test-picks/COMPLETION.md` and `docs/plans/load-flaky-tests/COMPLETION.md`). All non-browser suites summed to 397 s (`104+169+39+5+18+53+9`), finishing before `viewer-browser`.

### S6.3 Real concurrent `full-run.sh` queue check (`b43e7196`)

Two real `full-run.sh` invocations sharing `WHEELCHAIR_FULL_RUN_LOCK`, Run 2 started 15 s after Run 1:

- **Run 1 (`pid=3073685`):** wall **413 s** (`viewer-browser` exit 0 in 413 s).
- **Run 2 stderr:** `full-run: waiting for another full run to finish (pid=3073685 commit=b43e71967f8fe519b12c017311330394cb358ffb)`
- **Run 2 queue wait:** **398 s**; own execution wall: **415 s** (`viewer-browser` exit 0 in 415 s); total time from t0 to last run completion: **828 s** (average CPU across both back-to-back runs: **55.9%**).

### Confirmed pre-existing `origin/main` (`5d097be2`) failures

Reproduced identically on a clean checkout of comparison commit `5d097be234b7ed2f93ef31c4885a56813f217434` (same test, same error):
1. `viewer/test/app-slug.test.js` (2 failing tests: `actual: [] !== expected: ['new-thing']`) — exit 1 on both `5d097be2` and branch.
2. `machine/test/aside-turns.test.js` (`Pi asides validate, fork, resume, settle and redact`: `'failed' !== 'ok'`) — exit 1 on both `5d097be2` and branch.
3. `machine/test/harness-install.test.js` (`detached install routes persist through service restart and validate`: `1 !== 22`) — exit 1 on both `5d097be2` and branch.
4. `machine/test/kimi.test.js` (`new login clears previous result and uses exact target`: `Error: Kimi Code is not installed`) — exit 1 on both `5d097be2` and branch.
5. `sudo-helper/test/install-test.sh` (exit 1 on both `5d097be2` and branch; the 9 Python unit tests in `sudo-helper/test` pass).

*(Note: `machine/test/win-relay-live.test.js` hit a one-off Windows port-permission error in Run 1, passed in Run 2 and on `5d097be2`.)*

## Known gaps / residual risks

- Accepted Risks recorded in `PLAN.md`:
  1. Raw `SIGKILL` of `full-run.sh` bypasses `stop_run`, so orphaned child suites may briefly overlap the next queued run (closing fd 9 in children prevents wedging the queue forever).
  2. Manually exporting an out-of-range integer in `WHEELCHAIR_NODE_CONCURRENCY` can throw `ERR_OUT_OF_RANGE`.
  3. `POST /wheelchair/api/_test/reset` does not reject reuse of an earlier `run-<N>` directory path if a caller explicitly passes one (`setup().reset()` monotonically increments `run-<N>`).
  4. `helpers/server.js` restores `graphPath` immediately after `POST /wheelchair/api/_test/reset` returns rather than inside `state.resetting` (Playwright specs call `reset()` sequentially in `beforeEach`).

## Remediation rounds

*(None — Verification Attempt 1 passed cleanly.)*

## Verification Attempt 1 & Full Run (2026-11-28)

- **Verifier:** `wc-a3ebd12288cd-verifier` (`claude / claude-opus-5-5`), checked commit `ad0ead95751fe1a8c7bb0d3a2933f8bf7eeb0f14` against comparison commit `5d097be234b7ed2f93ef31c4885a56813f217434`.
- **Verdict:** `PASS` (0 gaps, 0 rare paths accepted). All S1–S5 Spec validation commands passed (12/12, 7/7, 2/2, 5/5, 5/5, 3/3, Batch A 226/226, Batch B 188/188, Batch C 416/416 + 4 pre-existing `WC_SCREENSHOTS` skips).
- **Full run on `ad0ead95751fe1a8c7bb0d3a2933f8bf7eeb0f14`** (`/tmp/wc-a3ebd12288cd-verify-fullrun-2/summary.txt`, with `baseline.txt` beside it):

```text
commit ad0ead95751fe1a8c7bb0d3a2933f8bf7eeb0f14
suite viewer-browser exit 0 seconds 406
suite viewer-node exit 1 seconds 107
suite machine exit 1 seconds 167
suite test-support exit 0 seconds 39
suite sensitivity exit 0 seconds 5
suite codex exit 0 seconds 18
suite install exit 0 seconds 52
suite sudo-helper exit 1 seconds 8
```

- `viewer-browser`: `1657 passed, 41 skipped (6.7m)` (exit 0).
- Every non-zero suite exit in `summary.txt` is solely from the 5 pre-existing `origin/main` (`5d097be2`) failures confirmed above (`viewer/test/app-slug.test.js`, `machine/test/aside-turns.test.js`, `machine/test/harness-install.test.js`, `machine/test/kimi.test.js`, `sudo-helper/test/install-test.sh`). Zero failures introduced by this branch.
