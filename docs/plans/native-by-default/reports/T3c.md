# T3c · Failed and empty lead turns

- `viewer/app/sessions.js` queues one carry-on for an ordinary failed turn. A second failure reports the error to the existing quiet pass. An unrecoverable native context failure reports immediately and keeps its delivery hold. A restricted follow-update refusal also reports immediately and settles through the existing interrupted-run path.
- `viewer/app/sessions.js` retains the first empty-turn follow-up and reports a stall on subsequent empty completions. It keeps the same stall and card through further empty completions. A completed reply clears both.
- `viewer/test/app-quiet.test.js` covers failed-turn cases through the machine event route and the quiet pass. `viewer/test/app-native-special.test.js` covers empty assistant and project lead turns, including persistence and closure, and the schedule interruption for restricted follow-update refusals through both event and receipt handling.
- `viewer/test/app-balancer.test.js`, `app-codex-stop.test.js`, `app-hub-delivery.test.js`, `app-hub-runtime.test.js`, `app-native-pilot.test.js` and `app-restart-queue.test.js` retain their placement, trace, stale turn, refusal and restart assertions against the new behavior.

## Coverage

| Brief check | Test | File |
|---|---|---|
| 1 | a native lead gets one carry-on before a failed turn needs Restart lead | `viewer/test/app-quiet.test.js` |
| 2 | a native lead gets one carry-on before a failed turn needs Restart lead | `viewer/test/app-quiet.test.js` |
| 3 | a good lead turn renews the one carry-on for later failures | `viewer/test/app-quiet.test.js` |
| 4 | a tmux lead gets one carry-on before a failed turn needs Restart lead | `viewer/test/app-quiet.test.js` |
| 5 | native lead context, sign-in and usage failures keep their distinct holds / context | `viewer/test/app-quiet.test.js` |
| 6 | native lead context, sign-in and usage failures keep their distinct holds / sign-in | `viewer/test/app-quiet.test.js` |
| 7 | native lead context, sign-in and usage failures keep their distinct holds / usage | `viewer/test/app-quiet.test.js` |
| 8 | failed turns add no carry-on or stall behind a closed gate or after a restart / closed gate and replaced identity | `viewer/test/app-quiet.test.js` |
| 9 | empty assistant and project-lead turns retry once and keep one Restart lead card until a reply | `viewer/test/app-native-special.test.js` |
| 10 | empty assistant and project-lead turns retry once and keep one Restart lead card until a reply | `viewer/test/app-native-special.test.js` |
| 11 | a failed carry-on at first start waits for the first user message before offering Restart lead | `viewer/test/app-quiet.test.js` |

## Updated expectations

Line references point to the Spec in `docs/plans/native-by-default/PLAN.md`.

| Existing test | Expectation changed | Spec |
|---|---|---|
| `app-balancer.test.js`, default placement, strict and preferred constraints, and invalid flags | First failure sets the carry-on marker and a good turn removes it. | Lines 118 and 193 |
| `app-codex-stop.test.js`, structured downgrade without ordinary evidence compares model and effort once without quota action | First failure queues one carry-on, and a replay adds neither another attempt nor a stall. | Lines 118 and 193 |
| `app-hub-delivery.test.js`, restarting a failed lead answers its turn-failed card | Two failures open the Restart lead card, and successful restart answers it. | Lines 118, 193, 234 and 245 |
| `app-hub-delivery.test.js`, stale turn failure reports the error without ending the active turn | A legacy failure can enqueue its carry-on without changing the active turn or submitting earlier queued work. | Lines 118 and 193 |
| `app-hub-runtime.test.js`, stale end, failure, and limit events do not emit applied trace even when they record side effects | The failed event leaves a queued carry-on and still emits no applied trace. | Lines 118 and 193 |
| `app-native-pilot.test.js`, native Antigravity refusal follow-up, pre-emption, dedupe, fast receipt, exhaustion and exceptions | The refused tool and exhaustion error are saved in the stall after a carry-on. The quiet pass opens Restart lead. The closed initialization gate keeps its own recovery path. | Lines 118, 193, 234 and 240 |
| `app-native-special.test.js`, assistant and project-lead empty-output user turns retry once, then post a needs card that closes on non-empty reply | The second and third empty turns leave one failure stall and one Restart lead card. A reply clears them. The private retry and follow-update exclusion are still checked. | Lines 118, 193, 234 and 245 |
| `app-restart-queue.test.js`, (3g) live restart adoption retires ended old leads cards and legacy ended notices while preserving replacement turn-failed card | Seed the older hub's replacement card. The failed event queues a carry-on. Adoption, restart context and chat retain their legacy-card assertions. | Lines 118 and 193 |
| `app-restart-queue.test.js`, (3h) late turn-ended from stopped original preserves replacement failure card until replacement turn-ended | Seed the older hub's replacement card. The failed event queues a carry-on. The old completion still leaves both saved cards open and the current completion still closes both. | Lines 118 and 193 |

The placement and Claude applied-trace fixtures now wait for the carry-on submission before completing it. The trace test still checks the same applied event IDs. The restricted project follow-update test retains its assertions that no ordinary prompt starts and the run settles as interrupted. Its event case also checks the stall's error and the Restart lead card. Receipt reconciliation settles the schedule from the receipt without dispatching the machine event handler (`viewer/app/project-follow-delivery.js:1145–1157`).

## Choices

- `sessions.js` preserves an open `turn_failed` stall across empty native lead completions, including its card identity. Other stall reasons use the existing turn-clear rules.
- `sessions.js` keeps the empty-turn streak set once the follow-up is used. The existing resets for new input, interruptions and successful replies still apply.
- `sessions.js` reports a restricted follow update's explicit `not_retried` refusal without sending an ordinary carry-on. The producer marks such a turn non-retryable because it ran with restricted tools.
- `app-quiet.test.js` uses the real machine route with an isolated hub and a lead awaiting readiness so the new carry-on remains observable in the saved queue. Its sign-in case seeds an existing sign-in card to check that the failure and quiet pass preserve it.
- `app-hub-delivery.test.js` uses a Claude terminal lead for the restart fixture and waits for saved submissions before sending their completions. The balancer fixture also waits for the carry-on delivery so the next fixture reset happens after the submit. `app-restart-queue.test.js` seeds the replacement's compatibility cards in the two tests that previously generated them through a failed event.

## Documentation for T5

- `viewer/app/API.md:242` says that a failed lead turn creates a needs card directly. Document the ordinary carry-on, immediate report for unrecoverable native context and restricted refusal, and the shared Restart lead card after exhausted recovery.
- `docs/guide/assistant-and-project-lead.md:43` lists lead turn failures as a specific system needs notice. The user-facing notice now comes from the Restart lead card after a failed recovery attempt or an immediately reportable failure.
- `docs/guide/threads.md:74` describes how Antigravity refusals surface. For an ordinary lead, the final refusal event first takes the carry-on path. The refused tool and provider error remain in the stall detail if the carry-on fails. Restricted project follow-update refusals skip the ordinary carry-on and can surface through Restart lead.
- `viewer/AGENTS.md:59` describes the quiet pass as the quiet-turn detector and owner of its needs card. Include the shared Restart lead card for reported lead failures and empty replies.

## Cause

The failed-turn handler in `viewer/app/sessions.js:4103–4159` created a card on the first lead failure and left a failed context as a delivery hold without reporting it. It now uses the available failure evidence to decide when to ask the lead to carry on and when to report the stall. That distinction also keeps a restricted refusal from starting an ordinary chat turn.

The completed-turn handler cleared stalled work before it checked for empty output, and the empty-output branch spent the follow-up budget again by deleting its streak marker. The same event now preserves an existing failure across empty output and retains the follow-up marker through the report (`viewer/app/sessions.js:4225–4232`, `viewer/app/sessions.js:4327–4351`).

## Commits

- `abdb330d9` changes failed turns.
- `122709a55` changes empty turns.
- `f3e0ac584` preserves the restricted refusal contract and updates the saved-card fixtures.
- `648486017` checks the carry-on delivery boundary and scopes the initialization assertion to this task.

## Validation

The requested suite passed on the final implementation.

```text
cd viewer && node --test test/app-quiet.test.js test/app-balancer.test.js test/app-codex-stop.test.js \
  test/app-hub-delivery.test.js test/app-hub-runtime.test.js test/app-native-pilot.test.js \
  test/app-native-special.test.js test/app-restart-queue.test.js
exit 0
1..301
# tests 394
# pass 394
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 56952.635982
```

The test picker selected 78 viewer Node files, four browser specs and four machine files.

```text
node test-support/pick-tests.js --base 619f3fc8dfc9f28401552ffea778c7a540b95a76
exit 0
node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node -- viewer/test/app-activity.test.js viewer/test/app-agy-balancer.test.js viewer/test/app-agy-succession.test.js viewer/test/app-archive-confirmed-gaps.test.js viewer/test/app-balancer.test.js viewer/test/app-codex-missed-turn-end.test.js viewer/test/app-codex-stop.test.js viewer/test/app-compaction.test.js viewer/test/app-comparison-fallback.test.js viewer/test/app-comparison-launch-integration.test.js viewer/test/app-comparison-launch.test.js viewer/test/app-comparison-publication-integration.test.js viewer/test/app-comparison-verifier-delivery.test.js viewer/test/app-comparison-workflow-integration.test.js viewer/test/app-durable-delivery-admission.test.js viewer/test/app-durable-lead-delivery.test.js viewer/test/app-ended.test.js viewer/test/app-follow-through-http.test.js viewer/test/app-follow-through-publication.test.js viewer/test/app-follow-through-quota.test.js viewer/test/app-follow-through-restart.test.js viewer/test/app-follow-through.test.js viewer/test/app-follow-up-recovery.test.js viewer/test/app-handoff-restart.test.js viewer/test/app-handoff.test.js viewer/test/app-hub-delivery.test.js viewer/test/app-hub-planning-typing.test.js viewer/test/app-hub-runtime.test.js viewer/test/app-idle-backstop.test.js viewer/test/app-internal-agents.test.js viewer/test/app-kimi-hub.test.js viewer/test/app-lead-messages.test.js viewer/test/app-lead-receipt-limits.test.js viewer/test/app-lead-succession-init.test.js viewer/test/app-lead-succession-routing.test.js viewer/test/app-lead-succession.test.js viewer/test/app-live-restart.test.js viewer/test/app-message-start-core.test.js viewer/test/app-message-start-recovery.test.js viewer/test/app-message-start.test.js viewer/test/app-native-history.test.js viewer/test/app-native-pilot.test.js viewer/test/app-native-special.test.js viewer/test/app-openrouter-hub.test.js viewer/test/app-planning-remote-single.test.js viewer/test/app-planning-split.test.js viewer/test/app-polling-index.test.js viewer/test/app-post-verify.test.js viewer/test/app-project-delegation.test.js viewer/test/app-project-follow-delivery.test.js viewer/test/app-project-follow-recovery.test.js viewer/test/app-project-lead-helpers.test.js viewer/test/app-project-lead-parity.test.js viewer/test/app-project-schedule-delivery.test.js viewer/test/app-project-schedule-e2e.test.js viewer/test/app-project-tools-card.test.js viewer/test/app-queue-watchdog.test.js viewer/test/app-quiet.test.js viewer/test/app-remove-project.test.js viewer/test/app-repo-law.test.js viewer/test/app-report-retry.test.js viewer/test/app-restart-queue.test.js viewer/test/app-restart-routing.test.js viewer/test/app-round-start.test.js viewer/test/app-rounds.test.js viewer/test/app-scan-hot-paths.test.js viewer/test/app-session-history.test.js viewer/test/app-shared-tools-setting.test.js viewer/test/app-succession-policy.test.js viewer/test/app-switch.test.js viewer/test/app-verification-options.test.js viewer/test/assistant.test.js viewer/test/branch-name.test.js viewer/test/char-hub-dispatch.test.js viewer/test/multi-repo-projects.test.js viewer/test/project-lead-handoffs.test.js viewer/test/project-lead.test.js viewer/test/report-default.test.js
node test-support/supervised-run.js --timeout-ms 3600000 --label viewer-browser -- node test-support/cached-run.js --suite viewer-browser -- viewer/test/app-assistant-popup.spec.js viewer/test/app-message-start.spec.js viewer/test/app-project-lead.spec.js viewer/test/app-send-now.spec.js
node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine -- machine/test/lead-input.test.js machine/test/name-guard.test.js machine/test/session-compaction.test.js machine/test/switch-http.test.js
```

```text
viewer-node
exit 1
[cache] viewer-node: 20/78 cached (19 via executed-code match) (~67.5s CPU saved), 58 to run
  FAIL viewer/test/project-lead.test.js (exit 1, 240.5s) [16/58]
  FAIL viewer/test/app-balancer.test.js (exit 1, 25.2s) [30/58]
  FAIL viewer/test/app-live-restart.test.js (exit 1, 33.2s) [33/58]
[cache] viewer-node: 55 passed, 3 failed, 20 cached
```

```text
viewer-browser
exit 0
[cache] viewer-browser: 2/4 cached (2 via executed-code match) (~285.1s CPU saved), 2 to run
[cache] viewer-browser: 2 passed, 0 failed, 2 cached
```

```text
machine
exit 0
[cache] machine: 1/4 cached (1 via executed-code match) (~9.3s CPU saved), 3 to run
[cache] machine: 3 passed, 0 failed, 1 cached
```

## Earlier validation

The initial failed-turn run identified a restart fixture awaiting startup completion and a trace fixture that sent a limit event while the new carry-on was active. The focused reruns exercise those fixtures with their turn boundaries.

```text
cd viewer && node --test test/app-quiet.test.js test/app-balancer.test.js test/app-codex-stop.test.js \
  test/app-hub-delivery.test.js test/app-hub-runtime.test.js test/app-native-pilot.test.js
exit 1
not ok 93 - restarting a failed lead answers its Restart lead card
not ok 136 - applied trace covers Claude turn-failed and valid limit-hit, and skips invalid limit-hit and unrecognized types
1..281
# tests 374
# pass 372
# fail 2
# cancelled 0
# skipped 0
# todo 0
# duration_ms 38161.690729
```

```text
cd viewer && node --test --test-name-pattern='restarting a failed lead answers|applied trace covers Claude' test/app-hub-delivery.test.js test/app-hub-runtime.test.js
exit 1
not ok 1 - restarting a failed lead answers its Restart lead card
1..2
# tests 2
# pass 1
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 5558.626769
```

```text
cd viewer && node --test --test-name-pattern='restarting a failed lead answers|applied trace covers Claude' test/app-hub-delivery.test.js test/app-hub-runtime.test.js
exit 0
1..2
# tests 2
# pass 2
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 640.816911
```

```text
cd viewer && node --test --test-name-pattern='empty assistant and project-lead' test/app-native-special.test.js
exit 0
1..1
# tests 1
# pass 1
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 514.070248
```

The first requested-suite pass found two compatibility fixtures that still generated the retired card and a restricted follow update that received an ordinary carry-on. The next pass confirmed the compatibility fixes and identified that receipt-only reconciliation settles the schedule separately from machine event reporting.

```text
cd viewer && node --test test/app-quiet.test.js test/app-balancer.test.js test/app-codex-stop.test.js \
  test/app-hub-delivery.test.js test/app-hub-runtime.test.js test/app-native-pilot.test.js \
  test/app-native-special.test.js test/app-restart-queue.test.js
exit 1
not ok 171 - agy restricted project follow-update refusal creates no ordinary prompt and marks schedule run interrupted on event and receipt paths
not ok 299 - (3g) live restart adoption retires ended old leads cards and legacy ended notices while preserving replacement turn-failed card
not ok 300 - (3h) late turn-ended from stopped original preserves replacement failure card until replacement turn-ended
1..301
# tests 394
# pass 391
# fail 3
# cancelled 0
# skipped 0
# todo 0
# duration_ms 38729.087255
```

```text
cd viewer && node --test test/app-quiet.test.js test/app-balancer.test.js test/app-codex-stop.test.js \
  test/app-hub-delivery.test.js test/app-hub-runtime.test.js test/app-native-pilot.test.js \
  test/app-native-special.test.js test/app-restart-queue.test.js
exit 1
not ok 171 - agy restricted project follow-update refusal creates no ordinary prompt and marks schedule run interrupted on event and receipt paths
1..301
# tests 394
# pass 393
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 57190.886922
```

```text
cd viewer && node --test --test-name-pattern='agy restricted project follow-update refusal' test/app-native-special.test.js
exit 0
1..1
# tests 1
# pass 1
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 340.259634
```

## Picker follow-up

The combined Node run reported 126 of 127 tests passing in `project-lead.test.js` and 114 of 117 in `app-live-restart.test.js`. Both files passed when rerun alone. The placement test's appended error identified an asynchronous submit during fixture teardown.

```text
This activity created the error "TypeError: Cannot read properties of undefined (reading 'submitFail')"
```

The picked placement fixture's carry-on was still being submitted when the next fixture reset the machine. The placement test now waits for the persisted turn before it completes. The delayed-initialization refusal test checks the failure reason this task owns so that the setup gate can report its separate startup stall.

```text
node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node \
  test-support/cached-run.js --suite viewer-node -- viewer/test/app-balancer.test.js \
  viewer/test/app-native-pilot.test.js
exit 0
[cache] viewer-node: 0/2 cached (~0.0s CPU saved), 2 to run
  PASS viewer/test/app-balancer.test.js (19.0s) [1/2]
  PASS viewer/test/app-native-pilot.test.js (57.4s) [2/2]
[cache] viewer-node: 2 passed, 0 failed, 0 cached
```

```text
node --test viewer/test/app-live-restart.test.js
exit 0
1..95
# tests 117
# pass 117
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 19350.767528
```

```text
node --test viewer/test/project-lead.test.js
exit 0
1..125
# tests 127
# pass 127
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 114748.878976
```
