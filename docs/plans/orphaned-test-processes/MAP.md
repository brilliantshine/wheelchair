# Map: orphaned test processes

Checked against: `43ff7dd6a0daf6193ac13072a083ce24caee880d` (`origin/main`).
Reuses `docs/maps/test-temp-dirs.md` (no diff since `e556cd1e6a54a5677f4a64b2bfb1658e5627e387`) and `docs/maps/full-test-runs.md` (updated to `origin/main`).

## End-to-end flow

Test runs and verifier checks spawn multi-level process trees across four surfaces:

```text
starter (full-run / verifier / manual)
  |
  +-> test-support/full-run.sh (set -m, TERM/HUP/INT trap)
  |     +-> viewer-browser (Playwright)
  |     +-> viewer-node / machine (`node --test --test-concurrency=N`)
  |           +-> test file process -> fixture servers & child scripts
  |
  +-> verifier session (`systemd-run --user --scope` + `tmux`)
        +-> ad-hoc scripts (`$TMPDIR` or `/tmp/wc-verifier-*`)
```

When a parent exits cleanly or receives `TERM`/`HUP`/`INT` (where trapped), tracked or process-group children are torn down. When a test spins, hangs on socket teardown, spawns untracked grandchildren, or is killed via `SIGKILL` / `tmux kill-session`, descendant processes survive reparented to PID 1 / `systemd --user`.

## Live evidence on hearth

Read-only `ps` and `/proc/<pid>/cwd` inspection on hearth observed two ~10-day-old orphan trees reparented to PID `953` (`systemd --user`), with their temp directories already deleted:

- PID `553268` (`node server.js`, 937,620s) -> child `553292` (`node -e setInterval(()=>{},1000)`), cwd `/tmp/wheelchair-test-run-551187-Y0B5ed/tool-cli-icEjNY/.wheelchair/tools/stall (deleted)`. Matches `viewer/test/wc-tool.test.js:79`, which spawns `wc.js` (`tool-cli-` + `stall` server + grandchild) without `trackChild`.
- PID `3206996` (`/usr/bin/node run.js`, 820,054s) -> child `3207003` (`node -e setInterval(()=>{},1000)`), cwd `/tmp/wheelchair-test-run-3206976-XXf1dk/machine-run-cases-uHSbAz/work/.wheelchair/tools/demo (deleted)`. Matches `machine/test/tool-machine-run.test.js:45,112`, which spawns a tool script + grandchild without `trackChild`.

## Reproducible causes vs hypotheses

### Confirmed in source (teardown and spin bugs)

1. **Unbounded `setImmediate` spin in `machine/test/service.test.js`**: lines `1773` and `1923` run `while (!release) await new Promise(resolve => setImmediate(resolve));` with no deadline or failure guard. If the mocked `env.instance.stop` or `env.instance.createWorktree` rejects or never reaches its `new Promise` callback, the loop spins indefinitely at 100%+ CPU.
2. **HTTP keep-alive hangs on `server.close()`**: Node `fetch()` uses keep-alive connections, and `http.Server.close()` waits for open keep-alive sockets before firing `'close'` or resolving:
   - `viewer/server.js:2265`: `SIGTERM`/`SIGINT` `close()` calls `server.close(...)` without `server.closeAllConnections()`, and does not handle `SIGHUP` (`viewer/server.js:2277`). `viewer/test/helpers/server.js:120-123` `SIGKILL`s the child after 1500ms when `SIGTERM` does not exit in time, skipping `state.app.close()` and `removeOwnServerRecord`.
   - `viewer/test/helpers/app-machine.js:245-246`, `viewer/test/app-new-stub.test.js:291`, `viewer/test/app-harnesses.test.js:266`, `viewer/test/app-project-tools-card.test.js:175`, `machine/test/service.test.js:61,75`, and `machine/test/switch-http.test.js:61,76` all call `server.close()` without `closeAllConnections()`.
   - `viewer/test/app-new-stub.test.js:72-74` calls `hub.init()` without `hub.close()`.
3. **Untracked grandchildren & single-PID `trackChild`**:
   - `test-support/run-dir.js:43-45,159-166`: `trackChild(child)` defaults `{ group: false }`, so `cleanupNow()` sends `SIGKILL` only to `child.pid`, not `-child.pid`, and never tracks grandchildren spawned by child CLIs (`wc.js`, `tool-launch.js`, `service.js`).
   - `viewer/test/helpers/server.js:93` calls `trackChild(child)` without `{ group: true }`.
4. **Runner `SIGKILL` bypasses cleanup**:
   - `test-support/full-run.sh:33,36-64`: `set -m` isolates `browser_pid` and `current_pid` into separate process groups, cleaned up only on `TERM`/`HUP`/`INT`. If `full-run.sh` is `SIGKILL`ed (or its parent dies without signalling it), `viewer-node` (`node --test --test-concurrency="$node_concurrency" viewer/test/*.test.js`, `full-run.sh:138`) and its concurrent test children survive.
   - `machine/test/run.sh:13-18` runs `node --test --test-concurrency="$node_concurrency"` with no signal trap or per-file timeout.
5. **Verifier cancellation does not stop process trees or scopes**:
   - Ownership: `lead` (`protocol/app/lead.md:79,697,704,713,756,759`) and `sub-lead` (`protocol/app/sub-lead.md:275-283,299`) stop verifiers via `wc.js session stop` -> `viewer/app/sessions.js:1434-1470` (`stopSession` / `stopManagedSession`) -> `DELETE /v1/sessions/:name`.
   - `machine/service.js:2305-2330` (`stop`) and `1711` (`stopFatal`) only call `tmux kill-session`. Although Linux launches sessions in `systemd-run --user --scope --description=wheelchair ${name}` (`machine/service.js:1139`), `stop()` never stops the systemd scope or kills descendant process groups. Ad-hoc scripts (such as `/tmp/wc-verifier-5.../overlap.cjs`) that ignore `SIGHUP`, detach, or use their own process group survive `tmux kill-session`.
   - `machine/lib/tmp-cleanup.js:15-34` only sweeps `/tmp/wc-<uid>` and `/tmp/claude-<uid>`, not `/tmp/wc-verifier-*` created outside `$TMPDIR`.

### Bounded runs & hypotheses

- Bounded runs on this worktree: `machine/test/switch-http.test.js` passed 14/14 in ~5.8s; `app-new-stub.test.js`, `app-command-card.test.js`, `app-harnesses.test.js`, and `app-project-tools-card.test.js` passed 101/101 in ~15.8s; `machine/test/service.test.js` reached test 129 without hanging before hitting a 45s `timeout`.
- **Hypotheses** (not reproduced on demand):
  - The 9+ hours of 102% CPU in `machine/test/service.test.js` is plausibly caused by a failed/stalled `service.test.js` hitting one of the unbounded `while (!release) await new Promise(resolve => setImmediate(resolve))` loops (`service.test.js:1773,1923`).
  - The stuck `switch-http.test.js` and stale `node --test --test-concurrency=5` viewer runs (`app-hub`, `app-new-stub`, `app-command-card`, `app-harnesses`, `app-project-tools-card`) are plausibly caused by `server.close()` keep-alive stalls or parent `SIGKILL` / `tmux kill-session` leaving the 5 active concurrency slots orphaned.

## Linux / Mac constraints, regressions, and test gates

- **macOS `/proc` absence**: `test-support/run-dir.js:8,16-22,94` relies on `/proc/<pid>/stat` for start-time identity. On macOS (`stat(pid)` returns `null`), `sweepRun` returns early at line `94` (`if (child.start == null || start == null) return;`) whenever `owner.pid` is dead and `children` is non-empty, skipping both child killing and directory removal; `stopped(pid)` (`run-dir.js:27-34`) also cannot detect zombies (`Z`).
- **macOS `flock` & `systemd-run` absence**: `test-support/full-run.sh:67` skips locking when `flock` is absent (default macOS), allowing concurrent full runs; `machine/service.js:1139` skips `systemd-run --user --scope` on `darwin`.
- **Regressions & test gates**:
  - Changes to `test-support/run-dir.js`, `test-support/full-run.sh`, `machine/service.js`, or `viewer/server.js` trigger full-suite coverage in `test-support/test-map.json` (`machine/service.js` and `viewer/server.js` map to every suite).
  - Required gates from `AGENTS.md`: `node --test test-support/test/*.test.js`, `bash machine/test/run.sh`, `node --test viewer/test/*.test.js` (unquoted glob), `npm --prefix viewer run test:browser`, and `bash test-support/full-run.sh <log-dir>` before push for `full` verification threads.

## Not checked

- `viewer/test/app-hub.test.js` was not executed in isolation; only `startServer`, `withContext`, and `while`/`setInterval`/`close` call sites were inspected.
- Historical logs/state of the already-exited `service.test.js`, `switch-http.test.js`, `node --test --test-concurrency=5`, and `/tmp/wc-verifier-5.../overlap.cjs` processes on hearth.
- Windows (`win32`) process-tree / Job Object teardown paths (`machine/lib/win-apps.js`).
