# T1b — buffered terminal lead Enter

## Cause

The lead input retry and final Enter gates independently rejected takeover, visible draft rendering, and missing boundaries before applying own-paste's ownership decision. The lead input sender owns these gates and receipt evidence, so it must consult the shared decision at each Enter checkpoint and retain an available prior boundary rather than guessing at delivery.

The first implementation also replaced the pre-existing fresh-send fallback and returned the shared decision's generic unconfirmed reason instead of the composer gate's more precise reason. The final checkpoint owns these admission and reason mappings; the follow-up retains fresh-send behavior while using the shared ownership decision on buffered retries.

## Changes

- `machine/lib/lead-input.js`: use `mayEnter` with the stored paste record, visible chip, continuity and lease in the retry, pre-Enter, final synchronous checkpoint and consultation retry. Keep real prompt and modal gates and live leases. A missing fresh boundary no longer blocks a buffered retry; keep an older saved boundary if one exists, and leave a truly missing boundary null. Receipt evidence is scanned before a retry.
- `machine/test/lead-input-s3.test.js`: exercise the four requested cases, the live safety fences, prior start proof, and resumed takeover. The unavailable-evidence case returns null. The missing-boundary case checks the saved boundary stays null and the reply remains pending without evidence.

## Numbered tests

All tests below are in `machine/test/lead-input-s3.test.js`.

| Brief test | Test name and case |
|---|---|
| 5 (1) | `buffered lead retries use owned paste despite unavailable evidence, missing boundary, unknown footer, and literal chip text` — evidence |
| 5 (2) | same test — boundary |
| 5 (3) | same test — footer, real Codex observation |
| 5 (4) | same test — literal, with client activity |
| 5b | `buffered lead retry keeps overlay, prompt, typing and proven-start fences`; `S3-9: takeover lease holds Enter, then the owned draft submits once when the lease ends`; `S3-12: final Enter recheck blocks changed text after client activity even when leadInputEnterEvidenceOnly is false` |

## Existing assertions changed

- `S3-5 & S3-6 & S3-11`: seed increased client activity before asserting foreign text refuses; intact continuity makes display comparison non-vetoing (Spec section 2, Machine item 1; `PLAN.md:143`).
- `S3-8`: seed increased client activity before asserting consultation foreign text refuses, then restore continuity for its retry (Spec section 2, Machine item 1; `PLAN.md:143`).
- `S3-9`: replace the old `takeover_ended` hold after lease release with one successful Enter and accepted receipt (Spec section 2, Machine items 1 and 6; `PLAN.md:143` and `PLAN.md:148`).
- `S3-12`: seed client activity at the final observation before asserting foreign text blocks, and expect the precise foreign-text reason (Spec section 2, Machine item 1; `PLAN.md:143`).

## Documentation for T5

- `docs/guide/threads.md:152` says continuity requires nothing foreign in the box. With intact continuity, display comparison cannot veto Enter; after client activity the exact owned text or recorded chip is required with no active lease. The guide also needs to describe the buffered lead retry and missing-boundary behavior.
- `machine/API.md:41` describes the lead submit route but does not yet explain this buffered-retry decision or that absent transcript evidence remains pending. No false ownership fact found in the machine router or protocol from this change.

## Choices

- `lead-input.js`: preserve a previously saved receipt boundary when the new read is null, rather than replacing prior evidence with an unavailable read.
- `lead-input.js`: preserve the existing non-evidence-only fresh-send synchronous fallback and precise composer-gate refusal reason; apply the new final ownership decision to buffered retries.
- `lead-input-s3.test.js`: combine the four cases in one loop and combine the overlay, prompt, lease, changed-text and already-started controls in another test; use the real Codex parser for the footer case.
- `lead-input-s3.test.js`: when evidence is unavailable or no boundary exists, count the Enter as one simulated delivery but assert the receipt remains pending, not accepted without proof.
- Picker validation: stop the selected run after the integration process remained open for nearly five minutes; rerun the failed files alone. This was a test-process stop only.

## Validation

The machine picker selected ten test files. The selected run was stopped after the outside-boundary integration process remained open following failures. It reported 7 passed, 2 failed, 1 cached; the two failed files were rerun alone. After correcting the final checkpoint, the integration file passed. `service.test.js` still failed on its standalone rerun (23 failures, including Git worktree and timing fixtures); it is outside the task boundary. No full run was started.

The following are the captured outputs; absolute worktree and temporary paths are redacted as `<worktree>` and `<test-temp>`.

### Initial required focused suite

`node --test machine/test/lead-input.test.js machine/test/lead-input-s3.test.js machine/test/own-paste.test.js machine/test/message-start.test.js`

```text
exit 1
ok 71 - contradicts cleans authored terminal markers on both sides
  ---
  duration_ms: 0.460934
  type: 'test'
  ...
# Subtest: 6. contradicts: null, empty, or undefined visible returns false
ok 72 - 6. contradicts: null, empty, or undefined visible returns false
  ---
  duration_ms: 0.310014
  type: 'test'
  ...
# Subtest: 7. pasteLanded: slow echo, timeout, and flicker reset
ok 73 - 7. pasteLanded: slow echo, timeout, and flicker reset
  ---
  duration_ms: 1.464117
  type: 'test'
  ...
# Subtest: 8. pasteLanded: paste_indicator with empty composer lands; overlay never counts
ok 74 - 8. pasteLanded: paste_indicator with empty composer lands; overlay never counts
  ---
  duration_ms: 0.815133
  type: 'test'
  ...
# Subtest: 9. settled: working, draft present, overlay, full window ok, and mid-window working
ok 75 - 9. settled: working, draft present, overlay, full window ok, and mid-window working
  ---
  duration_ms: 2.992357
  type: 'test'
  ...
# Subtest: 10. settled with sendNow: working ok in one read; overlay still fails
ok 76 - 10. settled with sendNow: working ok in one read; overlay still fails
  ---
  duration_ms: 0.632713
  type: 'test'
  ...
# Subtest: 11. continuity: identical, typed, pane_changed, session_changed, client_keys, unknown client activity
ok 77 - 11. continuity: identical, typed, pane_changed, session_changed, client_keys, unknown client activity
  ---
  duration_ms: 1.750335
  type: 'test'
  ...
# Subtest: 12. mayEnter: precedence order
ok 78 - 12. mayEnter: precedence order
  ---
  duration_ms: 0.612444
  type: 'test'
  ...
# Subtest: 13. normalize: maps Claude-like observation and overlay observation correctly
ok 79 - 13. normalize: maps Claude-like observation and overlay observation correctly
  ---
  duration_ms: 2.308325
  type: 'test'
  ...
# Subtest: 14. parseClientActivity and CLIENT_ACTIVITY_FORMAT
ok 80 - 14. parseClientActivity and CLIENT_ACTIVITY_FORMAT
  ---
  duration_ms: 0.498846
  type: 'test'
  ...
# Subtest: 4b. contradicts: a paste chip cut off by truncation or the box edge returns false
ok 81 - 4b. contradicts: a paste chip cut off by truncation or the box edge returns false
  ---
  duration_ms: 0.268525
  type: 'test'
  ...
# Subtest: client activity requires matching text or the recorded chip and no typing lease
ok 82 - client activity requires matching text or the recorded chip and no typing lease
  ---
  duration_ms: 0.599489
  type: 'test'
  ...
1..82
# tests 90
# suites 0
# pass 88
# fail 2
# cancelled 0
# skipped 0
# todo 0
# duration_ms 34790.29535
```

### Focused suite after fixture updates

`node --test machine/test/lead-input.test.js machine/test/lead-input-s3.test.js machine/test/own-paste.test.js machine/test/message-start.test.js`

```text
exit 0
ok 71 - contradicts cleans authored terminal markers on both sides
  ---
  duration_ms: 0.328771
  type: 'test'
  ...
# Subtest: 6. contradicts: null, empty, or undefined visible returns false
ok 72 - 6. contradicts: null, empty, or undefined visible returns false
  ---
  duration_ms: 0.363768
  type: 'test'
  ...
# Subtest: 7. pasteLanded: slow echo, timeout, and flicker reset
ok 73 - 7. pasteLanded: slow echo, timeout, and flicker reset
  ---
  duration_ms: 1.765555
  type: 'test'
  ...
# Subtest: 8. pasteLanded: paste_indicator with empty composer lands; overlay never counts
ok 74 - 8. pasteLanded: paste_indicator with empty composer lands; overlay never counts
  ---
  duration_ms: 1.118765
  type: 'test'
  ...
# Subtest: 9. settled: working, draft present, overlay, full window ok, and mid-window working
ok 75 - 9. settled: working, draft present, overlay, full window ok, and mid-window working
  ---
  duration_ms: 1.583296
  type: 'test'
  ...
# Subtest: 10. settled with sendNow: working ok in one read; overlay still fails
ok 76 - 10. settled with sendNow: working ok in one read; overlay still fails
  ---
  duration_ms: 0.617925
  type: 'test'
  ...
# Subtest: 11. continuity: identical, typed, pane_changed, session_changed, client_keys, unknown client activity
ok 77 - 11. continuity: identical, typed, pane_changed, session_changed, client_keys, unknown client activity
  ---
  duration_ms: 1.87749
  type: 'test'
  ...
# Subtest: 12. mayEnter: precedence order
ok 78 - 12. mayEnter: precedence order
  ---
  duration_ms: 0.65728
  type: 'test'
  ...
# Subtest: 13. normalize: maps Claude-like observation and overlay observation correctly
ok 79 - 13. normalize: maps Claude-like observation and overlay observation correctly
  ---
  duration_ms: 0.430726
  type: 'test'
  ...
# Subtest: 14. parseClientActivity and CLIENT_ACTIVITY_FORMAT
ok 80 - 14. parseClientActivity and CLIENT_ACTIVITY_FORMAT
  ---
  duration_ms: 0.35482
  type: 'test'
  ...
# Subtest: 4b. contradicts: a paste chip cut off by truncation or the box edge returns false
ok 81 - 4b. contradicts: a paste chip cut off by truncation or the box edge returns false
  ---
  duration_ms: 0.20902
  type: 'test'
  ...
# Subtest: client activity requires matching text or the recorded chip and no typing lease
ok 82 - client activity requires matching text or the recorded chip and no typing lease
  ---
  duration_ms: 0.565514
  type: 'test'
  ...
1..82
# tests 90
# suites 0
# pass 90
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 34630.24283
```

### Ownership mutation (forced retry refusal)

`node --test --test-name-pattern="buffered lead retries use owned paste" machine/test/lead-input-s3.test.js`

```text
exit 1
TAP version 13
# machine: screen startup cleanup failed: wcscreen-8870c145a179.slice
# machine service listening on 127.0.0.1:44189
# Subtest: buffered lead retries use owned paste despite unavailable evidence, missing boundary, unknown footer, and literal chip text
not ok 1 - buffered lead retries use owned paste despite unavailable evidence, missing boundary, unknown footer, and literal chip text
  ---
  duration_ms: 301.865509
  type: 'test'
  location: '<worktree>/machine/test/lead-input-s3.test.js:701:1'
  failureType: 'testCodeFailure'
  error: |-
    evidence
    
    0 !== 1
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 1
  actual: 0
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (<worktree>/machine/test/lead-input-s3.test.js:740:14)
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
# duration_ms 1610.833475
```

### Lease mutation (disabled retry lease gate)

`node --test --test-name-pattern="buffered lead retry keeps overlay" machine/test/lead-input-s3.test.js`

```text
exit 1
TAP version 13
# machine: screen startup cleanup failed: wcscreen-828d5845f929.slice
# machine service listening on 127.0.0.1:33127
# Subtest: buffered lead retry keeps overlay, prompt, typing and proven-start fences
not ok 1 - buffered lead retry keeps overlay, prompt, typing and proven-start fences
  ---
  duration_ms: 235.750494
  type: 'test'
  location: '<worktree>/machine/test/lead-input-s3.test.js:756:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:
    + actual - expected
    
    + undefined
    - 'held_takeover'
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 'held_takeover'
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (<worktree>/machine/test/lead-input-s3.test.js:772:12)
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
# duration_ms 1584.793498
```

### Test picker

`node test-support/pick-tests.js --base f4b85602ca9706b91255f0a7afc27e1e0b0620f4`

```text
exit 0
node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine -- machine/test/agy-submit-recovery.test.js machine/test/codex-missed-turn-end.test.js machine/test/lead-delivery-integration.test.js machine/test/lead-input-s3.test.js machine/test/lead-input.test.js machine/test/name-guard.test.js machine/test/native-runner.test.js machine/test/project-lead-delegation.test.js machine/test/runtime-stability.test.js machine/test/service.test.js
```

### Selected machine tests (stopped after integration stalled)

`node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine -- machine/test/agy-submit-recovery.test.js machine/test/codex-missed-turn-end.test.js machine/test/lead-delivery-integration.test.js machine/test/lead-input-s3.test.js machine/test/lead-input.test.js machine/test/name-guard.test.js machine/test/native-runner.test.js machine/test/project-lead-delegation.test.js machine/test/runtime-stability.test.js machine/test/service.test.js`

```text
exit 143
    
    128 !== 0
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 0
  actual: 128
  operator: 'strictEqual'
  stack: |-
    git (<worktree>/machine/test/helpers/service-fixture.js:233:37)
    TestContext.<anonymous> (<worktree>/machine/test/service.test.js:3595:18)
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# machine service listening on 127.0.0.1:37021
# Subtest: thread round route is hub authorized and advertised
ok 171 - thread round route is hub authorized and advertised
  ---
  duration_ms: 1042.325581
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35653
# Subtest: round relay permits only a thread lead and forwards its request
ok 172 - round relay permits only a thread lead and forwards its request
  ---
  duration_ms: 566.483027
  type: 'test'
  ...
1..172
# tests 172
# suites 0
# pass 146
# fail 26
# cancelled 0
# skipped 0
# todo 0
# duration_ms 158602.130486
  FAIL machine/test/lead-delivery-integration.test.js (exit 1, 289.6s) [9/9]
    + 'paste_unconfirmed_before_enter'
    - 'focus_unconfirmed_before_enter'
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 'focus_unconfirmed_before_enter'
  actual: 'paste_unconfirmed_before_enter'
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (<worktree>/machine/test/lead-delivery-integration.test.js:1342:14)
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# machine: screen startup cleanup failed: wcscreen-62933a9473ba.slice
# machine service listening on 127.0.0.1:41099
# Subtest: a stale generation that appears during the persisted Enter write-ahead leaves the new pane untouched
ok 18 - a stale generation that appears during the persisted Enter write-ahead leaves the new pane untouched
  ---
  duration_ms: 369.67019
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-8954fe718ca8.slice
# machine service listening on 127.0.0.1:33543
# Subtest: the final Archive check sits after the pane recapture and immediately before the paste
ok 19 - the final Archive check sits after the pane recapture and immediately before the paste
  ---
  duration_ms: 482.457433
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-427f039c831e.slice
# machine service listening on 127.0.0.1:34621
# machine: screen startup cleanup failed: wcscreen-f332529b5cc9.slice
# machine service listening on 127.0.0.1:43903
# Subtest: an unrecognized surface that appears during the awaited persistence also refuses the paste
ok 20 - an unrecognized surface that appears during the awaited persistence also refuses the paste
  ---
  duration_ms: 739.893069
  type: 'test'
  ...
[cache] machine: 7 passed, 2 failed, 1 cached
```

### Integration file alone before correction (stopped after failures left it open)

`timeout 150s node --test machine/test/lead-delivery-integration.test.js`

```text
exit 1
ok 14 - first post-paste observation blocks a picker and keeps the draft buffered with no Enter, then Enter-only retry obeys the live picker
  ---
  duration_ms: 295.884897
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-36e953442207.slice
# machine service listening on 127.0.0.1:39205
# machine: screen startup cleanup failed: wcscreen-90e57452f06f.slice
# machine service listening on 127.0.0.1:46203
# Subtest: a failed or interrupted Enter stays pending and evidence-only through same-receipt retry until positive evidence
ok 15 - a failed or interrupted Enter stays pending and evidence-only through same-receipt retry until positive evidence
  ---
  duration_ms: 554.539379
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-d1b86fd51f69.slice
# machine service listening on 127.0.0.1:33701
# Subtest: ordinary composer, long paste, compaction, permission, switching, pane generation and Archive guards are unchanged at the final paste checkpoint
ok 16 - ordinary composer, long paste, compaction, permission, switching, pane generation and Archive guards are unchanged at the final paste checkpoint
  ---
  duration_ms: 508.231516
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-a338602c6df9.slice
# machine service listening on 127.0.0.1:41383
# machine: screen startup cleanup failed: wcscreen-f05997301ea0.slice
# machine service listening on 127.0.0.1:37083
# machine: screen startup cleanup failed: wcscreen-7a3d437a2b37.slice
# machine service listening on 127.0.0.1:43071
# Subtest: ordinary Enter refuses a stale pane identity, an unrecognized surface, an emptied composer and an altered buffered draft with no keypress
not ok 17 - ordinary Enter refuses a stale pane identity, an unrecognized surface, an emptied composer and an altered buffered draft with no keypress
  ---
  duration_ms: 773.448947
  type: 'test'
  location: '<worktree>/machine/test/lead-delivery-integration.test.js:1321:1'
  failureType: 'testCodeFailure'
  error: |-
    unrecognized
    + actual - expected
    
    + 'paste_unconfirmed_before_enter'
    - 'focus_unconfirmed_before_enter'
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 'focus_unconfirmed_before_enter'
  actual: 'paste_unconfirmed_before_enter'
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (<worktree>/machine/test/lead-delivery-integration.test.js:1342:14)
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# machine: screen startup cleanup failed: wcscreen-23b6bf89c76a.slice
# machine service listening on 127.0.0.1:37399
# Subtest: a stale generation that appears during the persisted Enter write-ahead leaves the new pane untouched
ok 18 - a stale generation that appears during the persisted Enter write-ahead leaves the new pane untouched
  ---
  duration_ms: 141.480188
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-966a0d693512.slice
# machine service listening on 127.0.0.1:38447
# Subtest: the final Archive check sits after the pane recapture and immediately before the paste
ok 19 - the final Archive check sits after the pane recapture and immediately before the paste
  ---
  duration_ms: 205.345935
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-7b03903347fe.slice
# machine service listening on 127.0.0.1:44071
# machine: screen startup cleanup failed: wcscreen-32a708e42d4f.slice
# machine service listening on 127.0.0.1:45741
# Subtest: an unrecognized surface that appears during the awaited persistence also refuses the paste
ok 20 - an unrecognized surface that appears during the awaited persistence also refuses the paste
  ---
  duration_ms: 442.588975
  type: 'test'
  ...
```

### Service file alone

`timeout 180s node --test machine/test/service.test.js`

```text
exit 1
  operator: 'deepStrictEqual'
  stack: |-
    TestContext.<anonymous> (<worktree>/machine/test/service.test.js:3484:12)
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# machine service listening on 127.0.0.1:40467
# Subtest: thread branch rename refuses unsafe states (3, 4, 5, 6, 7, 8, 9, 10)
not ok 169 - thread branch rename refuses unsafe states (3, 4, 5, 6, 7, 8, 9, 10)
  ---
  duration_ms: 381.68459
  type: 'test'
  location: '<worktree>/machine/test/service.test.js:3499:1'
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
    TestContext.<anonymous> (<worktree>/machine/test/service.test.js:3512:14)
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# machine service listening on 127.0.0.1:38989
# Subtest: thread branch rename kills a hanging remote and frees locks (6)
not ok 170 - thread branch rename kills a hanging remote and frees locks (6)
  ---
  duration_ms: 390.859899
  type: 'test'
  location: '<worktree>/machine/test/service.test.js:3584:1'
  failureType: 'testCodeFailure'
  error: |-
    fatal: cannot change to '<test-temp>': No such file or directory
    
    
    128 !== 0
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 0
  actual: 128
  operator: 'strictEqual'
  stack: |-
    git (<worktree>/machine/test/helpers/service-fixture.js:233:37)
    TestContext.<anonymous> (<worktree>/machine/test/service.test.js:3595:18)
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# machine service listening on 127.0.0.1:36181
# Subtest: thread round route is hub authorized and advertised
ok 171 - thread round route is hub authorized and advertised
  ---
  duration_ms: 409.583001
  type: 'test'
  ...
# machine service listening on 127.0.0.1:45831
# Subtest: round relay permits only a thread lead and forwards its request
ok 172 - round relay permits only a thread lead and forwards its request
  ---
  duration_ms: 234.559601
  type: 'test'
  ...
1..172
# tests 172
# suites 0
# pass 149
# fail 23
# cancelled 0
# skipped 0
# todo 0
# duration_ms 99438.134193
```

### Required focused suite after correction

`node --test machine/test/lead-input.test.js machine/test/lead-input-s3.test.js machine/test/own-paste.test.js machine/test/message-start.test.js`

```text
exit 0
ok 71 - contradicts cleans authored terminal markers on both sides
  ---
  duration_ms: 0.241441
  type: 'test'
  ...
# Subtest: 6. contradicts: null, empty, or undefined visible returns false
ok 72 - 6. contradicts: null, empty, or undefined visible returns false
  ---
  duration_ms: 0.20987
  type: 'test'
  ...
# Subtest: 7. pasteLanded: slow echo, timeout, and flicker reset
ok 73 - 7. pasteLanded: slow echo, timeout, and flicker reset
  ---
  duration_ms: 1.266066
  type: 'test'
  ...
# Subtest: 8. pasteLanded: paste_indicator with empty composer lands; overlay never counts
ok 74 - 8. pasteLanded: paste_indicator with empty composer lands; overlay never counts
  ---
  duration_ms: 0.867255
  type: 'test'
  ...
# Subtest: 9. settled: working, draft present, overlay, full window ok, and mid-window working
ok 75 - 9. settled: working, draft present, overlay, full window ok, and mid-window working
  ---
  duration_ms: 1.056607
  type: 'test'
  ...
# Subtest: 10. settled with sendNow: working ok in one read; overlay still fails
ok 76 - 10. settled with sendNow: working ok in one read; overlay still fails
  ---
  duration_ms: 0.451351
  type: 'test'
  ...
# Subtest: 11. continuity: identical, typed, pane_changed, session_changed, client_keys, unknown client activity
ok 77 - 11. continuity: identical, typed, pane_changed, session_changed, client_keys, unknown client activity
  ---
  duration_ms: 2.496094
  type: 'test'
  ...
# Subtest: 12. mayEnter: precedence order
ok 78 - 12. mayEnter: precedence order
  ---
  duration_ms: 0.559387
  type: 'test'
  ...
# Subtest: 13. normalize: maps Claude-like observation and overlay observation correctly
ok 79 - 13. normalize: maps Claude-like observation and overlay observation correctly
  ---
  duration_ms: 0.320632
  type: 'test'
  ...
# Subtest: 14. parseClientActivity and CLIENT_ACTIVITY_FORMAT
ok 80 - 14. parseClientActivity and CLIENT_ACTIVITY_FORMAT
  ---
  duration_ms: 0.575559
  type: 'test'
  ...
# Subtest: 4b. contradicts: a paste chip cut off by truncation or the box edge returns false
ok 81 - 4b. contradicts: a paste chip cut off by truncation or the box edge returns false
  ---
  duration_ms: 0.189171
  type: 'test'
  ...
# Subtest: client activity requires matching text or the recorded chip and no typing lease
ok 82 - client activity requires matching text or the recorded chip and no typing lease
  ---
  duration_ms: 0.462122
  type: 'test'
  ...
1..82
# tests 90
# suites 0
# pass 90
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 32619.56262
```

### Integration file alone after correction

`timeout 90s node --test machine/test/lead-delivery-integration.test.js`

```text
exit 0
  duration_ms: 457.851846
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-d7bf7692a6c8.slice
# machine service listening on 127.0.0.1:38633
# Subtest: first post-paste observation blocks a picker and keeps the draft buffered with no Enter, then Enter-only retry obeys the live picker
ok 14 - first post-paste observation blocks a picker and keeps the draft buffered with no Enter, then Enter-only retry obeys the live picker
  ---
  duration_ms: 438.882543
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-7d4b5f323f83.slice
# machine service listening on 127.0.0.1:40323
# machine: screen startup cleanup failed: wcscreen-da5275befb5d.slice
# machine service listening on 127.0.0.1:45325
# Subtest: a failed or interrupted Enter stays pending and evidence-only through same-receipt retry until positive evidence
ok 15 - a failed or interrupted Enter stays pending and evidence-only through same-receipt retry until positive evidence
  ---
  duration_ms: 487.256613
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-a3742a3a54cf.slice
# machine service listening on 127.0.0.1:44035
# Subtest: ordinary composer, long paste, compaction, permission, switching, pane generation and Archive guards are unchanged at the final paste checkpoint
ok 16 - ordinary composer, long paste, compaction, permission, switching, pane generation and Archive guards are unchanged at the final paste checkpoint
  ---
  duration_ms: 444.483261
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-620b0b1eebdd.slice
# machine service listening on 127.0.0.1:41255
# machine: screen startup cleanup failed: wcscreen-02b186084fb9.slice
# machine service listening on 127.0.0.1:39647
# machine: screen startup cleanup failed: wcscreen-9062e34ce367.slice
# machine service listening on 127.0.0.1:40131
# machine: screen startup cleanup failed: wcscreen-42a91419ea34.slice
# machine service listening on 127.0.0.1:45073
# machine: screen startup cleanup failed: wcscreen-73cfe8f1cc8d.slice
# machine service listening on 127.0.0.1:37653
# Subtest: ordinary Enter refuses a stale pane identity, an unrecognized surface, an emptied composer and an altered buffered draft with no keypress
ok 17 - ordinary Enter refuses a stale pane identity, an unrecognized surface, an emptied composer and an altered buffered draft with no keypress
  ---
  duration_ms: 1828.732791
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-d6210c9a1640.slice
# machine service listening on 127.0.0.1:44497
# Subtest: a stale generation that appears during the persisted Enter write-ahead leaves the new pane untouched
ok 18 - a stale generation that appears during the persisted Enter write-ahead leaves the new pane untouched
  ---
  duration_ms: 405.105942
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-ecf7b43c68c3.slice
# machine service listening on 127.0.0.1:42411
# Subtest: the final Archive check sits after the pane recapture and immediately before the paste
ok 19 - the final Archive check sits after the pane recapture and immediately before the paste
  ---
  duration_ms: 301.707753
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-3dfce920c339.slice
# machine service listening on 127.0.0.1:39959
# machine: screen startup cleanup failed: wcscreen-d9e57fc6c9ca.slice
# machine service listening on 127.0.0.1:36769
# Subtest: an unrecognized surface that appears during the awaited persistence also refuses the paste
ok 20 - an unrecognized surface that appears during the awaited persistence also refuses the paste
  ---
  duration_ms: 571.05783
  type: 'test'
  ...
1..20
# tests 20
# suites 0
# pass 20
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 16103.056877
```

`git diff --check f4b85602ca9706b91255f0a7afc27e1e0b0620f4..HEAD` exited 0 with no output.
