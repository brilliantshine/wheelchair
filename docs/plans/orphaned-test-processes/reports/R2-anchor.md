# R2-anchor: Retain positive process-group anchor proof through forced shutdown

## Changes by file

- `test-support/process-ownership.js`:
  - Added `ANCHOR_PROC_SCRIPT` (`trap "" TERM; printf "%s\n" "$$" > "$1"; exec /bin/sleep "$2"`) and updated `ANCHOR_GATE_SCRIPT` so the registered anchor installs `SIG_IGN` on `SIGTERM` before writing the `$anchor_file` ready marker and `exec`ing `/bin/sleep` (preserving `SIGTERM` ignore across `exec`).
  - Updated `isOnlyAnchorAlive` to verify both `record.anchor.pid` and `record.anchor.start`.
  - Added `isTargetGracefullyStopped` and `{ allowAnchorOnly = false }` support to `waitStoppedSync` and `waitStoppedAsync` so graceful-stop waits treat anchor-only groups as ready for immediate final containment while final `SIGKILL` waits still await actual exit of the anchor.
- `test-support/detached-preload.js`:
  - Updated the `detached: true` `fork` anchor spawn to use `/bin/sh -c ownership.ANCHOR_PROC_SCRIPT` so `fork` anchors also ignore `SIGTERM` and write `forkAnchorFile` only after installing the `SIGTERM` disposition, before `releaseGate(gateFile)` releases the forked child.
- `test-support/supervised-watchdog.js`:
  - Added `isTargetGracefullyStopped` in `cleanupOwnedWork`: skips `SIGTERM` and the `graceMs` wait when every target is already stopped or anchor-only, passes `{ allowAnchorOnly: true }` to `waitStoppedAsync` during the graceful phase, and still sends `SIGKILL` to every non-stopped group (while the live anchor still proves ownership) and awaits actual exit.
- `test-support/run-dir.js`:
  - Added `isRecordGracefullyStopped` and updated `cleanupNow` to pass `{ allowAnchorOnly: true }` to the graceful `waitStoppedSync` and always `SIGKILL` and await any remaining non-stopped group (including anchor-only groups).
- `test-support/test/supervised-run.test.js`:
  - Added regression tests for: `SIGTERM` handler spawning an ordinary `/bin/sleep 6` child and exiting under Linux (`env: {}`) and under forced `ps` (inherited env), gated detached `spawn` and `fork` with `SIGTERM` handlers spawning late children, and clean/prompt-`SIGTERM` exits completing without the 2-second grace delay.
- `test-support/test/run-dir.test.js`:
  - Added regression test for `ownership.waitStoppedSync(..., { allowAnchorOnly: true })` returning immediately for an anchor-only group while preserving full wait without `allowAnchorOnly` and stopping on `SIGKILL`.

## Validation

### 1. Reported late-child probes (before and after fix)
Before fix (reproduction):
```text
{"name":"late-child-confirm","exit":{"code":143,"signal":null},"latePid":1712992,"liveAfterReturn":true,"stderr":"supervised-run: late-child-confirm cleanup failed to stop all owned processes"}
{"name":"late-child-ps","exit":{"code":143,"signal":null},"latePid":1713325,"liveAfterReturn":true,"stderr":"supervised-run: late-child-ps cleanup failed to stop all owned processes"}
```
After fix:
```text
{"name":"late-child-confirm","exit":{"code":143,"signal":null},"elapsedMs":351,"latePid":1723477,"liveAfterReturn":false,"stderr":""}
{"name":"late-child-ps","exit":{"code":143,"signal":null},"elapsedMs":464,"latePid":1723533,"liveAfterReturn":false,"stderr":""}
```

### 2. Raw supervisor and run-dir tests
Command:
```bash
node --test test-support/test/supervised-run.test.js test-support/test/run-dir.test.js
```
Output:
```text
exit 0
  duration_ms: 539.466792
  type: 'test'
  ...
# Subtest: TERM handler spawning ordinary late child and exiting is contained (forced ps inherited-env late child)
ok 44 - TERM handler spawning ordinary late child and exiting is contained (forced ps inherited-env late child)
  ---
  duration_ms: 875.644301
  type: 'test'
  ...
# Subtest: gated detached spawn and fork retain TERM-ignoring anchor when TERM handler spawns late child
ok 45 - gated detached spawn and fork retain TERM-ignoring anchor when TERM handler spawns late child
  ---
  duration_ms: 664.448728
  type: 'test'
  ...
# Subtest: clean exit and prompt TERM exit do not incur default 2-second grace delay
ok 46 - clean exit and prompt TERM exit do not incur default 2-second grace delay
  ---
  duration_ms: 422.149082
  type: 'test'
  ...
1..46
# tests 46
# suites 0
# pass 46
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 19116.5335
```

### 3. Supervised supervisor and run-dir tests
Command:
```bash
node test-support/supervised-run.js --timeout-ms 600000 --label test-support -- node --test test-support/test/supervised-run.test.js test-support/test/run-dir.test.js
```
Output:
```text
exit 0
ok 40 - reaped detached leader with env-filtered descendant is cleaned up via retained anchor
  ---
  duration_ms: 429.947226
  type: 'test'
  ...
# Subtest: SIGTERM during already-started natural-exit cleanup retains 143 exit status
ok 41 - SIGTERM during already-started natural-exit cleanup retains 143 exit status
  ---
  duration_ms: 667.818643
  type: 'test'
  ...
# Subtest: preload path with spaces in NODE_OPTIONS loads without MODULE_NOT_FOUND
ok 42 - preload path with spaces in NODE_OPTIONS loads without MODULE_NOT_FOUND
  ---
  duration_ms: 210.61965
  type: 'test'
  ...
# Subtest: TERM handler spawning ordinary late child and exiting is contained (linux env-filtered late child)
ok 43 - TERM handler spawning ordinary late child and exiting is contained (linux env-filtered late child)
  ---
  duration_ms: 551.201074
  type: 'test'
  ...
# Subtest: TERM handler spawning ordinary late child and exiting is contained (forced ps inherited-env late child)
ok 44 - TERM handler spawning ordinary late child and exiting is contained (forced ps inherited-env late child)
  ---
  duration_ms: 776.172375
  type: 'test'
  ...
# Subtest: gated detached spawn and fork retain TERM-ignoring anchor when TERM handler spawns late child
ok 45 - gated detached spawn and fork retain TERM-ignoring anchor when TERM handler spawns late child
  ---
  duration_ms: 696.34398
  type: 'test'
  ...
# Subtest: clean exit and prompt TERM exit do not incur default 2-second grace delay
ok 46 - clean exit and prompt TERM exit do not incur default 2-second grace delay
  ---
  duration_ms: 414.038972
  type: 'test'
  ...
1..46
# tests 46
# suites 0
# pass 46
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 19016.285844
```

### 4. S1 runner fixture subset
Command:
```bash
node --test test-support/test/full-run.test.js test-support/test/under-load.test.js test-support/test/smoke-harness.test.js
```
Output:
```text
exit 0
# Subtest: reaps helper after normal exit
ok 20 - reaps helper after normal exit
  ---
  duration_ms: 552.033388
  type: 'test'
  ...
# Subtest: TERM reaps helper and command child
ok 21 - TERM reaps helper and command child
  ---
  duration_ms: 168.659362
  type: 'test'
  ...
# Subtest: stops with its helpers and command when its starter dies
ok 22 - stops with its helpers and command when its starter dies
  ---
  duration_ms: 1219.95692
  type: 'test'
  ...
1..22
# tests 22
# suites 0
# pass 22
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 78991.055359
```

### 5. Real browser cleanup
Command:
```bash
node test-support/check-browser-cleanup.js
```
Output:
```text
exit 0
check-browser-cleanup: normal ok (chromium pgid=1754400, firefox pgid=1754401, groups=2, exit=143)
check-browser-cleanup: launcher-sigkill ok (chromium pgid=1755247, firefox pgid=1755243, launchers=1754921,1754920, groups=2, exit=143)
```

## Unchecked / notes

- Forced-`ps` checks were executed on Linux with a `NODE_OPTIONS` preload hiding `/proc/self/stat`; not executed on a live macOS/Darwin host.

## Choices

- `test-support/process-ownership.js` (`ANCHOR_PROC_SCRIPT`): wrote `$anchor_file` with shell-builtin `printf "%s\n" "$$" > "$1"` after `trap "" TERM` rather than invoking `mv` so anchor startup succeeds even when `env: {}` clears `PATH`.
- `test-support/process-ownership.js` (`waitStoppedSync` / `waitStoppedAsync`): added an opt-in `{ allowAnchorOnly = false }` option rather than changing default stop semantics so final `SIGKILL` waits still await actual anchor exit.
- `test-support/process-ownership.js` (`isOnlyAnchorAlive`): matched `record.anchor.start` alongside `record.anchor.pid` when checking whether only the registered anchor remains alive in the group.
