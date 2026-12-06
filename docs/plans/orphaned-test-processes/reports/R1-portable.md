# R1-portable: Portable group identity anchor and pre-TERM member snapshot

## Changes by file

- `test-support/process-ownership.js`:
  - Added `captureAnchorIdentity`, `snapshotGroupMembers`, `isOnlyAnchorAlive`, `stopAnchor`, `buildAnchoredSpawn`, `releaseGate`, `completeAnchoredGroupSync`, and `completeAnchoredGroupAsync`.
  - Updated `captureIdentity` to accept an optional verified `anchor` object and include it in `members` and `record.anchor`.
  - On the `ps` backend (`!procAvailable`), `buildAnchoredSpawn` wraps detached launches in `/bin/sh` with `ANCHOR_GATE_SCRIPT`, which starts a bounded `/bin/sleep` anchor in the same process group with stdio redirected away from pipes, writes its PID to `anchorFile`, and waits for `gateFile` before `exec "$@"`.
  - Normal Linux `/proc` paths (`procAvailable === true`) are preserved unchanged.
- `test-support/supervised-registry.js`:
  - Updated `registerGroup` to accept a pre-captured `metadata.identity` or `metadata.anchor`.
- `test-support/detached-preload.js`:
  - On `!ownership.procAvailable`, `wrappedSpawn` uses `ownership.buildAnchoredSpawn` and `completeAnchoredGroupSync` before releasing the gate, and `wrappedFork` passes `WHEELCHAIR_DETACHED_ANCHOR_FILE` so the forked child starts a bounded `/bin/sleep` anchor (unref'd) in the same group before waiting on `WHEELCHAIR_DETACHED_GATE_FILE`.
  - On `child.once('exit')`, calls `ownership.stopAnchor(record)` when `ownership.isOnlyAnchorAlive(record)` is true so clean child exits stop the anchor promptly and unregister the group.
- `test-support/supervised-watchdog.js`:
  - On `!ownership.procAvailable`, `runBoundedScript` and `main` (`commandChild`) launch via `ownership.buildAnchoredSpawn` and `ownership.completeAnchoredGroupAsync` before releasing the payload gate, passing `WHEELCHAIR_SUPERVISED_ANCHOR_SECS` in `childEnv`.
  - In `cleanupOwnedWork`, calls `ownership.snapshotGroupMembers(t)` on every verified group target before sending `SIGTERM`, preserving identity across `SIGTERM` -> `SIGKILL` even if `SIGTERM` kills both the group leader and the anchor before TERM-resistant descendants.
- `test-support/test/supervised-run.test.js`:
  - Added `writeHideProcPreload` and three forced-`ps` regression tests: lingering `/bin/sleep 6` descendant after immediate leader exit, `SIGTERM` killing group leader before a TERM-resistant descendant, and detached `spawn`/`fork` prompt anchor cleanup on clean exit.
- `test-support/test/run-dir.test.js`:
  - Added regression test for `ownership.snapshotGroupMembers` preserving verified group identity after the group leader dies on `SIGTERM`.

## Validation

### 1. Raw supervisor and run-dir tests
Command:
```bash
node --test test-support/test/supervised-run.test.js test-support/test/run-dir.test.js
```
Output:
```text
exit 0
  duration_ms: 734.734308
  type: 'test'
  ...
# Subtest: forced ps backend: success with lingering /bin/sleep 6 descendant exits 0 and cleans up descendant
ok 36 - forced ps backend: success with lingering /bin/sleep 6 descendant exits 0 and cleans up descendant
  ---
  duration_ms: 362.509747
  type: 'test'
  ...
# Subtest: forced ps backend: TERM killing group leader before TERM-resistant descendant still cleans up descendant
ok 37 - forced ps backend: TERM killing group leader before TERM-resistant descendant still cleans up descendant
  ---
  duration_ms: 654.130939
  type: 'test'
  ...
# Subtest: forced ps backend: detached spawn and fork stop anchor promptly on clean exit
ok 38 - forced ps backend: detached spawn and fork stop anchor promptly on clean exit
  ---
  duration_ms: 679.525684
  type: 'test'
  ...
1..38
# tests 38
# suites 0
# pass 38
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 11014.972861
```

### 2. Supervised supervisor and run-dir tests
Command:
```bash
node test-support/supervised-run.js --timeout-ms 600000 --label test-support -- node --test test-support/test/supervised-run.test.js test-support/test/run-dir.test.js
```
Output:
```text
exit 0
  duration_ms: 736.753199
  type: 'test'
  ...
# Subtest: forced ps backend: success with lingering /bin/sleep 6 descendant exits 0 and cleans up descendant
ok 36 - forced ps backend: success with lingering /bin/sleep 6 descendant exits 0 and cleans up descendant
  ---
  duration_ms: 380.567617
  type: 'test'
  ...
# Subtest: forced ps backend: TERM killing group leader before TERM-resistant descendant still cleans up descendant
ok 37 - forced ps backend: TERM killing group leader before TERM-resistant descendant still cleans up descendant
  ---
  duration_ms: 701.1486
  type: 'test'
  ...
# Subtest: forced ps backend: detached spawn and fork stop anchor promptly on clean exit
ok 38 - forced ps backend: detached spawn and fork stop anchor promptly on clean exit
  ---
  duration_ms: 734.820494
  type: 'test'
  ...
1..38
# tests 38
# suites 0
# pass 38
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 11588.0567
```

### 3. Targeted forced-ps reproduction
Command:
```bash
NODE_OPTIONS="--require $SCRATCH/hide-proc.js" TMPDIR="$SCRATCH" node test-support/supervised-run.js --timeout-ms 10000 --grace-ms 300 --label repro-ps -- node -e "const { spawn } = require('node:child_process'); const fs = require('node:fs'); const c = spawn('/bin/sleep', ['6'], { stdio: 'ignore' }); fs.writeFileSync('$SCRATCH/sleep.pid', String(c.pid)); process.exit(0);"
```
Output:
```text
exit 0
sleep 1272783 stopped
```

## Limitations / macOS note

- This remediation was implemented and verified on Linux using a fixture `NODE_OPTIONS` preload hiding only `fs.existsSync('/proc/self/stat')` to exercise the production `ps` fallback path; it was not executed directly on a Darwin/macOS host (`.github/workflows/macos.yml` covers live Darwin execution).
- On the `ps` backend, `lstart` has 1-second resolution (`Date.parse(lstart)`), and the anchor uses `/bin/sleep` with integer seconds bounded to `[30, 3600]`.

## Choices

- Placed the shared portable gated-anchor helpers inside `test-support/process-ownership.js` rather than adding a new file so existing fixture file-copy lists in `test-support/test/full-run.test.js` and `test-support/test/node-concurrency.test.js` remain valid without out-of-boundary edits.
- Bounded the `/bin/sleep` anchor duration to `Math.min(3600, Math.max(30, Math.ceil((timeoutMs + graceMs + killWaitMs) / 1000) + 30))` seconds (default `300` in `test-support/detached-preload.js`) and redirected its stdio to `/dev/null` so it never holds stdout/stderr pipes open.
- Used `printf '%s\n' "$anchor_pid" > "$anchor_file"` with a trailing-newline check in `readAnchorPid` (`test-support/process-ownership.js`) instead of external `mv`, keeping the gate free of extra binary dependencies under restricted `PATH`.
- Stopped detached anchors in `test-support/detached-preload.js` via `stopAnchor` only when `isOnlyAnchorAlive(record)` is true so lingering grandchildren in detached groups remain anchored until watchdog cleanup.
