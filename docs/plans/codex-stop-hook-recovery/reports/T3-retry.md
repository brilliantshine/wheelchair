# T3 focused retry

## Changes

- `viewer/app/sessions.js`: carry verified reports, fence active completion ownership, distinguish successful quota expiry from interrupted resumption, preserve structured receipt attribution and exact retried generation queue-index eligibility, and filter unsupported structured quota readings. The exact retry generation and structured reassessment are private in session projections.
- `viewer/app/lead-recovery.js`: compare and retain verified structured downgrade model and effort once, without quota actions when evidence is absent; a scanner-won ordinary limit retains reset ownership. Structured receipt lookup does not prematurely settle a turn. Legacy downgrade recovery remains on its existing path.
- `viewer/test/app-codex-stop.test.js`: direct hub fixtures for no ordinary evidence, reserve evidence, recovered limit and delayed duplicate, independent older downgrade, successful report at quota, and the salvaged stale and successful-expiry cases.
- `viewer/test/app-thread-work.test.js`: exact retry generation index eligibility and supersession.

The lead clarified that missing-quota reassessment is a saved comparison without a recovery hold, timer or switch. This branch uses the verified event contract; integrated machine/Stop fixtures and Check Once Built remain with the starter as briefed.

## Choices

- `lead-recovery.js`: retain the latest private structured comparison with observed and expected model/effort, match flags, turn and pane identities and observation time.
- `sessions.js`: strip the reassessment and `managed_turn_retry_generation` from public session projection.
- `sessions.js`: accept a structured `unknown` quota reading only with the verifier's reached marker; the verifier decides whether it is genuinely bucketless and no named bucket occurred.
- `sessions.js`: use a structured reading's limit rather than a bare `limit-hit` timestamp as the basis for its hold.
- `sessions.js`: fence healthy model evidence as well as downgrade evidence against stale structured turns.
- `app-codex-stop.test.js`: use direct hub fixtures and a distinct late delivery ID to prove once-only handling independently from recovery.
- `app-codex-stop.test.js`: include an explicit reserve-reading fixture in addition to the missing-reading case.
- `app-thread-work.test.js`: check both supersession and completion remove the retry index entry.
- `reports/T3-retry.md`: write a separate retry report, leaving the previous attempt's report untouched.

## Validation

### Focused suite before final changes

`node --test viewer/test/app-codex-stop.test.js`

```text
exit 0
TAP version 13
# Subtest: older structured failure cannot end the successor or create a failure card
ok 1 - older structured failure cannot end the successor or create a failure card
  ---
  duration_ms: 19.685963
  type: 'test'
  ...
# Subtest: successful structured quota expiry releases without adding Continue
ok 2 - successful structured quota expiry releases without adding Continue
  ---
  duration_ms: 9.102694
  type: 'test'
  ...
# Subtest: recovered ordinary limit with downgrade owns reset and guarded Continue
ok 3 - recovered ordinary limit with downgrade owns reset and guarded Continue
  ---
  duration_ms: 13.702526
  type: 'test'
  ...
# Subtest: old structured downgrade cannot change successor hold, account, or failure card
ok 4 - old structured downgrade cannot change successor hold, account, or failure card
  ---
  duration_ms: 8.403032
  type: 'test'
  ...
# Subtest: verified successful report is delivered once while quota holds later work
ok 5 - verified successful report is delivered once while quota holds later work
  ---
  duration_ms: 10.241331
  type: 'test'
  ...
1..5
# tests 5
# suites 0
# pass 5
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 139.668611
```

### Focused suite after reassessment

`node --test viewer/test/app-codex-stop.test.js`

```text
exit 0
TAP version 13
# Subtest: older structured failure cannot end the successor or create a failure card
ok 1 - older structured failure cannot end the successor or create a failure card
  ---
  duration_ms: 18.283393
  type: 'test'
  ...
# Subtest: successful structured quota expiry releases without adding Continue
ok 2 - successful structured quota expiry releases without adding Continue
  ---
  duration_ms: 8.508702
  type: 'test'
  ...
# Subtest: recovered ordinary limit with downgrade owns reset and guarded Continue
ok 3 - recovered ordinary limit with downgrade owns reset and guarded Continue
  ---
  duration_ms: 12.765722
  type: 'test'
  ...
# Subtest: old structured downgrade cannot change successor hold, account, or failure card
ok 4 - old structured downgrade cannot change successor hold, account, or failure card
  ---
  duration_ms: 8.834316
  type: 'test'
  ...
# Subtest: verified successful report is delivered once while quota holds later work
ok 5 - verified successful report is delivered once while quota holds later work
  ---
  duration_ms: 10.711831
  type: 'test'
  ...
# Subtest: structured downgrade without ordinary evidence compares model and effort once without quota action
ok 6 - structured downgrade without ordinary evidence compares model and effort once without quota action
  ---
  duration_ms: 11.495434
  type: 'test'
  ...
1..6
# tests 6
# suites 0
# pass 6
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 147.176539
```

### Required suite before reserve filter

`node --test viewer/test/app-codex-stop.test.js viewer/test/app-codex-missed-turn-end.test.js viewer/test/app-switch.test.js viewer/test/app-thread-work.test.js`

```text
exit 0
ok 43 - protected recovery preserves assistant and project lead scope
  ---
  duration_ms: 57.618076
  type: 'test'
  ...
# Subtest: ordinary switch POST rejection with attached downgrade_evidence establishes protected hold with queue and effort
ok 44 - ordinary switch POST rejection with attached downgrade_evidence establishes protected hold with queue and effort
  ---
  duration_ms: 32.849117
  type: 'test'
  ...
# Subtest: destination reassessment compares against recovered original effort when configured pin is blank
ok 45 - destination reassessment compares against recovered original effort when configured pin is blank
  ---
  duration_ms: 37.881065
  type: 'test'
  ...
# Subtest: ordinary switch rollback uses classified ordinary reset instead of later unclassified general cap
ok 46 - ordinary switch rollback uses classified ordinary reset instead of later unclassified general cap
  ---
  duration_ms: 36.154882
  type: 'test'
  ...
# Subtest: legacy active cap followed by classified ordinary no-window reading uses one-hour fallback
ok 47 - legacy active cap followed by classified ordinary no-window reading uses one-hour fallback
  ---
  duration_ms: 32.473335
  type: 'test'
  ...
# Subtest: durable ready outcome effort overrides null hub request in continuation and saved source_effort
ok 48 - durable ready outcome effort overrides null hub request in continuation and saved source_effort
  ---
  duration_ms: 33.797187
  type: 'test'
  ...
# Subtest: subsequent downgrade after machine-confirmed high launch keeps high effort over copied low context
ok 49 - subsequent downgrade after machine-confirmed high launch keeps high effort over copied low context
  ---
  duration_ms: 107.830618
  type: 'test'
  ...
# Subtest: ThreadWork indexes each scheduled work kind and respects archived boundaries
ok 50 - ThreadWork indexes each scheduled work kind and respects archived boundaries
  ---
  duration_ms: 1.80322
  type: 'test'
  ...
# Subtest: ThreadWork probe guards 404 pruning against concurrent writes without retaining idle metadata
ok 51 - ThreadWork probe guards 404 pruning against concurrent writes without retaining idle metadata
  ---
  duration_ms: 0.224792
  type: 'test'
  ...
# Subtest: ThreadWork startup seeding does not regress writes or deletions committed during seed
ok 52 - ThreadWork startup seeding does not regress writes or deletions committed during seed
  ---
  duration_ms: 0.326066
  type: 'test'
  ...
# Subtest: ThreadWork.candidateIds seeds once lazily and avoids subsequent allThreads scans
ok 53 - ThreadWork.candidateIds seeds once lazily and avoids subsequent allThreads scans
  ---
  duration_ms: 0.607075
  type: 'test'
  ...
# Subtest: queue retry index retains only the exact running retried generation with an empty queue
ok 54 - queue retry index retains only the exact running retried generation with an empty queue
  ---
  duration_ms: 0.222897
  type: 'test'
  ...
1..54
# tests 54
# suites 0
# pass 54
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 96410.982583
```

### Focused suite after reserve filter

`node --test viewer/test/app-codex-stop.test.js`

```text
exit 0
TAP version 13
# Subtest: older structured failure cannot end the successor or create a failure card
ok 1 - older structured failure cannot end the successor or create a failure card
  ---
  duration_ms: 17.868899
  type: 'test'
  ...
# Subtest: successful structured quota expiry releases without adding Continue
ok 2 - successful structured quota expiry releases without adding Continue
  ---
  duration_ms: 9.368697
  type: 'test'
  ...
# Subtest: recovered ordinary limit with downgrade owns reset and guarded Continue
ok 3 - recovered ordinary limit with downgrade owns reset and guarded Continue
  ---
  duration_ms: 13.290082
  type: 'test'
  ...
# Subtest: old structured downgrade cannot change successor hold, account, or failure card
ok 4 - old structured downgrade cannot change successor hold, account, or failure card
  ---
  duration_ms: 8.942379
  type: 'test'
  ...
# Subtest: verified successful report is delivered once while quota holds later work
ok 5 - verified successful report is delivered once while quota holds later work
  ---
  duration_ms: 9.592698
  type: 'test'
  ...
# Subtest: structured downgrade without ordinary evidence compares model and effort once without quota action
ok 6 - structured downgrade without ordinary evidence compares model and effort once without quota action
  ---
  duration_ms: 9.983407
  type: 'test'
  ...
# Subtest: structured reserve reading cannot impose an ordinary hold or placement limit
ok 7 - structured reserve reading cannot impose an ordinary hold or placement limit
  ---
  duration_ms: 7.209866
  type: 'test'
  ...
1..7
# tests 7
# suites 0
# pass 7
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 154.206119
```

### Mutation checks

Each command below intentionally ran against a temporarily broken implementation; exit 1 confirms the fixture detects the regression. The original implementation was restored after each command.

`node --test --test-name-pattern='recovered ordinary limit with downgrade' viewer/test/app-codex-stop.test.js`

```text
exit 1 (expected)
TAP version 13
# Subtest: recovered ordinary limit with downgrade owns reset and guarded Continue
not ok 1 - recovered ordinary limit with downgrade owns reset and guarded Continue
  ---
  duration_ms: 21.923795
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-40d1cab81cf2-w10/viewer/test/app-codex-stop.test.js:49:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:
    
    'low' !== 'high'
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 'high'
  actual: 'low'
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-40d1cab81cf2-w10/viewer/test/app-codex-stop.test.js:58:10)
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
# duration_ms 98.094471
```

`node --test --test-name-pattern='old structured downgrade' viewer/test/app-codex-stop.test.js`

```text
exit 1 (expected)
TAP version 13
# Subtest: old structured downgrade cannot change successor hold, account, or failure card
not ok 1 - old structured downgrade cannot change successor hold, account, or failure card
  ---
  duration_ms: 22.563974
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-40d1cab81cf2-w10/viewer/test/app-codex-stop.test.js:72:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:
    
    undefined !== 'new'
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 'new'
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-40d1cab81cf2-w10/viewer/test/app-codex-stop.test.js:81:10)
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
# duration_ms 96.594632
```

`node --test --test-name-pattern='verified successful report' viewer/test/app-codex-stop.test.js`

```text
exit 1 (expected)
TAP version 13
# Subtest: verified successful report is delivered once while quota holds later work
not ok 1 - verified successful report is delivered once while quota holds later work
  ---
  duration_ms: 22.065056
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-40d1cab81cf2-w10/viewer/test/app-codex-stop.test.js:90:1'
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
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-40d1cab81cf2-w10/viewer/test/app-codex-stop.test.js:104:10)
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
# duration_ms 96.222437
```

`node --test --test-name-pattern='structured downgrade without ordinary evidence' viewer/test/app-codex-stop.test.js`

```text
exit 1 (expected)
TAP version 13
# Subtest: structured downgrade without ordinary evidence compares model and effort once without quota action
not ok 1 - structured downgrade without ordinary evidence compares model and effort once without quota action
  ---
  duration_ms: 23.998
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-40d1cab81cf2-w10/viewer/test/app-codex-stop.test.js:110:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly deep-equal:
    + actual - expected
    
    + undefined
    - {
    -   account: 'default-gpt',
    -   at: '2026-01-01T00:00:00.000Z',
    -   effort: 'medium',
    -   effort_matches: false,
    -   expected_effort: 'high',
    -   expected_model: 'gpt-6.1-sol',
    -   model: 'gpt-6-luna',
    -   model_matches: false,
    -   pane_generation: 1,
    -   turn_generation: 'new'
    - }
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected:
    model: 'gpt-6-luna'
    effort: 'medium'
    expected_model: 'gpt-6.1-sol'
    expected_effort: 'high'
    model_matches: false
    effort_matches: false
    account: 'default-gpt'
    pane_generation: 1
    turn_generation: 'new'
    at: '2026-01-01T00:00:00.000Z'
  operator: 'deepStrictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-40d1cab81cf2-w10/viewer/test/app-codex-stop.test.js:118:10)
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
# duration_ms 100.025403
```

`node --test --test-name-pattern='queue retry index retains' viewer/test/app-thread-work.test.js`

```text
exit 1 (expected)
TAP version 13
# Subtest: queue retry index retains only the exact running retried generation with an empty queue
not ok 1 - queue retry index retains only the exact running retried generation with an empty queue
  ---
  duration_ms: 1.31807
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-40d1cab81cf2-w10/viewer/test/app-thread-work.test.js:143:1'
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
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-40d1cab81cf2-w10/viewer/test/app-thread-work.test.js:148:10)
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
# duration_ms 64.396859
```

`node --test --test-name-pattern='structured reserve reading' viewer/test/app-codex-stop.test.js`

```text
exit 1 (expected)
TAP version 13
# Subtest: structured reserve reading cannot impose an ordinary hold or placement limit
not ok 1 - structured reserve reading cannot impose an ordinary hold or placement limit
  ---
  duration_ms: 22.994594
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-40d1cab81cf2-w10/viewer/test/app-codex-stop.test.js:139:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:
    + actual - expected
    
    + '2026-12-07T09:41:33.914Z'
    - undefined
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  actual: '2026-12-07T09:41:33.914Z'
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-40d1cab81cf2-w10/viewer/test/app-codex-stop.test.js:149:10)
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
# duration_ms 106.731266
```

### Final required suite

`node --test viewer/test/app-codex-stop.test.js viewer/test/app-codex-missed-turn-end.test.js viewer/test/app-switch.test.js viewer/test/app-thread-work.test.js`

```text
exit 0
ok 44 - protected recovery preserves assistant and project lead scope
  ---
  duration_ms: 55.724127
  type: 'test'
  ...
# Subtest: ordinary switch POST rejection with attached downgrade_evidence establishes protected hold with queue and effort
ok 45 - ordinary switch POST rejection with attached downgrade_evidence establishes protected hold with queue and effort
  ---
  duration_ms: 32.45674
  type: 'test'
  ...
# Subtest: destination reassessment compares against recovered original effort when configured pin is blank
ok 46 - destination reassessment compares against recovered original effort when configured pin is blank
  ---
  duration_ms: 38.434521
  type: 'test'
  ...
# Subtest: ordinary switch rollback uses classified ordinary reset instead of later unclassified general cap
ok 47 - ordinary switch rollback uses classified ordinary reset instead of later unclassified general cap
  ---
  duration_ms: 36.473357
  type: 'test'
  ...
# Subtest: legacy active cap followed by classified ordinary no-window reading uses one-hour fallback
ok 48 - legacy active cap followed by classified ordinary no-window reading uses one-hour fallback
  ---
  duration_ms: 30.755185
  type: 'test'
  ...
# Subtest: durable ready outcome effort overrides null hub request in continuation and saved source_effort
ok 49 - durable ready outcome effort overrides null hub request in continuation and saved source_effort
  ---
  duration_ms: 30.413138
  type: 'test'
  ...
# Subtest: subsequent downgrade after machine-confirmed high launch keeps high effort over copied low context
ok 50 - subsequent downgrade after machine-confirmed high launch keeps high effort over copied low context
  ---
  duration_ms: 104.193433
  type: 'test'
  ...
# Subtest: ThreadWork indexes each scheduled work kind and respects archived boundaries
ok 51 - ThreadWork indexes each scheduled work kind and respects archived boundaries
  ---
  duration_ms: 1.56336
  type: 'test'
  ...
# Subtest: ThreadWork probe guards 404 pruning against concurrent writes without retaining idle metadata
ok 52 - ThreadWork probe guards 404 pruning against concurrent writes without retaining idle metadata
  ---
  duration_ms: 0.378977
  type: 'test'
  ...
# Subtest: ThreadWork startup seeding does not regress writes or deletions committed during seed
ok 53 - ThreadWork startup seeding does not regress writes or deletions committed during seed
  ---
  duration_ms: 0.520158
  type: 'test'
  ...
# Subtest: ThreadWork.candidateIds seeds once lazily and avoids subsequent allThreads scans
ok 54 - ThreadWork.candidateIds seeds once lazily and avoids subsequent allThreads scans
  ---
  duration_ms: 0.905106
  type: 'test'
  ...
# Subtest: queue retry index retains only the exact running retried generation with an empty queue
ok 55 - queue retry index retains only the exact running retried generation with an empty queue
  ---
  duration_ms: 0.323401
  type: 'test'
  ...
1..55
# tests 55
# suites 0
# pass 55
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 96198.877865
```
