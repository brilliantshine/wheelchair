---
slug: tmp-cleanup
status: verifying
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
| 12 | Use a short hashed per-session directory `<tmpRoot>/wc-<uid>/<12-hex-of-normalized-name>` (superseding the `/tmp/wc-tmp-<uid>/<session-name>` path shape in Decision #3 and removing the Decision #11 edit to `pane-target.test.js`), point Claude's `CLAUDE_CODE_TMPDIR` at `<sessionDir>/claude-tmp` (pruning only stale > 24 h files inside `<sessionDir>/claude-tmp` while leaving the rest of every live session untouched), and defer stop-time removal by `managedGraceMs` (60 s) instead of deleting synchronously on `stop()`. | Hashing normalized session names to 12 hex chars keeps all Unix socket test paths (`pane-target`, `pi-login`, `code-submit`, `sudo`) well under macOS's 104-byte limit without modifying test files and supports session names containing `/` (`wc-agy/worker`). Scoping live-session 24 h pruning strictly to `<sessionDir>/claude-tmp` prevents multi-day Claude sessions from filling `/tmp` without ever touching live test runs, browser profiles, or agent scratch files. Deferring stop removal by 60 s avoids racing with `full-run.sh`'s 45 s shutdown trap. | review-round-3 |
| 13 | Confirmed: inside a live multi-day session, prune only stale (> 24 h) files in Claude's dedicated `<sessionDir>/claude-tmp` subfolder, leaving all other files in the live session untouched. | User explicitly chose this tradeoff on the question card so multi-day leads and sub-leads don't slowly fill `/tmp` with old Claude task outputs while active tests, browser profiles, and scratch files stay untouched. | user |
| 14 | Leave `test-support/run-dir.js` untouched (cutting the Round 3/4 process-group edits), and track `seenLiveKeys` / `firstSeenDead` inside `tmp-cleanup.js` so every session exit path (including archive kills and crashes) gets the full 60 s grace period. | Modifying `run-dir.js`'s `SIGKILL` and synchronous `waitStopped` paths introduced cross-platform (`/proc` on macOS), zombie-wait, and PID-reuse hazards outside this plan's core scope; `hasLiveTestRun` (signal-0 only) + 60 s exit grace handles normal test runs safely without touching `run-dir.js`. | review-round-5 |
| 15 | Supersede the `seenLiveKeys` part of Decision #14: apply `firstSeenDead` unconditionally on every dead managed entry's first Scope A observation, and schedule a one-shot `managedGraceMs` follow-up sweep after `init()`. | Removes the restart blind spot where a session exited while the machine service was restarting and `seenLiveKeys` started empty, ensuring every dead session gets at least 60 s of teardown grace while still cleaning pre-existing dead dirs promptly after startup. | review-round-7 |
| 16 | Drop per-stop cleanup timers (`scheduleSessionTmpCleanup`, `removeSessionDir`, `tmpPendingTimers`, `tmpStartupFollowupTimer`) and remove dead managed session dirs only via the periodic 15-minute sweeper (superseding the stop-time deletion parts of Decisions #1 and #12 and the startup follow-up timer in Decision #15). | On a machine that took 8 days to fill `/tmp`, cleaning dead sessions within ~15–30 minutes is plenty fast and removes the fragile per-stop/relaunch/restart timer plumbing while still guaranteeing at least 60 s of teardown grace on every exit path via first-observation `firstSeenDead`. | user |

## Spec

### Overview

This change adds automatic temporary-directory isolation and sweeping on the machine service:

1. **Per-session temp isolation and cleanup:** every managed tmux session launched by `machine/service.js` gets its own short `TMPDIR` under `<tmpRoot>/wc-<uid>/<12-hex-key>` (derived from the tmux-normalized session name), plus any connector-supplied temp env such as Claude's `CLAUDE_CODE_TMPDIR=<sessionDir>/claude-tmp` via `adapter.tmpEnv?.(dir)`. General files inside a live session folder are never deleted; only stale (> 24 h) files inside `<sessionDir>/claude-tmp` are pruned during periodic sweeps so multi-day Claude leads/sub-leads do not accumulate GBs. When a session ends (for any reason: stop, archive kill, failed/cancelled start, crash, or exit during a service restart), the periodic 15-minute sweeper observes it missing, enforces at least `managedGraceMs` (60 s, safely longer than `full-run.sh`'s 45 s teardown trap), and removes the folder on the next sweep once no test run is still alive.
2. **Periodic stale-leftover sweeping:** on startup and every 15 minutes, a new `machine/lib/tmp-cleanup.js` helper sweeps:
   - dead session folders under `<tmpRoot>/wc-<uid>/` (skipping live sessions and surviving test runs) and stale (> 24 h) files inside live sessions' `<sessionDir>/claude-tmp/` subdirectories,
   - stale (> 24 h) stray `wc-*`, `*-verifier*`, and `playwright*` entries directly under `<tmpRoot>` (and on macOS, also `os.tmpdir()` when running with the default real-service root and `os.tmpdir()` differs from `/tmp`), and
   - stale (> 24 h) regular files and confirmed-empty stale subdirectories inside `<tmpRoot>/claude-<uid>/`.

To preserve cross-session browser worker scaling once sessions have per-session `TMPDIR`, `test-support/browser-workers.js` uses a per-user shared directory on POSIX. Protocol instructions, the machine router, and the user guide (`docs/guide/machines.md`, `docs/guide/README.md`) are updated to match.

```mermaid
flowchart TD
  A["Session launches"] --> B["Create per-session temp folder under /tmp/wc-<uid>/<hash>"]
  B --> C["Set TMPDIR (and CLAUDE_CODE_TMPDIR to claude-tmp for Claude)"]

  D["Startup & every 15 min"] --> E{"Can query live tmux sessions?"}
  E -- no --> F["Abort sweep, delete nothing"]
  E -- yes --> G["Scope A: managed session folders"]
  E -- yes --> H["Scope B: stray wc-*, *-verifier*, playwright* in /tmp"]
  E -- yes --> I["Scope C: shared /tmp/claude-<uid>"]

  G --> G1{"Session still live?"}
  G1 -- yes --> G2["Keep session files; prune >24h files in claude-tmp only"]
  G1 -- no --> G3{"Observed dead >=60s & no live test run?"}
  G3 -- yes --> G4["Remove dead session folder safely"]
  G3 -- no --> G5["Keep until next sweep"]

  H --> H1{"Owned, unprotected, not live prefix, all files >24h?"}
  H1 -- yes --> H2["Remove stray folder safely"]
  H1 -- no --> H3["Keep"]

  I --> I1["Unlink >24h regular files & empty stale subdirs; keep root"]
```

---

### 1. New module: `machine/lib/tmp-cleanup.js`

Dependency-free Node module exporting `createTmpCleanup(options)` and `parsePositiveMs(value, fallback)`.

#### Timing parser (`parsePositiveMs(value, fallback, max = Number.MAX_SAFE_INTEGER)`)
- Computes `const n = Math.floor(Number(value));` and returns `Math.min(n, max)` only when `Number.isFinite(n) && n >= 1` (and `value !== '' && value !== null && value !== undefined`), otherwise returns `fallback`.
- Rejects `NaN`, `Infinity`, `<= 0`, positive fractions `< 1` (such as `0.5` which would floor to `0`), empty string, `null`, `undefined`, and non-numeric strings. When used for `setInterval` (`tmpSweepMs`), passes `max = 2_147_483_647` (Node's 32-bit signed timer cap) so huge values never overflow to a 1 ms spin loop.

#### Configuration & options
- `tmpRoot`: `path.resolve(options.tmpRoot || process.env.WHEELCHAIR_TMP_ROOT || (process.platform === 'win32' ? os.tmpdir() : '/tmp'))`
- `extraStrayRoots`: optional array of resolved directory paths (default `[]`). Used on macOS in real-service mode to pass `[path.resolve(os.tmpdir())]` when it differs from `tmpRoot` (resolved via `realpathSync` comparison so `/tmp` vs `/private/tmp` is not swept twice).
- `uid`: `options.uid ?? (typeof process.getuid === 'function' ? process.getuid() : null)`
- `managedRoot`: `path.join(tmpRoot, uid !== null ? 'wc-' + uid : 'wc-tmp')`
- `claudeRoot`: `uid !== null ? path.join(tmpRoot, 'claude-' + uid) : null`
- `managedGraceMs`: `parsePositiveMs(options.managedGraceMs, 60_000, 2_147_483_647)` (60 s)
- `staleMs`: `parsePositiveMs(options.staleMs ?? process.env.WHEELCHAIR_TMP_STALE_MS, 86_400_000)` (24 h)
- `protectedPaths`: optional iterable of absolute paths (e.g. configured `WHEELCHAIR_FULL_RUN_LOCK` and `WHEELCHAIR_BROWSER_WORKERS_DIR`). Each path and each Scope B candidate is canonicalized via `canonicalPath(p)`: if `p` exists, `fs.realpathSync(p)`; if `p` does not exist yet, walk up to the nearest existing ancestor, resolve it with `fs.realpathSync`, and rejoin the remaining path segments (falling back to `path.resolve(p)` only if no ancestor resolves). That way a not-yet-created leaf such as `/tmp/wc-coordination/workers` still resolves to `/private/tmp/wc-coordination/workers` on macOS and matches its existing ancestor `/private/tmp/wc-coordination`. Scope B protects any candidate whose canonical path equals a protected path OR is an ancestor directory containing a protected path (`p === entryPath || p.startsWith(entryPath + path.sep)`).
- `now`: `options.now || (() => Date.now())` (injectable clock for deterministic tests)
- `log`: `options.log || (() => {})`

#### Path, ownership, symlink & liveness safety helpers
1. **No path traversal:** entry basenames must not be `.`, `..`, or contain `/` or `\\`, and `path.dirname(entryPath)` must equal the parent directory.
2. **Session directory key (`sessionDirKey(name)`):** accepts any valid `safeName` string (`typeof name === 'string' && /^[A-Za-z0-9._/-]+$/.test(name) && !name.includes('..')` — including names with `/` such as `wc-agy/worker`). Normalizes tmux punctuation (`name.replace(/[.:]/g, '_')`) and hashes with `crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 12)`. `sessionDir(name)` returns `path.join(managedRoot, key)` (or `null` if invalid). This keeps `<tmpRoot>/wc-<uid>/<12-hex>` to <= 26 bytes even with a 6-digit UID, keeping all Unix socket test paths (`pane-target`, `pi-login`, `code-submit`, `sudo`) well under macOS's 104-byte `sun_path` limit without changing test files.
3. **Root validation (`isSafeOwnedDir(dirPath)`):** uses `fs.lstatSync(dirPath)`. Returns `true` only if `stat.isDirectory()` (never a symlink) and `(uid === null || stat.uid === uid)`. If `managedRoot` or `claudeRoot` exists and fails this check, log a warning and refuse to use or sweep that root.
4. **Safe bottom-up tree removal (`safeRemoveTree(targetPath, { skipSymlinks, skipLocks = false })`):**
   - Never uses `fs.rmSync(..., { recursive: true })` on arbitrary trees.
   - Uses `fs.lstatSync` at every node:
     - If `uid !== null && stat.uid !== uid`: skip (return `false` = not completely removed).
     - If `stat.isSymbolicLink()`: if `skipSymlinks` is `true` (Scopes B and C), skip (return `false`); if `skipSymlinks` is `false` (Scope A `managedRoot`), unlink only the symlink with `fs.unlinkSync` without following it.
     - If `skipLocks && stat.isFile() && path.basename(targetPath).endsWith('.lock')`: skip (return `false`), protecting both top-level and nested caller-only lock files (such as `/tmp/wc-coordination/full-run.lock`) and leaving their ancestor directories intact.
     - If `stat.isDirectory()`: because `lstatSync` has already confirmed it is a real directory owned by `uid`, if `(stat.mode & 0o700) !== 0o700`, `fs.chmodSync(targetPath, (stat.mode & 0o777) | 0o700)` so owned read-only trees (such as `machine/lib/shared-tools.js` outputs) can be listed and emptied without ever chmodding symlinks or foreign-owned paths. Then read entries with `fs.readdirSync`; recursively call `safeRemoveTree` on each child; only if every child was removed, remove the directory with `fs.rmdirSync(targetPath)` (ignoring `ENOENT`). If any child was skipped (foreign UID, skipped symlink, or skipped `.lock`) or failed, leave the parent directory intact and return `false`.
     - Otherwise (regular file / FIFO / socket): unlink with `fs.unlinkSync(targetPath)` (ignoring `ENOENT`).
5. **Exact recursive newest-mtime check for Scope B (`newestMtimeMs(targetPath, rootStat, { maxDepth = 32 })`):**
   - Used for ambiguous stray entries in Scope B. For a non-directory, returns `rootStat.mtimeMs`.
   - Iteratively walks subdirectories up to `maxDepth` (safety bound only; never follows symlinks via `lstatSync`, so no symlink cycles) with no entry-count truncation, tracking the maximum `mtimeMs` seen (seeded with `Math.max(rootStat.mtimeMs, rootStat.ctimeMs)`).
   - Short-circuits immediately and returns the recent `mtimeMs` as soon as any visited entry satisfies `now() - mtimeMs < staleMs`.
   - On any directory read error (`EACCES`, etc.) or if depth exceeds `maxDepth`, conservatively returns `now()` so unreadable or pathological trees are skipped.
   - Because every file in a normal deep tree (such as an abandoned > 24 h legacy verifier clone) is inspected before deletion, active runs with deep recent writes are never deleted and abandoned clones are never left immortal.
6. **Dead managed-session grace check for Scope A (`deadManagedMtimeMs(dirPath, rootStat)`):**
   - Used for dead sessions inside `managedRoot` after `!isLiveSessionKey(entry)` and `!hasLiveTestRun(entryPath)` have already ruled out liveness.
   - Starts with `Math.max(rootStat.mtimeMs, rootStat.ctimeMs)` and inspects up to 200 immediate children (depth 1, `lstatSync`, no `now()` overflow bailout) so large or deeply nested dead session trees always become eligible once `managedGraceMs` elapses.
7. **Live test-run check (`hasLiveTestRun(dirPath, { maxDepth = 32 })`):**
   - Iteratively walks `dirPath` up to `maxDepth` using `lstatSync` (never following symlinks) looking for directories named `/^wheelchair-test-run-/`. If the walk hits `maxDepth` with uninspected subdirectories remaining (or fails to read a directory), conservatively returns `true` so cleanup never deletes a tree whose liveness could not be confirmed. This covers both top-level `$TMPDIR/wheelchair-test-run-*` and nested custom bases created inside scratch directories.
   - Helper `isPidAlive(pid)`: returns `true` if `Number.isInteger(pid) && pid > 0` and `process.kill(pid, 0)` succeeds or throws `EPERM`; `false` on `ESRCH`.
   - Helper `isGroupAlive(pid)`: on POSIX (`process.platform !== 'win32'`), returns `true` if `Number.isInteger(pid) && pid > 0` and `process.kill(-pid, 0)` succeeds or throws `EPERM`; `false` on `ESRCH`.
   - For each `wheelchair-test-run-*` directory:
     - If `owner.json` exists and parses cleanly: returns `true` if `isPidAlive(owner.pid)`, OR if any `child` in `owner.children || []` has `isPidAlive(child.pid)` OR (`child.group === true && isGroupAlive(child.pid)` — detecting surviving grandchildren in a tracked process group even after the group leader exited).
     - If `owner.json` is missing or unreadable/malformed: extracts the PID from the directory name `/^wheelchair-test-run-(\d+)-/` and returns `true` if `isPidAlive(Number(match[1]))`.
   - If any matched run is live, returns `true` so Scope A skips removing that session dir until the surviving test process/group exits.

#### Stale-file pruning helper (`pruneStaleFiles(dirPath, { maxDepth = 32 })`)
Used by Scope C (`claudeRoot`) and by Scope A **only** on `<liveSessionDir>/claude-tmp` (Claude Code's own temp subdir):
- Never deletes `dirPath` itself.
- Walks children up to `maxDepth` (depth 32 reaches Claude Code's 7–9+ level nested outputs while preventing pathological recursion) using `lstatSync`:
  - Skips symlinks and entries where `uid !== null && stat.uid !== uid`.
  - For a regular file: if `now() - stat.mtimeMs >= staleMs`, unlinks it with `fs.unlinkSync` and records it in `removed`.
  - For a directory: if `depth < maxDepth`, recurses into its children first; then re-reads the directory, and if it is empty and `now() - stat.mtimeMs >= staleMs`, removes it with `fs.rmdirSync` and records it in `removed`. At `depth === maxDepth`, never recursively deletes nonempty directories; only removes the directory with `fs.rmdirSync` if it is already empty and `now() - stat.mtimeMs >= staleMs`.

#### Methods
- `ensureSessionDir(name)`:
  - Validates `name` via `sessionDir(name)`. Returns `null` if invalid.
  - Creates `managedRoot` with `fs.mkdirSync(managedRoot, { recursive: true, mode: 0o700 })` if `ENOENT`, then verifies `isSafeOwnedDir(managedRoot)`.
  - Creates `dir = sessionDir(name)` (`<managedRoot>/<12-hex-key>`) with `mode: 0o700` if `ENOENT`, then verifies `isSafeOwnedDir(dir)`.
  - Deletes `sessionDirKey(name)` from `firstSeenDead`.
  - Returns `dir` on success, or `null` (logging the error) on any safety or filesystem failure. Never throws.
- `sweep({ liveTmux, startingNames })`:
  - **Active-session guard:** `liveTmux` is a `Set<string>` of live tmux session names or `null` when tmux could not be queried. **If `liveTmux === null`, abort immediately and delete nothing**, returning `{ skipped: true, removed: [] }`.
  - `starting`: converts `startingNames instanceof Map ? new Set(startingNames.keys()) : new Set(startingNames || [])`.
  - `liveKeys`: `Set<string>` of `sessionDirKey(n)` for every `n` in `liveTmux` and `starting`.
  - Helper `isLiveSessionKey(key)`: returns `liveKeys.has(key)`.
  - Helper `matchesLivePrefix(entry)`: returns `true` if for any `liveName` in `liveTmux` or `starting`, `entry` equals `liveName` or starts with `liveName + '-'`, `liveName + '.'`, or `liveName + '_'` (checking both raw and `.`/`:` -> `_` normalized forms).
  - Runs three scopes in order, catching and logging per-entry errors so one failure does not abort the sweep:
    1. **Scope A — Managed root (`managedRoot`):**
       - If `managedRoot` does not exist, skip Scope A. If `!isSafeOwnedDir(managedRoot)`, log and skip Scope A.
       - For each entry in `managedRoot`:
         - Skip if `uid !== null && stat.uid !== uid`.
         - If `isLiveSessionKey(entry)`: clear `entry` from `firstSeenDead`, and leave the session dir and all general files/scratch/tests inside it untouched; only if `stat.isDirectory()` (verified real owned directory, never a symlink) AND `isSafeOwnedDir(path.join(entryPath, 'claude-tmp'))`, run `pruneStaleFiles(path.join(entryPath, 'claude-tmp'))` so multi-day Claude sessions do not accumulate > 24 h Claude temp outputs.
         - Otherwise (dead session):
           - If `!firstSeenDead.has(entry)`: record `firstSeenDead.set(entry, now())` and skip this sweep (guarantees every dead session — whether stopped, archived, crashed, failed at start, or exited during a service restart — gets at least `managedGraceMs` of grace after first being observed missing).
           - Skip if `now() - firstSeenDead.get(entry) < managedGraceMs`.
           - Skip if `now() - deadManagedMtimeMs(entryPath, stat) < managedGraceMs`.
           - Skip if `stat.isDirectory() && hasLiveTestRun(entryPath)`.
           - Call `safeRemoveTree(entryPath, { skipSymlinks: false })`; if removed, delete `entry` from `firstSeenDead` and record in `removed`.
    2. **Scope B — Stray leftovers directly in `tmpRoot` (and any `extraStrayRoots`):**
       - Protected names/paths: `path.basename(managedRoot)`, `claudeRoot ? path.basename(claudeRoot) : null`, `wheelchair-full-run.lock`, `wheelchair-browser-tests`, `wheelchair-browser-tests-<uid>`, any entry starting with `wheelchair-test-run-`, any regular file ending in `.lock`, and any entry whose canonical path equals OR is an ancestor of a canonical path in `protectedPaths` (`p === entryPath || p.startsWith(entryPath + path.sep)`).
       - Match an entry `name` only if it matches one of:
         - Stray wheelchair dirs: `/^wc-/` — skip if `matchesLivePrefix(name)`.
         - Stray verifier dirs: `/^[A-Za-z0-9._-]+-verifier([._-].*)?$/` (covers `wheelchair-verifier.*`, `easy-tools-verifier.*`, `<project>-verifier*`).
         - Playwright temp/cache dirs: `/^playwright([-_.]|$)/` (covers `playwright-artifacts-*`, `playwright_chromiumdev_profile-*`, `playwright_firefoxdev_profile-*`, `playwright-transform-cache-*`, etc.).
       - Skip symlinks and entries where `uid !== null && stat.uid !== uid`.
       - Skip if `now() - newestMtimeMs(entryPath, stat) < staleMs`.
       - Skip if `stat.isDirectory() && hasLiveTestRun(entryPath)`.
       - Call `safeRemoveTree(entryPath, { skipSymlinks: true, skipLocks: true })`; if removed, record in `removed`.
    3. **Scope C — Shared Claude temp dir (`claudeRoot`, i.e. `<tmpRoot>/claude-<uid>`):**
       - Only runs when `claudeRoot` is non-null and `isSafeOwnedDir(claudeRoot)`. Never deletes `claudeRoot` itself.
       - Calls `pruneStaleFiles(claudeRoot)`.
  - Returns `{ skipped: false, removed }`.

---

### 2. Connector contract addition (`connectors/contract.js`, `connectors/README.md`, `connectors/claude/machine.js`)

- Add optional machine-half member `tmpEnv` to `connectors/contract.js` (`OPTIONAL.machine`) and document it in `connectors/README.md`:
  - Signature: `tmpEnv(dir)` returning an object of extra env vars (e.g. `{ CLAUDE_CODE_TMPDIR: path.join(dir, 'claude-tmp') }`) to set alongside `TMPDIR` when a session has a managed temp dir.
- Implement `tmpEnv(dir) { return dir ? { CLAUDE_CODE_TMPDIR: path.join(dir, 'claude-tmp') } : {}; }` in `connectors/claude/machine.js`. (Keeping Claude Code's temp outputs in `<sessionDir>/claude-tmp` lets Scope A prune stale > 24 h Claude outputs inside multi-day sessions without touching test runs, browser profiles, or agent scratch files in `<sessionDir>`.)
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
- **Session launch (`launchEnv`, `prepareLaunch`):**
  - In `prepareLaunch` (used by both `startIn` and `runSwitch`), call `const sessionTmpDir = this.tmpCleanup.ensureSessionDir(session.name)`.
  - Pass `sessionTmpDir` into `launchEnv(session, adapter, codexHome, sessionTmpDir)`. At the end of `launchEnv` (after existing entries so the `WHEELCHAIR_SESSION_TOKEN` splice index at `machine/service.js:1292` is unchanged), when `sessionTmpDir` is non-null, append `['TMPDIR', sessionTmpDir]` and `...Object.entries(adapter.tmpEnv?.(sessionTmpDir) || {})`.
  - No stop-time timers or stop/archive/crash hooks are needed: dead managed session directories are removed solely by the periodic sweeper once observed dead for at least `managedGraceMs`.
- **Startup & periodic sweep:**
  - Add `sweepTmp()` on `MachineService`: guarded by `this.tmpSweeping`; passes `{ liveTmux: this.liveTmux(), startingNames: new Set(this.startingNames.keys()) }` to `this.tmpCleanup.sweep(...)` inside `try/catch`.
  - Call `this.sweepTmp()` in `init()` after `recoverFromTmux()` (sweeps stale Scope B/C leftovers immediately and seeds `firstSeenDead` for any pre-existing dead managed session dirs so the next periodic sweep cleans them).
  - Register `this.tmpCleanupTimer = setInterval(() => this.sweepTmp(), parsePositiveMs(options.tmpSweepMs ?? process.env.WHEELCHAIR_TMP_SWEEP_MS, 900_000, 2_147_483_647))` and `.unref()`.
  - Clear `this.tmpCleanupTimer` in `this.server.once('close', ...)` (`machine/service.js:3086`).
- **Existing test fixture updates (`machine/test/remediation-r5.test.js`, `machine/test/service.test.js`):**
  - `machine/test/remediation-r5.test.js:20`: replace hardcoded `stateDir: '/tmp/r5-command-context'` with `makeTempSync('r5-')` from `test-support/run-dir.js` so calling `prepareLaunch()` does not leave a persistent `/tmp/r5-command-context/tmp/...` directory behind.
  - `machine/test/service.test.js:1201` (`default Claude start preserves complete command and settings`): include `TMPDIR=${sessionTmpDir}` and `CLAUDE_CODE_TMPDIR=${path.join(sessionTmpDir, 'claude-tmp')}` (where `sessionTmpDir = env.instance.tmpCleanup.sessionDir('wc-t-lead')`) in `expected` between `WHEELCHAIR_MACHINE_ORIGIN=...` and `...session.command`, preserving the exact full-command assertion.

---

### 4. Per-user shared browser-worker coordination (`test-support/browser-workers.js`)

- Add `workersDir()` helper:
  - If `process.env.WHEELCHAIR_BROWSER_WORKERS_DIR` is set, return `path.resolve(process.env.WHEELCHAIR_BROWSER_WORKERS_DIR)`.
  - On POSIX (`process.platform !== 'win32'`), return `path.join('/tmp', typeof process.getuid === 'function' ? 'wheelchair-browser-tests-' + process.getuid() : 'wheelchair-browser-tests')`.
  - On `win32`, return `path.join(os.tmpdir(), 'wheelchair-browser-tests')`.
- Before reading/writing PID markers in `decide()`:
  - Create the dir with `mode: 0o700` if missing, and verify via `lstatSync` that it is a real directory owned by `process.getuid()` (on POSIX).
  - If verification, reading (`liveOthers`), or registration (`register`) fails (e.g. symlink, foreign-owned, or unreadable directory), fall back safely to `workers = 2` instead of throwing out of `decide()`.
- Export `workersDir` alongside existing exports.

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

- **Tmux unreachable (`liveTmux() === null`):** sweep aborts immediately and deletes nothing.
- **Symlink attacks & foreign-owned files:** `safeRemoveTree` and `pruneStaleFiles` inspect every node with `lstatSync` and check `stat.uid === uid`; symlinks in Scopes B and C are skipped (never followed or deleted, leaving their parent non-empty); symlinks inside `managedRoot` are unlinked without following; foreign-owned files anywhere in a tree are skipped, preventing deletion of their parent.
- **Live sessions & surviving test processes:** `startingNames` keys and live tmux names (raw and `.`/`:` -> `_` normalized) are protected; dead session dirs with live `wheelchair-test-run-*/owner.json` owner or child PIDs are skipped until those processes exit.
- **Configured coordination paths:** `WHEELCHAIR_FULL_RUN_LOCK` and `WHEELCHAIR_BROWSER_WORKERS_DIR` (plus defaults and `wheelchair-test-run-*`) are excluded from Scope B.
- **Codex sandbox compatibility:** in real-service mode on POSIX, `managedRoot` is `/tmp/wc-<uid>`, which is inside `/tmp` where Codex's `workspace-write` and `permissions.wc.filesystem` (`"/tmp"="write"`) grant write access.
- **Non-goals:** no changes to `systemd-tmpfiles` or OS mount sizing, no changes to `machine/lib/aside-turns.js`, no changes to thread worktree retention or archive behavior.

---

### Validation commands

Targeted unit and integration tests (all test temp folders allocated via `test-support/run-dir.js`, never pointing `tmp-cleanup.js` at real `/tmp`):

1. `node --test machine/test/tmp-cleanup.test.js` — new unit & service-integration tests (all temp dirs allocated via `test-support/run-dir.js`, never writing into the real `/tmp/wc-<uid>` managed root) covering:
   - `parsePositiveMs` rejecting `NaN`, `0`, `0.5`, negative, `Infinity`, and non-numeric strings, and capping values above `2_147_483_647` when `max` is supplied.
   - `ensureSessionDir` (creation, mode `0o700`, 12-hex hashed directory keys including session names with `/` such as `wc-agy/worker`, invalid names, symlink/wrong-UID refusal, clearing `firstSeenDead` on relaunch, and verifying `<tmpRoot>/wc-<uid>/<12-hex>` keeps all Unix socket paths well below macOS's 104-byte limit).
   - `hasLiveTestRun` with real `test-support/run-dir.js` records: top-level and nested custom bases (`runDir(nestedBase)`), live owner PID, live tracked child PID / process group, and conservative `true` when `maxDepth` is exceeded.
   - `safeRemoveTree`: removes owned read-only (`0o500`) directories containing read-only (`0o400`) files; preserves nested symlinks (Scopes B/C), nested `.lock` files (`skipLocks: true`), and foreign-owned files (verified UID check) and never follows symlinks.
   - Scope A: removes dead managed session dirs once observed dead for at least `managedGraceMs` (including deep/large trees > 6 levels / > 2000 entries); keeps live tmux sessions (including `.`/`:` -> `_` normalized names and `/` names), `startingNames` (`Map` keys), any dead dir on its first sweep (`firstSeenDead` grace covering stops, restarts, crashes, and archive kills), and fresh dirs; leaves live session dirs and general files untouched while pruning stale (> 24 h) files inside `<liveSessionDir>/claude-tmp/` (including files > 4 levels deep, and refusing symlinked session entries); aborts completely when `liveTmux === null`.
   - Scope B: removes stale (> 24 h) `wc-*`, `<proj>-verifier*`, and `playwright*` dirs (including deep abandoned > 24 h legacy verifier clones > 6 levels / > 2000 entries when every visited file is stale and no live test run exists); keeps live `wc-*` prefix matches, recent (< 24 h) dirs, dirs with recently modified deep child files (including beyond depth 6 / 2000 entries), symlinks, configured `WHEELCHAIR_FULL_RUN_LOCK` / `WHEELCHAIR_BROWSER_WORKERS_DIR` paths **and their ancestor directories** (with canonicalized `/tmp` vs `/private/tmp` / symlinked-root matching, including when the configured leaf does not exist yet), top-level and nested `.lock` files, default coordination names, `wheelchair-test-run-*`, and unrelated dirs; covers `extraStrayRoots`.
   - Scope C: recursively removes stale (> 24 h) regular files (including files 7–9 levels deep) and confirmed-empty stale subdirs inside `claude-<uid>/`, preserves recent files, preserves nonempty dirs at max depth, preserves `claude-<uid>` itself, skips symlinks.
   - `MachineService` integration: isolated `stateDir` defaults `tmpRoot` to `<stateDir>/tmp` even when ambient `process.env.WHEELCHAIR_TMP_ROOT` is set (never sweeping host `/tmp`); Claude launch sets `TMPDIR` and `CLAUDE_CODE_TMPDIR=<sessionDir>/claude-tmp` via `adapter.tmpEnv`; Codex/other launches set `TMPDIR` without `CLAUDE_CODE_TMPDIR`; slow launch holding `startingNames` beyond grace period is protected; with short `tmpSweepMs` and `tmpManagedGraceMs`, `init()`'s startup sweep seeds `firstSeenDead` for a pre-existing dead managed dir without deleting it immediately, and the registered periodic `tmpCleanupTimer` callback removes it automatically once the grace period elapses; `tmpCleanupTimer` clears cleanly on server close.
   - Codex ordinary `workspace-write` launch compatibility: unit-checks `connectors/codex/machine.js:command()` (`-s workspace-write`) and real-service `sessionTmpDir` under `/tmp`; allocates a fixture `tmpRoot` via `makeTempSync('codex-sb-')` from `test-support/run-dir.js` (honoring `machine/AGENTS.md`), passes it to `MachineService`, obtains the actual `TMPDIR` assigned by `launchEnv` for a Codex session, and when `codex` is installed/signed in and `fs.realpathSync(sessionTmpDir)` is under `fs.realpathSync('/tmp')`, runs `codex sandbox -c sandbox_mode="workspace-write"` writing a temp file inside that assigned `sessionTmpDir` (skipping cleanly when Codex is unavailable or the test run dir is outside `/tmp`).
   - Rendered verifier prompt check: launches/renders a verifier start prompt through `MachineService` (`machine/service.js:221,959`) and asserts the written prompt file includes `${TMPDIR:-/tmp}/wc-scratch-` and retains comparison-clone and isolated-server instructions.
2. `bash machine/test/run.sh machine/test/tmp-cleanup.test.js machine/test/service.test.js machine/test/remediation-r5.test.js machine/test/name-guard.test.js machine/test/connectors-contract.test.js machine/test/pane-target.test.js machine/test/pi-login.test.js machine/test/code-submit.test.js machine/test/sudo.test.js`
3. `node --test test-support/test/browser-workers.test.js` — asserts the default POSIX path via `workersDir()` (staying `/tmp/wheelchair-browser-tests-<uid>` even when `TMPDIR` varies), and exercises `decide()` with `WHEELCHAIR_FULL_RUN=1`, clearing `WHEELCHAIR_BROWSER_WORKERS` before **each** `decide()` case (since `decide()` caches its result in that env var), and an isolated `WHEELCHAIR_BROWSER_WORKERS_DIR` inside `runDir()` (asserting that a safe override writes a PID marker, an unsafe/symlinked dir falls back to 2 workers, and a valid owned dir made unreadable with `chmod 0o000` — restored in `finally`, skipped if root — so `liveOthers()` fails also falls back to 2 workers).
4. `node --test test-support/test/run-dir.test.js`
5. `node --test machine/test/folder-tools-codex-sandbox.test.js` (verifies keyed folder-tool sandbox boundaries against real Codex when installed, skips otherwise).

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| Sweeping files > 24 h old inside `/tmp/claude-<uid>` and stray > 24 h `wc-*` / `*-verifier*` / `playwright*` dirs in `/tmp` relies on mtime (not open-fd inspection) for non-wheelchair manual runs. | Collin explicitly chose 24 h mtime sweeping (Decision #2) because `/tmp/claude-1000` (3.2 GB) and stray verifier/Playwright dirs filled hearth's `/tmp`; 24 h recursive mtime + live-session prefix guard is the agreed balance, and Scope C never deletes `/tmp/claude-<uid>` itself or nonempty dirs at max depth. | review-round-1 |
| A detached non-test child process (such as a stray Playwright browser launched outside `run-dir.js`) surviving session exit could still hold open file descriptors while its dead session dir is removed by a later sweep. | On POSIX, unlinking preserves open fds until the process exits; dead session removal waits for at least one periodic sweep plus `managedGraceMs` (60 s), any `ENOTEMPTY` race is logged and retried by the next 15-minute sweep, and `run-dir.js` test processes are explicitly guarded via `owner.json` PID/group checks. | review-round-1 |
| Ancestor symlinks above a configured `tmpRoot` are not rejected (`lstatSync` checks `managedRoot`, `claudeRoot`, and swept entries rather than every ancestor of `tmpRoot`). | Rare path: on macOS `/tmp` itself is legitimately a symlink to `/private/tmp`, so rejecting symlinked ancestors of `tmpRoot` would break macOS; `managedRoot`, `claudeRoot`, and every swept entry are validated with `lstatSync` + UID ownership. | review-round-3 |
| A caller-only `WHEELCHAIR_FULL_RUN_LOCK` override not visible to the service, placed under an eligible stray `wc-*` directory, using a filename without `.lock`, AND held continuously for > 24 h without mtime updates could be unlinked by Scope B. | Rare path: `full-run.sh` updates lock mtime on acquisition and runs in minutes, default and `.lock`-named locks are always protected at every depth, and service-configured `WHEELCHAIR_FULL_RUN_LOCK` paths and their ancestors are excluded. | review-round-4 |
| Pre-existing one-time legacy test-prefix directories in `/tmp` (e.g. `wheelchair-machine-test-*`, `aside-test-*`) and old `wheelchair-test-run-*` directories created directly in `/tmp` are not swept by Scope B once sessions use per-session `TMPDIR`. | One-time leftover only: `test-support/run-dir.js` still sweeps `/tmp` whenever any test runs outside a managed session, and future sessions keep all test runs inside their managed session folder. | review-round-5 |
| If a tracked `group: true` child leader exits while a grandchild survives, `test-support/run-dir.js` clears the child entry from `owner.json` on leader exit and is left untouched. | Modifying `run-dir.js`'s `SIGKILL` / `waitStopped` paths adds cross-platform and PID-reuse risk outside this plan's scope; dead sessions still wait out the 60 s grace period after exit, and `hasLiveTestRun` guards all active `owner.pid` and recorded `owner.children` entries. | review-round-5 |
| Path-based `lstatSync` checks in `safeRemoveTree` and `pruneStaleFiles` have a theoretical TOCTOU window if a local same-UID actor swaps an owned directory for a symlink mid-traversal. | Rare path: Node's built-in `node:fs` has no `openat`/`unlinkat`/`fchmodat` directory-fd APIs and `machine/` is dependency-free; `managedRoot` and `claudeRoot` are mode `0o700` owned by the service user, and sub-second same-UID symlink-swap tampering is outside normal use (`realism.md`). | review-round-7 |
| On a case-insensitive macOS volume, a manually configured `WHEELCHAIR_FULL_RUN_LOCK` or `WHEELCHAIR_BROWSER_WORKERS_DIR` placed inside a `wc-*` folder with mismatched capitalization and a not-yet-created leaf might not match the on-disk casing during Scope B ancestor protection. | Rare path: requires macOS case-insensitive FS + custom override inside a Scope B `wc-*` prefix + mismatched casing + missing leaf + > 24 h staleness all together (`realism.md`). | review-round-10 |
| `hasLiveTestRun` reads `owner.json` without first verifying it is an owned regular file (rather than a manually planted symlink or FIFO). | Rare path: `test-support/run-dir.js` only writes regular files via atomic rename; a symlink or FIFO named `owner.json` requires local tampering or malformed input the source never writes (`realism.md`). | review-round-10 |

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

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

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
| intent | major | Long-running live Claude sessions writing to `CLAUDE_CODE_TMPDIR` inside the session dir have no > 24 h sweep once live-session pruning was removed. | upheld | Pointed `CLAUDE_CODE_TMPDIR` at `<sessionDir>/claude-tmp` (Decision #12) and scoped live-session `pruneStaleFiles` (> 24 h) strictly to `<sessionDir>/claude-tmp/`, leaving all other live-session files untouched. |
| intent | minor | Two validation steps wrote into the real `/tmp/wc-tmp-<uid>` managed root instead of isolated `run-dir.js` folders. | upheld | Allocated all validation temp dirs via `test-support/run-dir.js` outside the real managed root. |
| mechanics | blocking | Three other Unix socket tests (`pi-login.test.js`, `code-submit.test.js`, `sudo.test.js`) still exceed macOS's 104-byte `sun_path` limit under `/tmp/wc-tmp-<uid>/<session-name>`. | upheld | Replaced long session-name path with short 12-hex hashed key `<tmpRoot>/wc-<uid>/<12-hex>` (Decision #12, <= 26 bytes), keeping all Unix socket fixtures well under 104 bytes without modifying test files. |
| mechanics | blocking | `test-support/run-dir.js:trackChild()` deletes a process-group record when its leader exits even if grandchildren survive. | upheld | Updated Spec §4 to retain `group: true` records in `run-dir.js` while `-child.pid` is alive and check `-child.pid` in `sweepRun()`. |
| mechanics | blocking | Synchronous `removeSessionDir()` on `stop()` can race with `full-run.sh`'s 45 s teardown of plain-`mktemp` suites. | upheld | Replaced synchronous stop-time deletion with `scheduleSessionTmpCleanup()` deferred by `managedGraceMs` (60 s, Decision #12). |
| mechanics | blocking | Scope B `.lock` exemption only checked top-level files and lexical `protectedPaths` missed `/tmp` vs `/private/tmp` aliases on macOS. | upheld | Added `skipLocks: true` at every depth in `safeRemoveTree` for Scope B and canonicalized `protectedPaths` / candidates via `realpathSync`. |
| mechanics | blocking | Validation referenced non-existent `viewer/app/prompt.js` instead of `MachineService` start-prompt rendering (`machine/service.js:221,959`). | upheld | Updated validation to render the verifier start prompt via `MachineService` and assert the written prompt file contents. |
| mechanics | blocking | Rare path: checking only the final directory with `lstatSync` leaves symlinked ancestors of `tmpRoot` unchecked. | accepted-risk | Rare path per `realism.md` (and on macOS `/tmp` is legitimately a symlink to `/private/tmp`); recorded in Accepted Risks. |
| mechanics | major | Session name validator rejected `/` names such as `wc-agy/worker` that `safeName` accepts. | upheld | Resolved by Decision #12: `sessionDirKey` accepts all `safeName` values and hashes them to 12 hex chars. |
| mechanics | major | Scope B's 6-level / 2,000-entry `now()` bailout left abandoned deep legacy verifier clones in `/tmp` permanently unswept. | upheld | Updated Scope B `newestMtimeMs` to return max visited mtime (not `now()`) on cap/depth when all visited entries and root stat are > `staleMs`, combined with `!hasLiveTestRun`. |
| mechanics | major | Codex write test needs to exercise ordinary `command()` (`-s workspace-write`) policy, not only `sandboxWrapTool`. | upheld | Updated validation in `tmp-cleanup.test.js` to test `codex sandbox -c sandbox_mode="workspace-write"` with injected `TMPDIR`. |
| mechanics | major | Validation used a fixed path and real managed root that could collide or be swept by the running service. | upheld | Same fix as intent #2: unique `run-dir.js` temp dirs outside the managed root. |
| mechanics | minor | `parsePositiveMs` allowed sweep intervals > `2_147_483_647` ms, overflowing Node's `setInterval` to 1 ms. | upheld | Added `max` cap parameter to `parsePositiveMs` and capped `tmpSweepMs` and `managedGraceMs` at `2_147_483_647`. |

### Round 4 — 2026-12-04

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 3:**
- Switched managed session directory layout to `<tmpRoot>/wc-<uid>/<12-hex>` (Decision #12), keeping all macOS Unix socket paths well under 104 bytes and supporting `/` in session names (`wc-agy/worker`).
- Pointed Claude's `CLAUDE_CODE_TMPDIR` at `<sessionDir>/claude-tmp` and scoped live-session 24 h pruning strictly to `<sessionDir>/claude-tmp/`.
- Deferred stop-time cleanup by `managedGraceMs` (60 s) via `scheduleSessionTmpCleanup()` so `full-run.sh` teardown (up to 45 s) cannot race with deletion.
- Added `run-dir.js` process-group retention on leader exit, recursive `skipLocks: true` + `realpathSync` canonicalization in Scope B, Scope B deep-clone stale eligibility, `max` timer cap in `parsePositiveMs`, and isolated `run-dir.js` fixtures for Codex `workspace-write` and `MachineService` prompt rendering checks.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | blocking | `pruneStaleFiles` depth limit of 4 misses ~2.66 GB of `/tmp/claude-1000` (files sit 7–9 levels deep) and would also miss nested files in `<sessionDir>/claude-tmp/`. | upheld | Raised `pruneStaleFiles` `maxDepth` from 4 to 32 (safe because `lstatSync` never follows symlinks) and added deep-file (7–9 levels) test coverage. |
| intent | minor | Edge-cases section still referenced `/tmp/wc-tmp-<uid>` instead of `/tmp/wc-<uid>`. | upheld | Updated Edge-cases line to `/tmp/wc-<uid>`. |
| intent | minor | `connectors/README.md` example for `tmpEnv` still showed `{ CLAUDE_CODE_TMPDIR: dir }` instead of `path.join(dir, 'claude-tmp')`. | upheld | Updated Spec §2 `tmpEnv` example to `{ CLAUDE_CODE_TMPDIR: path.join(dir, 'claude-tmp') }`. |
| mechanics | blocking | Periodic Scope A sweep bypassed the 60 s stop timer for old sessions, risking deletion during `full-run.sh`'s 45 s teardown. | upheld | Added `pendingKeys` to `sweep()` (populated from `this.tmpPendingTimers.keys()`) and `utimesSync` on stop so both periodic and post-restart sweeps honor the same 60 s deadline from session exit. |
| mechanics | blocking | `run-dir.js` `alive(-child.pid)` rejects negative PIDs, `sweepRun()` required exited leader's `start`, and `cleanupNow()` waited only for leader. | upheld | Specified dedicated `groupAlive(pid)`, `childStopped(target)`, updated `waitStopped(targets)`, `sweepRun()` dead-leader live-group branch, and `cleanupNow()` passing child records. |
| mechanics | blocking | Scope A checked `claude-tmp` without verifying `stat.isDirectory()` on the live session entry (symlink could escape managed root). | upheld | Required `stat.isDirectory()` on the `lstatSync`'d live session entry before checking `isSafeOwnedDir(claude-tmp)`. |
| mechanics | blocking | Truncated Scope B `newestMtimeMs` (depth 6 / 2000 entries) could delete active legacy verifiers with deeper recent writes. | upheld | Removed 2,000-entry truncation and raised `maxDepth` to 32 with immediate short-circuit on any fresh file, so every file in a deep tree is checked before deletion. |
| mechanics | major | `hasLiveTestRun` depth-4 cap could miss `runDir(base)` under deeper scratch paths. | upheld | Raised `hasLiveTestRun` `maxDepth` to 32 (iterative `lstatSync`-only walk). |
| mechanics | major | Caller-only `WHEELCHAIR_FULL_RUN_LOCK` without `.lock` suffix under a stray `wc-*` dir could be unlinked if held > 24 h. | accepted-risk | Rare path per `realism.md` (`full-run.sh` touches mtime on acquisition and runs in minutes, `.lock` files are skipped at all depths); recorded in Accepted Risks. |
| mechanics | major | Codex validation fixture calling `runDir('/tmp')` would trigger `run-dir.js` sweep on host `/tmp`. | upheld | Switched Codex validation fixture to `fs.mkdtempSync(path.join('/tmp', 'codex-sb-test-'))` cleaned up in `finally` + `onCleanup`, never calling `runDir('/tmp')`. |

### Round 5 — 2026-12-04

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 4:**
- Raised `pruneStaleFiles`, `newestMtimeMs`, and `hasLiveTestRun` depth bounds to 32 (removing the 2,000-entry truncation in `newestMtimeMs` and adding immediate short-circuit on fresh files) so Claude's 7–9+ level files and deep legacy verifier trees are handled accurately.
- Passed `pendingKeys` into `sweep()` and touched mtime in `scheduleSessionTmpCleanup()` so periodic and post-restart sweeps honor the same 60 s stop grace deadline.
- Added `groupAlive(pid)`, `childStopped(target)`, and child-aware `waitStopped()` / `sweepRun()` / `cleanupNow()` to Spec §4 for `test-support/run-dir.js`.
- Required `stat.isDirectory()` on live session entries in Scope A before inspecting `claude-tmp`; switched Codex validation fixture from `runDir('/tmp')` to `fs.mkdtempSync('/tmp/codex-sb-test-')`; fixed stale `/tmp/wc-tmp-<uid>` and `tmpEnv` example wording.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Pre-existing `wheelchair-test-run-*` and legacy test-prefix dirs in `/tmp` won't be reached by `run-dir.js` once sessions use per-session `TMPDIR`. | accepted-risk | Recorded in Accepted Risks: one-time leftover still swept whenever any test runs outside a managed session; future sessions keep test runs inside their managed dir. |
| mechanics | blocking | Archive kills and crashes bypass `scheduleSessionTmpCleanup()`, so Scope A could delete an old session dir before 60 s after exit. | upheld | Added `seenLiveKeys` / `firstSeenDead` tracking in `tmp-cleanup.js` (first sweep observing a previously live session missing starts the 60 s grace window) and called `scheduleSessionTmpCleanup` on archive kill too. |
| mechanics | blocking | Rare path: dead-leader `SIGKILL` on `-child.pid` in `run-dir.js` risks PID-group reuse. | accepted-risk | Cut the `test-support/run-dir.js` edits completely (Decision #14); recorded residual dead-group-leader case in Accepted Risks. |
| mechanics | major | `run-dir.js` group-aware synchronous `waitStopped` can time out on a Linux zombie child. | upheld | Resolved by Decision #14: cut the `test-support/run-dir.js` edits completely. |
| mechanics | major | `run-dir.js` live-leader branch requires `/proc` start time unavailable on macOS. | upheld | Resolved by Decision #14: cut the `test-support/run-dir.js` edits completely. |
| mechanics | blocking | Rare path: `hasLiveTestRun()` depth-32 cap could miss a live run deeper than depth 32. | upheld | Made `hasLiveTestRun()` conservatively return `true` if `maxDepth` is exceeded with uninspected subdirs remaining. |
| mechanics | minor | Browser-worker validation called `decide()` against the default shared `/tmp/wheelchair-browser-tests-<uid>` dir. | upheld | Updated validation command 3 to check the default path via `workersDir()` and exercise `decide()` only with an isolated `WHEELCHAIR_BROWSER_WORKERS_DIR` + cleared `WHEELCHAIR_BROWSER_WORKERS`. |

### Round 6 — 2026-12-04

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 5:**
- Cut all edits to `test-support/run-dir.js` (Decision #14) and recorded the residual dead-group-leader case and one-time legacy `/tmp` test prefixes in Accepted Risks.
- Added `seenLiveKeys` / `firstSeenDead` tracking in `tmp-cleanup.js` and `scheduleSessionTmpCleanup` on archive kill so every exit path (stop, stopFatal, archive kill, crash) honors the 60 s grace period.
- Made `hasLiveTestRun()` conservatively return `true` when `maxDepth` is exceeded; updated browser-worker validation to check default path via `workersDir()` and run `decide()` only against an isolated override.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Overview listed only `stop`, `stopFatal`, and failed/cancelled start, omitting archive kill and unexpected crashes. | upheld | Updated Overview item 1 to list archive kill and unexpected crashes too. |
| intent | minor | Optional simplification: drop per-stop timers and rely only on periodic sweeps (15 min latency). | declined | Kept per-stop 60 s timer (with timer cancellation on relaunch) so stopped sessions are cleaned promptly after 60 s instead of waiting up to 15 minutes; simplified `firstSeenDead` by removing `seenLiveKeys`. |
| mechanics | blocking | Startup sweep after a machine service restart started with empty `seenLiveKeys`/`firstSeenDead`, so a session that exited during restart could be deleted immediately. | upheld | Made `firstSeenDead` apply unconditionally to every dead entry on its first Scope A observation (removing `seenLiveKeys`), plus a one-shot `managedGraceMs` follow-up sweep after `init()`. |
| mechanics | blocking | Rare path: a same-name retry after a cancelled start could inherit an earlier pending stop timer. | upheld | Cleared any existing `this.tmpPendingTimers` entry for `key` inside `prepareLaunch`. |
| mechanics | minor | Browser-worker validation omitted `WHEELCHAIR_FULL_RUN=1`, so `decide()` returned 2 without exercising directory validation. | upheld | Added `WHEELCHAIR_FULL_RUN=1` and a PID-marker assertion on the safe override to validation command 3. |

### Round 7 — 2026-12-04

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 6:**
- Applied `firstSeenDead` unconditionally to every dead entry on its first Scope A observation (removing `seenLiveKeys`) and added a one-shot `managedGraceMs` follow-up timer after `init()`, so even sessions that exited during a service restart get the full 60 s grace.
- Cleared any pending `tmpPendingTimers` entry for `key` in `prepareLaunch` so a same-name retry cannot inherit an old stop timer.
- Updated Overview item 1 to include archive kill and unexpected crashes; added `WHEELCHAIR_FULL_RUN=1` and a PID-marker assertion to browser-worker validation.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Decision #14 still mentions `seenLiveKeys` without a new Decision Log entry superseding it after Round 6 removed `seenLiveKeys`. | upheld | Appended Decision #15 superseding the `seenLiveKeys` part of Decision #14 and recording unconditional `firstSeenDead` grace plus the startup follow-up sweep. |
| mechanics | blocking | Rare path: path-based `lstatSync` checks leave a sub-second TOCTOU window if a directory is swapped for a symlink before `chmodSync`/`readdirSync`/descent. | accepted-risk | Rare path per `realism.md`: Node's dependency-free `node:fs` lacks `openat`/`unlinkat`/`fchmodat` directory-fd APIs, `managedRoot`/`claudeRoot` are `0o700`, and same-UID mid-traversal symlink tampering is outside normal use; recorded in Accepted Risks. |
| mechanics | major | Codex sandbox validation allocated a raw `/tmp` fixture via `mkdtempSync` (violating `machine/AGENTS.md`) and wrote to that fixture instead of the `TMPDIR` assigned by `MachineService`. | upheld | Updated validation command 1 to allocate `tmpRoot` via `makeTempSync('codex-sb-')` (`test-support/run-dir.js`), pass it to `MachineService`, and run `codex sandbox` against the actual `TMPDIR` returned by `launchEnv` when under `/tmp`. |
| mechanics | major | Browser-worker fallback wording in §4 covered verification and `register()` failures, leaving `liveOthers()` read failures on an unreadable owned dir unhandled. | upheld | Updated §4 to cover verification, reading (`liveOthers`), and registration (`register`) failures in the `workers = 2` fallback. |
| mechanics | minor | Integration checks omitted assertions for the startup follow-up sweep and cancelled-start timer clearing on same-name retry. | upheld | Added both integration test assertions to validation command 1. |

### Round 8 — 2026-12-04

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 7:**
- Per Collin's decision (Decision #16), dropped all per-stop cleanup timers (`scheduleSessionTmpCleanup`, `removeSessionDir`, `tmpPendingTimers`, `pendingKeys`, `tmpStartupFollowupTimer`, and `stop`/`stopFatal`/`archive`/`startIn` cleanup hooks); dead managed session directories are now removed solely by the periodic 15-minute sweeper after first-observation `firstSeenDead` + `managedGraceMs` (60 s) grace.
- Added Decision #15 (unconditional `firstSeenDead`), Decision #16 (periodic sweeper only), recorded path-based `lstatSync` TOCTOU as a rare-path Accepted Risk, updated §4 browser-worker fallback to cover `liveOthers()` read failures too, and updated the Codex sandbox test in validation command 1 to allocate `tmpRoot` via `makeTempSync('codex-sb-')` (`test-support/run-dir.js`) and test against `MachineService`'s assigned `TMPDIR`.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| mechanics | major | `makeTempSync('codex-sb-')` defaults to `runDir(os.tmpdir())`, which sweeps its base (`os.tmpdir()`, i.e. `/tmp` on Linux) before allocating the fixture. | declined | Standard `run-dir.js` behavior required by `machine/AGENTS.md:70` across the entire test suite (`run-dir.js` only sweeps dead `wheelchair-test-run-*` / legacy test dirs, never user files, and `tmp-cleanup.js` is only pointed at the isolated `makeTempSync` subdir). Clarified the Validation commands header wording ("never pointing `tmp-cleanup.js` at real `/tmp`"). |
| mechanics | major | Adding `ensureSessionDir()` to `prepareLaunch()` makes `machine/test/remediation-r5.test.js:20` create a persistent tree under `/tmp/r5-command-context`. | upheld | Added `machine/test/remediation-r5.test.js` update (`makeTempSync('r5-')`) to §3 and added it to validation command 2. |
| mechanics | minor | Startup integration check could pass via a manual sweep instead of exercising the registered periodic `tmpCleanupTimer`. | upheld | Updated validation command 1 to assert removal via the registered periodic `tmpCleanupTimer` callback with short `tmpSweepMs` / `tmpManagedGraceMs`. |
| mechanics | minor | Browser-worker validation didn't explicitly test `liveOthers()` failing on a valid owned but unreadable directory. | upheld | Added an unreadable owned directory (`chmod 0o000`, restored in `finally`) fallback assertion to validation command 3. |

### Round 9 — 2026-12-04

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 8:**
- Added `machine/test/remediation-r5.test.js` fixture update (`makeTempSync('r5-')` instead of hardcoded `/tmp/r5-command-context`) in §3 and included it in validation command 2.
- Clarified Validation commands header wording ("never pointing `tmp-cleanup.js` at real `/tmp`"); tightened validation command 1 to verify automatic removal via the registered periodic `tmpCleanupTimer` callback; added unreadable owned directory (`chmod 0o000`) fallback test to validation command 3.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| mechanics | blocking | `machine/test/service.test.js:1201` (`default Claude start preserves complete command and settings`) asserts a contiguous `env` argv going straight from `WHEELCHAIR_MACHINE_ORIGIN` to `...session.command`, so adding `TMPDIR` and `CLAUDE_CODE_TMPDIR` would fail validation command 2. | upheld | Added `machine/test/service.test.js:1201` update to §3 to include `TMPDIR` and `CLAUDE_CODE_TMPDIR` in `expected` while keeping the exact full-command assertion intact. |
| mechanics | major | `canonicalPath(p)` fell back to literal `path.resolve(p)` when a configured protected leaf did not exist yet, missing `/tmp` vs `/private/tmp` ancestor matching on macOS. | upheld | Updated `canonicalPath(p)` in §1 to resolve the nearest existing ancestor with `fs.realpathSync` and rejoin missing segments, and added that case to Scope B validation. |
| mechanics | minor | `decide()` caches its result in `WHEELCHAIR_BROWSER_WORKERS`, so validation command 3 must clear `WHEELCHAIR_BROWSER_WORKERS` before each `decide()` case rather than only at setup. | upheld | Updated validation command 3 to clear `WHEELCHAIR_BROWSER_WORKERS` before each `decide()` case. |

### Round 10 — 2026-12-04

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 9:**
- Added `machine/test/service.test.js:1201` fixture update in §3 to include `TMPDIR` and `CLAUDE_CODE_TMPDIR` in the exact Claude launch command assertion.
- Updated `canonicalPath(p)` in §1 to resolve the nearest existing ancestor with `fs.realpathSync` and rejoin missing segments (plus Scope B validation for a non-existent protected leaf under a symlinked parent root).
- Updated validation command 3 to clear `WHEELCHAIR_BROWSER_WORKERS` before each `decide()` subcase.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| mechanics | major | On a case-insensitive macOS volume, a configured protected path with mismatched casing and a missing leaf might miss string-prefix matching against the on-disk ancestor. | accepted-risk | Rare path (`realism.md`): requires macOS case-insensitive FS + custom override under a `wc-*` prefix + mismatched casing + missing leaf + > 24 h staleness; recorded in Accepted Risks. |
| mechanics | major | Rare path: `hasLiveTestRun` reads `owner.json` without first verifying it is an owned regular file (a planted symlink or FIFO could redirect or block). | accepted-risk | Rare path (`realism.md`): `test-support/run-dir.js` only writes regular files via atomic rename; a symlink or FIFO requires local tampering; recorded in Accepted Risks. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Implement the three cleanup scopes and safety checks (tricky) | machine/lib/tmp-cleanup.js, machine/test/tmp-cleanup.test.js (unit tests) | Standard / gpt-6.1-terra (high) | wc-94ea48bd3e2a-worker-4 | node --test machine/test/tmp-cleanup.test.js | done |
| T2 | Add connector temp environment contract (tricky) | connectors/{contract.js,README.md,claude/machine.js} | Light / gpt-6-luna | wc-94ea48bd3e2a-worker | machine connector contract and name guard tests | done |
| T3 | Share browser worker coordination and update scratch guidance (tricky) | test-support/browser-workers.js, test-support/test/browser-workers.test.js, protocol/app/{verifier,worker,lead,sub-lead,mapper}.md | Standard / gpt-6.1-terra | wc-94ea48bd3e2a-worker-2 | browser-workers and run-dir tests, git diff --check | done |
| T4 | Integrate periodic cleanup and session launch, exercise the lifecycle, and update guides (tricky) | machine/service.js, machine/AGENTS.md, machine/test/{tmp-cleanup,service,remediation-r5}.test.js, docs/guide/ | Standard / gpt-6.1-terra (high) | wc-94ea48bd3e2a-worker-6 | PLAN.md validation commands 1, 2 and 5, git diff --check | done |


## Log

- 2026-12-04: IDEA.md confirmed in thorough mode; PLAN.md created.
- 2026-12-04: Q1 and Q2 settled by user; Spec completed and status set to `ready-for-review`.
- 2026-12-04: Round 1 triaged (18 findings upheld and resolved in Spec); starting Round 2.
- 2026-12-04: Round 2 triaged (13 findings upheld and resolved in Spec); starting Round 3.
- 2026-12-04: Round 3 triaged (12 findings upheld and resolved in Spec, 1 rare-path accepted risk); 3-round review budget reached, posting `needs` card for Collin.
- 2026-12-04: User confirmed pruning only `<sessionDir>/claude-tmp` after 24 h inside live sessions (Decision #13); budget reset, starting Round 4.
- 2026-12-04: Round 4 triaged (9 findings upheld and resolved in Spec, 1 rare-path accepted risk); starting Round 5.
- 2026-12-04: Round 5 triaged (cut `test-support/run-dir.js` edits per Decision #14, added `seenLiveKeys`/`firstSeenDead` crash/archive grace, conservative `hasLiveTestRun` depth overflow, isolated `browser-workers` validation); starting Round 6.
- 2026-12-04: Round 6 triaged (unconditional `firstSeenDead` grace + startup follow-up sweep, clear pending stop timer on relaunch, `WHEELCHAIR_FULL_RUN=1` in browser-worker test); starting Round 7.
- 2026-12-04: Round 7 triaged (4 findings upheld and fixed in Spec, 1 rare-path TOCTOU recorded in Accepted Risks); review budget reached, posting `needs` card for Collin.
- 2026-12-04: User chose periodic 15-minute sweeper only (Decision #16), dropping per-stop timers and startup follow-up timer; review budget reset, starting Round 8.
- 2026-12-04: Round 8 triaged (intent clean; mechanics 1 major upheld for `remediation-r5.test.js`, 1 major declined for standard `run-dir.js` `makeTempSync`, 2 minor upheld); starting Round 9.
- 2026-12-04: Round 9 triaged (intent clean; mechanics 1 blocking for `service.test.js:1201`, 1 major for `canonicalPath` missing leaf ancestor, 1 minor for clearing `WHEELCHAIR_BROWSER_WORKERS` per subcase — all upheld and fixed); starting Round 10.
- 2026-12-04: Round 10 clean (intent clean; mechanics 2 rare-path items recorded in Accepted Risks). Added Spec Mermaid diagram, set `status: approved`, running Ready check and posting approval card.
- 2026-12-04 — T2 accepted (band: self): connector hook conforms to §2; contract and tool-name guard passed 9 tests.
- 2026-12-04 — Choice: T3, browser coordinator: ignore errors on exit when removing the PID marker.
- 2026-12-04 — Choice: T3, browser tests: exercise safe and symlink directories in one test with separate environment resets and check mode 0700 for the safe directory.
- 2026-12-04 — Choice: T3, mapper guidance: place the scratch note next to general command guidance.
- 2026-12-04 — T3 accepted (band: self): browser-worker and run-dir tests passed 7 and 8 tests respectively. The protocol changes retain the comparison clone and isolated server guidance.
- 2026-12-04 — T1 attempt 1 returned a candidate with passing unit tests, but the fixtures missed the specified large/deep cases and used synthetic records for the run-dir writer checks. The replacement brief enumerates the checks, requests readable control flow, and raises Standard effort from medium to high.
- 2026-12-04 — Choice: T1, test-run liveness tests: scope a process.kill mock to a real tracked child to simulate its exited leader and live process group.
- 2026-12-04 — Choice: T1, ownership tests: scope an lstatSync mock to one fixture file to simulate a foreign UID.
- 2026-12-04 — T1 accepted (band: self): revised sweeper matches all three §1 scopes. The rerun passed 13 unit tests, including real run-dir metadata, the first-observation grace, and deep and large trees.
- 2026-12-04 — T4 attempt 1 returned a passing candidate whose startup test could also pass if the periodic timer alone first observed the dead directory. The replacement brief explicitly checks the startup sweep before the timer and raises Standard effort from medium to high.
- 2026-12-04 — Choice: T4, service tests: combine root precedence and connector launch assertions and use bounded periodic polling.
- 2026-12-04 — Choice: T4, startup validation: record timer and directory state around the real sweep to distinguish startup from periodic callbacks.
- 2026-12-04 — Choice: T4, verifier prompt: use the existing service launch fixture in service.test.js.
- 2026-12-04 — Choice: T4, guide: include the live Claude output exception in the cleanup answer.
- 2026-12-04 — T4 accepted (band: self): reran all five targeted commands on the final candidate. Checked 27 guide reference changes against their baseline source text.
- 2026-12-04 — T5 accepted (band: self): initialized cleanup in the two isolated Kimi launch fixtures. The Kimi and connector reruns passed all 35 and 9 tests respectively.
- 2026-12-04 — Choice: T6, picture-comment click: use element-relative offsets of 100.5 and 200.5 to keep the exact expected rounded coordinates in Chromium and Firefox.
- 2026-12-04 — T6 accepted (band: self): the focused browser test passed all 10 repeats. The complete spec passed 61 tests with one existing skip. Trimmed whitespace from the pasted failure output.
