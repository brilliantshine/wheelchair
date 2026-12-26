# T3b — native usage limits and follow delivery (partial)

The committed changes implement part of the requested behavior. This task is **not complete**. The required combined suite failed twice in the same two native pilot cases; the attempted fixture adjustment was reverted and no third attempt was made. The lead was asked about two ownership questions and informed of the partial result.

## Changes and cause

- `viewer/app/sessions.js:3877` records a current native usage failure's deadline, records ordinary provider limits using `usage.recordRecoveryLimit`, and sends Antigravity limits through the existing pool attribution path. `usage.placementReadings` merges `recovery_limits` into ordinary placement readings. Authentication and context holds remain separate. Cause: native failures were saved as indefinite holds and did not publish the limit used by placement.
- `viewer/app/sessions.js:1762,5457`, `viewer/app/thread-work.js:31` and `viewer/app/routes.js:1594` clear native usage holds and queue `Continue.` at reset, find legacy holds without an expiry, and clear the deadline on manual usage release. Cause: reset settlement neither found old native holds nor removed the native delivery hold.
- `viewer/app/project-follow-delivery.js:682` checks the follow owner's predicate on reserved pending facts, looks up older entries in the source journal, drops retired facts while advancing the follow cursor, and attempts the same check for prepared facts. Cause: pending facts were reserved without rechecking the current source.
- `viewer/test/app-native-pilot.test.js` adds account deadline and old-hold/restart tests. `viewer/test/app-project-follow-delivery.test.js` adds pending fact tests and supplies the existing predicate to its mock follow module.

## Missing and risks

- Part 2 is not implemented: `viewer/app/sessions.js:846,5093,5783` has no shared replacement placement dry run or room-based report/stop. The live session does not save the original explicit placement constraints (`viewer/app/sessions.js:1213`); the lead was asked whether persistence is within scope. Consequently C7 and numbered tests 3, 4 and 6 remain unimplemented, and no-room semantics are not fully established.
- Prepared follow entries are still bypassed by the enrolled dispatch path: `viewer/app/sessions.js:1928` calls the check only when `_lead_input` is absent. The lead was asked whether that out-of-bound call site may be changed. The check at `viewer/app/project-follow-delivery.js:708` is therefore not proof of F4 through the actual sender.
- The old-hold test checks queued continuation and restart, not actual delivery and its ordering. No test exercises C3 through real intake with a failed inventory, and no fresh hub/reconcile test proves F5. The deadline test uses the current clock to construct its timestamps rather than an injected clock; its stale case covers an older launch, not a distinct older turn.
- The existing tests `scratch thread creates a native lead with legacy children` and `scratch thread creates a native lead with native children` failed in the required suite. Initially the account hold prevents the later peer launch (`viewer/test/app-native-pilot.test.js:557`); moving the limit fixture to the end resulted in a `usage hold` timeout for both. The attempted move was reverted. No existing behavior assertion was weakened or removed. Spec 3.7 requires recording the account limit, so the fixture needs adaptation.
- The prior `resolveOrdinaryLimit` helper uses wall clock rather than the hub's injected clock; old-hold reading selection and deadline cases have not been verified under a shifted injected clock (`viewer/app/sessions.js:5466`).
- The pre-existing comment at `viewer/app/sessions.js:4283` says never manufacture an expiry, which is now obsolete; it was not changed in this partial result.

## Numbered tests

| Brief | Test and coverage |
|---|---|
| 1 | `native usage failure records the account reset once for the current launch and turn`, `viewer/test/app-native-pilot.test.js`: Claude and Codex, saved reading or fallback, older launch, replay; older turn and injected clock missing. |
| 2 | `limit pass finds an old native hold and resumes it once across hub restart`, `viewer/test/app-native-pilot.test.js`: queue order and no duplicate after restart only; real delivery, no-room stall/notice, and watchdog checks missing. |
| 3 | Missing: room detection and delayed availability. |
| 4 | Missing: helper report, stop and activity evidence cases. |
| 5 | Missing: C3 end-to-end failed inventory and isolated pool attribution. |
| 6 | Missing: dry-run and real placement parity. |
| 7 | `limit pass finds an old native hold and resumes it once across hub restart`, `viewer/test/app-native-pilot.test.js`: old index hold and untouched authentication hold. |
| 8 F1 | `delivery drops retired saved facts and sends the next eligible update`, `viewer/test/app-project-follow-delivery.test.js`: usage limit and failed start subtests. |
| 8 F2 | Same test: retired source card subtest. |
| 8 F3 | Same test: journal lookup and compacted journal subtests. |
| 8 F4 | Missing through real send path; see dispatch bypass above. |
| 8 F5 | Same test verifies good fact behind retired fact in one pass and cursor advancement; reconcile and new-hub assertions missing. |

## Choices

- `project-follow-delivery.js`: when a prepared entry contains multiple facts, drop it only if every fact is rejected; retain it if any cannot be judged or might be reportable.
- `project-follow-delivery.js`: treat any prepared receipt state other than reserved, no-effect or unsent as potentially sent, in addition to explicit pasted and uncertain evidence.
- `sessions.js`: for split quotas on a non-Gemini pool, avoid using the Gemini account reading as that pool's reset and use the one-hour fallback.

## Documentation for T5

- `viewer/app/API.md:37` says a failed turn is never replayed automatically; native usage failure now queues `Continue.` at reset.
- `docs/guide/agents-and-models.md:41` describes live switching at a usage limit without distinguishing native agents, which do not live-switch in this path.
- `viewer/AGENTS.md` describes the thread-work limited index without mentioning old native holds; it needs the new index behavior.

## Validation

Each command wrote a log in the session scratch directory. The picker selected a large dependency set; the additional run below covers the selected suites in this task's limit, follow, index and switch area. No full run was performed.

### Part 1 focused

`node --test --test-name-pattern='native usage failure records' viewer/test/app-native-pilot.test.js`

```text
exit 0
TAP version 13
# Subtest: native usage failure records the account reset once for the current launch and turn
ok 1 - native usage failure records the account reset once for the current launch and turn
  ---
  duration_ms: 110.371093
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
# duration_ms 226.899127
```

### Part 3 focused

`node --test --test-name-pattern='limit pass finds an old' viewer/test/app-native-pilot.test.js`

```text
exit 0
TAP version 13
# Subtest: limit pass finds an old native hold and resumes it once across hub restart
ok 1 - limit pass finds an old native hold and resumes it once across hub restart
  ---
  duration_ms: 79.60157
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
# duration_ms 185.839579
```

### Part 4 focused, first attempt

`node --test --test-name-pattern='delivery drops retired saved facts' viewer/test/app-project-follow-delivery.test.js`

```text
exit 1
TAP version 13
# Subtest: delivery drops retired saved facts and sends the next eligible update
    # Subtest: usage limit without card
    ok 1 - usage limit without card
      ---
      duration_ms: 104.026079
      type: 'test'
      ...
    # Subtest: failed start without card
    ok 2 - failed start without card
      ---
      duration_ms: 23.168352
      type: 'test'
      ...
    # Subtest: retired source card
    ok 3 - retired source card
      ---
      duration_ms: 21.196862
      type: 'test'
      ...
    # Subtest: journal lookup
    not ok 4 - journal lookup
      ---
      duration_ms: 18.768659
      type: 'test'
      location: '<worktree>/viewer/test/app-project-follow-delivery.test.js:125:37'
      failureType: 'testCodeFailure'
      error: |-
        The input did not match the regular expression /good update/. Input:
        
        '[wc:follow-update 6ec839b0-48a4-4977-954d-361997a0b72f]\n' +
          '[wc:from app]\n' +
          'Followed thread updates (informational only; no state-changing actions or cards):\n' +
          '- [src-1] Earlier event — retired update (no longer needs attention)'
        
      code: 'ERR_ASSERTION'
      name: 'AssertionError'
      expected:
      actual: |-
        [wc:follow-update 6ec839b0-48a4-4977-954d-361997a0b72f]
        [wc:from app]
        Followed thread updates (informational only; no state-changing actions or cards):
        - [src-1] Earlier event — retired update (no longer needs attention)
      operator: 'match'
      stack: |-
        TestContext.<anonymous> (<worktree>/viewer/test/app-project-follow-delivery.test.js:160:12)
        async Test.run (node:internal/test_runner/test:1054:7)
        async TestContext.<anonymous> (<worktree>/viewer/test/app-project-follow-delivery.test.js:125:29)
        async Test.run (node:internal/test_runner/test:1054:7)
        async startSubtestAfterBootstrap (node:internal/test_runner/harness:296:3)
      ...
    # Subtest: compacted journal
    ok 5 - compacted journal
      ---
      duration_ms: 22.241084
      type: 'test'
      ...
    1..5
not ok 1 - delivery drops retired saved facts and sends the next eligible update
  ---
  duration_ms: 190.734373
  type: 'test'
  location: '<worktree>/viewer/test/app-project-follow-delivery.test.js:117:1'
  failureType: 'subtestsFailed'
  error: '1 subtest failed'
  code: 'ERR_TEST_FAILURE'
  ...
1..1
# tests 6
# suites 0
# pass 4
# fail 2
# cancelled 0
# skipped 0
# todo 0
# duration_ms 300.589686
```

Failure detail (grep -n -A30):

```text
    not ok 4 - journal lookup
      ---
      duration_ms: 18.768659
      type: 'test'
      location: '<worktree>/viewer/test/app-project-follow-delivery.test.js:125:37'
      failureType: 'testCodeFailure'
      error: |-
        The input did not match the regular expression /good update/. Input:
        
        '[wc:follow-update 6ec839b0-48a4-4977-954d-361997a0b72f]\n' +
          '[wc:from app]\n' +
          'Followed thread updates (informational only; no state-changing actions or cards):\n' +
          '- [src-1] Earlier event — retired update (no longer needs attention)'
        
      code: 'ERR_ASSERTION'
      name: 'AssertionError'
      expected:
      actual: |-
        [wc:follow-update 6ec839b0-48a4-4977-954d-361997a0b72f]
        [wc:from app]
        Followed thread updates (informational only; no state-changing actions or cards):
        - [src-1] Earlier event — retired update (no longer needs attention)
      operator: 'match'
      stack: |-
        TestContext.<anonymous> (<worktree>/viewer/test/app-project-follow-delivery.test.js:160:12)
        async Test.run (node:internal/test_runner/test:1054:7)
        async TestContext.<anonymous> (<worktree>/viewer/test/app-project-follow-delivery.test.js:125:29)
        async Test.run (node:internal/test_runner/test:1054:7)
        async startSubtestAfterBootstrap (node:internal/test_runner/harness:296:3)
      ...
      name: 'AssertionError'
      expected:
      actual: |-
        [wc:follow-update 6ec839b0-48a4-4977-954d-361997a0b72f]
        [wc:from app]
        Followed thread updates (informational only; no state-changing actions or cards):
        - [src-1] Earlier event — retired update (no longer needs attention)
      operator: 'match'
      stack: |-
        TestContext.<anonymous> (<worktree>/viewer/test/app-project-follow-delivery.test.js:160:12)
        async Test.run (node:internal/test_runner/test:1054:7)
        async TestContext.<anonymous> (<worktree>/viewer/test/app-project-follow-delivery.test.js:125:29)
        async Test.run (node:internal/test_runner/test:1054:7)
        async startSubtestAfterBootstrap (node:internal/test_runner/harness:296:3)
      ...
    # Subtest: compacted journal
    ok 5 - compacted journal
      ---
      duration_ms: 22.241084
      type: 'test'
      ...
    1..5
not ok 1 - delivery drops retired saved facts and sends the next eligible update
  ---
  duration_ms: 190.734373
  type: 'test'
  location: '<worktree>/viewer/test/app-project-follow-delivery.test.js:117:1'
  failureType: 'subtestsFailed'
  error: '1 subtest failed'
  code: 'ERR_TEST_FAILURE'
not ok 1 - delivery drops retired saved facts and sends the next eligible update
  ---
  duration_ms: 190.734373
  type: 'test'
  location: '<worktree>/viewer/test/app-project-follow-delivery.test.js:117:1'
  failureType: 'subtestsFailed'
  error: '1 subtest failed'
  code: 'ERR_TEST_FAILURE'
  ...
1..1
# tests 6
# suites 0
# pass 4
# fail 2
# cancelled 0
# skipped 0
# todo 0
# duration_ms 300.589686
  code: 'ERR_TEST_FAILURE'
  ...
1..1
# tests 6
# suites 0
# pass 4
# fail 2
# cancelled 0
# skipped 0
# todo 0
# duration_ms 300.589686
```

### Part 4 focused, after authorizing the fixture journal write

`node --test --test-name-pattern='delivery drops retired saved facts' viewer/test/app-project-follow-delivery.test.js`

```text
exit 0
TAP version 13
# Subtest: delivery drops retired saved facts and sends the next eligible update
    # Subtest: usage limit without card
    ok 1 - usage limit without card
      ---
      duration_ms: 111.253023
      type: 'test'
      ...
    # Subtest: failed start without card
    ok 2 - failed start without card
      ---
      duration_ms: 21.491267
      type: 'test'
      ...
    # Subtest: retired source card
    ok 3 - retired source card
      ---
      duration_ms: 20.984516
      type: 'test'
      ...
    # Subtest: journal lookup
    ok 4 - journal lookup
      ---
      duration_ms: 16.338971
      type: 'test'
      ...
    # Subtest: compacted journal
    ok 5 - compacted journal
      ---
      duration_ms: 16.504918
      type: 'test'
      ...
    1..5
ok 1 - delivery drops retired saved facts and sends the next eligible update
  ---
  duration_ms: 187.773907
  type: 'test'
  ...
1..1
# tests 6
# suites 0
# pass 6
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 293.678007
```

### Required combined suite, first attempt

`cd viewer && node --test test/app-native-pilot.test.js test/app-balancer.test.js test/app-agy-balancer.test.js test/app-project-follow-delivery.test.js test/app-project-follow-recovery.test.js test/app-hub-delivery.test.js test/app-quiet.test.js`

```text
exit 1
ok 242 - ordinary accepted delivery clears the helper stall
  ---
  duration_ms: 51.632525
  type: 'test'
  ...
# stall {"thread":"bb233f841da4","at":"2026-12-26T11:13:32.162Z","session":"wc-bb233f841da4-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"bb233f841da4","at":"2026-12-26T11:13:32.162Z","session":"wc-bb233f841da4-worker","reason":"queue","step":1,"outcome":"told"}
# Subtest: a report after an accepted result opens a clean new stall
ok 243 - a report after an accepted result opens a clean new stall
  ---
  duration_ms: 44.942851
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"cleared","cause":"result"}
# stall {"thread":"stall","at":"1970-01-01T00:21:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:21:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:26:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"stall","at":"1970-01-01T00:26:00.000Z","session":"wc-stall-worker","reason":"queue","step":2,"outcome":"stopped"}
# Subtest: accepted result is followed by a new watchdog stall and a fresh five-minute stop window
ok 244 - accepted result is followed by a new watchdog stall and a fresh five-minute stop window
  ---
  duration_ms: 30.658881
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:50:00.000Z","session":"wc-stall-worker","reason":"progress","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:50:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:51:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"cleared","cause":"progress"}
# Subtest: an open turn with an empty queue reports at thirty minutes and clears on progress
ok 245 - an open turn with an empty queue reports at thirty minutes and clears on progress
  ---
  duration_ms: 12.847467
  type: 'test'
  ...
# Subtest: unknown progress and legitimate waits do not report a hung turn
ok 246 - unknown progress and legitimate waits do not report a hung turn
  ---
  duration_ms: 55.782712
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"progress","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"2026-12-26T11:13:32.272Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"cleared","cause":"progress"}
# Subtest: the roster sweep clears a progress stall only for the matching launch
ok 247 - the roster sweep clears a progress stall only for the matching launch
  ---
  duration_ms: 11.654351
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# Subtest: confirmed helper exit in the roster sweep clears its stall
ok 248 - confirmed helper exit in the roster sweep clears its stall
  ---
  duration_ms: 10.785084
  type: 'test'
  ...
# Subtest: a reviewer report through the machine event clears the reporter stall
ok 249 - a reviewer report through the machine event clears the reporter stall
  ---
  duration_ms: 50.1641
  type: 'test'
  ...
# Subtest: a stale reviewer report does not clear the current launch stall
ok 250 - a stale reviewer report does not clear the current launch stall
  ---
  duration_ms: 54.893035
  type: 'test'
  ...
1..250
# tests 278
# suites 0
# pass 276
# fail 2
# cancelled 0
# skipped 0
# todo 0
# duration_ms 29185.506792
```

Failure detail (grep -n -A30):

```text
not ok 121 - scratch thread creates a native lead with legacy children
  ---
  duration_ms: 13418.940852
  type: 'test'
  location: '<worktree>/viewer/test/app-native-pilot.test.js:21:39'
  failureType: 'testCodeFailure'
  error: "Cannot read properties of undefined (reading 'native_project')"
  code: 'ERR_TEST_FAILURE'
  name: 'TypeError'
  stack: |-
    TestContext.<anonymous> (<worktree>/viewer/test/app-native-pilot.test.js:557:56)
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async startSubtestAfterBootstrap (node:internal/test_runner/harness:296:3)
  ...
# machine service listening on 127.0.0.1:37631
# machine service listening on 127.0.0.1:37631
# Subtest: scratch thread creates a native lead with native children
not ok 122 - scratch thread creates a native lead with native children
  ---
  duration_ms: 15357.449547
  type: 'test'
  location: '<worktree>/viewer/test/app-native-pilot.test.js:21:39'
  failureType: 'testCodeFailure'
  error: "Cannot read properties of undefined (reading 'native_project')"
  code: 'ERR_TEST_FAILURE'
  name: 'TypeError'
  stack: |-
    TestContext.<anonymous> (<worktree>/viewer/test/app-native-pilot.test.js:557:56)
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
  code: 'ERR_TEST_FAILURE'
  name: 'TypeError'
  stack: |-
    TestContext.<anonymous> (<worktree>/viewer/test/app-native-pilot.test.js:557:56)
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async startSubtestAfterBootstrap (node:internal/test_runner/harness:296:3)
  ...
# machine service listening on 127.0.0.1:37631
# machine service listening on 127.0.0.1:37631
# Subtest: scratch thread creates a native lead with native children
not ok 122 - scratch thread creates a native lead with native children
  ---
  duration_ms: 15357.449547
  type: 'test'
  location: '<worktree>/viewer/test/app-native-pilot.test.js:21:39'
  failureType: 'testCodeFailure'
  error: "Cannot read properties of undefined (reading 'native_project')"
  code: 'ERR_TEST_FAILURE'
  name: 'TypeError'
  stack: |-
    TestContext.<anonymous> (<worktree>/viewer/test/app-native-pilot.test.js:557:56)
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# Subtest: native resumption carries the saved legacy plan rather than an agent-supplied slug
ok 123 - native resumption carries the saved legacy plan rather than an agent-supplied slug
  ---
  duration_ms: 23.001432
  name: 'TypeError'
  stack: |-
    TestContext.<anonymous> (<worktree>/viewer/test/app-native-pilot.test.js:557:56)
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async startSubtestAfterBootstrap (node:internal/test_runner/harness:296:3)
  ...
# machine service listening on 127.0.0.1:37631
# machine service listening on 127.0.0.1:37631
# Subtest: scratch thread creates a native lead with native children
not ok 122 - scratch thread creates a native lead with native children
  ---
  duration_ms: 15357.449547
  type: 'test'
  location: '<worktree>/viewer/test/app-native-pilot.test.js:21:39'
  failureType: 'testCodeFailure'
  error: "Cannot read properties of undefined (reading 'native_project')"
  code: 'ERR_TEST_FAILURE'
  name: 'TypeError'
  stack: |-
    TestContext.<anonymous> (<worktree>/viewer/test/app-native-pilot.test.js:557:56)
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# Subtest: native resumption carries the saved legacy plan rather than an agent-supplied slug
ok 123 - native resumption carries the saved legacy plan rather than an agent-supplied slug
  ---
  duration_ms: 23.001432
  type: 'test'
not ok 122 - scratch thread creates a native lead with native children
  ---
  duration_ms: 15357.449547
  type: 'test'
  location: '<worktree>/viewer/test/app-native-pilot.test.js:21:39'
  failureType: 'testCodeFailure'
  error: "Cannot read properties of undefined (reading 'native_project')"
  code: 'ERR_TEST_FAILURE'
  name: 'TypeError'
  stack: |-
    TestContext.<anonymous> (<worktree>/viewer/test/app-native-pilot.test.js:557:56)
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# Subtest: native resumption carries the saved legacy plan rather than an agent-supplied slug
ok 123 - native resumption carries the saved legacy plan rather than an agent-supplied slug
  ---
  duration_ms: 23.001432
  type: 'test'
  ...
# Subtest: native usage failure records the account reset once for the current launch and turn
ok 124 - native usage failure records the account reset once for the current launch and turn
  ---
  duration_ms: 70.605054
  type: 'test'
  ...
# Subtest: limit pass finds an old native hold and resumes it once across hub restart
ok 125 - limit pass finds an old native hold and resumes it once across hub restart
  ---
  code: 'ERR_TEST_FAILURE'
  name: 'TypeError'
  stack: |-
    TestContext.<anonymous> (<worktree>/viewer/test/app-native-pilot.test.js:557:56)
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# Subtest: native resumption carries the saved legacy plan rather than an agent-supplied slug
ok 123 - native resumption carries the saved legacy plan rather than an agent-supplied slug
  ---
  duration_ms: 23.001432
  type: 'test'
  ...
# Subtest: native usage failure records the account reset once for the current launch and turn
ok 124 - native usage failure records the account reset once for the current launch and turn
  ---
  duration_ms: 70.605054
  type: 'test'
  ...
# Subtest: limit pass finds an old native hold and resumes it once across hub restart
ok 125 - limit pass finds an old native hold and resumes it once across hub restart
  ---
  duration_ms: 22.227899
  type: 'test'
  ...
# stall {"thread":"t5","at":"2026-12-26T11:13:46.960Z","session":"wc-t5-ver","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"t5","at":"2026-12-26T11:13:46.961Z","session":"wc-t5-ver","reason":"turn_failed","step":1,"outcome":"told"}
# stall {"thread":"t7","at":"2026-12-26T11:13:46.997Z","session":"wc-t7-ver","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"t7","at":"2026-12-26T11:13:46.997Z","session":"wc-t7-ver","reason":"turn_failed","step":1,"outcome":"told"}
  name: 'TypeError'
  stack: |-
    TestContext.<anonymous> (<worktree>/viewer/test/app-native-pilot.test.js:557:56)
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# Subtest: native resumption carries the saved legacy plan rather than an agent-supplied slug
ok 123 - native resumption carries the saved legacy plan rather than an agent-supplied slug
  ---
  duration_ms: 23.001432
  type: 'test'
  ...
# Subtest: native usage failure records the account reset once for the current launch and turn
ok 124 - native usage failure records the account reset once for the current launch and turn
  ---
  duration_ms: 70.605054
  type: 'test'
  ...
# Subtest: limit pass finds an old native hold and resumes it once across hub restart
ok 125 - limit pass finds an old native hold and resumes it once across hub restart
  ---
  duration_ms: 22.227899
  type: 'test'
  ...
# stall {"thread":"t5","at":"2026-12-26T11:13:46.960Z","session":"wc-t5-ver","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"t5","at":"2026-12-26T11:13:46.961Z","session":"wc-t5-ver","reason":"turn_failed","step":1,"outcome":"told"}
# stall {"thread":"t7","at":"2026-12-26T11:13:46.997Z","session":"wc-t7-ver","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"t7","at":"2026-12-26T11:13:46.997Z","session":"wc-t7-ver","reason":"turn_failed","step":1,"outcome":"told"}
# Subtest: native Antigravity refusal follow-up, pre-emption, dedupe, fast receipt, exhaustion and exceptions
```

### Required combined suite, fixture moved after peer checks (reverted)

`cd viewer && node --test test/app-native-pilot.test.js test/app-balancer.test.js test/app-agy-balancer.test.js test/app-project-follow-delivery.test.js test/app-project-follow-recovery.test.js test/app-hub-delivery.test.js test/app-quiet.test.js`

```text
exit 1
ok 242 - ordinary accepted delivery clears the helper stall
  ---
  duration_ms: 57.615033
  type: 'test'
  ...
# stall {"thread":"e2a58e596cb2","at":"2026-12-26T11:14:51.022Z","session":"wc-e2a58e596cb2-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"e2a58e596cb2","at":"2026-12-26T11:14:51.022Z","session":"wc-e2a58e596cb2-worker","reason":"queue","step":1,"outcome":"told"}
# Subtest: a report after an accepted result opens a clean new stall
ok 243 - a report after an accepted result opens a clean new stall
  ---
  duration_ms: 43.832714
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"cleared","cause":"result"}
# stall {"thread":"stall","at":"1970-01-01T00:21:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:21:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:26:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"stall","at":"1970-01-01T00:26:00.000Z","session":"wc-stall-worker","reason":"queue","step":2,"outcome":"stopped"}
# Subtest: accepted result is followed by a new watchdog stall and a fresh five-minute stop window
ok 244 - accepted result is followed by a new watchdog stall and a fresh five-minute stop window
  ---
  duration_ms: 24.278009
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:50:00.000Z","session":"wc-stall-worker","reason":"progress","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:50:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:51:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"cleared","cause":"progress"}
# Subtest: an open turn with an empty queue reports at thirty minutes and clears on progress
ok 245 - an open turn with an empty queue reports at thirty minutes and clears on progress
  ---
  duration_ms: 13.373235
  type: 'test'
  ...
# Subtest: unknown progress and legitimate waits do not report a hung turn
ok 246 - unknown progress and legitimate waits do not report a hung turn
  ---
  duration_ms: 55.31282
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"progress","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"2026-12-26T11:14:51.129Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"cleared","cause":"progress"}
# Subtest: the roster sweep clears a progress stall only for the matching launch
ok 247 - the roster sweep clears a progress stall only for the matching launch
  ---
  duration_ms: 15.422614
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# Subtest: confirmed helper exit in the roster sweep clears its stall
ok 248 - confirmed helper exit in the roster sweep clears its stall
  ---
  duration_ms: 12.918624
  type: 'test'
  ...
# Subtest: a reviewer report through the machine event clears the reporter stall
ok 249 - a reviewer report through the machine event clears the reporter stall
  ---
  duration_ms: 59.606541
  type: 'test'
  ...
# Subtest: a stale reviewer report does not clear the current launch stall
ok 250 - a stale reviewer report does not clear the current launch stall
  ---
  duration_ms: 55.816166
  type: 'test'
  ...
1..250
# tests 278
# suites 0
# pass 276
# fail 2
# cancelled 0
# skipped 0
# todo 0
# duration_ms 60838.048861
```

Failure detail (grep -n -A30):

```text
not ok 121 - scratch thread creates a native lead with legacy children
  ---
  duration_ms: 26684.084209
  type: 'test'
  location: '<worktree>/viewer/test/app-native-pilot.test.js:21:39'
  failureType: 'testCodeFailure'
  error: 'usage hold'
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  operator: 'fail'
  stack: |-
    until (<worktree>/viewer/test/app-native-pilot.test.js:18:10)
    async TestContext.<anonymous> (<worktree>/viewer/test/app-native-pilot.test.js:619:16)
    async Test.run (node:internal/test_runner/test:1054:7)
    async startSubtestAfterBootstrap (node:internal/test_runner/harness:296:3)
  ...
# machine service listening on 127.0.0.1:33499
# machine service listening on 127.0.0.1:33499
# Subtest: scratch thread creates a native lead with native children
not ok 122 - scratch thread creates a native lead with native children
  ---
  duration_ms: 33563.958925
  type: 'test'
  location: '<worktree>/viewer/test/app-native-pilot.test.js:21:39'
  failureType: 'testCodeFailure'
  error: 'usage hold'
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  operator: 'fail'
  stack: |-
  name: 'AssertionError'
  operator: 'fail'
  stack: |-
    until (<worktree>/viewer/test/app-native-pilot.test.js:18:10)
    async TestContext.<anonymous> (<worktree>/viewer/test/app-native-pilot.test.js:619:16)
    async Test.run (node:internal/test_runner/test:1054:7)
    async startSubtestAfterBootstrap (node:internal/test_runner/harness:296:3)
  ...
# machine service listening on 127.0.0.1:33499
# machine service listening on 127.0.0.1:33499
# Subtest: scratch thread creates a native lead with native children
not ok 122 - scratch thread creates a native lead with native children
  ---
  duration_ms: 33563.958925
  type: 'test'
  location: '<worktree>/viewer/test/app-native-pilot.test.js:21:39'
  failureType: 'testCodeFailure'
  error: 'usage hold'
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  operator: 'fail'
  stack: |-
    until (<worktree>/viewer/test/app-native-pilot.test.js:18:10)
    async TestContext.<anonymous> (<worktree>/viewer/test/app-native-pilot.test.js:619:16)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# Subtest: native resumption carries the saved legacy plan rather than an agent-supplied slug
ok 123 - native resumption carries the saved legacy plan rather than an agent-supplied slug
  ---
not ok 122 - scratch thread creates a native lead with native children
  ---
  duration_ms: 33563.958925
  type: 'test'
  location: '<worktree>/viewer/test/app-native-pilot.test.js:21:39'
  failureType: 'testCodeFailure'
  error: 'usage hold'
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  operator: 'fail'
  stack: |-
    until (<worktree>/viewer/test/app-native-pilot.test.js:18:10)
    async TestContext.<anonymous> (<worktree>/viewer/test/app-native-pilot.test.js:619:16)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# Subtest: native resumption carries the saved legacy plan rather than an agent-supplied slug
ok 123 - native resumption carries the saved legacy plan rather than an agent-supplied slug
  ---
  duration_ms: 45.291599
  type: 'test'
  ...
# Subtest: native usage failure records the account reset once for the current launch and turn
ok 124 - native usage failure records the account reset once for the current launch and turn
  ---
  duration_ms: 117.096157
  type: 'test'
  ...
# Subtest: limit pass finds an old native hold and resumes it once across hub restart
ok 125 - limit pass finds an old native hold and resumes it once across hub restart
  name: 'AssertionError'
  operator: 'fail'
  stack: |-
    until (<worktree>/viewer/test/app-native-pilot.test.js:18:10)
    async TestContext.<anonymous> (<worktree>/viewer/test/app-native-pilot.test.js:619:16)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# Subtest: native resumption carries the saved legacy plan rather than an agent-supplied slug
ok 123 - native resumption carries the saved legacy plan rather than an agent-supplied slug
  ---
  duration_ms: 45.291599
  type: 'test'
  ...
# Subtest: native usage failure records the account reset once for the current launch and turn
ok 124 - native usage failure records the account reset once for the current launch and turn
  ---
  duration_ms: 117.096157
  type: 'test'
  ...
# Subtest: limit pass finds an old native hold and resumes it once across hub restart
ok 125 - limit pass finds an old native hold and resumes it once across hub restart
  ---
  duration_ms: 36.068101
  type: 'test'
  ...
# stall {"thread":"t5","at":"2026-12-26T11:15:35.558Z","session":"wc-t5-ver","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"t5","at":"2026-12-26T11:15:35.558Z","session":"wc-t5-ver","reason":"turn_failed","step":1,"outcome":"told"}
# stall {"thread":"t7","at":"2026-12-26T11:15:35.625Z","session":"wc-t7-ver","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"t7","at":"2026-12-26T11:15:35.625Z","session":"wc-t7-ver","reason":"turn_failed","step":1,"outcome":"told"}
```

### Picker

`node test-support/pick-tests.js --base 67456759d43ba8210f4aa4e4228e7b804121237e`

```text
exit 0
node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node -- viewer/test/app-activity.test.js viewer/test/app-agy-balancer.test.js viewer/test/app-agy-succession.test.js viewer/test/app-archive-confirmed-gaps.test.js viewer/test/app-asides.test.js viewer/test/app-auto-update.test.js viewer/test/app-balancer.test.js viewer/test/app-chat.test.js viewer/test/app-codex-missed-turn-end.test.js viewer/test/app-codex-stop.test.js viewer/test/app-command-card.test.js viewer/test/app-compaction.test.js viewer/test/app-comparison-fallback.test.js viewer/test/app-comparison-launch-integration.test.js viewer/test/app-comparison-launch.test.js viewer/test/app-comparison-publication-integration.test.js viewer/test/app-comparison-verifier-delivery.test.js viewer/test/app-comparison-workflow-integration.test.js viewer/test/app-comparisons.test.js viewer/test/app-durable-delivery-admission.test.js viewer/test/app-durable-lead-delivery.test.js viewer/test/app-ended.test.js viewer/test/app-follow-through-http.test.js viewer/test/app-follow-through-publication.test.js viewer/test/app-follow-through-quota.test.js viewer/test/app-follow-through-restart.test.js viewer/test/app-follow-through.test.js viewer/test/app-follow-up-recovery.test.js viewer/test/app-follow-up-reservation.test.js viewer/test/app-handoff-import.test.js viewer/test/app-handoff-restart.test.js viewer/test/app-handoff.test.js viewer/test/app-harnesses.test.js viewer/test/app-hub-delivery.test.js viewer/test/app-hub-planning-typing.test.js viewer/test/app-hub-runtime.test.js viewer/test/app-idle-backstop.test.js viewer/test/app-internal-agents.test.js viewer/test/app-kimi-hub.test.js viewer/test/app-lead-messages.test.js viewer/test/app-lead-receipt-limits.test.js viewer/test/app-lead-succession-init.test.js viewer/test/app-lead-succession-routing.test.js viewer/test/app-lead-succession.test.js viewer/test/app-live-restart.test.js viewer/test/app-message-start-core.test.js viewer/test/app-message-start-recovery.test.js viewer/test/app-message-start.test.js viewer/test/app-mockup-access.test.js viewer/test/app-native-history.test.js viewer/test/app-native-pilot.test.js viewer/test/app-native-special.test.js viewer/test/app-openrouter-hub.test.js viewer/test/app-planning-remote-single.test.js viewer/test/app-planning-split.test.js viewer/test/app-polling-admission.test.js viewer/test/app-polling-index.test.js viewer/test/app-post-verify.test.js viewer/test/app-project-delegation-ui.test.js viewer/test/app-project-delegation.test.js viewer/test/app-project-follow-delivery.test.js viewer/test/app-project-follow-recovery.test.js viewer/test/app-project-follow.test.js viewer/test/app-project-lead-helpers.test.js viewer/test/app-project-lead-parity.test.js viewer/test/app-project-schedule-delivery.test.js viewer/test/app-project-schedule-e2e.test.js viewer/test/app-project-schedule-routes.test.js viewer/test/app-project-schedule.test.js viewer/test/app-project-tools-card.test.js viewer/test/app-project-tools.test.js viewer/test/app-queue-watchdog.test.js viewer/test/app-quiet.test.js viewer/test/app-remove-project.test.js viewer/test/app-repo-law.test.js viewer/test/app-report-retry.test.js viewer/test/app-restart-queue.test.js viewer/test/app-restart-routing.test.js viewer/test/app-round-start.test.js viewer/test/app-rounds.test.js viewer/test/app-scan-hot-paths.test.js viewer/test/app-session-history.test.js viewer/test/app-session-meta.test.js viewer/test/app-settings.test.js viewer/test/app-shared-tools-setting.test.js viewer/test/app-snapshot.test.js viewer/test/app-succession-policy.test.js viewer/test/app-switch.test.js viewer/test/app-thread-helpers.test.js viewer/test/app-thread-storage.test.js viewer/test/app-thread-work.test.js viewer/test/app-verification-options.test.js viewer/test/assistant.test.js viewer/test/branch-name.test.js viewer/test/char-hub-dispatch.test.js viewer/test/multi-repo-projects.test.js viewer/test/problem-report.test.js viewer/test/project-lead-handoffs.test.js viewer/test/project-lead.test.js viewer/test/report-default.test.js viewer/test/routes.test.js
node test-support/supervised-run.js --timeout-ms 3600000 --label viewer-browser -- node test-support/cached-run.js --suite viewer-browser -- viewer/test/app-assistant-popup.spec.js viewer/test/app-message-start.spec.js viewer/test/app-project-lead.spec.js viewer/test/app-send-now.spec.js
node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine -- machine/test/lead-input.test.js machine/test/name-guard.test.js machine/test/session-compaction.test.js machine/test/switch-http.test.js
```

### Picker-selected task-area suites

`node --test viewer/test/app-thread-work.test.js viewer/test/app-lead-receipt-limits.test.js viewer/test/app-follow-through-quota.test.js viewer/test/app-codex-stop.test.js viewer/test/app-project-follow.test.js viewer/test/app-switch.test.js`

```text
exit 0
ok 80 - destination reassessment compares against recovered original effort when configured pin is blank
  ---
  duration_ms: 56.282397
  type: 'test'
  ...
# Subtest: ordinary switch rollback uses classified ordinary reset instead of later unclassified general cap
ok 81 - ordinary switch rollback uses classified ordinary reset instead of later unclassified general cap
  ---
  duration_ms: 39.986608
  type: 'test'
  ...
# Subtest: legacy active cap followed by classified ordinary no-window reading uses one-hour fallback
ok 82 - legacy active cap followed by classified ordinary no-window reading uses one-hour fallback
  ---
  duration_ms: 34.295702
  type: 'test'
  ...
# Subtest: durable ready outcome effort overrides null hub request in continuation and saved source_effort
ok 83 - durable ready outcome effort overrides null hub request in continuation and saved source_effort
  ---
  duration_ms: 39.880945
  type: 'test'
  ...
# Subtest: subsequent downgrade after machine-confirmed high launch keeps high effort over copied low context
ok 84 - subsequent downgrade after machine-confirmed high launch keeps high effort over copied low context
  ---
  duration_ms: 121.551229
  type: 'test'
  ...
# Subtest: quiet index seeds open stalls, live turns, ended leads, idle checks and retired cards
ok 85 - quiet index seeds open stalls, live turns, ended leads, idle checks and retired cards
  ---
  duration_ms: 12.837508
  type: 'test'
  ...
# Subtest: ThreadWork indexes each scheduled work kind and respects archived boundaries
ok 86 - ThreadWork indexes each scheduled work kind and respects archived boundaries
  ---
  duration_ms: 1.442832
  type: 'test'
  ...
# Subtest: ThreadWork probe guards 404 pruning against concurrent writes without retaining idle metadata
ok 87 - ThreadWork probe guards 404 pruning against concurrent writes without retaining idle metadata
  ---
  duration_ms: 0.416167
  type: 'test'
  ...
# Subtest: ThreadWork startup seeding does not regress writes or deletions committed during seed
ok 88 - ThreadWork startup seeding does not regress writes or deletions committed during seed
  ---
  duration_ms: 0.48015
  type: 'test'
  ...
# Subtest: ThreadWork.candidateIds seeds once lazily and avoids subsequent allThreads scans
ok 89 - ThreadWork.candidateIds seeds once lazily and avoids subsequent allThreads scans
  ---
  duration_ms: 0.351182
  type: 'test'
  ...
# Subtest: queue retry index retains only the exact running retried generation with an empty queue
ok 90 - queue retry index retains only the exact running retried generation with an empty queue
  ---
  duration_ms: 0.481512
  type: 'test'
  ...
# Subtest: each S2/S3 kind enters and leaves its bucket on apply and remove, and a throwing predicate counts the thread in
ok 91 - each S2/S3 kind enters and leaves its bucket on apply and remove, and a throwing predicate counts the thread in
  ---
  duration_ms: 6.984121
  type: 'test'
  ...
1..91
# tests 91
# suites 0
# pass 91
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 5858.664856
```
