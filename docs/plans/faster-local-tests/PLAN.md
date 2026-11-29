---
slug: faster-local-tests
status: ready-for-review   # planning | ready-for-review | approved | implementing | verifying | done
created: 2026-11-28
---

# Faster local test runs across multiple threads

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

*(None — all settled.)*

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Plan mode is `thorough` | Reusing servers and queuing runs across threads can cause sneaky flakiness if isolation or lock-cleanup edge cases are skipped | user |
| D2 | Keep tests local (no GitHub CI offload) and preserve all existing test coverage | User chose local Option 1 + Option 2 and IDEA.md keeps all current checks including Firefox specs | user |
| D3 | Queue concurrent `full-run.sh` runs one at a time via a machine-wide lock, and cap per-run CPU (`node --test --test-concurrency` + browser workers) | Prevents 2+ verifying threads from piling 40+ processes onto 16 cores and keeps 3–4 other threads responsive | user |
| D4 | Overlap with 39c41c57c986: Keep the plan as it is for the 9 browser spec files under `viewer/test/` (`app-new-thread`, `app-project-tools`, `app-settings`, `app-ui`, `app-verification-options`, `app-views`, `background-rendering`, `firefox-specs`, `theme-rendering`); that thread was editing those specs for its Projects rework (not server-reuse refactoring). (overlap card c57766c1-cb78-4e6a-b7fc-458454f12fe6) | Keeps full browser-spec scope and avoids leaving a subset half-converted | user |
| D5 | Add a test-only `--allow-test-reset` flag to `viewer/server.js` plus `reset()` on the fake machine so each browser spec file reuses one server in `beforeAll` and resets state between tests | Full isolation across ~41 per-test specs in milliseconds without rewriting individual test assertions or risking cross-test leaks | user |
| D6 | Cap solo browser workers at `6` (down from `8`) and `node --test --test-concurrency` at `min(6, max(2, floor(cpus / 3)))` (`5` on 16-core), overridable via `WHEELCHAIR_NODE_CONCURRENCY` | Peak 11 workers on 16 cores leaves ~5 cores free for 3–4 other threads' agents and targeted verifier checks while keeping solo runs fast | defaulted |
| D7 | Leave `test-support/pick-tests.js` emitted command strings unchanged; apply `--test-concurrency` inside `full-run.sh`, `machine/test/run.sh`, and `viewer/package.json` | Targeted picker commands run only a few files and `pick-tests.test.js` asserts exact command strings | defaulted |

## Spec

### S1. Full-run admission queue (`test-support/full-run.sh`, `test-support/test/full-run.test.js`)

1. **Lock file & override:** `test-support/full-run.sh` uses `lock_file="${WHEELCHAIR_FULL_RUN_LOCK:-/tmp/wheelchair-full-run.lock}"`.
2. **Fail fast on dirty tree:** Keep the tracked-worktree cleanliness check (`git status --porcelain --untracked-files=no`, exit 2) **before** acquiring the lock so a dirty run does not wait in the queue.
3. **Trap before waiting:** Install the `TERM`/`HUP` trap (`stop_run`) **before** acquiring the lock and remove any stale `$log_dir/summary.txt` before waiting.
4. **OS-backed exclusive queue (Linux `flock`):** When `command -v flock >/dev/null 2>&1` succeeds:
   - Create the parent directory of `$lock_file` (`mkdir -p "$(dirname "$lock_file")"`).
   - Open fd 9 in the parent shell: `exec 9>"$lock_file"`.
   - Try `flock -n 9`. If already held, print `full-run: waiting for another full run to finish` to stderr, then loop:
     ```bash
     while ! flock -n 9; do
       sleep 0.5 &
       current_pid=$!
       wait "$current_pid"
       current_pid=
     done
     ```
   - Using background `sleep 0.5 & wait` lets `stop_run` fire immediately on `SIGTERM`/`SIGHUP` while waiting in the queue and exit 1 without starting suites or writing `summary.txt`.
   - Because fd 9 is owned by the parent shell, the kernel releases the lock automatically on normal exit, signal termination, or `SIGKILL`.
   - Close fd 9 (`9>&-`) inside the background browser subshell and inside `run_suite`'s backgrounded child so child processes never inherit and hold the lock open after `full-run.sh` exits.
   - If `flock` is not installed (e.g., stock macOS), skip locking and run directly.
5. **Prevent self-deadlock in tests:** In `test-support/test/full-run.test.js`, `fixture()` sets `WHEELCHAIR_FULL_RUN_LOCK` to a temp lock path inside the fixture's temp directory (e.g. `path.join(dir, 'full-run.lock')`) so `full-run.test.js` running inside `full-run.sh` never deadlocks on `/tmp/wheelchair-full-run.lock`.
6. **New tests in `test-support/test/full-run.test.js`:**
   - Two `full-run.sh` runs sharing the same `WHEELCHAIR_FULL_RUN_LOCK` run serially; the second prints the waiting line to stderr and does not start its suites until the first completes.
   - Sending `SIGTERM` to a queued `full-run.sh` exits non-zero promptly without running suites or writing `summary.txt`.
   - Killing the lock holder with `SIGKILL` releases the lock and allows the queued `full-run.sh` to proceed and pass.

**Validation:**
```bash
node --test test-support/test/full-run.test.js
```

---

### S2. CPU concurrency caps (`test-support/node-concurrency.js`, `test-support/browser-workers.js`, `test-support/full-run.sh`, `machine/test/run.sh`, `viewer/package.json`, routers)

1. **New helper `test-support/node-concurrency.js`:**
   - Exports `chooseConcurrency({ cpus, override })` and `decide()`.
   - Formula: `Math.min(6, Math.max(2, Math.floor(cpus / 3)))` (e.g., 16 cores -> `5`, 8 cores -> `2`, 24 cores -> `6`, 1 core -> `2`).
   - If `override` (from `process.env.WHEELCHAIR_NODE_CONCURRENCY`) matches `/^[1-9]\d*$/`, return `Number(override)`; otherwise ignore and use the formula.
   - When executed directly (`node test-support/node-concurrency.js`), print the integer returned by `decide()` with a trailing newline.
   - Add unit tests in `test-support/test/node-concurrency.test.js` covering CPU counts (`1, 2, 4, 8, 12, 16, 24, 32`) and valid/invalid `WHEELCHAIR_NODE_CONCURRENCY` overrides.
2. **Apply `--test-concurrency`:**
   - `test-support/full-run.sh`: resolve `node_concurrency=$(node "$script_dir/node-concurrency.js")` once and pass `--test-concurrency="$node_concurrency"` to `viewer-node` (`node --test --test-concurrency="$node_concurrency" viewer/test/*.test.js`) and `test-support` (`node --test --test-concurrency="$node_concurrency" test-support/test/*.test.js`). Export `WHEELCHAIR_NODE_CONCURRENCY="$node_concurrency"` so `machine/test/run.sh` inherits the same cap. Keep all Node test globs unquoted.
   - `machine/test/run.sh`: compute `node_concurrency=$(node "$(dirname "$0")/../../test-support/node-concurrency.js")` and run `node --test --test-concurrency="$node_concurrency" "$(dirname "$0")"/*.test.js`. Preserve the `~/.gemini/config/hooks.json` before/after hash check and unquoted glob.
   - `viewer/package.json`: update `"test"` script to `node --test --test-concurrency=$(node ../test-support/node-concurrency.js) test/*.test.js` (unquoted glob).
   - Leave `test-support/pick-tests.js` command strings unchanged.
3. **Browser worker cap (`test-support/browser-workers.js`):**
   - Lower `CAP` from `8` to `6`. Keep the existing formula `top = Math.min(CAP, Math.floor(cpus / 2))` and `Math.max(2, Math.floor(top / (others + 1)))` (`6` solo on 16-core, `3` with `others=1`, `2` with `others>=2`, `2` for non-full runs).
   - Update `test-support/test/browser-workers.test.js` assertions for `CAP = 6`.
4. **Router and comment updates:**
   - Update `viewer/playwright.config.js` comment and `viewer/AGENTS.md` (currently stating cap `8`) to `6`.
   - Update root `AGENTS.md` `test-support/` description to include `node-concurrency.js`.

**Validation:**
```bash
node --test test-support/test/node-concurrency.test.js test-support/test/browser-workers.test.js
node --test machine/test/name-guard.test.js
```

---

### S3. Test-only server reset and `Hub.close()` (`viewer/server.js`, `viewer/app/hub.js`, `viewer/app/handoff-ops.js`, `viewer/app/documents.js`, `viewer/app/auto-merge.js`, `viewer/app/asides.js`)

1. **Expose timer and module-cache cleanup:**
   - `viewer/app/handoff-ops.js`: in `startSweep(hub)`, store the interval timer handle on `hub.handoffSweepTimer` (and still `.unref()` it).
   - `viewer/app/documents.js`: export `clearCache()` that runs `cache.clear()`.
   - `viewer/app/auto-merge.js`: export `reset()` that runs `runs.clear()`.
   - `viewer/app/asides.js`: export `reset()` that runs `pumps.clear()` and `cancelSweeps.clear()`.
2. **Add `async close()` to `Hub` (`viewer/app/hub.js`):**
   - Set `this.closed = true` immediately so any already-scheduled async timer callback exits early before writing.
   - Clear all 8 timers (`asideTimer`, `pollTimer`, `queueRetryTimer`, `waitTimer`, `transcriptTimer`, `usageTimer`, `usageStartTimer`, `handoffSweepTimer`) via `clearInterval` / `clearTimeout` and null each field.
   - Drain pending disk writes and thread locks: `await Promise.allSettled([...this.state.writes.values(), ...this.threadLocks.values()])`.
   - Clear in-memory maps/sets on `this` and `this.state` (`state.threadCache`, `state.writes`, `transcripts`, `transcriptPending`, `lastSeen`, `seenSaved`, `settingsRevs`, `threadLocks`, `handoffStatus`, `handoffStatusAt`, `handoffInspect`, `uploadsInFlight`, `runningHandoffOps`, `nameQueue`, `usageAttempts`, `projectLeadChange`, `projectLeadRetries`) and call `documents.clearCache()`, `autoMerge.reset()`, and `asides.reset()`.
   - Guard recurring timer callbacks in `Hub.init()` with `if (this.closed) return;`.
3. **Add `--allow-test-reset` flag and reset route to `viewer/server.js`:**
   - In `configFromArgs(argv)`, parse `--allow-test-reset` into `config.allowTestReset = true` (default `false`).
   - In `viewer/server.js` shutdown (`close`), call `state.app?.close().catch(() => {})` before closing the HTTP server.
   - When `config.allowTestReset` is `true`, handle `POST /wheelchair/api/_test/reset` **before** lazy-creating `state.app`:
     1. Enforce `requirePutAuth(request, state)` (same bearer token/cookie + origin check as other mutating routes).
     2. If `state.appInit` exists, await `state.appInit.catch(() => {})`. If `state.app` exists, call `await state.app.close()`.
     3. Set `state.app = null; state.appInit = null`.
     4. Clear `state.watched.clear()`, set `state.lastRegistryPrune = 0`, and remove `<cacheRoot>/.registered` and `<cacheRoot>/.plans` if present (preserving `.token`, `.server`, `.serving`).
     5. If `config.stateDir` exists, wipe all entries inside `config.stateDir` (`fsp.readdir` + `fsp.rm(entry, { recursive: true, force: true })`), leaving `config.stateDir` itself in place and empty.
     6. Respond `200` with JSON `{ "ok": true }`.
   - When `config.allowTestReset` is `false` (default / production), `POST /wheelchair/api/_test/reset` is not handled and returns `404`.
4. **Unit tests (`viewer/test/server-reset.test.js`):**
   - Without `--allow-test-reset`, `POST /wheelchair/api/_test/reset` returns `404`.
   - With `--allow-test-reset`, unauthenticated `POST /wheelchair/api/_test/reset` is rejected (`401`/`403`).
   - With `--allow-test-reset` and valid auth, creating threads/settings/cards, calling reset, and querying `/wheelchair/api/threads` and `/wheelchair/api/settings` returns a clean empty state, and subsequent mutations work normally.

**Validation:**
```bash
node --test viewer/test/server-reset.test.js
```

---

### S4. Reusable test helpers (`viewer/test/helpers/server.js`, `viewer/test/helpers/app-machine.js`, `viewer/test/helpers/app.js`, `viewer/test/helpers/app-threads-world.js`)

1. **`viewer/test/helpers/server.js`:**
   - Accept optional `allowReset = false` in `startServer(options)`. When `true`, append `'--allow-test-reset'` to the spawned `viewer/server.js` arguments.
   - Add `async reset()` to the returned server handle: sends `POST http://127.0.0.1:${port}/wheelchair/api/_test/reset` with `authorization: Bearer ${token}` and `origin: http://127.0.0.1:${port}`, throwing with status/body if `!res.ok`.
2. **`viewer/test/helpers/app-machine.js`:**
   - Add `reset()` to the handle returned by `startMachine()`: restores every closure binding (`sessions`, `calls`, `status`, `handoffReplies`, `planReplies`, `projectToolsReplies`, `sharedKeysReplies`, `keptUploads`, `usageReply`, `refreshDelay`, `uploadsDir`, `preflightOk`, `startOk`, `stopOk`, `dropNextStart`, `submitOk`, `archiveKept`, `uploadsRemoved`, `resetUpload`, `uploads`, `sessionsAvailable`, `projects`, `projectsAvailable`, `preview`) to its exact initial state.
3. **`viewer/test/helpers/app.js`:**
   - Pass `allowReset: Boolean(options.allowReset)` through `setup(options)` to `startServer()`.
   - Add `async reset()` to the returned context: awaits `server.reset()`, calls `machine.reset()`, and re-writes `machines.json` (with the fake machine's `{ name: 'hub', address: '127.0.0.1', port, secret }`) and `modelsCache` (`{ models: [] }`) in `state` dir.
4. **`viewer/test/helpers/app-threads-world.js`:**
   - Forward `options` (including `allowReset`) to `setup(options)` and expose `async reset()` on the returned world context.
   - Add unit test in `viewer/test/helpers-reset.test.js` verifying `startWorld({ allowReset: true })` followed by mutations (threads, cards, machine calls/sessions/flags) and `await ctx.reset()` restores an empty hub, re-seeded `machines.json`, and clean fake machine state.

**Validation:**
```bash
node --test viewer/test/helpers-reset.test.js
```

---

### S5. Reuse one server per browser spec file (`viewer/test/*.spec.js`)

Convert the 41 per-test browser spec files below from spawning a fresh server in `beforeEach` / per-test to starting one server (and fake machine, where used) in `beforeAll` with `allowReset: true`, calling `await ctx.reset()` (or `await srv.reset()`) in `beforeEach`, and closing in `afterAll`. Do not remove any tests, assertions, or entries in `viewer/test/firefox-specs.js`.

- **Batch A (14 pure `startWorld` specs):**
  `app-accounts.spec.js`, `app-chat-stability.spec.js`, `app-diagrams-uploads.spec.js`, `app-doc.spec.js`, `app-file-preview.spec.js`, `app-files-followup.spec.js`, `app-files.spec.js`, `app-handoff.spec.js`, `app-hidden-tabs.spec.js`, `app-mockup-png.spec.js`, `app-mockups.spec.js`, `app-needs.spec.js`, `app-peer-lines.spec.js`, `app-permit.spec.js`.
- **Batch B (13 pure `startWorld` specs):**
  `app-picture-download.spec.js`, `app-pictures.spec.js`, `app-project-lead.spec.js`, `app-reach.spec.js`, `app-screenshot-view.spec.js`, `app-send-now.spec.js`, `app-settings-hold.spec.js`, `app-spot-comment.spec.js`, `app-sudo.spec.js`, `app-try.spec.js`, `background-rendering.spec.js`, `background-settings-surfaces.spec.js`, `theme-rendering.spec.js`.
- **Batch C (14 hybrid / `setup` / `startServer` specs):**
  - Hybrid `startWorld`: `app-assistant-phone.spec.js`, `app-assistant-popup.spec.js`, `app-merged.spec.js`, `app-check-card.spec.js`, `app-threads.spec.js`, `app-verification-options.spec.js`, `app-ui.spec.js` (first `describe` block; keep existing `beforeAll(setupViews)` blocks unchanged), `app-asides.spec.js`, `app-assistant.spec.js`.
  - `setup()` in `beforeEach`: `app-new-thread.spec.js`.
  - `startServer()` in `beforeEach`: `background-editor.spec.js`, `background-network.spec.js`, `background-readiness.spec.js`, `theme-editor.spec.js`.
- **Per-spec isolation details:**
  - Specs that set `ctx.machine.uploadsDir = path.join(ctx.state, 'uploads')` (`app-chat-stability`, `app-diagrams-uploads`, `app-file-preview`, `app-mockups`, `app-screenshot-view`, and `app-spot-comment`'s test) must set `ctx.machine.uploadsDir` *after* `await ctx.reset()` (in `beforeEach` or the test) because `machine.reset()` clears `uploadsDir` back to `null`.
  - Specs that prepend a fake `bin/gh` directory onto `process.env.PATH` (`app-check-card.spec.js`, `app-threads.spec.js`, `app-verification-options.spec.js`) create `bin` once in `beforeAll`, prepend `PATH` around `startWorld({ allowReset: true })`, restore `PATH` immediately after `startWorld`, and remove `bin` in `afterAll`. `app-check-card.spec.js` continues writing `bin/head` per test inside `postDone`.
  - Any standalone `test()` in `app-assistant-phone.spec.js`, `app-assistant-popup.spec.js`, or `app-merged.spec.js` that currently spins up its own `startWorld()` moves into the shared `beforeAll`/`beforeEach(reset)` scope unless it passes custom `env` options to `startWorld()`.
- **Explicitly kept as-is (out of scope for S5):**
  - Already using `beforeAll`: `app-agents-account.spec.js`, `app-agents-decks.spec.js`, `app-fonts.spec.js`, `app-views.spec.js`, `app-lessons.spec.js`, `app-diagram-sensitivity.spec.js`, `app-harnesses.spec.js`, `app-openrouter-spend.spec.js`, `app-project-tools.spec.js`.
  - No server: `render.spec.js`.
  - Custom startup CLI / env / multi-server fixtures: `pages.spec.js`, `browser.spec.js`, `run.spec.js`, `touch.spec.js`, `app-settings.spec.js`.

**Validation:**
```bash
npm --prefix viewer run test:browser -- app-accounts.spec.js app-chat-stability.spec.js app-diagrams-uploads.spec.js app-doc.spec.js app-file-preview.spec.js app-files-followup.spec.js app-files.spec.js app-handoff.spec.js app-hidden-tabs.spec.js app-mockup-png.spec.js app-mockups.spec.js app-needs.spec.js app-peer-lines.spec.js app-permit.spec.js
npm --prefix viewer run test:browser -- app-picture-download.spec.js app-pictures.spec.js app-project-lead.spec.js app-reach.spec.js app-screenshot-view.spec.js app-send-now.spec.js app-settings-hold.spec.js app-spot-comment.spec.js app-sudo.spec.js app-try.spec.js background-rendering.spec.js background-settings-surfaces.spec.js theme-rendering.spec.js
npm --prefix viewer run test:browser -- app-assistant-phone.spec.js app-assistant-popup.spec.js app-merged.spec.js app-check-card.spec.js app-threads.spec.js app-verification-options.spec.js app-ui.spec.js app-new-thread.spec.js app-asides.spec.js app-assistant.spec.js background-editor.spec.js background-network.spec.js background-readiness.spec.js theme-editor.spec.js
```

---

### Non-goals

- Moving tests to GitHub Actions or any remote CI.
- Removing test cases, assertions, or `firefox-specs.js` entries.
- Rewriting `install/test/run.sh` or `machine/test/*.test.js` internals.
- Changing `test-support/pick-tests.js` command output strings.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-11-28

**Lanes:** *(pending)*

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

- 2026-11-28: Created PLAN.md after IDEA.md confirmation and MAP.md completion.
- 2026-11-28: Resolved Watch List W1 (`Hub` has 7 timers + `handoff-ops` sweep timer + 3 module-level caches; added `Hub.close()` and cache resets to S3), W2 (added `test-support/node-concurrency.js` and kept `pick-tests.js` strings untouched in S2), W3 (overlap with `39c41c57c986` settled by Collin in D4). Set status to `ready-for-review`.
