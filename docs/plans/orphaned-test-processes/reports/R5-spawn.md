# Remediation R5-spawn report

Plan: `orphaned-test-processes`
Base commit: `97be8323d` (with partial work reused from `b7917c411`)

## Changes by file

- [test-support/detached-preload.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w13/test-support/detached-preload.js#L118-L241):
  - Added `probeExecutable`, `composePath`, `resolveCwd`, `resolveRawSearchPath`, and `classifySpawnTarget` before `nextGateFile()` in `cp.spawn`.
  - Admits raw native `origSpawn` only for definite native invalid shapes (`command` non-string or empty, invalid `opts.shell` type, invalid `opts.cwd` type/URL) and definite missing/non-executable targets (`ENOENT`/`ENOTDIR`, non-regular files, `EACCES` on `X_OK`).
  - Composes paths with `composePath` without lexical `path.resolve`/`path.join` normalization so symlink + `..` segments resolve in the kernel; resolves empty `PATH` (`''`), empty `PATH` segments (`':'`), and relative `PATH` segments against the caller's `cwd` (`opts.cwd || process.cwd()`), including relative configured `opts.shell` paths and shell commands looked up via `PATH`.
  - Infers default `/bin:/usr/bin` only when no `PATH` exists (`!('PATH' in opts.env)`); routes inherited, non-enumerable, accessor, and non-string `PATH` entries, non-object/array `opts.env`, `opts.uid`/`opts.gid` overrides, and inconclusive `statSync`/`accessSync` errors to `'gate'`.
  - If a native fallback unexpectedly starts a process (`child.pid > 0`), immediately registers the launched group via `registerAndRelease(child, command, 'detached-spawn', null, null)` with verified ownership and retains it for shutdown.

- [machine/test/try.test.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w13/machine/test/try.test.js#L107-L122):
  - Reused the partial worker's `metadata timeout in folder check is reported as a timeout` update (`metadataTimeout = 1200` ms, `ls-files -u` shim sleep `3` seconds).
  - Updated `first Try allows a slow ignored-files scan beyond the metadata deadline` (`metadataTimeout = 2000` ms, `ls-files -z --others --ignored` shim sleep `3` seconds) to allow more metadata startup time under contention while keeping the scan longer than the metadata deadline.
  - Updated `Status skips optional ancestry check when request budget is below 500ms` ([machine/test/try.test.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w13/machine/test/try.test.js#L916-L934)) to resolve real fixture `HEAD` and `wc/0123456789ab` commit IDs before the sub-500ms budget and stub `head`, `folderCheck`, `indexLock`, and `rev-parse` on `f.instance`, while invoking real `status`, recording whether `merge-base` was requested, and asserting `target_available === true`, `state === 'none'`, and `nothing_new === false`.

- [test-support/test/supervised-run.test.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w13/test-support/test/supervised-run.test.js#L1376-L1688):
  - Added `detached spawn preserves native ENOENT/EACCES, invalid input, missing custom shell, and gates empty/relative PATH, uncertain env, uid/gid, and inconclusive stat`, verifying native errors (`ENOENT`/`EACCES`/sync type/value errors) without group registration, and verifying that normal cwd-relative commands, empty `opts.cwd`, symlink + `..` paths, inherited/non-enumerable/accessor `PATH` descriptors, empty `PATH`, empty `PATH` segments, relative `PATH` against `opts.cwd`, relative `shell` paths, `uid`/`gid` launches, uncertain `opts.env` shapes, and inconclusive `statSync` stay gated and register before payload execution.
  - Added `detached spawn native fallback that unexpectedly starts registers group immediately and is reaped on shutdown`, verifying immediate verified group registration and watchdog cleanup when a native fallback unexpectedly spawns a live process.

## Validation

### 1. Focused detached-spawn ownership tests (`supervised-run.js`)

```text
$ node test-support/supervised-run.js --timeout-ms 600000 --label supervised-run-focused -- node --test --test-name-pattern='detached spawn' test-support/test/supervised-run.test.js
exit 0
# Subtest: detached spawn preserves native ENOENT/EACCES, invalid input, missing custom shell, and gates empty/relative PATH, uncertain env, uid/gid, and inconclusive stat
ok 4 - detached spawn preserves native ENOENT/EACCES, invalid input, missing custom shell, and gates empty/relative PATH, uncertain env, uid/gid, and inconclusive stat
  ---
  duration_ms: 731.166496
  type: 'test'
  ...
# Subtest: detached spawn native fallback that unexpectedly starts registers group immediately and is reaped on shutdown
ok 5 - detached spawn native fallback that unexpectedly starts registers group immediately and is reaped on shutdown
  ---
  duration_ms: 281.309765
  type: 'test'
  ...
1..5
# tests 5
# suites 0
# pass 5
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 3026.673325
```

### 2. Full `test-support/test/supervised-run.test.js` (`supervised-run.js`)

```text
$ node test-support/supervised-run.js --timeout-ms 600000 --label supervised-run -- node --test test-support/test/supervised-run.test.js
exit 0
# Subtest: detached spawn preserves null, undefined, and object options overloads and native errors
ok 37 - detached spawn preserves null, undefined, and object options overloads and native errors
  ---
  duration_ms: 442.746244
  type: 'test'
  ...
# Subtest: detached spawn preserves native ENOENT/EACCES, invalid input, missing custom shell, and gates empty/relative PATH, uncertain env, uid/gid, and inconclusive stat
ok 38 - detached spawn preserves native ENOENT/EACCES, invalid input, missing custom shell, and gates empty/relative PATH, uncertain env, uid/gid, and inconclusive stat
  ---
  duration_ms: 694.236038
  type: 'test'
  ...
# Subtest: detached spawn native fallback that unexpectedly starts registers group immediately and is reaped on shutdown
ok 39 - detached spawn native fallback that unexpectedly starts registers group immediately and is reaped on shutdown
  ---
  duration_ms: 281.309765
  type: 'test'
  ...
1..39
# tests 39
# suites 0
# pass 39
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 26531.262182
```

### 3. Four small machine test files (`bash machine/test/run.sh`)

```text
$ bash machine/test/run.sh machine/test/folder-tools-run.test.js machine/test/harness-install.test.js machine/test/key-redact.test.js machine/test/screen.test.js
exit 0
# Subtest: disabled openbox preserves root listing and direct focus
ok 108 - disabled openbox preserves root listing and direct focus
  ---
  duration_ms: 768.47109
  type: 'test'
  ...
# Subtest: openbox not on PATH keeps today's window handling
ok 109 - openbox not on PATH keeps today's window handling # SKIP openbox installed on host
  ---
  duration_ms: 35.936147
  type: 'test'
  ...
1..109
# tests 109
# suites 0
# pass 108
# fail 0
# cancelled 0
# skipped 1
# todo 0
# duration_ms 65624.185528
```

### 4. Focused `machine/test/try.test.js` cases (`bash machine/test/run.sh`)

```text
$ bash machine/test/run.sh --test-name-pattern='^(git runner spawn failure resolves and Try refuses without crashing|first Try allows a slow ignored-files scan beyond the metadata deadline|metadata timeout in folder check is reported as a timeout|Status skips optional ancestry check when request budget is below 500ms)$' machine/test/try.test.js
exit 0
# Subtest: git runner spawn failure resolves and Try refuses without crashing
ok 1 - git runner spawn failure resolves and Try refuses without crashing
  ---
  duration_ms: 78.125287
  type: 'test'
  ...
# Subtest: first Try allows a slow ignored-files scan beyond the metadata deadline
ok 2 - first Try allows a slow ignored-files scan beyond the metadata deadline
  ---
  duration_ms: 5869.022369
  type: 'test'
  ...
# Subtest: metadata timeout in folder check is reported as a timeout
ok 3 - metadata timeout in folder check is reported as a timeout
  ---
  duration_ms: 2636.71418
  type: 'test'
  ...
# Subtest: Status skips optional ancestry check when request budget is below 500ms
ok 4 - Status skips optional ancestry check when request budget is below 500ms
  ---
  duration_ms: 48.446786
  type: 'test'
  ...
1..4
# tests 4
# suites 0
# pass 4
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 8719.927524
```

## Not run / remaining gaps

- Did not run the full `machine/test/try.test.js` file or `test-support/full-run.sh` in this worker lane per brief instructions; an independent verifier will run the full suite after integration.
- In `screen.test.js`, `openbox not on PATH keeps today's window handling` was skipped by the host condition (`openbox installed on host`).

## Choices

- `test-support/detached-preload.js`: Kept empty `opts.cwd` (`''` / `Buffer.from('')`) resolving to `process.cwd()` and gated (`'gate'`), because on Linux `cp.spawn('/bin/pwd', [], { cwd: '' })` and `cwd: Buffer.from('')` succeed (`pid > 0`, `code: 0`) via `libuv` inheriting `process.cwd()`, unlike `cp.spawnSync` which returns `ENOENT`. Non-existent `cwd` (e.g. `'/nonexistent/wc-cwd-xyz'`) returns `ENOENT` and is covered as a native error.

- `test-support/detached-preload.js`: Treated `opts.env` non-object/array values, non-string `PATH`, `uid`/`gid` overrides, and non-`ENOENT`/`ENOTDIR`/`EACCES` `statSync`/`accessSync` errors as `'gate'` so only definite invalid shapes and definite missing/non-executable targets bypass the anchor gate.
- `machine/test/try.test.js`: Increased `metadataTimeout` to `2000` ms and the ignored-files shim sleep to `3` seconds in `first Try allows a slow ignored-files scan beyond the metadata deadline` so metadata calls have headroom under contention while still staying well within `tryFixture`'s `done()` polling window.
- `test-support/test/supervised-run.test.js`: Used a targeted `fs.statSync` patch inside the isolated child fixture to simulate both an inconclusive `EIO` stat (kept gated) and a native-fallback `ENOENT` race where the executable unexpectedly starts (immediately registered and reaped).
