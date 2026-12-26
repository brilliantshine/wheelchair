# T2d — recovery chain and idle-lead reminder

## Status

Incomplete: the recovery chain is implemented, and the idle-lead check works on the normal delivery path, but two integration gaps outside the assigned ownership boundary remain. The lead has been asked to extend the boundary. Do not treat the idle reminder as fully hidden or once-only across receipt reconciliation until those gaps are fixed.

- `viewer/app/sessions.js:350` does not filter an entry marked `private`, and `publicSession` and `publicQueues` both use that predicate. The reminder enqueued by `viewer/app/quiet.js:215` can therefore appear in public queue projections, including its private marker. The projection is outside the authorized turn hooks.
- `viewer/app/lead-input.js:961` applies a reconciled completion before `settleAcceptedEntry`, and `viewer/app/lead-input.js:967` settles an accepted receipt without invoking the turn-start hook at `viewer/app/sessions.js:2106`. In that path the reminder mark does not reach `viewer/app/quiet.js:194`, so its own turn can rearm the check. Receipt reconciliation is outside the assigned boundary.

## Changes

- `viewer/app/helper-recovery.js` keeps the live lead as recovery owner after it passes, reports an ignored recovery, clears that stall when the lead reads or settles, and adds the sub-lead replacement instruction when custody advances.
- `viewer/app/quiet.js` records the recovery reason and owns the three-minute idle check, its conditions and its reminder. `viewer/app/sessions.js` arms it at accepted lead turn ends, including inferred idle ends, and carries the mark on the ordinary delivery path.
- `viewer/app/problem-report.js` includes `recovery` in the reason allowlist.
- Existing quiet and watchdog tests cover the indexed check, holds, inferred and failed turn ends, normal delivery lifecycle, the two ignored notices and a successor's real replacement launch.

## Numbered tests

| Brief # | Tests and file | Result |
|---|---|---|
| 13 | `idle lead reminder uses the indexed pass and respects work, cards, limits and plan status`; `old idle leads and failed turns do not arm the idle check`; `the reminder turn cannot rearm itself but a later user turn can` — `viewer/test/app-quiet.test.js` | Pass for the normal path. Public projection and reconciled receipt gaps above remain untested and unresolved. |
| 14 | `two ignored sub-lead recovery notices transfer the replacement instruction to the lead` — `viewer/test/app-queue-watchdog.test.js`; `a successor sub-lead starts the stopped worker replacement on its checkout` — `viewer/test/app-quiet.test.js`; existing `successor replacement requires matching predecessor provenance and retains checkout` — `viewer/test/app-comparison-launch-integration.test.js` | Pass; these are separate tests for custody, the real launch route, and same-build provenance. |
| 15 | `lead ignoring both recovery notices is reported and reading clears its recovery stall` — `viewer/test/app-queue-watchdog.test.js` | Pass. |

No pre-existing test was removed or weakened.

## Choices

- `helper-recovery.js`: retain the current live lead as recovery owner after it passes, so the lead can still read and settle the record and clear its recovery stall.
- `helper-recovery.js`: include the replacement instruction on a lead's reminder as well as its first notice after a sub-lead passes.
- `quiet.js`: treat an unknown PLAN status as insufficient evidence of unfinished work unless a pinned unfinished progress card exists.
- `quiet.js`: hold the idle check while a live session has an active usage limit, and retain a due check while any cheap hold applies.
- `quiet.js`: encode the current reminder turn in the existing private `_idle_nudged` field rather than adding another exposed session field.
- `app-quiet.test.js`: use an injected-clock in-process Hub with a temporary PLAN and the real quiet index; use the existing `seed` helper for the separate-server replacement test.
- `app-queue-watchdog.test.js` and `app-quiet.test.js`: exercise the two-notice transfer and actual successor replacement as separate cases.
- `app-queue-watchdog.test.js`: use recovery reads to prove the lead's recovery stall clears; settlement clearing is implemented but not separately tested.

## Documentation for T5

- `viewer/AGENTS.md:59` describes the old quiet detector and its system needs card, but omits the idle-lead check and recovery stall.
- `viewer/app/API.md:300` describes the old quiet state and `quiet_card`; it omits the new idle-lead state and recovery stall.
- `protocol/app/lead.md:2024` points to recovery procedure but omits the added instruction when a sub-lead ignored recovery; `protocol/app/cards.md` also omits that instruction and the lead recovery stall.
- The idle reminder is absent from the user guide and protocol. The existing retired-card descriptions listed in the T2a and T2c reports still require the T5 updates; this task does not alter them.

## Validation

The picker-selected viewer run was performed before the final private-state representation fix; the final focused suites were rerun after that fix. The picker also selected browser and machine tests outside this task's area. No full run was performed. All tests used isolated fixtures.

### Part 8: `npm --prefix viewer test -- test/app-queue-watchdog.test.js test/app-quiet.test.js`

```text
exit 0
ok 92 - ordinary accepted delivery clears the helper stall
  ---
  duration_ms: 71.733393
  type: 'test'
  ...
# stall {"thread":"61b18e2f3f08","at":"2026-12-26T10:33:05.202Z","session":"wc-61b18e2f3f08-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"61b18e2f3f08","at":"2026-12-26T10:33:05.202Z","session":"wc-61b18e2f3f08-worker","reason":"queue","step":1,"outcome":"told"}
# Subtest: a report after an accepted result opens a clean new stall
ok 93 - a report after an accepted result opens a clean new stall
  ---
  duration_ms: 66.765499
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
ok 94 - accepted result is followed by a new watchdog stall and a fresh five-minute stop window
  ---
  duration_ms: 38.483905
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:50:00.000Z","session":"wc-stall-worker","reason":"progress","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:50:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:51:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"cleared","cause":"progress"}
# Subtest: an open turn with an empty queue reports at thirty minutes and clears on progress
ok 95 - an open turn with an empty queue reports at thirty minutes and clears on progress
  ---
  duration_ms: 19.130569
  type: 'test'
  ...
# Subtest: unknown progress and legitimate waits do not report a hung turn
ok 96 - unknown progress and legitimate waits do not report a hung turn
  ---
  duration_ms: 73.410409
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"progress","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"2026-12-26T10:33:05.359Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"cleared","cause":"progress"}
# Subtest: the roster sweep clears a progress stall only for the matching launch
ok 97 - the roster sweep clears a progress stall only for the matching launch
  ---
  duration_ms: 28.00345
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# Subtest: confirmed helper exit in the roster sweep clears its stall
ok 98 - confirmed helper exit in the roster sweep clears its stall
  ---
  duration_ms: 16.710138
  type: 'test'
  ...
# Subtest: a reviewer report through the machine event clears the reporter stall
ok 99 - a reviewer report through the machine event clears the reporter stall
  ---
  duration_ms: 84.765229
  type: 'test'
  ...
# Subtest: a stale reviewer report does not clear the current launch stall
ok 100 - a stale reviewer report does not clear the current launch stall
  ---
  duration_ms: 81.931416
  type: 'test'
  ...
1..100
# tests 103
# suites 0
# pass 103
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 15850.459661
```

### Part 11: `npm --prefix viewer test -- test/app-quiet.test.js`

```text
exit 0
ok 77 - ordinary accepted delivery clears the helper stall
  ---
  duration_ms: 80.188828
  type: 'test'
  ...
# stall {"thread":"6370a219cf21","at":"2026-12-26T10:35:31.333Z","session":"wc-6370a219cf21-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"6370a219cf21","at":"2026-12-26T10:35:31.333Z","session":"wc-6370a219cf21-worker","reason":"queue","step":1,"outcome":"told"}
# Subtest: a report after an accepted result opens a clean new stall
ok 78 - a report after an accepted result opens a clean new stall
  ---
  duration_ms: 63.350315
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
ok 79 - accepted result is followed by a new watchdog stall and a fresh five-minute stop window
  ---
  duration_ms: 40.815451
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:50:00.000Z","session":"wc-stall-worker","reason":"progress","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:50:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:51:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"cleared","cause":"progress"}
# Subtest: an open turn with an empty queue reports at thirty minutes and clears on progress
ok 80 - an open turn with an empty queue reports at thirty minutes and clears on progress
  ---
  duration_ms: 17.970213
  type: 'test'
  ...
# Subtest: unknown progress and legitimate waits do not report a hung turn
ok 81 - unknown progress and legitimate waits do not report a hung turn
  ---
  duration_ms: 77.132037
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"progress","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"2026-12-26T10:35:31.484Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"cleared","cause":"progress"}
# Subtest: the roster sweep clears a progress stall only for the matching launch
ok 82 - the roster sweep clears a progress stall only for the matching launch
  ---
  duration_ms: 15.798659
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# Subtest: confirmed helper exit in the roster sweep clears its stall
ok 83 - confirmed helper exit in the roster sweep clears its stall
  ---
  duration_ms: 15.739666
  type: 'test'
  ...
# Subtest: a reviewer report through the machine event clears the reporter stall
ok 84 - a reviewer report through the machine event clears the reporter stall
  ---
  duration_ms: 79.269645
  type: 'test'
  ...
# Subtest: a stale reviewer report does not clear the current launch stall
ok 85 - a stale reviewer report does not clear the current launch stall
  ---
  duration_ms: 80.754753
  type: 'test'
  ...
1..85
# tests 85
# suites 0
# pass 85
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 15507.606666
```

### Lifecycle: `npm --prefix viewer test -- test/app-quiet.test.js`

```text
exit 0
ok 78 - ordinary accepted delivery clears the helper stall
  ---
  duration_ms: 54.49203
  type: 'test'
  ...
# stall {"thread":"51702221af09","at":"2026-12-26T10:36:26.128Z","session":"wc-51702221af09-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"51702221af09","at":"2026-12-26T10:36:26.129Z","session":"wc-51702221af09-worker","reason":"queue","step":1,"outcome":"told"}
# Subtest: a report after an accepted result opens a clean new stall
ok 79 - a report after an accepted result opens a clean new stall
  ---
  duration_ms: 50.811705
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
ok 80 - accepted result is followed by a new watchdog stall and a fresh five-minute stop window
  ---
  duration_ms: 25.537339
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:50:00.000Z","session":"wc-stall-worker","reason":"progress","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:50:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:51:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"cleared","cause":"progress"}
# Subtest: an open turn with an empty queue reports at thirty minutes and clears on progress
ok 81 - an open turn with an empty queue reports at thirty minutes and clears on progress
  ---
  duration_ms: 17.250062
  type: 'test'
  ...
# Subtest: unknown progress and legitimate waits do not report a hung turn
ok 82 - unknown progress and legitimate waits do not report a hung turn
  ---
  duration_ms: 50.399304
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"progress","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"2026-12-26T10:36:26.236Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"cleared","cause":"progress"}
# Subtest: the roster sweep clears a progress stall only for the matching launch
ok 83 - the roster sweep clears a progress stall only for the matching launch
  ---
  duration_ms: 15.650484
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# Subtest: confirmed helper exit in the roster sweep clears its stall
ok 84 - confirmed helper exit in the roster sweep clears its stall
  ---
  duration_ms: 10.858598
  type: 'test'
  ...
# Subtest: a reviewer report through the machine event clears the reporter stall
ok 85 - a reviewer report through the machine event clears the reporter stall
  ---
  duration_ms: 57.542109
  type: 'test'
  ...
# Subtest: a stale reviewer report does not clear the current launch stall
ok 86 - a stale reviewer report does not clear the current launch stall
  ---
  duration_ms: 58.000617
  type: 'test'
  ...
1..86
# tests 86
# suites 0
# pass 86
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 13877.266634
```

### Additional coverage: `npm --prefix viewer test -- test/app-quiet.test.js test/app-queue-watchdog.test.js`

```text
exit 0
ok 97 - ordinary accepted delivery clears the helper stall
  ---
  duration_ms: 51.653737
  type: 'test'
  ...
# stall {"thread":"92215cec170e","at":"2026-12-26T10:37:25.936Z","session":"wc-92215cec170e-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"92215cec170e","at":"2026-12-26T10:37:25.936Z","session":"wc-92215cec170e-worker","reason":"queue","step":1,"outcome":"told"}
# Subtest: a report after an accepted result opens a clean new stall
ok 98 - a report after an accepted result opens a clean new stall
  ---
  duration_ms: 43.410415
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
ok 99 - accepted result is followed by a new watchdog stall and a fresh five-minute stop window
  ---
  duration_ms: 26.023401
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:50:00.000Z","session":"wc-stall-worker","reason":"progress","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:50:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:51:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"cleared","cause":"progress"}
# Subtest: an open turn with an empty queue reports at thirty minutes and clears on progress
ok 100 - an open turn with an empty queue reports at thirty minutes and clears on progress
  ---
  duration_ms: 11.508112
  type: 'test'
  ...
# Subtest: unknown progress and legitimate waits do not report a hung turn
ok 101 - unknown progress and legitimate waits do not report a hung turn
  ---
  duration_ms: 63.004519
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"progress","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"2026-12-26T10:37:26.048Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"cleared","cause":"progress"}
# Subtest: the roster sweep clears a progress stall only for the matching launch
ok 102 - the roster sweep clears a progress stall only for the matching launch
  ---
  duration_ms: 12.700438
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# Subtest: confirmed helper exit in the roster sweep clears its stall
ok 103 - confirmed helper exit in the roster sweep clears its stall
  ---
  duration_ms: 12.413047
  type: 'test'
  ...
# Subtest: a reviewer report through the machine event clears the reporter stall
ok 104 - a reviewer report through the machine event clears the reporter stall
  ---
  duration_ms: 53.567987
  type: 'test'
  ...
# Subtest: a stale reviewer report does not clear the current launch stall
ok 105 - a stale reviewer report does not clear the current launch stall
  ---
  duration_ms: 50.758221
  type: 'test'
  ...
1..105
# tests 108
# suites 0
# pass 108
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 13782.901619
```

### Picker: `node test-support/pick-tests.js --base 7b19fb0ff8aec54e97700de98768cb69f6e47142`

```text
exit 0
node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node -- viewer/test/app-activity.test.js viewer/test/app-agy-balancer.test.js viewer/test/app-agy-succession.test.js viewer/test/app-archive-confirmed-gaps.test.js viewer/test/app-balancer.test.js viewer/test/app-codex-missed-turn-end.test.js viewer/test/app-codex-stop.test.js viewer/test/app-compaction.test.js viewer/test/app-comparison-fallback.test.js viewer/test/app-comparison-launch-integration.test.js viewer/test/app-comparison-launch.test.js viewer/test/app-comparison-publication-integration.test.js viewer/test/app-comparison-verifier-delivery.test.js viewer/test/app-comparison-workflow-integration.test.js viewer/test/app-durable-delivery-admission.test.js viewer/test/app-durable-lead-delivery.test.js viewer/test/app-ended.test.js viewer/test/app-follow-through-http.test.js viewer/test/app-follow-through-publication.test.js viewer/test/app-follow-through-quota.test.js viewer/test/app-follow-through-restart.test.js viewer/test/app-follow-through.test.js viewer/test/app-follow-up-recovery.test.js viewer/test/app-handoff-restart.test.js viewer/test/app-handoff.test.js viewer/test/app-hub-delivery.test.js viewer/test/app-hub-planning-typing.test.js viewer/test/app-hub-runtime.test.js viewer/test/app-hub.test.js viewer/test/app-idle-backstop.test.js viewer/test/app-internal-agents.test.js viewer/test/app-kimi-hub.test.js viewer/test/app-lead-messages.test.js viewer/test/app-lead-receipt-limits.test.js viewer/test/app-lead-succession-init.test.js viewer/test/app-lead-succession-routing.test.js viewer/test/app-lead-succession.test.js viewer/test/app-live-restart.test.js viewer/test/app-message-start-core.test.js viewer/test/app-message-start-recovery.test.js viewer/test/app-message-start.test.js viewer/test/app-native-history.test.js viewer/test/app-native-pilot.test.js viewer/test/app-native-special.test.js viewer/test/app-openrouter-hub.test.js viewer/test/app-planning-remote-single.test.js viewer/test/app-planning-split.test.js viewer/test/app-polling-index.test.js viewer/test/app-post-verify.test.js viewer/test/app-project-delegation.test.js viewer/test/app-project-follow-delivery.test.js viewer/test/app-project-follow-recovery.test.js viewer/test/app-project-lead-helpers.test.js viewer/test/app-project-lead-parity.test.js viewer/test/app-project-schedule-delivery.test.js viewer/test/app-project-schedule-e2e.test.js viewer/test/app-project-tools-card.test.js viewer/test/app-queue-watchdog.test.js viewer/test/app-quiet.test.js viewer/test/app-remove-project.test.js viewer/test/app-repo-law.test.js viewer/test/app-report-retry.test.js viewer/test/app-restart-queue.test.js viewer/test/app-restart-routing.test.js viewer/test/app-round-start.test.js viewer/test/app-rounds.test.js viewer/test/app-scan-hot-paths.test.js viewer/test/app-session-history.test.js viewer/test/app-shared-tools-setting.test.js viewer/test/app-succession-policy.test.js viewer/test/app-switch.test.js viewer/test/app-verification-options.test.js viewer/test/assistant.test.js viewer/test/branch-name.test.js viewer/test/char-hub-dispatch.test.js viewer/test/multi-repo-projects.test.js viewer/test/problem-report.test.js viewer/test/project-lead-handoffs.test.js viewer/test/project-lead.test.js viewer/test/report-default.test.js
node test-support/supervised-run.js --timeout-ms 3600000 --label viewer-browser -- node test-support/cached-run.js --suite viewer-browser -- viewer/test/app-assistant-popup.spec.js viewer/test/app-message-start.spec.js viewer/test/app-project-lead.spec.js viewer/test/app-send-now.spec.js
node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine -- machine/test/lead-input.test.js machine/test/name-guard.test.js machine/test/session-compaction.test.js machine/test/switch-http.test.js
```

### Picker-selected viewer-node command (the first command printed by the picker)

```text
exit 0
  PASS viewer/test/report-default.test.js (0.2s) [1/79]
  PASS viewer/test/app-kimi-hub.test.js (0.2s) [2/79]
  PASS viewer/test/app-activity.test.js (0.3s) [3/79]
  PASS viewer/test/app-rounds.test.js (0.2s) [4/79]
  PASS viewer/test/app-queue-watchdog.test.js (0.5s) [5/79]
  PASS viewer/test/app-comparison-verifier-delivery.test.js (0.3s) [6/79]
  PASS viewer/test/app-quiet.test.js (20.4s) [7/79]
  PASS viewer/test/app-codex-missed-turn-end.test.js (49.1s) [8/79]
  PASS viewer/test/app-hub-planning-typing.test.js (61.6s) [9/79]
  PASS viewer/test/app-comparison-publication-integration.test.js (42.1s) [10/79]
  PASS viewer/test/app-round-start.test.js (11.3s) [11/79]
  PASS viewer/test/app-project-schedule-e2e.test.js (25.7s) [12/79]
  PASS viewer/test/app-native-pilot.test.js (38.4s) [13/79]
  PASS viewer/test/app-comparison-launch-integration.test.js (18.0s) [14/79]
  PASS viewer/test/project-lead.test.js (95.1s) [15/79]
  PASS viewer/test/app-native-history.test.js (15.3s) [16/79]
  PASS viewer/test/app-follow-through-restart.test.js (16.5s) [17/79]
  PASS viewer/test/app-planning-remote-single.test.js (108.7s) [18/79]
  PASS viewer/test/app-hub-delivery.test.js (17.8s) [19/79]
  PASS viewer/test/app-agy-succession.test.js (15.1s) [20/79]
  PASS viewer/test/app-native-special.test.js (16.4s) [21/79]
  PASS viewer/test/app-follow-through-http.test.js (15.3s) [22/79]
  PASS viewer/test/app-durable-lead-delivery.test.js (10.9s) [23/79]
  PASS viewer/test/app-hub.test.js (15.1s) [24/79]
  PASS viewer/test/branch-name.test.js (15.3s) [25/79]
  PASS viewer/test/assistant.test.js (8.3s) [26/79]
  PASS viewer/test/app-follow-up-recovery.test.js (8.6s) [27/79]
  PASS viewer/test/app-polling-index.test.js (8.8s) [28/79]
  PASS viewer/test/app-project-delegation.test.js (7.2s) [29/79]
  PASS viewer/test/app-balancer.test.js (7.5s) [30/79]
  PASS viewer/test/app-project-lead-parity.test.js (5.9s) [31/79]
  PASS viewer/test/app-planning-split.test.js (6.2s) [32/79]
  PASS viewer/test/app-lead-succession.test.js (6.6s) [33/79]
  PASS viewer/test/app-switch.test.js (6.0s) [34/79]
  PASS viewer/test/app-handoff.test.js (5.4s) [35/79]
  PASS viewer/test/app-agy-balancer.test.js (5.6s) [36/79]
  PASS viewer/test/app-project-tools-card.test.js (5.5s) [37/79]
  PASS viewer/test/problem-report.test.js (6.0s) [38/79]
  PASS viewer/test/app-ended.test.js (5.4s) [39/79]
  PASS viewer/test/app-project-follow-recovery.test.js (6.1s) [40/79]
  PASS viewer/test/char-hub-dispatch.test.js (4.8s) [41/79]
  PASS viewer/test/app-follow-through-publication.test.js (5.3s) [42/79]
  PASS viewer/test/app-live-restart.test.js (6.8s) [43/79]
  PASS viewer/test/app-comparison-fallback.test.js (4.8s) [44/79]
  PASS viewer/test/app-comparison-launch.test.js (4.6s) [45/79]
  PASS viewer/test/app-project-schedule-delivery.test.js (3.9s) [46/79]
  PASS viewer/test/app-idle-backstop.test.js (4.2s) [47/79]
  PASS viewer/test/app-report-retry.test.js (3.5s) [48/79]
  PASS viewer/test/app-hub-runtime.test.js (3.0s) [49/79]
  PASS viewer/test/app-durable-delivery-admission.test.js (3.2s) [50/79]
  PASS viewer/test/app-handoff-restart.test.js (2.3s) [51/79]
  PASS viewer/test/app-remove-project.test.js (2.4s) [52/79]
  PASS viewer/test/app-scan-hot-paths.test.js (3.0s) [53/79]
  PASS viewer/test/app-lead-succession-init.test.js (2.3s) [54/79]
  PASS viewer/test/multi-repo-projects.test.js (2.4s) [55/79]
  PASS viewer/test/app-verification-options.test.js (2.1s) [56/79]
  PASS viewer/test/app-lead-messages.test.js (1.9s) [57/79]
  PASS viewer/test/app-follow-through.test.js (2.1s) [58/79]
  PASS viewer/test/app-post-verify.test.js (1.9s) [59/79]
  PASS viewer/test/app-project-lead-helpers.test.js (2.0s) [60/79]
  PASS viewer/test/app-shared-tools-setting.test.js (1.7s) [61/79]
  PASS viewer/test/app-compaction.test.js (1.5s) [62/79]
  PASS viewer/test/app-comparison-workflow-integration.test.js (1.8s) [63/79]
  PASS viewer/test/app-archive-confirmed-gaps.test.js (2.3s) [64/79]
  PASS viewer/test/app-restart-queue.test.js (1.9s) [65/79]
  PASS viewer/test/app-lead-succession-routing.test.js (1.0s) [66/79]
  PASS viewer/test/app-repo-law.test.js (1.6s) [67/79]
  PASS viewer/test/app-internal-agents.test.js (1.6s) [68/79]
  PASS viewer/test/app-restart-routing.test.js (1.4s) [69/79]
  PASS viewer/test/app-project-follow-delivery.test.js (1.6s) [70/79]
  PASS viewer/test/project-lead-handoffs.test.js (0.8s) [71/79]
  PASS viewer/test/app-succession-policy.test.js (1.0s) [72/79]
  PASS viewer/test/app-message-start.test.js (0.8s) [73/79]
  PASS viewer/test/app-codex-stop.test.js (1.2s) [74/79]
  PASS viewer/test/app-message-start-recovery.test.js (1.6s) [75/79]
  PASS viewer/test/app-session-history.test.js (0.5s) [76/79]
  PASS viewer/test/app-openrouter-hub.test.js (0.4s) [77/79]
  PASS viewer/test/app-follow-through-quota.test.js (0.7s) [78/79]
  PASS viewer/test/app-lead-receipt-limits.test.js (0.6s) [79/79]
[cache] viewer-node: 79 passed, 0 failed, 1 cached
```

### After private-state fix: `npm --prefix viewer test -- test/app-quiet.test.js test/app-queue-watchdog.test.js`

```text
exit 0
ok 97 - ordinary accepted delivery clears the helper stall
  ---
  duration_ms: 76.804776
  type: 'test'
  ...
# stall {"thread":"d2d9598b0cda","at":"2026-12-26T10:42:01.393Z","session":"wc-d2d9598b0cda-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"d2d9598b0cda","at":"2026-12-26T10:42:01.393Z","session":"wc-d2d9598b0cda-worker","reason":"queue","step":1,"outcome":"told"}
# Subtest: a report after an accepted result opens a clean new stall
ok 98 - a report after an accepted result opens a clean new stall
  ---
  duration_ms: 68.881068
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
ok 99 - accepted result is followed by a new watchdog stall and a fresh five-minute stop window
  ---
  duration_ms: 36.014085
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:50:00.000Z","session":"wc-stall-worker","reason":"progress","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:50:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:51:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"cleared","cause":"progress"}
# Subtest: an open turn with an empty queue reports at thirty minutes and clears on progress
ok 100 - an open turn with an empty queue reports at thirty minutes and clears on progress
  ---
  duration_ms: 15.795438
  type: 'test'
  ...
# Subtest: unknown progress and legitimate waits do not report a hung turn
ok 101 - unknown progress and legitimate waits do not report a hung turn
  ---
  duration_ms: 71.313941
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"progress","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"2026-12-26T10:42:01.531Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"cleared","cause":"progress"}
# Subtest: the roster sweep clears a progress stall only for the matching launch
ok 102 - the roster sweep clears a progress stall only for the matching launch
  ---
  duration_ms: 16.93925
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# Subtest: confirmed helper exit in the roster sweep clears its stall
ok 103 - confirmed helper exit in the roster sweep clears its stall
  ---
  duration_ms: 16.832896
  type: 'test'
  ...
# Subtest: a reviewer report through the machine event clears the reporter stall
ok 104 - a reviewer report through the machine event clears the reporter stall
  ---
  duration_ms: 68.392482
  type: 'test'
  ...
# Subtest: a stale reviewer report does not clear the current launch stall
ok 105 - a stale reviewer report does not clear the current launch stall
  ---
  duration_ms: 67.818842
  type: 'test'
  ...
1..105
# tests 108
# suites 0
# pass 108
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 17467.537821
```

### Required quiet command: `npm --prefix viewer test -- test/app-quiet.test.js`

```text
exit 0
ok 79 - ordinary accepted delivery clears the helper stall
  ---
  duration_ms: 217.065002
  type: 'test'
  ...
# stall {"thread":"26108dbebc42","at":"2026-12-26T10:43:17.267Z","session":"wc-26108dbebc42-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"26108dbebc42","at":"2026-12-26T10:43:17.267Z","session":"wc-26108dbebc42-worker","reason":"queue","step":1,"outcome":"told"}
# Subtest: a report after an accepted result opens a clean new stall
ok 80 - a report after an accepted result opens a clean new stall
  ---
  duration_ms: 186.784326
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
ok 81 - accepted result is followed by a new watchdog stall and a fresh five-minute stop window
  ---
  duration_ms: 59.365007
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:50:00.000Z","session":"wc-stall-worker","reason":"progress","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:50:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:51:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"cleared","cause":"progress"}
# Subtest: an open turn with an empty queue reports at thirty minutes and clears on progress
ok 82 - an open turn with an empty queue reports at thirty minutes and clears on progress
  ---
  duration_ms: 25.942149
  type: 'test'
  ...
# Subtest: unknown progress and legitimate waits do not report a hung turn
ok 83 - unknown progress and legitimate waits do not report a hung turn
  ---
  duration_ms: 118.019772
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"progress","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"2026-12-26T10:43:17.499Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"cleared","cause":"progress"}
# Subtest: the roster sweep clears a progress stall only for the matching launch
ok 84 - the roster sweep clears a progress stall only for the matching launch
  ---
  duration_ms: 32.402893
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# Subtest: confirmed helper exit in the roster sweep clears its stall
ok 85 - confirmed helper exit in the roster sweep clears its stall
  ---
  duration_ms: 30.633561
  type: 'test'
  ...
# Subtest: a reviewer report through the machine event clears the reporter stall
ok 86 - a reviewer report through the machine event clears the reporter stall
  ---
  duration_ms: 151.180177
  type: 'test'
  ...
# Subtest: a stale reviewer report does not clear the current launch stall
ok 87 - a stale reviewer report does not clear the current launch stall
  ---
  duration_ms: 149.213888
  type: 'test'
  ...
1..87
# tests 87
# suites 0
# pass 87
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 18071.553833
```

### Helper-recovery file: `npm --prefix viewer test -- test/app-queue-watchdog.test.js`

```text
exit 0
  ...
# Subtest: private notice reminder and terminal refusal transfer custody once without a warning
ok 11 - private notice reminder and terminal refusal transfer custody once without a warning
  ---
  duration_ms: 2.381806
  type: 'test'
  ...
# Subtest: lead ignoring both recovery notices is reported and reading clears its recovery stall
ok 12 - lead ignoring both recovery notices is reported and reading clears its recovery stall
  ---
  duration_ms: 1.05425
  type: 'test'
  ...
# Subtest: two ignored sub-lead recovery notices transfer the replacement instruction to the lead
ok 13 - two ignored sub-lead recovery notices transfer the replacement instruction to the lead
  ---
  duration_ms: 0.594459
  type: 'test'
  ...
# Subtest: acceptance survives an owner exit without settling the helper item
ok 14 - acceptance survives an owner exit without settling the helper item
  ---
  duration_ms: 0.476363
  type: 'test'
  ...
# Subtest: departed owner notice reconciles the original exact receipt before advancing on restart
    # Subtest: accepted
    ok 1 - accepted
      ---
      duration_ms: 27.237923
      type: 'test'
      ...
    # Subtest: no_effect
    ok 2 - no_effect
      ---
      duration_ms: 18.3998
      type: 'test'
      ...
    # Subtest: pending
    ok 3 - pending
      ---
      duration_ms: 15.762284
      type: 'test'
      ...
    1..3
ok 15 - departed owner notice reconciles the original exact receipt before advancing on restart
  ---
  duration_ms: 62.910423
  type: 'test'
  ...
# Subtest: priority insertion keeps the stall and its original clock
ok 16 - priority insertion keeps the stall and its original clock
  ---
  duration_ms: 18.252598
  type: 'test'
  ...
# stall {"thread":"da01c9072da4","at":"2026-12-26T10:43:31.103Z","session":"wc-da01c9072da4-lead","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"da01c9072da4","at":"2026-12-26T10:43:31.114Z","session":"wc-da01c9072da4-lead","reason":"queue","step":0,"outcome":"cleared","cause":"queue"}
# Subtest: only the message that stalled clears a lead stall when it is taken back
ok 17 - only the message that stalled clears a lead stall when it is taken back
  ---
  duration_ms: 33.850068
  type: 'test'
  ...
# stall {"thread":"7af5a6f1de40","at":"2026-12-26T10:43:31.131Z","session":"wc-7af5a6f1de40-worker","reason":"queue","step":1,"outcome":"cleared","cause":"queue"}
# Subtest: dropping an obsolete queue head clears its stall
ok 18 - dropping an obsolete queue head clears its stall
  ---
  duration_ms: 15.632796
  type: 'test'
  ...
1..18
# tests 21
# suites 0
# pass 21
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 618.022085
```

