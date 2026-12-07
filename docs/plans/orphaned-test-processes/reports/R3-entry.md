# Remediation R3-entry report

Plan: `orphaned-test-processes`
Base commit: `d523e8c1b` (verified `f4b47124a..d523e8c1b` core cleanup baseline passed 102/102 in `test-support/test/*.test.js`).

## Changes by file

- [test-support/supervised-registry.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w8/test-support/supervised-registry.js): Extracted shared `buildNodeOptions(existing, preloadPath)` helper and exported it so both the watchdog and detached preload quote/append `--require "<preloadPath>"` uniformly.
- [test-support/supervised-watchdog.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w8/test-support/supervised-watchdog.js): Replaced local `buildNodeOptions` with `registry.buildNodeOptions`.
- [test-support/detached-preload.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w8/test-support/detached-preload.js): In `wrappedFork`, preserved `WHEELCHAIR_SUPERVISED_REGISTRY`, `WHEELCHAIR_SUPERVISED_LAUNCH_ID`, `WHEELCHAIR_TEST_RUN_DIR`, `WHEELCHAIR_SUPERVISED_LABEL`, and `NODE_OPTIONS` (via `registry.buildNodeOptions`) even when `opts.env` is caller-filtered, and prepended `['--require', __filename]` to `execArgv` (when not already present) while preserving caller `opts.env` and `opts.execArgv` and keeping `registerAndRelease` before payload execution.
- [test-support/test/supervised-run.test.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w8/test-support/test/supervised-run.test.js): Added filtered detached `fork` regression tests for both `linux /proc` and `forced ps` verifying pre-payload group registration, caller `env`/`execArgv`/`args` preservation, `NODE_OPTIONS` preload propagation, and descendant cleanup on exit 0.
- [test-support/test/verifier-pane-cleanup.test.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w8/test-support/test/verifier-pane-cleanup.test.js): Placed only `tmuxSocket` under `/tmp/wc-pane-test-<uid>` (created with `0o700`, verified via `lstat` as a non-symlink directory owned by the fixture `uid`, and normalized to `0o700`) via `makeTemp('vp-', socketBase)` (leaving `root` under `TMPDIR`), gave `tmux kill-server` a `2000` ms timeout, and removed `socketDir` in `t.after` while `run-dir.js` handles normal `wheelchair-test-run-*` teardown without sweeping `/tmp`.
- [AGENTS.md](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w8/AGENTS.md): Updated `viewer/test/helpers/server.js:72` to `viewer/test/helpers/server.js:164`.
- [CONTRIBUTING.md](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w8/CONTRIBUTING.md): Updated `viewer/test/helpers/server.js:72` to `viewer/test/helpers/server.js:164`.
- [protocol/app/verifier.md](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w8/protocol/app/verifier.md): Updated `viewer/test/helpers/server.js:66-74` to `viewer/test/helpers/server.js:164-165`.

### Nearby shifted pointers noted

In `CONTRIBUTING.md:119`, the adjacent `viewer/server.js` pointers have also shifted in current source and were left untouched per the brief:
- `viewer/server.js:2285, 2297` (server reuse / `--open` check) now sit at `viewer/server.js:2404, 2416`.
- `viewer/server.js:154` (canonicalization dropping unknown keys) now sits at `viewer/server.js:155`.

## Validation

### 1. Baseline check (`f4b47124a..d523e8c1b` core cleanup)

```text
$ node test-support/supervised-run.js --timeout-ms 600000 --label test-support -- node --test test-support/test/*.test.js
exit 0
1..102
# tests 102
# suites 0
# pass 102
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 87852.74913
```

### 2. Raw supervisor, run-dir, and verifier-pane tests

```text
$ node --test test-support/test/supervised-run.test.js test-support/test/run-dir.test.js test-support/test/verifier-pane-cleanup.test.js
exit 0
ok 47 - filtered detached fork gates before payload, preserves caller opts, and cleans descendant on exit 0 (linux /proc)
ok 48 - filtered detached fork gates before payload, preserves caller opts, and cleans descendant on exit 0 (forced ps)
ok 49 - stopping a verifier pane via MachineService Stop cleans up TERM-resistant detached fixture after checkout removal
1..49
# tests 49
# suites 0
# pass 49
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 20328.238485
```

### 3. Supervised S1 runner group (default TMPDIR)

```text
$ node test-support/supervised-run.js --timeout-ms 600000 --label test-support-s1 -- node --test test-support/test/supervised-run.test.js test-support/test/run-dir.test.js test-support/test/verifier-pane-cleanup.test.js
exit 0
ok 47 - filtered detached fork gates before payload, preserves caller opts, and cleans descendant on exit 0 (linux /proc)
ok 48 - filtered detached fork gates before payload, preserves caller opts, and cleans descendant on exit 0 (forced ps)
ok 49 - stopping a verifier pane via MachineService Stop cleans up TERM-resistant detached fixture after checkout removal
1..49
# tests 49
# suites 0
# pass 49
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 20026.204235
```

### 4. Deliberately deep TMPDIR (`verifier-pane-cleanup.test.js` and supervised S1 group)

```text
$ DEEP_TMP="/tmp/wc-1000/5d6db329d5ac/wc-scratch-MHfA62/deep/very-long-directory-segment-one/very-long-directory-segment-two/very-long-directory-segment-three"
$ TMPDIR="$DEEP_TMP" node --test test-support/test/verifier-pane-cleanup.test.js
exit 0
ok 1 - stopping a verifier pane via MachineService Stop cleans up TERM-resistant detached fixture after checkout removal
1..1
# tests 1
# suites 0
# pass 1
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 2884.197309

$ TMPDIR="$DEEP_TMP" node test-support/supervised-run.js --timeout-ms 600000 --label test-support-s1-deep -- node --test test-support/test/supervised-run.test.js test-support/test/run-dir.test.js test-support/test/verifier-pane-cleanup.test.js
exit 0
ok 47 - filtered detached fork gates before payload, preserves caller opts, and cleans descendant on exit 0 (linux /proc)
ok 48 - filtered detached fork gates before payload, preserves caller opts, and cleans descendant on exit 0 (forced ps)
ok 49 - stopping a verifier pane via MachineService Stop cleans up TERM-resistant detached fixture after checkout removal
1..49
# tests 49
# suites 0
# pass 49
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 20555.73074
```

### 5. Portable filtered-fork repro via `npm --prefix viewer test` (`linux /proc` and `forced ps`)

```text
$ WC_REPO_ROOT="$(pwd)" WC_PROBE_OUT=".../probe-proc.json" npm --prefix viewer test -- .../probe-fork.test.js
npm exit 0
{"registeredBeforePayload":true,"liveAfterRunner":false,"identity":{"pid":2022286,"pgid":2022261,"sid":2022261,"start":"95679950","startMs":null,"group":false,"capturedAt":1796601939635}}

$ NODE_OPTIONS="--require .../hide-proc.js" WC_REPO_ROOT="$(pwd)" WC_PROBE_OUT=".../probe-ps.json" npm --prefix viewer test -- .../probe-fork.test.js
npm exit 0
{"registeredBeforePayload":true,"liveAfterRunner":false,"identity":{"pid":2028114,"pgid":2028090,"sid":2028090,"start":"95682348","startMs":null,"group":false,"capturedAt":1796601963618}}
```

### 6. Git diff check

```text
$ git diff --check
(exit 0, no output)
```

### 7. Socket base hardening & kill-server timeout re-check

```text
$ node --test test-support/test/verifier-pane-cleanup.test.js
raw exit 0
ok 1 - stopping a verifier pane via MachineService Stop cleans up TERM-resistant detached fixture after checkout removal
# tests 1
# pass 1
# fail 0
# duration_ms 2695.225962

$ TMPDIR="$DEEP_TMP" node test-support/supervised-run.js --timeout-ms 600000 --label pane-deep -- node --test test-support/test/verifier-pane-cleanup.test.js
deep supervised exit 0
ok 1 - stopping a verifier pane via MachineService Stop cleans up TERM-resistant detached fixture after checkout removal
# tests 1
# pass 1
# fail 0
# duration_ms 2711.400335

$ stat -c "%a %u" "/tmp/wc-pane-test-$(id -u)"
700 1000
```

## Gaps / Could not do

None.

## Choices

- `test-support/supervised-registry.js` & `test-support/supervised-watchdog.js`: Placed the shared `buildNodeOptions` helper in `supervised-registry.js` and updated `supervised-watchdog.js` to call it instead of creating a new file that test copy-lists would need to include.
- `test-support/detached-preload.js`: Prepended `['--require', __filename]` to `execArgv` in `wrappedFork` (only when not already present) and preserved `WHEELCHAIR_SUPERVISED_REGISTRY`, `WHEELCHAIR_SUPERVISED_LAUNCH_ID`, `WHEELCHAIR_TEST_RUN_DIR`, `WHEELCHAIR_SUPERVISED_LABEL`, and `NODE_OPTIONS` alongside the caller's `opts.env` and `opts.execArgv`.
- `test-support/test/verifier-pane-cleanup.test.js`: Used `/tmp/wc-pane-test-<uid>` with `makeTemp('vp-', socketBase)` for `tmuxSocket` only, and removed `socketDir` in `t.after` after `tmux kill-server` while leaving `wheelchair-test-run-*` teardown to `run-dir.js`.
- `AGENTS.md`, `CONTRIBUTING.md`, `protocol/app/verifier.md`: Updated only the `viewer/test/helpers/server.js` pointers (`164` / `164-165`) and recorded the shifted `viewer/server.js` pointers in `CONTRIBUTING.md:119` as a note rather than modifying them.
