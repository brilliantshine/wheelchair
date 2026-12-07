# R4-D — Case 3 intermittent timeout in `viewer/test/app-codex-missed-turn-end.test.js`

## Investigation & Root Cause

### Symptom
`case 3: recovery progresses while hub thread lock is held and finishes without waiting for blocked hook relay` intermittently timed out after 4,000 ms in `waitFor` (`Timed out waiting for genuine hook and flushed step prepared locally`).

### Extracted Diagnostic Evidence
Reproducing the failure in isolation (1 failure in 5 runs, `run 4 exit 1`, and 1 failure in 2 timestamped runs) showed:
- `CASE3_DIAG_EVENTS: []` (`spool/events` was empty)
- `hookRelayed: true` (`h.machine.hook(leadName, ...)` had already finished relaying)
- Timestamped failing timeline:
  - `T+5463ms`: `startBoundCodexThread done`
  - `T+5479ms`: `enrolled`
  - `T+5481ms`: `recoverIntercepted` (2 ms after `enrolled`, while `saveReviewerResult` was running)
  - `T+20724ms`: `saveReviewerResult done` (blocked for 15,243 ms)
  - `T+20725ms`: `calling hook`
  - `T+20739ms`: `hookPromise resolved` (`drainSpool('events')` immediately relayed `step` and `turn-ended` to the Hub and unlinked them)
  - `T+24734ms`: `waitFor events FAILED`

### Cause
1. In `viewer/app/sessions.js:895-896`, `canRecover()` is `true` as soon as `sendUserMessage` is accepted because `leadInput.hasUnsettledCompletionHold(thread, target)` sets `hasRetainedTurn = true` even when the queue is empty.
2. In `viewer/test/app-codex-missed-turn-end.test.js`, `case 3` installed the `/v1/managed-turns/:name/recover` proxy gate *before* calling `await saveReviewerResult(h, leadName, 'att-c3', 'C3_QUEUED_REPORT')`.
3. `saveReviewerResult` calls `await h.machine.hook(reviewerName, ...)`, which drains `spool/events` to the Hub under `hub.withThread(threadId)`.
4. Because `retryQueues` runs every 50 ms (`WHEELCHAIR_QUEUE_RETRY_MS: '50'`), it could hit `/recover` and acquire `hub.withThread(threadId)` *before* `saveReviewerResult`'s reviewer hook reached the Hub. That blocked `saveReviewerResult` in `drainSpool` while `hub.call(..., 10_000)` in `recoverManagedTurn` (`viewer/app/sessions.js:931`) timed out at 10,000 ms and released `hub.withThread(threadId)`.
5. Once `saveReviewerResult` finally returned, `recoverIntercepted` was already `true` from the timed-out request, but the Hub thread lock was no longer held—so `h.machine.hook(leadName, ...)` spooled `step` and `turn-ended` and immediately drained them to the Hub, leaving `spool/events` empty.
6. No production bug was found in `machine/service.js`: when the Hub thread lock is actually held, `hook()` spools both the flushed `step` (`readSteps` at `machine/service.js:3531`) and the prepared `turn-ended` event to `spool/events/` under `withHookLock` before `drainSpool('events')` blocks on the Hub.

## What Changed

- [viewer/test/app-codex-missed-turn-end.test.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-w37/viewer/test/app-codex-missed-turn-end.test.js#L938-L963): Moved `await saveReviewerResult(h, leadName, 'att-c3', 'C3_QUEUED_REPORT')` before `await h.installProxy(...)` so the reviewer hook relays and queues `C3_QUEUED_REPORT` before the `/recover` gate holds `hub.withThread(threadId)`. Preserved all real tmux/worktree/hub/machine processes, timeouts, and blocked-relay assertions.

## Validation

### Isolated case 3 repeated 5 times
```
repeat 1 exit 0
repeat 2 exit 0
repeat 3 exit 0
repeat 4 exit 0
repeat 5 exit 0
# Subtest: case 3: recovery progresses while hub thread lock is held and finishes without waiting for blocked hook relay
ok 1 - case 3: recovery progresses while hub thread lock is held and finishes without waiting for blocked hook relay
  ---
  duration_ms: 9979.659531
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
# duration_ms 10084.356521
```

### Full file `node --test viewer/test/app-codex-missed-turn-end.test.js`
```
exit 0
ok 7 - case 6: delayed first guarded acknowledgment after genuine ended event settles history without restoring busy state and second report follows
  ---
  duration_ms: 14108.282501
  type: 'test'
  ...
# To /tmp/wc-1000/28755a76755e/wheelchair-test-run-1991526-5eqQgV/app-codex-missed-turn-end-vi50IS/origin.git
#  * [new branch]      main -> main
# machine service listening on 127.0.0.1:32817
# Subtest: case 7: inferred usage limit holds queue across restart, pre-sweep retry sends Continue once without switch, genuine limit still switches
ok 8 - case 7: inferred usage limit holds queue across restart, pre-sweep retry sends Continue once without switch, genuine limit still switches
  ---
  duration_ms: 15451.056609
  type: 'test'
  ...
# To /tmp/wc-1000/28755a76755e/wheelchair-test-run-1991526-5eqQgV/app-codex-missed-turn-end-xstiyw/origin.git
#  * [new branch]      main -> main
# machine service listening on 127.0.0.1:36293
# Subtest: case 8: temporary unsent draft blocks guarded paste, clearing retries, definite refusal allows Take back, prior ambiguity preserves ID, superseded guard never falls back
ok 9 - case 8: temporary unsent draft blocks guarded paste, clearing retries, definite refusal allows Take back, prior ambiguity preserves ID, superseded guard never falls back
  ---
  duration_ms: 5934.350322
  type: 'test'
  ...
# To /tmp/wc-1000/28755a76755e/wheelchair-test-run-1991526-5eqQgV/app-codex-missed-turn-end-eAjb1I/origin.git
#  * [new branch]      main -> main
# machine service listening on 127.0.0.1:34671
# Subtest: case 9: rejected pane and rollout observations expose metadata only without synthetic markers
ok 10 - case 9: rejected pane and rollout observations expose metadata only without synthetic markers
  ---
  duration_ms: 5586.511676
  type: 'test'
  ...
# To /tmp/wc-1000/28755a76755e/wheelchair-test-run-1991526-5eqQgV/app-codex-missed-turn-end-Jtx9yS/origin.git
#  * [new branch]      main -> main
# machine service listening on 127.0.0.1:40107
# Subtest: case 10: real MachineService /v1/lead-input wire: enrollment_id, rollout-backed receipt settlement, lost reply, and finalized unsent fence
ok 11 - case 10: real MachineService /v1/lead-input wire: enrollment_id, rollout-backed receipt settlement, lost reply, and finalized unsent fence
  ---
  duration_ms: 5546.909508
  type: 'test'
  ...
# To /tmp/wc-1000/28755a76755e/wheelchair-test-run-1991526-5eqQgV/app-codex-missed-turn-end-htoAoD/origin.git
#  * [new branch]      main -> main
# machine service listening on 127.0.0.1:43293
# machine service listening on 127.0.0.1:40735
# Subtest: enrolled machine and hub restart after lost initial and report acknowledgments (active)
ok 12 - enrolled machine and hub restart after lost initial and report acknowledgments (active)
  ---
  duration_ms: 14303.762715
  type: 'test'
  ...
# To /tmp/wc-1000/28755a76755e/wheelchair-test-run-1991526-5eqQgV/app-codex-missed-turn-end-AhcAfJ/origin.git
#  * [new branch]      main -> main
# machine service listening on 127.0.0.1:33173
# machine service listening on 127.0.0.1:41843
# Subtest: enrolled machine and hub restart after lost initial and report acknowledgments (ended)
ok 13 - enrolled machine and hub restart after lost initial and report acknowledgments (ended)
  ---
  duration_ms: 14470.026921
  type: 'test'
  ...
# To /tmp/wc-1000/28755a76755e/wheelchair-test-run-1991526-5eqQgV/app-codex-missed-turn-end-puyNlc/origin.git
#  * [new branch]      main -> main
# machine service listening on 127.0.0.1:37039
# machine service listening on 127.0.0.1:36587
# Subtest: enrolled machine and hub restart after lost initial and report acknowledgments (replacement)
ok 14 - enrolled machine and hub restart after lost initial and report acknowledgments (replacement)
  ---
  duration_ms: 14725.548677
  type: 'test'
  ...
1..14
# tests 14
# suites 0
# pass 14
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 145812.496397
```

## Choices
- `viewer/test/app-codex-missed-turn-end.test.js`: Fixed the test setup race by queuing the reviewer report (`saveReviewerResult`) before arming the `/recover` proxy gate, rather than modifying `machine/service.js` or expanding `waitFor` / `hub.call` timeouts, because `machine/service.js` already spooled both `step` and `turn-ended` before `drainSpool` and the timeout was caused by the reviewer hook blocking on the already-held Hub thread lock until `hub.call` timed out.
