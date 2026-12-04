---
slug: tmp-cleanup
status: ready-for-review
created: 2026-12-04
---

# Automatic /tmp cleanup for long-running machines

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Per-session temp folders live under `/tmp` (a wheelchair-managed subfolder), deleted when the session stops and swept periodically when dead. | Keeps tests/browsers fast on tmpfs and works with Codex's `/tmp` sandbox without widening sandbox write roots; deleting on stop keeps `/tmp` small. | user |
| 2 | Isolate wheelchair's Claude sessions via `CLAUDE_CODE_TMPDIR` inside the session temp folder, and periodically sweep stale (> 24 h) leftovers directly in `/tmp` including `/tmp/claude-<uid>`, Playwright temp folders, and stray `wc-*` / `*-verifier*` folders. | Catches both future wheelchair sessions and tools/agents that hardcode `/tmp`, including `/tmp/claude-1000` (3.2 GB on hearth), while leaving active and recent manual sessions untouched. | user |
| 3 | Name the wheelchair-managed root `<tmpRoot>/wc-tmp-<uid>` (mode `0o700`, or `wc-tmp` when `process.getuid` is unavailable). Default `tmpRoot` to `/tmp` on POSIX (and `os.tmpdir()` on win32) for the real service (`stateDir === DEFAULT_STATE`), or `path.join(stateDir, 'tmp')` when an isolated `stateDir` is used without an explicit `tmpRoot`/`WHEELCHAIR_TMP_ROOT`. | Avoids cross-user collisions on shared `/tmp`, matches `/tmp` on both Linux and macOS (and Codex's literal `/tmp` sandbox write rule), and prevents isolated test fixtures from ever sweeping real `/tmp`. | defaulted |
| 4 | Run the sweeper once during `MachineService.init()` (after `recoverFromTmux()`) and periodically every 15 minutes (`WHEELCHAIR_TMP_SWEEP_MS`, default `900000`), using a 60 s grace period for dead managed session dirs and 24 h (`WHEELCHAIR_TMP_STALE_MS`, default `86400000`) for stale files inside live session dirs, stray `/tmp` leftovers, and `/tmp/claude-<uid>`. | Matches existing service sweepers (`sweepAgyTools` uses 60 s grace and `liveTmux() === null` bailout), cleans dead sessions promptly, keeps long-lived sessions from accumulating GBs, and gives manual runs a 24 h buffer. | defaulted |
| 5 | Sweep inside `<tmpRoot>/claude-<uid>/` and inside live managed session dirs recursively (bounded depth), unlinking only stale regular files (> 24 h) and `rmdir`ing only confirmed-empty stale subdirs without ever deleting `<tmpRoot>/claude-<uid>` or a live session root itself. | Claude Code stores task outputs under long-lived per-project subdirectories; unlinking stale files and pruning only confirmed-empty stale dirs prevents deleting active deeper files. | defaulted |
| 6 | Move `test-support/browser-workers.js` coordination directory off per-session `os.tmpdir()` to a per-user shared path (`WHEELCHAIR_BROWSER_WORKERS_DIR` or `/tmp/wheelchair-browser-tests-<uid>` on POSIX with mode `0o700` and ownership check, `os.tmpdir()` on win32). | Giving each session its own `TMPDIR` would otherwise isolate `os.tmpdir()` per session and break cross-session browser worker scaling; per-user naming avoids cross-user permission conflicts on macOS/Linux. | defaulted |
| 7 | Update `protocol/app/{verifier,worker,lead,sub-lead,mapper}.md` to direct agents to place scratch logs, briefs, baseline clones, isolated server data, and temporary profiles in fresh `mktemp -d "${TMPDIR:-/tmp}/..."` directories rather than hardcoded `/tmp` paths. | Prevents agents from bypassing per-session `TMPDIR` and avoids collisions or `/main` when `TMPDIR` is unset. | defaulted |
| 8 | Add optional connector machine member `tmpEnv(dir)` in `connectors/contract.js` and `connectors/README.md`, implemented by `connectors/claude/machine.js` returning `{ CLAUDE_CODE_TMPDIR: dir }`. | Keeps tool-specific env vars inside connectors so `machine/service.js` passes `machine/test/name-guard.test.js`. | review-round-1 |
| 9 | Replace raw `fs.rmSync(..., { recursive: true })` in `tmp-cleanup.js` with a bottom-up safe tree remover (`safeRemoveTree`) that checks `lstatSync`, UID ownership, and symlink policy at every node, and checks `wheelchair-test-run-*/owner.json` for live test owner/child PIDs before removing dead managed session dirs. | Prevents removing foreign-owned files or nested symlinks inside a same-user parent, and avoids deleting a dead session's temp dir while a test child process is still running. | review-round-1 |
| 10 | Keep Scope A strictly skipping live managed session dirs (no `pruneStaleFiles` inside live sessions), superseding the live-session pruning part of Decisions #4 and #5. Rely on deletion at stop, dead-session sweeping, and Scope C for `/tmp/claude-<uid>`. | Pruning inside live managed session dirs by mtime violates IDEA's constraint "Never delete temporary files belonging to a live session" and risks deleting active test `owner.json`, browser profiles, or multi-day agent scratch files; most bloat came from dead/stopped sessions and `/tmp/claude-<uid>`. | review-round-2 |
| 11 | Shorten `machine/test/pane-target.test.js` temp prefix and socket basename (`makeTempSync('p-')` and `t.sock`) so Unix socket paths stay well under macOS's 104-byte `sun_path` limit under `/tmp/wc-tmp-<uid>/<session-name>`. | Prevents `pane-target.test.js` from exceeding macOS's 104-byte Unix socket path limit when `TMPDIR` is a per-session folder. | review-round-2 |

## Spec

### Overview

This change adds automatic temporary-directory isolation and sweeping on the machine service:

1. **Per-session temp isolation and cleanup:** every managed tmux session launched by `machine/service.js` gets its own `TMPDIR` (plus any connector-supplied temp env such as Claude's `CLAUDE_CODE_TMPDIR` via `adapter.tmpEnv?.(dir)`) under `<tmpRoot>/wc-tmp-<uid>/<session-name>`. Live session folders are never modified or pruned; a session's folder is deleted when the session is confirmed stopped (`stop`, `stopFatal`, failed/cancelled start) and swept periodically if dead.
2. **Periodic stale-leftover sweeping:** on startup and every 15 minutes, a new `machine/lib/tmp-cleanup.js` helper sweeps:
   - dead session folders under `<tmpRoot>/wc-tmp-<uid>/` (skipping live sessions and surviving test runs),
   - stale (> 24 h) stray `wc-*`, `*-verifier*`, and `playwright*` entries directly under `<tmpRoot>` (and on macOS, also `os.tmpdir()` when running with the default real-service root and `os.tmpdir()` differs from `/tmp`), and
   - stale (> 24 h) regular files and confirmed-empty stale subdirectories inside `<tmpRoot>/claude-<uid>/`.

To preserve cross-session browser worker scaling once sessions have per-session `TMPDIR`, `test-support/browser-workers.js` uses a per-user shared directory on POSIX. `machine/test/pane-target.test.js` uses a shorter socket path so it stays within macOS's 104-byte Unix socket limit under per-session `TMPDIR`. Protocol instructions, the machine router, and the user guide (`docs/guide/machines.md`, `docs/guide/README.md`) are updated to match.

---

### 1. New module: `machine/lib/tmp-cleanup.js`

Dependency-free Node module exporting `createTmpCleanup(options)` and `parsePositiveMs(value, fallback)`.

#### Timing parser (`parsePositiveMs(value, fallback)`)
- Computes `const n = Math.floor(Number(value));` and returns `n` only when `Number.isFinite(n) && n >= 1` (and `value !== '' && value !== null && value !== undefined`), otherwise returns `fallback`.
- Rejects `NaN`, `Infinity`, `<= 0`, positive fractions `< 1` (such as `0.5` which would floor to `0`), empty string, `null`, `undefined`, and non-numeric strings so a malformed env var never makes age comparisons admit fresh entries.

#### Configuration & options
- `tmpRoot`: `path.resolve(options.tmpRoot || process.env.WHEELCHAIR_TMP_ROOT || (process.platform === 'win32' ? os.tmpdir() : '/tmp'))`
- `extraStrayRoots`: optional array of resolved directory paths (default `[]`). Used on macOS in real-service mode to pass `[path.resolve(os.tmpdir())]` when it differs from `tmpRoot` (resolved via `realpathSync` comparison so `/tmp` vs `/private/tmp` is not swept twice).
- `uid`: `options.uid ?? (typeof process.getuid === 'function' ? process.getuid() : null)`
- `managedRoot`: `path.join(tmpRoot, uid !== null ? 'wc-tmp-' + uid : 'wc-tmp')`
- `claudeRoot`: `uid !== null ? path.join(tmpRoot, 'claude-' + uid) : null`
- `managedGraceMs`: `parsePositiveMs(options.managedGraceMs, 60_000)` (60 s)
- `staleMs`: `parsePositiveMs(options.staleMs ?? process.env.WHEELCHAIR_TMP_STALE_MS, 86_400_000)` (24 h)
- `protectedPaths`: optional iterable of absolute paths (e.g. configured `WHEELCHAIR_FULL_RUN_LOCK` and `WHEELCHAIR_BROWSER_WORKERS_DIR`) resolved with `path.resolve`. Scope B protects any candidate whose resolved path equals a protected path OR is an ancestor directory containing a protected path (`p === entryPath || p.startsWith(entryPath + path.sep)`).
- `now`: `options.now || (() => Date.now())` (injectable clock for deterministic tests)
- `log`: `options.log || (() => {})`

#### Path, ownership, symlink & liveness safety helpers
1. **No path traversal:** entry basenames must not be `.`, `..`, or contain `/` or `\\`, and `path.dirname(entryPath)` must equal the parent directory.
2. **Session name validation:** `sessionDir(name)` accepts only names matching `/^wc-[A-Za-z0-9._-]+$/` (consistent with `safeName` in `machine/service.js`); any other name returns `null`.
3. **Root validation (`isSafeOwnedDir(dirPath)`):** uses `fs.lstatSync(dirPath)`. Returns `true` only if `stat.isDirectory()` (never a symlink) and `(uid === null || stat.uid === uid)`. If `managedRoot` or `claudeRoot` exists and fails this check, log a warning and refuse to use or sweep that root.
4. **Safe bottom-up tree removal (`safeRemoveTree(targetPath, { skipSymlinks })`):**
   - Never uses `fs.rmSync(..., { recursive: true })` on arbitrary trees.
   - Uses `fs.lstatSync` at every node:
     - If `uid !== null && stat.uid !== uid`: skip (return `false` = not completely removed).
     - If `stat.isSymbolicLink()`: if `skipSymlinks` is `true` (Scopes B and C), skip (return `false`); if `skipSymlinks` is `false` (Scope A `managedRoot`), unlink only the symlink with `fs.unlinkSync` without following it.
     - If `stat.isDirectory()`: because `lstatSync` has already confirmed it is a real directory owned by `uid`, if `(stat.mode & 0o700) !== 0o700`, `fs.chmodSync(targetPath, (stat.mode & 0o777) | 0o700)` so owned read-only trees (such as `machine/lib/shared-tools.js` outputs) can be listed and emptied without ever chmodding symlinks or foreign-owned paths. Then read entries with `fs.readdirSync`; recursively call `safeRemoveTree` on each child; only if every child was removed, remove the directory with `fs.rmdirSync(targetPath)` (ignoring `ENOENT`). If any child was skipped (foreign UID or skipped symlink) or failed, leave the parent directory intact and return `false`.
     - Otherwise (regular file / FIFO / socket): unlink with `fs.unlinkSync(targetPath)` (ignoring `ENOENT`).
5. **Bounded recursive newest-mtime check for Scope B (`newestMtimeMs(targetPath, rootStat, { maxDepth = 6, maxEntries = 2000 })`):**
   - Used for ambiguous stray entries in Scope B. For a non-directory, returns `rootStat.mtimeMs`.
   - Walks subdirectories up to `maxDepth` and `maxEntries` using `lstatSync` (never following symlinks). Tracks the maximum `mtimeMs` seen.
   - If the walk hits `maxDepth` (with uninspected subdirectories remaining), hits `maxEntries`, or fails to read a subdirectory (`EACCES`, etc.), conservatively returns `now()` so the stray candidate is treated as active and skipped rather than deleted.
6. **Dead managed-session grace check for Scope A (`deadManagedMtimeMs(dirPath, rootStat)`):**
   - Used for dead sessions inside `managedRoot` after `!isLiveSession(entry)` and `!hasLiveTestRun(entryPath)` have already ruled out liveness.
   - Starts with `Math.max(rootStat.mtimeMs, rootStat.ctimeMs)` and inspects up to 200 immediate children (depth 1, `lstatSync`, no `now()` overflow bailout) so large or deeply nested dead session trees (such as an interrupted verifier's baseline clone exceeding 2,000 entries or 6 levels) always become eligible for cleanup once `managedGraceMs` elapses.
7. **Live test-run check (`hasLiveTestRun(dirPath, { maxDepth = 4 })`):**
   - Recursively walks `dirPath` up to `maxDepth` using `lstatSync` (never following symlinks) looking for directories named `/^wheelchair-test-run-/`. This covers both top-level `$TMPDIR/wheelchair-test-run-*` and nested custom bases created inside scratch directories (e.g. `$TMPDIR/wc-scratch-XXXXXX/wheelchair-test-run-*`).
   - Helper `isPidAlive(pid)`: returns `true` if `Number.isInteger(pid) && pid > 0` and `process.kill(pid, 0)` succeeds or throws `EPERM`; `false` on `ESRCH`.
   - Helper `isGroupAlive(pid)`: on POSIX (`process.platform !== 'win32'`), returns `true` if `Number.isInteger(pid) && pid > 0` and `process.kill(-pid, 0)` succeeds or throws `EPERM`; `false` on `ESRCH`.
   - For each `wheelchair-test-run-*` directory:
     - If `owner.json` exists and parses cleanly: returns `true` if `isPidAlive(owner.pid)`, OR if any `child` in `owner.children || []` has `isPidAlive(child.pid)` OR (`child.group === true && isGroupAlive(child.pid)` — detecting surviving grandchildren in a tracked process group even after the group leader exited).
     - If `owner.json` is missing or unreadable/malformed: extracts the PID from the directory name `/^wheelchair-test-run-(\d+)-/` and returns `true` if `isPidAlive(Number(match[1]))`.
   - If any matched run is live, returns `true` so `removeSessionDir` and Scope A skip removing that session dir until the surviving test process/group exits.

#### Stale-file pruning helper (`pruneStaleFiles(dirPath, { maxDepth = 4 })`)
Used by Scope C (`claudeRoot`):
- Never deletes `dirPath` itself.
- Walks children up to `maxDepth` using `lstatSync`:
  - Skips symlinks and entries where `uid !== null && stat.uid !== uid`.
  - For a regular file: if `now() - stat.mtimeMs >= staleMs`, unlinks it with `fs.unlinkSync` and records it in `removed`.
  - For a directory: if `depth < maxDepth`, recurses into its children first; then re-reads the directory, and if it is empty and `now() - stat.mtimeMs >= staleMs`, removes it with `fs.rmdirSync` and records it in `removed`. At `depth === maxDepth`, never recursively deletes nonempty directories; only removes the directory with `fs.rmdirSync` if it is already empty and `now() - stat.mtimeMs >= staleMs`.

#### Methods
- `ensureSessionDir(name)`:
  - Validates `name` via `sessionDir(name)`. Returns `null` if invalid.
  - Creates `managedRoot` with `fs.mkdirSync(managedRoot, { recursive: true, mode: 0o700 })` if `ENOENT`, then verifies `isSafeOwnedDir(managedRoot)`.
  - Creates `dir = path.join(managedRoot, name)` with `mode: 0o700` if `ENOENT`, then verifies `isSafeOwnedDir(dir)`.
  - Returns `dir` on success, or `null` (logging the error) on any safety or filesystem failure. Never throws.
- `removeSessionDir(name)`:
  - Validates `name` via `sessionDir(name)`. Returns `false` if invalid.
  - Verifies `isSafeOwnedDir(managedRoot)`.
  - Inspects `entryPath = path.join(managedRoot, name)` with `lstatSync`. If `ENOENT`, returns `false`.
  - If `hasLiveTestRun(entryPath)` is `true`, skips deletion and returns `false` (periodic sweep cleans it once the test process exits).
  - Calls `safeRemoveTree(entryPath, { skipSymlinks: false })`. Catches and logs errors; never throws. Returns `true` if removed.
- `sweep({ liveTmux, startingNames })`:
  - **Active-session guard:** `liveTmux` is a `Set<string>` of live tmux session names or `null` when tmux could not be queried. **If `liveTmux === null`, abort immediately and delete nothing**, returning `{ skipped: true, removed: [] }`.
  - `starting`: converts `startingNames instanceof Map ? new Set(startingNames.keys()) : new Set(startingNames || [])`.
  - Helper `isLiveSession(name)`: returns `true` if `starting.has(name)` or `liveTmux.has(name)` or `liveTmux.has(name.replace(/[.:]/g, '_'))`.
  - Helper `matchesLivePrefix(entry)`: returns `true` if `isLiveSession(entry)` or if for any `liveName` in `liveTmux` or `starting`, `entry` equals `liveName` or starts with `liveName + '-'`, `liveName + '.'`, or `liveName + '_'` (checking both raw and `.`/`:` -> `_` normalized forms).
  - Runs three scopes in order, catching and logging per-entry errors so one failure does not abort the sweep:
    1. **Scope A — Managed root (`managedRoot`):**
       - If `managedRoot` does not exist, skip Scope A. If `!isSafeOwnedDir(managedRoot)`, log and skip Scope A.
       - For each entry in `managedRoot`:
         - Skip if `uid !== null && stat.uid !== uid`.
         - If `isLiveSession(entry)`: skip completely (`continue;`) — never delete or prune files inside a live managed session folder.
         - Otherwise (dead session):
           - Skip if `now() - deadManagedMtimeMs(entryPath, stat) < managedGraceMs`.
           - Skip if `stat.isDirectory() && hasLiveTestRun(entryPath)`.
           - Call `safeRemoveTree(entryPath, { skipSymlinks: false })`; if removed, record in `removed`.
    2. **Scope B — Stray leftovers directly in `tmpRoot` (and any `extraStrayRoots`):**
       - Protected names/paths: `path.basename(managedRoot)`, `claudeRoot ? path.basename(claudeRoot) : null`, `wheelchair-full-run.lock`, `wheelchair-browser-tests`, `wheelchair-browser-tests-<uid>`, any entry starting with `wheelchair-test-run-`, any regular file ending in `.lock` (protecting per-invocation caller overrides such as `WHEELCHAIR_FULL_RUN_LOCK=/tmp/wc-custom.lock` even when not in the service's own env), and any entry whose resolved `entryPath` equals OR is an ancestor of a path in `protectedPaths` (`p === entryPath || p.startsWith(entryPath + path.sep)`).
       - Match an entry `name` only if it matches one of:
         - Stray wheelchair dirs: `/^wc-/` — skip if `matchesLivePrefix(name)`.
         - Stray verifier dirs: `/^[A-Za-z0-9._-]+-verifier([._-].*)?$/` (covers `wheelchair-verifier.*`, `easy-tools-verifier.*`, `<project>-verifier*`).
         - Playwright temp/cache dirs: `/^playwright([-_.]|$)/` (covers `playwright-artifacts-*`, `playwright_chromiumdev_profile-*`, `playwright_firefoxdev_profile-*`, `playwright-transform-cache-*`, etc.).
       - Skip symlinks and entries where `uid !== null && stat.uid !== uid`.
       - Skip if `now() - newestMtimeMs(entryPath, stat) < staleMs`.
       - Call `safeRemoveTree(entryPath, { skipSymlinks: true })`; if removed, record in `removed`.
    3. **Scope C — Shared Claude temp dir (`claudeRoot`, i.e. `<tmpRoot>/claude-<uid>`):**
       - Only runs when `claudeRoot` is non-null and `isSafeOwnedDir(claudeRoot)`. Never deletes `claudeRoot` itself.
       - Calls `pruneStaleFiles(claudeRoot, { maxDepth: 4 })`.
  - Returns `{ skipped: false, removed }`.

---

### 2. Connector contract addition (`connectors/contract.js`, `connectors/README.md`, `connectors/claude/machine.js`)

- Add optional machine-half member `tmpEnv` to `connectors/contract.js` (`OPTIONAL.machine`) and document it in `connectors/README.md`:
  - Signature: `tmpEnv(dir)` returning an object of extra env vars (e.g. `{ CLAUDE_CODE_TMPDIR: dir }`) to set alongside `TMPDIR` when a session has a managed temp dir.
- Implement `tmpEnv(dir) { return dir ? { CLAUDE_CODE_TMPDIR: dir } : {}; }` in `connectors/claude/machine.js`.
- `machine/service.js` calls `adapter.tmpEnv?.(sessionTmpDir)` with zero tool-name literals, preserving `machine/test/name-guard.test.js`.

---

### 3. Integration in `machine/service.js`

- **Default `tmpRoot` isolation (critical for tests):**
  - If `options.tmpRoot` is explicitly passed: `tmpRoot = path.resolve(options.tmpRoot)`, `extraStrayRoots = []`.
  - Else if `this.stateDir !== path.resolve(DEFAULT_STATE)` (isolated stateDir, including all `machine/test/` fixtures and `test-support/smoke/harness.js`): `tmpRoot = path.join(this.stateDir, 'tmp')`, `extraStrayRoots = []`. Always ignores ambient `process.env.WHEELCHAIR_TMP_ROOT` so fixtures never sweep host `/tmp` even when run from a shell configured for the real service.
  - Else (real `wheelchair-machine` service, `this.stateDir === path.resolve(DEFAULT_STATE)`): if `process.env.WHEELCHAIR_TMP_ROOT` is set, `tmpRoot = path.resolve(process.env.WHEELCHAIR_TMP_ROOT)`, `extraStrayRoots = []`; otherwise `tmpRoot = process.platform === 'win32' ? os.tmpdir() : '/tmp'`, and on macOS (`process.platform === 'darwin'`), if `fs.realpathSync(os.tmpdir()) !== fs.realpathSync('/tmp')`, pass `extraStrayRoots: [os.tmpdir()]`.
- **Protected coordination paths:**
  - Build `protectedPaths` from `[process.env.WHEELCHAIR_FULL_RUN_LOCK, process.env.WHEELCHAIR_BROWSER_WORKERS_DIR].filter(Boolean)`.
- **Construction:**
  - Instantiate `this.tmpCleanup = createTmpCleanup({ tmpRoot, extraStrayRoots, protectedPaths, staleMs: options.tmpStaleMs, managedGraceMs: options.tmpManagedGraceMs, log: error => this.log(error) })`.
- **Session launch (`launchEnv`, `prepareLaunch`, `startIn`, `runSwitch`):**
  - In `prepareLaunch` (used by both `startIn` and `runSwitch`), call `const sessionTmpDir = this.tmpCleanup.ensureSessionDir(session.name)`.
  - Pass `sessionTmpDir` into `launchEnv(session, adapter, codexHome, sessionTmpDir)`. At the end of `launchEnv` (after existing entries so the `WHEELCHAIR_SESSION_TOKEN` splice index at `machine/service.js:1292` is unchanged), when `sessionTmpDir` is non-null, append `['TMPDIR', sessionTmpDir]` and `...Object.entries(adapter.tmpEnv?.(sessionTmpDir) || {})`.
  - On `startIn` error/cancellation (`machine/service.js:1009-1015`), check `const live = this.liveTmux()`; only if `live !== null && !live.has(name) && !live.has(name.replace(/[.:]/g, '_'))`, call `this.tmpCleanup.removeSessionDir(name)`.
- **Session stop & fatal stop:**
  - Helper `isTmuxDead(live, name)`: returns `live !== null && !live.has(name) && !live.has(name.replace(/[.:]/g, '_'))`.
  - In `stop(name)` (`machine/service.js:1715-1740`): after `tmux kill-session`, check `this.isTmuxDead(this.liveTmux(), name)`; only when `true`, call `this.tmpCleanup.removeSessionDir(name)`. (If `tmux` is unreachable or the session is still live, preserve the temp dir for the periodic sweeper.)
  - In `stopFatal(session)` (`machine/service.js:1322-1343`): normalize the name check (`if (!this.isTmuxDead(live, session.name)) return { pending: true, end_reason: session.end_reason };`); after marking `stopped`, call `this.tmpCleanup.removeSessionDir(session.name)`.
- **Startup & periodic sweep:**
  - Add `sweepTmp()` on `MachineService`: guarded by `this.tmpSweeping`; passes `{ liveTmux: this.liveTmux(), startingNames: new Set(this.startingNames.keys()) }` to `this.tmpCleanup.sweep(...)` inside `try/catch`.
  - Call `this.sweepTmp()` in `init()` after `recoverFromTmux()`.
  - Register `this.tmpCleanupTimer = setInterval(() => this.sweepTmp(), parsePositiveMs(options.tmpSweepMs ?? process.env.WHEELCHAIR_TMP_SWEEP_MS, 900_000))` and `.unref()`.
  - Clear `this.tmpCleanupTimer` in `this.server.once('close', ...)` (`machine/service.js:3086`).

---

### 4. Per-user shared browser-worker coordination (`test-support/browser-workers.js`)

- Add `workersDir()` helper:
  - If `process.env.WHEELCHAIR_BROWSER_WORKERS_DIR` is set, return `path.resolve(process.env.WHEELCHAIR_BROWSER_WORKERS_DIR)`.
  - On POSIX (`process.platform !== 'win32'`), return `path.join('/tmp', typeof process.getuid === 'function' ? 'wheelchair-browser-tests-' + process.getuid() : 'wheelchair-browser-tests')`.
  - On `win32`, return `path.join(os.tmpdir(), 'wheelchair-browser-tests')`.
- Before reading/writing PID markers in `decide()`:
  - Create the dir with `mode: 0o700` if missing, and verify via `lstatSync` that it is a real directory owned by `process.getuid()` (on POSIX).
  - If verification or registration fails (e.g. symlink or foreign-owned path), fall back safely to `workers = 2` instead of throwing out of `decide()`.
- Export `workersDir` alongside existing exports.

#### macOS Unix socket path length (`machine/test/pane-target.test.js`)
- Update `machine/test/pane-target.test.js` to use `const root = makeTempSync('p-'), socket = path.join(root, 't.sock');` (saving 13 bytes) so tmux socket paths stay well under macOS's 104-byte `sun_path` limit when `TMPDIR` is `/tmp/wc-tmp-<uid>/<session-name>`.

---

### 5. Protocol guidance (`protocol/app/{verifier,worker,lead,sub-lead,mapper}.md`)

- `protocol/app/verifier.md`:
  - Running commands / logs: note that wheelchair sets `$TMPDIR` to a session-scoped temp folder; create a fresh scratch folder with `mktemp -d "${TMPDIR:-/tmp}/wc-scratch-XXXXXX"` for logs, baseline clones, and isolated app `--cache-root` / `--state-dir` rather than writing directly to `/tmp` or a fixed `$TMPDIR/main` path.
- `protocol/app/worker.md`:
  - Running tests & isolated desktop/browser profiles: put test logs and temporary `--user-data-dir` / app data dirs inside `mktemp -d "${TMPDIR:-/tmp}/wc-scratch-XXXXXX"` rather than directly in `/tmp`.
- `protocol/app/lead.md`, `protocol/app/sub-lead.md`, `protocol/app/mapper.md`:
  - Add a one-line note where scratch files (briefs, card JSONs) are mentioned: put scratch files under `${TMPDIR:-/tmp}` rather than hardcoded `/tmp`.

---

### 6. Guide & router updates

- `machine/AGENTS.md`: add `lib/tmp-cleanup.js` to the file/role table (per `CONTRIBUTING.md`).
- `docs/guide/machines.md`: add a short Q&A entry ("How does wheelchair clean up temporary files?") explaining per-session temp isolation, automatic 24 h sweeping of stale `/tmp` leftovers (including `/tmp/claude-<uid>`, `wc-*`, `*-verifier*`, and `playwright*`), and the optional environment variables (`WHEELCHAIR_TMP_ROOT`, `WHEELCHAIR_TMP_SWEEP_MS`, `WHEELCHAIR_TMP_STALE_MS`, `WHEELCHAIR_BROWSER_WORKERS_DIR`), with a `Source:` line.
- `docs/guide/README.md`: add the link under `## Machines and Windows`.

---

### Edge cases & non-goals

- **Tmux unreachable (`liveTmux() === null`):** sweep aborts immediately and deletes nothing; `stop()` / `stopFatal()` preserve session temp dirs.
- **Symlink attacks & foreign-owned files:** `safeRemoveTree` and `pruneStaleFiles` inspect every node with `lstatSync` and check `stat.uid === uid`; symlinks in Scopes B and C are skipped (never followed or deleted, leaving their parent non-empty); symlinks inside `managedRoot` are unlinked without following; foreign-owned files anywhere in a tree are skipped, preventing deletion of their parent.
- **Live sessions & surviving test processes:** `startingNames` keys and live tmux names (raw and `.`/`:` -> `_` normalized) are protected; dead session dirs with live `wheelchair-test-run-*/owner.json` owner or child PIDs are skipped until those processes exit.
- **Configured coordination paths:** `WHEELCHAIR_FULL_RUN_LOCK` and `WHEELCHAIR_BROWSER_WORKERS_DIR` (plus defaults and `wheelchair-test-run-*`) are excluded from Scope B.
- **Codex sandbox compatibility:** in real-service mode on POSIX, `managedRoot` is `/tmp/wc-tmp-<uid>`, which is inside `/tmp` where Codex's `workspace-write` and `permissions.wc.filesystem` (`"/tmp"="write"`) grant write access.
- **Non-goals:** no changes to `systemd-tmpfiles` or OS mount sizing, no changes to `machine/lib/aside-turns.js`, no changes to thread worktree retention or archive behavior.

---

### Validation commands

Targeted unit and integration tests (all test temp folders allocated via `test-support/run-dir.js`, never touching real `/tmp`):

1. `node --test machine/test/tmp-cleanup.test.js` — new unit & service-integration tests covering:
   - `parsePositiveMs` rejecting `NaN`, `0`, `0.5` (positive fraction < 1 ms), negative, `Infinity`, and non-numeric strings (verifying invalid `WHEELCHAIR_TMP_STALE_MS` falls back to 24 h and never admits fresh entries).
   - `ensureSessionDir` / `removeSessionDir` (creation, mode `0o700`, invalid names, symlink/wrong-UID refusal).
   - `hasLiveTestRun` with real `test-support/run-dir.js` records: both top-level and nested custom bases (`runDir(nestedBase)`), live owner PID, and dead owner / dead group leader with a live grandchild in a `trackChild(..., { group: true })` process group.
   - `safeRemoveTree`: removes owned read-only (`0o500`) directories containing read-only (`0o400`) files; preserves nested symlinks (Scopes B/C) and foreign-owned files (verified UID check) and never follows symlinks.
   - Scope A: removes dead managed session dirs older than grace period (including deep/large trees > 6 levels / > 2000 entries); keeps live tmux sessions (including `.`/`:` -> `_` normalized names), `startingNames` (`Map` keys), and fresh dirs; leaves live session dirs and all files inside them completely untouched (even files > 24 h); aborts completely when `liveTmux === null`.
   - Scope B: removes stale (> 24 h) `wc-*`, `<proj>-verifier*`, and `playwright*` dirs; keeps live `wc-*` prefix matches, recent (< 24 h) dirs, dirs with recently modified deep child files (depth > 1), symlinks, configured `WHEELCHAIR_FULL_RUN_LOCK` / `WHEELCHAIR_BROWSER_WORKERS_DIR` paths **and their ancestor directories** (e.g. `/tmp/wc-coordination/full-run.lock`), `.lock` files, default coordination names, `wheelchair-test-run-*`, and unrelated dirs; covers `extraStrayRoots`.
   - Scope C: recursively removes stale (> 24 h) regular files and confirmed-empty stale subdirs inside `claude-<uid>/`, preserves recent files, preserves nonempty dirs at max depth, preserves `claude-<uid>` itself, skips symlinks.
   - `MachineService` integration: isolated `stateDir` defaults `tmpRoot` to `<stateDir>/tmp` even when ambient `process.env.WHEELCHAIR_TMP_ROOT` is set (never sweeping host `/tmp`); Claude launch sets `TMPDIR` and `CLAUDE_CODE_TMPDIR` via `adapter.tmpEnv`; Codex/other launches set `TMPDIR` without `CLAUDE_CODE_TMPDIR`; slow launch holding `startingNames` beyond grace period is protected; `stop()` and `stopFatal()` check normalized `liveTmux()` before removing session temp dir and preserve it when `liveTmux() === null`; `init()` runs startup sweep; `tmpCleanupTimer` clears cleanly on server close.
   - Codex sandbox compatibility: unit-checks that `connectors/codex/machine.js` grants `/tmp` write access and real-service `sessionTmpDir` lives inside `/tmp`; when `codex` is installed and signed in, runs a sandboxed Codex write to a temp file inside `/tmp/wc-tmp-<uid>/<test-session>` (cleaned up in `finally`, skipping cleanly when Codex is unavailable).
   - Rendered verifier prompt check: renders a verifier prompt via `viewer/app/prompt.js` and asserts it includes `${TMPDIR:-/tmp}/wc-scratch-` and retains comparison-clone and isolated-server instructions.
2. `bash machine/test/run.sh machine/test/tmp-cleanup.test.js machine/test/service.test.js machine/test/name-guard.test.js machine/test/connectors-contract.test.js`
3. `TMPDIR=/tmp/wc-tmp-100000/wc-94ea48bd3e2a-verifier-2 node --test machine/test/pane-target.test.js` (with the directory created and removed around the test; confirms Unix socket path stays within macOS's 104-byte limit under a production-shaped `TMPDIR`).
4. `node --test test-support/test/browser-workers.test.js` — including tests confirming `decide()` uses per-user shared dir on POSIX even when `TMPDIR` varies, respects `WHEELCHAIR_BROWSER_WORKERS_DIR`, and falls back to 2 workers on an unsafe/symlinked dir.
5. `node --test test-support/test/run-dir.test.js`
6. `node --test machine/test/folder-tools-codex-sandbox.test.js` (verifies keyed folder-tool sandbox boundaries against real Codex when installed, skips otherwise).

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| Sweeping files > 24 h old inside `/tmp/claude-<uid>` and stray > 24 h `wc-*` / `*-verifier*` / `playwright*` dirs in `/tmp` relies on mtime (not open-fd inspection) for non-wheelchair manual runs. | Collin explicitly chose 24 h mtime sweeping (Decision #2) because `/tmp/claude-1000` (3.2 GB) and stray verifier/Playwright dirs filled hearth's `/tmp`; 24 h recursive mtime + live-session prefix guard is the agreed balance, and Scope C never deletes `/tmp/claude-<uid>` itself or nonempty dirs at max depth. | review-round-1 |
| A detached non-test child process (such as a stray Playwright browser launched outside `run-dir.js`) surviving `tmux kill-session` after `stop()` could still hold open file descriptors while its dead session dir is removed. | On POSIX, unlinking preserves open fds until the process exits; any `ENOTEMPTY` race is logged and retried by the 15-minute sweeper after the 60 s grace period, and `run-dir.js` test processes are explicitly guarded via `owner.json` PID checks. | review-round-1 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-04

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| mechanics | blocking | Scope B depth-1 (200 children) mtime check misses deeper active files; matching name + old mtime could hit active runs. | upheld | Replaced depth-1 check with bounded recursive `newestMtimeMs` (depth 6, cap 2000, conservative `now()` on cap/error); retained user-approved 24 h Scope B sweep with live-session prefix guard and documented residual manual-run mtime tradeoff in Accepted Risks. |
| mechanics | blocking | Scope C depth-4 branch recursively deletes nonempty trees; live manual Claude sessions could lose > 24 h files. | upheld | Removed recursive `rmSync` at max depth in `pruneStaleFiles` (only unlinks stale regular files and `rmdir`s confirmed-empty stale dirs); documented user-approved 24 h `/tmp/claude-<uid>` tradeoff in Accepted Risks. |
| mechanics | blocking | `stop()` ignores tmux kill result and `stopFatal()` checks raw name instead of tmux-normalized name. | upheld | Added `isTmuxDead(live, name)` checking `live !== null` and both raw and `.`/`:` -> `_` normalized names in `stop()`, `stopFatal()`, and failed `startIn`; preserves temp dir when tmux is unreachable or session still live. |
| mechanics | blocking | Absent tmux session doesn't prove surviving test/browser child processes stopped. | upheld | Added `hasLiveTestRun(dirPath)` checking `wheelchair-test-run-*/owner.json` live owner/child PIDs before removing dead session dirs; recorded detached non-test browser fd behavior in Accepted Risks. |
| mechanics | blocking | Recursive `rmSync` checks only top-level UID and deletes nested symlinks in Scope B. | upheld | Replaced raw `rmSync` with bottom-up `safeRemoveTree` checking `lstatSync`, UID, and symlink policy at every node (Scopes B/C skip symlinks; Scope A unlinks symlinks without following; foreign-owned files are never deleted). |
| mechanics | blocking | Existing service tests pass isolated `stateDir` without `tmpRoot`, so startup sweep would wipe real `/tmp`. | upheld | Default `tmpRoot` to `path.join(this.stateDir, 'tmp')` whenever `this.stateDir !== path.resolve(DEFAULT_STATE)` and no explicit `tmpRoot`/`WHEELCHAIR_TMP_ROOT` is set. |
| mechanics | blocking | `session.cli === 'claude'` in `machine/service.js` fails `name-guard.test.js`. | upheld | Added optional connector member `tmpEnv(dir)` in `connectors/contract.js` and `connectors/README.md`, implemented in `connectors/claude/machine.js`; added `connectors-contract.test.js` to validation. |
| mechanics | major | `this.startingNames` is a `Map`, not a `Set`. | upheld | Pass `new Set(this.startingNames.keys())` in `sweepTmp()` and accept `Map` defensively in `tmp-cleanup.js`; added slow-launch test case. |
| mechanics | major | `tmpRoot` default `os.tmpdir()` misses `/tmp` on macOS and mismatches Codex `/tmp` sandbox when overridden. | upheld | Default real-service `tmpRoot` to `/tmp` on POSIX (matching Codex sandbox), plus `extraStrayRoots: [os.tmpdir()]` on macOS when distinct from `/tmp`; added `folder-tools-codex-sandbox.test.js` to validation. |
| mechanics | major | Scope B protects only default coordination basenames, not custom `WHEELCHAIR_FULL_RUN_LOCK` or `WHEELCHAIR_BROWSER_WORKERS_DIR`. | upheld | Added `protectedPaths` option populated from `WHEELCHAIR_FULL_RUN_LOCK` and `WHEELCHAIR_BROWSER_WORKERS_DIR` and excluded in Scope B. |
| mechanics | major | Fixed `/tmp/wheelchair-browser-tests` causes cross-user permission conflicts on POSIX. | upheld | Changed POSIX default in `test-support/browser-workers.js` to per-user `/tmp/wheelchair-browser-tests-<uid>` (mode `0o700`) with `lstatSync` ownership check and safe fallback to `workers = 2`. |
| mechanics | minor | Role guidance `$TMPDIR/main` resolves to `/main` if unset and collides on second baseline comparison. | upheld | Updated protocol guidance to use `mktemp -d "${TMPDIR:-/tmp}/wc-scratch-XXXXXX"`. |
| mechanics | minor | Constructor passed `tmpStaleMs` instead of `staleMs`; malformed `WHEELCHAIR_TMP_STALE_MS` becomes `NaN`. | upheld | Mapped `staleMs: options.tmpStaleMs` explicitly and added `parsePositiveMs(value, fallback)` validation with unit tests. |
| intent | major | Existing machine tests with fake tmux would sweep real `/tmp`. | upheld | Same fix as mechanics #6: isolate `tmpRoot` to `<stateDir>/tmp` when `stateDir !== DEFAULT_STATE`. |
| intent | major | Live long-running sessions (leads/sub-leads) never have their own temp dir cleaned until stop. | upheld | Added `pruneStaleFiles` (> 24 h) inside live session dirs during Scope A sweeps without deleting the session root itself. |
| intent | minor | `$TMPDIR` guidance omitted `lead.md`, `sub-lead.md`, and `mapper.md`. | upheld | Added `${TMPDIR:-/tmp}` scratch-dir guidance to `lead.md`, `sub-lead.md`, and `mapper.md`. |
| intent | minor | `this.startingNames` is a `Map`, not a `Set`. | upheld | Same fix as mechanics #8. |
| intent | minor | On macOS, `tmpRoot` defaulted to `os.tmpdir()` and missed `/tmp`. | upheld | Same fix as mechanics #9. |

### Round 2 — 2026-12-04

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 1:**
- Default `tmpRoot` is `/tmp` on POSIX for the real service (`stateDir === DEFAULT_STATE`), `path.join(stateDir, 'tmp')` for isolated `stateDir`s (preventing test fixtures from sweeping host `/tmp`), plus `extraStrayRoots: [os.tmpdir()]` on macOS when distinct from `/tmp`.
- Moved `CLAUDE_CODE_TMPDIR` into a new optional connector member `tmpEnv(dir)` (`connectors/contract.js`, `connectors/README.md`, `connectors/claude/machine.js`) so `machine/service.js` passes `name-guard.test.js`.
- Replaced raw `rmSync` with bottom-up `safeRemoveTree` checking `lstatSync`, UID, and symlink policy at every node; replaced depth-1 mtime check with bounded recursive `newestMtimeMs`; removed recursive `rmSync` at max depth in `pruneStaleFiles`.
- Added `pruneStaleFiles` (> 24 h) inside live managed session dirs in Scope A so multi-day sessions do not accumulate GBs.
- Added `isTmuxDead(live, name)` normalized check in `stop()`, `stopFatal()`, and failed `startIn`, plus `hasLiveTestRun()` checking `wheelchair-test-run-*/owner.json` PIDs.
- Passed `new Set(this.startingNames.keys())`, fixed `staleMs` option mapping, added `parsePositiveMs` validation, added `protectedPaths` for custom `WHEELCHAIR_FULL_RUN_LOCK` / `WHEELCHAIR_BROWSER_WORKERS_DIR`, switched `browser-workers.js` to per-user `/tmp/wheelchair-browser-tests-<uid>` with safe fallback, and expanded protocol guidance to `lead.md`, `sub-lead.md`, `mapper.md`, `verifier.md`, and `worker.md` using `mktemp -d "${TMPDIR:-/tmp}/wc-scratch-XXXXXX"`.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | `pruneStaleFiles` inside live managed session dirs violates IDEA's constraint "Never delete temporary files belonging to a live session" and risks deleting multi-day scratch files. | upheld | Removed live-session pruning from Scope A (Decision #10); live managed sessions are completely untouched until stop. |
| intent | minor | Validation command 5 (`folder-tools-codex-sandbox.test.js`) checks keyed folder tools, not sandboxed Codex writes under `/tmp/wc-tmp-<uid>/<name>`. | upheld | Clarified command 6 description and added a dedicated Codex sandbox `/tmp/wc-tmp-<uid>` write check in `tmp-cleanup.test.js`. |
| intent | minor | Spec does not update `docs/guide/` (`docs/guide/machines.md` and `docs/guide/README.md`) for user-facing `/tmp` sweeping and env vars. | upheld | Added `docs/guide/machines.md` Q&A entry and `docs/guide/README.md` link in Spec §6. |
| mechanics | blocking | Live-session `pruneStaleFiles` uses mtime alone and can delete active test `owner.json` or browser profiles. | upheld | Same fix as intent #1: removed live-session pruning from Scope A. |
| mechanics | blocking | `hasLiveTestRun` only scans immediate children and probes individual PIDs, missing nested custom bases and `group: true` tracked process groups whose leader exited. | upheld | Updated `hasLiveTestRun` to walk up to depth 4, probe `-child.pid` for `child.group === true` on POSIX, fall back to dirname PID when `owner.json` is unreadable, and validate with real `run-dir.js` records. |
| mechanics | blocking | Applying bounded `newestMtimeMs` (2000 entries / depth 6) to dead managed sessions makes large baseline clones permanently ineligible for cleanup. | upheld | Added `deadManagedMtimeMs` (root stat + up to 200 immediate children, no `now()` overflow bailout) for Scope A dead sessions after liveness is ruled out, keeping conservative `newestMtimeMs` for Scope B. |
| mechanics | blocking | Per-session `TMPDIR` can push `machine/test/pane-target.test.js`'s `tmux.sock` past macOS's 104-byte Unix socket limit. | upheld | Shortened `pane-target.test.js` temp prefix and socket basename (`makeTempSync('p-')`, `t.sock`; Decision #11) and added validation under a production-shaped `TMPDIR`. |
| mechanics | blocking | `protectedPaths` only compares top-level candidate, leaving ancestor dirs of configured locks eligible, and misses per-invocation caller overrides. | upheld | Protected ancestor directories (`p === entryPath || p.startsWith(entryPath + path.sep)`) and `.lock` regular files in Scope B. |
| mechanics | blocking | Ambient `WHEELCHAIR_TMP_ROOT` took precedence over isolated `stateDir` in fixtures. | upheld | Changed precedence so isolated `stateDir !== DEFAULT_STATE` always defaults to `<stateDir>/tmp` unless `options.tmpRoot` is explicitly passed. |
| mechanics | major | `safeRemoveTree` fails on same-user read-only directories (e.g. `shared-tools.js`). | upheld | Added `chmodSync(..., mode | 0o700)` inside `safeRemoveTree` for confirmed real, owned directories before reading/removing, with unit test. |
| mechanics | minor | `parsePositiveMs` accepts `0.5` and floors it to `0`. | upheld | Validated `Math.floor(Number(value)) >= 1` and added `0.5` to parser tests. |
| mechanics | minor | Validation omitted rendered-protocol check for verifier scratch guidance. | upheld | Added rendered verifier prompt check in Validation commands. |
| mechanics | minor | `folder-tools-codex-sandbox.test.js` never tests writes to assigned `TMPDIR`. | upheld | Same fix as intent #2. |

### Round 3 — 2026-12-04

**Lanes:** pending start.

**Changed since Round 2:**
- Removed live-session `pruneStaleFiles` from Scope A (Decision #10) so live managed session dirs are never touched; kept `pruneStaleFiles` strictly for Scope C (`claude-<uid>`).
- Updated `hasLiveTestRun` to walk nested custom bases up to depth 4, probe process groups (`-child.pid`) when `child.group === true` on POSIX, and fall back to dirname PID when `owner.json` is unreadable.
- Separated `deadManagedMtimeMs` (Scope A dead sessions, no overflow bailout so large/deep baseline clones are cleaned) from conservative `newestMtimeMs` (Scope B stray dirs).
- Shortened `machine/test/pane-target.test.js` socket path (`makeTempSync('p-')`, `t.sock`; Decision #11) and added production-shaped `TMPDIR` validation.
- Extended Scope B protection to ancestor directories of `protectedPaths` and regular `.lock` files.
- Fixed `tmpRoot` precedence so isolated `stateDir` ignores ambient `WHEELCHAIR_TMP_ROOT` unless `options.tmpRoot` is explicitly passed.
- Added owned-directory `chmodSync(..., mode | 0o700)` inside `safeRemoveTree` after `lstatSync` + UID checks; fixed `parsePositiveMs` to reject `< 1` fractions like `0.5`; added `docs/guide/machines.md` & `docs/guide/README.md` updates, Codex sandbox `/tmp/wc-tmp-<uid>` write test, and rendered verifier prompt check.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-12-04: IDEA.md confirmed in thorough mode; PLAN.md created.
- 2026-12-04: Q1 and Q2 settled by user; Spec completed and status set to `ready-for-review`.
- 2026-12-04: Round 1 triaged (18 findings upheld and resolved in Spec); starting Round 2.
- 2026-12-04: Round 2 triaged (13 findings upheld and resolved in Spec); starting Round 3.
