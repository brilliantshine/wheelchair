# T4c — start-problem cards and requested updates

The thread's start-problem card is computed from its waiting sessions and the pending gated restart. The card press dispatch saves under the thread lock and schedules retry or update afterward; the scheduler carries a durable request through a machine job or a hub restart.

| Work item | Implementation |
|---|---|
| 1 | `viewer/app/start-problems.js:81`, `viewer/app/sessions.js:1308`, `viewer/app/sessions.js:1388`, `viewer/app/sessions.js:5327`, `viewer/app/planning.js:427` |
| 2 | `viewer/app/start-problems.js:84`, `viewer/app/start-problems.js:132` |
| 3 | `viewer/app/start-problems.js:94`, `viewer/app/sessions.js:1307` |
| 4 | `viewer/app/start-problems.js:96` |
| 5 | `viewer/app/start-problems.js:103`, `viewer/app/start-problems.js:111` |
| 6 | `viewer/app/threads.js:1363`, `viewer/app/hub.js:670` |
| 7 | `viewer/app/harness-update.js:18`, `viewer/app/harness-update.js:52`, `viewer/app/harness-update.js:133` |
| 8 | `viewer/app/harness-update.js:97`, `viewer/app/harness-update.js:141` |
| 9 | `viewer/app/harness-update.js:39`, `viewer/app/harness-update.js:65` |
| 10 | `viewer/app/sessions.js:1308`; assistant and project lead test below. |
| 11 | `viewer/app/harness-update.js:14`; existing Settings checks are in the required validation. |

| Test item | Evidence |
|---|---|
| 1 | `viewer/test/start-problems.test.js:1159`, `viewer/test/start-problems.test.js:1253`, `viewer/test/start-problems.test.js:158` |
| 2 | `viewer/test/start-problems.test.js:936` |
| 3 | `viewer/test/start-problems.test.js:158` |
| 4 | `viewer/test/start-problems.test.js:1192` |
| 5 | `viewer/test/start-problems.test.js:840` |
| 6 | `viewer/test/start-problems.test.js:886`, `viewer/test/start-problems.test.js:1253` |
| 7 | `viewer/test/app-harnesses.test.js:537`, `viewer/test/app-harnesses.test.js:556`, `viewer/test/start-problems.test.js:1091`, `viewer/test/start-problems.test.js:1125`, `viewer/test/start-problems.test.js:1289`, `viewer/test/start-problems.test.js:1387` |
| 8 | `viewer/test/start-problems.test.js:1031` |
| 9 | `viewer/test/start-problems.test.js:840`, `viewer/test/start-problems.test.js:1346` |
| 10 | `viewer/test/start-problems.test.js:1229` |
| Planning drafter | `viewer/test/start-problems.test.js:487` |

The page line fields are `id`, `provider`, `machine`, `text`, `action`, `state`, and `detail`. The `id` is a stable base64url encoding of JSON `[machine, provider]`. Update press: `{ "action": "update", "value": "<id>" }`; retry: `{ "action": "try-again" }`; dismissal uses the existing card dismiss route. Example line: `{ "id": "WyJodWIiLCJncHQiXQ", "provider": "gpt", "machine": "hub", "text": "Codex on hub is 0.170.0. Agents need 0.178.0 or newer.", "action": "update", "state": null, "detail": null }`.

For T5: save the current problem rows in `thread._gated_restart.waiting_problems` while its pending gated restart waits, and remove the field when that wait clears. Under the thread lock, call `await require('./start-problems.js').syncCard(hub, thread)` before the existing save whenever that field or gate changes. No `extra` argument is needed. Try again already runs `sessions.retryWaiting`, which calls `succession.reconcileGated` (`viewer/app/sessions.js:5710`); no additional wake hook is required. On Archive, call `require('./start-problems.js').closeForArchive(thread)` beside the quiet-card close before the existing save. The gated test uses a hand-made pending operation and stubs reconciliation; T5 owns the integrated transition and archive call sites.

## Validation

On code commit `e32c6c322`, the required five-file command had one failure in `app-native-special.test.js` outside the edited test files: the Claude native assistant case hit `Cannot read properties of undefined (reading 'transcript_record')` at line 237. That file passed alone immediately afterward (6/6); the earlier five-file run on `15cf9f330` passed 159/159. The final picker-selected Node run passed with cached results. The earlier picker run had two outside-file failures; both passed alone. No browser suite or live machine/account action was run.

`npm --prefix viewer test -- test/start-problems.test.js test/app-harnesses.test.js test/app-signin-diagnosis.test.js test/app-balancer.test.js test/app-native-special.test.js (earlier code commit 15cf9f330)`

```text
exit 0
ok 124 - update and dismiss use the card route and coalesce presses
  ---
  duration_ms: 37.458104
  type: 'test'
  ...
# Subtest: requested install reconciles a hub restart before and after the machine receives it
ok 125 - requested install reconciles a hub restart before and after the machine receives it
  ---
  duration_ms: 17.263751
  type: 'test'
  ...
# Subtest: requested updates isolate machines, wait offline and consume unmanaged installs
ok 126 - requested updates isolate machines, wait offline and consume unmanaged installs
  ---
  duration_ms: 15.28188
  type: 'test'
  ...
# Subtest: failed and still-old requested installs can be requested again
ok 127 - failed and still-old requested installs can be requested again
  ---
  duration_ms: 15.781698
  type: 'test'
  ...
# Subtest: one card follows a lead and helpers until the final wait ends
ok 128 - one card follows a lead and helpers until the final wait ends
  ---
  duration_ms: 27.791844
  type: 'test'
  ...
# Subtest: native problems replace a terminal sign-in card and do not reopen it on retry
ok 129 - native problems replace a terminal sign-in card and do not reopen it on retry
  ---
  duration_ms: 16.915062
  type: 'test'
  ...
# Subtest: assistant and project lead waits post cards in their own conversations
ok 130 - assistant and project lead waits post cards in their own conversations
  ---
  duration_ms: 15.314363
  type: 'test'
  ...
# Subtest: two retry presses start every waiting session once
ok 131 - two retry presses start every waiting session once
  ---
  duration_ms: 128.159304
  type: 'test'
  ...
# Subtest: one update press does not run daily installs on other machines
ok 132 - one update press does not run daily installs on other machines
  ---
  duration_ms: 9.407053
  type: 'test'
  ...
# Subtest: update state reaches every thread waiting on the same machine and AI
ok 133 - update state reaches every thread waiting on the same machine and AI
  ---
  duration_ms: 37.697542
  type: 'test'
  ...
# Subtest: a gated restart keeps its card across helper stops and retry wakes reconciliation
ok 134 - a gated restart keeps its card across helper stops and retry wakes reconciliation
  ---
  duration_ms: 25.290726
  type: 'test'
  ...
# Subtest: a successful requested update retries a waiting start exactly once
ok 135 - a successful requested update retries a waiting start exactly once
  ---
  duration_ms: 32.716719
  type: 'test'
  ...
1..135
# tests 159
# suites 0
# pass 159
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 12818.591014
```

`same five-file command on e32c6c322; failure excerpt followed by tail`

```text
exit 1
not ok 83 - claude native assistant and project lead use separate authenticated tools and accept direct corrections
  ---
  duration_ms: 2754.059766
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w53/viewer/test/app-native-special.test.js:72:40'
  failureType: 'testCodeFailure'
  error: "Cannot read properties of undefined (reading 'transcript_record')"
  code: 'ERR_TEST_FAILURE'
  name: 'TypeError'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w53/viewer/test/app-native-special.test.js:237:31)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
...
ok 124 - update and dismiss use the card route and coalesce presses
  ---
  duration_ms: 36.280203
  type: 'test'
  ...
# Subtest: requested install reconciles a hub restart before and after the machine receives it
ok 125 - requested install reconciles a hub restart before and after the machine receives it
  ---
  duration_ms: 16.778159
  type: 'test'
  ...
# Subtest: requested updates isolate machines, wait offline and consume unmanaged installs
ok 126 - requested updates isolate machines, wait offline and consume unmanaged installs
  ---
  duration_ms: 14.383326
  type: 'test'
  ...
# Subtest: failed and still-old requested installs can be requested again
ok 127 - failed and still-old requested installs can be requested again
  ---
  duration_ms: 15.581464
  type: 'test'
  ...
# Subtest: one card follows a lead and helpers until the final wait ends
ok 128 - one card follows a lead and helpers until the final wait ends
  ---
  duration_ms: 26.247952
  type: 'test'
  ...
# Subtest: native problems replace a terminal sign-in card and do not reopen it on retry
ok 129 - native problems replace a terminal sign-in card and do not reopen it on retry
  ---
  duration_ms: 16.526426
  type: 'test'
  ...
# Subtest: assistant and project lead waits post cards in their own conversations
ok 130 - assistant and project lead waits post cards in their own conversations
  ---
  duration_ms: 15.405145
  type: 'test'
  ...
# Subtest: two retry presses start every waiting session once
ok 131 - two retry presses start every waiting session once
  ---
  duration_ms: 129.062223
  type: 'test'
  ...
# Subtest: one update press does not run daily installs on other machines
ok 132 - one update press does not run daily installs on other machines
  ---
  duration_ms: 9.136583
  type: 'test'
  ...
# Subtest: update state reaches every thread waiting on the same machine and AI
ok 133 - update state reaches every thread waiting on the same machine and AI
  ---
  duration_ms: 40.26223
  type: 'test'
  ...
# Subtest: a gated restart keeps its card across helper stops and retry wakes reconciliation
ok 134 - a gated restart keeps its card across helper stops and retry wakes reconciliation
  ---
  duration_ms: 21.664601
  type: 'test'
  ...
# Subtest: a successful requested update retries a waiting start exactly once
ok 135 - a successful requested update retries a waiting start exactly once
  ---
  duration_ms: 34.26579
  type: 'test'
  ...
1..135
# tests 159
# suites 0
# pass 158
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 9288.460075
```

`npm --prefix viewer test -- test/app-native-special.test.js`

```text
exit 0

> agent-graph-viewer@1.0.0 test
> exec node ../test-support/viewer-node-run.js test/app-native-special.test.js

TAP version 13
# machine service listening on 127.0.0.1:32799
# Subtest: codex native assistant and project lead use separate authenticated tools and accept direct corrections
ok 1 - codex native assistant and project lead use separate authenticated tools and accept direct corrections
  ---
  duration_ms: 5948.857085
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40597
# Subtest: claude native assistant and project lead use separate authenticated tools and accept direct corrections
ok 2 - claude native assistant and project lead use separate authenticated tools and accept direct corrections
  ---
  duration_ms: 5735.806607
  type: 'test'
  ...
# Subtest: assistant live restart uses the native-only request and adopts its receipt
ok 3 - assistant live restart uses the native-only request and adopts its receipt
  ---
  duration_ms: 217.909718
  type: 'test'
  ...
# Subtest: assistant live restart uses the tmux request and adopts its receipt
ok 4 - assistant live restart uses the tmux request and adopts its receipt
  ---
  duration_ms: 27.644355
  type: 'test'
  ...
# stall {"thread":"pl-event","at":"2026-12-28T02:31:21.269Z","session":"wc-pl-event-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"pl-event","at":"2026-12-28T02:31:21.274Z","session":"wc-pl-event-lead","reason":"turn_failed","step":2,"outcome":"card"}
# Subtest: agy restricted project follow-update refusal creates no ordinary prompt and marks schedule run interrupted on event and receipt paths
ok 5 - agy restricted project follow-update refusal creates no ordinary prompt and marks schedule run interrupted on event and receipt paths
  ---
  duration_ms: 32.165219
  type: 'test'
  ...
# stall {"thread":"sp-assistant","at":"2026-12-28T02:31:21.319Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"sp-assistant","at":"2026-12-28T02:31:21.321Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"sp-assistant","at":"2026-12-28T02:31:21.325Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":2,"outcome":"cleared","cause":"turn"}
# stall {"thread":"sp-assistant","at":"2026-12-28T02:31:21.330Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"sp-assistant","at":"2026-12-28T02:31:21.332Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"sp-assistant","at":"2026-12-28T02:31:21.333Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":2,"outcome":"cleared","cause":"turn"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T02:31:21.397Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T02:31:21.400Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T02:31:21.404Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":2,"outcome":"cleared","cause":"turn"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T02:31:21.409Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T02:31:21.410Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T02:31:21.411Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":2,"outcome":"cleared","cause":"turn"}
# Subtest: empty assistant and project-lead turns retry once and keep one Restart lead card until a reply
ok 6 - empty assistant and project-lead turns retry once and keep one Restart lead card until a reply
  ---
  duration_ms: 121.846951
  type: 'test'
  ...
1..6
# tests 6
# suites 0
# pass 6
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 12217.839725
```

`node test-support/pick-tests.js --base 8e66fc5b75ad6b3af3957fef3d3df118cd441ef0`

```text
exit 0
node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node -- viewer/test/app-activity.test.js viewer/test/app-agy-admission-aside-integration.test.js viewer/test/app-agy-balancer.test.js viewer/test/app-agy-cold-restart.test.js viewer/test/app-agy-succession.test.js viewer/test/app-archive-confirmed-gaps.test.js viewer/test/app-archive-confirmed.test.js viewer/test/app-aside-retirement-integration.test.js viewer/test/app-asides.test.js viewer/test/app-auto-merge.test.js viewer/test/app-auto-update.test.js viewer/test/app-balancer.test.js viewer/test/app-base-switch.test.js viewer/test/app-chat.test.js viewer/test/app-check-card.test.js viewer/test/app-codex-missed-turn-end.test.js viewer/test/app-codex-stop.test.js viewer/test/app-command-card.test.js viewer/test/app-compaction.test.js viewer/test/app-comparison-fallback.test.js viewer/test/app-comparison-launch-integration.test.js viewer/test/app-comparison-launch.test.js viewer/test/app-comparison-publication-integration.test.js viewer/test/app-comparison-verifier-delivery.test.js viewer/test/app-comparison-workflow-integration.test.js viewer/test/app-designer-revision.test.js viewer/test/app-done-gate.test.js viewer/test/app-durable-delivery-admission.test.js viewer/test/app-durable-lead-delivery.test.js viewer/test/app-edit-stub.test.js viewer/test/app-ended.test.js viewer/test/app-follow-through-consent.test.js viewer/test/app-follow-through-http.test.js viewer/test/app-follow-through-publication.test.js viewer/test/app-follow-through-quota.test.js viewer/test/app-follow-through-restart.test.js viewer/test/app-follow-through.test.js viewer/test/app-follow-up-recovery.test.js viewer/test/app-follow-up-repeat.test.js viewer/test/app-follow-up-reservation.test.js viewer/test/app-follow-up-scope.test.js viewer/test/app-gallery-recovery.test.js viewer/test/app-gallery.test.js viewer/test/app-handoff-import.test.js viewer/test/app-handoff-ops.test.js viewer/test/app-handoff-restart.test.js viewer/test/app-handoff.test.js viewer/test/app-harnesses.test.js viewer/test/app-hub-delivery.test.js viewer/test/app-hub-planning-typing.test.js viewer/test/app-hub-runtime.test.js viewer/test/app-hub.test.js viewer/test/app-idle-backstop.test.js viewer/test/app-internal-agents.test.js viewer/test/app-kimi-archive.test.js viewer/test/app-kimi-hub.test.js viewer/test/app-kimi-settings.test.js viewer/test/app-lead-list.test.js viewer/test/app-lead-messages.test.js viewer/test/app-lead-receipt-limits.test.js viewer/test/app-lead-succession-init.test.js viewer/test/app-lead-succession-routing.test.js viewer/test/app-lead-succession.test.js viewer/test/app-lessons-history.test.js viewer/test/app-lessons.test.js viewer/test/app-live-restart.test.js viewer/test/app-machines.test.js viewer/test/app-merged.test.js viewer/test/app-message-start-core.test.js viewer/test/app-message-start-recovery.test.js viewer/test/app-message-start.test.js viewer/test/app-native-history.test.js viewer/test/app-native-pilot.test.js viewer/test/app-native-special.test.js viewer/test/app-new-stub.test.js viewer/test/app-new-thread.test.js viewer/test/app-openrouter-hub.test.js viewer/test/app-packages.test.js viewer/test/app-permit.test.js viewer/test/app-planning-approval.test.js viewer/test/app-planning-remote-multi.test.js viewer/test/app-planning-remote-single.test.js viewer/test/app-planning-split.test.js viewer/test/app-polling-admission.test.js viewer/test/app-polling-index.test.js viewer/test/app-post-verify.test.js viewer/test/app-pr-ci-wait.test.js viewer/test/app-private-secret-card.test.js viewer/test/app-project-delegation-ui.test.js viewer/test/app-project-delegation.test.js viewer/test/app-project-follow-delivery.test.js viewer/test/app-project-follow-recovery.test.js viewer/test/app-project-follow.test.js viewer/test/app-project-lead-helpers.test.js viewer/test/app-project-lead-parity.test.js viewer/test/app-project-schedule-delivery.test.js viewer/test/app-project-schedule-e2e.test.js viewer/test/app-project-schedule-routes.test.js viewer/test/app-project-schedule.test.js viewer/test/app-project-tools-card.test.js viewer/test/app-queue-watchdog.test.js viewer/test/app-quiet.test.js viewer/test/app-reach.test.js viewer/test/app-remove-project.test.js viewer/test/app-repo-law.test.js viewer/test/app-report-retry.test.js viewer/test/app-restart-queue.test.js viewer/test/app-restart-routing.test.js viewer/test/app-round-start.test.js viewer/test/app-rounds.test.js viewer/test/app-scan-hot-paths.test.js viewer/test/app-session-history.test.js viewer/test/app-session-meta.test.js viewer/test/app-settings.test.js viewer/test/app-shared-tools-setting.test.js viewer/test/app-signin-diagnosis.test.js viewer/test/app-slug.test.js viewer/test/app-snapshot.test.js viewer/test/app-succession-policy.test.js viewer/test/app-sudo.test.js viewer/test/app-switch.test.js viewer/test/app-terminal-typing-integration.test.js viewer/test/app-thread-list.test.js viewer/test/app-thread-storage.test.js viewer/test/app-try.test.js viewer/test/app-uploads-archive.test.js viewer/test/app-usage.test.js viewer/test/app-verification-options.test.js viewer/test/assistant.test.js viewer/test/branch-name.test.js viewer/test/char-hub-dispatch.test.js viewer/test/graph-auto-layout.test.js viewer/test/multi-repo-projects.test.js viewer/test/pi-project-lead-delivery.test.js viewer/test/problem-report.test.js viewer/test/project-board.test.js viewer/test/project-lead-attachment-history.test.js viewer/test/project-lead-handoffs.test.js viewer/test/project-lead-known-paths.test.js viewer/test/project-lead-memory.test.js viewer/test/project-lead.test.js viewer/test/report-default.test.js viewer/test/start-problems.test.js viewer/test/wc-cli.test.js
node test-support/supervised-run.js --timeout-ms 3600000 --label viewer-browser -- node test-support/cached-run.js --suite viewer-browser -- viewer/test/app-assistant-popup.spec.js viewer/test/app-message-start.spec.js viewer/test/app-project-lead.spec.js viewer/test/app-send-now.spec.js
node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine -- machine/test/lead-input.test.js machine/test/name-guard.test.js machine/test/service-confirmed-archive.test.js machine/test/session-compaction.test.js machine/test/switch-http.test.js
```

`picker-selected viewer Node command (first line of picker output)`

```text
exit 0
[cache] viewer-node: 142/144 cached (45 via executed-code match) (~1246.7s CPU saved), 2 to run
  PASS viewer/test/start-problems.test.js (2.2s) [1/2]
  PASS viewer/test/app-hub-delivery.test.js (13.9s) [2/2]
[cache] viewer-node: 2 passed, 0 failed, 142 cached
```

`earlier picker-selected viewer Node run`

```text
exit 1
[cache] viewer-node: 1/144 cached (1 via executed-code match) (~0.3s CPU saved), 143 to run
  PASS viewer/test/report-default.test.js (0.2s) [1/143]
  PASS viewer/test/app-activity.test.js (0.2s) [2/143]
  PASS viewer/test/app-comparison-verifier-delivery.test.js (0.2s) [3/143]
  PASS viewer/test/app-kimi-hub.test.js (0.2s) [4/143]
  PASS viewer/test/app-openrouter-hub.test.js (0.2s) [5/143]
  PASS viewer/test/start-problems.test.js (2.5s) [6/143]
  FAIL viewer/test/app-hub-planning-typing.test.js (exit 1, 48.6s) [7/143]
ok 53 - live hub keeps transferred receipt uncertain while later identical chat is delivered
  ---
  duration_ms: 347.399406
  type: 'test'
  ...
# {"manual_ops":["acquire","batch","release"],"first_submit":"d45727ad-36de-498c-9c2b-d8c00fab94ec","pause_refused":"11dddb16-6af8-41b2-9b14-8ee1521e1972","later_settled":"11dddb16-6af8-41b2-9b14-8ee1521e1972","later_settled_ms":297.12,"old_reply_ms":299.33,"old_held":"d45727ad-36de-498c-9c2b-d8c00fab94ec"}
# Subtest: legacy worker retries a typing refusal using the same reservation
ok 54 - legacy worker retries a typing refusal using the same reservation
  ---
  duration_ms: 10.17556
  type: 'test'
  ...
# Subtest: manual transfer reconciliation does not reserve a later queue entry
ok 55 - manual transfer reconciliation does not reserve a later queue entry
  ---
  duration_ms: 5.506122
  type: 'test'
  ...
# Subtest: a proven no-effect typing refusal can migrate when its lead ends
ok 56 - a proven no-effect typing refusal can migrate when its lead ends
  ---
  duration_ms: 0.341956
  type: 'test'
  ...
# Subtest: after restart Archive preserves a missing exact receipt and settles later ordinary evidence on the same pane
ok 57 - after restart Archive preserves a missing exact receipt and settles later ordinary evidence on the same pane
  ---
  duration_ms: 36.116973
  type: 'test'
  ...
# restart Archive and callbacks: [["old","uncertain"],["other-pane","uncertain"],["later","delivered"]], receipt lookups=["submit-old"], 10.58 ms
1..57
# tests 57
# suites 0
# pass 56
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 48598.588244
  PASS viewer/test/app-native-pilot.test.js (52.3s) [8/143]
  PASS viewer/test/project-lead.test.js (79.4s) [9/143]
  PASS viewer/test/app-codex-missed-turn-end.test.js (40.4s) [10/143]
  PASS viewer/test/app-comparison-publication-integration.test.js (40.2s) [11/143]
  PASS viewer/test/app-base-switch.test.js (100.2s) [12/143]
  PASS viewer/test/app-round-start.test.js (32.5s) [13/143]
  PASS viewer/test/app-packages.test.js (13.7s) [14/143]
  PASS viewer/test/app-project-schedule-e2e.test.js (25.8s) [15/143]
  PASS viewer/test/app-snapshot.test.js (28.0s) [16/143]
  PASS viewer/test/app-follow-through-consent.test.js (14.7s) [17/143]
  PASS viewer/test/app-hub.test.js (12.7s) [18/143]
  PASS viewer/test/app-new-thread.test.js (18.5s) [19/143]
  FAIL viewer/test/app-quiet.test.js (exit 1, 18.2s) [20/143]
    1..3
ok 116 - old ended lead card reports only a queued lead outside restart hold
  ---
  duration_ms: 44.839523
  type: 'test'
  ...
# Subtest: old recovered and limited agents and current cards keep their state
ok 117 - old recovered and limited agents and current cards keep their state
  ---
  duration_ms: 13.0385
  type: 'test'
  ...
# Subtest: old cards in archived or handed-off threads wait until reopened
    # Subtest: archived
    ok 1 - archived
      ---
      duration_ms: 15.337853
      type: 'test'
      ...
    # Subtest: handed_off
    ok 2 - handed_off
      ---
      duration_ms: 12.833868
      type: 'test'
      ...
    1..2
ok 118 - old cards in archived or handed-off threads wait until reopened
  ---
  duration_ms: 28.789876
  type: 'test'
  ...
1..118
# tests 171
# suites 0
# pass 170
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 18161.246357
  PASS viewer/test/app-new-stub.test.js (14.4s) [21/143]
  PASS viewer/test/app-comparison-launch-integration.test.js (17.3s) [22/143]
  PASS viewer/test/app-settings.test.js (17.2s) [23/143]
  PASS viewer/test/app-hub-delivery.test.js (17.2s) [24/143]
...
  PASS viewer/test/app-lead-list.test.js (0.3s) [135/143]
  PASS viewer/test/app-thread-storage.test.js (0.4s) [136/143]
  PASS viewer/test/app-queue-watchdog.test.js (0.5s) [137/143]
  PASS viewer/test/app-project-schedule.test.js (0.3s) [138/143]
  PASS viewer/test/app-lead-receipt-limits.test.js (0.4s) [139/143]
  PASS viewer/test/project-lead-known-paths.test.js (0.3s) [140/143]
  PASS viewer/test/app-kimi-archive.test.js (0.3s) [141/143]
  PASS viewer/test/app-session-history.test.js (0.3s) [142/143]
  PASS viewer/test/app-rounds.test.js (0.2s) [143/143]
[cache] viewer-node: 141 passed, 2 failed, 1 cached
```

`npm --prefix viewer test -- test/app-hub-planning-typing.test.js`

```text
exit 0
# Subtest: exact transferred receipt preserves the original outside dispatch and refuses stale actions
ok 47 - exact transferred receipt preserves the original outside dispatch and refuses stale actions
  ---
  duration_ms: 1.097034
  type: 'test'
  ...
# Subtest: legacy running state cannot settle an exact transferred submission
ok 48 - legacy running state cannot settle an exact transferred submission
  ---
  duration_ms: 0.304895
  type: 'test'
  ...
# Subtest: a stale thread save cannot revive a transferred attempt or expose its receipt
ok 49 - a stale thread save cannot revive a transferred attempt or expose its receipt
  ---
  duration_ms: 0.403123
  type: 'test'
  ...
# Subtest: first typing batch reaches the machine while an unrelated hub thread lock is held
ok 50 - first typing batch reaches the machine while an unrelated hub thread lock is held
  ---
  duration_ms: 8.482521
  type: 'test'
  ...
# first key while thread lock held: risk=false, admission writes=0, machine arrival=0.51 ms
# first key while thread lock held: risk=true, admission writes=1, machine arrival=1.58 ms
# Subtest: archive retains only the admitted exact attempt while a manual reply is held
ok 51 - archive retains only the admitted exact attempt while a manual reply is held
  ---
  duration_ms: 8.5868
  type: 'test'
  ...
# Archive committed in 3.38 ms while manual reply was held; exact submit retained, paused-submit outside fence
# Subtest: a transferred in-flight receipt frees the slot for later identical chat
ok 52 - a transferred in-flight receipt frees the slot for later identical chat
  ---
  duration_ms: 39.238365
  type: 'test'
  ...
# Subtest: live hub keeps transferred receipt uncertain while later identical chat is delivered
ok 53 - live hub keeps transferred receipt uncertain while later identical chat is delivered
  ---
  duration_ms: 229.140524
  type: 'test'
  ...
# {"manual_ops":["acquire","batch","release"],"first_submit":"e655e511-8fc2-4edf-bf6f-5d1f601c7792","pause_refused":"0cc85089-963d-4cdd-84f2-bddd37cd4baf","later_settled":"0cc85089-963d-4cdd-84f2-bddd37cd4baf","later_settled_ms":215.79,"old_reply_ms":217.68,"old_held":"e655e511-8fc2-4edf-bf6f-5d1f601c7792"}
# Subtest: legacy worker retries a typing refusal using the same reservation
ok 54 - legacy worker retries a typing refusal using the same reservation
  ---
  duration_ms: 8.255005
  type: 'test'
  ...
# Subtest: manual transfer reconciliation does not reserve a later queue entry
ok 55 - manual transfer reconciliation does not reserve a later queue entry
  ---
  duration_ms: 3.785071
  type: 'test'
  ...
# Subtest: a proven no-effect typing refusal can migrate when its lead ends
ok 56 - a proven no-effect typing refusal can migrate when its lead ends
  ---
  duration_ms: 0.200855
  type: 'test'
  ...
# Subtest: after restart Archive preserves a missing exact receipt and settles later ordinary evidence on the same pane
ok 57 - after restart Archive preserves a missing exact receipt and settles later ordinary evidence on the same pane
  ---
  duration_ms: 30.881155
  type: 'test'
  ...
# restart Archive and callbacks: [["old","uncertain"],["other-pane","uncertain"],["later","delivered"]], receipt lookups=["submit-old"], 7.78 ms
1..57
# tests 57
# suites 0
# pass 57
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 39517.079617
```

`npm --prefix viewer test -- test/app-quiet.test.js`

```text
exit 0
      duration_ms: 12.218026
      type: 'test'
      ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"startup","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"startup","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:25:00.000Z","session":"wc-stall-worker","reason":"startup","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"stall","at":"1970-01-01T00:25:00.000Z","session":"wc-stall-worker","reason":"startup","step":2,"outcome":"stopped"}
    # Subtest: startup
    ok 4 - startup
      ---
      duration_ms: 13.148721
      type: 'test'
      ...
    1..4
ok 115 - old held helpers start a fresh stall and get the full five minutes
  ---
  duration_ms: 52.806038
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-lead","reason":"ended","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-lead","reason":"ended","step":2,"outcome":"card"}
# Subtest: old ended lead card reports only a queued lead outside restart hold
    # Subtest: waiting
    ok 1 - waiting
      ---
      duration_ms: 9.412956
      type: 'test'
      ...
    # Subtest: restart hold
    ok 2 - restart hold
      ---
      duration_ms: 9.230044
      type: 'test'
      ...
    # Subtest: no message
    ok 3 - no message
      ---
      duration_ms: 8.465317
      type: 'test'
      ...
    1..3
ok 116 - old ended lead card reports only a queued lead outside restart hold
  ---
  duration_ms: 27.554664
  type: 'test'
  ...
# Subtest: old recovered and limited agents and current cards keep their state
ok 117 - old recovered and limited agents and current cards keep their state
  ---
  duration_ms: 8.692144
  type: 'test'
  ...
# Subtest: old cards in archived or handed-off threads wait until reopened
    # Subtest: archived
    ok 1 - archived
      ---
      duration_ms: 9.099583
      type: 'test'
      ...
    # Subtest: handed_off
    ok 2 - handed_off
      ---
      duration_ms: 14.796041
      type: 'test'
      ...
    1..2
ok 118 - old cards in archived or handed-off threads wait until reopened
  ---
  duration_ms: 24.225258
  type: 'test'
  ...
1..118
# tests 171
# suites 0
# pass 171
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 15128.055441
```

## Limits

The user-facing page and Archive call sites belong to T6 and T5 respectively. The gated restart wake test substitutes the existing reconciliation function and does not exercise T5's pending field writer. The restart test interrupts the hub immediately after the attempt file is published before POST, and separately simulates a lost reply after the fake machine accepted the POST; both reopen the same state sequentially. These tests do not run a real installer. Mutation checks disabled each added behavior, observed its test fail, and restored the code.

## Choices

- `start-problems.js`: line IDs encode the machine/provider pair as base64url JSON; a card body joins its line text and detail with newlines.
- `start-problems.js`: when waiting sessions report different causes for the same AI and machine, the last row supplies its single visible line while the dismissal signature includes every distinct cause.
- `start-problems.js`: a lone gated restart gets the lead title; mixed roles get the agents title.
- `harness-update.js`: a directly requested tick processes only the named machine/provider, while periodic ticks carry all open requests and daily work.
- `harness-update.js`: a persisted `request_result` distinguishes a manual failure shown on a card from a daily scheduler result.
- `harness-update.js` and `hub.js`: coalesce concurrent requests and retries in memory; persisted request and job state handle restart recovery. Background errors log only their type to avoid logging machine response contents.
- Tests: use `MachineService.status()` with controlled probes, fake machine install responses, a substituted gated reconciliation callback and a scoped atomic-rename interruption for the pre-POST restart.
