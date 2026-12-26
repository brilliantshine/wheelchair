# T1d — message start safety fixtures and redraw window

## Cause

The post-Enter check in `machine/lib/message-start.js` inspected the composer once at 150 ms. A slow terminal redraw could still show the submitted text at that instant; the controller owns this observation and now follows it for a bounded interval.

## Changes

- `machine/test/message-start-core.test.js` and `machine/test/message-start-evidence.test.js`: model actual client activity when a different draft is meant to be foreign; preserve the key-count and settlement assertions. Apply the new window and custody results.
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
- The two service-route ignored-Enter fixtures cannot inject the limit through the current `machine/service.js` interface, outside this task's ownership. They each wait the production one-second limit; a request to the lead for permission to pass a test option through that interface is pending.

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
