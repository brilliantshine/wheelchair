# T1d — message start safety fixtures and redraw window

## Cause

The post-Enter check in `machine/lib/message-start.js` inspected the composer once at 150 ms. A slow terminal redraw could still show the submitted text at that instant; the controller owns this observation and now follows it for a bounded interval. The service controller construction lacked a way to inject the new limit into route fixtures, so it now forwards the optional setting without duplicating the default.

## Changes

- `machine/test/message-start-core.test.js` and `machine/test/message-start-evidence.test.js`: model actual client activity when a different draft is meant to be foreign; preserve the key-count and settlement assertions. Apply the new window and custody results.
- `machine/service.js:4210`: forward `messageStartEnterClearTimeoutMs` into the existing controller construction, with the default remaining in the controller. This is the only service edit and should be merged with the concurrent service work.
- `machine/lib/message-start.js`: sample every 150 ms for up to one second after Enter, stopping on proof, working, or an empty composer; report retained owned text at the deadline. The existing polling clock and sleep are injectable, as is the limit.
- `machine/test/message-start.test.js`: verify a redraw at 450 ms with one Enter; use a virtual clock and short injected limit to verify ignored Enter reaches its deadline.
- `machine/test/message-start-own-paste.test.js`: remove the two unused local declarations in tests 3 and 15.

## Thirteen changed tests

The Spec references are section 2, Machine items. All ten foreign-draft core fixtures now raise client activity after the paste; the evidence fixture does so through the simulated tmux response. Each retained `foreign_text` assertion now describes a genuinely foreign draft under item 1.

| # | Test and file | Old assertion or fixture → new | Spec item | Safety still proved |
|---|---|---|---|---|
| 1 | `unavailable, provider queue, stop and unverified never permit unsafe retry` — core | `unavailable` after first sample → `watching`, then `unavailable` after the configured window | 7 | Provider queue, stopped and unverified cases still fence retries. |
| 2 | `a blocked Codex draft keeps the screen and transcript guards on retry and after stop` — core | Different text alone → different text with client activity | 1 | Foreign retry is refused, unavailable scan and stopped chain send no retry keys. |
| 3 | `S3: manual Enter after foreign_text settles started once with zero retry keys` — core | Different text alone → client activity plus different text | 1 | One started event, no retry keys. |
| 4 | `S3: manual Enter after not_ready with no_keys false settles started once with zero retry keys` — core | Post-paste `not_ready` → `paste_pending` | 3 | The possible paste remains in custody, one settlement, zero retry keys. |
| 5 | `S3: authorized user retry scans previous possible pastes and settles once with zero retry keys` — core | Different text alone → client activity plus different text | 1 | Earlier start settles once and retry sends no keys. |
| 6 | `S3: replaced pane does not acquire pre-Enter proof from old pane or settle another queue entry` — core | Different text alone → client activity plus different text | 1 | Old pane stays blocked and another chain proceeds independently. |
| 7 | `S3: unavailable transcript or missing boundary on recoverable pre-Enter attempt withholds retry` — core | Both different-text fixtures gain client activity | 1 | Both unsafe scans withhold all retry keys. |
| 8 | `S3: provider_queued on previous potentially pasted attempt retains message and withholds retry` — core | Different text alone → client activity plus different text | 1 | Queued evidence retains the message with no retry keys. |
| 9 | `S3: complete bound scan with no_match permits authorized retry within composer checks` — core | First different draft gains client activity | 1 | Complete no-match and empty composer are needed before the one re-paste; exact key sequence remains. |
| 10 | `S3: non-opt-in connector (canRecoverDraft false) does not acquire pre-Enter proof` — core | First draft gains client activity; retry `watching` → `started` because its own evidence proves a start | 1, 2 | Original attempt stays blocked; exact paste and Enter counts remain. |
| 11 | `S3 regression 1: replacement pane with inaccessible possible paste withholds retry` — core | Different text alone → client activity plus different text | 1 | Replaced pane gets zero retry keys. |
| 12 | `S3 regression 3: non-opt-in connector permits retry after possible paste` — core | First different draft gains client activity | 1 | Non-opt-in retry still performs exactly one paste and Enter on replacement. |
| 13 | `S3 regression 4: service withholds replacement retry after old-pane manual start` — evidence | Different rendering alone → simulated increased client activity and different text | 1 | Replaced pane gets zero retry paste/Enter calls and no false started verdict. |

The file abbreviations are `machine/test/message-start-core.test.js` and `machine/test/message-start-evidence.test.js`. Part 2's numbered test is `After Enter a delayed redraw clears at 450 ms without a second Enter` in `machine/test/message-start.test.js`; its deadline companion extends `ignored Enter is pending immediately, while a working agent suppresses it`. Part 3 removes declarations in tests `3. Slow echo (400 ms) -> Enter sent after landed; never echoes -> paste_unconfirmed, no Enter, no_keys false, action paste` and `15. Paste lands after land timeout -> paste_unconfirmed; next automatic attempt -> enter_only continuation` in `machine/test/message-start-own-paste.test.js`.

## Documentation for T5

The earlier T1a report identifies `docs/guide/threads.md`'s continuity description as stale and `machine/API.md`'s ordinary message start section as missing custody and evidence semantics. This task also adds the bounded post-Enter redraw wait to the API behavior; no additional explicit facts in the guide, protocol, routers or API docs were found to be made false by this task.

## Choices

- `message-start.js`: poll at the deadline even when the remaining interval is shorter than 150 ms, so the observation window is bounded at one second.
- `message-start.test.js`: extend the existing working-agent test with a virtual 300 ms ignored-Enter deadline assertion, including paste and Enter counts.
- `message-start-core.test.js`: keep the new attempt's proven-start result in the non-opt-in connector test, and separately assert the original attempt stays blocked.
- `machine/service.js` and route fixtures: the lead approved forwarding only the optional timeout inside the controller construction; the two ignored-Enter route fixtures use a zero-length limit, while a virtual-clock controller case checks the real one-second default.

## Validation

Each suite was logged separately in a session scratch directory. Mutation runs deliberately changed the source and the source was restored before validation. The two initial focused failures and their fixes are included below.

The first part-1 failure was `S3: non-opt-in connector (canRecoverDraft false) does not acquire pre-Enter proof`: `actual started`, `expected watching`. The retry itself had entered and its evidence proved the start.

### First part-1 gate: `node --test machine/test/message-start-core.test.js machine/test/message-start-evidence.test.js` (exit 1; the retry itself proved a start)

```text
  stack: |-
    TestContext.<anonymous> (machine/test/message-start-core.test.js:396:10)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# Subtest: S3 regression 1: replacement pane with inaccessible possible paste withholds retry
ok 21 - S3 regression 1: replacement pane with inaccessible possible paste withholds retry
  ---
  duration_ms: 27.550846
  type: 'test'
  ...
# Subtest: S3 regression 2: untouched original attempt permits retry on replacement pane
ok 22 - S3 regression 2: untouched original attempt permits retry on replacement pane
  ---
  duration_ms: 152.347468
  type: 'test'
  ...
# Subtest: S3 regression 3: non-opt-in connector permits retry after possible paste
ok 23 - S3 regression 3: non-opt-in connector permits retry after possible paste
  ---
  duration_ms: 161.639511
  type: 'test'
  ...
# Subtest: codex: complete bounded evidence survives pane replacement and rejects damage
ok 24 - codex: complete bounded evidence survives pane replacement and rejects damage
  ---
  duration_ms: 20.866783
  type: 'test'
  ...
# Subtest: agy: complete bounded evidence survives pane replacement and rejects damage
ok 25 - agy: complete bounded evidence survives pane replacement and rejects damage
  ---
  duration_ms: 2.94705
  type: 'test'
  ...
# Subtest: kimi: complete bounded evidence survives pane replacement and rejects damage
ok 26 - kimi: complete bounded evidence survives pane replacement and rejects damage
  ---
  duration_ms: 5.849474
  type: 'test'
  ...
# Subtest: claude: complete bounded evidence survives pane replacement and rejects damage
ok 27 - claude: complete bounded evidence survives pane replacement and rejects damage
  ---
  duration_ms: 2.856025
  type: 'test'
  ...
# Subtest: Claude: exact queue admission, consumption and tab mismatch
ok 28 - Claude: exact queue admission, consumption and tab mismatch
  ---
  duration_ms: 1.902117
  type: 'test'
  ...
# Subtest: Claude: validated absence binds a later transcript
ok 29 - Claude: validated absence binds a later transcript
  ---
  duration_ms: 4.038321
  type: 'test'
  ...
# Subtest: watch contract excludes Pi and rejects invalid UTF-8 and replacement
ok 30 - watch contract excludes Pi and rejects invalid UTF-8 and replacement
  ---
  duration_ms: 0.929091
  type: 'test'
  ...
# Subtest: S3 regression 4: service withholds replacement retry after old-pane manual start
ok 31 - S3 regression 4: service withholds replacement retry after old-pane manual start
  ---
  duration_ms: 62.028752
  type: 'test'
  ...
1..31
# tests 31
# suites 0
# pass 30
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 8455.00853
```

### Part-1 gate after correcting the retry assertion: same command (exit 0)

```text
ok 20 - S3: non-opt-in connector (canRecoverDraft false) does not acquire pre-Enter proof
  ---
  duration_ms: 167.543804
  type: 'test'
  ...
# Subtest: S3 regression 1: replacement pane with inaccessible possible paste withholds retry
ok 21 - S3 regression 1: replacement pane with inaccessible possible paste withholds retry
  ---
  duration_ms: 6.34874
  type: 'test'
  ...
# Subtest: S3 regression 2: untouched original attempt permits retry on replacement pane
ok 22 - S3 regression 2: untouched original attempt permits retry on replacement pane
  ---
  duration_ms: 155.013633
  type: 'test'
  ...
# Subtest: S3 regression 3: non-opt-in connector permits retry after possible paste
ok 23 - S3 regression 3: non-opt-in connector permits retry after possible paste
  ---
  duration_ms: 155.404341
  type: 'test'
  ...
# Subtest: codex: complete bounded evidence survives pane replacement and rejects damage
ok 24 - codex: complete bounded evidence survives pane replacement and rejects damage
  ---
  duration_ms: 20.945545
  type: 'test'
  ...
# Subtest: agy: complete bounded evidence survives pane replacement and rejects damage
ok 25 - agy: complete bounded evidence survives pane replacement and rejects damage
  ---
  duration_ms: 2.98403
  type: 'test'
  ...
# Subtest: kimi: complete bounded evidence survives pane replacement and rejects damage
ok 26 - kimi: complete bounded evidence survives pane replacement and rejects damage
  ---
  duration_ms: 7.94965
  type: 'test'
  ...
# Subtest: claude: complete bounded evidence survives pane replacement and rejects damage
ok 27 - claude: complete bounded evidence survives pane replacement and rejects damage
  ---
  duration_ms: 7.561635
  type: 'test'
  ...
# Subtest: Claude: exact queue admission, consumption and tab mismatch
ok 28 - Claude: exact queue admission, consumption and tab mismatch
  ---
  duration_ms: 7.5843
  type: 'test'
  ...
# Subtest: Claude: validated absence binds a later transcript
ok 29 - Claude: validated absence binds a later transcript
  ---
  duration_ms: 9.965234
  type: 'test'
  ...
# Subtest: watch contract excludes Pi and rejects invalid UTF-8 and replacement
ok 30 - watch contract excludes Pi and rejects invalid UTF-8 and replacement
  ---
  duration_ms: 0.982413
  type: 'test'
  ...
# Subtest: S3 regression 4: service withholds replacement retry after old-pane manual start
ok 31 - S3 regression 4: service withholds replacement retry after old-pane manual start
  ---
  duration_ms: 71.991502
  type: 'test'
  ...
1..31
# tests 31
# suites 0
# pass 31
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 8493.538515
```

### Mutation: shorten redraw deadline to 150 ms; delayed-redraw test (exit 1, expected)

```text
TAP version 13
# Subtest: After Enter a delayed redraw clears at 450 ms without a second Enter
not ok 1 - After Enter a delayed redraw clears at 450 ms without a second Enter
  ---
  duration_ms: 5.200932
  type: 'test'
  location: 'machine/test/message-start.test.js:837:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:
    + actual - expected

    + 'blocked'
    - 'watching'

  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 'watching'
  actual: 'blocked'
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (machine/test/message-start.test.js:855:10)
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
# duration_ms 157.591804
```

### First focused polling gate (exit 1; the fixture clock included its paste-landing poll)

```text
TAP version 13
# Subtest: After Enter a delayed redraw clears at 450 ms without a second Enter
ok 1 - After Enter a delayed redraw clears at 450 ms without a second Enter
  ---
  duration_ms: 4.472184
  type: 'test'
  ...
# Subtest: ignored Enter is pending immediately, while a working agent suppresses it
not ok 2 - ignored Enter is pending immediately, while a working agent suppresses it
  ---
  duration_ms: 5.240837
  type: 'test'
  location: 'machine/test/message-start.test.js:862:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:

    400 !== 300

  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 300
  actual: 400
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (machine/test/message-start.test.js:884:10)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
1..2
# tests 2
# suites 0
# pass 1
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 190.759244
```

### Focused polling gate after zeroing the landing poll (exit 0)

```text
TAP version 13
# Subtest: After Enter a delayed redraw clears at 450 ms without a second Enter
ok 1 - After Enter a delayed redraw clears at 450 ms without a second Enter
  ---
  duration_ms: 5.641285
  type: 'test'
  ...
# Subtest: ignored Enter is pending immediately, while a working agent suppresses it
ok 2 - ignored Enter is pending immediately, while a working agent suppresses it
  ---
  duration_ms: 5.068117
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
# duration_ms 216.147398
```

### Mutation: cap injected deadline at 150 ms; ignored-Enter test (exit 1, expected)

```text
TAP version 13
# Subtest: ignored Enter is pending immediately, while a working agent suppresses it
not ok 1 - ignored Enter is pending immediately, while a working agent suppresses it
  ---
  duration_ms: 7.179414
  type: 'test'
  location: 'machine/test/message-start.test.js:862:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:

    150 !== 300

  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 300
  actual: 150
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (machine/test/message-start.test.js:884:10)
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
# duration_ms 163.650825
```

### `timeout 90s node --test machine/test/message-start-core.test.js machine/test/message-start-evidence.test.js machine/test/message-start.test.js machine/test/message-start-own-paste.test.js machine/test/own-paste.test.js` (exit 0)

```text
ok 84 - contradicts cleans authored terminal markers on both sides
  ---
  duration_ms: 0.217136
  type: 'test'
  ...
# Subtest: 6. contradicts: null, empty, or undefined visible returns false
ok 85 - 6. contradicts: null, empty, or undefined visible returns false
  ---
  duration_ms: 0.322157
  type: 'test'
  ...
# Subtest: 7. pasteLanded: slow echo, timeout, and flicker reset
ok 86 - 7. pasteLanded: slow echo, timeout, and flicker reset
  ---
  duration_ms: 1.002833
  type: 'test'
  ...
# Subtest: 8. pasteLanded: paste_indicator with empty composer lands; overlay never counts
ok 87 - 8. pasteLanded: paste_indicator with empty composer lands; overlay never counts
  ---
  duration_ms: 0.608536
  type: 'test'
  ...
# Subtest: 9. settled: working, draft present, overlay, full window ok, and mid-window working
ok 88 - 9. settled: working, draft present, overlay, full window ok, and mid-window working
  ---
  duration_ms: 1.102244
  type: 'test'
  ...
# Subtest: 10. settled with sendNow: working ok in one read; overlay still fails
ok 89 - 10. settled with sendNow: working ok in one read; overlay still fails
  ---
  duration_ms: 0.37043
  type: 'test'
  ...
# Subtest: 11. continuity: identical, typed, pane_changed, session_changed, client_keys, unknown client activity
ok 90 - 11. continuity: identical, typed, pane_changed, session_changed, client_keys, unknown client activity
  ---
  duration_ms: 1.011439
  type: 'test'
  ...
# Subtest: 12. mayEnter: precedence order
ok 91 - 12. mayEnter: precedence order
  ---
  duration_ms: 1.834507
  type: 'test'
  ...
# Subtest: 13. normalize: maps Claude-like observation and overlay observation correctly
ok 92 - 13. normalize: maps Claude-like observation and overlay observation correctly
  ---
  duration_ms: 0.376011
  type: 'test'
  ...
# Subtest: 14. parseClientActivity and CLIENT_ACTIVITY_FORMAT
ok 93 - 14. parseClientActivity and CLIENT_ACTIVITY_FORMAT
  ---
  duration_ms: 0.296038
  type: 'test'
  ...
# Subtest: 4b. contradicts: a paste chip cut off by truncation or the box edge returns false
ok 94 - 4b. contradicts: a paste chip cut off by truncation or the box edge returns false
  ---
  duration_ms: 0.155428
  type: 'test'
  ...
# Subtest: client activity requires matching text or the recorded chip and no typing lease
ok 95 - client activity requires matching text or the recorded chip and no typing lease
  ---
  duration_ms: 0.379177
  type: 'test'
  ...
1..95
# tests 95
# suites 0
# pass 95
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 16847.216824
```

### `node test-support/pick-tests.js --base f4b85602ca9706b91255f0a7afc27e1e0b0620f4` (exit 0)

```text
node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine -- machine/test/connector-s4-observe.test.js machine/test/connectors-contract.test.js machine/test/hook-timing-lookup.test.js machine/test/idle-backstop.test.js machine/test/lead-input.test.js machine/test/message-start-core.test.js machine/test/message-start-evidence.test.js machine/test/message-start-own-paste.test.js machine/test/message-start.test.js machine/test/name-guard.test.js machine/test/own-paste.test.js
```

### Picker-selected machine check (exit 0; exact command is the picker output above)

```text
[cache] machine: 4/11 cached (~7.8s CPU saved), 7 to run
  PASS machine/test/message-start-evidence.test.js (0.4s) [1/7]
  PASS machine/test/idle-backstop.test.js (0.7s) [2/7]
  PASS machine/test/name-guard.test.js (3.2s) [3/7]
  PASS machine/test/message-start-core.test.js (9.5s) [4/7]
  PASS machine/test/message-start-own-paste.test.js (13.8s) [5/7]
  PASS machine/test/lead-input.test.js (23.0s) [6/7]
  PASS machine/test/message-start.test.js (24.8s) [7/7]
[cache] machine: 7 passed, 0 failed, 4 cached
```

### `git diff --check f4b85602ca9706b91255f0a7afc27e1e0b0620f4` (exit 0; no output)

```text

```

### Mutation: remove the service timeout forwarding; chip fixture (exit 1, expected)

```text
TAP version 13
# machine: screen startup cleanup failed: wcscreen-c10c4b6d29ca.slice
# machine service listening on 127.0.0.1:44669
# Subtest: Client activity permits only the same recorded paste chip
not ok 1 - Client activity permits only the same recorded paste chip
  ---
  duration_ms: 1243.419283
  type: 'test'
  location: 'machine/test/message-start-own-paste.test.js:338:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:

    7 !== 1

  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 1
  actual: 7
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (machine/test/message-start-own-paste.test.js:347:12)
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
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
# duration_ms 1446.86828
```

### Mutation: change the controller default to 600 ms; ignored-Enter test (exit 1, expected)

```text
TAP version 13
# Subtest: ignored Enter is pending immediately, while a working agent suppresses it
not ok 1 - ignored Enter is pending immediately, while a working agent suppresses it
  ---
  duration_ms: 13.853021
  type: 'test'
  location: 'machine/test/message-start.test.js:862:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:

    600 !== 1000

  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 1000
  actual: 600
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (machine/test/message-start.test.js:890:10)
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
# duration_ms 458.688226
```

### `node --test machine/test/message-start-core.test.js machine/test/message-start-evidence.test.js machine/test/message-start.test.js machine/test/message-start-own-paste.test.js machine/test/own-paste.test.js` after service change (exit 0)

```text
ok 84 - contradicts cleans authored terminal markers on both sides
  ---
  duration_ms: 0.320164
  type: 'test'
  ...
# Subtest: 6. contradicts: null, empty, or undefined visible returns false
ok 85 - 6. contradicts: null, empty, or undefined visible returns false
  ---
  duration_ms: 0.311457
  type: 'test'
  ...
# Subtest: 7. pasteLanded: slow echo, timeout, and flicker reset
ok 86 - 7. pasteLanded: slow echo, timeout, and flicker reset
  ---
  duration_ms: 1.947985
  type: 'test'
  ...
# Subtest: 8. pasteLanded: paste_indicator with empty composer lands; overlay never counts
ok 87 - 8. pasteLanded: paste_indicator with empty composer lands; overlay never counts
  ---
  duration_ms: 0.88632
  type: 'test'
  ...
# Subtest: 9. settled: working, draft present, overlay, full window ok, and mid-window working
ok 88 - 9. settled: working, draft present, overlay, full window ok, and mid-window working
  ---
  duration_ms: 2.290862
  type: 'test'
  ...
# Subtest: 10. settled with sendNow: working ok in one read; overlay still fails
ok 89 - 10. settled with sendNow: working ok in one read; overlay still fails
  ---
  duration_ms: 0.652691
  type: 'test'
  ...
# Subtest: 11. continuity: identical, typed, pane_changed, session_changed, client_keys, unknown client activity
ok 90 - 11. continuity: identical, typed, pane_changed, session_changed, client_keys, unknown client activity
  ---
  duration_ms: 1.786175
  type: 'test'
  ...
# Subtest: 12. mayEnter: precedence order
ok 91 - 12. mayEnter: precedence order
  ---
  duration_ms: 0.535005
  type: 'test'
  ...
# Subtest: 13. normalize: maps Claude-like observation and overlay observation correctly
ok 92 - 13. normalize: maps Claude-like observation and overlay observation correctly
  ---
  duration_ms: 2.620965
  type: 'test'
  ...
# Subtest: 14. parseClientActivity and CLIENT_ACTIVITY_FORMAT
ok 93 - 14. parseClientActivity and CLIENT_ACTIVITY_FORMAT
  ---
  duration_ms: 0.373637
  type: 'test'
  ...
# Subtest: 4b. contradicts: a paste chip cut off by truncation or the box edge returns false
ok 94 - 4b. contradicts: a paste chip cut off by truncation or the box edge returns false
  ---
  duration_ms: 0.219691
  type: 'test'
  ...
# Subtest: client activity requires matching text or the recorded chip and no typing lease
ok 95 - client activity requires matching text or the recorded chip and no typing lease
  ---
  duration_ms: 0.505178
  type: 'test'
  ...
1..95
# tests 95
# suites 0
# pass 95
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 25846.835428
```

### `node test-support/pick-tests.js --base f4b85602ca9706b91255f0a7afc27e1e0b0620f4` after service change (exit 0)

```text
node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node -- viewer/test/app-aside-retirement-integration.test.js viewer/test/app-codex-missed-turn-end.test.js viewer/test/app-comparison-fallback.test.js viewer/test/app-comparison-launch.test.js viewer/test/app-comparison-verifier-delivery.test.js viewer/test/app-durable-lead-delivery.test.js viewer/test/app-harnesses.test.js viewer/test/app-idle-backstop.test.js viewer/test/app-lead-succession-init.test.js viewer/test/app-lessons.test.js viewer/test/app-live-restart.test.js viewer/test/app-native-history.test.js viewer/test/app-native-pilot.test.js viewer/test/app-native-special.test.js viewer/test/app-planning-remote-multi.test.js viewer/test/app-planning-remote-single.test.js viewer/test/app-planning-split.test.js viewer/test/app-terminal-typing-integration.test.js viewer/test/multi-repo-projects.test.js
node test-support/supervised-run.js --timeout-ms 3600000 --label viewer-browser -- node test-support/cached-run.js --suite viewer-browser -- viewer/test/app-send-now.spec.js
node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine -- machine/test/accounts.test.js machine/test/agy-launch-service.test.js machine/test/agy-submit-recovery.test.js machine/test/aside-turns.test.js machine/test/assistant.test.js machine/test/board-relay.test.js machine/test/code-submit.test.js machine/test/codex-missed-turn-end.test.js machine/test/codex-stop-completion.test.js machine/test/commands.test.js machine/test/comparison-exact-entrypoint.test.js machine/test/comparison-fallback.test.js machine/test/comparison-launch.test.js machine/test/comparison-runtime.test.js machine/test/comparison-worker-cleanup.test.js machine/test/comparison-worker-results.test.js machine/test/connector-s4-observe.test.js machine/test/connectors-char.test.js machine/test/connectors-contract.test.js machine/test/folder-tools-launch.test.js machine/test/hook-timing-lookup.test.js machine/test/idle-backstop.test.js machine/test/internal-agents.test.js machine/test/kimi-turns.test.js machine/test/kimi.test.js machine/test/lead-delivery-integration.test.js machine/test/lead-input-s3.test.js machine/test/lead-input.test.js machine/test/lead-send-now-evidence.test.js machine/test/lead-terminal.test.js machine/test/message-start-core.test.js machine/test/message-start-evidence.test.js machine/test/message-start-own-paste.test.js machine/test/message-start.test.js machine/test/multi-repo-workspace.test.js machine/test/name-guard.test.js machine/test/native-providers.test.js machine/test/native-runner.test.js machine/test/own-paste.test.js machine/test/package.test.js machine/test/pane-target.test.js machine/test/pi-login.test.js machine/test/pi-spend.test.js machine/test/pi-turns.test.js machine/test/pi.test.js machine/test/plan-files.test.js machine/test/planning-sub-lead.test.js machine/test/private-secret-tools.test.js machine/test/project-keys.test.js machine/test/project-lead-delegation.test.js machine/test/project-lead.test.js machine/test/project-mcp.test.js machine/test/project-tools-service.test.js machine/test/project-tools-state.test.js machine/test/project-tools.test.js machine/test/remediation-r5.test.js machine/test/report-logs.test.js machine/test/runtime-stability.test.js machine/test/screen-tools-warning.test.js machine/test/screen.test.js machine/test/sensitivity.test.js machine/test/service-confirmed-archive.test.js machine/test/service-journal-relay.test.js machine/test/service-live-restart.test.js machine/test/service-own-paste.test.js machine/test/service.test.js machine/test/session-compaction.test.js machine/test/shared-keys-page.test.js machine/test/source-bridge.test.js machine/test/steps-turn-end.test.js machine/test/sudo.test.js machine/test/switch-http.test.js machine/test/switch.test.js machine/test/thread-round.test.js machine/test/tmp-cleanup.test.js machine/test/tool-machine-run.test.js machine/test/try-back.test.js machine/test/try.test.js machine/test/update.test.js machine/test/upload-source-integration.test.js machine/test/win-forward-service.test.js machine/test/win-service.test.js machine/test/win-tool-service.test.js machine/test/win-tool-sweep.test.js
node test-support/supervised-run.js --timeout-ms 600000 --label secret-helper -- node test-support/cached-run.js --suite secret-helper
```

### Picker-selected machine check after service change (exit 1)

The exact picker command is shown above. The selected check completed with 72 passed, 6 failed and 6 cached. The six failed files are outside this task's behavior; their single-file reruns are below. `service.test.js` also failed alone (150 passed, 22 failed); the other five passed alone. No cause is claimed for the unrelated failures. The picker also selected viewer and secret-helper suites, outside this task's area. Absolute machine and temporary paths in the pasted failures are redacted.

```text

    409 !== 202

  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 202
  actual: 409
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (<checkout-path>
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# machine service listening on 127.0.0.1:38899
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=22 outcome=failure
# Subtest: service fixture close stops listener before draining held startup and restores env
ok 15 - service fixture close stops listener before draining held startup and restores env
  ---
  duration_ms: 374.086957
  type: 'test'
  ...
1..15
# tests 15
# suites 0
# pass 12
# fail 3
# cancelled 0
# skipped 0
# todo 0
# duration_ms 28036.542916
  PASS machine/test/multi-repo-workspace.test.js (30.2s) [31/78]
  PASS machine/test/win-forward-service.test.js (12.1s) [32/78]
  PASS machine/test/source-bridge.test.js (13.9s) [33/78]
  PASS machine/test/native-providers.test.js (6.3s) [34/78]
  PASS machine/test/assistant.test.js (8.2s) [35/78]
  PASS machine/test/aside-turns.test.js (13.2s) [36/78]
  PASS machine/test/codex-stop-completion.test.js (6.2s) [37/78]
  PASS machine/test/win-tool-service.test.js (7.8s) [38/78]
  PASS machine/test/comparison-launch.test.js (14.8s) [39/78]
  PASS machine/test/pi-turns.test.js (9.5s) [40/78]
  PASS machine/test/kimi-turns.test.js (3.7s) [41/78]
  PASS machine/test/planning-sub-lead.test.js (12.3s) [42/78]
  PASS machine/test/kimi.test.js (7.5s) [43/78]
  PASS machine/test/connectors-char.test.js (9.9s) [44/78]
  PASS machine/test/sudo.test.js (6.0s) [45/78]
  PASS machine/test/comparison-exact-entrypoint.test.js (6.6s) [46/78]
  PASS machine/test/session-compaction.test.js (4.5s) [47/78]
  PASS machine/test/project-lead-delegation.test.js (15.0s) [48/78]
  PASS machine/test/lead-input-s3.test.js (7.5s) [49/78]
  PASS machine/test/remediation-r5.test.js (3.7s) [50/78]
  PASS machine/test/name-guard.test.js (6.3s) [51/78]
  PASS machine/test/service-own-paste.test.js (6.0s) [52/78]
  PASS machine/test/upload-source-integration.test.js (8.7s) [53/78]
  PASS machine/test/tmp-cleanup.test.js (6.4s) [54/78]
  PASS machine/test/plan-files.test.js (11.0s) [55/78]
  PASS machine/test/shared-keys-page.test.js (4.6s) [56/78]
  PASS machine/test/agy-submit-recovery.test.js (4.0s) [57/78]
  PASS machine/test/report-logs.test.js (4.9s) [58/78]
  PASS machine/test/update.test.js (5.7s) [59/78]
  PASS machine/test/agy-launch-service.test.js (4.9s) [60/78]
  PASS machine/test/sensitivity.test.js (2.0s) [61/78]
  PASS machine/test/comparison-fallback.test.js (4.0s) [62/78]
  PASS machine/test/screen-tools-warning.test.js (2.9s) [63/78]
  PASS machine/test/project-tools-service.test.js (6.0s) [64/78]
  PASS machine/test/codex-missed-turn-end.test.js (4.3s) [65/78]
  PASS machine/test/accounts.test.js (2.3s) [66/78]
  PASS machine/test/project-keys.test.js (2.7s) [67/78]
  PASS machine/test/idle-backstop.test.js (1.6s) [68/78]
  PASS machine/test/pi-login.test.js (2.0s) [69/78]
  PASS machine/test/internal-agents.test.js (1.7s) [70/78]
  PASS machine/test/comparison-worker-cleanup.test.js (1.5s) [71/78]
  PASS machine/test/package.test.js (2.0s) [72/78]
  PASS machine/test/project-mcp.test.js (1.4s) [73/78]
  PASS machine/test/pi.test.js (2.0s) [74/78]
  PASS machine/test/code-submit.test.js (1.2s) [75/78]
  PASS machine/test/pi-spend.test.js (0.7s) [76/78]
  PASS machine/test/board-relay.test.js (0.8s) [77/78]
  PASS machine/test/pane-target.test.js (1.1s) [78/78]
[cache] machine: 72 passed, 6 failed, 6 cached
```

### `node --test machine/test/screen.test.js` — picker failure and isolated rerun (exit 0)

Picker failure output:

```text
  FAIL machine/test/screen.test.js (exit 1, 98.2s) [9/78]
# machine: screen teardown failed: wcscreen-07e191bce5f3-thread-b4889786b220g1.slice
# machine: screen teardown failed: wcscreen-07e191bce5f3-thread-b4889786b220g1-wm.scope
# machine: screen openbox did not become ready
# machine: screen teardown failed: wcscreen-07e191bce5f3-thread-b4889786b220g1-x.scope
# machine: screen teardown failed: wcscreen-07e191bce5f3-thread-b4889786b220g1-wm.scope
# Subtest: stopping session during openbox readiness fences the save
ok 45 - stopping session during openbox readiness fences the save
  ---
  duration_ms: 3549.791856
  type: 'test'
  ...
# machine: screen teardown failed: wcscreen-8bbd8d28fc74-thread-b4889786b220g1.slice
# Subtest: disabled openbox preserves root listing and direct focus
ok 46 - disabled openbox preserves root listing and direct focus
  ---
  duration_ms: 3853.412262
  type: 'test'
  ...
# Subtest: openbox not on PATH keeps today's window handling
ok 47 - openbox not on PATH keeps today's window handling # SKIP openbox installed on host
  ---
  duration_ms: 173.169129
  type: 'test'
  ...
# machine: screen teardown failed: wcscreen-ecedca651ce9-thread-b4889786b220g1.slice
# Subtest: screen launch wraps only sandboxed Codex for every CLI
ok 48 - screen launch wraps only sandboxed Codex for every CLI
  ---
  duration_ms: 5405.808094
  type: 'test'
  ...
1..48
# tests 48
# suites 0
# pass 25
# fail 22
# cancelled 0
# skipped 1
# todo 0
# duration_ms 98160.898294
```

Isolated rerun, tail:

```text
  ...
# Subtest: removed failure log falls back and archive does not recreate directory
ok 38 - removed failure log falls back and archive does not recreate directory
  ---
  duration_ms: 1034.634903
  type: 'test'
  ...
# Subtest: unreadable failure log uses launcher fallback reason
ok 39 - unreadable failure log uses launcher fallback reason
  ---
  duration_ms: 937.925089
  type: 'test'
  ...
# Subtest: optional window manager detection requires both tools
ok 40 - optional window manager detection requires both tools
  ---
  duration_ms: 63.447947
  type: 'test'
  ...
# Subtest: openbox starts with isolated click-only config and drives windows
ok 41 - openbox starts with isolated click-only config and drives windows
  ---
  duration_ms: 1950.133378
  type: 'test'
  ...
# machine: screen openbox did not become ready
# Subtest: openbox falls back when config path is missing
ok 42 - openbox falls back when config path is missing
  ---
  duration_ms: 1084.374294
  type: 'test'
  ...
# machine: screen openbox did not become ready
# Subtest: openbox falls back when config path is wrong
ok 43 - openbox falls back when config path is wrong
  ---
  duration_ms: 1151.849175
  type: 'test'
  ...
# machine: screen openbox did not become ready
# Subtest: exited openbox leaves screen running
ok 44 - exited openbox leaves screen running
  ---
  duration_ms: 1026.686517
  type: 'test'
  ...
# machine: screen openbox did not become ready
# Subtest: stopping session during openbox readiness fences the save
ok 45 - stopping session during openbox readiness fences the save
  ---
  duration_ms: 2452.314957
  type: 'test'
  ...
# Subtest: disabled openbox preserves root listing and direct focus
ok 46 - disabled openbox preserves root listing and direct focus
  ---
  duration_ms: 1796.11348
  type: 'test'
  ...
# Subtest: openbox not on PATH keeps today's window handling
ok 47 - openbox not on PATH keeps today's window handling # SKIP openbox installed on host
  ---
  duration_ms: 119.072169
  type: 'test'
  ...
# Subtest: screen launch wraps only sandboxed Codex for every CLI
ok 48 - screen launch wraps only sandboxed Codex for every CLI
  ---
  duration_ms: 2408.674913
  type: 'test'
  ...
1..48
# tests 48
# suites 0
# pass 47
# fail 0
# cancelled 0
# skipped 1
# todo 0
# duration_ms 67290.293967
```

### `node --test machine/test/try.test.js` — picker failure and isolated rerun (exit 0)

Picker failure output:

```text
  FAIL machine/test/try.test.js (exit 1, 81.5s) [10/78]
  ...
# Subtest: Back pins commits made while trying and backs up dirty files
ok 32 - Back pins commits made while trying and backs up dirty files
  ---
  duration_ms: 5753.860577
  type: 'test'
  ...
# Subtest: back after the return branch advanced
ok 33 - back after the return branch advanced
  ---
  duration_ms: 4796.674999
  type: 'test'
  ...
# Subtest: Done refused while index.lock exists
ok 34 - Done refused while index.lock exists
  ---
  duration_ms: 2968.047665
  type: 'test'
  ...
# Subtest: Done after an interrupted Try with HEAD at the target keeps Switch back
ok 35 - Done after an interrupted Try with HEAD at the target keeps Switch back
  ---
  duration_ms: 3325.915055
  type: 'test'
  ...
# Subtest: Try and status resolve the supplied named branch
ok 36 - Try and status resolve the supplied named branch
  ---
  duration_ms: 3012.676259
  type: 'test'
  ...
1..36
# tests 36
# suites 0
# pass 35
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 81368.828855
```

Isolated rerun, tail:

```text
ok 25 - tracked and staged rename changes are listed and untouched
  ---
  duration_ms: 215.178359
  type: 'test'
  ...
# Subtest: POST /v1/try requires the hub secret and validates inputs
ok 26 - POST /v1/try requires the hub secret and validates inputs
  ---
  duration_ms: 361.742254
  type: 'test'
  ...
# Subtest: required smudge filter failing on a first Try records interruption across reload
ok 27 - required smudge filter failing on a first Try records interruption across reload
  ---
  duration_ms: 449.158885
  type: 'test'
  ...
# Subtest: same thread target advances and Status offers newest
ok 28 - same thread target advances and Status offers newest
  ---
  duration_ms: 655.046601
  type: 'test'
  ...
# Subtest: metadata calls are asynchronous and Status remains bounded when Git hangs
ok 29 - metadata calls are asynchronous and Status remains bounded when Git hangs
  ---
  duration_ms: 239.205613
  type: 'test'
  ...
# Subtest: from a detached start and back
ok 30 - from a detached start and back
  ---
  duration_ms: 451.712904
  type: 'test'
  ...
# Subtest: Back backs up trial files, including index and symlink bytes
ok 31 - Back backs up trial files, including index and symlink bytes
  ---
  duration_ms: 1288.527811
  type: 'test'
  ...
# Subtest: Back pins commits made while trying and backs up dirty files
ok 32 - Back pins commits made while trying and backs up dirty files
  ---
  duration_ms: 949.663853
  type: 'test'
  ...
# Subtest: back after the return branch advanced
ok 33 - back after the return branch advanced
  ---
  duration_ms: 521.894167
  type: 'test'
  ...
# Subtest: Done refused while index.lock exists
ok 34 - Done refused while index.lock exists
  ---
  duration_ms: 420.520494
  type: 'test'
  ...
# Subtest: Done after an interrupted Try with HEAD at the target keeps Switch back
ok 35 - Done after an interrupted Try with HEAD at the target keeps Switch back
  ---
  duration_ms: 422.248927
  type: 'test'
  ...
# Subtest: Try and status resolve the supplied named branch
ok 36 - Try and status resolve the supplied named branch
  ---
  duration_ms: 357.655805
  type: 'test'
  ...
1..36
# tests 36
# suites 0
# pass 36
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 13632.747119
```

### `node --test machine/test/service.test.js` — picker failure and isolated rerun (exit 1)

Picker failure output:

```text
  FAIL machine/test/service.test.js (exit 1, 159.7s) [12/78]
    fatal: cannot change to '<test-temp-path>': No such file or directory


    128 !== 0

  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 0
  actual: 128
  operator: 'strictEqual'
  stack: |-
    git (<checkout-path>
    TestContext.<anonymous> (<checkout-path>
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# machine service listening on 127.0.0.1:44391
# Subtest: thread round route is hub authorized and advertised
ok 171 - thread round route is hub authorized and advertised
  ---
  duration_ms: 793.344097
  type: 'test'
  ...
# machine service listening on 127.0.0.1:37711
# Subtest: round relay permits only a thread lead and forwards its request
ok 172 - round relay permits only a thread lead and forwards its request
  ---
  duration_ms: 382.424306
  type: 'test'
  ...
1..172
# tests 172
# suites 0
# pass 145
# fail 27
# cancelled 0
# skipped 0
# todo 0
# duration_ms 159631.352265
```

Isolated rerun, tail:

```text
  operator: 'deepStrictEqual'
  stack: |-
    TestContext.<anonymous> (<checkout-path>
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# machine service listening on 127.0.0.1:42677
# Subtest: thread branch rename refuses unsafe states (3, 4, 5, 6, 7, 8, 9, 10)
not ok 169 - thread branch rename refuses unsafe states (3, 4, 5, 6, 7, 8, 9, 10)
  ---
  duration_ms: 1466.541854
  type: 'test'
  location: '<checkout-path>'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:

    'later' !== 'keep'

  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 'keep'
  actual: 'later'
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (<checkout-path>
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# machine service listening on 127.0.0.1:42243
# Subtest: thread branch rename kills a hanging remote and frees locks (6)
not ok 170 - thread branch rename kills a hanging remote and frees locks (6)
  ---
  duration_ms: 974.389322
  type: 'test'
  location: '<checkout-path>'
  failureType: 'testCodeFailure'
  error: |-
    fatal: cannot change to '<test-temp-path>': No such file or directory


    128 !== 0

  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 0
  actual: 128
  operator: 'strictEqual'
  stack: |-
    git (<checkout-path>
    TestContext.<anonymous> (<checkout-path>
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# machine service listening on 127.0.0.1:40259
# Subtest: thread round route is hub authorized and advertised
ok 171 - thread round route is hub authorized and advertised
  ---
  duration_ms: 679.907508
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42517
# Subtest: round relay permits only a thread lead and forwards its request
ok 172 - round relay permits only a thread lead and forwards its request
  ---
  duration_ms: 347.770831
  type: 'test'
  ...
1..172
# tests 172
# suites 0
# pass 150
# fail 22
# cancelled 0
# skipped 0
# todo 0
# duration_ms 110716.641767
```

### `node --test machine/test/folder-tools-launch.test.js` — picker failure and isolated rerun (exit 0)

Picker failure output:

```text
  FAIL machine/test/folder-tools-launch.test.js (exit 1, 63.6s) [13/78]
  ...
# Subtest: non-WSL launch survives multiple projects and guards the server
ok 56 - non-WSL launch survives multiple projects and guards the server
  ---
  duration_ms: 173.346101
  type: 'test'
  ...
# Subtest: WSL multi-repo withholds project and folder Godot servers
ok 57 - WSL multi-repo withholds project and folder Godot servers
  ---
  duration_ms: 101.630806
  type: 'test'
  ...
# Subtest: WSL folder launch starts the Godot guard ahead of the server
ok 58 - WSL folder launch starts the Godot guard ahead of the server
  ---
  duration_ms: 453.778388
  type: 'test'
  ...
# Subtest: Codex has no Godot limit for an ordinary folder server
ok 59 - Codex has no Godot limit for an ordinary folder server
  ---
  duration_ms: 210.622526
  type: 'test'
  ...
# Subtest: non-Godot HTTP arguments leave launch command environment and prompt unchanged
ok 60 - non-Godot HTTP arguments leave launch command environment and prompt unchanged
  ---
  duration_ms: 91.793123
  type: 'test'
  ...
1..60
# tests 60
# suites 0
# pass 59
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 63504.854986
```

Isolated rerun, tail:

```text
ok 49 - launcher retains matches in early and late detection batches
  ---
  duration_ms: 419.440632
  type: 'test'
  ...
# Subtest: launcher reports an oversized server request to that server
ok 50 - launcher reports an oversized server request to that server
  ---
  duration_ms: 889.041086
  type: 'test'
  ...
# Subtest: launcher passes an 8 MiB base64 reply with absent keys within five seconds
ok 51 - launcher passes an 8 MiB base64 reply with absent keys within five seconds
  ---
  duration_ms: 616.829056
  type: 'test'
  ...
# Subtest: folder Godot tool reaches every MCP connector and its prompt
ok 52 - folder Godot tool reaches every MCP connector and its prompt
  ---
  duration_ms: 378.202249
  type: 'test'
  ...
# Subtest: claude real launch guards Godot while preserving Unity behavior
ok 53 - claude real launch guards Godot while preserving Unity behavior
  ---
  duration_ms: 118.403412
  type: 'test'
  ...
# Subtest: codex real launch guards Godot while preserving Unity behavior
ok 54 - codex real launch guards Godot while preserving Unity behavior
  ---
  duration_ms: 300.163785
  type: 'test'
  ...
# Subtest: agy real launch guards Godot while preserving Unity behavior
ok 55 - agy real launch guards Godot while preserving Unity behavior
  ---
  duration_ms: 708.797023
  type: 'test'
  ...
# Subtest: non-WSL launch survives multiple projects and guards the server
ok 56 - non-WSL launch survives multiple projects and guards the server
  ---
  duration_ms: 187.249056
  type: 'test'
  ...
# Subtest: WSL multi-repo withholds project and folder Godot servers
ok 57 - WSL multi-repo withholds project and folder Godot servers
  ---
  duration_ms: 85.918584
  type: 'test'
  ...
# Subtest: WSL folder launch starts the Godot guard ahead of the server
ok 58 - WSL folder launch starts the Godot guard ahead of the server
  ---
  duration_ms: 406.262952
  type: 'test'
  ...
# Subtest: Codex has no Godot limit for an ordinary folder server
ok 59 - Codex has no Godot limit for an ordinary folder server
  ---
  duration_ms: 218.183087
  type: 'test'
  ...
# Subtest: non-Godot HTTP arguments leave launch command environment and prompt unchanged
ok 60 - non-Godot HTTP arguments leave launch command environment and prompt unchanged
  ---
  duration_ms: 109.509923
  type: 'test'
  ...
1..60
# tests 60
# suites 0
# pass 60
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 34206.213178
```

### `node --test machine/test/service-live-restart.test.js` — picker failure and isolated rerun (exit 0)

Picker failure output:

```text
  FAIL machine/test/service-live-restart.test.js (exit 1, 51.0s) [25/78]
  duration_ms: 331.51693
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33793
# Subtest: limit hooks remain deliverable for fenced and idle-start leads
ok 42 - limit hooks remain deliverable for fenced and idle-start leads
  ---
  duration_ms: 537.537034
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34575
# Subtest: Codex idle start emits attempt readiness without a role turn
ok 43 - Codex idle start emits attempt readiness without a role turn
  ---
  duration_ms: 413.592894
  type: 'test'
  ...
# machine service listening on 127.0.0.1:45413
# Subtest: kept transcript tail proofs read only appended bytes and reject revisions
ok 44 - kept transcript tail proofs read only appended bytes and reject revisions
  ---
  duration_ms: 403.198573
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35195
# Subtest: gallery relay is synchronous, lead-only and never spooled
ok 45 - gallery relay is synchronous, lead-only and never spooled
  ---
  duration_ms: 717.514172
  type: 'test'
  ...
1..45
# tests 45
# suites 0
# pass 41
# fail 4
# cancelled 0
# skipped 0
# todo 0
# duration_ms 48694.656603
```

Isolated rerun, tail:

```text
ok 36 - spool schedules other threads and legacy files while preserving a stalled thread order
  ---
  duration_ms: 256.552243
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42579
# Subtest: direct card admission isolates threads and refuses a synchronous card behind its own head
ok 37 - direct card admission isolates threads and refuses a synchronous card behind its own head
  ---
  duration_ms: 470.791381
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35891
# Subtest: succession fence counts an unacknowledged in-flight card and excludes another session
ok 38 - succession fence counts an unacknowledged in-flight card and excludes another session
  ---
  duration_ms: 415.085651
  type: 'test'
  ...
# machine service listening on 127.0.0.1:46381
# machine service listening on 127.0.0.1:34481
# Subtest: succession decisions survive closing and reopening the machine service
ok 39 - succession decisions survive closing and reopening the machine service
  ---
  duration_ms: 584.397828
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38343
# Subtest: aborted idle start kills a pane that becomes ready late without emitting ready
ok 40 - aborted idle start kills a pane that becomes ready late without emitting ready
  ---
  duration_ms: 345.960376
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34909
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=29 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=1 outcome=terminal-refusal
# Subtest: archive cancels a dispatched but unregistered gated launch before removing checkout
ok 41 - archive cancels a dispatched but unregistered gated launch before removing checkout
  ---
  duration_ms: 228.173571
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35745
# Subtest: limit hooks remain deliverable for fenced and idle-start leads
ok 42 - limit hooks remain deliverable for fenced and idle-start leads
  ---
  duration_ms: 304.636177
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41881
# Subtest: Codex idle start emits attempt readiness without a role turn
ok 43 - Codex idle start emits attempt readiness without a role turn
  ---
  duration_ms: 357.909512
  type: 'test'
  ...
# machine service listening on 127.0.0.1:45147
# Subtest: kept transcript tail proofs read only appended bytes and reject revisions
ok 44 - kept transcript tail proofs read only appended bytes and reject revisions
  ---
  duration_ms: 211.157585
  type: 'test'
  ...
# machine service listening on 127.0.0.1:39801
# Subtest: gallery relay is synchronous, lead-only and never spooled
ok 45 - gallery relay is synchronous, lead-only and never spooled
  ---
  duration_ms: 359.26741
  type: 'test'
  ...
1..45
# tests 45
# suites 0
# pass 45
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 27213.723742
```

### `node --test machine/test/switch-http.test.js` — picker failure and isolated rerun (exit 0)

Picker failure output:

```text
  FAIL machine/test/switch-http.test.js (exit 1, 28.1s) [30/78]
# Subtest: restart from durable acceptance before launch and again after durable readiness
not ok 14 - restart from durable acceptance before launch and again after durable readiness
  ---
  duration_ms: 877.921583
  type: 'test'
  location: '<checkout-path>'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:

    409 !== 202

  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 202
  actual: 409
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (<checkout-path>
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# machine service listening on 127.0.0.1:38899
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=22 outcome=failure
# Subtest: service fixture close stops listener before draining held startup and restores env
ok 15 - service fixture close stops listener before draining held startup and restores env
  ---
  duration_ms: 374.086957
  type: 'test'
  ...
1..15
# tests 15
# suites 0
# pass 12
# fail 3
# cancelled 0
# skipped 0
# todo 0
# duration_ms 28036.542916
```

Isolated rerun, tail:

```text
# machine service listening on 127.0.0.1:46513
# machine service listening on 127.0.0.1:37177
# machine service listening on 127.0.0.1:38863
# machine service listening on 127.0.0.1:44527
# machine service listening on 127.0.0.1:35121
# Subtest: protected switch enforces busy guard, resolves model/effort precedence, and exposes GET /switch/:id
ok 8 - protected switch enforces busy guard, resolves model/effort precedence, and exposes GET /switch/:id
  ---
  duration_ms: 1774.624367
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33143
# machine service listening on 127.0.0.1:46025
# Subtest: Check Once Built: machine restart just after tmux respawn before session state write recovers one respawn and one continuation
ok 9 - Check Once Built: machine restart just after tmux respawn before session state write recovers one respawn and one continuation
  ---
  duration_ms: 1399.064153
  type: 'test'
  ...
# machine service listening on 127.0.0.1:46497
# machine service listening on 127.0.0.1:39057
# machine service listening on 127.0.0.1:40921
# Subtest: protected switch refuses launch on unreadable pre-respawn PID and avoids speculative respawn on restart
ok 10 - protected switch refuses launch on unreadable pre-respawn PID and avoids speculative respawn on restart
  ---
  duration_ms: 830.440328
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35687
# machine service listening on 127.0.0.1:39601
# machine service listening on 127.0.0.1:35435
# machine: injected post-respawn disk write error
# Subtest: protected switch rejects non-Codex and non-lead sessions and preserves post-respawn state on write error
ok 11 - protected switch rejects non-Codex and non-lead sessions and preserves post-respawn state on write error
  ---
  duration_ms: 772.494517
  type: 'test'
  ...
# machine service listening on 127.0.0.1:45543
# hook_timing receipt {"stage":"receipt","session":"wc-t-lead","trace_id":"a97d4d87-dc4c-4b5a-ae2e-b0b89572b100","bridge_started_at":"2026-12-26T08:29:03.902Z","provider":"codex","provider_event":"agent-turn-complete","machine_received_at":"2026-12-26T08:29:03.917Z","receipt_source":"direct"}
# hook_timing receipt {"stage":"receipt","session":"wc-t-lead","delivery_id":"b13d9590-8343-4214-8654-996209c7a1f7","trace_id":"a97d4d87-dc4c-4b5a-ae2e-b0b89572b100","bridge_started_at":"2026-12-26T08:29:03.902Z","provider":"codex","provider_event":"agent-turn-complete","machine_received_at":"2026-12-26T08:29:03.923Z","receipt_source":"raw-spool"}
# Subtest: ordinary switch retains previous_pane snapshot, forwards stamped source hooks during switching and after completion without clearing current turn
ok 12 - ordinary switch retains previous_pane snapshot, forwards stamped source hooks during switching and after completion without clearing current turn
  ---
  duration_ms: 412.297507
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35485
# Subtest: protected switch rejects esc to interrupt at acceptance and rechecks idle pane before respawn
ok 13 - protected switch rejects esc to interrupt at acceptance and rechecks idle pane before respawn
  ---
  duration_ms: 372.933775
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43065
# machine service listening on 127.0.0.1:39641
# machine service listening on 127.0.0.1:40885
# Subtest: restart from durable acceptance before launch and again after durable readiness
ok 14 - restart from durable acceptance before launch and again after durable readiness
  ---
  duration_ms: 583.03201
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40345
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=8 outcome=failure
# Subtest: service fixture close stops listener before draining held startup and restores env
ok 15 - service fixture close stops listener before draining held startup and restores env
  ---
  duration_ms: 129.991439
  type: 'test'
  ...
1..15
# tests 15
# suites 0
# pass 15
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 12695.352791
```

### Final `git diff --check f4b85602ca9706b91255f0a7afc27e1e0b0620f4` (exit 0)

The first check found trailing whitespace in pasted TAP output (exit 2); those lines were cleaned and the check then passed with no output.
