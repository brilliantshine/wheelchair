# Remediation R4-fixtures report

Plan: `orphaned-test-processes`
Base commit: `e135fcae7`

## Changes by file

- [test-support/test/verifier-pane-cleanup.test.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w10/test-support/test/verifier-pane-cleanup.test.js):
  - Added private unreachable D-Bus socket addresses (`privateSessionBus = unix:path=${path.join(socketDir, 'disabled-session-bus')}` and `privateSystemBus = unix:path=${path.join(socketDir, 'disabled-system-bus')}`).
  - Updated the `tmux` shim to `exec env DBUS_SESSION_BUS_ADDRESS=... DBUS_SYSTEM_BUS_ADDRESS=... <realTmux> -S <tmuxSocket> "$@"`.
  - Set `DBUS_SESSION_BUS_ADDRESS` and `DBUS_SYSTEM_BUS_ADDRESS` in the test environment (saved in `priorEnv` and restored in `t.after`) and passed them explicitly to `t.after`'s `spawnSync(realTmux, ['-S', tmuxSocket, 'kill-server'], ...)`.
  - Preserved all actual `MachineService` `Stop` (`DELETE /v1/sessions/:name`) behavior and isolated `tmux` socket handling.

- [machine/test/service.test.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w10/machine/test/service.test.js):
  - In `idle usage timeout kills the child without blocking status`, raised `env.instance.options.usageProbeTimeout` from `200` to `1500` ms.
  - Updated the fake `claude` script to write `pidfile` atomically (`pidfile.tmp` -> `renameSync` to `pidfile`).
  - Tracked `pendingSettled` on `POST /v1/usage` so any early settlement/rejection breaks the `pidfile` poll promptly.
  - Added a bounded poll (1400 ms deadline) for `pidfile`, captured portable process identity via `ownership.captureIdentity(pid)` (`test-support/process-ownership.js`), and verified `ownership.verifyIdentity(identity)` while live.
  - Asserted `GET /v1/status` returns `200` with `pendingSettled === false` (explicitly proving non-blocking status before the usage probe times out), then asserted `POST /v1/usage` returns `502`.
  - Replaced the fixed 50 ms `setTimeout` + `process.kill(pid, 0)` with `ownership.waitStoppedAsync([identity], 1500)` and `!ownership.verifyIdentity(identity)` (zombie-aware portable liveness), plus `finally` fallback `ownership.signalVerified(identity, 'SIGKILL')`, with no production changes.

- [viewer/test/browser.spec.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w10/viewer/test/browser.spec.js):
  - Confirmed root cause of `route.fetch: connect ECONNREFUSED` in `legacy verdict fields have no visual effect`: `finally { await ctx.stop(); }` stopped the isolated server before `test.afterEach` called `page.unrouteAll({ behavior: 'ignoreErrors' })`, allowing a background `/wheelchair/graph?*` poll from the open Firefox page to enter `route.fetch()` after the server closed.
  - Wrapped `await page.unrouteAll({ behavior: 'ignoreErrors' })` and `await ctx.stop()` in nested `try/finally` inside `finally` so `ctx.stop()` remains unconditional even if `unrouteAll` rejects.

## Validation

### 1. Supervised `verifier-pane-cleanup.test.js` from deep `TMPDIR` (144 bytes) with `strace`

```text
$ TMPDIR="$DEEP_TMP" strace -f -e trace=connect,bind -o "$SCRATCH/verifier-pane.trace" node test-support/supervised-run.js --timeout-ms 120000 --label verifier-pane-cleanup -- node --test test-support/test/verifier-pane-cleanup.test.js
DEEP_TMP_LEN=144
verifier-pane exit 0
TAP version 13
# machine service listening on 127.0.0.1:46265
# Subtest: stopping a verifier pane via MachineService Stop cleans up TERM-resistant detached fixture after checkout removal
ok 1 - stopping a verifier pane via MachineService Stop cleans up TERM-resistant detached fixture after checkout removal
  ---
  duration_ms: 13205.038651
  type: 'test'
  ...
1..1
# tests 1
# suites 0
# pass 1
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 13812.153922
--- strace bus check ---
2671697 connect(8, {sa_family=AF_UNIX, sun_path="/tmp/wc-pane-test-1000/wheelchair-test-run-2670659-hqipdq/vp-GrdDtq/disabled-session-bus"}, 91) = -1 ENOENT (No such file or directory)
2671697 connect(8, {sa_family=AF_UNIX, sun_path="/var/run/nscd/socket"}, 110) = -1 ENOENT (No such file or directory)
2671697 connect(8, {sa_family=AF_UNIX, sun_path="/var/run/nscd/socket"}, 110) = -1 ENOENT (No such file or directory)
2671697 connect(9, {sa_family=AF_UNIX, sun_path="/tmp/wc-pane-test-1000/wheelchair-test-run-2670659-hqipdq/vp-GrdDtq/disabled-session-bus"}, 91) = -1 ENOENT (No such file or directory)
```

No host `/run/user/*/bus` or `/run/dbus/system_bus_socket` connections occurred.

### 2. Full `test-support` suite

```text
$ node test-support/supervised-run.js --timeout-ms 600000 --label test-support -- node --test test-support/test/*.test.js
test-support exit 0
# Subtest: TERM reaps helper and command child
ok 102 - TERM reaps helper and command child
  ---
  duration_ms: 324.462629
  type: 'test'
  ...
# Subtest: stops with its helpers and command when its starter dies
ok 103 - stops with its helpers and command when its starter dies
  ---
  duration_ms: 1369.947289
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33997
# Subtest: stopping a verifier pane via MachineService Stop cleans up TERM-resistant detached fixture after checkout removal
ok 104 - stopping a verifier pane via MachineService Stop cleans up TERM-resistant detached fixture after checkout removal
  ---
  duration_ms: 5615.1294
  type: 'test'
  ...
1..104
# tests 104
# suites 0
# pass 104
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 131702.965565
```

### 3. `machine/test/service.test.js` alone

```text
$ bash machine/test/run.sh machine/test/service.test.js
service-alone exit 0
# Subtest: idle usage timeout kills the child without blocking status
ok 113 - idle usage timeout kills the child without blocking status
  ---
  duration_ms: 1625.627619
  type: 'test'
  ...
1..174
# tests 174
# suites 0
# pass 174
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 70600.738793
```

### 4. `machine/test/service.test.js` with switch and tool group

```text
$ bash machine/test/run.sh machine/test/service.test.js machine/test/switch.test.js machine/test/switch-http.test.js machine/test/char-switch.test.js machine/test/tool-machine-run.test.js machine/test/http-tool-proxy.test.js machine/test/project-tools-service.test.js machine/test/win-tool-service.test.js
service-switch-tool exit 0
# Subtest: idle usage timeout kills the child without blocking status
ok 138 - idle usage timeout kills the child without blocking status
  ---
  duration_ms: 1586.027246
  type: 'test'
  ...
1..241
# tests 241
# suites 0
# pass 241
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 67800.464321
```

### 5. Focused Firefox repeats for `legacy verdict fields have no visual effect`

```text
$ npm --prefix viewer run test:browser -- browser.spec.js --project=firefox -g "legacy verdict fields have no visual effect" --repeat-each=5
browser-firefox-repeats exit 0
  ✓  1 [firefox] › test/browser.spec.js:2442:1 › legacy verdict fields have no visual effect (1.1s)
  ✓  2 [firefox] › test/browser.spec.js:2442:1 › legacy verdict fields have no visual effect (1.1s)
  ✓  3 [firefox] › test/browser.spec.js:2442:1 › legacy verdict fields have no visual effect (1.2s)
  ✓  4 [firefox] › test/browser.spec.js:2442:1 › legacy verdict fields have no visual effect (1.1s)
  ✓  5 [firefox] › test/browser.spec.js:2442:1 › legacy verdict fields have no visual effect (1.1s)

  5 passed (7.0s)
```

### 6. Full `browser.spec.js` suite

```text
$ npm --prefix viewer run test:browser -- browser.spec.js
browser-full exit 0
  ✓  121 [firefox] › test/browser.spec.js:2416:1 › a vertically stacked reciprocal pair is drawn on two separate, non-collinear geometries (1.2s)
  ✓  122 [firefox] › test/browser.spec.js:2442:1 › legacy verdict fields have no visual effect (377ms)

  122 passed (57.5s)
```

## Anything not done

None.

## Choices

- `test-support/test/verifier-pane-cleanup.test.js`: Used `unix:path=<socketDir>/disabled-session-bus` and `unix:path=<socketDir>/disabled-system-bus` in the `tmux` shim, `process.env` (saved/restored in `t.after`), and `t.after`'s `kill-server` `spawnSync` env.
- `machine/test/service.test.js`: Used `usageProbeTimeout = 1500`, atomic `.tmp` + `renameSync` `pidfile` write, a 1400 ms `pendingSettled`-aware poll for ready `pid`, `ownership.captureIdentity`/`verifyIdentity`/`waitStoppedAsync` (1500 ms), and an explicit `pendingSettled === false` check after `GET /v1/status`.
- `viewer/test/browser.spec.js`: Wrapped `await page.unrouteAll({ behavior: 'ignoreErrors' })` in nested `try/finally` before `await ctx.stop()` in `legacy verdict fields have no visual effect`.
