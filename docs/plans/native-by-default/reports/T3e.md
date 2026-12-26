# T3e · Lead setup and recovery failures

- `viewer/app/succession.js` settles a recovering gate's restart request and retains legacy-card cleanup and permission stamping on save. `viewer/app/sessions.js` uses that same pending transition for the queue index, startup reconciliation and queue polling.
- `viewer/app/quiet.js` reports failed setup and model recovery, holds the card during permission and recovery attempts, and clears the setup stall when the gate opens. Failed replacements keep the existing card when the current attempt already has one.
- `viewer/app/lead-recovery.js` reports model recovery failures and clears their stall on restoration or stop. `viewer/app/problem-report.js` names the stall reason and its clear cause in the report.
- `viewer/app/hub.js`, `viewer/app/project-lead.js`, `viewer/app/project-follow-recovery.js` and `viewer/app/live-restart.js` report a failed restart on the same lead that the Restart lead press will name. Only the actual failure reports it.

## Start failure paths

| Where the error surfaces | Who reports before saving |
|---|---|
| A stopped-lead Restart is refused before or during `finishStart` | `Hub.restartLead` catches it with the thread lock held. |
| A project lead's user-message restart, automatic exit recovery, or automatic follow-update wake fails | The relevant catch in `project-lead.js` or `project-follow-recovery.js` reports after consolidating queues. |
| A waiting lead fails during `finishStart` or `resumeSplitStart` | Both throw back through `startSession` to the queue retry's `projectLead.waitingStart` catch. The same handler reports when an automatic project wait is refused before launch and the handler ends that lead. |
| A live restart cannot launch a replacement or exact retirement ends it | `failUnlaunchedReplacement` or `runRetireStep` reports before the failure commit. Waiting live-restart replacements re-enter these paths through `resumeWaiting`. |
| The first start fails before any user message is queued | The New thread route returns the start error. `firstStart` also suppresses a report if a stopped restart is refused while this remains the only lead and user input is still absent. |

## Coverage

| Check | Test | File |
|---|---|---|
| 1 | (1) interrupted and hard limit initialization reports one startup stall and holds work. Restart lead 8 and 10 also verifies that a failed gated replacement takes the open card. | `viewer/test/app-lead-succession-init.test.js` |
| 2 | Restart lead 8 and 10: a gated lead retries failed initialization and sends the queued work once | `viewer/test/app-lead-succession-init.test.js` |
| 3 | an initialization completion closes a startup stall and its card before a press | `viewer/test/app-lead-succession-init.test.js` |
| 4 | initialization permission holds Restart lead until an answer clears the prompt. (2) also presses the permission card's own restart action. | `viewer/test/app-lead-succession-init.test.js` |
| 5 | a recovering initialization does not save again on queue polls | `viewer/test/app-lead-succession-init.test.js` |
| 6, 7 | failed model recovery exposes Restart lead until its next retry and preserves queued work on success | `viewer/test/app-switch.test.js` |
| 8 | Restart lead 4: automatic project lead recovery goes first and a failure exposes the card, both subtests | `viewer/test/project-lead.test.js` |
| 9 | an ordinary restart refused before creating a session offers Restart lead for the old lead | `viewer/test/app-live-restart.test.js` |
| 10 | a failed ordinary waiting restart reports the latest lead when a slot opens. An unlaunched live replacement exposes one Restart lead card, both refusal and retirement subtests. | `viewer/test/app-live-restart.test.js` |
| 10 | recovery: a start that waits for a slot keeps the published error, then a real failure is published once and not repeated | `viewer/test/project-lead.test.js` |
| 11 | the first start still returns its error before the user message is queued | `viewer/test/app-live-restart.test.js` |
| 12, 13 | restartNotNeeded and a pre-existing failed lead do not report a startup stall | `viewer/test/app-live-restart.test.js` |
| 14 | app card creation does not use a retired stall reason | `viewer/test/app-quiet.test.js` |
| Follow wake | C1: follow-update unexpected-end wake preserves decisions, accepts concurrent message once, and bounds auto retries | `viewer/test/app-project-follow-recovery.test.js` |

## Existing assertions changed for the Spec

- `app-lead-succession-init.test.js` checks the Restart lead card and the stall identity in the interrupted and hard-limit cases, the startup deadline case, and the hub restart deadline case. Its setup-deadline (3, 7), stop-decision (5), Archive (6), account placement (9), Freeze (13), confirmed Archive, and gated recovery side-effects cases press Restart lead through the hub. Spec line 193 retires `initialization_recovery`, and lines 229 and 242 specify the replacement card and its press.
- The initialization permission test (2) in `app-lead-succession-init.test.js` keeps its permission press and terminal refusal assertions. Its formerly open secondary notice is now a held startup stall under Spec lines 193 and 206. The Freeze case (13) seeds its old notice and still checks that it resolves on handoff under Spec lines 278–279.
- `app-native-pilot.test.js` preserves the native refusal text in stall detail and checks for Restart lead while the initialization holds the work. Spec lines 193 and 229 remove the old card text and specify the regular card body.
- `app-switch.test.js` replaces the legacy model card assertions with the failed recovery stall, the Restart lead card during the wait and the preserved user message on restoration. Spec lines 193, 229 and 240 cover the retired card, replacement and recovery precedence.
- `project-lead.test.js` removes the manual active lead assignment in both cases of Restart lead 4 and checks the failed replacement's exact stall and card. Spec lines 234, 240 and 242 require the existing automatic attempt to go first and the card to name the lead for the next restart.

## Choices

- `succession.js` uses an initializing gated request for the active lead as the remaining work marker. A saved recovery phase no longer keeps the queue poll indexed by itself.
- `quiet.js` allows a startup card for a recovering gate during a usage limit. It clears an error-bearing startup stall on a live lead once that setup gate is open.
- `quiet.js` resolves an open model-recovery card when the next automatic attempt runs and retains the stall through settlement. A subsequent failure can offer the card again. The problem report allowlists the recovery clear cause with the new reason.
- `project-lead.js` handles ordinary waiting failures in the same retry callback as project waiting failures. It also reports the direct user-message restart path after queue consolidation.
- `live-restart.js` settles an exact retirement under the coordinated thread lock and the existing Archive gate after receiving proof.
- `app-lead-succession-init.test.js` uses an idle turn completion to verify the quiet pass itself clears a saved startup stall with an error. The Freeze fixture supplies a legacy card to keep checking its cleanup.
- `app-quiet.test.js` checks literal reason properties and reason properties set through a local constant. It exempts the two concurrent turn-failure producers.

## Documentation follow-through

- `docs/guide/threads.md` line 314 still names **The new lead could not finish starting**, says the card body names an Antigravity tool refusal, and points to **Stop and restart**. The setup failure now appears as **Restart lead** and an unanswered permission prompt still has its own action. The stopped-lead panel described around line 260 needs to be distinguished from the card, which can also name a live lead.
- `docs/guide/cards.md` line 37 describes the old startup hold dismissal rule and the lead-authored card buttons. The app's startup failure card has a Restart lead action and its own dismissal rule.
- `docs/guide/assistant-and-project-lead.md` line 183 documents the separate **Could not start the lead** surface without mentioning that a failed restart now produces the shared card. The saved error is still available where the existing project-lead route publishes it.
- `viewer/AGENTS.md` lines 57 and 59 still assign model card lifecycle to `lead-recovery.js` and describe `quiet.js` in terms of its earlier system card. The latter owns the shared card now.
- `viewer/app/API.md` lines 43 and 53 omit the gated Restart lead press and the shared card after a failed restart. Line 36 documents the startup error field and needs to distinguish that field from the restart card.

## Direct gated restart follow-up

The quiet pass reports a recovering setup gate after the restart settles, including when retirement has marked the replacement non-live. The index and pass use the same predicate. The pass checks the saved active lead, restart state, other live leads, first-start status and Archive or Freeze ownership. Gated reservation saves the replacement as `active_lead`, and retirement preserves that pointer, so `latestRootLead` returns the replacement.

The card shows the saved gated failure through the existing restart error format. This also works for a stopped-lead restart whose operation has no separate live restart request. An open card moves to the replacement as part of reconciliation. A successful retry closes it.

| Follow-up check | Route test in `viewer/test/app-lead-succession-init.test.js` |
|---|---|
| 1 and 5 | a direct gated launch refusal offers one retry before restarting successfully |
| 2 | a direct gated launch refusal offers one retry after reloading the hub |
| 3 | a direct gated startup deadline reports only after retirement settles |
| 4 | a direct gated failure moves an already open Restart lead card to the failed replacement |
| Stopped route without a request record | a direct restart on a stopped gated lead reports launch refusal without a live restart request |

Both direct refusal cases seed an answered Sessions ended card for the exact failed replacement before running the pass. The deadline case holds the replacement's retirement receipt while it checks the pass. The first fixture draft held the original lead's retirement as well, so that run was stopped and the latch was moved to after replacement dispatch.

## Validation

All named test files were present.

```text
cd viewer && node --test test/app-quiet.test.js test/app-lead-succession-init.test.js test/app-lead-succession.test.js test/app-live-restart.test.js test/app-switch.test.js test/app-native-pilot.test.js test/app-restart-queue.test.js test/project-lead.test.js test/app-project-follow-recovery.test.js test/app-project-lead-parity.test.js test/assistant.test.js
exit 0
  ---
  duration_ms: 576.400036
  type: 'test'
  ...
# Subtest: Codex receipt publishes wrapper-shaped file turns and excludes adjacent internal wrappers on both routes
ok 589 - Codex receipt publishes wrapper-shaped file turns and excludes adjacent internal wrappers on both routes
  ---
  duration_ms: 260.866226
  type: 'test'
  ...
# Subtest: regression: special restart keeps open cards and silent wake keeps card answers
ok 590 - regression: special restart keeps open cards and silent wake keeps card answers
  ---
  duration_ms: 120.792704
  type: 'test'
  ...
# Subtest: deterministic machine project-lead route rejects a caller without its current copy
ok 591 - deterministic machine project-lead route rejects a caller without its current copy
  ---
  duration_ms: 39.469952
  type: 'test'
  ...
# Subtest: deterministic project-lead dispatcher fences refresh through downstream completion
ok 592 - deterministic project-lead dispatcher fences refresh through downstream completion
  ---
  duration_ms: 35.735019
  type: 'test'
  ...
# Subtest: protocol negotiation: start and pending/waiting start record follow_update_protocol >= 1 and delete absent/invalid
ok 593 - protocol negotiation: start and pending/waiting start record follow_update_protocol >= 1 and delete absent/invalid
  ---
  duration_ms: 393.854705
  type: 'test'
  ...
# Subtest: a project lead saves the first receipt before startup and publishes a later failure once
ok 594 - a project lead saves the first receipt before startup and publishes a later failure once
  ---
  duration_ms: 67.689932
  type: 'test'
  ...
# Subtest: schedule conflict responses include only cleaned schedule and handoff fields
ok 595 - schedule conflict responses include only cleaned schedule and handoff fields
  ---
  duration_ms: 85.987987
  type: 'test'
  ...
# stall {"thread":"fc4fadb75665","at":"2026-12-26T12:11:28.537Z","session":"wc-fc4fadb75665-lead","reason":"ended","step":0,"outcome":"reported"}
# stall {"thread":"fc4fadb75665","at":"2026-12-26T12:11:28.612Z","session":"wc-fc4fadb75665-lead","reason":"ended","step":0,"outcome":"cleared","cause":"replaced"}
# Subtest: Restart lead 4: automatic project lead recovery goes first and a failure exposes the card
    # Subtest: successful recovery
    ok 1 - successful recovery
      ---
      duration_ms: 202.808234
      type: 'test'
      ...
# stall {"thread":"d8324d26cee3","at":"2026-12-26T12:11:28.767Z","session":"wc-d8324d26cee3-lead","reason":"ended","step":0,"outcome":"reported"}
# stall {"thread":"d8324d26cee3","at":"2026-12-26T12:11:28.813Z","session":"wc-d8324d26cee3-lead-2","reason":"startup","step":0,"outcome":"reported"}
# stall {"thread":"d8324d26cee3","at":"2026-12-26T12:11:28.822Z","session":"wc-d8324d26cee3-lead","reason":"ended","step":0,"outcome":"cleared","cause":"replaced"}
# stall {"thread":"d8324d26cee3","at":"2026-12-26T12:11:28.822Z","session":"wc-d8324d26cee3-lead-2","reason":"startup","step":2,"outcome":"card"}
    # Subtest: failed recovery
    ok 2 - failed recovery
      ---
      duration_ms: 206.981415
      type: 'test'
      ...
    1..2
ok 596 - Restart lead 4: automatic project lead recovery goes first and a failure exposes the card
  ---
  duration_ms: 410.539737
  type: 'test'
  ...
1..596
# tests 691
# suites 0
# pass 691
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 118925.57938
```

Focused checks during implementation.

```text
cd viewer && node --test test/app-lead-succession-init.test.js test/app-native-pilot.test.js
exit 0
1..42
# tests 58
# suites 0
# pass 58
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 37384.065011
```

```text
cd viewer && node --test test/app-switch.test.js test/problem-report.test.js
exit 0
1..83
# tests 83
# suites 0
# pass 83
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 5630.287837
```

```text
cd viewer && node --test --test-name-pattern='Restart lead 4|start that waits for a slot keeps|automatic waiting start refused|ordinary restart refused|failed ordinary waiting|unlaunched live replacement|first start still|restartNotNeeded|D19|wakes.*follow' test/app-live-restart.test.js test/project-lead.test.js test/app-project-follow-recovery.test.js
exit 0
1..10
# tests 14
# suites 0
# pass 14
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 2230.964227
```

```text
node test-support/pick-tests.js --base 619f3fc8dfc9f28401552ffea778c7a540b95a76
exit 0
```

The picker emitted three supervised commands selecting 137 viewer Node files, four browser specs and five machine files. Each emitted command was run.

```text
Picker command with --label viewer-node
exit 1
  PASS viewer/test/app-ended.test.js (11.5s) [58/136]
  PASS viewer/test/app-new-thread.test.js (10.2s) [59/136]
  PASS viewer/test/app-follow-through-publication.test.js (10.7s) [60/136]
  PASS viewer/test/app-verification-options.test.js (4.0s) [61/136]
  PASS viewer/test/app-comparison-fallback.test.js (9.6s) [62/136]
  PASS viewer/test/app-comparison-launch.test.js (9.0s) [63/136]
  PASS viewer/test/char-hub-dispatch.test.js (9.8s) [64/136]
  PASS viewer/test/app-idle-backstop.test.js (9.3s) [65/136]
  PASS viewer/test/app-done-gate.test.js (4.3s) [66/136]
  PASS viewer/test/app-report-retry.test.js (3.7s) [67/136]
  PASS viewer/test/app-session-meta.test.js (6.4s) [68/136]
  PASS viewer/test/app-handoff-ops.test.js (11.6s) [69/136]
  PASS viewer/test/app-project-follow.test.js (7.3s) [70/136]
  PASS viewer/test/app-durable-delivery-admission.test.js (4.1s) [71/136]
  PASS viewer/test/app-harnesses.test.js (6.9s) [72/136]
  PASS viewer/test/app-gallery.test.js (5.7s) [73/136]
  PASS viewer/test/app-follow-up-reservation.test.js (5.6s) [74/136]
  PASS viewer/test/app-hub-runtime.test.js (7.5s) [75/136]
  PASS viewer/test/app-usage.test.js (6.8s) [76/136]
  PASS viewer/test/app-scan-hot-paths.test.js (7.6s) [77/136]
  PASS viewer/test/app-auto-merge.test.js (4.6s) [78/136]
  PASS viewer/test/project-lead-attachment-history.test.js (3.7s) [79/136]
  PASS viewer/test/app-designer-revision.test.js (4.8s) [80/136]
  PASS viewer/test/app-project-schedule-routes.test.js (5.8s) [81/136]
  PASS viewer/test/multi-repo-projects.test.js (5.0s) [82/136]
  PASS viewer/test/app-lead-succession-init.test.js (5.7s) [83/136]
  PASS viewer/test/app-edit-stub.test.js (4.3s) [84/136]
  PASS viewer/test/app-handoff-restart.test.js (5.2s) [85/136]
  PASS viewer/test/app-agy-cold-restart.test.js (4.5s) [86/136]
  PASS viewer/test/app-remove-project.test.js (5.4s) [87/136]
  PASS viewer/test/app-asides.test.js (5.7s) [88/136]
  PASS viewer/test/project-board.test.js (5.2s) [89/136]
  PASS viewer/test/app-post-verify.test.js (3.6s) [90/136]
  PASS viewer/test/app-project-follow-delivery.test.js (6.0s) [91/136]
  PASS viewer/test/app-handoff-import.test.js (5.6s) [92/136]
  PASS viewer/test/app-project-lead-helpers.test.js (4.1s) [93/136]
  PASS viewer/test/app-thread-list.test.js (3.6s) [94/136]
  PASS viewer/test/app-archive-confirmed-gaps.test.js (4.3s) [95/136]
  PASS viewer/test/app-follow-through.test.js (4.7s) [96/136]
  PASS viewer/test/app-lessons.test.js (3.4s) [97/136]
  PASS viewer/test/app-lead-messages.test.js (4.0s) [98/136]
  PASS viewer/test/app-shared-tools-setting.test.js (2.8s) [99/136]
  PASS viewer/test/app-machines.test.js (2.5s) [100/136]
  PASS viewer/test/app-restart-queue.test.js (3.7s) [101/136]
  PASS viewer/test/app-archive-confirmed.test.js (4.4s) [102/136]
  PASS viewer/test/app-internal-agents.test.js (2.6s) [103/136]
  PASS viewer/test/app-repo-law.test.js (2.6s) [104/136]
  PASS viewer/test/app-comparison-workflow-integration.test.js (2.6s) [105/136]
  PASS viewer/test/app-compaction.test.js (2.5s) [106/136]
  PASS viewer/test/app-terminal-typing-integration.test.js (2.2s) [107/136]
  PASS viewer/test/app-restart-routing.test.js (2.6s) [108/136]
  PASS viewer/test/project-lead-memory.test.js (2.5s) [109/136]
  PASS viewer/test/app-project-delegation-ui.test.js (2.8s) [110/136]
  PASS viewer/test/app-pr-ci-wait.test.js (1.8s) [111/136]
  PASS viewer/test/app-message-start-recovery.test.js (2.7s) [112/136]
  PASS viewer/test/app-aside-retirement-integration.test.js (1.6s) [113/136]
  PASS viewer/test/app-kimi-settings.test.js (1.6s) [114/136]
  PASS viewer/test/app-lessons-history.test.js (1.9s) [115/136]
  PASS viewer/test/app-lead-succession-routing.test.js (1.9s) [116/136]
  PASS viewer/test/app-merged.test.js (1.5s) [117/136]
  PASS viewer/test/app-succession-policy.test.js (1.3s) [118/136]
  PASS viewer/test/app-codex-stop.test.js (1.6s) [119/136]
  PASS viewer/test/app-try.test.js (1.3s) [120/136]
  PASS viewer/test/app-signin-diagnosis.test.js (1.3s) [121/136]
  PASS viewer/test/app-gallery-recovery.test.js (1.8s) [122/136]
  PASS viewer/test/app-permit.test.js (1.0s) [123/136]
  PASS viewer/test/app-follow-through-quota.test.js (1.0s) [124/136]
  PASS viewer/test/project-lead-handoffs.test.js (1.0s) [125/136]
  PASS viewer/test/app-auto-update.test.js (0.9s) [126/136]
  PASS viewer/test/app-lead-receipt-limits.test.js (0.7s) [127/136]
  PASS viewer/test/app-activity.test.js (0.4s) [128/136]
  PASS viewer/test/app-queue-watchdog.test.js (0.9s) [129/136]
  PASS viewer/test/app-openrouter-hub.test.js (0.5s) [130/136]
  PASS viewer/test/app-reach.test.js (1.0s) [131/136]
  PASS viewer/test/app-thread-storage.test.js (0.7s) [132/136]
  PASS viewer/test/app-kimi-hub.test.js (0.5s) [133/136]
  PASS viewer/test/app-project-schedule.test.js (0.6s) [134/136]
  PASS viewer/test/project-lead-known-paths.test.js (0.5s) [135/136]
  PASS viewer/test/app-lead-list.test.js (0.6s) [136/136]
[cache] viewer-node: 134 passed, 2 failed, 1 cached
```

```text
Picker command with --label viewer-browser
exit 0
[cache] viewer-browser: 0/4 cached (~0.0s CPU saved), 4 to run
  PASS viewer/test/app-message-start.spec.js (10.1s) [1/4]
  PASS viewer/test/app-send-now.spec.js (84.6s) [2/4]
  PASS viewer/test/app-project-lead.spec.js (236.2s) [3/4]
  PASS viewer/test/app-assistant-popup.spec.js (306.0s) [4/4]
[cache] viewer-browser: 4 passed, 0 failed, 0 cached
```

```text
Picker command with --label machine
exit 1
[cache] machine: 0/5 cached (~0.0s CPU saved), 5 to run
  PASS machine/test/session-compaction.test.js (3.7s) [1/5]
  PASS machine/test/name-guard.test.js (5.3s) [2/5]
  PASS machine/test/lead-input.test.js (23.6s) [3/5]
  FAIL machine/test/switch-http.test.js (exit 1, 29.8s) [4/5]
# hook_timing receipt {"stage":"receipt","session":"wc-t-lead","delivery_id":"a12c1cc8-e12c-40b2-8ffd-f6de401098ab","trace_id":"d3069627-8a63-4179-a383-00a3c7f3d31b","bridge_started_at":"2026-12-26T12:13:18.827Z","provider":"codex","provider_event":"agent-turn-complete","machine_received_at":"2026-12-26T12:13:18.867Z","receipt_source":"raw-spool"}
# Subtest: ordinary switch retains previous_pane snapshot, forwards stamped source hooks during switching and after completion without clearing current turn
ok 12 - ordinary switch retains previous_pane snapshot, forwards stamped source hooks during switching and after completion without clearing current turn
  ---
  duration_ms: 1072.437957
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33019
# Subtest: protected switch rejects esc to interrupt at acceptance and rechecks idle pane before respawn
ok 13 - protected switch rejects esc to interrupt at acceptance and rechecks idle pane before respawn
  ---
  duration_ms: 683.215668
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41731
# machine service listening on 127.0.0.1:46675
# machine service listening on 127.0.0.1:45651
# Subtest: restart from durable acceptance before launch and again after durable readiness
ok 14 - restart from durable acceptance before launch and again after durable readiness
  ---
  duration_ms: 1131.397194
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41993
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=21 outcome=failure
# Subtest: service fixture close stops listener before draining held startup and restores env
ok 15 - service fixture close stops listener before draining held startup and restores env
  ---
  duration_ms: 334.007741
  type: 'test'
  ...
1..15
# tests 15
# suites 0
# pass 13
# fail 2
# cancelled 0
# skipped 0
# todo 0
# duration_ms 29731.78048
  PASS machine/test/service-confirmed-archive.test.js (59.9s) [5/5]
[cache] machine: 4 passed, 1 failed, 0 cached
```

The machine switch HTTP file failed in the picker run and passed when run alone with the same machine hook guard.

```text
node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node --test machine/test/switch-http.test.js
exit 0
ok 15 - service fixture close stops listener before draining held startup and restores env
  ---
  duration_ms: 353.183948
  type: 'test'
  ...
1..15
# tests 15
# suites 0
# pass 15
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 29529.089974
```

The viewer picker showed two failing files. Its per-file log tail preserved the counts. The requested run passed both files.

```text
  FAIL viewer/test/project-lead.test.js (exit 1, 250.1s) [16/136]
# tests 127
# pass 126
# fail 1
  FAIL viewer/test/app-live-restart.test.js (exit 1, 24.9s) [48/136]
# tests 124
# pass 122
# fail 2
```

```text
node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node --test viewer/test/project-lead.test.js
exit 0
1..125
# tests 127
# pass 127
# fail 0
```

```text
node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node --test viewer/test/app-live-restart.test.js
exit 1
not ok 96 - Restart lead C8: a message that starts while the press waits for admission keeps the lead
    not ok 4 - ended lead, changed lead
not ok 98 - Restart lead press starts nothing once the lead or the press it answers has changed
1..100
# tests 124
# pass 121
# fail 3
```

Both assertions in the isolated failure concern press finalization. C8 observed the saved card attempt before it was dropped. The changed ended-lead test observed the card before `resolved_by` was saved. Their fixture's `settled()` waits for `_leadRestartCalls` to clear. `runLeadRestartPress` deletes that entry before its asynchronous read and final save. The unchanged press-finalization code and its tests are outside this task. The lead has been notified. All newly added live-restart tests passed in this rerun.

## Follow-up validation

```text
node --test viewer/test/app-lead-succession-init.test.js viewer/test/app-quiet.test.js viewer/test/app-lead-succession.test.js
exit 0
1..220
# tests 270
# suites 0
# pass 270
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 25419.979356
```

```text
cd viewer && node --test test/app-quiet.test.js test/app-lead-succession-init.test.js test/app-lead-succession.test.js test/app-live-restart.test.js test/app-switch.test.js test/app-native-pilot.test.js test/app-restart-queue.test.js test/project-lead.test.js test/app-project-follow-recovery.test.js test/app-project-lead-parity.test.js test/assistant.test.js test/app-agy-succession.test.js test/app-agy-cold-restart.test.js test/app-handoff-restart.test.js test/app-polling-index.test.js
exit 1
1..686
# tests 781
# suites 0
# pass 779
# fail 2
# cancelled 0
# skipped 0
# todo 0
# duration_ms 102811.775499
```

The expanded command's failure was the existing `throws` subtest of Restart lead 10. It read the saved card while it still said the restart was running. The test waits for the in-memory restart marker to clear, which precedes the final save.

```text
node test-support/pick-tests.js --base eb26fccded6d7e4256efe3584bdeb05326e7fb78
exit 0
viewer-node 16
machine 1
```

```text
Picker command with --label viewer-node
exit 1
[cache] viewer-node: 0/16 cached (~0.0s CPU saved), 16 to run
  PASS viewer/test/app-queue-watchdog.test.js (1.1s) [1/16]
  PASS viewer/test/app-lead-succession-routing.test.js (1.8s) [2/16]
  PASS viewer/test/app-project-follow-delivery.test.js (4.1s) [3/16]
  PASS viewer/test/app-lead-succession-init.test.js (5.8s) [4/16]
  PASS viewer/test/app-hub-runtime.test.js (5.9s) [5/16]
  PASS viewer/test/app-idle-backstop.test.js (5.8s) [6/16]
  PASS viewer/test/app-switch.test.js (7.1s) [7/16]
  FAIL viewer/test/app-live-restart.test.js (exit 1, 15.3s) [8/16]
  PASS viewer/test/app-project-follow-recovery.test.js (9.5s) [9/16]
  PASS viewer/test/app-lead-succession.test.js (13.8s) [10/16]
  PASS viewer/test/app-hub.test.js (25.8s) [11/16]
  FAIL viewer/test/app-quiet.test.js (exit 1, 28.8s) [12/16]
  PASS viewer/test/app-message-start.test.js (34.0s) [13/16]
  PASS viewer/test/app-hub-delivery.test.js (21.6s) [14/16]
  PASS viewer/test/app-native-pilot.test.js (53.1s) [15/16]
  PASS viewer/test/project-lead.test.js (108.1s) [16/16]
[cache] viewer-node: 14 passed, 2 failed, 0 cached
```

```text
Picker command with --label machine
exit 0
[cache] machine: 0/1 cached (~0.0s CPU saved), 1 to run
  PASS machine/test/name-guard.test.js (3.1s) [1/1]
[cache] machine: 1 passed, 0 failed, 0 cached
```

```text
node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node --test viewer/test/app-live-restart.test.js
exit 0
1..100
# tests 124
# suites 0
# pass 124
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 18980.094045
```

```text
node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node --test viewer/test/app-quiet.test.js
exit 0
1..110
# tests 158
# suites 0
# pass 158
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 19007.109232
```

The picker passed 122 of 124 live-restart tests and 157 of 158 quiet tests in the batch. Both files passed in full on isolated reruns.
