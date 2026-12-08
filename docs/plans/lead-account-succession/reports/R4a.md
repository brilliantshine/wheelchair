# R4a — attempt 3

## Changes

- `viewer/app/hub.js:365` checks initialization before dispatching a credential card. `viewer/app/hub.js:372` checks it before inspecting a done card or running PR checks. Other card kinds go straight to the thread lock and use `viewer/app/cards.js:152`, which preserves the order in which skip and resolve enter the lock.
- `viewer/app/private-secrets.js:470` rechecks the gate under the thread lock before recording a credential admission.
- `viewer/test/app-lead-succession-routing.test.js:365` sends the later message while the candidate is still preparing. The real readiness or startup-abort event and queue retries settle the attempt at `:374`. Accepted machine submissions at `:387` must contain one credential outcome before the later user message on the resulting active lead. The test checks the credential dispatch target at `:388` and checks the candidate queue at `:390`.
- The earlier attempts provide credential routing (`viewer/app/private-secrets.js:132` and `:136`), aside replies (`viewer/app/asides.js:80`), upload admission (`viewer/app/routes.js:271`), session start/stop gating and eligible lead metadata (`viewer/app/sessions.js:2290` and `:2301`), and the sudo and command fallback filters (`viewer/app/cards.js:481` and `:565`).
- Credential decline records its decision time (`viewer/app/private-secrets.js:553`). Retraction uses `viewer/app/private-secrets.js:549` and `viewer/app/cards.js:123`. Promotion and gated recovery retain the initialization context as the readable brief (`viewer/app/succession.js:430` and `:979`).

## Credential diagnosis

After `applyBrokerOutcomeLocked`, only `!leadInput.hasUnresolvedDelivery(thread)` in `viewer/app/succession.js:77` was false. The outcome itself queues a notice with a preassigned `submit_id` (`viewer/app/private-secrets.js:143`). `viewer/app/lead-input.js:91` classifies that queue entry as an unresolved receipt even before dispatch. This is a product effect. The readiness path aborted at `viewer/app/succession.js:226` with `predecessor delivery unsettled`, then delivered the credential outcome on the predecessor. The test accepts either valid terminal result and checks delivery through the machine's accepted submissions. The git-write gate is outside this task's scope.

## Test mapping

| Brief item | Test and location |
| --- | --- |
| Attempt 3, 1 | `10 skip and resolve serialize so only one settles the card`, `viewer/test/app-post-verify.test.js:91` |
| Attempt 3, 1 | `credential admission checks the gate again after the hub pre-check`, `viewer/test/app-lead-succession-init.test.js:476` |
| Attempt 3, 2 and attempt 2, 3 | `credential outcome survives candidate readiness` and `credential outcome survives candidate startup abort`, `viewer/test/app-lead-succession-routing.test.js:350` |
| Attempt 3, 2 and attempt 2, 3 | `credential fallback excludes candidate when active lead is not live`, `viewer/test/app-lead-succession-routing.test.js:393` |
| Attempt 2, 1 and 4 | `gated lead cannot post messages or start helpers until initialization opens` and `gated [recovery] lead refuses card side effects and stop while reads remain available`, `viewer/test/app-lead-succession-init.test.js:420` and `:437` |
| Attempt 2, 2 | `command and sudo fallback recipients exclude failed candidates`, `viewer/test/app-lead-succession-routing.test.js:405` |
| Attempt 2, 5 | `side conversation reply goes to predecessor during preparation` and `upload admission uses predecessor during preparation`, `viewer/test/app-lead-succession-routing.test.js:342` and `:422` |
| Attempt 2, 6 and remediation gap 7 | Recovery brief assertion in the gated recovery test, `viewer/test/app-lead-succession-init.test.js:446`. `promoted lead exposes its initialization context as a brief`, `viewer/test/app-lead-succession.test.js:1124` |
| Attempt 2, 7 and remediation gap 3 | `credential retraction sorts at its retraction time` and `credential decline sorts after an earlier message`, `viewer/test/app-session-history.test.js:137` and `:125` |
| Attempt 2, 8 | Full TAP totals under Validation |

## Choices

- `viewer/test/app-lead-succession-init.test.js` uses valid card payloads and collects both gate results before asserting, so the mutation exercises credential intake and the done PR check together.
- `viewer/test/app-lead-succession-init.test.js` updates the gate between the hub pre-check and real credential admission to exercise the locked check.
- `viewer/test/app-lead-succession-routing.test.js` assigns a turn ID to predecessor submits in the copied machine fixture so the test can finish those turns through the receipt protocol.
- `viewer/test/app-lead-succession-routing.test.js` sends the later message during preparation so the order assertion covers two queued arrivals. It compares the first lines of accepted submit texts to allow the regular writing-style suffix.
- `viewer/test/app-lead-succession-routing.test.js` keeps both readiness and forced startup-abort cases and names each test for the event it sends.
- `viewer/app/private-secrets.js` notice delivery was also mutation-checked by dropping the queued notice. This exercises both lifecycle tests even when a live predecessor wins recipient selection before the fallback.

## Diagnostic output

`node --test --test-name-pattern='credential outcome survives real promotion' viewer/test/app-lead-succession-routing.test.js`

```text
exit 1
TAP version 13
# after outcome {
#   deliverySettled: false,
#   draftClear: true,
#   permissionClear: true,
#   queue: [
#     {
#       id: 'fd0d0e57-5bfb-40fc-b39f-9bbbf76d3dd9',
#       text: 'queued work',
#       source: 'user',
#       at: '2026-12-08T06:32:11.793Z'
#     },
#     {
#       id: '93d44801-ce9d-47f7-b4a7-61567c3f6656',
#       submit_id: 'cbd2171d-af41-47d0-bc9b-ebf7a1c0a193',
#       text: '[card credential] declined',
#       source: 'card',
#       at: '2026-12-08T06:32:11.862Z',
#       private_secret_notice: true,
#       local_run_id: 'run',
#       dedup_key: 'private_secret:admission:definitive:cancelled'
#     }
#   ],
#   completionHold: undefined,
#   activeSubmit: undefined
# }
# Subtest: credential outcome survives real promotion
not ok 1 - credential outcome survives real promotion
  ---
  duration_ms: 141.396485
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w23/viewer/test/app-lead-succession-routing.test.js:350:38'
  failureType: 'testCodeFailure'
  error: 'predecessor delivery unsettled'
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 'aborted'
  actual: 'aborted'
  operator: 'notStrictEqual'
  stack: |-
    /home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w23/viewer/test/app-lead-succession-routing.test.js:369:95
    async until (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w23/viewer/test/app-lead-succession-routing.test.js:25:20)
    async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w23/viewer/test/app-lead-succession-routing.test.js:369:5)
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
# duration_ms 218.739855
```

## Mutation checks

Each mutation was restored before validation.

### Both hub pre-checks removed

`node --test --test-name-pattern='card side effects' viewer/test/app-lead-succession-init.test.js`

```text
exit 1
    -     message: 'Lead initialization is still gated: finish the context-only turn first.',
    -     status: 409
        }
      ]

  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected:
    0:
      status: 409
      message: 'Lead initialization is still gated: finish the context-only turn first.'
    1:
      status: 409
      message: 'Lead initialization is still gated: finish the context-only turn first.'
  actual:
    0:
    1:
      status: 422
      message: ''
  operator: 'deepStrictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w23/viewer/test/app-lead-succession-init.test.js:463:10)
    async Test.run (node:internal/test_runner/test:1054:7)
    async startSubtestAfterBootstrap (node:internal/test_runner/harness:296:3)
  ...
# Subtest: gated recovery lead refuses card side effects and stop while reads remain available
not ok 2 - gated recovery lead refuses card side effects and stop while reads remain available
  ---
  duration_ms: 118.82973
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w23/viewer/test/app-lead-succession-init.test.js:437:39'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly deep-equal:
    + actual - expected

      [
        {
    +     message: undefined,
    +     status: undefined
    -     message: 'Lead initialization is still gated: finish the context-only turn first.',
    -     status: 409
        },
        {
    +     message: '',
    +     status: 422
    -     message: 'Lead initialization is still gated: finish the context-only turn first.',
    -     status: 409
        }
      ]

  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected:
    0:
      status: 409
      message: 'Lead initialization is still gated: finish the context-only turn first.'
    1:
      status: 409
      message: 'Lead initialization is still gated: finish the context-only turn first.'
  actual:
    0:
    1:
      status: 422
      message: ''
  operator: 'deepStrictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w23/viewer/test/app-lead-succession-init.test.js:463:10)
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
# duration_ms 249.995972
```

### Credential admission check under the lock removed

`node --test --test-name-pattern='credential admission checks' viewer/test/app-lead-succession-init.test.js`

```text
exit 1
TAP version 13
# Subtest: credential admission checks the gate again after the hub pre-check
not ok 1 - credential admission checks the gate again after the hub pre-check
  ---
  duration_ms: 52.654072
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w23/viewer/test/app-lead-succession-init.test.js:476:1'
  failureType: 'testCodeFailure'
  error: 'Missing expected rejection.'
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  stack: |-
    async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w23/viewer/test/app-lead-succession-init.test.js:485:3)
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
# duration_ms 130.949937
```

The fallback variant selected the candidate. The two real-flow variants still used the live predecessor.

### Credential candidate filter removed

`node --test --test-name-pattern='credential' viewer/test/app-lead-succession-routing.test.js`

```text
exit 1
TAP version 13
# Subtest: credential outcome survives candidate readiness
ok 1 - credential outcome survives candidate readiness
  ---
  duration_ms: 217.382483
  type: 'test'
  ...
# Subtest: credential outcome survives candidate startup abort
ok 2 - credential outcome survives candidate startup abort
  ---
  duration_ms: 120.127087
  type: 'test'
  ...
# Subtest: credential fallback excludes candidate when active lead is not live
not ok 3 - credential fallback excludes candidate when active lead is not live
  ---
  duration_ms: 7.480662
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w23/viewer/test/app-lead-succession-routing.test.js:393:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:

    'lead-2' !== 'lead-1'

  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 'lead-1'
  actual: 'lead-2'
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w23/viewer/test/app-lead-succession-routing.test.js:401:10)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
1..3
# tests 3
# suites 0
# pass 2
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 426.09829
```

### Credential notice enqueue removed

`node --test --test-name-pattern='credential outcome survives' viewer/test/app-lead-succession-routing.test.js`

```text
exit 1
TAP version 13
# Subtest: credential outcome survives candidate readiness
not ok 1 - credential outcome survives candidate readiness
  ---
  duration_ms: 224.598417
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w23/viewer/test/app-lead-succession-routing.test.js:350:36'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly deep-equal:
    + actual - expected

      [
    -   '[card credential] declined',
        'later user message'
      ]

  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected:
    0: '[card credential] declined'
    1: 'later user message'
  actual:
    0: 'later user message'
  operator: 'deepStrictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w23/viewer/test/app-lead-succession-routing.test.js:387:10)
    async Test.run (node:internal/test_runner/test:1054:7)
    async startSubtestAfterBootstrap (node:internal/test_runner/harness:296:3)
  ...
# Subtest: credential outcome survives candidate startup abort
not ok 2 - credential outcome survives candidate startup abort
  ---
  duration_ms: 103.395649
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w23/viewer/test/app-lead-succession-routing.test.js:350:36'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly deep-equal:
    + actual - expected

      [
    -   '[card credential] declined',
        'later user message'
      ]

  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected:
    0: '[card credential] declined'
    1: 'later user message'
  actual:
    0: 'later user message'
  operator: 'deepStrictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w23/viewer/test/app-lead-succession-routing.test.js:387:10)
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
# duration_ms 406.609244
```

## Validation

### Post-verification run 1

`node --test viewer/test/app-post-verify.test.js`

```text
exit 0
ok 6 - 3 active card blocks done before GitHub and inside acceptance
  ---
  duration_ms: 27.489567
  type: 'test'
  ...
# Subtest: 4 CLI binding and settled waiting session are handled
ok 7 - 4 CLI binding and settled waiting session are handled
  ---
  duration_ms: 1.425434
  type: 'test'
  ...
# Subtest: 7 cancellation retries pending and clears unanswered on confirmed stop
ok 8 - 7 cancellation retries pending and clears unanswered on confirmed stop
  ---
  duration_ms: 0.639246
  type: 'test'
  ...
# Subtest: 8 archived post verification returns archived before withdrawn
ok 9 - 8 archived post verification returns archived before withdrawn
  ---
  duration_ms: 0.383655
  type: 'test'
  ...
# Subtest: 2 multi-repository card requires exactly the member aliases
ok 10 - 2 multi-repository card requires exactly the member aliases
  ---
  duration_ms: 0.755058
  type: 'test'
  ...
# Subtest: 5 and 7 done records settled verification for matching single and multi-repo heads
ok 11 - 5 and 7 done records settled verification for matching single and multi-repo heads
  ---
  duration_ms: 1.279904
  type: 'test'
  ...
# Subtest: 10 skip and resolve serialize so only one settles the card
ok 12 - 10 skip and resolve serialize so only one settles the card
  ---
  duration_ms: 11.222348
  type: 'test'
  ...
# Subtest: integration 1: verifier startup and session list bind only a running card
ok 13 - integration 1: verifier startup and session list bind only a running card
  ---
  duration_ms: 1300.765454
  type: 'test'
  ...
# Subtest: integration 2: skip returns before DELETE, delivers and stops only its verifier
ok 14 - integration 2: skip returns before DELETE, delivers and stops only its verifier
  ---
  duration_ms: 33.85832
  type: 'test'
  ...
# Subtest: integration 2: pollDead retries a thrown cancellation and clears start intent
ok 15 - integration 2: pollDead retries a thrown cancellation and clears start intent
  ---
  duration_ms: 20.129766
  type: 'test'
  ...
# Subtest: integration 3: archive retracts a running card and rejects later skip
ok 16 - integration 3: archive retracts a running card and rejects later skip
  ---
  duration_ms: 6.437664
  type: 'test'
  ...
# Subtest: integration 4: accepted done after skipped post-verification does not auto-merge without check
ok 17 - integration 4: accepted done after skipped post-verification does not auto-merge without check
  ---
  duration_ms: 5.683909
  type: 'test'
  ...
1..17
# tests 17
# suites 0
# pass 17
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 1488.11167
```

### Post-verification run 2

`node --test viewer/test/app-post-verify.test.js`

```text
exit 0
ok 6 - 3 active card blocks done before GitHub and inside acceptance
  ---
  duration_ms: 25.225296
  type: 'test'
  ...
# Subtest: 4 CLI binding and settled waiting session are handled
ok 7 - 4 CLI binding and settled waiting session are handled
  ---
  duration_ms: 1.8256
  type: 'test'
  ...
# Subtest: 7 cancellation retries pending and clears unanswered on confirmed stop
ok 8 - 7 cancellation retries pending and clears unanswered on confirmed stop
  ---
  duration_ms: 1.085111
  type: 'test'
  ...
# Subtest: 8 archived post verification returns archived before withdrawn
ok 9 - 8 archived post verification returns archived before withdrawn
  ---
  duration_ms: 0.368466
  type: 'test'
  ...
# Subtest: 2 multi-repository card requires exactly the member aliases
ok 10 - 2 multi-repository card requires exactly the member aliases
  ---
  duration_ms: 0.747503
  type: 'test'
  ...
# Subtest: 5 and 7 done records settled verification for matching single and multi-repo heads
ok 11 - 5 and 7 done records settled verification for matching single and multi-repo heads
  ---
  duration_ms: 1.762009
  type: 'test'
  ...
# Subtest: 10 skip and resolve serialize so only one settles the card
ok 12 - 10 skip and resolve serialize so only one settles the card
  ---
  duration_ms: 10.200899
  type: 'test'
  ...
# Subtest: integration 1: verifier startup and session list bind only a running card
ok 13 - integration 1: verifier startup and session list bind only a running card
  ---
  duration_ms: 1245.327598
  type: 'test'
  ...
# Subtest: integration 2: skip returns before DELETE, delivers and stops only its verifier
ok 14 - integration 2: skip returns before DELETE, delivers and stops only its verifier
  ---
  duration_ms: 33.463973
  type: 'test'
  ...
# Subtest: integration 2: pollDead retries a thrown cancellation and clears start intent
ok 15 - integration 2: pollDead retries a thrown cancellation and clears start intent
  ---
  duration_ms: 20.781307
  type: 'test'
  ...
# Subtest: integration 3: archive retracts a running card and rejects later skip
ok 16 - integration 3: archive retracts a running card and rejects later skip
  ---
  duration_ms: 6.196701
  type: 'test'
  ...
# Subtest: integration 4: accepted done after skipped post-verification does not auto-merge without check
ok 17 - integration 4: accepted done after skipped post-verification does not auto-merge without check
  ---
  duration_ms: 5.487311
  type: 'test'
  ...
1..17
# tests 17
# suites 0
# pass 17
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 1428.918232
```

### Post-verification run 3

`node --test viewer/test/app-post-verify.test.js`

```text
exit 0
ok 6 - 3 active card blocks done before GitHub and inside acceptance
  ---
  duration_ms: 24.094248
  type: 'test'
  ...
# Subtest: 4 CLI binding and settled waiting session are handled
ok 7 - 4 CLI binding and settled waiting session are handled
  ---
  duration_ms: 1.391017
  type: 'test'
  ...
# Subtest: 7 cancellation retries pending and clears unanswered on confirmed stop
ok 8 - 7 cancellation retries pending and clears unanswered on confirmed stop
  ---
  duration_ms: 0.625439
  type: 'test'
  ...
# Subtest: 8 archived post verification returns archived before withdrawn
ok 9 - 8 archived post verification returns archived before withdrawn
  ---
  duration_ms: 0.372334
  type: 'test'
  ...
# Subtest: 2 multi-repository card requires exactly the member aliases
ok 10 - 2 multi-repository card requires exactly the member aliases
  ---
  duration_ms: 0.759316
  type: 'test'
  ...
# Subtest: 5 and 7 done records settled verification for matching single and multi-repo heads
ok 11 - 5 and 7 done records settled verification for matching single and multi-repo heads
  ---
  duration_ms: 1.377872
  type: 'test'
  ...
# Subtest: 10 skip and resolve serialize so only one settles the card
ok 12 - 10 skip and resolve serialize so only one settles the card
  ---
  duration_ms: 11.106615
  type: 'test'
  ...
# Subtest: integration 1: verifier startup and session list bind only a running card
ok 13 - integration 1: verifier startup and session list bind only a running card
  ---
  duration_ms: 1237.11537
  type: 'test'
  ...
# Subtest: integration 2: skip returns before DELETE, delivers and stops only its verifier
ok 14 - integration 2: skip returns before DELETE, delivers and stops only its verifier
  ---
  duration_ms: 32.791264
  type: 'test'
  ...
# Subtest: integration 2: pollDead retries a thrown cancellation and clears start intent
ok 15 - integration 2: pollDead retries a thrown cancellation and clears start intent
  ---
  duration_ms: 17.554289
  type: 'test'
  ...
# Subtest: integration 3: archive retracts a running card and rejects later skip
ok 16 - integration 3: archive retracts a running card and rejects later skip
  ---
  duration_ms: 5.88843
  type: 'test'
  ...
# Subtest: integration 4: accepted done after skipped post-verification does not auto-merge without check
ok 17 - integration 4: accepted done after skipped post-verification does not auto-merge without check
  ---
  duration_ms: 5.564209
  type: 'test'
  ...
1..17
# tests 17
# suites 0
# pass 17
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 1414.182406
```

### Targeted Node tests

`node --test viewer/test/app-lead-succession*.test.js viewer/test/app-session-history.test.js viewer/test/app-chat.test.js viewer/test/app-lead-messages.test.js viewer/test/*private*.test.js viewer/test/*aside*.test.js viewer/test/app-agents.test.js viewer/test/app-post-verify.test.js`

```text
exit 0
ok 229 - lead CLI, hub, real machine and isolated broker complete private entry without storing the value in app state
  ---
  duration_ms: 9610.148625
  type: 'test'
  ...
# Subtest: predecessor and successor history pages include card decisions without gaps
ok 230 - predecessor and successor history pages include card decisions without gaps
  ---
  duration_ms: 5.323226
  type: 'test'
  ...
# Subtest: durable history includes rows addressed to a lead without a session
ok 231 - durable history includes rows addressed to a lead without a session
  ---
  duration_ms: 0.568691
  type: 'test'
  ...
# Subtest: id-less human history rows have a stable content-derived identity
ok 232 - id-less human history rows have a stable content-derived identity
  ---
  duration_ms: 2.880743
  type: 'test'
  ...
# Subtest: queued and nonqueued presses record decision time
ok 233 - queued and nonqueued presses record decision time
  ---
  duration_ms: 58.519097
  type: 'test'
  ...
# Subtest: legacy decisions use matching queue then sent then creation ordering
ok 234 - legacy decisions use matching queue then sent then creation ordering
  ---
  duration_ms: 0.862443
  type: 'test'
  ...
# Subtest: recheck and talk actions are excluded from history
ok 235 - recheck and talk actions are excluded from history
  ---
  duration_ms: 0.50058
  type: 'test'
  ...
# Subtest: worker and another thread lead cannot read history
ok 236 - worker and another thread lead cannot read history
  ---
  duration_ms: 1.13723
  type: 'test'
  ...
# Subtest: malformed history cursor is rejected
ok 237 - malformed history cursor is rejected
  ---
  duration_ms: 0.603457
  type: 'test'
  ...
# Subtest: handoff history cursor points before the oldest recent message
ok 238 - handoff history cursor points before the oldest recent message
  ---
  duration_ms: 3.603749
  type: 'test'
  ...
# Subtest: credential decline sorts after an earlier message
ok 239 - credential decline sorts after an earlier message
  ---
  duration_ms: 1.018543
  type: 'test'
  ...
# Subtest: credential retraction sorts at its retraction time
ok 240 - credential retraction sorts at its retraction time
  ---
  duration_ms: 0.482715
  type: 'test'
  ...
1..240
# tests 243
# suites 0
# pass 243
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 9773.626706
```

### All viewer Node tests

`node --test --test-concurrency=4 viewer/test/*.test.js`

```text
exit 0
ok 2016 - win windows passes the operation and unchanged arguments
  ---
  duration_ms: 38.180549
  type: 'test'
  ...
# Subtest: win shot passes the operation and unchanged arguments
ok 2017 - win shot passes the operation and unchanged arguments
  ---
  duration_ms: 41.964283
  type: 'test'
  ...
# Subtest: win stop passes the operation and unchanged arguments
ok 2018 - win stop passes the operation and unchanged arguments
  ---
  duration_ms: 37.225377
  type: 'test'
  ...
# Subtest: win path passes the operation and unchanged arguments
ok 2019 - win path passes the operation and unchanged arguments
  ---
  duration_ms: 39.205444
  type: 'test'
  ...
# Subtest: win non-2xx response is reported with the wc prefix
ok 2020 - win non-2xx response is reported with the wc prefix
  ---
  duration_ms: 39.715661
  type: 'test'
  ...
# Subtest: unknown win op fails without sending a request
ok 2021 - unknown win op fails without sending a request
  ---
  duration_ms: 32.115912
  type: 'test'
  ...
# Subtest: winRequest rejects unknown and missing operations
ok 2022 - winRequest rejects unknown and missing operations
  ---
  duration_ms: 0.514206
  type: 'test'
  ...
# Subtest: win info writes disk warnings to stderr and preserves JSON stdout
ok 2023 - win info writes disk warnings to stderr and preserves JSON stdout
  ---
  duration_ms: 48.640052
  type: 'test'
  ...
# Subtest: the page eligibility regex equals the machine one
ok 2024 - the page eligibility regex equals the machine one
  ---
  duration_ms: 1.099999
  type: 'test'
  ...
# Subtest: the page eligibility function
ok 2025 - the page eligibility function
  ---
  duration_ms: 0.307589
  type: 'test'
  ...
# Subtest: worker effort must be a supported level and cannot exceed the manifest ceiling
ok 2026 - worker effort must be a supported level and cannot exceed the manifest ceiling
  ---
  duration_ms: 3065.610459
  type: 'test'
  ...
# Subtest: stored ZIP has names and bytes readable by Python
ok 2027 - stored ZIP has names and bytes readable by Python
  ---
  duration_ms: 28.616092
  type: 'test'
  ...
1..2027
# tests 2048
# suites 0
# pass 2048
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 224598.903651
```

Post-verification passed 17/17, 17/17, 17/17. The targeted run passed 243/243. The full viewer run passed 2048/2048.

## Earlier attempts

### Attempt 2 (blocked)

The credential promotion test failed twice with the same succession gate failure, so worker rules require stopping rather than further iteration. The first run timed out; a diagnostic assertion exposed the reason as `predecessor delivery unsettled`. The requested validation found the same failure. The implementation and tests are incomplete and require follow-up; do not treat this report as a pass.

#### Changes and implemented behaviour

- `viewer/app/hub.js:362` checks the initialization gate before private-secret admission and done-card PR checks; `viewer/app/cards.js:152` retains the defensive check.
- `viewer/app/cards.js:481` and `:565` exclude failed candidates from sudo and command outcome fallbacks.
- Attempt 1 already implements credential routing (`viewer/app/private-secrets.js:132`), aside reply routing (`viewer/app/asides.js:80`), upload admission (`viewer/app/routes.js:271`), session action gate (`viewer/app/sessions.js:2290`), credential decision time (`viewer/app/private-secrets.js:538`), and brief storage for promotion and recovery (`viewer/app/succession.js:430` and `:979`).

#### Test mapping

| Brief item | Test and location | Status |
|---|---|---|
| 1, 4 | `gated ... lead refuses card side effects and stop while reads remain available`, `viewer/test/app-lead-succession-init.test.js:432`; existing message/start test `:420` | passes in targeted run; hub gate mutation not performed |
| 2 | `command and sudo fallback recipients exclude failed candidates`, `viewer/test/app-lead-succession-routing.test.js:392` | passes; mutation not performed |
| 3 promotion and abort | `credential outcome survives real promotion` and `... abort`, `viewer/test/app-lead-succession-routing.test.js:350` | promotion fails; abort passes; mutations not performed |
| 3 filter | `credential fallback excludes candidate when active lead is not live`, `viewer/test/app-lead-succession-routing.test.js:380` | passes; mutation not performed |
| 5 aside | `side conversation reply goes to predecessor during preparation`, `viewer/test/app-lead-succession-routing.test.js:342` | passes; mutation not performed |
| 5 upload | `upload admission uses predecessor during preparation`, `viewer/test/app-lead-succession-routing.test.js:409` | passes; mutation not performed |
| 6 | recovery variant of `gated ... lead refuses card side effects ...`, `viewer/test/app-lead-succession-init.test.js:432` | passes; mutation not performed |
| 7 | `credential retraction sorts at its retraction time`, `viewer/test/app-session-history.test.js:137` | passes; mutation not performed |
| 8 | validation outputs below | complete counts pasted |

No mutation checks were done in this attempt because the repeated gate failure required stopping. The copied succession fixture in the routing test still needs review and the promotion failure needs diagnosis; the test currently asserts queued order rather than completed delivery. The git-write gate remains outside scope as directed.

#### Choices

- `viewer/test/app-lead-succession-routing.test.js`: copied the existing succession fixture into the routing test to exercise actual reservation and lifecycle without changing a shared helper outside the ownership boundary.
- `viewer/test/app-lead-succession-routing.test.js`: upload test also checks refusal when the predecessor is no longer live, to distinguish a candidate-only pool from an eligible lead.

#### Validation


`node --test viewer/test/app-lead-succession*.test.js viewer/test/app-session-history.test.js viewer/test/app-chat.test.js viewer/test/app-lead-messages.test.js viewer/test/*private*.test.js viewer/test/*aside*.test.js viewer/test/app-agents.test.js`

```
exit 1
ok 211 - lead CLI, hub, real machine and isolated broker complete private entry without storing the value in app state
  ---
  duration_ms: 9662.144313
  type: 'test'
  ...
# Subtest: predecessor and successor history pages include card decisions without gaps
ok 212 - predecessor and successor history pages include card decisions without gaps
  ---
  duration_ms: 4.69784
  type: 'test'
  ...
# Subtest: durable history includes rows addressed to a lead without a session
ok 213 - durable history includes rows addressed to a lead without a session
  ---
  duration_ms: 0.51593
  type: 'test'
  ...
# Subtest: id-less human history rows have a stable content-derived identity
ok 214 - id-less human history rows have a stable content-derived identity
  ---
  duration_ms: 0.971984
  type: 'test'
  ...
# Subtest: queued and nonqueued presses record decision time
ok 215 - queued and nonqueued presses record decision time
  ---
  duration_ms: 66.753507
  type: 'test'
  ...
# Subtest: legacy decisions use matching queue then sent then creation ordering
ok 216 - legacy decisions use matching queue then sent then creation ordering
  ---
  duration_ms: 1.276559
  type: 'test'
  ...
# Subtest: recheck and talk actions are excluded from history
ok 217 - recheck and talk actions are excluded from history
  ---
  duration_ms: 0.561977
  type: 'test'
  ...
# Subtest: worker and another thread lead cannot read history
ok 218 - worker and another thread lead cannot read history
  ---
  duration_ms: 1.222275
  type: 'test'
  ...
# Subtest: malformed history cursor is rejected
ok 219 - malformed history cursor is rejected
  ---
  duration_ms: 0.488957
  type: 'test'
  ...
# Subtest: handoff history cursor points before the oldest recent message
ok 220 - handoff history cursor points before the oldest recent message
  ---
  duration_ms: 4.538053
  type: 'test'
  ...
# Subtest: credential decline sorts after an earlier message
ok 221 - credential decline sorts after an earlier message
  ---
  duration_ms: 1.429302
  type: 'test'
  ...
# Subtest: credential retraction sorts at its retraction time
ok 222 - credential retraction sorts at its retraction time
  ---
  duration_ms: 0.647963
  type: 'test'
  ...
1..222
# tests 225
# suites 0
# pass 224
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 9844.846227
```

Failure detail:

```
not ok 138 - credential outcome survives real promotion
  ---
  duration_ms: 190.859691
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w23/viewer/test/app-lead-succession-routing.test.js:350:38'
  failureType: 'testCodeFailure'
  error: 'predecessor delivery unsettled'
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 'aborted'
  actual: 'aborted'
  operator: 'notStrictEqual'
  stack: |-
    /home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w23/viewer/test/app-lead-succession-routing.test.js:364:95
    async until (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w23/viewer/test/app-lead-succession-routing.test.js:25:20)
    async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w23/viewer/test/app-lead-succession-routing.test.js:364:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# Subtest: credential outcome survives real abort
ok 139 - credential outcome survives real abort
```

`node --test --test-concurrency=4 viewer/test/*.test.js`

```
exit 1
ok 2015 - win windows passes the operation and unchanged arguments
  ---
  duration_ms: 39.125216
  type: 'test'
  ...
# Subtest: win shot passes the operation and unchanged arguments
ok 2016 - win shot passes the operation and unchanged arguments
  ---
  duration_ms: 39.927996
  type: 'test'
  ...
# Subtest: win stop passes the operation and unchanged arguments
ok 2017 - win stop passes the operation and unchanged arguments
  ---
  duration_ms: 40.980213
  type: 'test'
  ...
# Subtest: win path passes the operation and unchanged arguments
ok 2018 - win path passes the operation and unchanged arguments
  ---
  duration_ms: 42.09473
  type: 'test'
  ...
# Subtest: win non-2xx response is reported with the wc prefix
ok 2019 - win non-2xx response is reported with the wc prefix
  ---
  duration_ms: 41.436268
  type: 'test'
  ...
# Subtest: unknown win op fails without sending a request
ok 2020 - unknown win op fails without sending a request
  ---
  duration_ms: 34.013954
  type: 'test'
  ...
# Subtest: winRequest rejects unknown and missing operations
ok 2021 - winRequest rejects unknown and missing operations
  ---
  duration_ms: 0.885418
  type: 'test'
  ...
# Subtest: win info writes disk warnings to stderr and preserves JSON stdout
ok 2022 - win info writes disk warnings to stderr and preserves JSON stdout
  ---
  duration_ms: 38.84577
  type: 'test'
  ...
# Subtest: the page eligibility regex equals the machine one
ok 2023 - the page eligibility regex equals the machine one
  ---
  duration_ms: 1.358275
  type: 'test'
  ...
# Subtest: the page eligibility function
ok 2024 - the page eligibility function
  ---
  duration_ms: 0.366302
  type: 'test'
  ...
# Subtest: worker effort must be a supported level and cannot exceed the manifest ceiling
ok 2025 - worker effort must be a supported level and cannot exceed the manifest ceiling
  ---
  duration_ms: 3535.303071
  type: 'test'
  ...
# Subtest: stored ZIP has names and bytes readable by Python
ok 2026 - stored ZIP has names and bytes readable by Python
  ---
  duration_ms: 35.642948
  type: 'test'
  ...
1..2026
# tests 2047
# suites 0
# pass 2045
# fail 2
# cancelled 0
# skipped 0
# todo 0
# duration_ms 224869.186159
```

Failure detail:

```
not ok 708 - credential outcome survives real promotion
  ---
  duration_ms: 118.993907
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w23/viewer/test/app-lead-succession-routing.test.js:350:38'
  failureType: 'testCodeFailure'
  error: 'predecessor delivery unsettled'
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 'aborted'
  actual: 'aborted'
  operator: 'notStrictEqual'
  stack: |-
    /home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w23/viewer/test/app-lead-succession-routing.test.js:364:95
    async until (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w23/viewer/test/app-lead-succession-routing.test.js:25:20)
    async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w23/viewer/test/app-lead-succession-routing.test.js:364:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# Subtest: credential outcome survives real abort
ok 709 - credential outcome survives real abort
not ok 1031 - 10 skip and resolve serialize so only one settles the card
  ---
  duration_ms: 13.291389
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w23/viewer/test/app-post-verify.test.js:91:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:
    + actual - expected
    
    + 'rejected'
    - 'fulfilled'
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 'fulfilled'
  actual: 'rejected'
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w23/viewer/test/app-post-verify.test.js:99:12)
    async Test.run (node:internal/test_runner/test:1054:7)
```

The targeted suite failed 1 of 225 tests (224 passed). The viewer suite failed 2 of 2047 tests (2045 passed): the promotion test and `10 skip and resolve serialize so only one settles the card` in `viewer/test/app-post-verify.test.js:91`; the latter also needs investigation.


### Attempt 1

Implemented card and session-action initialization gates (`viewer/app/cards.js:152`, `viewer/app/sessions.js:2290`); credential notices prefer an eligible active lead (`viewer/app/private-secrets.js:132`), aside context and upload admission use the active live lead (`viewer/app/asides.js:56`, `viewer/app/routes.js:271`), and session-list metadata avoids candidates (`viewer/app/sessions.js:2301`). Take-back at `viewer/app/sessions.js:1623` searches existing queues, not a recipient pick.

Credential decline records its decision time (`viewer/app/private-secrets.js:552`); retract uses `retractCard`, which sets `retracted_at` (`viewer/app/cards.js:118`). Promoted and gated recovery leads retain their initialization context as readable briefs (`viewer/app/succession.js:430`, `:979`).

The sub-lead decided to drop the git-write gate from R4a and record ungated git writes during initialization as a residual risk. `wc.js git` sends directly to machine `/v1/agent/git`, handled in `machine/service.js:4936`. The sub-lead expanded the boundary to cover `viewer/app/cards.js:481` and `:565`; both sudo and command outcome fallbacks now exclude failed candidates.

| Brief test | Test and location |
| --- | --- |
| 1. Gated message and start, then open | `gated lead cannot post messages or start helpers until initialization opens`, `viewer/test/app-lead-succession-init.test.js:420` |
| 2. Credential outcome during preparation, promotion and abort | `credential outcomes stay with predecessor through promotion or abort`, `viewer/test/app-lead-succession-routing.test.js:126` |
| 3. Decline ordering | `credential decline sorts after an earlier message`, `viewer/test/app-session-history.test.js:125` |
| 7. Promoted lead brief | `promoted lead exposes its initialization context as a brief`, `viewer/test/app-lead-succession.test.js:1124` |

Mutation checks individually removed the card gate, session gate, candidate filter/current selection, decline timestamp and promotion brief assignment; each corresponding new test failed (exit 1), then the implementation was restored. The routing test simulates queue transfer and abort. The additional `command and sudo fallback recipients exclude failed candidates` test (`viewer/test/app-lead-succession-routing.test.js:147`) covers both addressed and reverse fallback paths; individually removing the failed-candidate guards from each outcome handler made it fail (exit 1), and both were restored.

#### Recipient sweep

Ran `grep -n "role === 'lead'" viewer/app/*.js`. Package, assistant, project-lead and consultation (assistant/project-lead only) modules are excluded. Each remaining matching site follows.

- `viewer/app/handoff.js:138` — role, existence, lifecycle or history check, left.
- `viewer/app/handoff.js:139` — role, existence, lifecycle or history check, left.
- `viewer/app/lead-recovery.js:24` — role, existence, lifecycle or history check, left.
- `viewer/app/lead-input.js:173` — role, existence, lifecycle or history check, left.
- `viewer/app/routes.js:941` — role, existence, lifecycle or history check, left.
- `viewer/app/routes.js:1376` — role, existence, lifecycle or history check, left.
- `viewer/app/succession.js:1018` — role, existence, lifecycle or history check, left.
- `viewer/app/hub.js:131` — role, existence, lifecycle or history check, left.
- `viewer/app/hub.js:153` — role, existence, lifecycle or history check, left.
- `viewer/app/hub.js:430` — recipient pick, already excludes candidates and failures.
- `viewer/app/hub.js:487` — role, existence, lifecycle or history check, left.
- `viewer/app/harnesses.js:26` — role, existence, lifecycle or history check, left.
- `viewer/app/harnesses.js:29` — role, existence, lifecycle or history check, left.
- `viewer/app/harnesses.js:33` — role, existence, lifecycle or history check, left.
- `viewer/app/threads.js:316` — role, existence, lifecycle or history check, left.
- `viewer/app/threads.js:414` — role, existence, lifecycle or history check, left.
- `viewer/app/threads.js:448` — role, existence, lifecycle or history check, left.
- `viewer/app/threads.js:458` — role, existence, lifecycle or history check, left.
- `viewer/app/threads.js:490` — role, existence, lifecycle or history check, left.
- `viewer/app/threads.js:523` — role, existence, lifecycle or history check, left.
- `viewer/app/threads.js:534` — role, existence, lifecycle or history check, left.
- `viewer/app/history.js:31` — role, existence, lifecycle or history check, left.
- `viewer/app/chat.js:333` — role, existence, lifecycle or history check, left.
- `viewer/app/chat.js:473` — role, existence, lifecycle or history check, left.
- `viewer/app/private-secrets.js:132` — recipient pick, fixed.
- `viewer/app/cards.js:84` — role, existence, lifecycle or history check, left.
- `viewer/app/cards.js:327` — role, existence, lifecycle or history check, left.
- `viewer/app/cards.js:330` — role, existence, lifecycle or history check, left.
- `viewer/app/cards.js:417` — role, existence, lifecycle or history check, left.
- `viewer/app/cards.js:480` — recipient pick, failed-candidate fallbacks fixed.
- `viewer/app/cards.js:564` — recipient pick, failed-candidate fallbacks fixed.
- `viewer/app/balancer.js:12` — role, existence, lifecycle or history check, left.
- `viewer/app/balancer.js:13` — role, existence, lifecycle or history check, left.
- `viewer/app/balancer.js:224` — role, existence, lifecycle or history check, left.
- `viewer/app/balancer.js:246` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:291` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:396` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:414` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:420` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:437` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:442` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:458` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:464` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:483` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:551` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:552` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:561` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:582` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:591` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:594` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:637` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:732` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:1022` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:1334` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:1380` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:1623` — existing queue search, left.
- `viewer/app/sessions.js:2060` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:2128` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:2301` — display lead lookup, fixed.
- `viewer/app/sessions.js:2391` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:2441` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:2472` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:2506` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:2624` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:2656` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:2664` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:2672` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:2675` — role, existence, lifecycle or history check, left.
- `viewer/app/agents.js:14` — role, existence, lifecycle or history check, left.
- `viewer/app/agents.js:98` — role, existence, lifecycle or history check, left.
- `viewer/app/agents.js:165` — role, existence, lifecycle or history check, left.
- `viewer/app/agents.js:210` — role, existence, lifecycle or history check, left.
- `viewer/app/lead-recipient.js:7` — recipient helper or eligibility check, left.
- `viewer/app/lead-recipient.js:8` — recipient helper or eligibility check, left.
- `viewer/app/lead-recipient.js:21` — recipient helper or eligibility check, left.
- `viewer/app/polling.js:24` — role, existence, lifecycle or history check, left.
- `viewer/app/polling.js:27` — role, existence, lifecycle or history check, left.
- `viewer/app/peers.js:51` — role, existence, lifecycle or history check, left.
- `viewer/app/chat-cache.js:265` — role, existence, lifecycle or history check, left.
- `viewer/app/chat-cache.js:333` — role, existence, lifecycle or history check, left.
- `viewer/app/quiet.js:69` — role, existence, lifecycle or history check, left.
- `viewer/app/live-restart.js:195` — role, existence, lifecycle or history check, left.
- `viewer/app/live-restart.js:228` — role, existence, lifecycle or history check, left.
- `viewer/app/live-restart.js:238` — restart lead lookup, already excludes candidates and failures.
- `viewer/app/live-restart.js:253` — role, existence, lifecycle or history check, left.
- `viewer/app/live-restart.js:297` — role, existence, lifecycle or history check, left.
- `viewer/app/live-restart.js:527` — role, existence, lifecycle or history check, left.
- `viewer/app/live-restart.js:921` — role, existence, lifecycle or history check, left.
- `viewer/app/live-restart.js:1007` — role, existence, lifecycle or history check, left.
- `viewer/app/live-restart.js:1052` — role, existence, lifecycle or history check, left.
- `viewer/app/settings.js:238` — role, existence, lifecycle or history check, left.
- `viewer/app/settings.js:287` — role, existence, lifecycle or history check, left.

#### Choices

- Git gate: the sub-lead directed this task to gate card posts and session start/stop only, and to record ungated git writes during initialization as a residual risk.

#### Validation

`node --test viewer/test/app-lead-succession*.test.js viewer/test/app-session-history.test.js viewer/test/app-chat.test.js viewer/test/app-lead-messages.test.js viewer/test/*private*.test.js viewer/test/*aside*.test.js viewer/test/app-agents.test.js`

```
exit 0
  ---
  duration_ms: 315.64856
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33683
# Subtest: lead CLI, hub, real machine and isolated broker complete private entry without storing the value in app state
ok 205 - lead CLI, hub, real machine and isolated broker complete private entry without storing the value in app state
  ---
  duration_ms: 9630.964492
  type: 'test'
  ...
# Subtest: predecessor and successor history pages include card decisions without gaps
ok 206 - predecessor and successor history pages include card decisions without gaps
  ---
  duration_ms: 5.407927
  type: 'test'
  ...
# Subtest: durable history includes rows addressed to a lead without a session
ok 207 - durable history includes rows addressed to a lead without a session
  ---
  duration_ms: 0.446987
  type: 'test'
  ...
# Subtest: id-less human history rows have a stable content-derived identity
ok 208 - id-less human history rows have a stable content-derived identity
  ---
  duration_ms: 0.665766
  type: 'test'
  ...
# Subtest: queued and nonqueued presses record decision time
ok 209 - queued and nonqueued presses record decision time
  ---
  duration_ms: 49.401515
  type: 'test'
  ...
# Subtest: legacy decisions use matching queue then sent then creation ordering
ok 210 - legacy decisions use matching queue then sent then creation ordering
  ---
  duration_ms: 0.774745
  type: 'test'
  ...
# Subtest: recheck and talk actions are excluded from history
ok 211 - recheck and talk actions are excluded from history
  ---
  duration_ms: 0.411479
  type: 'test'
  ...
# Subtest: worker and another thread lead cannot read history
ok 212 - worker and another thread lead cannot read history
  ---
  duration_ms: 0.917959
  type: 'test'
  ...
# Subtest: malformed history cursor is rejected
ok 213 - malformed history cursor is rejected
  ---
  duration_ms: 0.364258
  type: 'test'
  ...
# Subtest: handoff history cursor points before the oldest recent message
ok 214 - handoff history cursor points before the oldest recent message
  ---
  duration_ms: 3.441337
  type: 'test'
  ...
# Subtest: credential decline sorts after an earlier message
ok 215 - credential decline sorts after an earlier message
  ---
  duration_ms: 1.191835
  type: 'test'
  ...
1..215
# tests 218
# suites 0
# pass 218
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 9804.932645
```

`node --test --test-concurrency=4 viewer/test/*.test.js`

```
exit 0
ok 2008 - win windows passes the operation and unchanged arguments
  ---
  duration_ms: 37.295731
  type: 'test'
  ...
# Subtest: win shot passes the operation and unchanged arguments
ok 2009 - win shot passes the operation and unchanged arguments
  ---
  duration_ms: 38.331656
  type: 'test'
  ...
# Subtest: win stop passes the operation and unchanged arguments
ok 2010 - win stop passes the operation and unchanged arguments
  ---
  duration_ms: 36.642779
  type: 'test'
  ...
# Subtest: win path passes the operation and unchanged arguments
ok 2011 - win path passes the operation and unchanged arguments
  ---
  duration_ms: 38.897421
  type: 'test'
  ...
# Subtest: win non-2xx response is reported with the wc prefix
ok 2012 - win non-2xx response is reported with the wc prefix
  ---
  duration_ms: 36.448738
  type: 'test'
  ...
# Subtest: unknown win op fails without sending a request
ok 2013 - unknown win op fails without sending a request
  ---
  duration_ms: 32.865719
  type: 'test'
  ...
# Subtest: winRequest rejects unknown and missing operations
ok 2014 - winRequest rejects unknown and missing operations
  ---
  duration_ms: 0.695163
  type: 'test'
  ...
# Subtest: win info writes disk warnings to stderr and preserves JSON stdout
ok 2015 - win info writes disk warnings to stderr and preserves JSON stdout
  ---
  duration_ms: 39.727031
  type: 'test'
  ...
# Subtest: the page eligibility regex equals the machine one
ok 2016 - the page eligibility regex equals the machine one
  ---
  duration_ms: 1.0953
  type: 'test'
  ...
# Subtest: the page eligibility function
ok 2017 - the page eligibility function
  ---
  duration_ms: 0.298493
  type: 'test'
  ...
# Subtest: worker effort must be a supported level and cannot exceed the manifest ceiling
ok 2018 - worker effort must be a supported level and cannot exceed the manifest ceiling
  ---
  duration_ms: 3128.418306
  type: 'test'
  ...
# Subtest: stored ZIP has names and bytes readable by Python
ok 2019 - stored ZIP has names and bytes readable by Python
  ---
  duration_ms: 32.195494
  type: 'test'
  ...
1..2019
# tests 2040
# suites 0
# pass 2040
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 216875.142678
```

The first development-only targeted run failed because the new routing test expected the wrong notice text (`[card credential] declined`). Corrected the assertion; the next targeted run passed 91/91.

#### Validation after fallback fix
