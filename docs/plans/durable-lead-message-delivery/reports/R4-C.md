# R4-C worker report

Blocked: the auto-group replacement test fails twice. The synchronous replacement delivery runs before reconcileLeadThread, so a persisted ended hold remains until the sweep. The worker two-failure rule prevents another iteration.

Changes: lead-input.js adds a narrowly scoped persisted-stop hold retirement helper; sessions.js applies it on confirmed managed stop, pollDead and reconciliation; live-restart.js applies it to the confirmed outgoing stop. The durable test covers preserved queued and enrolled evidence; the project-lead fixture records its simulated stop with ended_at.

Choices: Used stopped/ended plus live false and ended_at as persisted confirmation. No receipt lookup was added.

Validation output (each command logged separately):

## diagnosed

```
exit 1
TAP version 13
# Subtest: real auto-group lifecycle hides queued and transcript turns in all wake modes
not ok 1 - real auto-group lifecycle hides queued and transcript turns in all wake modes
  ---
  duration_ms: 712.105232
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-w36/viewer/test/project-lead.test.js:1002:1'
  failureType: 'testCodeFailure'
  error: "Cannot read properties of undefined (reading 'find')"
  code: 'ERR_TEST_FAILURE'
  name: 'TypeError'
  stack: |-
    addTranscript (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-w36/viewer/test/project-lead.test.js:1016:36)
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-w36/viewer/test/project-lead.test.js:1047:24)
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async startSubtestAfterBootstrap (node:internal/test_runner/harness:296:3)
  ...
# Subtest: recovery: a confirmed dead lead with queued user text starts a replacement that carries and delivers the queue
ok 2 - recovery: a confirmed dead lead with queued user text starts a replacement that carries and delivers the queue
  ---
  duration_ms: 643.293851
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
# duration_ms 1435.318709

```

## diagnosed-retry

```
exit 1
TAP version 13
# Subtest: real auto-group lifecycle hides queued and transcript turns in all wake modes
not ok 1 - real auto-group lifecycle hides queued and transcript turns in all wake modes
  ---
  duration_ms: 768.96592
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-w36/viewer/test/project-lead.test.js:1002:1'
  failureType: 'testCodeFailure'
  error: "Cannot read properties of undefined (reading 'find')"
  code: 'ERR_TEST_FAILURE'
  name: 'TypeError'
  stack: |-
    addTranscript (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-w36/viewer/test/project-lead.test.js:1016:36)
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-w36/viewer/test/project-lead.test.js:1048:24)
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async startSubtestAfterBootstrap (node:internal/test_runner/harness:296:3)
  ...
# Subtest: recovery: a confirmed dead lead with queued user text starts a replacement that carries and delivers the queue
ok 2 - recovery: a confirmed dead lead with queued user text starts a replacement that carries and delivers the queue
  ---
  duration_ms: 687.411381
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
# duration_ms 1545.699725

```

## project-lead

```
exit 1
ok 93 - recovery: a held recovery start does not hold up the next poll sweep for another project
  ---
  duration_ms: 826.596666
  type: 'test'
  ...
# Subtest: recovery: a start that waits for a slot keeps the published error, then a real failure is published once and not repeated
ok 94 - recovery: a start that waits for a slot keeps the published error, then a real failure is published once and not repeated
  ---
  duration_ms: 967.838013
  type: 'test'
  ...
# Subtest: recovery: a waiting start that finally succeeds clears the error a failed start published earlier
ok 95 - recovery: a waiting start that finally succeeds clears the error a failed start published earlier
  ---
  duration_ms: 841.799385
  type: 'test'
  ...
# Subtest: recovery: a manual restart or a send that only waits for a slot keeps the published error
ok 96 - recovery: a manual restart or a send that only waits for a slot keeps the published error
  ---
  duration_ms: 835.361848
  type: 'test'
  ...
# Subtest: recovery: an ordinary waiting start that fails publishes nothing new
ok 97 - recovery: an ordinary waiting start that fails publishes nothing new
  ---
  duration_ms: 721.59356
  type: 'test'
  ...
# Subtest: recovery: an ordinary waiting start survives a transient admission failure and retries its queue
ok 98 - recovery: an ordinary waiting start survives a transient admission failure and retries its queue
  ---
  duration_ms: 709.648124
  type: 'test'
  ...
# Subtest: recovery: an automatic waiting start refused at admission ends once and publishes the error
ok 99 - recovery: an automatic waiting start refused at admission ends once and publishes the error
  ---
  duration_ms: 498.045784
  type: 'test'
  ...
# Subtest: recovery: the thread page data carries the latest published error over an older failed restart
ok 100 - recovery: the thread page data carries the latest published error over an older failed restart
  ---
  duration_ms: 369.849071
  type: 'test'
  ...
# Subtest: sign-in requests: (12) project-lead restart preserves new waiting request and excludes notices
ok 101 - sign-in requests: (12) project-lead restart preserves new waiting request and excludes notices
  ---
  duration_ms: 132.886879
  type: 'test'
  ...
# Subtest: consultation: enrolled project lead uses consultation entry point with request_id and deadline and keeps private text out of sent history
ok 102 - consultation: enrolled project lead uses consultation entry point with request_id and deadline and keeps private text out of sent history
  ---
  duration_ms: 31.937688
  type: 'test'
  ...
# Subtest: consultation: canDispatchConsultation refusal blocks dispatch without calling machine
ok 103 - consultation: canDispatchConsultation refusal blocks dispatch without calling machine
  ---
  duration_ms: 14.701243
  type: 'test'
  ...
# Subtest: settings: actual Settings Off response while stop is pending confirms stop before re-enable with retained eligible queue
ok 104 - settings: actual Settings Off response while stop is pending confirms stop before re-enable with retained eligible queue
  ---
  duration_ms: 38.569278
  type: 'test'
  ...
1..104
# tests 104
# suites 0
# pass 103
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 51860.877432

```

## app-live-restart

```
exit 0
ok 15 - early limit-hit hook before adoption records limit/turn evidence without requesting switch, while post-adoption limit-hit can switch
  ---
  duration_ms: 196.593515
  type: 'test'
  ...
# Subtest: R2: exact retirement only settles on retired confirmation; 401 and unknown preserve pending phase, queue, and guards until confirmed
ok 16 - R2: exact retirement only settles on retired confirmation; 401 and unknown preserve pending phase, queue, and guards until confirmed
  ---
  duration_ms: 270.169731
  type: 'test'
  ...
# Subtest: R3: maintenance retires permanently disconnected launch during unanswered POST before reply, while temporary removal pause resumes same instance
ok 17 - R3: maintenance retires permanently disconnected launch during unanswered POST before reply, while temporary removal pause resumes same instance
  ---
  duration_ms: 274.988351
  type: 'test'
  ...
# Subtest: R3: removal marker published during delayed eligibility read does not retire and resumes same identity
ok 18 - R3: removal marker published during delayed eligibility read does not retire and resumes same identity
  ---
  duration_ms: 141.521616
  type: 'test'
  ...
# Subtest: R4: re-observes machine capability and commit gate before first stop after removal pause; dispatched stop recovery keeps identity
ok 19 - R4: re-observes machine capability and commit gate before first stop after removal pause; dispatched stop recovery keeps identity
  ---
  duration_ms: 144.346332
  type: 'test'
  ...
# Subtest: R5: before-dispatch cancellation holds queue when current lead changed or admission lost, and resumes on ordinary refusal when original is current
ok 20 - R5: before-dispatch cancellation holds queue when current lead changed or admission lost, and resumes on ordinary refusal when original is current
  ---
  duration_ms: 10.28015
  type: 'test'
  ...
# Subtest: R8: before-dispatch cancellation clears restart_hold while retaining queue, preserves Take back, allows absence-based liveness and stopped-lead retry in order
ok 21 - R8: before-dispatch cancellation clears restart_hold while retaining queue, preserves Take back, allows absence-based liveness and stopped-lead retry in order
  ---
  duration_ms: 140.705776
  type: 'test'
  ...
# Subtest: R9: newer ended lead superseding original between acceptance and first dispatch prevents stop, launch, and outgoing delivery; dispatched stop still reconciles original
ok 22 - R9: newer ended lead superseding original between acceptance and first dispatch prevents stop, launch, and outgoing delivery; dispatched stop still reconciles original
  ---
  duration_ms: 8.969434
  type: 'test'
  ...
# Subtest: R10: retry of previously recorded stop keeps reconciliation pending and queue held on 401 and 409 then continues same attempt; direct first-dispatch 401 and 409 settle
ok 23 - R10: retry of previously recorded stop keeps reconciliation pending and queue held on 401 and 409 then continues same attempt; direct first-dispatch 401 and 409 settle
  ---
  duration_ms: 149.657315
  type: 'test'
  ...
# Subtest: R13: inconclusive 401 inspect keeps exact replacement pending with holds and adopts same identity when auth recovers
ok 24 - R13: inconclusive 401 inspect keeps exact replacement pending with holds and adopts same identity when auth recovers
  ---
  duration_ms: 264.373251
  type: 'test'
  ...
# Subtest: R14: provider-scoped permission checks preserve adoption on unrelated setting flip, retire on selected setting change, and hold for read-only recovery
ok 25 - R14: provider-scoped permission checks preserve adoption on unrelated setting flip, retire on selected setting change, and hold for read-only recovery
  ---
  duration_ms: 429.083117
  type: 'test'
  ...
# Subtest: R17: GET /agents exposes public restart_history for superseded first attempt without leaking internals
ok 26 - R17: GET /agents exposes public restart_history for superseded first attempt without leaking internals
  ---
  duration_ms: 278.05479
  type: 'test'
  ...
1..26
# tests 26
# suites 0
# pass 26
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 6263.751057

```

## app-durable-lead-delivery

```
exit 0
ok 18 - defect 2: replacement restart_context enrolls under /v1/lead-input, completes before next input, and manual restartLead preserves unresolved predecessor receipt
  ---
  duration_ms: 186.401263
  type: 'test'
  ...
# Subtest: T17 legacy_prompt_id seam: open/clear matching, ack reset, replay after newer open & restart, stale/untagged guards, and staged delivery_id retention
ok 19 - T17 legacy_prompt_id seam: open/clear matching, ack reset, replay after newer open & restart, stale/untagged guards, and staged delivery_id retention
  ---
  duration_ms: 50.582996
  type: 'test'
  ...
# Subtest: pinned legacy fallback keeps submit_id on 404/unknown lookup without converting to safe retry
ok 20 - pinned legacy fallback keeps submit_id on 404/unknown lookup without converting to safe retry
  ---
  duration_ms: 29.341253
  type: 'test'
  ...
# Subtest: mixed-version admission guard: malformed/unversioned 200 and 404/501 with pending or enrolled retry never fall back to legacy
ok 21 - mixed-version admission guard: malformed/unversioned 200 and 404/501 with pending or enrolled retry never fall back to legacy
  ---
  duration_ms: 32.92056
  type: 'test'
  ...
# Subtest: R3-D: accepted legacy turn holds Archive through restart until its completion
ok 22 - R3-D: accepted legacy turn holds Archive through restart until its completion
  ---
  duration_ms: 49.018663
  type: 'test'
  ...
# Subtest: R3-D: legacy completion advances the ordinary queue
ok 23 - R3-D: legacy completion advances the ordinary queue
  ---
  duration_ms: 33.347317
  type: 'test'
  ...
# Subtest: R3-D: stale legacy terminal evidence preserves active submit until applicable terminal hook
ok 24 - R3-D: stale legacy terminal evidence preserves active submit until applicable terminal hook
  ---
  duration_ms: 102.557846
  type: 'test'
  ...
# Subtest: R1-B: pending enrollment newer tracked legacy hold rejects older unidentified open & clear across Hub restart
ok 25 - R1-B: pending enrollment newer tracked legacy hold rejects older unidentified open & clear across Hub restart
  ---
  duration_ms: 38.384706
  type: 'test'
  ...
# Subtest: R3-C: pinned legacy fallback preserves rendered style across settings change, lost ack, and Hub restart
ok 26 - R3-C: pinned legacy fallback preserves rendered style across settings change, lost ack, and Hub restart
  ---
  duration_ms: 45.059699
  type: 'test'
  ...
# Subtest: R3-C: pinned legacy retry reuses saved payload, backfills _managed_retry, and never infers unrecorded legacy style
ok 27 - R3-C: pinned legacy retry reuses saved payload, backfills _managed_retry, and never infers unrecorded legacy style
  ---
  duration_ms: 33.12459
  type: 'test'
  ...
# Subtest: R2-B: switch recovery reconciles pinned legacy submit (unknown holds, running preserves active, done settles once before switch/continuation) and holds enrolled pending input
ok 28 - R2-B: switch recovery reconciles pinned legacy submit (unknown holds, running preserves active, done settles once before switch/continuation) and holds enrolled pending input
  ---
  duration_ms: 54.234523
  type: 'test'
  ...
# Subtest: confirmed stopped legacy hold retires without clearing unresolved delivery evidence
ok 29 - confirmed stopped legacy hold retires without clearing unresolved delivery evidence
  ---
  duration_ms: 0.275086
  type: 'test'
  ...
1..29
# tests 29
# suites 0
# pass 29
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 1546.369545

```

The initial attempted live-restart filename was incorrect: `node --test viewer/test/live-restart.test.js` exited 1, file not found. The correct app-live-restart suite is above.
