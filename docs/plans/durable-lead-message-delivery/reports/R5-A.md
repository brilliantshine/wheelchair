# R5-A report

`viewer/app/sessions.js` now requires a fresh, unambiguous exact original listing with `running: false` under the thread lock before receipt-dependent stop transitions, poll-dead retirement, and later reconciliation. Failed or uncertain confirmation leaves the live state and legacy hold intact. `viewer/test/app-durable-lead-delivery.test.js` exercises the real failed-kill MachineService response, unavailable and malformed listings, zero Archive cleanup, and successful confirmed stop. No machine change was needed.

The Kimi Archive assertion fails identically with original sessions.js. The unchanged machine accounts test fails alone on extra Claude StopFailure metadata. No other machine suite failures occurred.

## Choices

- `sessions.js`: require exactly one matching listing entry with explicit `running: false`; missing, duplicated, and unknown entries cannot prove the original pane stopped.
- `sessions.js`: apply the same proof to poll-dead and reconciliation, so they cannot bypass stop admission.
- Regression fixture: use real MachineService with a failed tmux kill and inject listing failures, then verify the positive stop path.

## Validation

### Regression, after deliberate removal of stop guard (expected failure)

`node --test --test-name-pattern=R5-A viewer/test/app-durable-lead-delivery.test.js` — exit 1

```
TAP version 13
# Subtest: R5-A: stop requires exact independent evidence before releasing a legacy turn
not ok 1 - R5-A: stop requires exact independent evidence before releasing a legacy turn
  ---
  duration_ms: 102.315087
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-w39/viewer/test/app-durable-lead-delivery.test.js:1837:1'
  failureType: 'testCodeFailure'
  error: 'Missing expected rejection.'
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected:
    status: 409
  operator: 'rejects'
  stack: |-
    async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-w39/viewer/test/app-durable-lead-delivery.test.js:1867:7)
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
# duration_ms 180.144356
```

### Restored focused regression

`node --test --test-name-pattern=R5-A viewer/test/app-durable-lead-delivery.test.js` — exit 0

```
TAP version 13
# Subtest: R5-A: stop requires exact independent evidence before releasing a legacy turn
ok 1 - R5-A: stop requires exact independent evidence before releasing a legacy turn
  ---
  duration_ms: 155.596793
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
# duration_ms 265.533795
```

### Hub stop and restart

`node --test viewer/test/app-durable-lead-delivery.test.js viewer/test/app-live-restart.test.js viewer/test/app-project-lead.test.js` — exit 0

```
ok 48 - early limit-hit hook before adoption records limit/turn evidence without requesting switch, while post-adoption limit-hit can switch
  ---
  duration_ms: 251.483534
  type: 'test'
  ...
# Subtest: R2: exact retirement only settles on retired confirmation; 401 and unknown preserve pending phase, queue, and guards until confirmed
ok 49 - R2: exact retirement only settles on retired confirmation; 401 and unknown preserve pending phase, queue, and guards until confirmed
  ---
  duration_ms: 330.03054
  type: 'test'
  ...
# Subtest: R3: maintenance retires permanently disconnected launch during unanswered POST before reply, while temporary removal pause resumes same instance
ok 50 - R3: maintenance retires permanently disconnected launch during unanswered POST before reply, while temporary removal pause resumes same instance
  ---
  duration_ms: 337.437519
  type: 'test'
  ...
# Subtest: R3: removal marker published during delayed eligibility read does not retire and resumes same identity
ok 51 - R3: removal marker published during delayed eligibility read does not retire and resumes same identity
  ---
  duration_ms: 175.919003
  type: 'test'
  ...
# Subtest: R4: re-observes machine capability and commit gate before first stop after removal pause; dispatched stop recovery keeps identity
ok 52 - R4: re-observes machine capability and commit gate before first stop after removal pause; dispatched stop recovery keeps identity
  ---
  duration_ms: 170.588021
  type: 'test'
  ...
# Subtest: R5: before-dispatch cancellation holds queue when current lead changed or admission lost, and resumes on ordinary refusal when original is current
ok 53 - R5: before-dispatch cancellation holds queue when current lead changed or admission lost, and resumes on ordinary refusal when original is current
  ---
  duration_ms: 12.452846
  type: 'test'
  ...
# Subtest: R8: before-dispatch cancellation clears restart_hold while retaining queue, preserves Take back, allows absence-based liveness and stopped-lead retry in order
ok 54 - R8: before-dispatch cancellation clears restart_hold while retaining queue, preserves Take back, allows absence-based liveness and stopped-lead retry in order
  ---
  duration_ms: 163.714603
  type: 'test'
  ...
# Subtest: R9: newer ended lead superseding original between acceptance and first dispatch prevents stop, launch, and outgoing delivery; dispatched stop still reconciles original
ok 55 - R9: newer ended lead superseding original between acceptance and first dispatch prevents stop, launch, and outgoing delivery; dispatched stop still reconciles original
  ---
  duration_ms: 16.282022
  type: 'test'
  ...
# Subtest: R10: retry of previously recorded stop keeps reconciliation pending and queue held on 401 and 409 then continues same attempt; direct first-dispatch 401 and 409 settle
ok 56 - R10: retry of previously recorded stop keeps reconciliation pending and queue held on 401 and 409 then continues same attempt; direct first-dispatch 401 and 409 settle
  ---
  duration_ms: 187.382204
  type: 'test'
  ...
# Subtest: R13: inconclusive 401 inspect keeps exact replacement pending with holds and adopts same identity when auth recovers
ok 57 - R13: inconclusive 401 inspect keeps exact replacement pending with holds and adopts same identity when auth recovers
  ---
  duration_ms: 346.267505
  type: 'test'
  ...
# Subtest: R14: provider-scoped permission checks preserve adoption on unrelated setting flip, retire on selected setting change, and hold for read-only recovery
ok 58 - R14: provider-scoped permission checks preserve adoption on unrelated setting flip, retire on selected setting change, and hold for read-only recovery
  ---
  duration_ms: 554.262718
  type: 'test'
  ...
# Subtest: R17: GET /agents exposes public restart_history for superseded first attempt without leaking internals
ok 59 - R17: GET /agents exposes public restart_history for superseded first attempt without leaking internals
  ---
  duration_ms: 377.977362
  type: 'test'
  ...
1..59
# tests 59
# suites 0
# pass 59
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 8183.268775
```

### Expanded Hub and Archive

`node --test viewer/test/app-durable-lead-delivery.test.js viewer/test/app-live-restart.test.js viewer/test/app-project-lead.test.js viewer/test/app-kimi-archive.test.js viewer/test/app-uploads-archive.test.js` — exit 1

```
  ...
# Subtest: R5: before-dispatch cancellation holds queue when current lead changed or admission lost, and resumes on ordinary refusal when original is current
ok 54 - R5: before-dispatch cancellation holds queue when current lead changed or admission lost, and resumes on ordinary refusal when original is current
  ---
  duration_ms: 15.160444
  type: 'test'
  ...
# Subtest: R8: before-dispatch cancellation clears restart_hold while retaining queue, preserves Take back, allows absence-based liveness and stopped-lead retry in order
ok 55 - R8: before-dispatch cancellation clears restart_hold while retaining queue, preserves Take back, allows absence-based liveness and stopped-lead retry in order
  ---
  duration_ms: 210.320841
  type: 'test'
  ...
# Subtest: R9: newer ended lead superseding original between acceptance and first dispatch prevents stop, launch, and outgoing delivery; dispatched stop still reconciles original
ok 56 - R9: newer ended lead superseding original between acceptance and first dispatch prevents stop, launch, and outgoing delivery; dispatched stop still reconciles original
  ---
  duration_ms: 16.166891
  type: 'test'
  ...
# Subtest: R10: retry of previously recorded stop keeps reconciliation pending and queue held on 401 and 409 then continues same attempt; direct first-dispatch 401 and 409 settle
ok 57 - R10: retry of previously recorded stop keeps reconciliation pending and queue held on 401 and 409 then continues same attempt; direct first-dispatch 401 and 409 settle
  ---
  duration_ms: 218.30754
  type: 'test'
  ...
# Subtest: R13: inconclusive 401 inspect keeps exact replacement pending with holds and adopts same identity when auth recovers
ok 58 - R13: inconclusive 401 inspect keeps exact replacement pending with holds and adopts same identity when auth recovers
  ---
  duration_ms: 367.93585
  type: 'test'
  ...
# Subtest: R14: provider-scoped permission checks preserve adoption on unrelated setting flip, retire on selected setting change, and hold for read-only recovery
ok 59 - R14: provider-scoped permission checks preserve adoption on unrelated setting flip, retire on selected setting change, and hold for read-only recovery
  ---
  duration_ms: 619.832138
  type: 'test'
  ...
# Subtest: R17: GET /agents exposes public restart_history for superseded first attempt without leaking internals
ok 60 - R17: GET /agents exposes public restart_history for superseded first attempt without leaking internals
  ---
  duration_ms: 348.131409
  type: 'test'
  ...
# machine service listening on 127.0.0.1:37717
# Subtest: archive through the hub cancels a stalled upload to the real machine
ok 61 - archive through the hub cancels a stalled upload to the real machine
  ---
  duration_ms: 7886.781149
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42843
# Subtest: a lead still waiting takes uploads on the real machine
ok 62 - a lead still waiting takes uploads on the real machine
  ---
  duration_ms: 821.026114
  type: 'test'
  ...
# machine service listening on 127.0.0.1:45137
# Subtest: a lead still starting takes uploads on the real machine
ok 63 - a lead still starting takes uploads on the real machine
  ---
  duration_ms: 705.675682
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44703
# Subtest: archiving an unopened saved stub removes its machine uploads
ok 64 - archiving an unopened saved stub removes its machine uploads
  ---
  duration_ms: 335.405881
  type: 'test'
  ...
1..64
# tests 64
# suites 0
# pass 63
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 12523.218552
```

### Kimi Archive alone

`node --test viewer/test/app-kimi-archive.test.js` — exit 1

```
TAP version 13
# Subtest: archive stays open while a fatal stop is pending, then retries successfully
not ok 1 - archive stays open while a fatal stop is pending, then retries successfully
  ---
  duration_ms: 18.487026
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-w39/viewer/test/app-kimi-archive.test.js:10:1'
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
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-w39/viewer/test/app-kimi-archive.test.js:31:10)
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
# duration_ms 104.25724
```

### Kimi Archive with original sessions.js

`node --test viewer/test/app-kimi-archive.test.js` — exit 1

```
TAP version 13
# Subtest: archive stays open while a fatal stop is pending, then retries successfully
not ok 1 - archive stays open while a fatal stop is pending, then retries successfully
  ---
  duration_ms: 18.376174
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-w39/viewer/test/app-kimi-archive.test.js:10:1'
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
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-w39/viewer/test/app-kimi-archive.test.js:31:10)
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
# duration_ms 97.117642
```

### Machine suite

`bash machine/test/run.sh` — exit 1

```
ok 1343 - archive waits once for a final sync and retains a failed copy
  ---
  duration_ms: 624.456542
  type: 'test'
  ...
# Subtest: sweep reconciles a dead lead with no apps
ok 1344 - sweep reconciles a dead lead with no apps
  ---
  duration_ms: 893.22008
  type: 'test'
  ...
# Subtest: sweep marks dead app copies and reconciles a shared thread worktree after a worker registered
ok 1345 - sweep marks dead app copies and reconciles a shared thread worktree after a worker registered
  ---
  duration_ms: 1194.223744
  type: 'test'
  ...
# Subtest: tracker close callback marks the copy used
ok 1346 - tracker close callback marks the copy used
  ---
  duration_ms: 488.346838
  type: 'test'
  ...
# Subtest: sessions sharing a worktree share the copy and Windows tool use triggers stop sync
ok 1347 - sessions sharing a worktree share the copy and Windows tool use triggers stop sync
  ---
  duration_ms: 824.19288
  type: 'test'
  ...
# Subtest: archive deletes copies while retaining conflict refs
ok 1348 - archive deletes copies while retaining conflict refs
  ---
  duration_ms: 962.460872
  type: 'test'
  ...
# Subtest: cleanup removes a vanished linked worktree copy without a reconcile
ok 1349 - cleanup removes a vanished linked worktree copy without a reconcile
  ---
  duration_ms: 542.610284
  type: 'test'
  ...
# Subtest: info reports a PowerShell startup failure and environment names are case insensitive
ok 1350 - info reports a PowerShell startup failure and environment names are case insensitive
  ---
  duration_ms: 0.988193
  type: 'test'
  ...
# Subtest: launch and restart mark existing copies used and recover only live copies
ok 1351 - launch and restart mark existing copies used and recover only live copies
  ---
  duration_ms: 6.499933
  type: 'test'
  ...
# Subtest: launch marking causes a final reconcile after readying
ok 1352 - launch marking causes a final reconcile after readying
  ---
  duration_ms: 910.229778
  type: 'test'
  ...
# Subtest: without launch marking, readying does not cause a final reconcile
ok 1353 - without launch marking, readying does not cause a final reconcile
  ---
  duration_ms: 459.260255
  type: 'test'
  ...
# Subtest: restart recovery tracks a live lead and reconciles on stop
ok 1354 - restart recovery tracks a live lead and reconciles on stop
  ---
  duration_ms: 792.521998
  type: 'test'
  ...
1..1354
# tests 1354
# suites 0
# pass 1351
# fail 1
# cancelled 0
# skipped 2
# todo 0
# duration_ms 158950.365776
```

### Machine accounts alone

`node --test machine/test/accounts.test.js` — exit 1

```
    error: 'broken'
  actual:
    type: 'turn-failed'
    error: 'broken'
    payload:
      hook_event_name: 'StopFailure'
      error: 'broken'
  operator: 'deepStrictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-w39/machine/test/accounts.test.js:42:10)
    Test.runInAsyncScope (node:async_hooks:214:14)
    Test.run (node:internal/test_runner/test:1047:25)
    Test.processPendingSubtests (node:internal/test_runner/test:744:18)
    Test.postRun (node:internal/test_runner/test:1173:19)
    Test.run (node:internal/test_runner/test:1101:12)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# Subtest: captured login screens parse wrapped URLs and device codes
ok 5 - captured login screens parse wrapped URLs and device codes
  ---
  duration_ms: 0.905695
  type: 'test'
  ...
# Subtest: seed links instruction files and preserves existing Codex configuration
ok 6 - seed links instruction files and preserves existing Codex configuration
  ---
  duration_ms: 0.808649
  type: 'test'
  ...
# Subtest: Codex maps both quota windows and reached flag
ok 7 - Codex maps both quota windows and reached flag
  ---
  duration_ms: 0.314342
  type: 'test'
  ...
# Subtest: Antigravity screens, hooks, binding and command
ok 8 - Antigravity screens, hooks, binding and command
  ---
  duration_ms: 3.83649
  type: 'test'
  ...
# Subtest: Antigravity hooks merge atomically and reject invalid JSON
ok 9 - Antigravity hooks merge atomically and reject invalid JSON
  ---
  duration_ms: 1.640794
  type: 'test'
  ...
# Subtest: Antigravity hook spools using the session environment
ok 10 - Antigravity hook spools using the session environment
  ---
  duration_ms: 181.991452
  type: 'test'
  ...
# Subtest: Claude idle usage parses windows, resets and rollover
ok 11 - Claude idle usage parses windows, resets and rollover
  ---
  duration_ms: 13.742808
  type: 'test'
  ...
# Subtest: Codex idle usage maps rate limit response
ok 12 - Codex idle usage maps rate limit response
  ---
  duration_ms: 0.627302
  type: 'test'
  ...
# Subtest: Antigravity usage parses Gemini model limits and ignores epoch resets
ok 13 - Antigravity usage parses Gemini model limits and ignores epoch resets
  ---
  duration_ms: 0.453068
  type: 'test'
  ...
1..13
# tests 13
# suites 0
# pass 12
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 290.799963
```

Failure detail:

```
not ok 34 - archive stays open while a fatal stop is pending, then retries successfully
  ---
  duration_ms: 137.399822
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-w39/viewer/test/app-kimi-archive.test.js:10:1'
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
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-w39/viewer/test/app-kimi-archive.test.js:31:10)
    async Test.run (node:internal/test_runner/test:1054:7)
    async startSubtestAfterBootstrap (node:internal/test_runner/harness:296:3)
  ...
# Subtest: a confirmed live restart settles protected recovery for the stopped lead
ok 35 - a confirmed live restart settles protected recovery for the stopped lead
  ---
  duration_ms: 1192.484739
  type: 'test'
  ...
# Subtest: target, attempt_id validation, stale replay, and compatibility before disturbing outgoing lead
ok 36 - target, attempt_id validation, stale replay, and compatibility before disturbing outgoing lead
  ---
  duration_ms: 3831.543748
```

Failure detail:

```
21:not ok 4 - Claude failure hooks and status line survive an offline service
22-  ---
23-  duration_ms: 1.235347
24-  type: 'test'
25-  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-w39/machine/test/accounts.test.js:39:1'
26-  failureType: 'testCodeFailure'
27-  error: |-
28-    Expected values to be strictly deep-equal:
29-    + actual - expected
30-    
31-      {
32-        error: 'broken',
33-    +   payload: {
34-    +     error: 'broken',
35-    +     hook_event_name: 'StopFailure'
36-    +   },
37-    +   transcript_path: undefined,
38-        type: 'turn-failed'
39-      }
40-    
41-  code: 'ERR_ASSERTION'
42:  name: 'AssertionError'
43-  expected:
44-    type: 'turn-failed'
45-    error: 'broken'
46-  actual:
47-    type: 'turn-failed'
48-    error: 'broken'
49-    payload:
50-      hook_event_name: 'StopFailure'
51-      error: 'broken'
52-  operator: 'deepStrictEqual'
53-  stack: |-
54-    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-w39/machine/test/accounts.test.js:42:10)
55-    Test.runInAsyncScope (node:async_hooks:214:14)
56-    Test.run (node:internal/test_runner/test:1047:25)
57-    Test.processPendingSubtests (node:internal/test_runner/test:744:18)
58-    Test.postRun (node:internal/test_runner/test:1173:19)
59-    Test.run (node:internal/test_runner/test:1101:12)
60-    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
61-  ...
62-# Subtest: captured login screens parse wrapped URLs and device codes
63-ok 5 - captured login screens parse wrapped URLs and device codes
64-  ---
65-  duration_ms: 0.712665
66-  type: 'test'
67-  ...
68-# Subtest: seed links instruction files and preserves existing Codex configuration
69-ok 6 - seed links instruction files and preserves existing Codex configuration
70-  ---
71-  duration_ms: 0.660185
72-  type: 'test'
--
8457:# machine: wslpath failed: Error: spawnSync wslpath ENOENT
8458-# Subtest: WSL Claude writes wrapped config and waiting before tmux; stop removes both
8459-ok 1318 - WSL Claude writes wrapped config and waiting before tmux; stop removes both
8460-  ---
8461-  duration_ms: 80.032874
8462-  type: 'test'
8463-  ...
8464:# machine: wslpath failed: Error: spawnSync wslpath ENOENT
8465-# Subtest: tmux failure removes both files and late readying cannot recreate them
8466-ok 1319 - tmux failure removes both files and late readying cannot recreate them
8467-  ---
8468-  duration_ms: 69.706531
8469-  type: 'test'
8470-  ...
8471:# machine: wslpath failed: Error: spawnSync wslpath ENOENT
8472-# Subtest: cancelled start removes both files and late readying cannot recreate them
8473-ok 1320 - cancelled start removes both files and late readying cannot recreate them
8474-  ---
8475-  duration_ms: 64.082046
8476-  type: 'test'
8477-  ...
8478-# Subtest: folder entries detect symlinked Windows programs and carry proxy options
8479-ok 1321 - folder entries detect symlinked Windows programs and carry proxy options
8480-  ---
8481-  duration_ms: 19.408111
8482-  type: 'test'
8483-  ...
8484:# machine: wslpath failed: Error: spawnSync wslpath ENOENT
8485-# Subtest: folder servers and scripts receive Windows wiring at service launch
8486-ok 1322 - folder servers and scripts receive Windows wiring at service launch
8487-  ---
8488-  duration_ms: 88.769571
8489-  type: 'test'
8490-  ...
8491-# Subtest: Windows HTTP folder tools forward without WSL interop
8492-ok 1323 - Windows HTTP folder tools forward without WSL interop
8493-  ---
8494-  duration_ms: 38.742872
8495-  type: 'test'
8496-  ...
8497-# Subtest: keyed Windows bridge waits for readiness and forwards environment names
8498-ok 1324 - keyed Windows bridge waits for readiness and forwards environment names
8499-  ---
8500-  duration_ms: 188.239432
8501-  type: 'test'
8502-  ...
8503-# Subtest: keyed folder entries forward Windows variables and omit the tool-list cache
8504-ok 1325 - keyed folder entries forward Windows variables and omit the tool-list cache
8505-  ---
8506-  duration_ms: 19.619836
8507-  type: 'test'
8508-  ...
8509-# Subtest: keyed unwrapped Windows launcher forwards declared names through WSLENV
8510-ok 1326 - keyed unwrapped Windows launcher forwards declared names through WSLENV
8511-  ---
8512-  duration_ms: 78.576375
8513-  type: 'test'
8514-  ...
```

