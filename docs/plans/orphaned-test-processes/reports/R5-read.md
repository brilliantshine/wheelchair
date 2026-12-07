# Remediation R5-read report

Plan: `orphaned-test-processes`
Base commit: `9f13947f49712fbb3d28a5e507c76e4a4c30bc4a`

## Root cause

In [viewer/test/project-lead.test.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w11/viewer/test/project-lead.test.js#L1198-L1211), `'HTTP list poll can finish while a large project read is scanning'` seeds 25,000 history entries in `peer_log`, `imported.history`, and `handoff_op.carried.history` alongside 40 outside-project threads, then starts `POST /machine/project-lead` (`action: 'threads'`). On the server, `clean()` in [viewer/app/project-lead-actions.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w11/viewer/app/project-lead-actions.js#L124-L147) intentionally yields every 10ms while scanning those 75,000 entries against the outside projects so `/threads?view=list` remains responsive. Because `machinePost` in [viewer/test/helpers/app.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w11/viewer/test/helpers/app.js#L83-L85) delegates to `api()` without `timeoutMs`, `fetchTextWithTimeout` aborted the scan at its default `15_000`ms timeout (the scan took ~44.6s under load when measured with a longer timeout). No production defect was indicated.

## Changes by file

- [viewer/test/project-lead.test.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w11/viewer/test/project-lead.test.js#L1198-L1230):
  - Replaced `machinePost(c, '/machine/project-lead', ...)` with `api(c, '/machine/project-lead', { method: 'POST', secret: c.machine.secret, body: { calling_session: 'project-lead-session', action: 'threads' }, signal: scanController.signal, timeoutMs: 120_000 })`, using existing `api` options.
  - Attached an immediate rejection handler on `scan` (`scanError`) so any early rejection is observed immediately without an unhandled rejection, and preserved the bounded `api(c, '/threads?view=list')` poll and `assert.equal(finished, false)` check before awaiting `scan`.
  - Wrapped the post-launch poll and `scan` await in `try ... finally` that aborts `scanController` if `scan` is still pending on early failure and awaits `scan` before `t.after(() => close(c))` runs.
- `viewer/test/helpers/app.js`: unchanged (`api` already supported `secret`, `signal`, and `timeoutMs`).
- Production files: unchanged.

## Validation

### 1. Pre-fix reproduction on base commit `9f13947f4`

```text
$ npm --prefix viewer test -- --test-name-pattern="HTTP list poll can finish while a large project read is scanning" test/project-lead.test.js
exit 1

> agent-graph-viewer@1.0.0 test
> exec node ../test-support/viewer-node-run.js --test-name-pattern=HTTP list poll can finish while a large project read is scanning test/project-lead.test.js

TAP version 13
# Subtest: HTTP list poll can finish while a large project read is scanning
not ok 1 - HTTP list poll can finish while a large project read is scanning
  ---
  duration_ms: 17192.771929
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w11/viewer/test/project-lead.test.js:1198:1'
  failureType: 'testCodeFailure'
  error: 'HTTP request timed out after 15000ms: http://127.0.0.1:45489/wheelchair/api/machine/project-lead'
  code: 'ERR_TEST_FAILURE'
  stack: |-
    node:internal/deps/undici/undici:15456:13
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async fetchTextWithTimeout (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w11/test-support/http-teardown.js:75:22)
    async api (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w11/viewer/test/helpers/app.js:65:30)
    async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w11/viewer/test/project-lead.test.js:1210:17)
    async Test.run (node:internal/test_runner/test:1054:7)
    async startSubtestAfterBootstrap (node:internal/test_runner/harness:296:3)
  ...
1..1
# tests 1
# suites 0
# pass 0
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 17423.375173
```

### 2. Named test after fix

```text
$ npm --prefix viewer test -- --test-name-pattern="HTTP list poll can finish while a large project read is scanning" test/project-lead.test.js
exit 0

> agent-graph-viewer@1.0.0 test
> exec node ../test-support/viewer-node-run.js --test-name-pattern=HTTP list poll can finish while a large project read is scanning test/project-lead.test.js

TAP version 13
# Subtest: HTTP list poll can finish while a large project read is scanning
ok 1 - HTTP list poll can finish while a large project read is scanning
  ---
  duration_ms: 44557.951506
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
# duration_ms 44718.182033
```

### 3. Full `viewer/test/project-lead.test.js` file after fix

```text
$ npm --prefix viewer test -- test/project-lead.test.js
exit 0
...
# Subtest: recovery: an automatic waiting start refused at admission ends once and publishes the error
ok 99 - recovery: an automatic waiting start refused at admission ends once and publishes the error
  ---
  duration_ms: 1032.347235
  type: 'test'
  ...
# Subtest: recovery: the thread page data carries the latest published error over an older failed restart
ok 100 - recovery: the thread page data carries the latest published error over an older failed restart
  ---
  duration_ms: 893.257199
  type: 'test'
  ...
# Subtest: sign-in requests: (12) project-lead restart preserves new waiting request and excludes notices
ok 101 - sign-in requests: (12) project-lead restart preserves new waiting request and excludes notices
  ---
  duration_ms: 319.054082
  type: 'test'
  ...
1..101
# tests 101
# suites 0
# pass 101
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 97171.523726
```

## Not done

- Did not start `full-run.sh` (excluded by brief because the main worktree full run was completing its other suites).

## Choices

- `viewer/test/project-lead.test.js`: Set `timeoutMs: 120_000` (120 seconds) as the explicit bounded timeout for the 25,000-entry `machine/project-lead` scan (which took ~44.6s under current machine load).
- `viewer/test/project-lead.test.js` / `viewer/test/helpers/app.js`: Passed `secret: c.machine.secret`, `signal: scanController.signal`, and `timeoutMs: 120_000` to `api(...)` directly rather than extending `machinePost` in `viewer/test/helpers/app.js`.
- `viewer/test/project-lead.test.js`: Added an immediate rejection observer (`scanError`) on `scan` plus an `AbortController` (`scanController`) in `finally` to abort and await `scan` on early test failure before `close(c)` teardown.
