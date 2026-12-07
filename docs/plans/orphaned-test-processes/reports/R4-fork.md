# R4-fork: Preserve native detached `child_process.fork` overloads, `node -e` parent behavior, and preload gate ordering

## Changes

- [test-support/detached-preload.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w9/test-support/detached-preload.js#L105-L176):
  - Extracted `resolveDetachedCall(args, options)` shared by both `wrappedSpawn` and `wrappedFork` to match stock Node overload normalization (`args == null` or `Array.isArray(args)` uses `options` when it is a non-null, non-array object; `typeof args === 'object'` treats `args` as `options`; invalid `args`/`options` and non-detached calls pass straight through to `origSpawn.apply`/`origFork.apply`).
  - Stopped modifying `execArgv` in `wrappedFork` (removed `hasPreloadArg` and `forkExecArgv` synthesis) so `origFork` preserves its native `execArgv === process.execArgv && process._eval != null` `-e` stripping for `node -e` parents as well as caller-supplied `execArgv`, and passed `{ prepend: true }` to `registry.buildNodeOptions` so the supervision preload runs first in `NODE_OPTIONS` before any caller `NODE_OPTIONS` preload executes.
- [test-support/supervised-registry.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w9/test-support/supervised-registry.js#L12-L22):
  - Added `{ prepend = false }` option to `buildNodeOptions(existing, preloadPath, { prepend = false } = {})`. When `prepend` is `true`, `--require "<preloadPath>"` is placed at the start of `NODE_OPTIONS` (unless already at the start). Default `prepend: false` preserves existing append ordering for `supervised-watchdog.js`.
- [test-support/test/supervised-run.test.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w9/test-support/test/supervised-run.test.js#L1184-L1372):
  - Added bounded `linux /proc` and `forced ps` tests covering explicit `args`, `null` second arg with third `options`, `undefined` second arg with third `options`, object `options` as second arg, `node -e` parent with omitted `execArgv`, explicit `execArgv`, native `ERR_INVALID_ARG_TYPE` errors on invalid `args`/`options`, and a caller `NODE_OPTIONS` preload that verifies registration/gate completion before launching another detached fixture.
  - Added `detached spawn preserves null, undefined, and object options overloads and native errors` verifying `spawn(cmd, null, opts)`, `spawn(cmd, undefined, opts)`, `spawn(cmd, opts)`, and native `ERR_INVALID_ARG_TYPE` errors.

## Validation

### 1. Raw `supervised-run.test.js` and `run-dir.test.js`

Command:
```bash
node --test test-support/test/supervised-run.test.js test-support/test/run-dir.test.js > /tmp/wc-1000/53bc696f668b/wc-scratch-YxAFcq/raw-tests.log 2>&1; echo "exit $?"; tail -n 80 /tmp/wc-1000/53bc696f668b/wc-scratch-YxAFcq/raw-tests.log
```

Output:
```text
exit 0
...
# Subtest: detached fork preserves native overloads, node -e parent, explicit execArgv, and gates before caller NODE_OPTIONS preload (forced ps)
ok 50 - detached fork preserves native overloads, node -e parent, explicit execArgv, and gates before caller NODE_OPTIONS preload (forced ps)
  ---
  duration_ms: 2563.208759
  type: 'test'
  ...
# Subtest: detached spawn preserves null, undefined, and object options overloads and native errors
ok 51 - detached spawn preserves null, undefined, and object options overloads and native errors
  ---
  duration_ms: 378.64926
  type: 'test'
  ...
1..51
# tests 51
# suites 0
# pass 51
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 22262.15334
```

### 2. Supervised `supervised-run.test.js` and `run-dir.test.js`

Command:
```bash
node test-support/supervised-run.js --timeout-ms 600000 --label test-support -- node --test test-support/test/supervised-run.test.js test-support/test/run-dir.test.js > /tmp/wc-1000/53bc696f668b/wc-scratch-YxAFcq/supervised-tests.log 2>&1; echo "exit $?"; tail -n 80 /tmp/wc-1000/53bc696f668b/wc-scratch-YxAFcq/supervised-tests.log
```

Output:
```text
exit 0
...
# Subtest: detached fork preserves native overloads, node -e parent, explicit execArgv, and gates before caller NODE_OPTIONS preload (forced ps)
ok 50 - detached fork preserves native overloads, node -e parent, explicit execArgv, and gates before caller NODE_OPTIONS preload (forced ps)
  ---
  duration_ms: 2739.36939
  type: 'test'
  ...
# Subtest: detached spawn preserves null, undefined, and object options overloads and native errors
ok 51 - detached spawn preserves null, undefined, and object options overloads and native errors
  ---
  duration_ms: 435.134466
  type: 'test'
  ...
1..51
# tests 51
# suites 0
# pass 51
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 24164.420432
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
