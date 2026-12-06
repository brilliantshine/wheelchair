# R1-portable: Portable group identity anchor, pre-TERM member snapshot, and Round-1 runner fixes

## Changes by file

- `test-support/process-ownership.js`:
  - Added `captureAnchorIdentity`, `snapshotGroupMembers`, `isOnlyAnchorAlive`, `stopAnchor`, `buildAnchoredSpawn`, `releaseGate`, `acquireAnchoredGroupSync`, and `acquireAnchoredGroupAsync`.
  - Split identity acquisition from gate release: `acquireAnchoredGroup{Sync,Async}` returns a verified `record` with a live `anchor` only when `captureAnchorIdentity` and `verifyIdentity(record)` succeed, leaving gate release to the caller after publishing the registry record.
  - Updated `captureIdentity` to accept an optional verified `anchor` object and include it in `members` and `record.anchor`.
- `test-support/supervised-registry.js` (committed in `622b25705`):
  - Updated `registerGroup` to accept a pre-captured `metadata.identity` or `metadata.anchor`.
- `test-support/detached-preload.js`:
  - Uses release-gated `/bin/sleep` group anchoring (`acquireAnchoredGroupSync` -> `registry.registerGroup` -> `releaseGate`) for detached `spawn` and `fork` on both `/proc` and `ps` backends so reaped-launcher descendants that filter their environment remain anchored via retained verified ownership rather than marker-only matching, and only releases the gate after publishing a verified anchored record.
  - Skips spawning an anchor for nested `supervised-watchdog` launches (`opts.env[WATCHDOG_ROLE_ENV] === '1'`) so the anchor never holds a `lockFd` open past watchdog exit.
  - On `child.once('exit')`, calls `ownership.stopAnchor(record)` when `ownership.isOnlyAnchorAlive(record)` is true so clean child exits stop the anchor promptly and unregister the group.
- `test-support/supervised-watchdog.js`:
  - Uses release-gated `/bin/sleep` group anchoring (`acquireAnchoredGroupAsync` -> `registry.writeMeta` -> `releaseGate`) for `runBoundedScript` and `main` (`commandChild`) on both `/proc` and `ps` backends, publishing the verified anchored identity before releasing the payload gate and keeping the anchor bounded above `timeoutMs + graceMs + killWaitMs`.
  - Quotes `preloadPath` in `buildNodeOptions` (`--require "..."` with `"` and `\` escaped) so paths containing spaces do not fail with `MODULE_NOT_FOUND`.
  - In `finalizeAndExit`, if an interrupt/cancellation signal (`SIGTERM`, `SIGINT`, `SIGHUP`, `cancelled`, `owner-lost`, `caller-disconnected`) arrives while an already-started successful cleanup (`finalExitCode === 0`) is in progress, retains the non-zero interrupt status while finishing cleanup.
  - In `cleanupOwnedWork`, calls `ownership.snapshotGroupMembers(t)` on every verified group target before sending `SIGTERM`.
- `test-support/test/supervised-run.test.js`:
  - Added forced-`ps` regression tests (lingering `/bin/sleep 6` descendant after immediate leader exit, `SIGTERM` killing group leader before a TERM-resistant descendant, and detached `spawn`/`fork` prompt anchor cleanup on clean exit).
  - Added regression tests for: reaped detached leader with env-filtered descendant (`env: {}`), `SIGTERM` during already-started natural-exit cleanup returning `143`, and preload path with spaces in `NODE_OPTIONS`.
- `test-support/test/run-dir.test.js`:
  - Updated line 202 stale descendant assertion from `ownership.isAlive(grandchildPid), false` to `ownership.isStopped(grandchildPid), true` so confirmed zombies pass portably.
  - Added regression test for `ownership.snapshotGroupMembers`.

## Validation

### 1. Raw supervisor and run-dir tests
Command:
```bash
node --test test-support/test/supervised-run.test.js test-support/test/run-dir.test.js
```
Output:
```text
exit 0
  ---
  duration_ms: 269.579278
  type: 'test'
  ...
# Subtest: SIGTERM during already-started natural-exit cleanup retains 143 exit status
ok 40 - SIGTERM during already-started natural-exit cleanup retains 143 exit status
  ---
  duration_ms: 606.360674
  type: 'test'
  ...
# Subtest: preload path with spaces in NODE_OPTIONS loads without MODULE_NOT_FOUND
ok 41 - preload path with spaces in NODE_OPTIONS loads without MODULE_NOT_FOUND
  ---
  duration_ms: 151.717848
  type: 'test'
  ...
1..41
# tests 41
# suites 0
# pass 41
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 13709.81664
```

### 2. Supervised supervisor and run-dir tests
Command:
```bash
node test-support/supervised-run.js --timeout-ms 600000 --label test-support -- node --test test-support/test/supervised-run.test.js test-support/test/run-dir.test.js
```
Output:
```text
exit 0
  ---
  duration_ms: 246.693422
  type: 'test'
  ...
# Subtest: SIGTERM during already-started natural-exit cleanup retains 143 exit status
ok 40 - SIGTERM during already-started natural-exit cleanup retains 143 exit status
  ---
  duration_ms: 618.026329
  type: 'test'
  ...
# Subtest: preload path with spaces in NODE_OPTIONS loads without MODULE_NOT_FOUND
ok 41 - preload path with spaces in NODE_OPTIONS loads without MODULE_NOT_FOUND
  ---
  duration_ms: 179.934414
  type: 'test'
  ...
1..41
# tests 41
# suites 0
# pass 41
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 13726.934766
```

### 3. Targeted forced-ps reproduction
Command:
```bash
NODE_OPTIONS="--require $SCRATCH/hide-proc.js" TMPDIR="$SCRATCH" node test-support/supervised-run.js --timeout-ms 10000 --grace-ms 300 --label repro-ps -- node -e "const { spawn } = require('node:child_process'); const fs = require('node:fs'); const c = spawn('/bin/sleep', ['6'], { stdio: 'ignore' }); fs.writeFileSync('$SCRATCH/sleep.pid', String(c.pid)); process.exit(0);"
```
Output:
```text
exit 0
sleep 1337366 stopped
```

## Limitations / macOS note

- Verified on Linux using a fixture `NODE_OPTIONS` preload hiding only `fs.existsSync('/proc/self/stat')` to exercise the production `ps` fallback path; not executed directly on a Darwin/macOS host (`.github/workflows/macos.yml` covers live Darwin execution).
- On the `ps` backend, `lstart` has 1-second resolution (`Date.parse(lstart)`), and the anchor uses `/bin/sleep` with integer seconds bounded to `[30, 3600]`.

## Choices

- Enabled the release-gated `/bin/sleep` anchor on both `/proc` and `ps` backends (excluding nested `WATCHDOG_ROLE_ENV=1` watchdog spawns in `test-support/detached-preload.js` so `lockFd` is never held by an anchor) so env-filtered descendants on Linux and `ps`-backend descendants on Darwin share the same retained verified ownership path.
- Quoted `preloadPath` in `buildNodeOptions` (`test-support/supervised-watchdog.js`) with double quotes and backslash-escaping for `"` and `\` rather than modifying `supervised-run.js`.
- Retained non-zero interrupt status in `finalizeAndExit` (`test-support/supervised-watchdog.js`) only when `finalExitCode === 0` and `INTERRUPT_REASONS.has(reason)`, preserving any earlier non-zero command/timeout exit code.
