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

### S1. Full-run admission queue (`test-support/full-run.sh`, `test-support/test/full-run.test.js`, `AGENTS.md`)

1. **Lock file & override:** `test-support/full-run.sh` uses `lock_file="${WHEELCHAIR_FULL_RUN_LOCK:-/tmp/wheelchair-full-run.lock}"`.
2. **Fail fast & record requested commit before waiting:** Before acquiring the lock, check for tracked worktree changes (`git status --porcelain --untracked-files=no`, exit 2 if dirty) and record `requested_commit=$(git rev-parse HEAD)`.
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
   - **Keep fd 9 inherited by child processes (do NOT close fd 9 in children):** On normal exit `full-run.sh` waits for every child before exiting, and on `SIGTERM`/`SIGHUP` `stop_run` kills both process groups and waits for them to die. If `full-run.sh` is killed with `SIGKILL` (where traps cannot run), keeping fd 9 open in children guarantees by kernel invariant that the lock is not released until those children also exit—preventing a queued run from ever colliding with orphaned browser/Node suites.
   - If `flock` is not installed (e.g., stock macOS), skip locking and run directly.
5. **Post-wait re-validation:** Immediately after acquiring the lock and before launching any suite, re-check `git status --porcelain --untracked-files=no` (refuse exit 2 if tracked edits appeared while waiting) and confirm `git rev-parse HEAD` still equals `$requested_commit` (refuse exit 2 with a clear stderr message if HEAD moved while waiting, without writing `summary.txt`).
6. **Prevent self-deadlock & test coverage (`test-support/test/full-run.test.js`):**
   - In `fixture()`, copy both `test-support/full-run.sh` and `test-support/node-concurrency.js` into the fixture repo's `test-support/`, set `WHEELCHAIR_FULL_RUN_LOCK` to a per-fixture temp lock path (`path.join(dir, 'full-run.lock')`), and teach the fixture's `node` shim to execute real `process.execPath` when invoked on `*/node-concurrency.js` (without recording a suite call).
   - When `flock` is available on `PATH` (skip with `t.skip` when absent), test:
     1. Two `full-run.sh` runs sharing the same `WHEELCHAIR_FULL_RUN_LOCK` execute serially; the second prints `full-run: waiting for another full run to finish` to stderr and does not start its suites until the first completes.
     2. Sending `SIGTERM` to a queued `full-run.sh` exits non-zero promptly without running suites or writing `summary.txt`.
     3. Killing the lock holder's process group with `SIGKILL` (`kill -KILL -- -<pgid>`) releases the lock with no lingering holder children and allows the queued `full-run.sh` to proceed and pass.
     4. Making a tracked edit or moving `HEAD` while a second `full-run.sh` is waiting in the queue causes it to exit 2 after acquiring the lock without running suites or writing `summary.txt`.
   - Unconditionally test the no-`flock` fallback by running `full-run.sh` with a `PATH` that excludes `flock`, verifying it still runs suites and writes `summary.txt`.
   - Assert that the chosen `--test-concurrency=<N>` flag reaches `viewer-node` and `test-support` and `WHEELCHAIR_NODE_CONCURRENCY=<N>` reaches `machine`.
7. **Router update (`AGENTS.md`):** Under `Test picker and full run` in root `AGENTS.md`, add one sentence noting that `full-run.sh` queues behind any already-running `full-run.sh` on the same machine (printing a waiting line to stderr until the lock is free, so a background run may wait before writing `summary.txt`).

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
   - `test-support/full-run.sh`: if `WHEELCHAIR_NODE_CONCURRENCY` matches `^[1-9][0-9]*$`, use it directly; otherwise compute `node_concurrency=$(node "$script_dir/node-concurrency.js")`. Pass `--test-concurrency="$node_concurrency"` to `viewer-node` (`node --test --test-concurrency="$node_concurrency" viewer/test/*.test.js`) and `test-support` (`node --test --test-concurrency="$node_concurrency" test-support/test/*.test.js`), and export `WHEELCHAIR_NODE_CONCURRENCY="$node_concurrency"` so `machine/test/run.sh` inherits the same cap. Keep all Node test globs unquoted.
   - `machine/test/run.sh`: compute `node_concurrency=$(node "$(dirname "$0")/../../test-support/node-concurrency.js")`, accept optional test-file arguments `"$@"` (defaulting to `"$(dirname "$0")"/*.test.js` when `$# -eq 0`), and run `node --test --test-concurrency="$node_concurrency" ...`. Preserve the `~/.gemini/config/hooks.json` before/after hash check and unquoted default glob.
   - `viewer/package.json`: update `"test"` script to `node --test --test-concurrency=$(node ../test-support/node-concurrency.js) test/*.test.js` (unquoted glob).
   - Leave `test-support/pick-tests.js` command strings unchanged.
3. **Browser worker cap (`test-support/browser-workers.js`):**
   - Lower `CAP` from `8` to `6`. Keep the existing `others` sharing formula (`top = Math.min(CAP, Math.floor(cpus / 2))`, `Math.max(2, Math.floor(top / (others + 1)))` -> `6` solo on 16-core, `3` with `others=1`, `2` with `others>=2`, `2` for non-full runs) and add a brief comment noting that `others` sharing serves as the fallback when `flock` is unavailable or `WHEELCHAIR_FULL_RUN_LOCK` is overridden per run.
   - Update `test-support/test/browser-workers.test.js` assertions for `CAP = 6`.
4. **Router and comment updates:**
   - Update `viewer/playwright.config.js` comment and `viewer/AGENTS.md` (currently stating cap `8`) to `6`.
   - Update root `AGENTS.md` `test-support/` description to include `node-concurrency.js`.

**Validation:**
```bash
node --test test-support/test/node-concurrency.test.js test-support/test/browser-workers.test.js
bash machine/test/run.sh machine/test/name-guard.test.js
npm --prefix viewer test -- test/server-reset.test.js
```

---

### S3. Test-only server reset and `Hub.close()` (`viewer/server.js`, `viewer/app/hub.js`, `viewer/app/handoff-ops.js`, `viewer/app/documents.js`, `viewer/app/auto-merge.js`, `viewer/app/asides.js`)

1. **Expose timer tracking and module-cache cleanup:**
   - `viewer/app/handoff-ops.js`: in `startSweep(hub)`, store the interval handle on `hub.handoffSweepTimer` (still `.unref()`ed), guard the callback with `if (hub.closed) return;`, and track the active sweep promise on `hub.handoffSweepPromise` (clearing it in `finally`).
   - `viewer/app/documents.js`: export `clearCache()` that runs `cache.clear()`.
   - `viewer/app/auto-merge.js`: track active run promises in a `Map` (or expose `drain()` + `reset()`) so `Hub.close()` can await any in-flight `auto-merge` runs before clearing `runs`.
   - `viewer/app/asides.js`: expose `drain()` / `reset()` so `Hub.close()` can await active `pumps` / `cancelSweeps` promises and clear both maps.
2. **Add `async close()` and quiescence barrier to `Hub` (`viewer/app/hub.js`):**
   - Track active background poll promises on `Hub` (`this.pollPromise`, `this.usagePollPromise`, `this.asidePromise`, `this.transcriptPromise`, `this.waitPromise`, `this.queueRetryPromise`) whenever recurring timers fire, and guard every timer callback and `Hub.init()` (before installing timers) with `if (this.closed) return;`.
   - `async close()` on `Hub`:
     1. Set `this.closed = true` immediately so no new timer work starts.
     2. Clear all 8 timers (`asideTimer`, `pollTimer`, `queueRetryTimer`, `waitTimer`, `transcriptTimer`, `usageTimer`, `usageStartTimer`, `handoffSweepTimer`) via `clearInterval`/`clearTimeout` and null each field.
     3. Await quiescence of all in-flight async work in a settle loop until no new writes/locks appear: `this.nameQueue`, `this.projectLeadChange`, `this.pollPromise`, `this.usagePollPromise`, `this.asidePromise`, `this.transcriptPromise`, `this.waitPromise`, `this.queueRetryPromise`, `this.handoffSweepPromise`, `...this.state.writes.values()`, `...this.threadLocks.values()`, plus `autoMerge.drain()` and `asides.drain()`.
     4. Clear maps/sets (`this.state.threadCache.clear()`, `this.state.writes.clear()`, `this.transcripts.clear()`, `this.transcriptPending.clear()`, `this.lastSeen.clear()`, `this.seenSaved.clear()`, `this.threadLocks.clear()`, `this.handoffStatus.clear()`, `this.handoffStatusAt.clear()`, `this.handoffInspect.clear()`, `this.uploadsInFlight.clear()`, `this.runningHandoffOps.clear()`, `this.usageAttempts?.clear()`, `this.projectLeadRetries?.clear()`), reset plain object `this.settingsRevs = {}`, and call `documents.clearCache()`, `autoMerge.reset()`, and `asides.reset()`.
3. **Add `--allow-test-reset` flag, storage guard, request gate, and clean shutdown to `viewer/server.js`:**
   - In `configFromArgs(argv)`, parse `--allow-test-reset` into `config.allowTestReset = true` (default `false`).
   - **Fixture-owned storage boundary (refuse unsafe paths):** When `config.allowTestReset` is `true`, refuse to start (throw / exit non-zero with a clear error) if:
     - `config.service` (`--service`) is `true`, OR
     - `--state-dir` was not explicitly provided or resolves (`path.resolve`) to the default user state dir (`path.join(os.homedir(), '.local', 'state', 'wheelchair')`), OR
     - `--cache-root` was not explicitly provided or resolves (`path.resolve`) to the default user cache root (`DEFAULT_CACHE_ROOT`).
   - **Coordinated ordinary shutdown:** In `viewer/server.js` `close()`, set `state.closing = true` and call `server.close(...)` FIRST to stop admitting new requests. Inside the `server.close` callback (once active HTTP requests finish), await `state.resetting?.catch(() => {})`, await `state.appInit?.catch(() => {})`, await `state.app?.close().catch(() => {})`, and then `removeOwnServerRecord(config, lock.start_id)`.
   - **Request gate & reset route:** Add `state.resetting = null` on `state`.
     - Handle `POST /wheelchair/api/_test/reset` **before** lazy-creating `state.app` and before generic API auth:
       - When `!config.allowTestReset`, immediately respond `404` (`{ error: 'not-found', detail: 'Not found.' }`) without initializing `state.app`.
       - When `config.allowTestReset` is `true`:
         1. Enforce `requirePutAuth(request, state)` (checks `x-graph-token` header or remember cookie AND loopback/served `Origin`).
         2. Serialize overlapping resets: while `state.resetting` is non-null, await `state.resetting.catch(() => {})`.
         3. Set `state.resetting` to a new promise (cleared in `finally`) and inside it:
            - If `state.appInit` exists, await `state.appInit.catch(() => {})`.
            - If `state.app` exists, call `await state.app.close()`.
            - Set `state.app = null; state.appInit = null`.
            - Clear `state.watched.clear()`, set `state.lastRegistryPrune = 0`, remove `<cacheRoot>/.registered` and `<cacheRoot>/.plans` if present (preserving `.token`, `.server`, `.serving`), and remove any files in `<cacheRoot>/graphs` other than `config.open` (if `config.open` is inside `<cacheRoot>/graphs`).
            - Wipe all entries inside `config.stateDir` (`fsp.readdir` + `fsp.rm(entry, { recursive: true, force: true })`), leaving `config.stateDir` itself empty and in place.
         4. Respond `200` with JSON `{ "ok": true }`.
     - On every other request (non-reset routes), if `state.resetting` is active, await `state.resetting.catch(() => {})` before routing so incoming requests never observe a half-wiped directory or re-initialize `Hub` mid-reset.
4. **Unit tests (`viewer/test/server-reset.test.js`):**
   - Without `--allow-test-reset`, `POST /wheelchair/api/_test/reset` returns `404` (even without auth) and does not initialize a hub.
   - Starting `viewer/server.js --allow-test-reset` with `--service`, without `--state-dir`, with default `~/.local/state/wheelchair`, or without `--cache-root` / default cache root exits non-zero with a clear refusal message.
   - With `--allow-test-reset` on isolated temp dirs, unauthenticated or bad-Origin `POST /wheelchair/api/_test/reset` is rejected (`401`/`403`).
   - With `--allow-test-reset` and `x-graph-token` + loopback `Origin`, creating threads/settings/cards, calling reset, and querying `/wheelchair/api/threads` and `/wheelchair/api/settings` returns a clean empty state, and subsequent mutations work normally.
   - In-flight quiescence test: trigger an in-flight hub operation (e.g. a delayed fake machine response or concurrent thread write), call reset concurrently, and verify reset waits for it to settle and leaves `stateDir` completely clean afterwards.

**Validation:**
```bash
node --test viewer/test/server-reset.test.js
```

---

### S4. Reusable test helpers (`viewer/test/helpers/server.js`, `viewer/test/helpers/app-machine.js`, `viewer/test/helpers/app.js`, `viewer/test/helpers/app-threads-world.js`)

1. **`viewer/test/helpers/server.js`:**
   - Accept optional `allowReset = false` in `startServer(options)`. When `true`, append `'--allow-test-reset'` to the spawned `viewer/server.js` arguments.
   - Add `async reset()` to the returned server handle: sends `POST http://127.0.0.1:${port}/wheelchair/api/_test/reset` with headers `'x-graph-token': token` and `'origin': 'http://127.0.0.1:' + port`, throwing with status/body if `!res.ok`. If `startServer` created the default `<cacheRoot>/graphs/canonical.json` (when `open` was omitted), restore its original contents on reset.
2. **`viewer/test/helpers/app-machine.js`:**
   - Capture constructor defaults (e.g., `initialUploadsDir = options.uploadsDir ?? null`) and add `reset()` to the handle returned by `startMachine()`: restores every closure binding (`sessions`, `calls`, `status`, `handoffReplies`, `planReplies`, `projectToolsReplies`, `sharedKeysReplies`, `keptUploads`, `usageReply`, `refreshDelay`, `uploadsDir` -> `initialUploadsDir`, `preflightOk`, `startOk`, `stopOk`, `dropNextStart`, `submitOk`, `archiveKept`, `uploadsRemoved`, `resetUpload`, `uploads`, `sessionsAvailable`, `projects`, `projectsAvailable`, `preview`) to its initial state.
3. **`viewer/test/helpers/app.js`:**
   - Pass `allowReset: Boolean(options.allowReset)` through `setup(options)` to `startServer()`.
   - Add `async reset()` to the returned context: awaits `server.reset()`, calls `machine.reset()`, and re-writes `machines.json` (`{ hub: { name: 'hub', address: '127.0.0.1', port: machine.port, secret: machine.secret } }`) and `modelsCache` (`{ models: [] }`) in `state` dir.
4. **`viewer/test/helpers/app-threads-world.js`:**
   - Forward `options` (including `allowReset`) to `setup(options)` and expose `async reset()` on the returned world context: clears the local `leads` lookup map (`for (const k of Object.keys(leads)) delete leads[k]`) and calls `await ctx.appReset()` (from `setup().reset()`).
   - Add unit test in `viewer/test/helpers-reset.test.js` verifying `startWorld({ allowReset: true })` followed by mutations (threads, `leads` lookup, cards, machine calls/sessions/flags, `uploadsDir`) and `await ctx.reset()` restores an empty hub, cleared `leads`, re-seeded `machines.json`, and initial fake machine state.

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
  - Specs that set `ctx.machine.uploadsDir = path.join(ctx.state, 'uploads')` (`app-chat-stability`, `app-diagrams-uploads`, `app-file-preview`, `app-mockups`, `app-screenshot-view`, and `app-spot-comment`'s test) set `ctx.machine.uploadsDir` *after* `await ctx.reset()` (or pass `uploadsDir` at machine creation if supported).
  - Specs that prepend a fake `bin/gh` directory onto `process.env.PATH` (`app-check-card.spec.js`, `app-threads.spec.js`, `app-verification-options.spec.js`) create `bin` once in `beforeAll`, prepend `PATH` around `startWorld({ allowReset: true })`, restore `PATH` immediately after `startWorld`, and remove `bin` in `afterAll`. `app-check-card.spec.js` continues writing `bin/head` per test inside `postDone`.
  - Standalone `test()` blocks in `app-assistant-phone.spec.js`, `app-assistant-popup.spec.js`, or `app-merged.spec.js` that currently spin up their own `startWorld()` move into the shared `beforeAll`/`beforeEach(reset)` scope unless they pass custom `env` options.
- **Explicitly kept as-is (out of scope for S5):**
  - Already using `beforeAll`: `app-agents-account.spec.js`, `app-agents-decks.spec.js`, `app-fonts.spec.js`, `app-views.spec.js`, `app-lessons.spec.js`, `app-diagram-sensitivity.spec.js`, `app-harnesses.spec.js`, `app-openrouter-spend.spec.js`, `app-project-tools.spec.js`.
  - No server: `render.spec.js`.
  - Custom startup CLI / env / multi-server fixtures: `pages.spec.js`, `browser.spec.js`, `run.spec.js`, `touch.spec.js`, `app-settings.spec.js`.

**Validation (includes `--repeat-each=2` in Chromium to exercise reset isolation across repeated runs):**
```bash
npm --prefix viewer run test:browser -- --project=chromium --repeat-each=2 app-accounts.spec.js app-chat-stability.spec.js app-diagrams-uploads.spec.js app-doc.spec.js app-file-preview.spec.js app-files-followup.spec.js app-files.spec.js app-handoff.spec.js app-hidden-tabs.spec.js app-mockup-png.spec.js app-mockups.spec.js app-needs.spec.js app-peer-lines.spec.js app-permit.spec.js
npm --prefix viewer run test:browser -- --project=chromium --repeat-each=2 app-picture-download.spec.js app-pictures.spec.js app-project-lead.spec.js app-reach.spec.js app-screenshot-view.spec.js app-send-now.spec.js app-settings-hold.spec.js app-spot-comment.spec.js app-sudo.spec.js app-try.spec.js background-rendering.spec.js background-settings-surfaces.spec.js theme-rendering.spec.js
npm --prefix viewer run test:browser -- --project=chromium --repeat-each=2 app-assistant-phone.spec.js app-assistant-popup.spec.js app-merged.spec.js app-check-card.spec.js app-threads.spec.js app-verification-options.spec.js app-ui.spec.js app-new-thread.spec.js app-asides.spec.js app-assistant.spec.js background-editor.spec.js background-network.spec.js background-readiness.spec.js theme-editor.spec.js
```

---

### S6. Before-and-after measurement (`docs/plans/faster-local-tests/COMPLETION.md`)

To verify the outcomes promised in `IDEA.md` on Collin's 16-core machine, record in `docs/plans/faster-local-tests/COMPLETION.md`:
1. **Browser speedup:** Compare elapsed time of a representative converted batch (e.g. Batch A) on `origin/main` (baseline, before S5) vs on the branch (after S5) at the same worker count, plus the final `viewer-browser` seconds from `full-run.sh`'s `summary.txt` compared against the pre-change baseline (~400–422 s recorded in `docs/plans/sharper-test-picks/COMPLETION.md` and `docs/plans/load-flaky-tests/COMPLETION.md`).
2. **CPU headroom:** Sample CPU utilization (e.g., `/proc/stat` or `vmstat 5`) during the final `full-run.sh` run on this branch and record average and peak CPU %, confirming noticeable headroom vs the pre-change ~90–100% saturation.
3. **Concurrent multi-thread queuing:** Verify (via `full-run.test.js` and/or two concurrent runs) that a second `full-run.sh` queues cleanly behind the first and runs smoothly without thrashing.

*(No extra whole-suite command is added to the Spec; `COMPLETION.md` uses the targeted Batch A timing plus the pre-push `full-run.sh` `summary.txt` and CPU sample.)*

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

**Lanes:** `claude / claude-opus-5-5` (intent); `gpt / gpt-6.2-sol` (mechanics); cross-family: yes.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | No before/after measurement of IDEA.md outcomes (browser time, CPU headroom, 2–4 concurrent runs) | upheld | Added S6 (`COMPLETION.md` before/after browser timing, CPU sample, and concurrent-queue check) |
| intent | major | S5 single-pass validation wouldn't catch order/repeat reset flakiness | upheld | Updated S5 validation to run Chromium with `--repeat-each=2` on all 3 converted batches |
| intent | minor | S3 reset keeps `<cacheRoot>/graphs/` files | upheld | Added `<cacheRoot>/graphs` cleanup in S3.3 and default `canonical.json` restore in S4.1 |
| intent | minor | Queue wait not documented in root `AGENTS.md` | upheld | Added `AGENTS.md` `Test picker and full run` note in S1.7 |
| intent | minor | `others` sharing in `browser-workers.js` only runs on no-`flock` fallback; note why it stays | upheld | Added explicit comment/note in S2.3 |
| mechanics | blocking | S3/S4 reset auth mismatch (`Authorization: Bearer` vs `x-graph-token`), and disabled route must return 404 before generic API auth and hub init | upheld | Updated S3.3 & S4.1 to use `x-graph-token` + loopback `Origin` and handle `/wheelchair/api/_test/reset` before lazy hub init and generic auth |
| mechanics | blocking | S3 needs quiescence barrier before wiping `stateDir`, serialize overlapping resets, hold incoming requests during reset, and test in-flight op | upheld | Added `state.resetting` request gate, full in-flight promise tracking/drain in `Hub.close()`, and in-flight reset test in S3 |
| mechanics | blocking | S1 `SIGKILL` releases lock if fd 9 is closed in children, letting queued run overlap orphaned suites | upheld | Changed S1.4 so child processes inherit fd 9 (kernel holds lock until orphans exit); updated S1.6 `SIGKILL` test to verify no lingering holder children |
| mechanics | blocking | `full-run.test.js` fixture `node` shim conflicts with `node-concurrency.js` lookup | upheld | Updated S1.6 & S2.2: `full-run.sh` skips lookup when valid `WHEELCHAIR_NODE_CONCURRENCY` is set, fixture copies `node-concurrency.js` and routes it to real `node`, and asserts cap reaches suites |
| mechanics | major | S3 `--allow-test-reset` accepts default/service paths | upheld | Added startup refusal in S3.3 when `--service` is set or `--state-dir`/`--cache-root` are omitted or point to default user dirs; covered in `server-reset.test.js` |
| mechanics | major | S3 ordinary shutdown doesn't coordinate with lazy `Hub.init()` or active requests | upheld | Updated S3.2/S3.3: `server.close()` stops new requests first, callback drains `resetting`/`appInit`/`app.close()`, and `Hub.init()` checks `this.closed` before installing timers |
| mechanics | major | S1 lock tests fail on machines without `flock` | upheld | Updated S1.6 to gate `flock` serialization tests on `flock` availability and add an unconditional no-`flock` fallback test |
| mechanics | major | S1 checks cleanliness/HEAD only before queue wait | upheld | Added S1.5 post-wait re-check of tracked cleanliness and `HEAD === $requested_commit` (exit 2 on drift) + test in S1.6 |
| mechanics | minor | S3 cleanup list mistyped `settingsRevs`, `nameQueue`, `projectLeadChange`, and lazy fields | upheld | Fixed exact types in S3.2 (`settingsRevs = {}`, await promise chains, `?.clear()` only on Map/Set) |
| mechanics | minor | S4 leaves `startWorld` `leads` map behind and resets `uploadsDir` to `null` instead of constructor baseline | upheld | Fixed S4.2 & S4.4 to preserve `initialUploadsDir` and clear `leads` on reset |
| mechanics | minor | S2 validation didn't exercise `machine/test/run.sh` or `viewer` `npm test` directly | upheld | Updated `machine/test/run.sh` to accept optional file args and added targeted validation for both entry points in S2 |
| mechanics | minor | No before/after measurement for CPU headroom and browser speedup | upheld | Addressed by S6 alongside intent finding 1 |

### Round 2 — 2026-11-28

**Lanes:** *(pending)*

**Changed since Round 1:**
- S1: kept fd 9 inherited by child processes (`SIGKILL` safety); added post-wait HEAD and tracked-cleanliness re-check; updated `full-run.test.js` fixture to copy `node-concurrency.js` and route it through real Node; gated `flock` tests on availability and added no-`flock` fallback + cap-propagation tests; added `AGENTS.md` queue note.
- S2: `full-run.sh` honours valid `WHEELCHAIR_NODE_CONCURRENCY` directly; `machine/test/run.sh` accepts optional test-file args for targeted validation; added targeted `machine/test/run.sh` and `npm --prefix viewer test` validation commands; documented `others` fallback in `browser-workers.js`.
- S3: fixed reset auth to `x-graph-token` + loopback `Origin`; handle `/wheelchair/api/_test/reset` before lazy hub init and generic auth; added `--allow-test-reset` refusal on `--service` or default/omitted `--state-dir`/`--cache-root`; added `state.resetting` request gate and full in-flight quiescence barrier in `Hub.close()` + `Hub.init()` `this.closed` guard; coordinated ordinary `server.close()` shutdown; fixed exact field types; added `<cacheRoot>/graphs` cleanup and in-flight reset test.
- S4: fixed `helpers/server.js` reset header to `x-graph-token` and restored default `canonical.json`; preserved `app-machine.js` `initialUploadsDir`; cleared `startWorld` `leads` lookup map on reset.
- S5: updated validation commands to run Chromium with `--repeat-each=2` to exercise reset isolation.
- S6: added before-and-after measurement (`COMPLETION.md`: browser time, CPU headroom, concurrent-run queuing).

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
- 2026-11-28: Triaged Round 1 (17 findings, all upheld) and revised Spec for Round 2.
