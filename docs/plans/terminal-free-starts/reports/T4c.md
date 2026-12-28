# T4c — start-problem card and requested updates

Status: **in progress**. The lead's answer is pending on how gated-restart `extra` problems remain authoritative across unrelated refreshes; the current code must not be treated as complete until that is settled.

| Work item | Evidence |
|---|---|
| 1 | `viewer/app/start-problems.js:81`, `viewer/app/sessions.js:1308`, `viewer/app/planning.js:427` |
| 2 | `viewer/app/start-problems.js:81`, `viewer/app/start-problems.js:131`; gated retention question remains open. |
| 3 | `viewer/app/start-problems.js:93`, `viewer/app/sessions.js:1307` |
| 4 | `viewer/app/start-problems.js:95` |
| 5 | `viewer/app/start-problems.js:102`, `viewer/app/start-problems.js:110` |
| 6 | `viewer/app/threads.js:1363`, `viewer/app/hub.js:670` |
| 7 | `viewer/app/harness-update.js:18`, `viewer/app/harness-update.js:51`, `viewer/app/harness-update.js:132` |
| 8 | `viewer/app/harness-update.js:92`, `viewer/app/harness-update.js:140` |
| 9 | `viewer/app/harness-update.js:39`, `viewer/app/harness-update.js:66` |
| 10 | `viewer/app/sessions.js:1308`; conversation checks below. |
| 11 | `viewer/app/harness-update.js:14`; existing Settings tests in the required validation. |

| Test item | Evidence and limits |
|---|---|
| 1 | `viewer/test/start-problems.test.js:1147`, `viewer/test/start-problems.test.js:1241`, `viewer/test/start-problems.test.js:158` |
| 2 | `viewer/test/start-problems.test.js:935` |
| 3 | `viewer/test/start-problems.test.js:158` |
| 4 | `viewer/test/start-problems.test.js:1180` |
| 5 | `viewer/test/start-problems.test.js:840` |
| 6 | `viewer/test/start-problems.test.js:885`, `viewer/test/start-problems.test.js:1241` |
| 7 | `viewer/test/app-harnesses.test.js:537`, `viewer/test/app-harnesses.test.js:556`, `viewer/test/start-problems.test.js:1079`, `viewer/test/start-problems.test.js:1113`, `viewer/test/start-problems.test.js:1277` |
| 8 | `viewer/test/start-problems.test.js:1030` — transport loss before delivery or after fake machine acceptance, with a new hub on the same state. |
| 9 | `viewer/test/start-problems.test.js:840`; persistence of a gated extra through a separate refresh remains open. |
| 10 | `viewer/test/start-problems.test.js:1217` |
| Planning | `viewer/test/start-problems.test.js:487` |

The page line fields are `id`, `provider`, `machine`, `text`, `action`, `state`, and `detail`. The `id` is a stable base64url encoding of JSON `[machine, provider]`. Update press: `{ "action": "update", "value": "<id>" }`; retry: `{ "action": "try-again" }`; dismissal uses the existing card dismiss route. Example line: `{ "id": "WyJodWIiLCJncHQiXQ", "provider": "gpt", "machine": "hub", "text": "Codex on hub is 0.170.0. Agents need 0.178.0 or newer.", "action": "update", "state": null, "detail": null }`.

T5 calls `await require('./start-problems.js').syncCard(hub, thread, { extra: problems })` under the thread lock before its thread save. `problems` has the same shape as `waiting_problems`. For Archive it calls `require('./start-problems.js').closeForArchive(thread)` before the existing archive save. The extra retention/clearing contract is awaiting the lead's answer.

## Validation so far

The five-file command below predates the latest small changes and must be rerun on the final commit. The picker-selected Node run was on an earlier commit and failed in two files outside the owned tests; its runner retained only their trailing output, so the failing assertions are not present. Each file passed when rerun alone. No browser suite was run.

`npm --prefix viewer test -- test/start-problems.test.js test/app-harnesses.test.js test/app-signin-diagnosis.test.js test/app-balancer.test.js test/app-native-special.test.js`

```text
exit 0
ok 122 - card press routes retry after releasing the thread lock
  ---
  duration_ms: 36.444941
  type: 'test'
  ...
# Subtest: card lines explain each machine-observed problem and its action
ok 123 - card lines explain each machine-observed problem and its action
  ---
  duration_ms: 23.172315
  type: 'test'
  ...
# Subtest: update and dismiss use the card route and coalesce presses
ok 124 - update and dismiss use the card route and coalesce presses
  ---
  duration_ms: 28.014992
  type: 'test'
  ...
# Subtest: requested install reconciles a hub restart before and after the machine receives it
ok 125 - requested install reconciles a hub restart before and after the machine receives it
  ---
  duration_ms: 21.161668
  type: 'test'
  ...
# Subtest: requested updates isolate machines, wait offline and consume unmanaged installs
ok 126 - requested updates isolate machines, wait offline and consume unmanaged installs
  ---
  duration_ms: 14.161663
  type: 'test'
  ...
# Subtest: failed and still-old requested installs can be requested again
ok 127 - failed and still-old requested installs can be requested again
  ---
  duration_ms: 15.771108
  type: 'test'
  ...
# Subtest: one card follows a lead and helpers until the final wait ends
ok 128 - one card follows a lead and helpers until the final wait ends
  ---
  duration_ms: 26.837885
  type: 'test'
  ...
# Subtest: native problems replace a terminal sign-in card and do not reopen it on retry
ok 129 - native problems replace a terminal sign-in card and do not reopen it on retry
  ---
  duration_ms: 17.658569
  type: 'test'
  ...
# Subtest: assistant and project lead waits post cards in their own conversations
ok 130 - assistant and project lead waits post cards in their own conversations
  ---
  duration_ms: 15.511031
  type: 'test'
  ...
# Subtest: two retry presses start every waiting session once
ok 131 - two retry presses start every waiting session once
  ---
  duration_ms: 134.208181
  type: 'test'
  ...
# Subtest: one update press does not run daily installs on other machines
ok 132 - one update press does not run daily installs on other machines
  ---
  duration_ms: 9.417964
  type: 'test'
  ...
# Subtest: update state reaches every thread waiting on the same machine and AI
ok 133 - update state reaches every thread waiting on the same machine and AI
  ---
  duration_ms: 40.767492
  type: 'test'
  ...
1..133
# tests 157
# suites 0
# pass 157
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 12828.172915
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
exit 1
  PASS viewer/test/app-comparison-fallback.test.js (4.4s) [65/143]
  PASS viewer/test/app-idle-backstop.test.js (4.2s) [66/143]
  PASS viewer/test/app-comparison-launch.test.js (4.3s) [67/143]
  PASS viewer/test/app-project-follow.test.js (3.3s) [68/143]
  PASS viewer/test/char-hub-dispatch.test.js (4.3s) [69/143]
  PASS viewer/test/app-project-schedule-delivery.test.js (3.7s) [70/143]
  PASS viewer/test/app-edit-stub.test.js (2.0s) [71/143]
  PASS viewer/test/app-gallery.test.js (3.2s) [72/143]
  PASS viewer/test/app-done-gate.test.js (3.5s) [73/143]
  PASS viewer/test/app-session-meta.test.js (3.2s) [74/143]
  PASS viewer/test/app-hub-runtime.test.js (3.0s) [75/143]
  PASS viewer/test/app-harnesses.test.js (3.3s) [76/143]
  PASS viewer/test/app-report-retry.test.js (3.6s) [77/143]
  PASS viewer/test/app-follow-up-reservation.test.js (2.8s) [78/143]
  PASS viewer/test/app-terminal-typing-integration.test.js (1.8s) [79/143]
  PASS viewer/test/app-asides.test.js (2.3s) [80/143]
  PASS viewer/test/app-durable-delivery-admission.test.js (3.2s) [81/143]
  PASS viewer/test/app-designer-revision.test.js (2.7s) [82/143]
  PASS viewer/test/app-handoff-import.test.js (2.6s) [83/143]
  PASS viewer/test/project-board.test.js (2.0s) [84/143]
  PASS viewer/test/app-planning-approval.test.js (3.0s) [85/143]
  PASS viewer/test/app-agy-cold-restart.test.js (2.2s) [86/143]
  PASS viewer/test/app-auto-merge.test.js (2.8s) [87/143]
  PASS viewer/test/app-lessons.test.js (1.7s) [88/143]
  PASS viewer/test/app-lead-succession-init.test.js (2.9s) [89/143]
  PASS viewer/test/app-follow-through.test.js (2.7s) [90/143]
  PASS viewer/test/app-usage.test.js (2.8s) [91/143]
  PASS viewer/test/app-thread-list.test.js (1.7s) [92/143]
  PASS viewer/test/app-scan-hot-paths.test.js (2.8s) [93/143]
  PASS viewer/test/project-lead-attachment-history.test.js (2.4s) [94/143]
  PASS viewer/test/app-verification-options.test.js (2.0s) [95/143]
  PASS viewer/test/app-remove-project.test.js (2.3s) [96/143]
  PASS viewer/test/multi-repo-projects.test.js (2.4s) [97/143]
  PASS viewer/test/app-handoff-restart.test.js (2.3s) [98/143]
  PASS viewer/test/app-lessons-history.test.js (0.9s) [99/143]
  PASS viewer/test/app-project-delegation-ui.test.js (1.2s) [100/143]
  PASS viewer/test/app-archive-confirmed-gaps.test.js (1.9s) [101/143]
  PASS viewer/test/app-project-lead-helpers.test.js (1.9s) [102/143]
  PASS viewer/test/app-project-follow-delivery.test.js (1.9s) [103/143]
  PASS viewer/test/app-pr-ci-wait.test.js (1.1s) [104/143]
  PASS viewer/test/app-archive-confirmed.test.js (1.8s) [105/143]
  PASS viewer/test/app-shared-tools-setting.test.js (1.7s) [106/143]
  PASS viewer/test/app-repo-law.test.js (1.5s) [107/143]
  PASS viewer/test/app-restart-queue.test.js (1.7s) [108/143]
  PASS viewer/test/app-post-verify.test.js (1.9s) [109/143]
  PASS viewer/test/app-comparison-workflow-integration.test.js (1.6s) [110/143]
  PASS viewer/test/app-aside-retirement-integration.test.js (0.9s) [111/143]
  PASS viewer/test/app-internal-agents.test.js (1.4s) [112/143]
  PASS viewer/test/app-machines.test.js (1.3s) [113/143]
  PASS viewer/test/app-lead-messages.test.js (1.7s) [114/143]
  PASS viewer/test/app-restart-routing.test.js (1.3s) [115/143]
  PASS viewer/test/app-merged.test.js (0.8s) [116/143]
  PASS viewer/test/app-gallery-recovery.test.js (0.6s) [117/143]
  PASS viewer/test/app-compaction.test.js (1.3s) [118/143]
  PASS viewer/test/graph-auto-layout.test.js (0.8s) [119/143]
  PASS viewer/test/app-try.test.js (0.7s) [120/143]
  PASS viewer/test/project-lead-memory.test.js (1.1s) [121/143]
  PASS viewer/test/app-slug.test.js (1.0s) [122/143]
  PASS viewer/test/app-message-start-recovery.test.js (1.0s) [123/143]
  PASS viewer/test/app-kimi-settings.test.js (0.9s) [124/143]
  PASS viewer/test/app-auto-update.test.js (0.5s) [125/143]
  PASS viewer/test/app-permit.test.js (0.5s) [126/143]
  PASS viewer/test/app-lead-succession-routing.test.js (0.9s) [127/143]
  PASS viewer/test/app-codex-stop.test.js (0.7s) [128/143]
  PASS viewer/test/app-reach.test.js (0.5s) [129/143]
  PASS viewer/test/app-succession-policy.test.js (0.7s) [130/143]
  PASS viewer/test/app-signin-diagnosis.test.js (0.7s) [131/143]
  PASS viewer/test/project-lead-handoffs.test.js (0.5s) [132/143]
  PASS viewer/test/app-follow-through-quota.test.js (0.5s) [133/143]
  PASS viewer/test/app-check-card.test.js (0.2s) [134/143]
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

## Not yet checked

The gated restart's extra-problem lifetime needs the lead and T5 to agree its authoritative storage. The full required test matrix has not yet been independently audited against every row of the brief. No browser test or live machine/account action was run.

## Choices

- `start-problems.js`: stable line IDs encode the machine/provider pair with base64url JSON.
- `harness-update.js`: one directly requested tick is restricted to the selected machine/provider; periodic ticks remain unrestricted.
- `harness-update.js`: background refresh errors log the error type only, to avoid logging machine response contents.
- Tests: controlled machine status is generated through `MachineService.status()`; install job responses are fake and restart tests reuse the state directory sequentially.
