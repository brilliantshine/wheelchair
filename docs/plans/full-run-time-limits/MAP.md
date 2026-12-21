# Map: full-run-time-limits

Checked against: `63d567e950d4a333dd1a1dceb07f3e3bb7fc6009` (`origin/main`)
Reused maps: [docs/maps/full-test-runs.md](../../maps/full-test-runs.md) and [docs/maps/load-sensitive-tests.md](../../maps/load-sensitive-tests.md) (both re-checked against `63d567e95` above).

## Evidence branch status

`origin/wc/ddcc3cfa3989` is **not on `origin`** (`git fetch` succeeded, `git show origin/wc/ddcc3cfa3989:...` failed with `invalid object name`). The branch exists locally as `wc/ddcc3cfa3989`; its `docs/plans/lead-start-handoff-file/COMPLETION.md` was read locally for context:
- On commit `6c4d64754`: `viewer-browser` 2720 s (exit 1), `viewer-node` 903 s (exit 124), `machine` 1216 s (exit 124), `test-support` 318 s (exit 1). Without the browser suite beside them: `viewer-node` 761 s (3680 tests), `machine` 885 s (1990 tests).
- On commit `5ae128f8a`: run 1 (4 browser workers) `viewer-node` 902 s (exit 124), `machine` 1161 s (exit 1); run 2 (`WHEELCHAIR_NODE_CONCURRENCY=6`) `viewer-node` 901 s (exit 124, only `app-hub.test.js` and `project-lead.test.js` still running), `machine` 1027 s (exit 1).
- On commit `aeaa72654` (3 browser workers): `viewer-browser` 3361 s (exit 1), `viewer-node` 902 s (exit 124, 2,848 results reported, four files active), `machine` 1208 s (exit 124, 1,785 results reported, cut off in `try.test.js`), `test-support` 260 s (exit 1).
- Note: the brief's figure that `app-hub.test.js` is ~200 s alone / 682 s in a full run is not printed inside `wc/ddcc3cfa3989:docs/plans/lead-start-handoff-file/COMPLETION.md` itself (that file only says `app-hub.test.js` and `project-lead.test.js` were the last two files running at 901 s).

## End-to-end flow

```text
full-run.sh (flock queue, WHEELCHAIR_FULL_RUN=1)
  -> computes node_concurrency = min(6, max(2, floor(cpus/3)))   [4 on 12 cores, 5 on 16]
  -> browser-workers.js = max(2, floor(min(6, floor(cpus/2)) / (others+1)))
       [6 alone, 3 w/ 1 other, 2 w/ 2+ on 12 cores]
  +-> [bg] supervised-run (3600 s) -> viewer-browser-run.js -> Playwright (81 specs; 59 use allowReset)
  +-> [fg] 1. supervised-run (900 s)  -> node --test --test-concurrency=N viewer/test/*.test.js (215 files)
           2. supervised-run (1200 s) -> bash machine/test/run.sh (148 files, same concurrency)
           3. supervised-run (600 s)  -> node --test --test-concurrency=N test-support/test/*.test.js (9 files)
           4..8. sensitivity, codex, install, sudo-helper, secret-helper (600 s each)
```

Key runner facts:
- `test-support/full-run.sh:116,146-153` sets the per-suite limits (`viewer-browser` 3600 s, `viewer-node` 900 s, `machine` 1200 s, others 600 s). `viewer-node` invokes `node --test` directly rather than `test-support/viewer-node-run.js` (`full-run.sh:146`); both use the same 900 s timeout and `node-concurrency.js` (`viewer-node-run.js:52,65`).
- `test-support/supervised-watchdog.js:207` sets `NODE_OPTIONS` to load `test-support/detached-preload.js` in every supervised Node process and child (`detached-preload.js:348`). Every `detached: true` `spawn`/`fork` is gated by a `/bin/sh` poll loop (`GATE_POLL_MS = 20`, `/bin/sleep 0.02`, `detached-preload.js:11-13,44`) and an anchor `/bin/sh` process plus synchronous group identity acquisition (`detached-preload.js:76-89`).
- `machine/test/run.sh:5-27` runs `node --test --test-concurrency="$node_concurrency" "$script_dir"/*.test.js` (parallel across files, serial within each file), inheriting `WHEELCHAIR_NODE_CONCURRENCY` from `full-run.sh:100`.
- `test-support/test/full-run.test.js` (11 tests) and `test-support/test/supervised-run.test.js` (38 tests) are part of the 9-file `test-support` suite (`node --test --test-concurrency=N`).

## `viewer/test/` layout and `app-hub.test.js`

There are **215** `viewer/test/*.test.js` files (101,663 lines) and **81** `viewer/test/*.spec.js` files.
- Biggest Node test files by lines / `test()` calls:
  - `viewer/test/app-hub.test.js`: 6,129 lines, 222 `test()` calls (221 top-level + 1 loop at `:1014`).
  - `viewer/test/app-durable-lead-delivery.test.js`: 4,218 lines, 60 tests.
  - `viewer/test/project-lead.test.js`: 3,914 lines, 119 tests (the other straggler named in `wc/ddcc3cfa3989` run 2).
  - `viewer/test/app-live-restart.test.js`: 3,670 lines, 61 tests.
  - `viewer/test/app-chat.test.js`: 2,999 lines, 98 tests.
  - `viewer/test/app-project-delegation.test.js`: 2,340 lines, 59 tests.
  - `viewer/test/app-codex-missed-turn-end.test.js`: 2,034 lines, `timeout: 30000`–`60000` on individual tests (`:669-1920`).
  - `viewer/test/app-project-follow-delivery.test.js`: 2,017 lines.
- **No `viewer/test/*.test.js` or `machine/test/*.test.js` file sets `concurrency:` or `serial`** — Node runs files in parallel up to `--test-concurrency=N` and tests *inside* each file serially by default.
- **103 of 215** `viewer/test/*.test.js` files call `setup()` or `startServer()`, each spawning a real `viewer/server.js` child process (`viewer/test/helpers/server.js:167`). **59 of 81** browser specs use `allowReset: true` to reuse one server per file via `ctx.reset()` (`viewer/test/helpers/app.js:26,30-38`), whereas **0** real `viewer/test/*.test.js` files use `allowReset` (only `helpers-reset.test.js` and `server-reset.test.js`).
- **Why `app-hub.test.js` is heavy and serial:**
  - It creates a fresh server + fake machine per test: **142** `withContext(...)` calls (`:21-28`), **41** `withPlanning(...)` calls (`viewer/test/helpers/app-planning.js:108-115`), **2** direct `setup()` calls, and **2** `startServer()` calls.
  - It has only **five** `setTimeout >= 100 ms` calls (`:5061` 400 ms, `:5431` 300 ms, `:5459` 300 ms, `:5592` 300 ms, `:5777` 1000 ms deadline).
  - Almost no shared mutable state: only **two** tests mutate globals (`process.env.PATH` at `:919-927`, and `global.setInterval` at `:4196-4338`).
  - Local helpers inside `app-hub.test.js` that splitting would need to move to a shared helper: `waitForSubmitted` (`:17`), `withContext` (`:21`), `createThread` (`:30`), `archivedDocumentContext` (`:995`), `startSublead` (`:1151`), `startVerifier` (`:1208`), `pinned` (`:1274`), `startAs` (`:1280`), `openNeed` (`:1963`), `needsStrip` (`:1971`), `midTurnFixture` (`:2774`), `parseAppliedLines` (`:3014`), `waitForAppliedLines` (`:3021`), plus planning helpers (`:4674-4676`, `approvable` `:5139`, `buildStart` `:5146`, `builders` `:5147`, `refused` `:5148`, `capacity` `:5332`, `cardOf` `:5337`, `replaced` `:5603`, `waiting` `:5612`). Only line `:4672` has a section comment (`Background planning assignments`).
  - **`test-support/test-map.json` has zero entries referencing `app-hub.test.js`.** Outside `docs/plans/` and `docs/maps/`, only `viewer/test/app-accounts.spec.js` and `docs/proposals/native-agent-runtime/plan.md` mention `app-hub.test.js`. `pick-tests.js` picks `viewer/test/*.test.js` files automatically by basename/import (`test-support/pick-tests.js:126-139`), so new split files under `viewer/test/*.test.js` are picked up automatically by `full-run.sh`, `viewer-node-run.js`, and `pick-tests.js`.

## `machine/test/` layout

There are **148** `machine/test/*.test.js` files (50,295 lines), run in parallel across files (`--test-concurrency=N`) and serially within each file (`machine/test/run.sh:5-27`).
- Biggest files by lines / `test()` calls:
  - `machine/test/service.test.js`: 6,995 lines, 238 `test()` calls, 232 `service()` calls, 153 `process.env` references, 44 `setTimeout`, 20 `execFile`/`spawn`.
  - `machine/test/native-runner.test.js`: 3,034 lines, 76 tests.
  - `machine/test/lead-input.test.js`: 2,482 lines, 24 tests.
  - `machine/test/lead-terminal.test.js`: 2,077 lines, 36 tests.
  - `machine/test/lead-delivery-integration.test.js`: 1,410 lines.
  - `machine/test/try.test.js`: 981 lines, 113 tests (cut off at 1208 s in `wc/ddcc3cfa3989` run 3 and in `orphaned-test-processes` commit `9f13947f4`).
- `detached: true` appears **122** times across `machine/`, `viewer/`, and `test-support/`, including `machine/service.js`, `machine/lib/try.js`, `machine/lib/commands.js`, `machine/lib/tool-run.js`, `machine/lib/harness-install.js`, `machine/lib/native/runner.js`, `machine/lib/hook-timing.js`, and `machine/test/{tmp-cleanup,aside-turns,try,commands}.test.js`. Every one of those spawns passes through `detached-preload.js`'s gate and anchor machinery during `full-run.sh`.
- `test-support/test-map.json` references `machine/test/service.test.js` at `:28` (`machine/lib/{archive-confirmed,writer-ledger}.js`) and `:352` (`protocol/app/{lead,...}.md`, `reader: true`).

## Constraints from earlier plans

- **`faster-full-runs` (`docs/plans/faster-full-runs/PLAN.md`, done):** Browser suite runs side-by-side with the sequential suites (`D2`, S2); `summary.txt` records `seconds` in fixed order (`D5`); Chromium runs all specs and Firefox runs `viewer/test/firefox-specs.js` (`D8`/`D11`); `server.js` helper retries port clashes (`D3`, S1).
- **`faster-local-tests` (`docs/plans/faster-local-tests/PLAN.md`, done):** Keep tests local and preserve all coverage including Firefox (`D2`); `flock` queues concurrent `full-run.sh` runs (`D3`, S1); browser cap lowered `8 -> 6` and Node cap set to `min(6, max(2, floor(cpus/3)))` (`D6`, S2); `--allow-test-reset` + `ctx.reset()` added specifically to reuse servers per file without losing isolation (`D5`/`D8`, S3–S5). `pick-tests.js` leaves `--test-concurrency` out (`D7`).
- **`load-flaky-tests` (`docs/plans/load-flaky-tests/PLAN.md`, done):** **Never re-run failed tests** (`D5`); fix flakes by widening good/bad gaps, event waits, and time deadlines, never loosening assertions (`D2`); `stop_run` waits 45 s for process groups to empty (`D10`, S2).
- **`fix-full-run-tests` (`docs/plans/fix-full-run-tests/PLAN.md`, done):** Fixed deterministic failures (`sudo-helper` umask, `aside-turns` in-place `process.env`, `harness-install` node shim, `kimi` fake binary, `app-slug` branch, `server.test.js` 409 loser retry); `app-settings.spec.js` was split off (`D14`).
- **`reuse-full-run` (`docs/plans/reuse-full-run/PLAN.md`, done):** Reuse applies only to docs/prompt edits via `pick-tests.js --reuse` (`S1`–`S3`); code/test changes still require a passing full run with complete `summary.txt`.
- **`orphaned-test-processes` (commits `d9444a798`, `d54356e57`, `97be8323d`, `1a2e2401d`):** Introduced `supervised-run.js` + `detached-preload.js`, raised `viewer-browser` limit to 3600 s (`1a2e2401d`) and `machine` limit from 900 s to 1200 s (`97be8323d`) after `machine` hit 905 s (exit 124) on `9f13947f4`.

## Why suites slowed down (git history & recorded timings)

Two distinct causes show up in `docs/plans/*/COMPLETION.md` and git history (no guessing — exact commits and measurements):

### 1. Massive test growth since 2026-12-01

| Date | Commit | `viewer/test/*.test.js` | `viewer/test/*.spec.js` | `machine/test/*.test.js` | `app-hub.test.js` lines |
|---|---|---:|---:|---:|---:|
| 2026-11-26 | `a57f33ead` | 92 | 52 | 91 | 2,310 |
| 2026-11-29 | `49a32fe30` | 98 | 59 | 98 | 2,348 |
| 2026-12-01 | `d846c8722` | 106 | 66 | 105 | 2,403 |
| 2026-12-05 | `2c4da348a` | 113 | 71 | 107 | 3,470 |
| 2026-12-09 | `44135d229` | 157 | 76 | 122 | 5,543 |
| 2026-12-13 | `b1f5a2daf` | 192 | 78 | 139 | 6,092 |
| 2026-12-21 | `0de7cda9d` | 215 | 81 | 148 | 6,129 |

Line totals grew from `2026-12-01` (`2135a51e9`) to `HEAD`:
- `viewer/test/*.test.js`: **21,635 → 101,663 lines (4.7×)**; **111 new files** (58,193 lines).
- `machine/test/*.test.js`: **15,870 → 50,295 lines (3.2×)**; **45 new files** (24,981 lines).
- `viewer/test/app-hub.test.js`: **2,348 → 6,129 lines (2.6×)**.

Largest commits adding to `viewer/test/` since 2026-12-01: `2feea6df3` (+1,860), `1056943dc` (+1,546), `bc7f73299` (+1,352), `3d3d0d7bc` (+1,239), `aa4fc581c` (+1,196), `4ac4aeb4d` (+1,126), `4500186a4` (+1,048).
Largest commits adding to `app-hub.test.js`: `364489185` (+348, 2026-12-05), `a20b4fbd6` (+329, 2026-12-05), `a91e5e315` (+298, 2026-12-06), `fc1668f26` (+283, 2026-12-08), `8822b35a6` (+261, 2026-12-12), `30675d28f` (+256, 2026-12-06), `df2fcdce4` (+216, 2026-12-08).
Largest commits adding to `machine/test/`: `7b10c1065` (+1,510), `647853e88` (+953), `bc7f73299` (+927), `799d99ea2` (+855), `b5fa2f11d` (+783).

### 2. Step-change in `machine` (and `test-support`) on 2026-12-06 with `orphaned-test-processes`

Recorded full-run timings from `docs/plans/*/COMPLETION.md`:

| Date | Plan / commit | `viewer-browser` | `viewer-node` | `machine` | `test-support` |
|---|---|---:|---:|---:|---:|
| 2026-11-25 | `faster-full-runs` (`36da8a13`) | 349 s | 96 s | 387 s | 25 s |
| 2026-11-26 | `load-flaky-tests` (`19557ff6`) | 403 s | 107 s | 139 s | 28 s |
| 2026-11-28 | `faster-local-tests` (`b43e7196`) | 413 s | 104 s | 169 s | 39 s |
| 2026-12-01 | `pr-ci-wait` (`a47dbe631`) | 639 s | 139 s | 178 s | 39 s |
| 2026-12-04 | `tmp-cleanup` (`b3929ec43`) | 760 s | 209 s | 188 s | 39 s |
| 2026-12-06 | `restart-live-lead` (`06d3a9b58`, pre-supervision) | 1021 s | 267 s | **205 s** | **57 s** |
| 2026-12-06 | `orphaned-test-processes` (`13eb03c4d`) | 1055 s | 278 s | **698 s** | **79 s** |
| 2026-12-06 | `orphaned-test-processes` (`9f13947f4`) | 1212 s | 337 s | **905 s (124)** | **86 s** |
| 2026-12-09 | `antigravity-usage-split` (`5780592dd`) | 1354 s | 442 s | 777 s | 79 s |
| 2026-12-12 | `verifier-report-recovery` (`7d5d7db83`) | 2239 s | 777 s | 1030 s | 84 s |
| 2026-12-13 | `agent-messages-stuck` (`b72b8a870`) | 1707 s | 574 s | 962 s | 85 s |
| 2026-12-15 | `project-lead-schedule` (`dfeef3863`) | 1492 s | 554 s | 809 s | 79 s |
| 2026-12-21 | local `wc/ddcc3cfa3989` (`6c4d64754`, w/ browser) | 2720 s | 903 s (124) | 1216 s (124) | 318 s |
| 2026-12-21 | local `wc/ddcc3cfa3989` (`6c4d64754`, no browser) | — | 761 s | 885 s | — |

The **~205 s → ~698–905 s (3.4–4.4×)** jump in `machine` and **57 s → 79–86 s** jump in `test-support` happened in `orphaned-test-processes` (`d9444a798`, `d54356e57`), which routed suites through `supervised-run.js` + `detached-preload.js`. Meanwhile, `viewer-node`'s climb from `139 s` (Dec 1) → `278 s` (Dec 6) → `442 s` (Dec 9) → `554 s` (Dec 15) → `761–903 s` (Dec 21) tracks both the 4.7× line growth in `viewer/test/*.test.js` and contention with the much larger `viewer-browser` suite (639 s → 1492 s → 2720–3361 s).

Note on `full-run.sh` test-picker gap: `viewer-node` ran 104 s–139 s when `viewer/test/*.test.js` had ~22k lines; today it runs ~102k lines across 215 files, with zero `allowReset` reuse in Node tests.

## What I did not check

- Did not run `full-run.sh` or any long suite (forbidden by brief), so no fresh per-file timings were measured for `viewer/test/*.test.js` or `machine/test/*.test.js`.
- Did not profile the exact ms overhead of `detached-preload.js` vs. non-preloaded `machine/test/run.sh` (only confirmed the code path and the commit-boundary jump in recorded `COMPLETION.md` tables).
- Did not read the bodies of the `test-support` timing/overlap tests or the individual `machine/test/service.test.js` cases (`manual Typing`, `confirmed Archive orders successor initialization`) that failed under full load.
- Did not check `docs/plans/*/COMPLETION.md` for machine core counts across historical runs (only the brief and `wc/ddcc3cfa3989` mention 12 cores).
- Did not check `viewer/test/app-hub.test.js` tests individually for whether every `withContext` test can safely use `ctx.reset()` (`allowReset: true`) without state leakage.
