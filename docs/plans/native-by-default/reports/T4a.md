# T4a — Notices, project follow and stall history

## Changes

- `viewer/app/assistant-notices.js`: filters `RETIRED_CARD_REASONS`, reports `lead_restart`, and removes usage-limit and later-start failure notices. The creation path in `threads.js` starts the lead before enqueueing the user message; the exception checks ordered `sessions` (one lead, the failed lead), `queues`, each session's `queue`, and `sent` for `source: user`, and excludes stub and imported threads.
- `viewer/app/project-follow.js`: suppresses retired cards and lead-failure/limit blockers in new facts and baseline facts; advances `observed_through_seq` past saved suppressed facts. Export `mayReportFact(fact, source)` for T3b to call at send time: it checks the fact's reason, the referenced source card's reason, and the legacy blocker type. It does not itself mutate or settle a pending update.
- `viewer/app/problem-report.js`: projects up to 50 stall entries using named fields and allowlisted values. A session must match a recorded session; reason, step, outcome and cause are allowlisted. `delayed` remains in the delivery-state list because `delivery-status.js` still produces it.
- Tests were extended in the three requested test files. No page or browser layout was changed; no screenshot was captured.

## Test mapping

| Brief case | Test and file |
|---|---|
| 1 | `retired cards are silent and Restart lead remains a notice`, `viewer/test/assistant.test.js` (loops over the shared set) |
| 2 | `retired cards and lead stalls are omitted from new and ongoing follow facts`; `saved retired facts advance follow cursor and leave the next fact once`, `viewer/test/app-project-follow.test.js` (shared-set loops, live follow, baseline, saved facts, settlement and cursor) |
| 3 | `only an unqueued first lead start failure retains its notice`; `waiting categories, failures, replayed needs and pause episodes are recorded once`, `viewer/test/assistant.test.js`; `retired cards and lead stalls are omitted from new and ongoing follow facts`, `viewer/test/app-project-follow.test.js` |
| 4 | `retired cards are silent and Restart lead remains a notice`, `viewer/test/assistant.test.js`; `retired cards and lead stalls are omitted from new and ongoing follow facts`, `viewer/test/app-project-follow.test.js` |
| 5 | `waiting categories, failures, replayed needs and pause episodes are recorded once`; `sign-in notices: a sign-in card and another needs card in one save get their own notices, once`, `viewer/test/assistant.test.js` |
| 6 | `stall history prints named safe fields and rejects forged values`, `viewer/test/problem-report.test.js` |

## Existing tests intentionally changed

- `waiting categories, failures, replayed needs and pause episodes are recorded once` in `viewer/test/assistant.test.js`: removed retired startup and usage-limit notice expectations; Spec 3.7 last bullet and 3.10 existing cards.
- `notice boundaries exclude unopened stubs, coordinators and handoff imports` in `viewer/test/assistant.test.js`: usage-limit notice count now zero; Spec 3.7 last bullet.
- `source fact capture works with assistant off, collapses overlapping blockers, and emits new fact on recurrence` in `viewer/test/app-project-follow.test.js`: usage-limit episodes no longer add follow facts; Spec 3.7 last bullet. Other assertions retained.
- No popup or project-lead parity test needed an intentional expectation change.

## Limitations and documentation for T5

- Older facts for reasons formerly absent from the follow label table contain no reason, so the predicate finds the reason on their source card by `card_id`. If such a generic old fact survives after its card has been removed completely, the reason cannot be inferred from that fact; T3b was notified. Existing retained cards are checked even when answered.
- `docs/guide/assistant-and-project-lead.md:43` says startup, failed-turn, ended and quiet-agent notices and later failed-start and usage-limit notices are reported; those statements no longer hold. Its `Source:` line for `assistant-notices.js` also needs remapping after these edits. No other guide, protocol, router or API statement found makes a claim about these specific notice or follow projections.
- The picker also selected a machine name-guard suite outside this task's area; it was not run. No full run was run, as instructed.

## Choices

- `assistant-notices.js`: treat stubs and imports as prior thread contexts, so their failed initial launch is not the New thread screen exception.
- `project-follow.js`: inspect the source card by ID for old generic facts that did not retain a reason, and expose both fact and source in the predicate interface.
- `problem-report.js`: allow session names only when present in the thread's sessions, allow steps 0–2 and only values currently emitted by the stall owner; unknown values render as `unknown`.
- Tests: added a saved-fact settlement check and a queued-first-message guard, and retained the existing broad episode tests with updated assertions.

## Validation

The first required suite failed once because an old usage-limit assertion still expected two notices; it was updated under Spec 3.7. The rerun passed. Mutation runs deliberately changed the code and exited nonzero, then the original code was restored. Output below includes the command exit and captured tail. Paths in failure stacks are replaced with `<worktree>` to avoid personal paths.

### First required suite

`npm --prefix viewer test -- test/assistant.test.js test/app-project-follow.test.js test/problem-report.test.js test/app-project-lead-parity.test.js`

```text
exit 1
  ---
  duration_ms: 34.070712
  type: 'test'
  ...
# Subtest: 11 and 19: chat filters before cutting, reports incomplete and refuses an absent machine
ok 155 - 11 and 19: chat filters before cutting, reports incomplete and refuses an absent machine
  ---
  duration_ms: 10.280595
  type: 'test'
  ...
# Subtest: 12: size cut removes oldest whole lines and combines minimum counts
ok 156 - 12: size cut removes oldest whole lines and combines minimum counts
  ---
  duration_ms: 1007.318802
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42193
# Subtest: 15, 21, 22 and 23: real machine and server filter stored keys and rotating tokens
ok 157 - 15, 21, 22 and 23: real machine and server filter stored keys and rotating tokens
  ---
  duration_ms: 1015.000189
  type: 'test'
  ...
# Subtest: R3.10 note combines saved ranges with full secret values
ok 158 - R3.10 note combines saved ranges with full secret values
  ---
  duration_ms: 8.208115
  type: 'test'
  ...
# Subtest: R3.11 base shifts saved ranges across non-ASCII log lines
ok 159 - R3.11 base shifts saved ranges across non-ASCII log lines
  ---
  duration_ms: 10.884001
  type: 'test'
  ...
# Subtest: chat leaves code blocks out before the machines, the filter and the cut; a note keeps them
ok 160 - chat leaves code blocks out before the machines, the filter and the cut; a note keeps them
  ---
  duration_ms: 5.030999
  type: 'test'
  ...
# Subtest: R3.12 chat combines saved ranges with full secret values
ok 161 - R3.12 chat combines saved ranges with full secret values
  ---
  duration_ms: 6.724643
  type: 'test'
  ...
# Subtest: R4.5 base filters the printed command of a failing execFile
ok 162 - R4.5 base filters the printed command of a failing execFile
  ---
  duration_ms: 41.433057
  type: 'test'
  ...
# Subtest: R4.6 base, note and chat filter printed breaks and quoted headers
ok 163 - R4.6 base, note and chat filter printed breaks and quoted headers
  ---
  duration_ms: 13.390613
  type: 'test'
  ...
# Subtest: R5.5 base, note and chat filter IPv6 errors, written punctuation and shell defaults
ok 164 - R5.5 base, note and chat filter IPv6 errors, written punctuation and shell defaults
  ---
  duration_ms: 12.739586
  type: 'test'
  ...
# Subtest: stall history prints named safe fields and rejects forged values
ok 165 - stall history prints named safe fields and rejects forged values
  ---
  duration_ms: 1.959113
  type: 'test'
  ...
1..165
# tests 165
# suites 0
# pass 164
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 6527.752397
```

### Failure detail

`grep -n -A30 'not ok\|FAIL\|Error' <validation log>`

```text
not ok 105 - notice boundaries exclude unopened stubs, coordinators and handoff imports
  ---
  duration_ms: 19.581875
  type: 'test'
  location: '<worktree>/viewer/test/assistant.test.js:827:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:
    
    0 !== 2
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 2
  actual: 0
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (<worktree>/viewer/test/assistant.test.js:857:10)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
```

### Required suite after updating expectation

`npm --prefix viewer test -- test/assistant.test.js test/app-project-follow.test.js test/problem-report.test.js test/app-project-lead-parity.test.js`

```text
exit 0
  ---
  duration_ms: 34.466033
  type: 'test'
  ...
# Subtest: 11 and 19: chat filters before cutting, reports incomplete and refuses an absent machine
ok 155 - 11 and 19: chat filters before cutting, reports incomplete and refuses an absent machine
  ---
  duration_ms: 7.297522
  type: 'test'
  ...
# Subtest: 12: size cut removes oldest whole lines and combines minimum counts
ok 156 - 12: size cut removes oldest whole lines and combines minimum counts
  ---
  duration_ms: 1031.404548
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43821
# Subtest: 15, 21, 22 and 23: real machine and server filter stored keys and rotating tokens
ok 157 - 15, 21, 22 and 23: real machine and server filter stored keys and rotating tokens
  ---
  duration_ms: 1107.278186
  type: 'test'
  ...
# Subtest: R3.10 note combines saved ranges with full secret values
ok 158 - R3.10 note combines saved ranges with full secret values
  ---
  duration_ms: 9.754388
  type: 'test'
  ...
# Subtest: R3.11 base shifts saved ranges across non-ASCII log lines
ok 159 - R3.11 base shifts saved ranges across non-ASCII log lines
  ---
  duration_ms: 16.635662
  type: 'test'
  ...
# Subtest: chat leaves code blocks out before the machines, the filter and the cut; a note keeps them
ok 160 - chat leaves code blocks out before the machines, the filter and the cut; a note keeps them
  ---
  duration_ms: 3.795181
  type: 'test'
  ...
# Subtest: R3.12 chat combines saved ranges with full secret values
ok 161 - R3.12 chat combines saved ranges with full secret values
  ---
  duration_ms: 7.261613
  type: 'test'
  ...
# Subtest: R4.5 base filters the printed command of a failing execFile
ok 162 - R4.5 base filters the printed command of a failing execFile
  ---
  duration_ms: 39.696164
  type: 'test'
  ...
# Subtest: R4.6 base, note and chat filter printed breaks and quoted headers
ok 163 - R4.6 base, note and chat filter printed breaks and quoted headers
  ---
  duration_ms: 11.264321
  type: 'test'
  ...
# Subtest: R5.5 base, note and chat filter IPv6 errors, written punctuation and shell defaults
ok 164 - R5.5 base, note and chat filter IPv6 errors, written punctuation and shell defaults
  ---
  duration_ms: 17.532932
  type: 'test'
  ...
# Subtest: stall history prints named safe fields and rejects forged values
ok 165 - stall history prints named safe fields and rejects forged values
  ---
  duration_ms: 2.158075
  type: 'test'
  ...
1..165
# tests 165
# suites 0
# pass 165
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 7062.16975
```

### Picker

`node test-support/pick-tests.js --base 2ee209b3e4b87b00a8ff8de9bea80ac0aadce0ab`

```text
exit 0
node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node -- viewer/test/app-chat-wire.test.js viewer/test/app-chat.test.js viewer/test/app-live-restart.test.js viewer/test/app-project-delegation-ui.test.js viewer/test/app-project-delegation.test.js viewer/test/app-project-follow-delivery.test.js viewer/test/app-project-follow-recovery.test.js viewer/test/app-project-follow.test.js viewer/test/app-project-lead-parity.test.js viewer/test/app-project-schedule-delivery.test.js viewer/test/app-project-schedule-e2e.test.js viewer/test/app-project-schedule-routes.test.js viewer/test/app-project-schedule.test.js viewer/test/app-scan-hot-paths.test.js viewer/test/assistant.test.js viewer/test/problem-report.test.js viewer/test/project-lead.test.js
node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine -- machine/test/name-guard.test.js
```

### Picker-selected viewer suites

`node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node -- viewer/test/app-chat-wire.test.js viewer/test/app-chat.test.js viewer/test/app-live-restart.test.js viewer/test/app-project-delegation-ui.test.js viewer/test/app-project-delegation.test.js viewer/test/app-project-follow-delivery.test.js viewer/test/app-project-follow-recovery.test.js viewer/test/app-project-follow.test.js viewer/test/app-project-lead-parity.test.js viewer/test/app-project-schedule-delivery.test.js viewer/test/app-project-schedule-e2e.test.js viewer/test/app-project-schedule-routes.test.js viewer/test/app-project-schedule.test.js viewer/test/app-scan-hot-paths.test.js viewer/test/assistant.test.js viewer/test/problem-report.test.js viewer/test/project-lead.test.js`

```text
exit 0
[cache] viewer-node: 0/17 cached (~0.0s CPU saved), 17 to run
  PASS viewer/test/app-chat-wire.test.js (0.2s) [1/17]
  PASS viewer/test/app-project-schedule.test.js (0.4s) [2/17]
  PASS viewer/test/app-project-delegation-ui.test.js (1.5s) [3/17]
  PASS viewer/test/app-project-follow-delivery.test.js (1.8s) [4/17]
  PASS viewer/test/app-scan-hot-paths.test.js (3.5s) [5/17]
  PASS viewer/test/app-project-follow.test.js (4.0s) [6/17]
  PASS viewer/test/app-project-schedule-delivery.test.js (4.7s) [7/17]
  PASS viewer/test/app-chat.test.js (6.6s) [8/17]
  PASS viewer/test/assistant.test.js (9.4s) [9/17]
  PASS viewer/test/problem-report.test.js (6.8s) [10/17]
  PASS viewer/test/app-project-follow-recovery.test.js (6.9s) [11/17]
  PASS viewer/test/app-project-schedule-routes.test.js (3.6s) [12/17]
  PASS viewer/test/app-project-lead-parity.test.js (7.0s) [13/17]
  PASS viewer/test/app-live-restart.test.js (7.6s) [14/17]
  PASS viewer/test/app-project-delegation.test.js (7.9s) [15/17]
  PASS viewer/test/app-project-schedule-e2e.test.js (21.7s) [16/17]
  PASS viewer/test/project-lead.test.js (83.8s) [17/17]
[cache] viewer-node: 17 passed, 0 failed, 0 cached
```

### Notice mutation

`node --test --test-name-pattern="retired cards are silent|only an unqueued first" viewer/test/assistant.test.js`

```text
exit 1
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected:
  actual:
    0:
      type: 'notice'
      id: '841b10f7c6f9909ba7670da4981d35948f02c901ce179b920ae7207e104f196d'
      at: '2026-12-26T08:49:18.070Z'
      text: 'Old alert'
      thread: 'source'
      title: 'Untitled thread'
      project: ~
  operator: 'deepStrictEqual'
  stack: |-
    TestContext.<anonymous> (<worktree>/viewer/test/assistant.test.js:1380:12)
    Test.runInAsyncScope (node:async_hooks:214:14)
    Test.run (node:internal/test_runner/test:1047:25)
    Test.start (node:internal/test_runner/test:944:17)
    startSubtestAfterBootstrap (node:internal/test_runner/harness:296:17)
  ...
# Subtest: only an unqueued first lead start failure retains its notice
ok 2 - only an unqueued first lead start failure retains its notice
  ---
  duration_ms: 0.867752
  type: 'test'
  ...
1..2
# tests 2
# suites 0
# pass 1
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 124.318776
```

### First-start mutation

`node --test --test-name-pattern="only an unqueued first" viewer/test/assistant.test.js`

```text
exit 1
    + ]
    - []
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected:
  actual:
    0: "Lead couldn't start"
  operator: 'deepStrictEqual'
  stack: |-
    TestContext.<anonymous> (<worktree>/viewer/test/assistant.test.js:1398:14)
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
# duration_ms 91.775167
```

### Notice focused

`node --test --test-name-pattern="waiting categories|retired cards are silent|only an unqueued first" viewer/test/assistant.test.js`

```text
exit 0
TAP version 13
# Subtest: waiting categories, failures, replayed needs and pause episodes are recorded once
ok 1 - waiting categories, failures, replayed needs and pause episodes are recorded once
  ---
  duration_ms: 110.013924
  type: 'test'
  ...
# Subtest: retired cards are silent and Restart lead remains a notice
ok 2 - retired cards are silent and Restart lead remains a notice
  ---
  duration_ms: 0.680444
  type: 'test'
  ...
# Subtest: only an unqueued first lead start failure retains its notice
ok 3 - only an unqueued first lead start failure retains its notice
  ---
  duration_ms: 0.371872
  type: 'test'
  ...
1..3
# tests 3
# suites 0
# pass 3
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 202.155904
```

### Follow mutations

`node --test --test-name-pattern="retired cards and lead stalls|saved retired facts" viewer/test/app-project-follow.test.js`

```text
exit 1
      source_thread_id: 'ce2bab49df14'
      generation: 1
      fact_id: '338faa68375413dedc04ea3bb3d85f4aa8fffccd84fd62c629bede14c8191934'
      seq: 0
      category: 'blocker'
      at: '2026-12-26T08:50:31.016Z'
      label: 'Thread needs attention'
      card_id: 'old-8'
      card_kind: 'needs'
      baseline: true
      status: 'pending'
      retry_count: 0
    9:
      key: 'ce2bab49df14:1:92530e590027ca3ea6ffb5731a6a4b3c36b9208eaa76c98b3facaac1830f17d7'
      source_thread_id: 'ce2bab49df14'
      generation: 1
      fact_id: '92530e590027ca3ea6ffb5731a6a4b3c36b9208eaa76c98b3facaac1830f17d7'
      seq: 0
      category: 'blocker'
      at: '2026-12-26T08:50:31.016Z'
      label: 'Thread needs attention'
      card_id: 'old-9'
      card_kind: 'needs'
      baseline: true
      status: 'pending'
      retry_count: 0
    10:
      key: 'ce2bab49df14:1:4df3861da6b8d15bdca9388bbb9d23570f4b8ef2523e6664d5c6e75bbf8e52be'
      source_thread_id: 'ce2bab49df14'
      generation: 1
      fact_id: '4df3861da6b8d15bdca9388bbb9d23570f4b8ef2523e6664d5c6e75bbf8e52be'
      seq: 0
      category: 'blocker'
      at: '2026-12-26T08:50:31.016Z'
      label: 'Thread needs attention'
      card_id: 'old-10'
      card_kind: 'needs'
      baseline: true
      status: 'pending'
      retry_count: 0
  operator: 'deepStrictEqual'
  stack: |-
    TestContext.<anonymous> (<worktree>/viewer/test/app-project-follow.test.js:1217:10)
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
# duration_ms 436.007163
```

### Follow cursor mutation

`node --test --test-name-pattern="saved retired facts" viewer/test/app-project-follow.test.js`

```text
exit 1
        'new'
      ]
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected:
    0: 'new'
  actual:
    0: 'old-0'
    1: 'old-1'
    2: 'old-2'
    3: 'old-3'
    4: 'old-4'
    5: 'old-5'
    6: 'old-6'
    7: 'old-7'
    8: 'old-8'
    9: 'old-9'
    10: 'old-10'
    11: 'new'
  operator: 'deepStrictEqual'
  stack: |-
    TestContext.<anonymous> (<worktree>/viewer/test/app-project-follow.test.js:1229:10)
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
# duration_ms 446.026942
```

### Follow focused

`node --test --test-name-pattern="source fact capture|retired cards and lead stalls|saved retired facts" viewer/test/app-project-follow.test.js`

```text
exit 0
TAP version 13
# Subtest: source fact capture works with assistant off, collapses overlapping blockers, and emits new fact on recurrence
ok 1 - source fact capture works with assistant off, collapses overlapping blockers, and emits new fact on recurrence
  ---
  duration_ms: 330.776221
  type: 'test'
  ...
# Subtest: retired cards and lead stalls are omitted from new and ongoing follow facts
ok 2 - retired cards and lead stalls are omitted from new and ongoing follow facts
  ---
  duration_ms: 2.000463
  type: 'test'
  ...
# Subtest: saved retired facts advance follow cursor and leave the next fact once
ok 3 - saved retired facts advance follow cursor and leave the next fact once
  ---
  duration_ms: 90.726383
  type: 'test'
  ...
1..3
# tests 3
# suites 0
# pass 3
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 579.581472
```

### Stall omission mutation

`node --test --test-name-pattern="stall history prints" viewer/test/problem-report.test.js`

```text
exit 1
TAP version 13
# Subtest: stall history prints named safe fields and rejects forged values
not ok 1 - stall history prints named safe fields and rejects forged values
  ---
  duration_ms: 47.061749
  type: 'test'
  location: '<worktree>/viewer/test/problem-report.test.js:729:1'
  failureType: 'testCodeFailure'
  error: 'Stall'
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: true
  actual: false
  operator: '=='
  stack: |-
    TestContext.<anonymous> (<worktree>/viewer/test/problem-report.test.js:735:210)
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
# duration_ms 125.232244
```

### Stall privacy mutation

`node --test --test-name-pattern="stall history prints" viewer/test/problem-report.test.js`

```text
exit 1
TAP version 13
# Subtest: stall history prints named safe fields and rejects forged values
not ok 1 - stall history prints named safe fields and rejects forged values
  ---
  duration_ms: 41.950684
  type: 'test'
  location: '<worktree>/viewer/test/problem-report.test.js:729:1'
  failureType: 'testCodeFailure'
  error: 'reason: unknown'
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: true
  actual: false
  operator: '=='
  stack: |-
    TestContext.<anonymous> (<worktree>/viewer/test/problem-report.test.js:735:210)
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
# duration_ms 110.950692
```

### Expanded follow and first-start checks

`node --test --test-name-pattern="saved retired facts|only an unqueued first" viewer/test/app-project-follow.test.js viewer/test/assistant.test.js`

```text
exit 0
TAP version 13
# Subtest: saved retired facts advance follow cursor and leave the next fact once
ok 1 - saved retired facts advance follow cursor and leave the next fact once
  ---
  duration_ms: 375.951745
  type: 'test'
  ...
# Subtest: only an unqueued first lead start failure retains its notice
ok 2 - only an unqueued first lead start failure retains its notice
  ---
  duration_ms: 22.723857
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
# duration_ms 545.898004
```

### Final focused checks

`node --test --test-name-pattern="retired cards and lead stalls|stall history prints" viewer/test/app-project-follow.test.js viewer/test/problem-report.test.js`

```text
exit 0
TAP version 13
# Subtest: retired cards and lead stalls are omitted from new and ongoing follow facts
ok 1 - retired cards and lead stalls are omitted from new and ongoing follow facts
  ---
  duration_ms: 4.336749
  type: 'test'
  ...
# Subtest: stall history prints named safe fields and rejects forged values
ok 2 - stall history prints named safe fields and rejects forged values
  ---
  duration_ms: 47.500216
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
# duration_ms 129.24417
```
