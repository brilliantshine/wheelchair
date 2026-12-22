# Map: full test runs

Checked against: `63d567e950d4a333dd1a1dceb07f3e3bb7fc6009` (`origin/main`)
Files covered: `test-support/full-run.sh`, `test-support/supervised-run.js`, `test-support/supervised-watchdog.js`, `test-support/detached-preload.js`, `test-support/browser-workers.js`, `test-support/node-concurrency.js`, `test-support/viewer-node-run.js`, `test-support/viewer-browser-run.js`, `test-support/pick-tests.js`, `test-support/test-map.json`, `machine/test/run.sh`, `viewer/package.json`, `viewer/playwright.config.js`, `AGENTS.md`.

## Flow

A full run refuses dirty tracked changes before and after waiting on a machine-wide `flock` lock (`test-support/full-run.sh:26-29,56-78`). It computes `node_concurrency` once (`WHEELCHAIR_NODE_CONCURRENCY` if positive integer, else `node test-support/node-concurrency.js`) and exports it (`test-support/full-run.sh:83-88`). It runs all nine suites one after another inside `run_suite` (`:103-137`), each in its own process group (`set -m`, `:33,111-115`): `viewer-node` (900 s), `machine` (1200 s), `test-support` (600 s), `sensitivity`, `codex`, `install`, `sudo-helper`, `secret-helper` (600 s each), then `viewer-browser` (3600 s) last. It then writes `summary.txt` in fixed order with `commit <sha>` and `suite <name> exit <n> seconds <s>`, keeping `viewer-browser` at index 0 (`:90,139-142`). Optional `WHEELCHAIR_PROGRESS=1` emits `::wheelchair-progress::suites <done> <total>` to stderr counting `1..9` in run order (`:92-98,116-117`).

```text
full-run.sh -> dirty check -> flock wait -> dirty check -> record HEAD
            -> export WHEELCHAIR_FULL_RUN=1, WHEELCHAIR_NODE_CONCURRENCY
            -> [fg, serial]
                 1. supervised-run (900 s)  -> node --test --test-concurrency=N viewer/test/*.test.js
                 2. supervised-run (1200 s) -> bash machine/test/run.sh (inherits WHEELCHAIR_NODE_CONCURRENCY)
                 3. supervised-run (600 s)  -> node --test --test-concurrency=N test-support/test/*.test.js
                 4..8. sensitivity, codex, install, sudo-helper, secret-helper (600 s each)
                 9. supervised-run (3600 s) -> viewer-browser-run.js -> Playwright (workers from browser-workers.js)
            -> summary.txt
```

`supervised-run.js` spawns `supervised-watchdog.js` detached with an IPC channel and optional lock fd (`test-support/supervised-run.js:126-143`). The watchdog injects `test-support/detached-preload.js` via `NODE_OPTIONS` into the supervised suite process tree (`test-support/supervised-watchdog.js:207`), which re-injects itself on `fork` (`test-support/detached-preload.js:347`). The fork gate uses `Atomics.wait` at 1 ms intervals with a 2 s deadline (`test-support/detached-preload.js:10-12,33-44`); the watchdog shell gate polls at 1 ms for its first 19 tries, then 20 ms, and gives up at 120 tries (`test-support/detached-preload.js:12`). Anchored spawns use a shell gate with the same initial 19 1 ms sleeps followed by 20 ms sleeps, giving up at 270 tries (`test-support/process-ownership.js:11-13`); synchronous anchor-file acquisition polls every 1 ms with a 2 s deadline (`test-support/process-ownership.js:406-415`).

Concurrency is chosen independently for browser and Node:
- `test-support/node-concurrency.js:5-16`: `override` if matching `/^[1-9]\d*$/`, else `Math.min(6, Math.max(2, Math.floor(cpus / 2)))` when `WHEELCHAIR_FULL_RUN=1` (`6` on 12 cores, `6` on 16 cores) and `Math.min(6, Math.max(2, Math.floor(cpus / 3)))` otherwise (`4` on 12 cores, `5` on 16 cores).
- `test-support/browser-workers.js:7-13,56-80`: non-full runs get `2`; full runs get `Math.max(2, Math.floor(Math.min(6, Math.floor(cpus / 2)) / (others + 1)))`, where `others` counts live PIDs registered under `/tmp/wheelchair-browser-tests-<uid>`. On 12 cores: `6` alone, `3` with one other live full run, `2` with two or more.
- `machine/test/run.sh:5-27` recomputes `node_concurrency` via `node-concurrency.js` (inheriting `WHEELCHAIR_NODE_CONCURRENCY` when set) and skips re-wrapping in `supervised-run.js` when `WHEELCHAIR_SUPERVISED_LABEL == machine`.
- `viewer/package.json:7-8` runs `viewer-node-run.js` and `viewer-browser-run.js`, both of which skip re-wrapping when their matching `WHEELCHAIR_SUPERVISED_LABEL` is set (`test-support/viewer-node-run.js:56-72`, `test-support/viewer-browser-run.js:14-33`). `full-run.sh:129` invokes `node --test` directly for `viewer-node` (bypassing `viewer-node-run.js`).

The picker (`test-support/pick-tests.js:76-180`) supports `--base`, `--full`, and `--reuse --base <T> --head <candidate> --json`. Reuse checks ancestry, plain modes (`000000`/`100644`), and a prose allowlist (`README`/`AGENTS`/`CONTRIBUTING.md`, `docs/**/*.md`, `protocol/**/*.md`) with exclusions (`test`/`tests`/`fixtures`/`samples`/`artifacts`/`graphs`, `machine/API.md`, and six data `PLAN.md` files, `:34-46`), returning only `reader: true` entries from `test-support/test-map.json` (`:102-108`). Non-reuse picker commands wrap `viewer-node`, `machine`, and `test-support` targets in `supervised-run.js` (`:7-10,169-170`).

`TERM`/`HUP`/`INT` triggers `stop_run`, which signals the running suite's process group, waits up to 45 s, sends `KILL`, waits up to 2 s, and exits 1 without writing `summary.txt` (`test-support/full-run.sh:35-52`).

Not checked: `protocol/app/*.md` role gate text, `CONTRIBUTING.md`, `test-support/test/full-run.test.js` and `test-support/test/browser-workers.test.js` bodies, `supervised-registry.js`, `process-ownership.js`, and runtime profiling of `supervised-watchdog.js`/`detached-preload.js`.
