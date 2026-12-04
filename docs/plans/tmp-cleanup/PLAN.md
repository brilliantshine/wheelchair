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
| 3 | Name the wheelchair-managed root `<tmpRoot>/wc-tmp-<uid>` (mode `0o700`, or `wc-tmp` when `process.getuid` is unavailable), defaulting `tmpRoot` to `options.tmpRoot || process.env.WHEELCHAIR_TMP_ROOT || os.tmpdir()`. | Avoids cross-user collisions on shared `/tmp`, matches `/tmp` on Linux where Codex allows writes, works on macOS, and allows isolated test roots via `options.tmpRoot`. | defaulted |
| 4 | Run the sweeper once during `MachineService.init()` (after `recoverFromTmux()`) and periodically every 15 minutes (`WHEELCHAIR_TMP_SWEEP_MS`, default `900000`), using a 60 s grace period for dead managed session dirs and 24 h (`WHEELCHAIR_TMP_STALE_MS`, default `86400000`) for stray `/tmp` and `/tmp/claude-<uid>` entries. | Matches existing service sweepers (`sweepAgyTools` uses 60 s grace and `liveTmux() === null` bailout), cleans dead sessions promptly without risking mid-start sessions, and gives manual runs a full 24 h buffer. | defaulted |
| 5 | Sweep inside `<tmpRoot>/claude-<uid>/` recursively (up to bounded depth) rather than only checking top-level project subdirectories, removing stale files/dirs (> 24 h) and pruning empty stale subdirs without deleting `<tmpRoot>/claude-<uid>` itself. | Claude Code stores task outputs under long-lived per-project subdirectories in `/tmp/claude-<uid>/`; top-level-only mtime checks would never clean old outputs inside an active project folder. | defaulted |
| 6 | Move `test-support/browser-workers.js` coordination directory off per-session `os.tmpdir()` to a shared path (`WHEELCHAIR_BROWSER_WORKERS_DIR` or `/tmp/wheelchair-browser-tests` on POSIX, `os.tmpdir()` on win32). | Giving each session its own `TMPDIR` would otherwise isolate `os.tmpdir()` per session and break cross-session browser worker scaling. | defaulted |
| 7 | Update `protocol/app/verifier.md` and `protocol/app/worker.md` to direct verifiers and workers to place scratch logs, baseline clones, isolated server data, and temporary profiles inside `$TMPDIR` rather than directly in `/tmp`. | Prevents agents from bypassing the per-session `TMPDIR` by hardcoding `/tmp/<name>` paths. | defaulted |

## Spec

### Overview

This change adds two layers of automatic temporary-directory management on the machine service:

1. **Per-session temp isolation and immediate cleanup:** every managed tmux session launched by `machine/service.js` gets its own `TMPDIR` (and `CLAUDE_CODE_TMPDIR` for Claude sessions) under `<tmpRoot>/wc-tmp-<uid>/<session-name>`, deleted when the session stops (`stop`, `stopFatal`, failed/cancelled start) and swept periodically if the session died without stopping cleanly.
2. **Periodic stale-leftover sweeping:** on startup and every 15 minutes, a new `machine/lib/tmp-cleanup.js` helper sweeps:
   - dead session folders under `<tmpRoot>/wc-tmp-<uid>/`,
   - stale (> 24 h) stray `wc-*`, `*-verifier*`, and `playwright*` entries directly under `<tmpRoot>`, and
   - stale (> 24 h) files and empty stale subdirectories inside `<tmpRoot>/claude-<uid>/`.

To preserve cross-session browser worker scaling once sessions have per-session `TMPDIR`, `test-support/browser-workers.js` is updated to use a shared directory on POSIX. Protocol instructions for verifiers and workers are updated to use `$TMPDIR` for scratch files.

---

### 1. New module: `machine/lib/tmp-cleanup.js`

Dependency-free Node module exporting `createTmpCleanup(options)` (or class `TmpCleanup`).

#### Configuration & options
- `tmpRoot`: `path.resolve(options.tmpRoot || process.env.WHEELCHAIR_TMP_ROOT || os.tmpdir())`
- `uid`: `options.uid ?? (typeof process.getuid === 'function' ? process.getuid() : null)`
- `managedRoot`: `path.join(tmpRoot, uid !== null ? 'wc-tmp-' + uid : 'wc-tmp')`
- `claudeRoot`: `uid !== null ? path.join(tmpRoot, 'claude-' + uid) : null`
- `managedGraceMs`: `options.managedGraceMs ?? 60_000` (60 s)
- `staleMs`: `options.staleMs ?? Number(process.env.WHEELCHAIR_TMP_STALE_MS || 86_400_000)` (24 h)
- `now`: `options.now || (() => Date.now())` (injectable clock for deterministic tests)
- `log`: `options.log || (() => {})`

#### Path & ownership safety helpers
Before creating, descending into, or deleting any entry:
1. **No path traversal:** entry basenames must not be `.`, `..`, or contain `/` or `\\`, and `path.dirname(entryPath)` must equal the parent directory.
2. **Session name validation:** `sessionDir(name)` accepts only names matching `/^wc-[A-Za-z0-9._-]+$/` (consistent with `safeName` in `machine/service.js`); any other name returns `null`.
3. **No symlink following:** always inspect with `fs.lstatSync`.
   - For `managedRoot` and `claudeRoot`: if the path exists and is a symlink, not a directory, or (when `uid !== null`) `stat.uid !== uid`, log a warning and refuse to use or sweep that root.
   - Inside `managedRoot`: if an entry is a symlink, remove only the symlink (`fs.rmSync(entryPath, { force: true })`) without recursing into its target; skip entries where `uid !== null && stat.uid !== uid`.
   - Directly in `tmpRoot` and inside `claudeRoot`: **skip symlinks completely** (`if (stat.isSymbolicLink()) continue`) and skip entries where `uid !== null && stat.uid !== uid`.
4. **Effective mtime for directories (`effectiveMtimeMs(dirPath, dirStat)`):**
   - For a non-directory, returns `dirStat.mtimeMs`.
   - For a directory, returns the maximum of `dirStat.mtimeMs` and the `lstatSync().mtimeMs` of up to the first 200 immediate children (ignoring `ENOENT` races). This avoids treating a directory with recently written child files as stale.

#### Methods
- `ensureSessionDir(name)`:
  - Validates `name` via `sessionDir(name)`. Returns `null` if invalid.
  - Verifies `managedRoot` safely (creates it with `fs.mkdirSync(managedRoot, { recursive: true, mode: 0o700 })` if `ENOENT`; if it exists, verifies `lstatSync` is a real directory owned by `uid`).
  - Creates `dir = path.join(managedRoot, name)` with `mode: 0o700` if `ENOENT`; if it exists, verifies `lstatSync` is a real directory owned by `uid`.
  - Returns `dir` on success, or `null` (logging the error) on any safety or filesystem failure. Never throws.
- `removeSessionDir(name)`:
  - Validates `name` via `sessionDir(name)`. Returns `false` if invalid.
  - Verifies `managedRoot` is a real directory owned by `uid`.
  - Inspects `entryPath = path.join(managedRoot, name)` with `lstatSync`. If `ENOENT`, returns `false`. If owned by another UID, logs and returns `false`. If symlink, unlinks the symlink only. Otherwise removes recursively with `fs.rmSync(entryPath, { recursive: true, force: true })`.
  - Catches and logs any filesystem error; never throws. Returns `true` if removed.
- `sweep({ liveTmux, startingNames })`:
  - **Active-session guard:** `liveTmux` is a `Set<string>` of live tmux session names or `null` when tmux could not be queried. **If `liveTmux === null`, abort immediately and delete nothing**, returning `{ skipped: true, removed: [] }`.
  - `startingNames` is an iterable/Set of session names currently starting.
  - Helper `isLiveSession(name)`: returns `true` if `starting.has(name)` or `liveTmux.has(name)` or `liveTmux.has(name.replace(/[.:]/g, '_'))`.
  - Helper `matchesLivePrefix(entry)`: returns `true` if `isLiveSession(entry)` or if for any `liveName` in `liveTmux` or `starting`, `entry === liveName` or `entry.startsWith(liveName + '-')` or `entry.startsWith(liveName + '.')` or `entry.startsWith(liveName + '_')` (also checking `.`/`:` -> `_` normalized form).
  - Runs three scopes in order, catching and logging per-entry errors so one failure does not abort the sweep:
    1. **Scope A — Managed root (`managedRoot`):**
       - If `managedRoot` does not exist, skip Scope A. If unsafe (symlink / wrong owner / not dir), log and skip Scope A.
       - For each entry in `managedRoot`:
         - Skip if `isLiveSession(entry)` or `uid !== null && stat.uid !== uid`.
         - Skip if `now() - effectiveMtimeMs(entryPath, stat) < managedGraceMs`.
         - Remove entry (symlink: unlink only; dir/file: `rmSync({ recursive: true, force: true })`).
    2. **Scope B — Stray leftovers directly in `tmpRoot`:**
       - Never touch: `path.basename(managedRoot)`, `claudeRoot ? path.basename(claudeRoot) : null`, `wheelchair-full-run.lock`, `wheelchair-browser-tests`, or any entry starting with `wheelchair-test-run-`.
       - Match an entry `name` only if it matches one of:
         - Stray wheelchair dirs: `/^wc-/` — skip if `matchesLivePrefix(name)`.
         - Stray verifier dirs: `/^[A-Za-z0-9._-]+-verifier([._-].*)?$/` (covers `wheelchair-verifier.*`, `easy-tools-verifier.*`, `<project>-verifier*`).
         - Playwright temp/cache dirs: `/^playwright([-_.]|$)/` (covers `playwright-artifacts-*`, `playwright_chromiumdev_profile-*`, `playwright_firefoxdev_profile-*`, `playwright-transform-cache-*`, etc.).
       - Skip symlinks and entries where `uid !== null && stat.uid !== uid`.
       - Skip if `now() - effectiveMtimeMs(entryPath, stat) < staleMs`.
       - Remove with `fs.rmSync(entryPath, { recursive: true, force: true })`.
    3. **Scope C — Shared Claude temp dir (`claudeRoot`, i.e. `<tmpRoot>/claude-<uid>`):**
       - Only runs when `claudeRoot` is non-null and exists as a real directory owned by `uid`. Never deletes `claudeRoot` itself.
       - Recursively sweeps inside `claudeRoot` up to depth 4:
         - Skip symlinks and entries where `uid !== null && stat.uid !== uid`.
         - For a regular file: if `now() - stat.mtimeMs >= staleMs`, unlink it.
         - For a directory: recurse into its children first (if depth < 4); after recursing, re-read the directory. If it is now empty and `now() - stat.mtimeMs >= staleMs`, remove the empty directory with `fs.rmdirSync`. (At depth 4, if `now() - effectiveMtimeMs(entryPath, stat) >= staleMs`, remove with `fs.rmSync(entryPath, { recursive: true, force: true })`.)
  - Returns `{ skipped: false, removed }` where `removed` is the list of removed paths (useful for logging/tests).

---

### 2. Integration in `machine/service.js`

- **Construction:** instantiate `this.tmpCleanup = createTmpCleanup({ tmpRoot: options.tmpRoot, tmpSweepMs: options.tmpSweepMs, tmpStaleMs: options.tmpStaleMs, managedGraceMs: options.tmpManagedGraceMs, log: error => this.log(error) })` in `MachineService` constructor.
- **Session launch (`launchEnv`, `prepareLaunch`, `startIn`, `runSwitch`):**
  - Before building `env` in `prepareLaunch` (which serves both `startIn` and `runSwitch`), call `const sessionTmpDir = this.tmpCleanup.ensureSessionDir(session.name)`.
  - Pass `sessionTmpDir` into `launchEnv(session, adapter, codexHome, sessionTmpDir)` (or append in `launchEnv`):
    - When `sessionTmpDir` is non-null:
      - Add `['TMPDIR', sessionTmpDir]`.
      - When `session.cli === 'claude'`, also add `['CLAUDE_CODE_TMPDIR', sessionTmpDir]`.
  - Note: `launchEnv` continues to put `WHEELCHAIR_SESSION_TOKEN` at the expected splice index in `prepareLaunch` (`machine/service.js:1292` — append `TMPDIR` / `CLAUDE_CODE_TMPDIR` at the end of `launchEnv` so indices 0..3 are unaffected).
  - On `startIn` error/cancellation (`machine/service.js:1009-1015`), if the session is not live in tmux, call `this.tmpCleanup.removeSessionDir(name)`.
- **Session stop & fatal stop:**
  - In `stop(name)` (`machine/service.js:1715-1740`): after marking stopped and removing verifier worktree, call `this.tmpCleanup.removeSessionDir(name)`.
  - In `stopFatal(session)` (`machine/service.js:1322-1343`): after confirming `!live.has(session.name)` and marking stopped, call `this.tmpCleanup.removeSessionDir(session.name)`.
- **Startup & periodic sweep:**
  - Add helper method `sweepTmp()` on `MachineService`: guarded by `this.tmpSweeping` boolean so overlapping runs are skipped; calls `this.tmpCleanup.sweep({ liveTmux: this.liveTmux(), startingNames: this.startingNames })` inside `try/catch` (logging errors).
  - In `init()` after `recoverFromTmux()` (around `machine/service.js:509`): call `this.sweepTmp()`.
  - Register `this.tmpCleanupTimer = setInterval(() => this.sweepTmp(), Number(options.tmpSweepMs || process.env.WHEELCHAIR_TMP_SWEEP_MS || 900000))` and call `this.tmpCleanupTimer.unref()`.
  - Clear `this.tmpCleanupTimer` in `this.server.once('close', ...)` (`machine/service.js:3086`).

---

### 3. Shared browser-worker coordination in `test-support/browser-workers.js`

- In `decide()` (`test-support/browser-workers.js:54`), replace:
  `const dir = path.join(os.tmpdir(), 'wheelchair-browser-tests');`
  with:
  `const dir = process.env.WHEELCHAIR_BROWSER_WORKERS_DIR || path.join(process.platform === 'win32' ? os.tmpdir() : '/tmp', 'wheelchair-browser-tests');`
- Export `workersDir()` (or keep `decide()` testable via `WHEELCHAIR_BROWSER_WORKERS_DIR`) so tests verify that setting a per-session `TMPDIR` does not change the shared browser-workers directory on POSIX, while tests can still isolate themselves with `WHEELCHAIR_BROWSER_WORKERS_DIR`.

---

### 4. Protocol guidance (`protocol/app/verifier.md` and `protocol/app/worker.md`)

- `protocol/app/verifier.md`:
  - Under running commands / logs (~line 31): note that wheelchair sets `$TMPDIR` to a session-scoped temp folder cleaned up when the verifier stops; put test logs and scratch directories inside `$TMPDIR` rather than directly in `/tmp`.
  - Under `Comparing a failure with main` (~line 65): clone the baseline worktree/checkout under `$TMPDIR/main` (inside the session temp dir, outside any git repo).
  - Under `Steps only` (~line 105): place temporary `--cache-root`, `--state-dir`, and any isolated app data inside `$TMPDIR`.
- `protocol/app/worker.md`:
  - Under running tests (~line 27) and isolated desktop/browser profiles (~line 54): put test logs and temporary `--user-data-dir` / app data directories inside `$TMPDIR` rather than directly in `/tmp`.

---

### 5. Router update

- Add `lib/tmp-cleanup.js` to the file/role table in `machine/AGENTS.md` (per `CONTRIBUTING.md`).

---

### Edge cases & non-goals

- **Tmux unreachable (`liveTmux() === null`):** sweep aborts immediately and deletes nothing.
- **Symlink attacks / wrong UID:** symlinks in `tmpRoot` or `claudeRoot` are never followed or deleted; symlinks inside `managedRoot` are unlinked without following; entries owned by another UID are skipped; if `managedRoot` or `claudeRoot` itself is a symlink or owned by another UID, that scope is refused and logged.
- **Active manual Claude session in `/tmp/claude-<uid>`:** only files older than 24 h (and empty subdirectories older than 24 h) are removed; `/tmp/claude-<uid>` itself and all files modified within 24 h stay untouched.
- **Active full-run lock & test-run dirs:** `wheelchair-full-run.lock`, `wheelchair-browser-tests`, and `wheelchair-test-run-*` are explicitly excluded from Scope B so `full-run.sh`, `browser-workers.js`, and `run-dir.js` continue to own them.
- **Codex sandbox compatibility:** because per-session `TMPDIR` lives under `/tmp/wc-tmp-<uid>/<session>`, Codex's `workspace-write` and `permissions.wc.filesystem` (`"/tmp"="write"`) allow writes to `$TMPDIR` without widening sandbox permissions.
- **Non-goals:** no changes to `systemd-tmpfiles` or OS mount sizing, no changes to `machine/lib/aside-turns.js`, no changes to thread worktree retention or archive behavior.

---

### Validation commands

Targeted unit and integration tests (all test temp folders allocated via `test-support/run-dir.js`, never touching real `/tmp`):

1. `node --test machine/test/tmp-cleanup.test.js` — new unit & service-integration tests covering:
   - `ensureSessionDir` / `removeSessionDir` (creation, mode `0o700`, invalid names, symlink/wrong-UID refusal).
   - Scope A: removes dead managed session dirs older than grace period; keeps live tmux sessions (including `.`/`:` -> `_` normalized names), `startingNames`, and fresh dirs within grace period; aborts completely when `liveTmux === null`.
   - Scope B: removes stale (> 24 h) `wc-*`, `<proj>-verifier*`, and `playwright*` dirs; keeps live `wc-*` prefix matches, recent (< 24 h) dirs, dirs with recently modified child files, symlinks, `wheelchair-full-run.lock`, `wheelchair-browser-tests`, `wheelchair-test-run-*`, and unrelated dirs.
   - Scope C: recursively removes stale (> 24 h) files and prunes empty stale subdirs inside `claude-<uid>/`, preserves recent files and `claude-<uid>` itself, skips symlinks.
   - `MachineService` integration: session launch sets `TMPDIR` (and `CLAUDE_CODE_TMPDIR` for Claude, not for Codex/others) pointing inside `wc-tmp-<uid>/<name>`; `stop()` and `stopFatal()` remove the session temp dir; `init()` runs startup sweep; timer clears cleanly on server close.
2. `bash machine/test/run.sh machine/test/tmp-cleanup.test.js machine/test/service.test.js machine/test/name-guard.test.js`
3. `node --test test-support/test/browser-workers.test.js` — including new test confirming `decide()` shares the coordination dir across different `TMPDIR` values and respects `WHEELCHAIR_BROWSER_WORKERS_DIR`.
4. `node --test test-support/test/run-dir.test.js`

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-04

**Lanes:** pending start.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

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
