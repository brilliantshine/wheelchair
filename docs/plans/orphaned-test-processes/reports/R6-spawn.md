# Remediation R6-spawn report

Plan: `orphaned-test-processes`
Base commit: `5166e9bb5`

## Changes by file

- [test-support/detached-preload.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w14/test-support/detached-preload.js#L118-L321):
  - Added bounded, non-blocking shebang header inspection (`SHEBANG_READ_BYTES = 256`, `O_RDONLY | O_NONBLOCK`, `fstatSync`, `probeShebangInterpreter`) inside `probeExecutable` (up to depth 3), constraining the newline search to `buf.subarray(0, bytesRead).indexOf(0x0a, 2)` and treating non-round-tripping UTF-8 shebang bytes, overlong headers, and unreadable scripts as `'inconclusive'` (`'gate'`) while classifying definite missing or non-executable interpreters as `'missing'` / `'non-executable'` (`'native'`).
  - Updated `resolveCwd` to treat non-round-tripping UTF-8 `cwd` Buffers as inconclusive (`{ ok: false, invalid: false }`), and to `statSync` explicit non-empty `cwd` values, classifying `ENOENT`, `ENOTDIR`, and non-directory `cwd` targets as `{ ok: false, invalid: true }` (`'native'`) while keeping inconclusive stat errors gated.
  - Updated `resolveRawSearchPath` to treat an enumerable own data `PATH: undefined` property as Node's omitted-PATH search (`/bin:/usr/bin`), while keeping inherited, non-enumerable, accessor, and non-string `PATH` descriptors routed to `'gate'`.
  - Validated `opts.argv0` in `classifySpawnTarget` (routing non-string or NUL-byte values to `'native'` so Node throws `ERR_INVALID_ARG_TYPE` / `ERR_INVALID_ARG_VALUE`) and forwarded valid string `opts.argv0` to `ownership.buildAnchoredSpawn` while stripping `argv0` (and `shell`) from the `/bin/sh` gate `spawnOpts`.

- [test-support/process-ownership.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w14/test-support/process-ownership.js#L8-L11) and [test-support/process-ownership.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w14/test-support/process-ownership.js#L354-L369):
  - Extracted `ANCHOR_GATE_PREFIX` and added `ANCHOR_GATE_ARGV0_SCRIPT`, which keeps the `/bin/sh` anchor-and-gate loop and only after gate release invokes `exec /bin/bash -p -c 'a0="$1"; cmd="$2"; shift 2; exec -a "$a0" -- "$cmd" "$@"' _ "$@"` so caller `BASH_ENV` startup hooks do not run before the payload and command names starting with `-` are preserved.
  - Updated `buildAnchoredSpawn` to use positional args for both direct and `shell` invocation forms when `typeof argv0 === 'string'`, while keeping `ANCHOR_GATE_SCRIPT` (`exec "$@"`) unchanged for the default path.

- [test-support/test/supervised-run.test.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w14/test-support/test/supervised-run.test.js#L1698-L1986):
  - Added `detached spawn matches native control for missing shebang, absent cwd, and undefined own PATH`, verifying exact parity with a direct native `cp.spawn` control for missing shebang interpreters (absolute and via `PATH` + `cwd`), absent `cwd`, file-as-`cwd` (`ENOTDIR`), and missing command with enumerable own `PATH: undefined` without registering groups, plus valid shebang execution, `true` with `PATH: undefined`, overlong/non-UTF-8 shebang and non-UTF-8 `cwd` Buffer gating, and non-enumerable/inherited/getter `PATH: undefined` gating.
  - Added `detached spawn preserves valid argv0, skips Bash startup hooks, registers before start, and cleans up`, verifying `process.argv0` and `process.argv.slice(1)` on Node payloads, empty-string `argv0`, `null` `argv0`, `shell: true` with `argv0`, `-`-prefixed command names with `argv0`, `BASH_ENV` suppression, group registration before payload execution, native validation errors for invalid `argv0`, and exit cleanup.

## Validation

### 1. Focused detached-spawn tests (`supervised-run.js`)

```text
$ node test-support/supervised-run.js --timeout-ms 600000 --label supervised-run-focused -- node --test --test-name-pattern='detached spawn' test-support/test/supervised-run.test.js
exit 0
# Subtest: detached spawn preserves native ENOENT/EACCES, invalid input, missing custom shell, and gates empty/relative PATH, uncertain env, uid/gid, and inconclusive stat
ok 4 - detached spawn preserves native ENOENT/EACCES, invalid input, missing custom shell, and gates empty/relative PATH, uncertain env, uid/gid, and inconclusive stat
  ---
  duration_ms: 1260.900183
  type: 'test'
  ...
# Subtest: detached spawn native fallback that unexpectedly starts registers group immediately and is reaped on shutdown
ok 5 - detached spawn native fallback that unexpectedly starts registers group immediately and is reaped on shutdown
  ---
  duration_ms: 529.250645
  type: 'test'
  ...
# Subtest: detached spawn matches native control for missing shebang, absent cwd, and undefined own PATH
ok 6 - detached spawn matches native control for missing shebang, absent cwd, and undefined own PATH
  ---
  duration_ms: 1345.528363
  type: 'test'
  ...
# Subtest: detached spawn preserves valid argv0, skips Bash startup hooks, registers before start, and cleans up
ok 7 - detached spawn preserves valid argv0, skips Bash startup hooks, registers before start, and cleans up
  ---
  duration_ms: 890.216528
  type: 'test'
  ...
1..7
# tests 7
# suites 0
# pass 7
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 6836.655461
```

### 2. Full `test-support/test/supervised-run.test.js` (`supervised-run.js`)

```text
$ node test-support/supervised-run.js --timeout-ms 600000 --label supervised-run -- node --test test-support/test/supervised-run.test.js
exit 0
# Subtest: detached spawn preserves null, undefined, and object options overloads and native errors
ok 37 - detached spawn preserves null, undefined, and object options overloads and native errors
  ---
  duration_ms: 588.692639
  type: 'test'
  ...
# Subtest: detached spawn preserves native ENOENT/EACCES, invalid input, missing custom shell, and gates empty/relative PATH, uncertain env, uid/gid, and inconclusive stat
ok 38 - detached spawn preserves native ENOENT/EACCES, invalid input, missing custom shell, and gates empty/relative PATH, uncertain env, uid/gid, and inconclusive stat
  ---
  duration_ms: 1104.597579
  type: 'test'
  ...
# Subtest: detached spawn native fallback that unexpectedly starts registers group immediately and is reaped on shutdown
ok 39 - detached spawn native fallback that unexpectedly starts registers group immediately and is reaped on shutdown
  ---
  duration_ms: 312.962601
  type: 'test'
  ...
# Subtest: detached spawn matches native control for missing shebang, absent cwd, and undefined own PATH
ok 40 - detached spawn matches native control for missing shebang, absent cwd, and undefined own PATH
  ---
  duration_ms: 1162.744281
  type: 'test'
  ...
# Subtest: detached spawn preserves valid argv0, skips Bash startup hooks, registers before start, and cleans up
ok 41 - detached spawn preserves valid argv0, skips Bash startup hooks, registers before start, and cleans up
  ---
  duration_ms: 590.248436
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
# duration_ms 32666.673968
```

## Not run / limitations

- Did not run `test-support/full-run.sh`, `machine/test/try.test.js`, or browser suites in this worker lane per brief instructions.
- On the gated `argv0` path, `/bin/sh` is still the direct child spawned by `origSpawn` before `exec /bin/bash -p ... exec -a`, so `child.spawnfile` / `child.spawnargs` on the Node `ChildProcess` handle reflect `/bin/sh` while the payload process observes the exact `process.argv0` and `process.argv`.

## Choices

- `test-support/detached-preload.js`: Bounded shebang inspection to `SHEBANG_READ_BYTES = 256` with `O_RDONLY | O_NONBLOCK` and `fstatSync` regular-file verification, capping interpreter recursion at depth 3; overlong first lines, non-round-tripping UTF-8 bytes, or unreadable scripts fall back to `'inconclusive'` (`'gate'`).
- `test-support/process-ownership.js`: Used `/bin/bash -p -c` with `exec -a "$a0" -- "$cmd" "$@"` only after gate release when `typeof argv0 === 'string'`, keeping `/bin/sh` and `exec "$@"` for all default spawns without `argv0`.
