# T2b — blocked

This attempt has a machine-side blocker and two repeated failures in the requested validation. The machine rejects a native-to-terminal handover while its native predecessor is running. The Spec requires an idle handover candidate to be admitted while that predecessor remains running; I sent the evidence to the lead. Separately, the six-file validation failed two existing live-restart tests, and the focused rerun failed those same tests again after my attempted fixture edit did not apply. The brief requires stopping after the same gate fails twice. The experimental handover test was removed, so this branch does not leave a failing test behind. No machine code was changed.

## Earlier attempt: work still present

The first attempt implemented the hub's switch-dependent replacement protocol, plan resumption for groups and handovers, and sanitized `start_failure` recording on the ordinary start, live restart, gated restart and handover paths. It covered the protocol matrix and sanitized errors using stand-ins, and a real-machine live restart in both directions; handovers, real-machine failure recording, and gated completion were not proved in that attempt. The earlier report's fake tmux tracking has been removed in favor of the shared fixture. Earlier successful results do not replace final validation.

## Brief work items

| Item | File:line | Result |
|---|---|---|
| 1 | `viewer/app/succession.js:1476`, `viewer/test/app-lead-succession.test.js:1371`, `viewer/test/app-lead-succession.test.js:1423` | Implemented: a pre-stop 409 fails the matching request and releases the live lead; no answer retries. Both pre-dispatch status-read retries passed with stand-ins. Both new test behaviors were mutation-tested. |
| 2 | `viewer/app/succession.js:1576` | Removed the redundant block from `launchGated`. |
| 3 | `viewer/test/app-native-pilot.test.js:1893` | Partial: shared tmux and gated restarts through completion pass. Real handover is blocked by `machine/service.js:1963`; remaining cases are unproved. |

## Numbered tests

| Test | File:line | Result |
|---|---|---|
| 1 | `machine/service.js:1963`, `viewer/app/succession.js:983` | **Blocked:** real native-to-terminal handover reserved, then machine refused the idle candidate because its native predecessor was still running. The experimental test was not committed. |
| 2 | `viewer/app/sessions.js:1076` | Not proved on a real handover or through the new lead's mapper. |
| 3 | `viewer/test/app-native-pilot.test.js:650` | Group plan body has a prior unit test; real group handover not proved. |
| 4 | `viewer/test/app-native-pilot.test.js:650` | Group live restart with a plan not proved. |
| 5 | `viewer/test/app-native-pilot.test.js:2025` | Pass: both switch directions reached a succeeded gated request; terminal input evidence and completion use Codex stand-ins, with the real machine and its shared tmux fixture. Removing request completion made the test fail. |
| 6 | `viewer/test/app-native-special.test.js:297` | Existing stand-in special restart coverage only; real-machine assistant and project-lead switch restarts not proved. |
| 7 | `viewer/test/app-native-pilot.test.js:1983` | Earlier real-machine live restart checks uncertain and unsent messages; handover version not proved. |
| 8 | `viewer/test/app-lead-succession.test.js:1341`, `viewer/app/sessions.js:487` | Existing stand-in matrix covers saved sanitized refusals; four real-machine `native_settings` paths and later-success clearing not proved. |
| 9 | `viewer/test/app-lead-succession.test.js:1371`, `viewer/test/app-lead-succession.test.js:1423` | Pass: 409 compatibility/source failures preserve the live usable lead; no answer and pre-dispatch status reads retry. Mutants failed as expected. |
| 10 | `viewer/test/app-native-pilot.test.js:1893` | Focused shared-tmux test passed, and passed again after the gated completion extension. Full requested validation did not pass because of the two live-restart failures below. |

## Blockers and cause

The handover dispatch sets `idle_start: true` at `viewer/app/succession.js:983`, but `machine/service.js:1959-1964` requires every native owner in the thread to have stopped while reusing the checkout. The real fixture's alternate account was listed as signed in and the lead was enrolled and idle. With unique synthetic Codex turn IDs the reservation succeeded; the machine then refused the candidate with `A native session in this thread may still be running.` This is outside the ownership boundary. The previous trial's `tryReserve` refusal was traced to `viewer/app/succession.js:219`, where idle enrollment is required; the synthetic Codex originally reused its turn ID and stayed in `starting_turn`. The experimental changes were removed after capturing the machine refusal.

The requested validation at commit `d9e8eae9a` failed `viewer/test/app-live-restart.test.js:898` (`stop_intent` instead of `waiting_removal`) and `viewer/test/app-live-restart.test.js:3366` (HTTP 200 instead of 409). My subsequent Python edit asserted before writing either change, then the focused command ran unchanged and reproduced both failures. This is the same validation gate twice; no further iteration was attempted. The cause has not been established, and neither failure is claimed fixed. Picker-selected tests were not run after the blockers.

## Validation output

Each block is the exit and final 80 lines of its logged command. Mutants were restored before the next test. The requested suite and picker ran on `d9e8eae9a`; the final report commit changes no code.

### Pre-stop check: `node --test --test-name-pattern "gated pre-stop refusal" viewer/test/app-lead-succession.test.js`

```text
exit 0
TAP version 13
# Subtest: gated pre-stop refusal releases the live lead while an unanswered check retries
    # Subtest: version
    ok 1 - version
      ---
      duration_ms: 96.821417
      type: 'test'
      ...
    # Subtest: source
    ok 2 - source
      ---
      duration_ms: 43.095828
      type: 'test'
      ...
    # Subtest: offline
    ok 3 - offline
      ---
      duration_ms: 33.683893
      type: 'test'
      ...
    1..3
ok 1 - gated pre-stop refusal releases the live lead while an unanswered check retries
  ---
  duration_ms: 174.606467
  type: 'test'
  ...
1..1
# tests 4
# suites 0
# pass 4
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 281.416517
```

### Pre-stop mutation, same command

```text
exit 1
TAP version 13
# Subtest: gated pre-stop refusal releases the live lead while an unanswered check retries
    # Subtest: version
    not ok 1 - version
      ---
      duration_ms: 5085.676278
      type: 'test'
      location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w73/viewer/test/app-lead-succession.test.js:1372:67'
      failureType: 'testCodeFailure'
      error: 'succession did not reach the expected state within five seconds'
      code: 'ERR_ASSERTION'
      name: 'AssertionError'
      operator: 'fail'
      stack: |-
        until (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w73/viewer/test/app-lead-succession.test.js:28:10)
        async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w73/viewer/test/app-lead-succession.test.js:1408:21)
        async Test.run (node:internal/test_runner/test:1054:7)
        async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w73/viewer/test/app-lead-succession.test.js:1372:59)
        async Test.run (node:internal/test_runner/test:1054:7)
        async startSubtestAfterBootstrap (node:internal/test_runner/harness:296:3)
      ...
    # Subtest: source
    not ok 2 - source
      ---
      duration_ms: 5038.623639
      type: 'test'
      location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w73/viewer/test/app-lead-succession.test.js:1372:67'
      failureType: 'testCodeFailure'
      error: 'succession did not reach the expected state within five seconds'
      code: 'ERR_ASSERTION'
      name: 'AssertionError'
      operator: 'fail'
      stack: |-
        until (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w73/viewer/test/app-lead-succession.test.js:28:10)
        async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w73/viewer/test/app-lead-succession.test.js:1408:21)
        async Test.run (node:internal/test_runner/test:1054:7)
        async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w73/viewer/test/app-lead-succession.test.js:1372:59)
        async Test.run (node:internal/test_runner/test:1054:7)
        async startSubtestAfterBootstrap (node:internal/test_runner/harness:296:3)
      ...
    # Subtest: offline
    ok 3 - offline
      ---
      duration_ms: 40.918155
      type: 'test'
      ...
    1..3
not ok 1 - gated pre-stop refusal releases the live lead while an unanswered check retries
  ---
  duration_ms: 10166.484472
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w73/viewer/test/app-lead-succession.test.js:1371:1'
  failureType: 'subtestsFailed'
  error: '2 subtests failed'
  code: 'ERR_TEST_FAILURE'
  ...
1..1
# tests 4
# suites 0
# pass 1
# fail 3
# cancelled 0
# skipped 0
# todo 0
# duration_ms 10274.867358
```

### Status retry: `node --test --test-name-pattern "unanswered status before dispatch" viewer/test/app-lead-succession.test.js`

```text
exit 0
TAP version 13
# Subtest: unanswered status before dispatch preserves gated and handover reservations for retry
    # Subtest: gated
    ok 1 - gated
      ---
      duration_ms: 135.461861
      type: 'test'
      ...
    # Subtest: handover
    ok 2 - handover
      ---
      duration_ms: 64.98436
      type: 'test'
      ...
    1..2
ok 1 - unanswered status before dispatch preserves gated and handover reservations for retry
  ---
  duration_ms: 201.224174
  type: 'test'
  ...
1..1
# tests 3
# suites 0
# pass 3
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 309.10847
```

### Status read mutation, same command

```text
exit 1
TAP version 13
# Subtest: unanswered status before dispatch preserves gated and handover reservations for retry
    # Subtest: gated
    not ok 1 - gated
      ---
      duration_ms: 5072.418656
      type: 'test'
      location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w73/viewer/test/app-lead-succession.test.js:1424:53'
      failureType: 'testCodeFailure'
      error: 'succession did not reach the expected state within five seconds'
      code: 'ERR_ASSERTION'
      name: 'AssertionError'
      operator: 'fail'
      stack: |-
        until (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w73/viewer/test/app-lead-succession.test.js:28:10)
        async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w73/viewer/test/app-lead-succession.test.js:1441:5)
        async Test.run (node:internal/test_runner/test:1054:7)
        async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w73/viewer/test/app-lead-succession.test.js:1424:45)
        async Test.run (node:internal/test_runner/test:1054:7)
        async startSubtestAfterBootstrap (node:internal/test_runner/harness:296:3)
      ...
    # Subtest: handover
    not ok 2 - handover
      ---
      duration_ms: 5042.649198
      type: 'test'
      location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w73/viewer/test/app-lead-succession.test.js:1424:53'
      failureType: 'testCodeFailure'
      error: 'succession did not reach the expected state within five seconds'
      code: 'ERR_ASSERTION'
      name: 'AssertionError'
      operator: 'fail'
      stack: |-
        until (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w73/viewer/test/app-lead-succession.test.js:28:10)
        async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w73/viewer/test/app-lead-succession.test.js:1441:5)
        async Test.run (node:internal/test_runner/test:1054:7)
        async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w73/viewer/test/app-lead-succession.test.js:1424:45)
        async Test.run (node:internal/test_runner/test:1054:7)
        async startSubtestAfterBootstrap (node:internal/test_runner/harness:296:3)
      ...
    1..2
not ok 1 - unanswered status before dispatch preserves gated and handover reservations for retry
  ---
  duration_ms: 10116.216539
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w73/viewer/test/app-lead-succession.test.js:1423:1'
  failureType: 'subtestsFailed'
  error: '2 subtests failed'
  code: 'ERR_TEST_FAILURE'
  ...
1..1
# tests 3
# suites 0
# pass 0
# fail 3
# cancelled 0
# skipped 0
# todo 0
# duration_ms 10227.17536
```

### Shared tmux: `node --test --test-name-pattern "live and gated restarts follow the real machine switch" viewer/test/app-native-pilot.test.js`

```text
exit 0
TAP version 13
# machine service listening on 127.0.0.1:41395
# Subtest: live and gated restarts follow the real machine switch in both directions
ok 1 - live and gated restarts follow the real machine switch in both directions
  ---
  duration_ms: 4625.822965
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
# duration_ms 4758.063172
```

### Gated request-completion mutation, same command

```text
exit 1
TAP version 13
# machine service listening on 127.0.0.1:40055
# Subtest: live and gated restarts follow the real machine switch in both directions
not ok 1 - live and gated restarts follow the real machine switch in both directions
  ---
  duration_ms: 15208.712424
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w73/viewer/test/app-native-pilot.test.js:1893:1'
  failureType: 'testCodeFailure'
  error: 'gated replacement did not finish'
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  operator: 'fail'
  stack: |-
    until (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w73/viewer/test/app-native-pilot.test.js:18:10)
    async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w73/viewer/test/app-native-pilot.test.js:2029:25)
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
# duration_ms 15334.006741
```

### Restored gated completion, same command

```text
exit 0
TAP version 13
# machine service listening on 127.0.0.1:40555
# Subtest: live and gated restarts follow the real machine switch in both directions
ok 1 - live and gated restarts follow the real machine switch in both directions
  ---
  duration_ms: 5032.242568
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
# duration_ms 5179.993736
```

### Handover real-machine diagnostic, same command with uncommitted handover test

```text
exit 1
TAP version 13
# machine service listening on 127.0.0.1:43761
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=29 outcome=terminal-refusal
# Subtest: live and gated restarts follow the real machine switch in both directions
not ok 1 - live and gated restarts follow the real machine switch in both directions
  ---
  duration_ms: 5461.098877
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w73/viewer/test/app-native-pilot.test.js:1893:1'
  failureType: 'testCodeFailure'
  error: 'A native session in this thread may still be running.'
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 'aborted'
  actual: 'aborted'
  operator: 'notStrictEqual'
  stack: |-
    /home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w73/viewer/test/app-native-pilot.test.js:2076:12
    async until (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w73/viewer/test/app-native-pilot.test.js:14:20)
    async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w73/viewer/test/app-native-pilot.test.js:2070:20)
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
# duration_ms 5591.307703
```

### Requested six-file validation: `npm --prefix viewer test -- test/app-native-pilot.test.js test/app-native-special.test.js test/app-planning-remote-single.test.js test/app-lead-succession.test.js test/app-live-restart.test.js test/start-problems.test.js`

```text
exit 1
  ---
  duration_ms: 13.164828
  type: 'test'
  ...
# Subtest: two retry presses start every waiting session once
ok 289 - two retry presses start every waiting session once
  ---
  duration_ms: 158.814456
  type: 'test'
  ...
# Subtest: one update press does not run daily installs on other machines
ok 290 - one update press does not run daily installs on other machines
  ---
  duration_ms: 9.892412
  type: 'test'
  ...
# Subtest: update state reaches every thread waiting on the same machine and AI
ok 291 - update state reaches every thread waiting on the same machine and AI
  ---
  duration_ms: 42.969758
  type: 'test'
  ...
# Subtest: a gated restart keeps its card across helper stops and retry wakes reconciliation
ok 292 - a gated restart keeps its card across helper stops and retry wakes reconciliation
  ---
  duration_ms: 22.153977
  type: 'test'
  ...
# Subtest: a successful requested update retries a waiting start exactly once
ok 293 - a successful requested update retries a waiting start exactly once
  ---
  duration_ms: 24.579359
  type: 'test'
  ...
# Subtest: a retry that ends a waiting start closes its card
ok 294 - a retry that ends a waiting start closes its card
  ---
  duration_ms: 11.138021
  type: 'test'
  ...
# Subtest: an update asked for during a running update shows that it is updating
ok 295 - an update asked for during a running update shows that it is updating
  ---
  duration_ms: 12.156173
  type: 'test'
  ...
# Subtest: no start that waits for a start problem opens a sign-in card
ok 296 - no start that waits for a start problem opens a sign-in card
  ---
  duration_ms: 0.296338
  type: 'test'
  ...
# Subtest: stopped lead restart falls back to a usable AI or waits with a card
    # Subtest: fallback
    ok 1 - fallback
      ---
      duration_ms: 23.426498
      type: 'test'
      ...
    # Subtest: no usable AI
    ok 2 - no usable AI
      ---
      duration_ms: 10.170025
      type: 'test'
      ...
    1..2
ok 297 - stopped lead restart falls back to a usable AI or waits with a card
  ---
  duration_ms: 34.138722
  type: 'test'
  ...
1..297
# tests 372
# suites 0
# pass 370
# fail 2
# cancelled 0
# skipped 0
# todo 0
# duration_ms 145733.203055
```

### Repeated gate: `node --test --test-name-pattern "deterministic contention at final dispatch|a native lead stays live when its machine lacks" viewer/test/app-live-restart.test.js`

```text
exit 1
TAP version 13
# Subtest: deterministic contention at final dispatch and durable adoption (settings & project marker)
not ok 1 - deterministic contention at final dispatch and durable adoption (settings & project marker)
  ---
  duration_ms: 44.830188
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w73/viewer/test/app-live-restart.test.js:898:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:
    + actual - expected
    
    + 'stop_intent'
    - 'waiting_removal'
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 'waiting_removal'
  actual: 'stop_intent'
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w73/viewer/test/app-live-restart.test.js:934:12)
    async Test.run (node:internal/test_runner/test:1054:7)
    async startSubtestAfterBootstrap (node:internal/test_runner/harness:296:3)
  ...
# Subtest: a native lead stays live when its machine lacks the required restart protocol
not ok 2 - a native lead stays live when its machine lacks the required restart protocol
  ---
  duration_ms: 156.560804
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w73/viewer/test/app-live-restart.test.js:3366:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:
    
    200 !== 409
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 409
  actual: 200
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w73/viewer/test/app-live-restart.test.js:3373:10)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
1..2
# tests 2
# suites 0
# pass 0
# fail 2
# cancelled 0
# skipped 0
# todo 0
# duration_ms 310.902314
```

### Picker: `node test-support/pick-tests.js --base a43dc3879`

```text
exit 0
node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node -- viewer/test/app-agy-succession.test.js viewer/test/app-comparison-launch.test.js viewer/test/app-comparison-verifier-delivery.test.js viewer/test/app-durable-lead-delivery.test.js viewer/test/app-follow-through-http.test.js viewer/test/app-follow-up-recovery.test.js viewer/test/app-lead-succession-init.test.js viewer/test/app-lead-succession-routing.test.js viewer/test/app-lead-succession.test.js viewer/test/app-live-restart.test.js viewer/test/app-native-history.test.js viewer/test/app-native-pilot.test.js viewer/test/app-native-special.test.js viewer/test/app-new-thread.test.js viewer/test/app-planning-remote-single.test.js viewer/test/app-project-lead-parity.test.js viewer/test/app-restart-routing.test.js viewer/test/app-scan-hot-paths.test.js viewer/test/start-problems.test.js
node test-support/supervised-run.js --timeout-ms 3600000 --label viewer-browser -- node test-support/cached-run.js --suite viewer-browser -- viewer/test/app-send-now.spec.js
node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine -- machine/test/name-guard.test.js
```

## List each decision you made that this brief did not settle, one line each, naming the file or piece of the design it affected. Write 'none' if there were none.

- `succession.js`: a pre-stop refusal uses the existing `cancelled` terminal phase and releases only a matching lead's restart hold and restart stop decision.
- `app-lead-succession.test.js`: status outage checks exercise both gated and handover reservations with stand-ins.
- `app-native-pilot.test.js`: the gated completion test relays machine events into the in-process hub and simulates the terminal Codex rollout evidence and completion while keeping the real machine and shared tmux fixture.
