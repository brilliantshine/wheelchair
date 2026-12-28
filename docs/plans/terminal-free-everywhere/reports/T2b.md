# T2b — blocked partial report

Base: `8da3b7a0a9aecdd4f0a775d1676741a85652d921`. Work commits: `882e17fb3`, `f521c8dc5`, `403b05f03`, `0516dbecd`, `6b90b27f9`, `08393b4ac`, `415e0eb5c`.

The real-machine handover test could not reserve a candidate twice. The diagnostic on the second run showed that the new thread's lead was not marked active and no alternate account had been made eligible in the fixture. Per the brief's twice-failed-gate rule, I stopped instead of iterating. The experimental failing handover addition was removed; this report does not claim that handovers follow both switch directions, or that the task is complete.

## Brief items

| Item | File:line | Result |
|---|---|---|
| 1 | `viewer/app/start-problems.js:33` | Implemented; switch/transport matrix passed and was mutation-tested. |
| 2 | `viewer/app/live-restart.js:1334`, `viewer/app/live-restart.js:1740`, `viewer/app/succession.js:197`, `viewer/app/succession.js:978`, `viewer/app/succession.js:1802` | Implemented; live and gated replacement launches tested on isolated machine both ways. Handover switch transitions remain unproved. |
| 3 | `viewer/app/succession.js:1110`, `viewer/test/app-lead-succession.test.js:1359` | Implemented; both lead kinds rejected on version mismatch; mutation failed as expected. |
| 4 | `viewer/app/sessions.js:1062`, `viewer/test/app-native-pilot.test.js:650` | Implemented; group and live-terminal-handover body tested. This is a plain hub body test because T1b's plan-adoption work is not merged here. |
| 5 | `viewer/app/sessions.js:487`, `viewer/app/sessions.js:1512`, `viewer/app/live-restart.js:391`, `viewer/app/succession.js:917`, `viewer/app/succession.js:1565` | Implemented and tested with stand-ins across four paths; every code, unknown, and status 600. Successful-session clearing is implemented but not separately proven for every path. |
| 6 | `viewer/test/app-native-pilot.test.js:1974` | No message code changed; isolated-machine live restart preserved unresolved input and moved unsent input once. |

## Numbered tests

| Test | File:line | Result |
|---|---|---|
| 1 | `viewer/test/app-native-pilot.test.js:1893` | Pass on isolated machine both directions; mutated old-lead-only protocol failed. |
| 2 | `viewer/test/app-native-pilot.test.js:2003` | Isolated-machine gated launch in each direction passed; test observes launched replacement rather than gate completion. Gated-specific mutation remains outstanding. |
| 3 | `viewer/app/succession.js:197` | **Blocked:** real-machine handover reservation returned false on both attempts; both directions remain untested. |
| 4 | `viewer/test/app-native-pilot.test.js:1974` | Pass on isolated-machine live restart; mutation of queue preservation failed. |
| 5 | `viewer/test/app-lead-succession.test.js:1359` | Pass with machine stand-in for terminal and native leads, mutation-tested. Not run on real machine. |
| 6 | `viewer/test/app-native-pilot.test.js:1948` | Pass: real route switches after restart request was saved and before stop. |
| 7 | `viewer/test/app-native-pilot.test.js:650` | Pass as plain hub-body test for group and live terminal handover, plus unrelated live lead exclusion; mutation failed. |
| 8 | `viewer/test/start-problems.test.js:329`, `viewer/test/app-live-restart.test.js:3960`, `viewer/test/app-lead-succession.test.js:1341` | Pass through all four hub paths with stand-ins, four codes, unknown and status 600; sanitization mutation failed. Real-machine refusal coverage remains outstanding. |
| 9 | `viewer/test/app-native-pilot.test.js:1999` | Pass on isolated machine after terminal-to-native live restart; removing starter identity made it fail. |

## Validation

The requested three-file validation ran on the earlier commit and failed once: `app-native-special.test.js` had a native status stand-in missing `agent_transport`; the stand-in was updated and its focused test passed. The three-file command was not rerun after the blocker. The picker ran, but its listed Node, browser and machine commands were not run because the repeated handover gate stopped work. No full run was started.

The handover experiment was not retained in the checkout. The first run was the failure; the second added only diagnostic observations and failed at the same assertion. Logs below are the command output tails. The request's gated test was then retained in its last passing form; no final-commit suite run was performed.

### Requested validation: `npm --prefix viewer test -- test/app-native-pilot.test.js test/app-native-special.test.js test/app-planning-remote-single.test.js` (exit 1)

```text
  ---
  duration_ms: 11741.09042
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33333
# Subtest: a native lead shares a workspace file and its replacement builder inherits only a registered image
ok 52 - a native lead shares a workspace file and its replacement builder inherits only a registered image
  ---
  duration_ms: 3012.992409
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41077
# machine: launch hop=machine-start action=start attempt=strict elapsed_ms=1 outcome=terminal-refusal
# Subtest: strict native pilot refuses an ineligible drafter without opening a terminal
ok 53 - strict native pilot refuses an ineligible drafter without opening a terminal
  ---
  duration_ms: 2118.761083
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40901
# Subtest: a stream reviewer reports committed evidence to the lead
ok 54 - a stream reviewer reports committed evidence to the lead
  ---
  duration_ms: 1788.970135
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35873
# Subtest: a stream reviewer reports committed evidence to the lead across repositories
ok 55 - a stream reviewer reports committed evidence to the lead across repositories
  ---
  duration_ms: 2242.940335
  type: 'test'
  ...
# machine service listening on 127.0.0.1:39605
# Subtest: a stream mapper reports committed evidence to the lead
ok 56 - a stream mapper reports committed evidence to the lead
  ---
  duration_ms: 1699.049525
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34061
# Subtest: a stream mapper reports committed evidence to the lead across repositories
ok 57 - a stream mapper reports committed evidence to the lead across repositories
  ---
  duration_ms: 1921.049857
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38425
# Subtest: a stream designer reports committed evidence to the lead
ok 58 - a stream designer reports committed evidence to the lead
  ---
  duration_ms: 1873.761255
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33593
# Subtest: a stream designer reports committed evidence to the lead across repositories
ok 59 - a stream designer reports committed evidence to the lead across repositories
  ---
  duration_ms: 1949.302447
  type: 'test'
  ...
# machine service listening on 127.0.0.1:37981
# machine: launch hop=machine-forward action=start attempt=refused-build elapsed_ms=7 outcome=terminal-refusal
# machine: launch hop=machine-forward action=start attempt=refused-build elapsed_ms=3 outcome=terminal-refusal
# machine: launch hop=machine-forward action=start attempt=refused-build elapsed_ms=3 outcome=terminal-refusal
# Subtest: hub refusals reach Codex, MCP and Pi through the machine service
ok 60 - hub refusals reach Codex, MCP and Pi through the machine service
  ---
  duration_ms: 786.760784
  type: 'test'
  ...
1..60
# tests 82
# suites 0
# pass 81
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 185141.915452
```

### Special status fixture focused check (exit 0)

```text
TAP version 13
# Subtest: assistant live restart uses the native-only request and adopts its receipt
ok 1 - assistant live restart uses the native-only request and adopts its receipt
  ---
  duration_ms: 341.62238
  type: 'test'
  ...
# Subtest: assistant live restart uses the tmux request and adopts its receipt
ok 2 - assistant live restart uses the tmux request and adopts its receipt
  ---
  duration_ms: 52.764426
  type: 'test'
  ...
1..2
# tests 2
# suites 0
# pass 2
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 530.7368
```

### Protocol matrix focused check (exit 0)

```text
TAP version 13
# Subtest: replacement protocol follows the switch and the current lead
ok 1 - replacement protocol follows the switch and the current lead
  ---
  duration_ms: 0.898842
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
# duration_ms 120.693077
```

### Protocol mutation (exit 1, expected)

```text
TAP version 13
# Subtest: replacement protocol follows the switch and the current lead
not ok 1 - replacement protocol follows the switch and the current lead
  ---
  duration_ms: 1.352622
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w72/viewer/test/start-problems.test.js:37:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:
    
    null !== 1
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 1
  actual: ~
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w72/viewer/test/start-problems.test.js:42:13)
    Test.runInAsyncScope (node:async_hooks:214:14)
    Test.run (node:internal/test_runner/test:1047:25)
    Test.start (node:internal/test_runner/test:944:17)
    startSubtestAfterBootstrap (node:internal/test_runner/harness:296:17)
  ...
1..1
# tests 1
# suites 0
# pass 0
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 119.079816
```

### Succession native checks (exit 0)

```text
TAP version 13
# Subtest: native succession checks the source and replacement transport: ineligible
ok 1 - native succession checks the source and replacement transport: ineligible
  ---
  duration_ms: 78.506138
  type: 'test'
  ...
# Subtest: native succession checks the source and replacement transport: terminal
ok 2 - native succession checks the source and replacement transport: terminal
  ---
  duration_ms: 113.839252
  type: 'test'
  ...
# Subtest: native succession checks the source and replacement transport: native
ok 3 - native succession checks the source and replacement transport: native
  ---
  duration_ms: 76.311293
  type: 'test'
  ...
# Subtest: gated native restart checks eligibility before stopping and refuses a terminal replacement
ok 4 - gated native restart checks eligibility before stopping and refuses a terminal replacement
  ---
  duration_ms: 48.618532
  type: 'test'
  ...
1..4
# tests 4
# suites 0
# pass 4
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 433.476304
```

### Live restart existing check (exit 0)

```text
TAP version 13
# stall {"thread":"t1","at":"2026-12-28T11:10:36.850Z","session":"wc-t1-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"t1","at":"2026-12-28T11:10:36.850Z","session":"wc-t1-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"t1","at":"2026-12-28T11:10:36.850Z","session":"wc-t1-lead","reason":"turn_failed","step":2,"outcome":"cleared","cause":"replaced"}
# Subtest: Restart lead 8: live terminal, live native and ended leads keep the queued message once
    # Subtest: terminal
    ok 1 - terminal
      ---
      duration_ms: 224.357178
      type: 'test'
      ...
# stall {"thread":"t1","at":"2026-12-28T11:10:37.068Z","session":"wc-t1-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"t1","at":"2026-12-28T11:10:37.068Z","session":"wc-t1-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"t1","at":"2026-12-28T11:10:37.068Z","session":"wc-t1-lead","reason":"turn_failed","step":2,"outcome":"cleared","cause":"replaced"}
    # Subtest: native
    ok 2 - native
      ---
      duration_ms: 58.030329
      type: 'test'
      ...
# stall {"thread":"t1","at":"2026-12-28T11:10:37.126Z","session":"wc-t1-lead","reason":"ended","step":0,"outcome":"reported"}
# stall {"thread":"t1","at":"2026-12-28T11:10:37.126Z","session":"wc-t1-lead","reason":"ended","step":2,"outcome":"card"}
# stall {"thread":"t1","at":"2026-12-28T11:10:37.126Z","session":"wc-t1-lead","reason":"ended","step":2,"outcome":"cleared","cause":"replaced"}
    # Subtest: ended
    ok 3 - ended
      ---
      duration_ms: 37.525624
      type: 'test'
      ...
    1..3
ok 1 - Restart lead 8: live terminal, live native and ended leads keep the queued message once
  ---
  duration_ms: 320.8621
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
# duration_ms 445.2785
```

### Version check (exit 0)

```text
TAP version 13
# Subtest: gated restart checks the machine version before stopping either kind of lead
    # Subtest: terminal
    ok 1 - terminal
      ---
      duration_ms: 55.251764
      type: 'test'
      ...
    # Subtest: native
    ok 2 - native
      ---
      duration_ms: 14.388615
      type: 'test'
      ...
    1..2
ok 1 - gated restart checks the machine version before stopping either kind of lead
  ---
  duration_ms: 70.474397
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
# duration_ms 187.588603
```

### Version check mutation (exit 1, expected)

```text
TAP version 13
# Subtest: gated restart checks the machine version before stopping either kind of lead
    # Subtest: terminal
    not ok 1 - terminal
      ---
      duration_ms: 70.472533
      type: 'test'
      location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w72/viewer/test/app-lead-succession.test.js:1342:59'
      failureType: 'testCodeFailure'
      error: 'Missing expected rejection.'
      code: 'ERR_ASSERTION'
      name: 'AssertionError'
      expected:
      operator: 'rejects'
      stack: |-
        async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w72/viewer/test/app-lead-succession.test.js:1346:5)
        async Test.run (node:internal/test_runner/test:1054:7)
        async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w72/viewer/test/app-lead-succession.test.js:1342:51)
        async Test.run (node:internal/test_runner/test:1054:7)
        async startSubtestAfterBootstrap (node:internal/test_runner/harness:296:3)
      ...
    # Subtest: native
    ok 2 - native
      ---
      duration_ms: 14.806244
      type: 'test'
      ...
    1..2
not ok 1 - gated restart checks the machine version before stopping either kind of lead
  ---
  duration_ms: 86.898922
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w72/viewer/test/app-lead-succession.test.js:1341:1'
  failureType: 'subtestsFailed'
  error: '1 subtest failed'
  code: 'ERR_TEST_FAILURE'
  ...
1..1
# tests 3
# suites 0
# pass 1
# fail 2
# cancelled 0
# skipped 0
# todo 0
# duration_ms 226.800238
```

### Plan body (exit 0)

```text
TAP version 13
# Subtest: native resumption carries the saved legacy plan rather than an agent-supplied slug
ok 1 - native resumption carries the saved legacy plan rather than an agent-supplied slug
  ---
  duration_ms: 29.625634
  type: 'test'
  ...
# Subtest: plan resumption includes groups and a handover from the live terminal lead only
ok 2 - plan resumption includes groups and a handover from the live terminal lead only
  ---
  duration_ms: 0.296488
  type: 'test'
  ...
1..2
# tests 2
# suites 0
# pass 2
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 145.439488
```

### Plan body mutation (exit 1, expected)

```text
TAP version 13
# Subtest: plan resumption includes groups and a handover from the live terminal lead only
not ok 1 - plan resumption includes groups and a handover from the live terminal lead only
  ---
  duration_ms: 35.282775
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w72/viewer/test/app-native-pilot.test.js:650:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:
    + actual - expected
    
    + undefined
    - 'plan'
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 'plan'
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w72/viewer/test/app-native-pilot.test.js:657:10)
    Test.runInAsyncScope (node:async_hooks:214:14)
    Test.run (node:internal/test_runner/test:1047:25)
    Test.start (node:internal/test_runner/test:944:17)
    startSubtestAfterBootstrap (node:internal/test_runner/harness:296:17)
  ...
1..1
# tests 1
# suites 0
# pass 0
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 177.863034
```

### Four-path failure sanitization (exit 0)

```text
      ---
      duration_ms: 23.468373
      type: 'test'
      ...
    # Subtest: gated unknown 600
    ok 12 - gated unknown 600
      ---
      duration_ms: 26.202343
      type: 'test'
      ...
    1..12
ok 1 - handover and gated restart save sanitized machine refusals
  ---
  duration_ms: 468.019625
  type: 'test'
  ...
# stall {"thread":"t1","at":"2026-12-28T11:21:33.785Z","session":"wc-t1-lead-2","reason":"startup","step":0,"outcome":"reported"}
# Subtest: live restart saves a sanitized machine refusal on its replacement
    # Subtest: native_program 422
    ok 1 - native_program 422
      ---
      duration_ms: 192.103916
      type: 'test'
      ...
# stall {"thread":"t1","at":"2026-12-28T11:21:33.818Z","session":"wc-t1-lead-2","reason":"startup","step":0,"outcome":"reported"}
    # Subtest: native_settings 422
    ok 2 - native_settings 422
      ---
      duration_ms: 29.332712
      type: 'test'
      ...
# stall {"thread":"t1","at":"2026-12-28T11:21:33.846Z","session":"wc-t1-lead-2","reason":"startup","step":0,"outcome":"reported"}
    # Subtest: native_model 422
    ok 3 - native_model 422
      ---
      duration_ms: 27.560234
      type: 'test'
      ...
# stall {"thread":"t1","at":"2026-12-28T11:21:33.864Z","session":"wc-t1-lead-2","reason":"startup","step":0,"outcome":"reported"}
    # Subtest: native_exit 422
    ok 4 - native_exit 422
      ---
      duration_ms: 17.912917
      type: 'test'
      ...
# stall {"thread":"t1","at":"2026-12-28T11:21:33.886Z","session":"wc-t1-lead-2","reason":"startup","step":0,"outcome":"reported"}
    # Subtest: unknown 422
    ok 5 - unknown 422
      ---
      duration_ms: 21.766883
      type: 'test'
      ...
# stall {"thread":"t1","at":"2026-12-28T11:21:33.911Z","session":"wc-t1-lead-2","reason":"startup","step":0,"outcome":"reported"}
    # Subtest: unknown 600
    ok 6 - unknown 600
      ---
      duration_ms: 25.180745
      type: 'test'
      ...
    1..6
ok 2 - live restart saves a sanitized machine refusal on its replacement
  ---
  duration_ms: 315.07461
  type: 'test'
  ...
# Subtest: ordinary starts save each refusal code and reject out-of-range status
ok 3 - ordinary starts save each refusal code and reject out-of-range status
  ---
  duration_ms: 257.366691
  type: 'test'
  ...
1..3
# tests 21
# suites 0
# pass 21
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 580.343845
```

### Failure sanitization mutation (exit 1, expected)

```text
  duration_ms: 288.912003
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w72/viewer/test/app-live-restart.test.js:3960:1'
  failureType: 'subtestsFailed'
  error: '4 subtests failed'
  code: 'ERR_TEST_FAILURE'
  ...
# Subtest: start failures retain only approved codes and HTTP status
not ok 3 - start failures retain only approved codes and HTTP status
  ---
  duration_ms: 26.520212
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w72/viewer/test/start-problems.test.js:46:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly deep-equal:
    + actual - expected
    
      {
    +   code: null,
    -   code: 'native_program',
        status: 422
      }
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected:
    code: 'native_program'
    status: 422
  actual:
    code: ~
    status: 422
  operator: 'deepStrictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w72/viewer/test/start-problems.test.js:54:12)
    Test.runInAsyncScope (node:async_hooks:214:14)
    Test.run (node:internal/test_runner/test:1047:25)
    Test.start (node:internal/test_runner/test:944:17)
    startSubtestAfterBootstrap (node:internal/test_runner/harness:296:17)
  ...
# Subtest: a native program refusal invalidates cached status for the next start
not ok 4 - a native program refusal invalidates cached status for the next start
  ---
  duration_ms: 220.325616
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w72/viewer/test/start-problems.test.js:329:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly deep-equal:
    + actual - expected
    
      {
    +   code: null,
    -   code: 'native_program',
        status: 422
      }
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected:
    code: 'native_program'
    status: 422
  actual:
    code: ~
    status: 422
  operator: 'deepStrictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w72/viewer/test/start-problems.test.js:361:12)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
1..4
# tests 19
# suites 0
# pass 3
# fail 16
# cancelled 0
# skipped 0
# todo 0
# duration_ms 531.165252
```

### Real-machine switch and gated launches (exit 0)

```text
TAP version 13
# machine service listening on 127.0.0.1:41937
# Subtest: live restart follows the real machine switch in both directions
ok 1 - live restart follows the real machine switch in both directions
  ---
  duration_ms: 4417.78064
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
# duration_ms 4548.976978
```

### Real-machine switch mutation (exit 1, expected)

```text
TAP version 13
# machine service listening on 127.0.0.1:38389
# machine: launch hop=machine-start action=start attempt=switch-off elapsed_ms=1 outcome=terminal-refusal
# stall {"thread":"1f08aedeea41","at":"2026-12-28T11:19:46.017Z","session":"wc-1f08aedeea41-lead-2","reason":"startup","step":0,"outcome":"reported"}
# Subtest: live restart follows the real machine switch in both directions
not ok 1 - live restart follows the real machine switch in both directions
  ---
  duration_ms: 1437.000839
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w72/viewer/test/app-native-pilot.test.js:1893:1'
  failureType: 'testCodeFailure'
  error: |-
    {"attempt_id":"switch-off","expected_lead":"wc-1f08aedeea41-lead","state":"failed","replacement":"wc-1f08aedeea41-lead-2","error":"required native launch unavailable","recovery":true}
    + actual - expected
    
    + 'failed'
    - 'succeeded'
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 'succeeded'
  actual: 'failed'
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w72/viewer/test/app-native-pilot.test.js:1954:10)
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
# duration_ms 1556.741995
```

### Real-machine queue mutation (exit 1, expected)

```text
TAP version 13
# machine service listening on 127.0.0.1:34921
# Subtest: live restart follows the real machine switch in both directions
not ok 1 - live restart follows the real machine switch in both directions
  ---
  duration_ms: 1567.538343
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w72/viewer/test/app-native-pilot.test.js:1893:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:
    
    0 !== 1
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 1
  actual: 0
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w72/viewer/test/app-native-pilot.test.js:1977:10)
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
# duration_ms 1686.188675
```

### Real-machine helper mutation (exit 1, expected)

```text
TAP version 13
# machine service listening on 127.0.0.1:37977
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=3 outcome=terminal-refusal
# Subtest: live restart follows the real machine switch in both directions
not ok 1 - live restart follows the real machine switch in both directions
  ---
  duration_ms: 2791.204083
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w72/viewer/test/app-native-pilot.test.js:1893:1'
  failureType: 'testCodeFailure'
  error: 'required native launch unavailable'
  code: 'ERR_TEST_FAILURE'
  stack: |-
    appError (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w72/viewer/app/state.js:16:17)
    /home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w72/viewer/app/machine-client.js:91:23
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Hub.call (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w72/viewer/app/hub.js:382:20)
    async startOnMachine (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w72/viewer/app/sessions.js:506:15)
    async startSessionAttempt (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w72/viewer/app/sessions.js:1504:19)
    async Object.startSession (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w72/viewer/app/sessions.js:1185:12)
    async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w72/viewer/test/app-native-pilot.test.js:1986:18)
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
# duration_ms 2913.206311
```

### Handover gate attempt 1 (exit 1)

```text
TAP version 13
# machine service listening on 127.0.0.1:35647
# Subtest: restarts and handovers follow the real machine switch in both directions
not ok 1 - restarts and handovers follow the real machine switch in both directions
  ---
  duration_ms: 5485.341905
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w72/viewer/test/app-native-pilot.test.js:1893:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:
    
    false !== true
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: true
  actual: false
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w72/viewer/test/app-native-pilot.test.js:2049:10)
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
# duration_ms 5613.831465
```

### Handover gate attempt 2 with diagnostics (exit 1)

```text
TAP version 13
# machine service listening on 127.0.0.1:39301
# handover fixture diagnostic {"selected":false,"reason":"no gpt account has room","hasInstance":true,"hasGeneration":true,"ready":true,"ended":true,"active":false}
# Subtest: restarts and handovers follow the real machine switch in both directions
not ok 1 - restarts and handovers follow the real machine switch in both directions
  ---
  duration_ms: 4981.154582
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w72/viewer/test/app-native-pilot.test.js:1893:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:
    
    false !== true
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: true
  actual: false
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w72/viewer/test/app-native-pilot.test.js:2052:10)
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
# duration_ms 5115.902553
```

### Test picker: `node test-support/pick-tests.js --base 8da3b7a0a9aecdd4f0a775d1676741a85652d921` (exit 0)

```text
node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node -- viewer/test/app-activity.test.js viewer/test/app-agy-balancer.test.js viewer/test/app-agy-succession.test.js viewer/test/app-archive-confirmed-gaps.test.js viewer/test/app-balancer.test.js viewer/test/app-codex-missed-turn-end.test.js viewer/test/app-codex-stop.test.js viewer/test/app-compaction.test.js viewer/test/app-comparison-fallback.test.js viewer/test/app-comparison-launch-integration.test.js viewer/test/app-comparison-launch.test.js viewer/test/app-comparison-publication-integration.test.js viewer/test/app-comparison-verifier-delivery.test.js viewer/test/app-comparison-workflow-integration.test.js viewer/test/app-durable-delivery-admission.test.js viewer/test/app-durable-lead-delivery.test.js viewer/test/app-ended.test.js viewer/test/app-follow-through-http.test.js viewer/test/app-follow-through-publication.test.js viewer/test/app-follow-through-quota.test.js viewer/test/app-follow-through-restart.test.js viewer/test/app-follow-through.test.js viewer/test/app-follow-up-recovery.test.js viewer/test/app-handoff-restart.test.js viewer/test/app-handoff.test.js viewer/test/app-hub-delivery.test.js viewer/test/app-hub-planning-typing.test.js viewer/test/app-hub-runtime.test.js viewer/test/app-idle-backstop.test.js viewer/test/app-internal-agents.test.js viewer/test/app-kimi-hub.test.js viewer/test/app-lead-messages.test.js viewer/test/app-lead-receipt-limits.test.js viewer/test/app-lead-succession-init.test.js viewer/test/app-lead-succession-routing.test.js viewer/test/app-lead-succession.test.js viewer/test/app-live-restart.test.js viewer/test/app-message-start-core.test.js viewer/test/app-message-start-recovery.test.js viewer/test/app-message-start.test.js viewer/test/app-native-history.test.js viewer/test/app-native-pilot.test.js viewer/test/app-native-special.test.js viewer/test/app-new-thread.test.js viewer/test/app-openrouter-hub.test.js viewer/test/app-planning-remote-single.test.js viewer/test/app-planning-split.test.js viewer/test/app-polling-index.test.js viewer/test/app-post-verify.test.js viewer/test/app-project-delegation.test.js viewer/test/app-project-follow-delivery.test.js viewer/test/app-project-follow-recovery.test.js viewer/test/app-project-lead-helpers.test.js viewer/test/app-project-lead-parity.test.js viewer/test/app-project-schedule-delivery.test.js viewer/test/app-project-schedule-e2e.test.js viewer/test/app-project-tools-card.test.js viewer/test/app-queue-watchdog.test.js viewer/test/app-quiet.test.js viewer/test/app-remove-project.test.js viewer/test/app-repo-law.test.js viewer/test/app-report-retry.test.js viewer/test/app-restart-queue.test.js viewer/test/app-restart-routing.test.js viewer/test/app-round-start.test.js viewer/test/app-rounds.test.js viewer/test/app-scan-hot-paths.test.js viewer/test/app-session-history.test.js viewer/test/app-shared-tools-setting.test.js viewer/test/app-succession-policy.test.js viewer/test/app-switch.test.js viewer/test/app-verification-options.test.js viewer/test/assistant.test.js viewer/test/branch-name.test.js viewer/test/char-hub-dispatch.test.js viewer/test/multi-repo-projects.test.js viewer/test/project-lead-handoffs.test.js viewer/test/project-lead.test.js viewer/test/report-default.test.js viewer/test/start-problems.test.js viewer/test/wc-cli.test.js
node test-support/supervised-run.js --timeout-ms 3600000 --label viewer-browser -- node test-support/cached-run.js --suite viewer-browser -- viewer/test/app-assistant-popup.spec.js viewer/test/app-message-start.spec.js viewer/test/app-project-lead.spec.js viewer/test/app-send-now.spec.js
node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine -- machine/test/lead-input.test.js machine/test/name-guard.test.js machine/test/session-compaction.test.js machine/test/switch-http.test.js
```

## Choices

- `start-problems.js`: absent switch status yields no protocol requirement.
- `sessions.js`: a live terminal lead other than the named predecessor prevents attaching `resume_plan`, even if an earlier terminal lead stopped.
- `sessions.js`: retain sanitized error data during uncertain replies and clear it on a later successful receipt.
- `app-native-pilot.test.js`: track fake tmux session names inside this test, and commit a fixture plan in the temporary checkout so the replacement can start a mapper.
- `app-native-pilot.test.js`: gated switch tests inspect actual replacement starts without asserting gate initialization completes.
- `app-native-special.test.js`: add the switch field to the existing native status stand-in.
- `start-problems.test.js`, `app-live-restart.test.js`, `app-lead-succession.test.js`: use stand-ins to exercise the complete failure-code and status matrix.
