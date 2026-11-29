---
slug: faster-local-tests
status: done   # planning | ready-for-review | approved | implementing | verifying | done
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
| D8 | On `--allow-test-reset`, switch the server's active state directory to a fresh pre-seeded child directory under `--state-dir` instead of recursively deleting `--state-dir` in place | Eliminates recursive deletion risk, prevents an in-flight handler or background poll on the old `Hub` from polluting the new `Hub`, and ensures `machines.json`/`modelsCache` exist before request admission reopens | review-round-2 |

## Spec

```mermaid
flowchart TD
  Start["full-run.sh invoked"] --> Dirty1{"Tracked edits?"}
  Dirty1 -->|yes| FailDirty["Exit 2 (fail fast)"]
  Dirty1 -->|no| Trap["Install TERM/HUP/INT trap"]
  Trap --> Lock["Acquire flock on WHEELCHAIR_FULL_RUN_LOCK"]
  Lock -->|busy| Wait["Print holder PID/commit; sleep 0.5 & wait"]
  Wait --> Lock
  Lock -->|acquired| Dirty2{"Tracked edits while waiting?"}
  Dirty2 -->|yes| FailDirty2["Exit 2 (no summary)"]
  Dirty2 -->|no| Record["Record HEAD & write holder PID/commit"]
  Record --> Browser["viewer-browser (CAP=6 workers, fd 9 closed)"]
  Record --> NodeSuites["viewer-node, machine, test-support (--test-concurrency=5, fd 9 closed)"]
  Browser --> SpecBoot["Spec beforeAll: startServer --allow-test-reset + fake machine"]
  SpecBoot --> Reset["beforeEach: pre-seed run-N -> POST /api/_test/reset -> machine.reset()"]
  Reset --> Test["Run test on fresh isolated Hub"]
  Browser --> Join["Write summary.txt & release lock"]
  NodeSuites --> Join
```

### S1. Full-run admission queue (`test-support/full-run.sh`, `test-support/test/full-run.test.js`, `AGENTS.md`)

1. **Lock file & override:** `test-support/full-run.sh` uses `lock_file="${WHEELCHAIR_FULL_RUN_LOCK:-/tmp/wheelchair-full-run.lock}"`.
2. **Fail fast on dirty tree before waiting:** Check `git status --porcelain --untracked-files=no` (exit 2 if dirty) before acquiring the lock so a dirty run does not wait in the queue.
3. **Trap before waiting:** Install the `TERM`/`HUP`/`INT` trap (`trap stop_run TERM HUP INT`, clearing `trap - TERM HUP INT` inside `stop_run`) **before** acquiring the lock and remove any stale `$log_dir/summary.txt` before waiting.
4. **OS-backed exclusive queue (Linux `flock`):** When `command -v flock >/dev/null 2>&1` succeeds:
   - Create the parent directory of `$lock_file` (`mkdir -p "$(dirname "$lock_file")"`).
   - Open fd 9 in the parent shell using append/read-write (`exec 9>>"$lock_file"`) so opening does not truncate the current holder's info.
   - Try `flock -n 9`. If already held, read the current holder line from `$lock_file` (if non-empty) and print `full-run: waiting for another full run to finish (<holder>)` (or without parens if empty) to stderr, then loop:
     ```bash
     while ! flock -n 9; do
       sleep 0.5 &
       current_pid=$!
       wait "$current_pid"
       current_pid=
     done
     ```
   - Using background `sleep 0.5 & wait` lets `stop_run` fire immediately on `SIGTERM`/`SIGHUP`/`SIGINT` while waiting in the queue and exit 1 without starting suites or writing `summary.txt`.
   - **Close fd 9 (`9>&-`) in child processes** (`viewer-browser` subshell and `run_suite`'s backgrounded child): normal exit waits for every child, and `SIGTERM`/`SIGHUP`/`SIGINT` runs `stop_run` to reap both process groups before exiting. Closing fd 9 in children guarantees a leaked or detached test child can never wedge the machine-wide queue forever. (Raw `SIGKILL` of `full-run.sh` releases the lock immediately; any orphaned children from raw `SIGKILL` are an Accepted Risk.)
   - If `flock` is not installed (e.g., stock macOS), skip locking and run directly.
5. **Post-wait cleanliness check and commit capture:** Immediately after acquiring the lock:
   - Re-check `git status --porcelain --untracked-files=no` and exit 2 if tracked edits appeared while waiting (without running suites or writing `summary.txt`).
   - Record `commit=$(git rev-parse HEAD)` **after** acquiring the lock (so a `PLAN.md`-only commit made while queued does not abort the run, and `summary.txt` accurately names the commit tested), and write `pid=$$ commit=$commit` into `$lock_file` (truncate + write via `printf 'pid=%s commit=%s\n' "$$" "$commit" > "$lock_file"`).
6. **Prevent self-deadlock & test coverage (`test-support/test/full-run.test.js`):**
   - In `fixture()`, copy both `test-support/full-run.sh` and `test-support/node-concurrency.js` into the fixture repo's `test-support/`, set `WHEELCHAIR_FULL_RUN_LOCK` to a per-fixture temp lock path (`path.join(dir, 'full-run.lock')`), clear `WHEELCHAIR_NODE_CONCURRENCY` from the fixture's default `env` (so running `full-run.test.js` inside `full-run.sh` still exercises the `node-concurrency.js` lookup path), and teach the fixture's `node` shim to execute real `process.execPath` when invoked on `*/node-concurrency.js` (without recording a suite call).
   - When `flock` is available on `PATH` (skip with `t.skip` when absent), test:
     1. Two `full-run.sh` runs sharing the same `WHEELCHAIR_FULL_RUN_LOCK` execute serially; the second prints `full-run: waiting for another full run to finish` including the first run's PID to stderr and does not start its suites until the first completes.
     2. Sending `SIGTERM` to a queued `full-run.sh` exits non-zero promptly without running suites or writing `summary.txt`.
     3. Sending `SIGINT` to an active holder stops both suite process groups before the queued waiter starts.
     4. Killing the lock holder (`SIGKILL` to the holder PID, spawned in its own process group so the test cleans up any stub children afterward) releases the lock and allows the queued `full-run.sh` to proceed and pass.
     5. Making a tracked edit while a second `full-run.sh` is waiting in the queue causes it to exit 2 after acquiring the lock without running suites or writing `summary.txt`.
   - Unconditionally test the no-`flock` fallback by running `full-run.sh` with a `PATH` that excludes `flock`, verifying it still runs suites and writes `summary.txt`.
   - Assert that the chosen `--test-concurrency=<N>` flag reaches `viewer-node` and `test-support` and `WHEELCHAIR_NODE_CONCURRENCY=<N>` reaches `machine`.
7. **Router update (`AGENTS.md`):** Under `Test picker and full run` in root `AGENTS.md`, note that `full-run.sh` queues behind any already-running `full-run.sh` on the same machine (printing the holder PID/commit to stderr while waiting, so a background run may wait before writing `summary.txt`; killing a stuck holder PID frees the queue).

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
   - Add unit tests in `test-support/test/node-concurrency.test.js` covering CPU counts (`1, 2, 4, 8, 12, 16, 24, 32`), valid/invalid `WHEELCHAIR_NODE_CONCURRENCY` overrides, and verifying `viewer/package.json`'s `scripts.test` uses `--test-concurrency` with the unquoted `test/*.test.js` glob.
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
node --test --test-concurrency=$(node test-support/node-concurrency.js) viewer/test/server-reset.test.js
```

---

### S3. Test-only server reset and `Hub.close()` (`viewer/server.js`, `viewer/app/hub.js`, `viewer/app/handoff-ops.js`, `viewer/app/remote-plan.js`, `viewer/app/documents.js`, `viewer/app/auto-merge.js`, `viewer/app/asides.js`)

1. **Per-hub isolation of module-level state & sweep timer:**
   - `viewer/app/handoff-ops.js`: in `startSweep(hub)`, store the interval handle on `hub.handoffSweepTimer` (still `.unref()`ed), guard the callback with `if (hub.closed) return;`, and track the active sweep promise on `hub.handoffSweepPromise`.
   - `viewer/app/documents.js`: expose `clearCache()` (called by `Hub.close()`) so no stale document cache survives a reset.
   - `viewer/app/auto-merge.js`: key `runs` per `hub` using a `WeakMap` (or expose `drain(hub)` / `reset(hub)`), so a fresh `Hub` never sees an old hub's `runs`.
   - `viewer/app/asides.js`: key `pumps` and `cancelSweeps` per `hub` using a `WeakMap` (or expose `drain(hub)` / `reset(hub)`), so a fresh `Hub` never shares aside pump state with a closed hub.
   - `viewer/app/remote-plan.js`: register any launched remote-plan discovery promise on `hub.remotePlanPromises` (removing it in `finally`).
2. **Add `async close()` to `Hub` (`viewer/app/hub.js`):**
   - Guard `Hub.init()` before installing timers (and before launching unawaited `mergePolling`) and guard every timer callback with `if (this.closed) return;`.
   - Track active background promises launched by `Hub` (`this.pollPromise`, `this.usagePollPromise`, `this.mergePollPromise`, `this.asidePromise`, `this.transcriptPromise`, `this.waitPromise`, `this.queueRetryPromise`, `this.handoffSweepPromise`, `this.remotePlanPromises = new Set()`).
   - `async close()` on `Hub`:
     1. Set `this.closed = true` immediately so no new timer work starts.
     2. Clear all 8 timers (`asideTimer`, `pollTimer`, `queueRetryTimer`, `waitTimer`, `transcriptTimer`, `usageTimer`, `usageStartTimer`, `handoffSweepTimer`) via `clearInterval`/`clearTimeout` and null each field.
     3. Await `Promise.allSettled` on active promises (`this.nameQueue`, `this.projectLeadChange`, `this.pollPromise`, `this.usagePollPromise`, `this.mergePollPromise`, `this.asidePromise`, `this.transcriptPromise`, `this.waitPromise`, `this.queueRetryPromise`, `this.handoffSweepPromise`, `...this.remotePlanPromises`, `...this.state.writes.values()`, `...this.threadLocks.values()`) so in-flight work finishes cleanly.
     4. Call `documents.clearCache()` and reset any per-hub module state.
3. **Add `--allow-test-reset` flag, canonical root guard, request gate, fresh-dir swap, and clean shutdown to `viewer/server.js`:**
   - In `configFromArgs(argv)`, parse `--allow-test-reset` into `config.allowTestReset = true` (default `false`).
   - **Canonical, non-overlapping fixture storage guard:** When `config.allowTestReset` is `true`, refuse to start (throw / exit non-zero with a clear error) if:
     - `config.service` (`--service`) is `true`, OR
     - `--state-dir` or `--cache-root` was not explicitly passed, OR
     - After resolving canonical paths (`fs.realpathSync` on each directory after creation/check, and on `DEFAULT_CACHE_ROOT` / `path.join(os.homedir(), '.local', 'state', 'wheelchair')` when they exist, else `path.resolve`), either root equals or is an ancestor/descendant of the default user state dir or default user cache root, OR `--state-dir` and `--cache-root` overlap (one is equal to or inside the other).
   - **Track active handlers & coordinated shutdown:** Maintain `state.inFlight = new Set()` (each admitted non-reset request adds its handler promise to `state.inFlight` and deletes it in `finally`) and `state.resetting = null`.
     - In `viewer/server.js` `close()`, set `state.closing = true` and call `server.close(...)` FIRST to stop admitting new requests. Inside the `server.close` callback (once active HTTP requests finish), await `state.resetting?.catch(() => {})`, await `Promise.allSettled([...state.inFlight])`, await `state.appInit?.catch(() => {})`, await `state.app?.close().catch(() => {})`, and then `removeOwnServerRecord(config, lock.start_id)`.
   - **Reset route (`POST /wheelchair/api/_test/reset`) — fresh state-dir swap (no recursive delete):**
     - Track `state.activeStateDir = config.stateDir` and pass `state.activeStateDir` (instead of `config.stateDir`) when lazily creating `new Hub({ stateDir: state.activeStateDir, ... })`.
     - Handle `POST /wheelchair/api/_test/reset` **before** lazy-creating `state.app` and before generic API auth:
       - When `!config.allowTestReset`, immediately respond `404` (`{ error: 'not-found', detail: 'Not found.' }`) without initializing `state.app`.
       - When `config.allowTestReset` is `true`:
         1. Enforce `requirePutAuth(request, state)` (checks `x-graph-token` header or remember cookie AND loopback/served `Origin`).
         2. Parse optional JSON body `{ stateDir }`. If `stateDir` is provided, verify via `fs.realpathSync` that it is an existing directory strictly inside canonical `config.stateDir` (otherwise return `400`). If omitted, create a new empty subdirectory `run-<N>` inside `config.stateDir`.
         3. Serialize overlapping resets: while `state.resetting` is non-null, await `state.resetting.catch(() => {})`.
         4. Set `state.resetting` to a new promise (cleared in `finally`) and inside it:
            - Await `Promise.allSettled([...state.inFlight])` so all already-admitted handlers finish before closing the old hub.
            - If `state.appInit` exists, await `state.appInit.catch(() => {})`.
            - If `state.app` exists, call `await state.app.close()`.
            - Set `state.app = null; state.appInit = null; state.activeStateDir = nextStateDir`.
            - Clear `state.watched.clear()`, set `state.lastRegistryPrune = 0`, remove `<cacheRoot>/.registered` and `<cacheRoot>/.plans` if present (preserving `.token`, `.server`, `.serving`), and if `state.ownRegistration` is set, re-register `config.open` via `registerPath(config, config.open, true, ...)` so startup registration is restored.
         5. Respond `200` with JSON `{ "ok": true, "stateDir": nextStateDir }`.
     - On every other request (non-reset routes), if `state.resetting` is active, await `state.resetting.catch(() => {})` before routing.
4. **Unit tests (`viewer/test/server-reset.test.js`):**
   - Without `--allow-test-reset`, `POST /wheelchair/api/_test/reset` returns `404` (even without auth) and does not initialize a hub.
   - Refusal tests (run with a temporary `HOME` so Collin's real dirs are never touched): starting `viewer/server.js --allow-test-reset` with `--service`, without `--state-dir`, with default state dir or its ancestor/symlink, without `--cache-root` / default cache root, or with overlapping `--state-dir` and `--cache-root` exits non-zero with a clear refusal message.
   - With `--allow-test-reset` on isolated temp dirs, unauthenticated or bad-Origin `POST /wheelchair/api/_test/reset` is rejected (`401`/`403`), and a `{ stateDir }` outside `config.stateDir` returns `400`.
   - With `--allow-test-reset` and `x-graph-token` + loopback `Origin`, creating threads/settings/cards, calling reset, and querying `/wheelchair/api/threads` and `/wheelchair/api/settings` returns a clean empty state, and subsequent mutations work normally.
   - In-flight handler quiescence test: start a thread creation waiting on a delayed fake machine project check, call reset concurrently, and verify reset waits for the admitted handler to settle and the new state dir contains zero leftover threads.
   - Graceful shutdown test: send `SIGTERM` while an API request is in flight, verify the server exits naturally with code 0 (without `SIGKILL`) and removes `<cacheRoot>/.server`.

**Validation:**
```bash
node --test viewer/test/server-reset.test.js
```

---

### S4. Reusable test helpers (`viewer/test/helpers/server.js`, `viewer/test/helpers/app-machine.js`, `viewer/test/helpers/app.js`, `viewer/test/helpers/app-threads-world.js`)

1. **`viewer/test/helpers/server.js`:**
   - Accept optional `allowReset = false` in `startServer(options)`. When `true`, append `'--allow-test-reset'` to the spawned `viewer/server.js` arguments.
   - Record whether `graphPath` existed at startup (and its initial contents if it existed).
   - Add `async reset(options = {})` to the returned server handle: sends `POST http://127.0.0.1:${port}/wheelchair/api/_test/reset` with headers `'x-graph-token': token`, `'origin': 'http://127.0.0.1:' + port`, and optional JSON `{ stateDir: options.stateDir }`, throwing with status/body if `!res.ok`. Restores `graphPath` to its startup presence or absence (removing it if it did not exist at startup, or restoring its initial contents if it did). Returns the active `stateDir` from the response.
2. **`viewer/test/helpers/app-machine.js`:**
   - Capture constructor defaults (including `initialUploadsDir = options.uploadsDir ?? null`) and add `reset()` to the handle returned by `startMachine()`: restores every closure binding (`sessions`, `calls`, `status`, `handoffReplies`, `planReplies`, `projectToolsReplies`, `sharedKeysReplies`, `keptUploads`, `usageReply`, `refreshDelay`, `uploadsDir` -> `initialUploadsDir`, `preflightOk`, `startOk`, `stopOk`, `dropNextStart`, `submitOk`, `archiveKept`, `uploadsRemoved`, `resetUpload`, `uploads`, `sessionsAvailable`, `projects`, `projectsAvailable`, `preview`) to its initial state.
3. **`viewer/test/helpers/app.js`:**
   - Pass `allowReset: Boolean(options.allowReset)` through `setup(options)` to `startServer()`.
   - Add `async reset()` to the returned context:
     1. Creates a fresh child directory `run-<N>` inside the base `state` dir (`ctx.baseState`) and pre-seeds `machines.json` (`{ hub: { name: 'hub', address: '127.0.0.1', port: machine.port, secret: machine.secret } }`) in `run-<N>`, overwrites `ctx.modelsCache` (`WHEELCHAIR_MODELS_CACHE`, at its fixed `setup()` path) with `{ models: [] }`, and unlinks `ctx.models` (`WHEELCHAIR_MODELS`, at its fixed `setup()` path) if present—all **before** calling `server.reset()`.
     2. Calls `await server.reset({ stateDir: nextStateDir })` so the old hub drains and the server swaps atomically onto the already-seeded `run-<N>` directory, and updates `ctx.state = nextStateDir`.
     3. Calls `machine.reset()` **after** `await server.reset(...)` so any in-flight call from the draining old hub has already settled before the fake machine is cleared.
4. **`viewer/test/helpers/app-threads-world.js`:**
   - Forward `options` (including `allowReset`) to `setup(options)` and expose `async reset()` on the returned world context: clears the local `leads` lookup map (`for (const k of Object.keys(leads)) delete leads[k]`) and awaits `appReset()`.
   - Add unit tests in `viewer/test/helpers-reset.test.js`:
     1. Run 3 consecutive mutate-and-reset cycles on **one live server PID** (create thread -> post card -> mutate settings -> mutate fake machine -> `ctx.reset()` -> assert empty threads/default settings/cleared `leads`/re-seeded `machines.json`/reset fake machine).
     2. Queue a request across a `ctx.reset()` boundary and verify the hub sees the seeded fake machine (never overwrites `machines.json` with defaults).
     3. Verify graph baseline restoration: after writing to `graphPath` and calling `server.reset()`, `graphPath` returns to its initial presence/absence and startup registration still allows graph writes without 403.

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
  - Specs that set `ctx.machine.uploadsDir = path.join(ctx.state, 'uploads')` (`app-chat-stability`, `app-diagrams-uploads`, `app-file-preview`, `app-mockups`, `app-screenshot-view`, and `app-spot-comment`'s test) set `ctx.machine.uploadsDir = path.join(ctx.state, 'uploads')` *after* `await ctx.reset()` (since `ctx.state` moves to the new `run-<N>` directory on each reset).
  - Specs that prepend a fake `bin/gh` directory onto `process.env.PATH` (`app-check-card.spec.js`, `app-threads.spec.js`, `app-verification-options.spec.js`) create `bin` once in `beforeAll`, prepend `PATH` around `startWorld({ allowReset: true })`, restore `PATH` immediately after `startWorld`, and remove `bin` in `afterAll`. `app-check-card.spec.js` continues writing `bin/head` per test inside `postDone`.
  - Standalone `test()` blocks in `app-assistant-phone.spec.js`, `app-assistant-popup.spec.js`, or `app-merged.spec.js` that currently spin up their own `startWorld()` move into the shared `beforeAll`/`beforeEach(reset)` scope unless they pass custom `env` options.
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

### S6. Before-and-after measurement (`docs/plans/faster-local-tests/COMPLETION.md`)

Verify the outcomes promised in `IDEA.md` on Collin's 16-core machine and record paired numbers in `docs/plans/faster-local-tests/COMPLETION.md`:
1. **Paired browser & full-run wall time:** Run Batch A (14 converted specs) on a clean checkout of `origin/main` vs on this branch at the same worker count, recording both wall times; plus record both `viewer-browser` seconds and total `full-run.sh` end-to-end wall time (from `summary.txt`) vs the pre-change baseline (~400–422 s total/browser in `docs/plans/sharper-test-picks/COMPLETION.md` and `docs/plans/load-flaky-tests/COMPLETION.md`).
2. **Paired CPU headroom:** Sample CPU utilization (via `/proc/stat` or `vmstat 5`) during this branch's `full-run.sh` (and compare against a short baseline sample of `origin/main`'s `full-run.sh` or its recorded saturation). Target: average CPU ≤ 75% on 16 cores. If average CPU exceeds 75%, lower `browser-workers.js` `CAP` from 6 to 5 (or `node-concurrency.js` cap to 4) and re-measure before finishing.
3. **Real concurrent runs:** Run two real `full-run.sh` invocations sharing the lock (or one queued behind the other while a targeted Node/browser check runs alongside) and record queue wait, time to finish the last run, and pass/fail in `COMPLETION.md`.

---

### Non-goals

- Moving tests to GitHub Actions or any remote CI.
- Removing test cases, assertions, or `firefox-specs.js` entries.
- Rewriting `install/test/run.sh` or `machine/test/*.test.js` internals.
- Changing `test-support/pick-tests.js` command output strings.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| Raw `SIGKILL` of `full-run.sh` bypasses `stop_run`, so its orphaned child suites may continue running briefly while the next queued run starts | Rare path: normal cancellation in wheelchair sends `SIGTERM`/`SIGHUP`/`SIGINT`, which reaps both process groups before exiting. Closing fd 9 in children prevents leaked/detached test children from wedging the machine-wide queue forever | review-round-2 |
| Manually exporting an absurdly huge integer in `WHEELCHAIR_NODE_CONCURRENCY` (outside Node's `--test-concurrency` range) can throw `ERR_OUT_OF_RANGE` | Rare path: requires a user to hand-export an out-of-range integer override | review-round-2 |
| `POST /wheelchair/api/_test/reset` does not reject reuse of an earlier `run-<N>` directory path if a caller explicitly passes one | Rare path: `setup().reset()` monotonically increments `run-<N>` and never passes a previously used directory | review-round-3 |
| `helpers/server.js` restores `graphPath` immediately after `POST /wheelchair/api/_test/reset` returns rather than inside the server's `state.resetting` gate | Rare path: Playwright specs invoke `srv.reset()` sequentially in `beforeEach` before the next test starts; no graph request from the next test races `beforeEach` | review-round-3 |
| `Hub.close()` does not await `project-lead.js` `machineSeen` `setImmediate` stop retries | Rare path: requires a `stop_pending` project-lead thread whose machine checks in inside the exact sub-second window before `beforeEach` resets the server | lead-check |
| Wait-timer `Promise.all` in `hub.js` can settle early if one wait-timer job rejects while a sibling is still running | Rare path: requires a wait-timer job rejection to coincide with a simultaneous `Hub.close()` call | lead-check |
| `new URL(request.url, ...)` in `viewer/server.js` runs outside the outer `try/catch` | Rare path: requires a malformed HTTP request URL that browsers and wheelchair clients never emit | lead-check |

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
| intent | major | S5 single-pass validation wouldn't catch order/repeat reset flakiness | upheld | Updated S5 validation (later refined in Round 2 to deterministic multi-cycle same-server test in S4) |
| intent | minor | S3 reset keeps `<cacheRoot>/graphs/` files | upheld | Added graph baseline restoration in S3/S4 |
| intent | minor | Queue wait not documented in root `AGENTS.md` | upheld | Added `AGENTS.md` `Test picker and full run` note in S1.7 |
| intent | minor | `others` sharing in `browser-workers.js` only runs on no-`flock` fallback; note why it stays | upheld | Added explicit comment/note in S2.3 |
| mechanics | blocking | S3/S4 reset auth mismatch (`Authorization: Bearer` vs `x-graph-token`), and disabled route must return 404 before generic API auth and hub init | upheld | Updated S3.3 & S4.1 to use `x-graph-token` + loopback `Origin` and handle `/wheelchair/api/_test/reset` before lazy hub init and generic auth |
| mechanics | blocking | S3 needs quiescence barrier before wiping `stateDir`, serialize overlapping resets, hold incoming requests during reset, and test in-flight op | upheld | Added `state.resetting` request gate, `Hub.close()`, and in-flight reset test in S3 (simplified to fresh `run-<N>` dir swap in Round 2) |
| mechanics | blocking | S1 `SIGKILL` releases lock if fd 9 is closed in children, letting queued run overlap orphaned suites | upheld | Revisited in Round 2 (closed fd 9 in children and recorded raw-`SIGKILL` orphan overlap as Accepted Risk) |
| mechanics | blocking | `full-run.test.js` fixture `node` shim conflicts with `node-concurrency.js` lookup | upheld | Updated S1.6 & S2.2: `full-run.sh` skips lookup when valid `WHEELCHAIR_NODE_CONCURRENCY` is set, fixture copies `node-concurrency.js` and routes it to real `node`, and asserts cap reaches suites |
| mechanics | major | S3 `--allow-test-reset` accepts default/service paths | upheld | Added canonical non-overlapping storage guard in S3.3 and temp-`HOME` refusal tests |
| mechanics | major | S3 ordinary shutdown doesn't coordinate with lazy `Hub.init()` or active requests | upheld | Updated S3.2/S3.3: `server.close()` stops new requests first, callback drains `resetting`/`inFlight`/`appInit`/`app.close()`, and `Hub.init()` checks `this.closed` |
| mechanics | major | S1 lock tests fail on machines without `flock` | upheld | Updated S1.6 to gate `flock` tests on availability and add an unconditional no-`flock` fallback test |
| mechanics | major | S1 checks cleanliness/HEAD only before queue wait | upheld | Added post-wait dirty check (and in Round 2, capture `commit` after lock instead of refusing HEAD move) |
| mechanics | minor | S3 cleanup list mistyped `settingsRevs`, `nameQueue`, `projectLeadChange`, and lazy fields | upheld | Fixed exact types in S3.2 |
| mechanics | minor | S4 leaves `startWorld` `leads` map behind and resets `uploadsDir` to `null` instead of constructor baseline | upheld | Fixed S4.2 & S4.4 to preserve `initialUploadsDir` and clear `leads` on reset |
| mechanics | minor | S2 validation didn't exercise `machine/test/run.sh` or `viewer` `npm test` directly | upheld | Updated `machine/test/run.sh` to accept optional file args and added targeted validation in S2 |
| mechanics | minor | No before/after measurement for CPU headroom and browser speedup | upheld | Addressed by S6 alongside intent finding 1 |

### Round 2 — 2026-11-28

**Lanes:** `claude / claude-opus-5-5` (intent); `gpt / gpt-6.2-sol` (mechanics); cross-family: yes.

**Changed since Round 1:** S1–S6 revisions from Round 1.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Post-wait HEAD re-check (S1.5) clashes with `PLAN.md`-only Accepted Risks commits made while queued | upheld | Removed post-wait HEAD refusal in S1.5; keep post-wait dirty check and record `commit=$(git rev-parse HEAD)` after acquiring the lock |
| intent | major | Keeping fd 9 open in children lets any leaked test child wedge the machine-wide queue forever with no holder info | upheld | Closed fd 9 (`9>&-`) in children, write `pid=$$ commit=$commit` into lockfile, print holder info in waiting line, and note in `AGENTS.md` (S1.4, S1.5, S1.7) |
| intent | minor | `npm --prefix viewer test -- test/server-reset.test.js` runs whole `test/*.test.js` glob | upheld | Replaced with targeted `node --test --test-concurrency=... viewer/test/server-reset.test.js` and `package.json` script assertion in `node-concurrency.test.js` (S2) |
| intent | minor | S6.2 CPU headroom has no target threshold or fallback | upheld | Added ≤ 75% average CPU target on 16 cores and fallback to lower `CAP`/Node cap in S6.2 |
| mechanics | blocking | S3 gates new requests but doesn't join already-admitted handlers before wiping `stateDir` | upheld | Added `state.inFlight` handler drain AND switched S3/S4 to fresh `run-<N>` state-dir swap instead of in-place wipe (D8, S3.3, S4.3); added delayed project-check test |
| mechanics | blocking | S3 drain misses `mergePolling` and `remote-plan` discovery | upheld | Tracked `mergePollPromise` and `remotePlanPromises` in `Hub.close()`, keyed module caches per `hub` (`WeakMap` / clear), and fresh `run-<N>` dir isolates old hub completely (S3.1, S3.2) |
| mechanics | blocking | S3 `path.resolve` storage guard allows symlinks, ancestors, and overlapping state/cache roots | upheld | Eliminated recursive delete in `server.js`, upgraded guard to canonical `fs.realpathSync` non-overlapping root check, and run refusal tests with temp `HOME` (S3.3, S3.4) |
| mechanics | blocking | S1.6 `SIGKILL` test cannot kill runner + both suite jobs through one PGID | upheld | Updated S1.6 test 3 to match closing fd 9 in children (kill holder PID, verify waiter proceeds, clean up stub children) |
| mechanics | major | S1 overstates fd 9 inheritance (Node/Playwright don't pass fd 9 to grandchildren) | upheld | Cut fd-inheritance claim, closed fd 9 in children (S1.4), and recorded raw-`SIGKILL` orphan overlap in Accepted Risks |
| mechanics | major | S4 reopens admission before `setup().reset()` re-seeds `machines.json` and `modelsCache` | upheld | `setup().reset()` now pre-seeds `run-<N>` BEFORE calling `server.reset({ stateDir })` so admission reopens onto an already-seeded dir (S4.3); added boundary test (S4.4) |
| mechanics | major | S4 restores incomplete graph baseline (`canonical.json` presence/absence and startup registration) | upheld | S3.3 re-registers `state.ownRegistration` on reset; S4.1 restores `graphPath` presence/absence; added test in S4.4 |
| mechanics | major | S6 needs paired measurements and real concurrent full runs | upheld | Updated S6 to require paired baseline vs branch Batch A timing, CPU sampling, and real concurrent `full-run.sh` runs |
| mechanics | minor | `npm --prefix viewer test -- test/server-reset.test.js` runs whole glob | upheld | Fixed alongside intent finding 3 (S2) |
| mechanics | minor | S3 doesn't verify natural graceful `SIGTERM` shutdown with work in flight | upheld | Added natural exit + `.server` lock removal test in S3.4 |
| mechanics | minor | Playwright `--repeat-each=2` uses separate worker groups (fresh servers) | upheld | Removed `--repeat-each=2` from S5; added deterministic 3-cycle mutate-and-reset test on one live server PID in S4.4 |
| mechanics | minor | Rare path: oversized `WHEELCHAIR_NODE_CONCURRENCY` throws `ERR_OUT_OF_RANGE` | accepted-risk | Recorded in Accepted Risks (rare path per `realism.md`) |

### Round 3 — 2026-11-28

**Lanes:** `gpt / gpt-6.2-sol` (intent); `gemini / gemini-4-neon` (mechanics); cross-family: yes.

**Changed since Round 2:** S1 fd 9 close + lockfile holder info + post-wait dirty check; S2 targeted validation; S3/S4 D8 fresh pre-seeded `run-<N>` dir swap + `state.inFlight` drain + canonical storage guard; S5 drop `--repeat-each=2`; S6 paired measurements & CPU threshold.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | blocking | S4 clears fake machine before S3 drains old hub | downgraded (minor) | Normal Playwright tests await their own calls before `beforeEach`; moved `machine.reset()` to run *after* `await server.reset()` in S4.3 anyway |
| intent | blocking | Reset endpoint accepts an already-used child directory | accepted-risk | Rare path per `realism.md`: `setup().reset()` monotonically increments `run-<N>` and never passes a previously used directory |
| intent | major | S4 restores `graphPath` after reset response rather than while admission is closed | accepted-risk | Rare path per `realism.md`: specs call `srv.reset()` sequentially in `beforeEach` before the next test starts |
| intent | major | S1 traps `TERM` and `HUP` but not `INT` (Ctrl-C) | downgraded (minor) | Existing `full-run.sh` traps `TERM HUP` and missing `INT` does not lose user work or block workers; added `INT` to `trap stop_run TERM HUP INT` and S1.6 test 3 anyway |
| intent | minor | S6 should also record paired end-to-end `full-run.sh` wall time | upheld | Added total `full-run.sh` wall time and last-run concurrent completion time to S6.1 & S6.3 |
| mechanics | minor | S4.3 leftover wording contradiction on `modelsCache` location and omitted unlinking `ctx.models` | upheld | Fixed S4.3 wording to overwrite `ctx.modelsCache` and unlink `ctx.models` at their fixed `setup()` paths before `server.reset()` |
| mechanics | minor | `viewer/app/remote-plan.js` omitted from S3 heading file list | upheld | Added `viewer/app/remote-plan.js` to S3 heading |
| mechanics | minor | S1.6 doesn't clear `WHEELCHAIR_NODE_CONCURRENCY` in `fixture()` env | upheld | Updated S1.6 to clear `WHEELCHAIR_NODE_CONCURRENCY` in `fixture()` default env |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | S1+S2: full-run flock queue, node-concurrency helper, CPU caps, routers | `test-support/full-run.sh`, `test-support/node-concurrency.js`, `test-support/browser-workers.js`, `test-support/test/{full-run,node-concurrency,browser-workers}.test.js`, `machine/test/run.sh`, `viewer/package.json`, `viewer/playwright.config.js`, `viewer/AGENTS.md`, `AGENTS.md` | standard / gpt-6.1-terra | wc-a3ebd12288cd-worker | `node --test test-support/test/full-run.test.js`, `node --test test-support/test/node-concurrency.test.js test-support/test/browser-workers.test.js`, `bash machine/test/run.sh machine/test/name-guard.test.js`, `node --test --test-concurrency=$(node test-support/node-concurrency.js) viewer/test/server.test.js` | done |
| T2 | S3 (tricky): `--allow-test-reset` on `viewer/server.js`, `Hub.close()`, per-hub caches, `server-reset.test.js` | `viewer/server.js`, `viewer/app/{hub,handoff-ops,remote-plan,documents,auto-merge,asides}.js`, `viewer/test/server-reset.test.js` | standard / gpt-6.1-terra | wc-a3ebd12288cd-worker-2 | `node --test viewer/test/server-reset.test.js`, `node --test viewer/test/server.test.js` | done |
| T3 | S4: reusable reset helpers (`server.js`, `app-machine.js`, `app.js`, `app-threads-world.js`) & `helpers-reset.test.js` | `viewer/test/helpers/{server,app-machine,app,app-threads-world}.js`, `viewer/test/helpers-reset.test.js` | standard / gpt-6.1-terra | wc-a3ebd12288cd-worker-3 | `node --test viewer/test/helpers-reset.test.js`, `node --test viewer/test/server-reset.test.js` | done |
| T4 | S5 Batch A: reuse server in 14 pure `startWorld` browser specs | 14 Batch A specs in `viewer/test/*.spec.js` | standard / gpt-6.1-terra | wc-a3ebd12288cd-worker-4 | `npm --prefix viewer run test:browser -- <Batch A 14 specs>` | done |
| T5 | S5 Batch B: reuse server in 13 pure `startWorld` browser specs | 13 Batch B specs in `viewer/test/*.spec.js` | standard / gpt-6.1-terra | wc-a3ebd12288cd-worker-5 | `npm --prefix viewer run test:browser -- <Batch B 13 specs>` | done |
| T6 | S5 Batch C: reuse server in 14 hybrid / `setup` / `startServer` browser specs | 14 Batch C specs in `viewer/test/*.spec.js` | standard / gpt-6.1-terra | wc-a3ebd12288cd-worker-6 | `npm --prefix viewer run test:browser -- <Batch C 14 specs>` | done |

## Log

- 2026-11-28: Created PLAN.md after IDEA.md confirmation and MAP.md completion.
- 2026-11-28: Resolved Watch List W1, W2, W3 and set status to `ready-for-review`.
- 2026-11-28: Triaged Round 1 (17 findings, all upheld) and revised Spec for Round 2.
- 2026-11-28: Triaged Round 2 (15 upheld, 1 rare-path accepted-risk); simplified reset to fresh pre-seeded `run-<N>` dir swap (D8) and closed fd 9 in children; launched Round 3.
- 2026-11-28: Round 3 clean (0 upheld blocking/major; 4 minor upheld & fixed, 2 downgraded to minor & fixed, 2 rare-path accepted-risk). Added Spec Mermaid diagram and set status to `approved`.
- 2026-11-28 — Choice: T2, `viewer/app/hub.js`: suppress overlapping invocations of each timer while its previous work is active so each timer has one tracked shutdown-barrier promise.
- 2026-11-28 — Choice: T2, `viewer/app/auto-merge.js`: preserve no-argument `settled()` for existing tests while allowing per-hub draining via `settled(hub)`.
- 2026-11-28 — T2 accepted (band: self): `--allow-test-reset`, canonical root guard, `state.inFlight` drain, `Hub.close()`, per-hub caches, and `server-reset.test.js` (5/5) + `server.test.js` (50/50) verified and merged.
- 2026-11-28 — T1 accepted (band: scout): full-run `flock` queue, `node-concurrency.js`, browser worker cap 6, router updates, and all 4 validation commands (12/12, 7/7, 2/2, 50/50) verified and merged.
- 2026-11-28 — T3 accepted (band: scout): reusable reset helpers (`server.js`, `app-machine.js`, `app.js`, `app-threads-world.js`) and `helpers-reset.test.js` (3/3) + `server-reset.test.js` (5/5) verified and merged.
- 2026-11-28 — Choice: T5, `viewer/test/helpers/app-threads-world.js`: use existing `ctx.close()` cleanup API in `afterAll` (which stops both server and machine; `ctx.stop()` is not defined on `startWorld`).
- 2026-11-28 — T5 accepted (band: scout): 13 Batch B browser specs converted to shared resettable world (188/188 passed) and merged.
- 2026-11-28 — Choice: T4, `viewer/test/app-doc.spec.js`: share the resettable world at file scope so both viewport groups reuse it.
- 2026-11-28 — Choice: T4, Batch A specs: use `ctx.close()` cleanup method in `afterAll` (stops both server and machine; `ctx.stop()` is not defined on `startWorld`).
- 2026-11-28 — T4 accepted (band: scout): 14 Batch A browser specs converted to shared resettable world (226/226 passed) and merged.
- 2026-11-28 — Choice: T6, `viewer/test/app-threads.spec.js`: moved `working indicator` describe block onto the file-wide `ctx` initialized with `bin/gh` on `PATH` (benign; test does not invoke `gh`).
- 2026-11-28 — Choice: T6, `viewer/test/app-new-thread.spec.js`: kept unguarded `await close(ctx)` in `afterAll`.
- 2026-11-28 — T6 accepted (band: bigger-scout): 14 Batch C browser specs converted to shared resettable servers (416 passed, 4 pre-existing skipped) and merged.
