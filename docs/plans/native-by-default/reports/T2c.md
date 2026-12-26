# T2c — partial: clear recovered stalls and report hung turns

## Status and remaining blocker

The work is **blocked**, not ready to merge as a complete T2c. Ordinary and planning result cards cannot safely clear a stall yet: `machine/service.js:8830,8861-8862` relays and spools only the session and thread, without the originating instance and pane generation; `viewer/app/routes.js:1121-1132` forwards no such identity. An old launch's delayed card is therefore indistinguishable from the current launch's card. Result-card clearing was removed from `viewer/app/cards.js` pending a machine-side exact-launch contract, which is outside this worker's ownership. The two temporary tests for unconditional card clearing were removed along with that unsafe behavior. Existing tests were not removed or weakened.

Likewise, `machine/service.js:7205-7210` omits instance identity from some spooled completion events, and `machine/lib/managed-turns.js:63-75` emits completion without it. `viewer/app/sessions.js:4116` requires the exact instance and pane to clear, so these genuine but unstamped completions do not clear. Retaining their stalls is not the complete requested behavior: a helper that recovered and is subsequently inactive can still be stopped. The lead was notified of both ownership gaps. Every case in test 20 is not yet covered through real intake; notably an ordinary non-watched delivery, result-card identity, and no additional notice after every individual event remain to be tested.

## Changes

- `viewer/app/sessions.js` clears on an exact watched start, queue movement and accepted delivery, exact real completion, exact recovered report and confirmed helper exit. Stale launches, inferred idle ends, failures and limits do not clear through completion. Queue priority insertion and reordering also clear.
- `viewer/app/quiet.js` reports an open turn after 30 minutes without known progress using exact roster evidence, with the named waits and holds excluded. It admits planning helpers to the existing exact retirement path.
- `viewer/app/planning.js` saves and sends a private starter notice when a stalled planning assignment retires without a result, including after a pending retirement.
- Existing quiet, queue-watchdog and idle-backstop tests cover the new paths. T2a already supplied the roster-based progress clear and its audit log.

## Cause

The event owners did not inform the ladder when work advanced, and the quiet pass did not detect a hung open turn. The ladder also excluded planning assignments even though their managed stop has its own exact retirement. The commits put each decision at its existing event, retirement, or ladder owner; the missing machine identity prevents completing the card and unstamped completion cases within this boundary.

## Numbered tests

| # | File and test | Coverage and limitation |
|---|---|---|
| 20 | `viewer/test/app-queue-watchdog.test.js` — `T15: watchdog auto-resolves on head delivery/removal, never sets needs_open, at most one per target`; `priority insertion clears the stall when the queue head changes` | Real watched delivery, later start proof and wrong-launch proof; priority queue insertion. Ordinary delivery and every other-launch variant remain untested. |
| 20 | `viewer/test/app-quiet.test.js` — `a real completed turn clears a stall but stale launch and failed turns do not`; `a reviewer report through the machine event clears the reporter stall`; `a stale reviewer report does not clear the current launch stall` | Real machine-event completion and report; old or missing instance and failed turn do not clear. Unstamped genuine completions remain blocked. |
| 20 | `viewer/test/app-quiet.test.js` — `the roster sweep clears a progress stall only for the matching launch`; `confirmed helper exit in the roster sweep clears its stall` | Actual roster sweep with wrong and current launch; no stop or extra stuck notice. |
| 20 | `viewer/test/app-idle-backstop.test.js` — `an idle backstop does not clear a stall as a completed turn` | Inferred idle end does not count as a real completed turn. |
| 20 | **Missing** | Real result-card clear and wrong-launch case require the missing relay identity; no passing test claims those cases. |
| 21 | `viewer/test/app-quiet.test.js` — `a stalled planning helper retires its exact attempt and tells its starter`; existing `viewer/test/app-planning-split.test.js` | Exact retirement, once, and starter notice on immediate confirmation. Planning's existing suite also exercises actual retirement admission. Pending-notice delivery is not separately tested. |
| 7 | `viewer/test/app-quiet.test.js` — `an open turn with an empty queue reports at thirty minutes and clears on progress`; `unknown progress and legitimate waits do not report a hung turn` | 29:59 and 30:00, later progress, missing evidence, permission, child and user waits, limit, compaction and switch. |

## Choices

- `sessions.js`: require nonempty exact instance and matching pane generation for completion and recovered-report clears; unknown identity cannot prove a current launch.
- `sessions.js`: an idle-backstop inferred end does not count as a completed turn.
- `sessions.js`: changing the first queue entry by priority insertion or reorder counts as the head moving.
- `planning.js`: save a pending starter notice until exact retirement is confirmed; an existing planning result suppresses it.
- `quiet.js`: use the existing 30-minute reminder interval for the progress threshold and the injected hub clock.

## Documentation for T5

- `viewer/AGENTS.md:59` describes only quiet-turn detection and needs the progress detector and ladder. `viewer/app/API.md:300` omits the new open-turn progress rule and planning-stop notice.
- The `Source:` line references for `viewer/app/sessions.js` and `viewer/app/quiet.js` in `docs/guide/threads.md:78,124,140,148,160,309`, `docs/guide/projects-and-tools.md:61`, `docs/guide/agents-and-models.md:64`, `docs/guide/asides-diagrams-mockups.md:67`, and `docs/guide/assistant-and-project-lead.md:55,129,169` require remapping. T2a's report lists the other pre-existing T5 documentation changes.

## Validation

All suites used isolated fixtures. No full run or installation was performed. The picker selected a broad viewer, browser, and machine dependency set; the additional viewer commands below cover the selected files in this task's area. Browser and machine suites were not run because this task changes no browser or machine code. The initial focused roster test failed once because its synthetic `told_at` remained in 1970 and caused a legitimate reminder; after the fixture set the injected time consistently, it passed. The first queue-fence test also failed once because the acknowledged chain had already been removed; retaining a fixture copy fixed the setup. Both gates passed on the next run.

### Required final suite

`npm --prefix viewer test -- test/app-quiet.test.js test/app-queue-watchdog.test.js test/app-idle-backstop.test.js test/app-ended.test.js`

```text
exit 0
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"limit","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"limit","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"limit","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"limit","step":2,"outcome":"stopped"}
# Subtest: stall wait override still needs fresh evidence and an idle lease
ok 112 - stall wait override still needs fresh evidence and an idle lease
  ---
  duration_ms: 11.349179
  type: 'test'
  ...
# Subtest: a real completed turn clears a stall but stale launch and failed turns do not
ok 113 - a real completed turn clears a stall but stale launch and failed turns do not
  ---
  duration_ms: 56.988888
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:25:00.000Z","session":"wc-stall-worker","reason":"queue","step":2,"outcome":"stopped"}
# stall {"thread":"stall","at":"1970-01-01T00:25:00.000Z","session":"wc-stall-worker","reason":"queue","step":2,"outcome":"cleared","cause":"ended"}
# Subtest: a stalled planning helper retires its exact attempt and tells its starter
ok 114 - a stalled planning helper retires its exact attempt and tells its starter
  ---
  duration_ms: 17.349896
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:50:00.000Z","session":"wc-stall-worker","reason":"progress","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:50:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:51:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"cleared","cause":"progress"}
# Subtest: an open turn with an empty queue reports at thirty minutes and clears on progress
ok 115 - an open turn with an empty queue reports at thirty minutes and clears on progress
  ---
  duration_ms: 10.736116
  type: 'test'
  ...
# Subtest: unknown progress and legitimate waits do not report a hung turn
ok 116 - unknown progress and legitimate waits do not report a hung turn
  ---
  duration_ms: 55.63594
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"progress","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"2026-12-26T09:06:04.418Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"cleared","cause":"progress"}
# Subtest: the roster sweep clears a progress stall only for the matching launch
ok 117 - the roster sweep clears a progress stall only for the matching launch
  ---
  duration_ms: 12.794753
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# Subtest: confirmed helper exit in the roster sweep clears its stall
ok 118 - confirmed helper exit in the roster sweep clears its stall
  ---
  duration_ms: 10.333305
  type: 'test'
  ...
# Subtest: a reviewer report through the machine event clears the reporter stall
ok 119 - a reviewer report through the machine event clears the reporter stall
  ---
  duration_ms: 55.853636
  type: 'test'
  ...
# Subtest: a stale reviewer report does not clear the current launch stall
ok 120 - a stale reviewer report does not clear the current launch stall
  ---
  duration_ms: 54.733294
  type: 'test'
  ...
1..120
# tests 123
# suites 0
# pass 123
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 12959.829375
```

### Picker-selected focused viewer suites

`npm --prefix viewer test -- test/app-message-start-core.test.js test/app-message-start-recovery.test.js test/app-message-start.test.js test/app-hub-delivery.test.js test/app-planning-split.test.js test/app-codex-stop.test.js test/app-native-pilot.test.js test/app-report-retry.test.js test/app-comparison-verifier-delivery.test.js`

```text
exit 0
  duration_ms: 50.326602
  type: 'test'
  ...
# Subtest: 9. a planning quota_pool must name a pool and agree with provider constraints
ok 153 - 9. a planning quota_pool must name a pool and agree with provider constraints
  ---
  duration_ms: 45.552811
  type: 'test'
  ...
# machine: launch hop=machine-start action=start attempt=plan-cob4-before elapsed_ms=1506 outcome=success
# Subtest: 10. real machine admission: a held original planning POST wins (admitted just before retirement) and is reconciled without a stop or new dispatch
ok 154 - 10. real machine admission: a held original planning POST wins (admitted just before retirement) and is reconciled without a stop or new dispatch
  ---
  duration_ms: 1576.899648
  type: 'test'
  ...
# machine: launch hop=machine-start action=start attempt=plan-cob4-during elapsed_ms=1530 outcome=success
# Subtest: 10. real machine admission: a held original planning POST wins (retirement arrives while the start is held) and is reconciled without a stop or new dispatch
ok 155 - 10. real machine admission: a held original planning POST wins (retirement arrives while the start is held) and is reconciled without a stop or new dispatch
  ---
  duration_ms: 1568.348763
  type: 'test'
  ...
# Subtest: report retries a failed read and delivers exactly once
ok 156 - report retries a failed read and delivers exactly once
  ---
  duration_ms: 17.328799
  type: 'test'
  ...
# Subtest: Pi retries an empty transcript until its entry arrives
ok 157 - Pi retries an empty transcript until its entry arrives
  ---
  duration_ms: 1.793561
  type: 'test'
  ...
# Subtest: absent non-Pi transcript reads once and arms quiet; failures exhaust retries
ok 158 - absent non-Pi transcript reads once and arms quiet; failures exhaust retries
  ---
  duration_ms: 1.34357
  type: 'test'
  ...
# Subtest: deadline boundary skips the gap at 749ms and permits it at 750ms
ok 159 - deadline boundary skips the gap at 749ms and permits it at 750ms
  ---
  duration_ms: 1.926796
  type: 'test'
  ...
# Subtest: strict absence falls back locally and failed local reads throw
ok 160 - strict absence falls back locally and failed local reads throw
  ---
  duration_ms: 6.902284
  type: 'test'
  ...
# Subtest: strict request cuts off dribbling response at its wall cap
ok 161 - strict request cuts off dribbling response at its wall cap
  ---
  duration_ms: 130.501351
  type: 'test'
  ...
# Subtest: timeout and dropped response after headers are retried
ok 162 - timeout and dropped response after headers are retried
  ---
  duration_ms: 3023.248115
  type: 'test'
  ...
# Subtest: a thread waiting for its bounded transcript read does not hold another thread’s receipt
ok 163 - a thread waiting for its bounded transcript read does not hold another thread’s receipt
  ---
  duration_ms: 41.311156
  type: 'test'
  ...
1..163
# tests 163
# suites 0
# pass 163
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 36779.019104
```

### Additional picker-selected viewer suites, before the final identity fences

`npm --prefix viewer test -- test/app-activity.test.js test/app-message-start-core.test.js test/app-message-start-recovery.test.js test/app-message-start.test.js test/app-hub-delivery.test.js test/app-report-retry.test.js test/app-planning-approval.test.js test/app-planning-remote-single.test.js test/app-planning-split.test.js test/app-hub-planning-typing.test.js test/app-codex-stop.test.js test/app-native-pilot.test.js test/app-handoff.test.js test/app-live-restart.test.js test/app-questions.test.js test/app-polling-index.test.js`

```text
exit 0
ok 426 - paths and waiting questions follow direct and relayed cards and close on replies
  ---
  duration_ms: 6.344474
  type: 'test'
  ...
# Subtest: agents hides raw activity state
ok 427 - agents hides raw activity state
  ---
  duration_ms: 13.056904
  type: 'test'
  ...
# Subtest: delivery ids identify stored cards and both duplicate paths
ok 428 - delivery ids identify stored cards and both duplicate paths
  ---
  duration_ms: 0.820893
  type: 'test'
  ...
# Subtest: about_thread is a question-only lowercase thread id
ok 429 - about_thread is a question-only lowercase thread id
  ---
  duration_ms: 0.329752
  type: 'test'
  ...
# Subtest: report retries a failed read and delivers exactly once
ok 430 - report retries a failed read and delivers exactly once
  ---
  duration_ms: 18.542222
  type: 'test'
  ...
# Subtest: Pi retries an empty transcript until its entry arrives
ok 431 - Pi retries an empty transcript until its entry arrives
  ---
  duration_ms: 1.990133
  type: 'test'
  ...
# Subtest: absent non-Pi transcript reads once and arms quiet; failures exhaust retries
ok 432 - absent non-Pi transcript reads once and arms quiet; failures exhaust retries
  ---
  duration_ms: 1.630704
  type: 'test'
  ...
# Subtest: deadline boundary skips the gap at 749ms and permits it at 750ms
ok 433 - deadline boundary skips the gap at 749ms and permits it at 750ms
  ---
  duration_ms: 1.592421
  type: 'test'
  ...
# Subtest: strict absence falls back locally and failed local reads throw
ok 434 - strict absence falls back locally and failed local reads throw
  ---
  duration_ms: 6.947289
  type: 'test'
  ...
# Subtest: strict request cuts off dribbling response at its wall cap
ok 435 - strict request cuts off dribbling response at its wall cap
  ---
  duration_ms: 130.497649
  type: 'test'
  ...
# Subtest: timeout and dropped response after headers are retried
ok 436 - timeout and dropped response after headers are retried
  ---
  duration_ms: 3027.865245
  type: 'test'
  ...
# Subtest: a thread waiting for its bounded transcript read does not hold another thread’s receipt
ok 437 - a thread waiting for its bounded transcript read does not hold another thread’s receipt
  ---
  duration_ms: 45.932054
  type: 'test'
  ...
1..437
# tests 437
# suites 0
# pass 437
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 105729.305035
```

### Picker

`node test-support/pick-tests.js --base c7160a26eb85f94449b6bd9f7e2cc0e700880af5`

```text
exit 0
node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node -- viewer/test/app-activity.test.js viewer/test/app-agy-balancer.test.js viewer/test/app-agy-succession.test.js viewer/test/app-archive-confirmed-gaps.test.js viewer/test/app-archive-confirmed.test.js viewer/test/app-balancer.test.js viewer/test/app-check-card.test.js viewer/test/app-codex-missed-turn-end.test.js viewer/test/app-codex-stop.test.js viewer/test/app-command-card.test.js viewer/test/app-compaction.test.js viewer/test/app-comparison-fallback.test.js viewer/test/app-comparison-launch-integration.test.js viewer/test/app-comparison-launch.test.js viewer/test/app-comparison-publication-integration.test.js viewer/test/app-comparison-results.test.js viewer/test/app-comparison-verifier-delivery.test.js viewer/test/app-comparison-workflow-integration.test.js viewer/test/app-done-gate.test.js viewer/test/app-durable-delivery-admission.test.js viewer/test/app-durable-lead-delivery.test.js viewer/test/app-ended.test.js viewer/test/app-follow-through-http.test.js viewer/test/app-follow-through-publication.test.js viewer/test/app-follow-through-quota.test.js viewer/test/app-follow-through-restart.test.js viewer/test/app-follow-through.test.js viewer/test/app-follow-up-recovery.test.js viewer/test/app-gallery.test.js viewer/test/app-handoff-restart.test.js viewer/test/app-handoff.test.js viewer/test/app-hub-delivery.test.js viewer/test/app-hub-planning-typing.test.js viewer/test/app-hub-runtime.test.js viewer/test/app-hub.test.js viewer/test/app-idle-backstop.test.js viewer/test/app-internal-agents.test.js viewer/test/app-kimi-hub.test.js viewer/test/app-lead-messages.test.js viewer/test/app-lead-receipt-limits.test.js viewer/test/app-lead-succession-init.test.js viewer/test/app-lead-succession-routing.test.js viewer/test/app-lead-succession.test.js viewer/test/app-live-restart.test.js viewer/test/app-merged.test.js viewer/test/app-message-start-core.test.js viewer/test/app-message-start-recovery.test.js viewer/test/app-message-start.test.js viewer/test/app-mockup-cards.test.js viewer/test/app-native-history.test.js viewer/test/app-native-pilot.test.js viewer/test/app-native-special.test.js viewer/test/app-openrouter-hub.test.js viewer/test/app-planning-approval.test.js viewer/test/app-planning-remote-single.test.js viewer/test/app-planning-split.test.js viewer/test/app-polling-index.test.js viewer/test/app-post-verify.test.js viewer/test/app-project-delegation.test.js viewer/test/app-project-follow-delivery.test.js viewer/test/app-project-follow-recovery.test.js viewer/test/app-project-lead-helpers.test.js viewer/test/app-project-lead-parity.test.js viewer/test/app-project-schedule-delivery.test.js viewer/test/app-project-schedule-e2e.test.js viewer/test/app-project-tools-card.test.js viewer/test/app-questions.test.js viewer/test/app-queue-watchdog.test.js viewer/test/app-quiet.test.js viewer/test/app-remove-project.test.js viewer/test/app-repo-law.test.js viewer/test/app-report-retry.test.js viewer/test/app-restart-queue.test.js viewer/test/app-restart-routing.test.js viewer/test/app-round-start.test.js viewer/test/app-rounds.test.js viewer/test/app-scan-hot-paths.test.js viewer/test/app-session-history.test.js viewer/test/app-shared-tools-setting.test.js viewer/test/app-slug.test.js viewer/test/app-status.test.js viewer/test/app-succession-policy.test.js viewer/test/app-switch.test.js viewer/test/app-verification-options.test.js viewer/test/assistant.test.js viewer/test/branch-name.test.js viewer/test/char-hub-dispatch.test.js viewer/test/multi-repo-projects.test.js viewer/test/project-lead-handoffs.test.js viewer/test/project-lead.test.js viewer/test/report-default.test.js
node test-support/supervised-run.js --timeout-ms 3600000 --label viewer-browser -- node test-support/cached-run.js --suite viewer-browser -- viewer/test/app-assistant-popup.spec.js viewer/test/app-message-start.spec.js viewer/test/app-project-lead.spec.js viewer/test/app-send-now.spec.js
node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine -- machine/test/lead-input.test.js machine/test/name-guard.test.js machine/test/service.test.js machine/test/session-compaction.test.js machine/test/switch-http.test.js
```

### Mutation checks

Each check temporarily removed or changed the named behavior, ran its focused test, and restored the code.

```text
exit 1 | mutation-queue.log | not ok 1 - T15: watchdog auto-resolves on head delivery/removal, never sets needs_open, at most one per target
exit 1 | mutation-watch.log | not ok 1 - T15: watchdog auto-resolves on head delivery/removal, never sets needs_open, at most one per target
exit 1 | mutation-fence.log | not ok 1 - T15: watchdog auto-resolves on head delivery/removal, never sets needs_open, at most one per target
exit 1 | mutation-priority.log | not ok 1 - priority insertion clears the stall when the queue head changes
exit 1 | mutation15.log | not ok 1 - a stalled planning helper retires its exact attempt and tells its starter
exit 1 | mutation15-notice.log | not ok 1 - a stalled planning helper retires its exact attempt and tells its starter
exit 1 | mutation4.log | not ok 1 - an open turn with an empty queue reports at thirty minutes and clears on progress
exit 1 | mutation4-unknown.log | not ok 1 - unknown progress and legitimate waits do not report a hung turn
exit 1 | mutation-roster.log | not ok 1 - the roster sweep clears a progress stall only for the matching launch | not ok 2 - confirmed helper exit in the roster sweep clears its stall
exit 1 | mutation-report.log | not ok 1 - a reviewer report through the machine event clears the reporter stall
exit 1 | mutation-report-stale.log | not ok 1 - a stale reviewer report does not clear the current launch stall
exit 1 | mutation-idle.log | not ok 1 - an idle backstop does not clear a stall as a completed turn
exit 1 | mutation-exact.log | not ok 1 - a real completed turn clears a stall but stale launch and failed turns do not
```
