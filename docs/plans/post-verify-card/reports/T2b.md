# T2b report

Added integration coverage in `viewer/test/app-post-verify.test.js`:

1. `integration 1: verifier startup and session list bind only a running card`.
2. `integration 2: skip returns before DELETE, delivers and stops only its verifier` and `integration 2: pollDead retries a thrown cancellation and clears start intent`.
3. `integration 3: archive retracts a running card and rejects later skip`.
4. `integration 4: accepted done after skipped post-verification does not auto-merge without check`.

The first run failed because the test expected 200 from the card endpoint, which returns 202. Corrected the expectation; the second run passed. Nothing remains undone.

## Choices

- `viewer/test/app-post-verify.test.js`: Used the existing isolated server and fake machine for startup, and an isolated Hub with a promise-gated machine call for cancellation timing.
- `viewer/test/app-post-verify.test.js`: Used a fake `gh` executable and stubbed PR readiness to observe auto-merge separately from acceptance.

## Validation

Command: `node --test viewer/test/app-check-card.test.js viewer/test/app-done-gate.test.js viewer/test/app-auto-merge.test.js viewer/test/app-post-verify.test.js`

First run, exit 1:

```text
TAP version 13
# Subtest: done verified validation
ok 1 - done verified validation
  ---
  duration_ms: 1.230476
  type: 'test'
  ...
# Subtest: silent gates and held gates
ok 2 - silent gates and held gates
  ---
  duration_ms: 40.99471
  type: 'test'
  ...
# Subtest: held gate does not add notice when pull request already has a merged card
ok 3 - held gate does not add notice when pull request already has a merged card
  ---
  duration_ms: 5.445045
  type: 'test'
  ...
# Subtest: GitHub outcomes and exact merge arguments
ok 4 - GitHub outcomes and exact merge arguments
  ---
  duration_ms: 1544.029488
  type: 'test'
  ...
# Subtest: dismiss auto-merge card and refuse lead resolution
ok 5 - dismiss auto-merge card and refuse lead resolution
  ---
  duration_ms: 2.722021
  type: 'test'
  ...
# Subtest: result delivery includes commit when supplied
ok 6 - result delivery includes commit when supplied
  ---
  duration_ms: 4.538198
  type: 'test'
  ...
# Subtest: accepting a check triggers auto-merge
ok 7 - accepting a check triggers auto-merge
  ---
  duration_ms: 10.70193
  type: 'test'
  ...
# Subtest: switching off during the readiness wait prevents merge
ok 8 - switching off during the readiness wait prevents merge
  ---
  duration_ms: 43.627291
  type: 'test'
  ...
# Subtest: merge timeout produces unknown and its specific notice
ok 9 - merge timeout produces unknown and its specific notice
  ---
  duration_ms: 312.666451
  type: 'test'
  ...
# Subtest: finishing respects concurrent merged, newer done, and unrelated cards
ok 10 - finishing respects concurrent merged, newer done, and unrelated cards
  ---
  duration_ms: 51.412906
  type: 'test'
  ...
# Subtest: pollMerged closes open auto-merge notices
ok 11 - pollMerged closes open auto-merge notices
  ---
  duration_ms: 6.164262
  type: 'test'
  ...
# Subtest: done acceptance closes notices for older heads and leaves same head open
ok 12 - done acceptance closes notices for older heads and leaves same head open
  ---
  duration_ms: 12.823482
  type: 'test'
  ...
# Subtest: lead resolve through acceptCard refuses auto-merge needs
ok 13 - lead resolve through acceptCard refuses auto-merge needs
  ---
  duration_ms: 2.998481
  type: 'test'
  ...
# Subtest: deleting the branch after a merge follows its setting and only records a failure
ok 14 - deleting the branch after a merge follows its setting and only records a failure
  ---
  duration_ms: 40.8115
  type: 'test'
  ...
# Subtest: branch deletion targets the repository that holds the branch
ok 15 - branch deletion targets the repository that holds the branch
  ---
  duration_ms: 28.795924
  type: 'test'
  ...
# Subtest: target PR check does not merge, notify, or delete its branch
ok 16 - target PR check does not merge, notify, or delete its branch
  ---
  duration_ms: 7.001145
  type: 'test'
  ...
# Subtest: quick and skip done cards stop auto-merge silently
ok 17 - quick and skip done cards stop auto-merge silently
  ---
  duration_ms: 4.73196
  type: 'test'
  ...
# Subtest: successful merge triggers a refresh and ignores retracted or replaced unverified done cards
ok 18 - successful merge triggers a refresh and ignores retracted or replaced unverified done cards
  ---
  duration_ms: 7.551788
  type: 'test'
  ...
# Subtest: pre-import unverified done cards are ignored by auto-merge
ok 19 - pre-import unverified done cards are ignored by auto-merge
  ---
  duration_ms: 5.083093
  type: 'test'
  ...
# auto-merge: TypeError: hub.withThread is not a function
#     at attempt (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-45925a41fb9a-w3/viewer/app/auto-merge.js:24:13)
#     at Object.afterCheck (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-45925a41fb9a-w3/viewer/app/auto-merge.js:195:19)
#     at acceptCard (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-45925a41fb9a-w3/viewer/app/cards.js:400:65)
#     at async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-45925a41fb9a-w3/viewer/test/app-check-card.test.js:36:3)
#     at async Test.run (node:internal/test_runner/test:1054:7)
#     at async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
# auto-merge: TypeError: hub.withThread is not a function
#     at attempt (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-45925a41fb9a-w3/viewer/app/auto-merge.js:24:13)
#     at Object.afterCheck (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-45925a41fb9a-w3/viewer/app/auto-merge.js:195:19)
#     at acceptCard (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-45925a41fb9a-w3/viewer/app/cards.js:400:65)
#     at async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-45925a41fb9a-w3/viewer/test/app-check-card.test.js:37:140)
#     at async Test.run (node:internal/test_runner/test:1054:7)
#     at async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
# Subtest: check schema validates required fields, limits and cross-field rules
ok 20 - check schema validates required fields, limits and cross-field rules
  ---
  duration_ms: 1.998387
  type: 'test'
  ...
# Subtest: hub accepts only a current done head and one check per head
ok 21 - hub accepts only a current done head and one check per head
  ---
  duration_ms: 5.225164
  type: 'test'
  ...
# Subtest: press checks action, broken status, current head, answer and live lead before enqueue
ok 22 - press checks action, broken status, current head, answer and live lead before enqueue
  ---
  duration_ms: 1.841426
  type: 'test'
  ...
# Subtest: handoff preserves a maximum size check history and validates
ok 23 - handoff preserves a maximum size check history and validates
  ---
  duration_ms: 1.59807
  type: 'test'
  ...
# Subtest: merge state and identity decisions
ok 24 - merge state and identity decisions
  ---
  duration_ms: 1.340035
  type: 'test'
  ...
# Subtest: hub accepts a matching merged PR
ok 25 - hub accepts a matching merged PR
  ---
  duration_ms: 15.601471
  type: 'test'
  ...
# Subtest: invalid schema and URL skip gh, and refusal never writes the thread
ok 26 - invalid schema and URL skip gh, and refusal never writes the thread
  ---
  duration_ms: 6.338376
  type: 'test'
  ...
# Subtest: gh failures and authentication refusals
ok 27 - gh failures and authentication refusals
  ---
  duration_ms: 13.770796
  type: 'test'
  ...
# Subtest: slow gh does not hold the thread lock
ok 28 - slow gh does not hold the thread lock
  ---
  duration_ms: 3008.113578
  type: 'test'
  ...
# Subtest: target PR uses its head branch only for the exact URL
ok 29 - target PR uses its head branch only for the exact URL
  ---
  duration_ms: 0.267271
  type: 'test'
  ...
# Subtest: done verification validates and is retained by the hub
ok 30 - done verification validates and is retained by the hub
  ---
  duration_ms: 16.548594
  type: 'test'
  ...
# Subtest: 1 schema accepts exactly one valid head representation and lead role
ok 31 - 1 schema accepts exactly one valid head representation and lead role
  ---
  duration_ms: 1.514219
  type: 'test'
  ...
# Subtest: 2 acceptance initializes running and refuses duplicate or wrong representation
ok 32 - 2 acceptance initializes running and refuses duplicate or wrong representation
  ---
  duration_ms: 2.824578
  type: 'test'
  ...
# Subtest: 5 and 6 resolve and retract settle cards
ok 33 - 5 and 6 resolve and retract settle cards
  ---
  duration_ms: 0.432628
  type: 'test'
  ...
# Subtest: 7 skip settles card without a live lead and cancels waiting sessions
ok 34 - 7 skip settles card without a live lead and cancels waiting sessions
  ---
  duration_ms: 0.860928
  type: 'test'
  ...
# Subtest: 9 and 11 active verification blocks handoff and reports working without hiding needs
ok 35 - 9 and 11 active verification blocks handoff and reports working without hiding needs
  ---
  duration_ms: 0.62135
  type: 'test'
  ...
# Subtest: 3 active card blocks done before GitHub and inside acceptance
ok 36 - 3 active card blocks done before GitHub and inside acceptance
  ---
  duration_ms: 46.019831
  type: 'test'
  ...
# Subtest: 4 CLI binding and settled waiting session are handled
ok 37 - 4 CLI binding and settled waiting session are handled
  ---
  duration_ms: 1.9116
  type: 'test'
  ...
# Subtest: 7 cancellation retries pending and clears unanswered on confirmed stop
ok 38 - 7 cancellation retries pending and clears unanswered on confirmed stop
  ---
  duration_ms: 0.691143
  type: 'test'
  ...
# Subtest: 8 archived post verification returns archived before withdrawn
ok 39 - 8 archived post verification returns archived before withdrawn
  ---
  duration_ms: 0.445362
  type: 'test'
  ...
# Subtest: 2 multi-repository card requires exactly the member aliases
ok 40 - 2 multi-repository card requires exactly the member aliases
  ---
  duration_ms: 0.932745
  type: 'test'
  ...
# Subtest: 5 and 7 done records settled verification for matching single and multi-repo heads
ok 41 - 5 and 7 done records settled verification for matching single and multi-repo heads
  ---
  duration_ms: 1.309327
  type: 'test'
  ...
# Subtest: 10 skip and resolve serialize so only one settles the card
ok 42 - 10 skip and resolve serialize so only one settles the card
  ---
  duration_ms: 7.378737
  type: 'test'
  ...
# Subtest: integration 1: verifier startup and session list bind only a running card
not ok 43 - integration 1: verifier startup and session list bind only a running card
  ---
  duration_ms: 285.152252
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-45925a41fb9a-w3/viewer/test/app-post-verify.test.js:103:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:
    
    202 !== 200
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 200
  actual: 202
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-45925a41fb9a-w3/viewer/test/app-post-verify.test.js:111:12)
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# Subtest: integration 2: skip returns before DELETE, delivers and stops only its verifier
ok 44 - integration 2: skip returns before DELETE, delivers and stops only its verifier
  ---
  duration_ms: 26.144617
  type: 'test'
  ...
# Subtest: integration 2: pollDead retries a thrown cancellation and clears start intent
ok 45 - integration 2: pollDead retries a thrown cancellation and clears start intent
  ---
  duration_ms: 16.740802
  type: 'test'
  ...
# Subtest: integration 3: archive retracts a running card and rejects later skip
ok 46 - integration 3: archive retracts a running card and rejects later skip
  ---
  duration_ms: 3.560137
  type: 'test'
  ...
# Subtest: integration 4: accepted done after skipped post-verification does not auto-merge without check
ok 47 - integration 4: accepted done after skipped post-verification does not auto-merge without check
  ---
  duration_ms: 4.528731
  type: 'test'
  ...
1..47
# tests 47
# suites 0
# pass 46
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 3173.746173
```

Second run, exit 0:

```text
TAP version 13
# Subtest: done verified validation
ok 1 - done verified validation
  ---
  duration_ms: 1.378589
  type: 'test'
  ...
# Subtest: silent gates and held gates
ok 2 - silent gates and held gates
  ---
  duration_ms: 41.966129
  type: 'test'
  ...
# Subtest: held gate does not add notice when pull request already has a merged card
ok 3 - held gate does not add notice when pull request already has a merged card
  ---
  duration_ms: 4.191535
  type: 'test'
  ...
# Subtest: GitHub outcomes and exact merge arguments
ok 4 - GitHub outcomes and exact merge arguments
  ---
  duration_ms: 1543.060571
  type: 'test'
  ...
# Subtest: dismiss auto-merge card and refuse lead resolution
ok 5 - dismiss auto-merge card and refuse lead resolution
  ---
  duration_ms: 3.389389
  type: 'test'
  ...
# Subtest: result delivery includes commit when supplied
ok 6 - result delivery includes commit when supplied
  ---
  duration_ms: 4.787867
  type: 'test'
  ...
# Subtest: accepting a check triggers auto-merge
ok 7 - accepting a check triggers auto-merge
  ---
  duration_ms: 10.287748
  type: 'test'
  ...
# Subtest: switching off during the readiness wait prevents merge
ok 8 - switching off during the readiness wait prevents merge
  ---
  duration_ms: 42.464323
  type: 'test'
  ...
# Subtest: merge timeout produces unknown and its specific notice
ok 9 - merge timeout produces unknown and its specific notice
  ---
  duration_ms: 310.382483
  type: 'test'
  ...
# Subtest: finishing respects concurrent merged, newer done, and unrelated cards
ok 10 - finishing respects concurrent merged, newer done, and unrelated cards
  ---
  duration_ms: 50.534735
  type: 'test'
  ...
# Subtest: pollMerged closes open auto-merge notices
ok 11 - pollMerged closes open auto-merge notices
  ---
  duration_ms: 6.960046
  type: 'test'
  ...
# Subtest: done acceptance closes notices for older heads and leaves same head open
ok 12 - done acceptance closes notices for older heads and leaves same head open
  ---
  duration_ms: 17.295975
  type: 'test'
  ...
# Subtest: lead resolve through acceptCard refuses auto-merge needs
ok 13 - lead resolve through acceptCard refuses auto-merge needs
  ---
  duration_ms: 4.786784
  type: 'test'
  ...
# Subtest: deleting the branch after a merge follows its setting and only records a failure
ok 14 - deleting the branch after a merge follows its setting and only records a failure
  ---
  duration_ms: 50.544734
  type: 'test'
  ...
# Subtest: branch deletion targets the repository that holds the branch
ok 15 - branch deletion targets the repository that holds the branch
  ---
  duration_ms: 33.089483
  type: 'test'
  ...
# Subtest: target PR check does not merge, notify, or delete its branch
ok 16 - target PR check does not merge, notify, or delete its branch
  ---
  duration_ms: 6.371389
  type: 'test'
  ...
# Subtest: quick and skip done cards stop auto-merge silently
ok 17 - quick and skip done cards stop auto-merge silently
  ---
  duration_ms: 4.895313
  type: 'test'
  ...
# Subtest: successful merge triggers a refresh and ignores retracted or replaced unverified done cards
ok 18 - successful merge triggers a refresh and ignores retracted or replaced unverified done cards
  ---
  duration_ms: 9.142785
  type: 'test'
  ...
# Subtest: pre-import unverified done cards are ignored by auto-merge
ok 19 - pre-import unverified done cards are ignored by auto-merge
  ---
  duration_ms: 6.036597
  type: 'test'
  ...
# auto-merge: TypeError: hub.withThread is not a function
#     at attempt (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-45925a41fb9a-w3/viewer/app/auto-merge.js:24:13)
#     at Object.afterCheck (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-45925a41fb9a-w3/viewer/app/auto-merge.js:195:19)
#     at acceptCard (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-45925a41fb9a-w3/viewer/app/cards.js:400:65)
#     at async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-45925a41fb9a-w3/viewer/test/app-check-card.test.js:36:3)
#     at async Test.run (node:internal/test_runner/test:1054:7)
#     at async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
# auto-merge: TypeError: hub.withThread is not a function
#     at attempt (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-45925a41fb9a-w3/viewer/app/auto-merge.js:24:13)
#     at Object.afterCheck (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-45925a41fb9a-w3/viewer/app/auto-merge.js:195:19)
#     at acceptCard (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-45925a41fb9a-w3/viewer/app/cards.js:400:65)
#     at async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-45925a41fb9a-w3/viewer/test/app-check-card.test.js:37:140)
#     at async Test.run (node:internal/test_runner/test:1054:7)
#     at async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
# Subtest: check schema validates required fields, limits and cross-field rules
ok 20 - check schema validates required fields, limits and cross-field rules
  ---
  duration_ms: 2.166348
  type: 'test'
  ...
# Subtest: hub accepts only a current done head and one check per head
ok 21 - hub accepts only a current done head and one check per head
  ---
  duration_ms: 5.35842
  type: 'test'
  ...
# Subtest: press checks action, broken status, current head, answer and live lead before enqueue
ok 22 - press checks action, broken status, current head, answer and live lead before enqueue
  ---
  duration_ms: 2.006822
  type: 'test'
  ...
# Subtest: handoff preserves a maximum size check history and validates
ok 23 - handoff preserves a maximum size check history and validates
  ---
  duration_ms: 2.043793
  type: 'test'
  ...
# Subtest: merge state and identity decisions
ok 24 - merge state and identity decisions
  ---
  duration_ms: 1.407185
  type: 'test'
  ...
# Subtest: hub accepts a matching merged PR
ok 25 - hub accepts a matching merged PR
  ---
  duration_ms: 16.048978
  type: 'test'
  ...
# Subtest: invalid schema and URL skip gh, and refusal never writes the thread
ok 26 - invalid schema and URL skip gh, and refusal never writes the thread
  ---
  duration_ms: 6.428538
  type: 'test'
  ...
# Subtest: gh failures and authentication refusals
ok 27 - gh failures and authentication refusals
  ---
  duration_ms: 14.698592
  type: 'test'
  ...
# Subtest: slow gh does not hold the thread lock
ok 28 - slow gh does not hold the thread lock
  ---
  duration_ms: 3008.263031
  type: 'test'
  ...
# Subtest: target PR uses its head branch only for the exact URL
ok 29 - target PR uses its head branch only for the exact URL
  ---
  duration_ms: 0.238376
  type: 'test'
  ...
# Subtest: done verification validates and is retained by the hub
ok 30 - done verification validates and is retained by the hub
  ---
  duration_ms: 16.698211
  type: 'test'
  ...
# Subtest: 1 schema accepts exactly one valid head representation and lead role
ok 31 - 1 schema accepts exactly one valid head representation and lead role
  ---
  duration_ms: 1.33698
  type: 'test'
  ...
# Subtest: 2 acceptance initializes running and refuses duplicate or wrong representation
ok 32 - 2 acceptance initializes running and refuses duplicate or wrong representation
  ---
  duration_ms: 2.765164
  type: 'test'
  ...
# Subtest: 5 and 6 resolve and retract settle cards
ok 33 - 5 and 6 resolve and retract settle cards
  ---
  duration_ms: 0.359899
  type: 'test'
  ...
# Subtest: 7 skip settles card without a live lead and cancels waiting sessions
ok 34 - 7 skip settles card without a live lead and cancels waiting sessions
  ---
  duration_ms: 0.760225
  type: 'test'
  ...
# Subtest: 9 and 11 active verification blocks handoff and reports working without hiding needs
ok 35 - 9 and 11 active verification blocks handoff and reports working without hiding needs
  ---
  duration_ms: 0.536958
  type: 'test'
  ...
# Subtest: 3 active card blocks done before GitHub and inside acceptance
ok 36 - 3 active card blocks done before GitHub and inside acceptance
  ---
  duration_ms: 46.654946
  type: 'test'
  ...
# Subtest: 4 CLI binding and settled waiting session are handled
ok 37 - 4 CLI binding and settled waiting session are handled
  ---
  duration_ms: 2.018555
  type: 'test'
  ...
# Subtest: 7 cancellation retries pending and clears unanswered on confirmed stop
ok 38 - 7 cancellation retries pending and clears unanswered on confirmed stop
  ---
  duration_ms: 0.848585
  type: 'test'
  ...
# Subtest: 8 archived post verification returns archived before withdrawn
ok 39 - 8 archived post verification returns archived before withdrawn
  ---
  duration_ms: 0.610519
  type: 'test'
  ...
# Subtest: 2 multi-repository card requires exactly the member aliases
ok 40 - 2 multi-repository card requires exactly the member aliases
  ---
  duration_ms: 1.304467
  type: 'test'
  ...
# Subtest: 5 and 7 done records settled verification for matching single and multi-repo heads
ok 41 - 5 and 7 done records settled verification for matching single and multi-repo heads
  ---
  duration_ms: 1.404268
  type: 'test'
  ...
# Subtest: 10 skip and resolve serialize so only one settles the card
ok 42 - 10 skip and resolve serialize so only one settles the card
  ---
  duration_ms: 8.373422
  type: 'test'
  ...
# Subtest: integration 1: verifier startup and session list bind only a running card
ok 43 - integration 1: verifier startup and session list bind only a running card
  ---
  duration_ms: 1223.438988
  type: 'test'
  ...
# Subtest: integration 2: skip returns before DELETE, delivers and stops only its verifier
ok 44 - integration 2: skip returns before DELETE, delivers and stops only its verifier
  ---
  duration_ms: 26.029998
  type: 'test'
  ...
# Subtest: integration 2: pollDead retries a thrown cancellation and clears start intent
ok 45 - integration 2: pollDead retries a thrown cancellation and clears start intent
  ---
  duration_ms: 15.150788
  type: 'test'
  ...
# Subtest: integration 3: archive retracts a running card and rejects later skip
ok 46 - integration 3: archive retracts a running card and rejects later skip
  ---
  duration_ms: 3.100486
  type: 'test'
  ...
# Subtest: integration 4: accepted done after skipped post-verification does not auto-merge without check
ok 47 - integration 4: accepted done after skipped post-verification does not auto-merge without check
  ---
  duration_ms: 4.410144
  type: 'test'
  ...
1..47
# tests 47
# suites 0
# pass 47
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 3170.039591
```
