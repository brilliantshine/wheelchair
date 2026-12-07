# R4-fork: Preserve native detached `child_process.fork` overloads, `node -e` parent behavior, and preload gate ordering

## Changes

- [test-support/detached-preload.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w9/test-support/detached-preload.js#L131-L173):
  - Updated `wrappedFork` to match stock Node `child_process.fork` overload normalization (`args == null` or `Array.isArray(args)` uses `options` when it is a non-null, non-array object; `typeof args === 'object'` treats `args` as `options`; invalid `args`/`options` and non-detached calls pass straight through to `origFork.apply(this, arguments)`).
  - Stopped modifying `execArgv` in `wrappedFork` (removed `hasPreloadArg` and `forkExecArgv` synthesis) so `origFork` preserves its native `execArgv === process.execArgv && process._eval != null` `-e` stripping for `node -e` parents as well as caller-supplied `execArgv`.
  - Passed `{ prepend: true }` to `registry.buildNodeOptions` so the supervision preload runs first in `NODE_OPTIONS` before any caller `NODE_OPTIONS` preload executes.
- [test-support/supervised-registry.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w9/test-support/supervised-registry.js#L12-L22):
  - Added `{ prepend = false }` option to `buildNodeOptions(existing, preloadPath, { prepend = false } = {})`. When `prepend` is `true`, `--require "<preloadPath>"` is placed at the start of `NODE_OPTIONS` (unless already at the start). Default `prepend: false` preserves existing append ordering for `supervised-watchdog.js`.
- [test-support/test/supervised-run.test.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w9/test-support/test/supervised-run.test.js#L1184-L1314):
  - Added bounded `linux /proc` and `forced ps` tests covering explicit `args`, `null` second arg with third `options`, `undefined` second arg with third `options`, object `options` as second arg, `node -e` parent with omitted `execArgv`, explicit `execArgv`, native `ERR_INVALID_ARG_TYPE` errors on invalid `args`/`options`, and a caller `NODE_OPTIONS` preload that verifies registration/gate completion before launching another detached fixture.

## Validation

### 1. Raw `supervised-run.test.js` and `run-dir.test.js`

Command:
```bash
node --test test-support/test/supervised-run.test.js test-support/test/run-dir.test.js > /tmp/wc-1000/53bc696f668b/wc-scratch-KgUWow/raw-tests.log 2>&1; echo "exit $?"; tail -n 80 /tmp/wc-1000/53bc696f668b/wc-scratch-KgUWow/raw-tests.log
```

Output:
```text
exit 0
ok 39 - forced ps backend: detached spawn and fork stop anchor promptly on clean exit
  ---
  duration_ms: 804.384652
  type: 'test'
  ...
# Subtest: reaped detached leader with env-filtered descendant is cleaned up via retained anchor
ok 40 - reaped detached leader with env-filtered descendant is cleaned up via retained anchor
  ---
  duration_ms: 376.532731
  type: 'test'
  ...
# Subtest: SIGTERM during already-started natural-exit cleanup retains 143 exit status
ok 41 - SIGTERM during already-started natural-exit cleanup retains 143 exit status
  ---
  duration_ms: 619.326106
  type: 'test'
  ...
# Subtest: preload path with spaces in NODE_OPTIONS loads without MODULE_NOT_FOUND
ok 42 - preload path with spaces in NODE_OPTIONS loads without MODULE_NOT_FOUND
  ---
  duration_ms: 161.857304
  type: 'test'
  ...
# Subtest: TERM handler spawning ordinary late child and exiting is contained (linux env-filtered late child)
ok 43 - TERM handler spawning ordinary late child and exiting is contained (linux env-filtered late child)
  ---
  duration_ms: 523.083054
  type: 'test'
  ...
# Subtest: TERM handler spawning ordinary late child and exiting is contained (forced ps inherited-env late child)
ok 44 - TERM handler spawning ordinary late child and exiting is contained (forced ps inherited-env late child)
  ---
  duration_ms: 866.40753
  type: 'test'
  ...
# Subtest: gated detached spawn and fork retain TERM-ignoring anchor when TERM handler spawns late child
ok 45 - gated detached spawn and fork retain TERM-ignoring anchor when TERM handler spawns late child
  ---
  duration_ms: 813.41868
  type: 'test'
  ...
# Subtest: clean exit and prompt TERM exit do not incur default 2-second grace delay
ok 46 - clean exit and prompt TERM exit do not incur default 2-second grace delay
  ---
  duration_ms: 511.939252
  type: 'test'
  ...
# Subtest: filtered detached fork gates before payload, preserves caller opts, and cleans descendant on exit 0 (linux /proc)
ok 47 - filtered detached fork gates before payload, preserves caller opts, and cleans descendant on exit 0 (linux /proc)
  ---
  duration_ms: 636.787817
  type: 'test'
  ...
# Subtest: filtered detached fork gates before payload, preserves caller opts, and cleans descendant on exit 0 (forced ps)
ok 48 - filtered detached fork gates before payload, preserves caller opts, and cleans descendant on exit 0 (forced ps)
  ---
  duration_ms: 1353.833506
  type: 'test'
  ...
# Subtest: detached fork preserves native overloads, node -e parent, explicit execArgv, and gates before caller NODE_OPTIONS preload (linux /proc)
ok 49 - detached fork preserves native overloads, node -e parent, explicit execArgv, and gates before caller NODE_OPTIONS preload (linux /proc)
  ---
  duration_ms: 1557.85403
  type: 'test'
  ...
# Subtest: detached fork preserves native overloads, node -e parent, explicit execArgv, and gates before caller NODE_OPTIONS preload (forced ps)
ok 50 - detached fork preserves native overloads, node -e parent, explicit execArgv, and gates before caller NODE_OPTIONS preload (forced ps)
  ---
  duration_ms: 3899.307915
  type: 'test'
  ...
1..50
# tests 50
# suites 0
# pass 50
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 30760.965575
```

### 2. Supervised `supervised-run.test.js` and `run-dir.test.js`

Command:
```bash
node test-support/supervised-run.js --timeout-ms 600000 --label test-support -- node --test test-support/test/supervised-run.test.js test-support/test/run-dir.test.js > /tmp/wc-1000/53bc696f668b/wc-scratch-KgUWow/supervised-tests.log 2>&1; echo "exit $?"; tail -n 80 /tmp/wc-1000/53bc696f668b/wc-scratch-KgUWow/supervised-tests.log
```

Output:
```text
exit 0
...
# Subtest: detached fork preserves native overloads, node -e parent, explicit execArgv, and gates before caller NODE_OPTIONS preload (linux /proc)
ok 49 - detached fork preserves native overloads, node -e parent, explicit execArgv, and gates before caller NODE_OPTIONS preload (linux /proc)
  ---
  duration_ms: 1418.847728
  type: 'test'
  ...
# Subtest: detached fork preserves native overloads, node -e parent, explicit execArgv, and gates before caller NODE_OPTIONS preload (forced ps)
ok 50 - detached fork preserves native overloads, node -e parent, explicit execArgv, and gates before caller NODE_OPTIONS preload (forced ps)
  ---
  duration_ms: 3919.969169
  type: 'test'
  ...
1..50
# tests 50
# suites 0
# pass 50
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 29212.669457
```

### 3. Targeted `npm --prefix viewer test` fork probes (`proc` and `forced ps`)

Command (`proc`):
```bash
FORK_PROBE_DIR="$SCRATCH/proc" FORK_PROBE_OWNERSHIP="$OWNERSHIP" npm --prefix viewer test -- "$SCRATCH/fork-probe.test.cjs" > "$SCRATCH/npm-probe-proc.log" 2>&1; echo "exit $?"; tail -n 40 "$SCRATCH/npm-probe-proc.log"
```

Output:
```text
exit 0

> agent-graph-viewer@1.0.0 test
> exec node ../test-support/viewer-node-run.js /tmp/wc-1000/53bc696f668b/wc-scratch-KgUWow/fork-probe.test.cjs

TAP version 13
# Subtest: targeted npm fork probe: overloads, eval parent, explicit execArgv, caller preload
ok 1 - targeted npm fork probe: overloads, eval parent, explicit execArgv, caller preload
  ---
  duration_ms: 320.391481
  type: 'test'
  ...
1..1
# tests 1
# suites 0
# pass 1
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 374.65264
```

Command (`forced ps`):
```bash
NODE_OPTIONS="--require $SCRATCH/hide-proc-stat.js" FORK_PROBE_FORCED_PS=1 FORK_PROBE_DIR="$SCRATCH/ps" FORK_PROBE_OWNERSHIP="$OWNERSHIP" npm --prefix viewer test -- "$SCRATCH/fork-probe.test.cjs" > "$SCRATCH/npm-probe-ps.log" 2>&1; echo "exit $?"; tail -n 40 "$SCRATCH/npm-probe-ps.log"
```

Output:
```text
exit 0

> agent-graph-viewer@1.0.0 test
> exec node ../test-support/viewer-node-run.js /tmp/wc-1000/53bc696f668b/wc-scratch-KgUWow/fork-probe.test.cjs

TAP version 13
# Subtest: targeted npm fork probe: overloads, eval parent, explicit execArgv, caller preload
ok 1 - targeted npm fork probe: overloads, eval parent, explicit execArgv, caller preload
  ---
  duration_ms: 1035.306094
  type: 'test'
  ...
1..1
# tests 1
# suites 0
# pass 1
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 1139.984596
```

All 14 captured descendant/preload-descendant PIDs across both `proc` and `forced ps` probes were verified `stopped=true` after `npm` exited.

## Anything Not Done

None.

## Choices

- `test-support/supervised-registry.js` (`buildNodeOptions`): Added `{ prepend = false }` so `detached-preload.js` (`wrappedFork`) prepends the supervision preload first while `supervised-watchdog.js` keeps appending it after any outer `NODE_OPTIONS` test shims such as `hide-proc-stat.js`.
- `test-support/test/supervised-run.test.js` (`caller-preload` in `forced ps`): In the `forced ps` test fixture, let the caller-preload's detached child exit cleanly before the forked child exits so the `hide-proc-stat.js` mock (loaded after the prepended supervision preload) does not leave a `/proc`-timestamped anchor for a `ps`-mode watchdog.
