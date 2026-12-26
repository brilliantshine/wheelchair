# T5a: Agent rules for stuck agents

## Changes

- `protocol/app/lead.md`: permits stopping helpers as specified; replaces the quiet nudge and failed-turn instructions with the stuck notice and preserves role restart rules; updates app-owned card names.
- `protocol/app/sub-lead.md`: replaces the same notices, retaining the restart rules.
- `protocol/app/cards.md`: names the current app cards and includes the stuck notice in its message routing description.
- `protocol/app/cards-lead.md`: replaces the retired system-card and quiet-card descriptions; resolve points to its `needs` owner.
- `viewer/test/protocol-rules.test.js`: adds the three requested regression checks.

## Cause

The role and card rules still encoded the retired stall-card and nudge workflow in `protocol/app/lead.md`, `sub-lead.md`, `cards.md` and `cards-lead.md`; updating their owning protocol text gives new sessions the recovery contract.

## Retired protocol statements corrected

- `lead.md`: a lead could stop only sessions its role started; the app owned stuck and Sessions ended cards; a quiet starter nudge called for messaging or replacing; a failed turn required a carry-on message and another failure before replacement.
- `sub-lead.md`: the same quiet-nudge and failed-turn instructions.
- `cards.md`: app cards included startup-stuck and Sessions ended; the message-routing list named child turn-failure notices instead of stuck notices.
- `cards-lead.md`: startup-stuck and quiet cards had special dismissal/closure rules; app cards included stuck and Sessions ended in the resolve restriction.

## Handoff to T5: out-of-scope descriptions made stale by the Spec

- `docs/guide/threads.md:72`: stuck count includes startup and quiet-screen alerts and gives old question-chain quiet exclusions.
- `docs/guide/threads.md:112`: the queue can display a delayed label.
- `docs/guide/threads.md:128-138`: old five-minute activity definition, stuck-screen card, manual picker handling, repeated card and stalled-queue watchdog card.
- `docs/guide/threads.md:154-158`: bounded Enter retries, missed-message and stuck-screen cards, and manual dismissal guidance.
- `docs/guide/threads.md:260,314`: stopped-lead controls and failed-start card need to describe the Restart lead card.
- `docs/guide/README.md:20,22`: index describes the retired stuck-screen and missed-message card workflows.
- `docs/guide/cards.md:37`: startup hold and stuck needs-card description.
- `docs/guide/assistant-and-project-lead.md:43`: stalled notices include retired stall and quiet categories.
- `docs/guide/agents-and-models.md:41`: usage-limit guidance needs the helper replacement and lead Restart card cases.
- `viewer/AGENTS.md:45`: delivery checks own stuck-screen cards; its `quiet.js` entry describes the old quiet-turn system card.
- `viewer/app/API.md:300-306`: old quiet fields and ladder; `:320` includes delayed delivery status; `:324` says the stuck-screen card handles the picker. Roster and restart/card routes also need the Spec 8 updates.
- Guide `Source:` references need the Spec's remapping pass. T5 owns these files; they were not edited here.

## Test mapping

| Brief test | Test name and file |
|---|---|
| 1 | `lead may stop any helper under the recovery rule`, `viewer/test/protocol-rules.test.js` |
| 2 | `lead and sub-lead follow the stuck notice recovery rule`, `viewer/test/protocol-rules.test.js` |
| 3 | `app card rules name current cards and retire Sessions ended`, `viewer/test/protocol-rules.test.js` |

Each new test was run against a deliberately broken matching rule, failed, and the original text was restored before validation. No existing tests were changed or removed.

## Choices

- `cards.md`: list the three app cards there, with closure owned by `cards-lead.md` as its existing pointer specifies.
- `cards.md`: replace the child turn-failure notice in the routing list with `is stuck`, retaining the separate session-ended notice.
- Test 3: scan every Markdown file in `protocol/app` for the retired card name, rather than checking only the four edited files.
- Picker coverage: run the selected viewer Node and machine suites, which exercise protocol rules and their loading; the picker's unrelated broad browser, test-support, sensitivity, codex, install and helper suites are outside this text-only area.

## Validation

`npm --prefix viewer test -- test/protocol-rules.test.js`

```text
exit 0
ok 86 - plan template names the Owners list
  ---
  duration_ms: 0.148555
  type: 'test'
  ...
# Subtest: mapping traces changed state and records untraced dependencies
ok 87 - mapping traces changed state and records untraced dependencies
  ---
  duration_ms: 0.252344
  type: 'test'
  ...
# Subtest: MAP template places reader and unchecked prompts in their sections
ok 88 - MAP template places reader and unchecked prompts in their sections
  ---
  duration_ms: 0.539584
  type: 'test'
  ...
# Subtest: planning resolves unchecked dependencies before review and on revision
ok 89 - planning resolves unchecked dependencies before review and on revision
  ---
  duration_ms: 1.433588
  type: 'test'
  ...
# Subtest: mechanics review checks handoffs and default-on automation
ok 90 - mechanics review checks handoffs and default-on automation
  ---
  duration_ms: 0.47476
  type: 'test'
  ...
# Subtest: check once built limits deferred handoff evidence
ok 91 - check once built limits deferred handoff evidence
  ---
  duration_ms: 0.273935
  type: 'test'
  ...
# Subtest: testing standard covers failed allocations and overlapping payloads
ok 92 - testing standard covers failed allocations and overlapping payloads
  ---
  duration_ms: 0.474279
  type: 'test'
  ...
# Subtest: worker and verifier point risky test judgments to the standard
ok 93 - worker and verifier point risky test judgments to the standard
  ---
  duration_ms: 0.542419
  type: 'test'
  ...
# Subtest: thread branch rules use the current branch and name stub branches
ok 94 - thread branch rules use the current branch and name stub branches
  ---
  duration_ms: 1.762028
  type: 'test'
  ...
# Subtest: lead may stop any helper under the recovery rule
ok 95 - lead may stop any helper under the recovery rule
  ---
  duration_ms: 0.963858
  type: 'test'
  ...
# Subtest: lead and sub-lead follow the stuck notice recovery rule
ok 96 - lead and sub-lead follow the stuck notice recovery rule
  ---
  duration_ms: 0.993965
  type: 'test'
  ...
# Subtest: app card rules name current cards and retire Sessions ended
ok 97 - app card rules name current cards and retire Sessions ended
  ---
  duration_ms: 1.698866
  type: 'test'
  ...
1..97
# tests 97
# suites 0
# pass 97
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 238.609762
```

`node test-support/pick-tests.js --base 147b75168303fee999883eb05a5103b94b6ab4a8`

```text
exit 0
node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node
node test-support/supervised-run.js --timeout-ms 3600000 --label viewer-browser -- node test-support/cached-run.js --suite viewer-browser
node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine
node test-support/supervised-run.js --timeout-ms 600000 --label test-support -- node test-support/cached-run.js --suite test-support
node test-support/supervised-run.js --timeout-ms 600000 --label sensitivity -- node test-support/cached-run.js --suite sensitivity
node test-support/supervised-run.js --timeout-ms 600000 --label codex -- node test-support/cached-run.js --suite codex
node test-support/supervised-run.js --timeout-ms 600000 --label install -- node test-support/cached-run.js --suite install
node test-support/supervised-run.js --timeout-ms 600000 --label sudo-helper -- node test-support/cached-run.js --suite sudo-helper
node test-support/supervised-run.js --timeout-ms 600000 --label secret-helper -- node test-support/cached-run.js --suite secret-helper
```

`node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node`

```text
exit 0
  PASS viewer/test/app-harnesses.test.js (3.6s) [82/160]
  PASS viewer/test/app-hub-runtime.test.js (3.4s) [83/160]
  PASS viewer/test/app-gallery.test.js (3.6s) [84/160]
  PASS viewer/test/app-archive-confirmed-gaps.test.js (2.0s) [85/160]
  PASS viewer/test/routes.test.js (3.5s) [86/160]
  PASS viewer/test/app-remove-project.test.js (2.4s) [87/160]
  PASS viewer/test/app-planning-approval.test.js (3.3s) [88/160]
  PASS viewer/test/app-project-follow.test.js (3.3s) [89/160]
  PASS viewer/test/app-lead-succession-init.test.js (2.1s) [90/160]
  PASS viewer/test/app-scan-hot-paths.test.js (2.8s) [91/160]
  PASS viewer/test/app-project-lead-helpers.test.js (1.8s) [92/160]
  PASS viewer/test/app-auto-merge.test.js (2.8s) [93/160]
  PASS viewer/test/app-usage.test.js (2.7s) [94/160]
  PASS viewer/test/app-post-verify.test.js (1.7s) [95/160]
  PASS viewer/test/app-handoff-restart.test.js (2.3s) [96/160]
  PASS viewer/test/theme.test.js (1.5s) [97/160]
  PASS viewer/test/app-designer-revision.test.js (2.6s) [98/160]
  PASS viewer/test/app-follow-up-reservation.test.js (2.8s) [99/160]
  PASS viewer/test/app-handoff-import.test.js (2.1s) [100/160]
  PASS viewer/test/multi-repo-projects.test.js (2.5s) [101/160]
  PASS viewer/test/project-lead-attachment-history.test.js (2.4s) [102/160]
  PASS viewer/test/app-lead-messages.test.js (1.7s) [103/160]
  PASS viewer/test/app-verification-options.test.js (2.0s) [104/160]
  PASS viewer/test/app-asides.test.js (2.3s) [105/160]
  PASS viewer/test/app-repo-law.test.js (1.3s) [106/160]
  PASS viewer/test/app-diagram-sensitivity.test.js (1.9s) [107/160]
  PASS viewer/test/project-board.test.js (2.1s) [108/160]
  PASS viewer/test/app-documents.test.js (2.5s) [109/160]
  PASS viewer/test/app-openrouter-settings.test.js (2.1s) [110/160]
  PASS viewer/test/app-internal-agents.test.js (1.5s) [111/160]
  PASS viewer/test/app-edit-stub.test.js (2.3s) [112/160]
  PASS viewer/test/app-comparison-workflow-integration.test.js (1.6s) [113/160]
  PASS viewer/test/app-restart-queue.test.js (1.7s) [114/160]
  PASS viewer/test/app-agy-cold-restart.test.js (2.4s) [115/160]
  PASS viewer/test/app-project-follow-delivery.test.js (1.7s) [116/160]
  PASS viewer/test/app-session-history.test.js (0.3s) [117/160]
  PASS viewer/test/app-lessons.test.js (1.9s) [118/160]
  PASS viewer/test/app-machines.test.js (1.7s) [119/160]
  PASS viewer/test/app-thread-list.test.js (2.0s) [120/160]
  PASS viewer/test/app-archive-confirmed.test.js (1.9s) [121/160]
  PASS viewer/test/app-restart-routing.test.js (1.2s) [122/160]
  PASS viewer/test/project-lead-memory.test.js (1.2s) [123/160]
  PASS viewer/test/app-shared-tools-setting.test.js (1.6s) [124/160]
  PASS viewer/test/app-terminal-typing-integration.test.js (1.3s) [125/160]
  PASS viewer/test/app-message-start-recovery.test.js (1.0s) [126/160]
  PASS viewer/test/app-compaction.test.js (1.4s) [127/160]
  PASS viewer/test/app-comparison-verifier-delivery.test.js (0.3s) [128/160]
  PASS viewer/test/background-completion.test.js (1.5s) [129/160]
  PASS viewer/test/app-project-tools.test.js (1.4s) [130/160]
  PASS viewer/test/app-comparisons.test.js (1.0s) [131/160]
  PASS viewer/test/app-lead-succession-routing.test.js (1.3s) [132/160]
  PASS viewer/test/background.test.js (0.8s) [133/160]
  PASS viewer/test/pages-r3.test.js (1.3s) [134/160]
  PASS viewer/test/app-thread-helpers.test.js (1.2s) [135/160]
  PASS viewer/test/app-project-delegation-ui.test.js (2.0s) [136/160]
  PASS viewer/test/app-pr-ci-wait.test.js (1.5s) [137/160]
  PASS viewer/test/app-slug.test.js (1.5s) [138/160]
  PASS viewer/test/app-aside-retirement-integration.test.js (1.4s) [139/160]
  PASS viewer/test/app-lessons-history.test.js (1.6s) [140/160]
  PASS viewer/test/pi-chat-coordinates.test.js (0.8s) [141/160]
  PASS viewer/test/app-kimi-settings.test.js (1.4s) [142/160]
  PASS viewer/test/app-succession-policy.test.js (1.0s) [143/160]
  PASS viewer/test/app-codex-stop.test.js (1.0s) [144/160]
  PASS viewer/test/app-kept-files.test.js (1.0s) [145/160]
  PASS viewer/test/app-try.test.js (1.0s) [146/160]
  PASS viewer/test/app-merged.test.js (1.1s) [147/160]
  PASS viewer/test/app-gallery-recovery.test.js (1.1s) [148/160]
  PASS viewer/test/app-signin-diagnosis.test.js (1.0s) [149/160]
  PASS viewer/test/project-lead-handoffs.test.js (0.9s) [150/160]
  PASS viewer/test/app-auto-update.test.js (0.9s) [151/160]
  PASS viewer/test/app-message-start.test.js (1.0s) [152/160]
  PASS viewer/test/app-permit.test.js (1.0s) [153/160]
  PASS viewer/test/app-follow-through-quota.test.js (1.0s) [154/160]
  PASS viewer/test/app-queue-watchdog.test.js (0.9s) [155/160]
  PASS viewer/test/app-openrouter-usage.test.js (0.8s) [156/160]
  PASS viewer/test/app-reach.test.js (1.1s) [157/160]
  PASS viewer/test/app-lead-receipt-limits.test.js (0.8s) [158/160]
  PASS viewer/test/app-mockup-access.test.js (0.8s) [159/160]
  PASS viewer/test/app-thread-storage.test.js (0.7s) [160/160]
[cache] viewer-node: 160 passed, 0 failed, 53 cached
```

`node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine`

```text
exit 1
ok 14 - restart from durable acceptance before launch and again after durable readiness
  ---
  duration_ms: 1158.05986
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40923
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=16 outcome=failure
# Subtest: service fixture close stops listener before draining held startup and restores env
ok 15 - service fixture close stops listener before draining held startup and restores env
  ---
  duration_ms: 230.416683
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
# duration_ms 20259.781339
  PASS machine/test/comparison-runtime.test.js (15.0s) [28/84]
  PASS machine/test/aside-turns.test.js (9.8s) [29/84]
  PASS machine/test/source-bridge.test.js (8.6s) [30/84]
  PASS machine/test/planning-sub-lead.test.js (10.8s) [31/84]
  PASS machine/test/message-start-own-paste.test.js (9.4s) [32/84]
  PASS machine/test/pi-turns.test.js (10.7s) [33/84]
  PASS machine/test/connectors-char.test.js (11.0s) [34/84]
  PASS machine/test/service-journal-relay.test.js (12.9s) [35/84]
  PASS machine/test/kimi-turns.test.js (6.7s) [36/84]
  PASS machine/test/win-service.test.js (108.2s) [37/84]
  PASS machine/test/lead-send-now-evidence.test.js (13.4s) [38/84]
  PASS machine/test/tool-machine-run.test.js (16.1s) [39/84]
  PASS machine/test/project-lead-delegation.test.js (23.6s) [40/84]
  PASS machine/test/assistant.test.js (9.9s) [41/84]
  PASS machine/test/lead-input-s3.test.js (10.9s) [42/84]
  PASS machine/test/native-providers.test.js (12.5s) [43/84]
  PASS machine/test/win-tool-service.test.js (12.2s) [44/84]
  PASS machine/test/comparison-launch.test.js (28.0s) [45/84]
  PASS machine/test/win-forward-service.test.js (16.0s) [46/84]
  PASS machine/test/codex-stop-completion.test.js (7.0s) [47/84]
  PASS machine/test/kimi.test.js (9.0s) [48/84]
  PASS machine/test/upload-source-integration.test.js (10.1s) [49/84]
  PASS machine/test/plan-files.test.js (10.6s) [50/84]
  PASS machine/test/sudo.test.js (6.8s) [51/84]
  PASS machine/test/comparison-exact-entrypoint.test.js (7.3s) [52/84]
  PASS machine/test/service-own-paste.test.js (5.3s) [53/84]
  PASS machine/test/update.test.js (6.2s) [54/84]
  PASS machine/test/session-compaction.test.js (4.2s) [55/84]
  PASS machine/test/tmp-cleanup.test.js (2.7s) [56/84]
  PASS machine/test/name-guard.test.js (2.7s) [57/84]
  PASS machine/test/shared-keys-page.test.js (2.5s) [58/84]
  PASS machine/test/codex-missed-turn-end.test.js (2.9s) [59/84]
  PASS machine/test/comparison-fallback.test.js (2.9s) [60/84]
  PASS machine/test/agy-launch-service.test.js (2.9s) [61/84]
  PASS machine/test/agy-submit-recovery.test.js (2.9s) [62/84]
  PASS machine/test/remediation-r5.test.js (2.3s) [63/84]
  PASS machine/test/report-logs.test.js (2.5s) [64/84]
  PASS machine/test/project-tools-service.test.js (2.2s) [65/84]
  PASS machine/test/project-keys.test.js (1.7s) [66/84]
  PASS machine/test/screen-tools-warning.test.js (2.0s) [67/84]
  PASS machine/test/accounts.test.js (1.5s) [68/84]
  PASS machine/test/sensitivity.test.js (1.7s) [69/84]
  PASS machine/test/connector-s4-observe.test.js (0.3s) [70/84]
  PASS machine/test/internal-agents.test.js (1.1s) [71/84]
  PASS machine/test/package.test.js (1.3s) [72/84]
  PASS machine/test/char-service-branches.test.js (1.6s) [73/84]
  PASS machine/test/idle-backstop.test.js (1.2s) [74/84]
  PASS machine/test/pi-login.test.js (1.4s) [75/84]
  PASS machine/test/lead-terminal.test.js (1.1s) [76/84]
  PASS machine/test/comparison-worker-cleanup.test.js (1.0s) [77/84]
  PASS machine/test/project-mcp.test.js (1.0s) [78/84]
  PASS machine/test/pi.test.js (1.2s) [79/84]
  PASS machine/test/code-submit.test.js (0.9s) [80/84]
  PASS machine/test/pane-target.test.js (0.8s) [81/84]
  PASS machine/test/win-launch.test.js (0.6s) [82/84]
  PASS machine/test/pi-spend.test.js (0.6s) [83/84]
  PASS machine/test/board-relay.test.js (0.8s) [84/84]
[cache] machine: 82 passed, 2 failed, 56 cached
```

`node --test machine/test/commands.test.js`

```text
exit 0
  ...
# machine: screen startup cleanup failed: wcscreen-5d914e637f8d.slice
# machine service listening on 127.0.0.1:37639
# Subtest: aside turn stopped while initial save is pending does not launch run
ok 32 - aside turn stopped while initial save is pending does not launch run
  ---
  duration_ms: 68.009565
  type: 'test'
  ...
# Subtest: cancel kills the process group once and retains truncated partial output
ok 33 - cancel kills the process group once and retains truncated partial output
  ---
  duration_ms: 259.803526
  type: 'test'
  ...
# Subtest: cancel wins even when SIGTERM handler exits zero
ok 34 - cancel wins even when SIGTERM handler exits zero
  ---
  duration_ms: 67.649765
  type: 'test'
  ...
# Subtest: cancel before timeout wins and clears the timeout
ok 35 - cancel before timeout wins and clears the timeout
  ---
  duration_ms: 511.273704
  type: 'test'
  ...
# Subtest: timeout before cancel wins and rejects cancellation
ok 36 - timeout before cancel wins and rejects cancellation
  ---
  duration_ms: 3521.643837
  type: 'test'
  ...
# Subtest: silent cancellation delivers a running tick without new bytes
ok 37 - silent cancellation delivers a running tick without new bytes
  ---
  duration_ms: 354.899601
  type: 'test'
  ...
# Subtest: restart with persisted cancellation delivers tick and recovers cancelled
ok 38 - restart with persisted cancellation delivers tick and recovers cancelled
  ---
  duration_ms: 22.592072
  type: 'test'
  ...
# Subtest: cancel during restart cleanup persists and recovers cancelled
ok 39 - cancel during restart cleanup persists and recovers cancelled
  ---
  duration_ms: 22.782659
  type: 'test'
  ...
# Subtest: cancel validates requests and reconciles terminal entries and history
ok 40 - cancel validates requests and reconciles terminal entries and history
  ---
  duration_ms: 228.598411
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-04beedf2403c.slice
# machine service listening on 127.0.0.1:37253
# Subtest: cancel HTTP route requires hub authorization and returns 200 400 and 409
ok 41 - cancel HTTP route requires hub authorization and returns 200 400 and 409
  ---
  duration_ms: 132.884071
  type: 'test'
  ...
# Subtest: a confirmed Archive fence serializes behind admitted starts, cancels by ledger and group, and refuses later starts
ok 42 - a confirmed Archive fence serializes behind admitted starts, cancels by ledger and group, and refuses later starts
  ---
  duration_ms: 30.38351
  type: 'test'
  ...
1..42
# tests 42
# suites 0
# pass 42
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 12607.335817
```

`node --test machine/test/switch-http.test.js`

```text
exit 0
# machine service listening on 127.0.0.1:37823
# machine service listening on 127.0.0.1:33763
# machine service listening on 127.0.0.1:45381
# machine service listening on 127.0.0.1:33301
# machine service listening on 127.0.0.1:39875
# Subtest: protected switch enforces busy guard, resolves model/effort precedence, and exposes GET /switch/:id
ok 8 - protected switch enforces busy guard, resolves model/effort precedence, and exposes GET /switch/:id
  ---
  duration_ms: 1621.869998
  type: 'test'
  ...
# machine service listening on 127.0.0.1:45741
# machine service listening on 127.0.0.1:36927
# Subtest: Check Once Built: machine restart just after tmux respawn before session state write recovers one respawn and one continuation
ok 9 - Check Once Built: machine restart just after tmux respawn before session state write recovers one respawn and one continuation
  ---
  duration_ms: 807.413763
  type: 'test'
  ...
# machine service listening on 127.0.0.1:46857
# machine service listening on 127.0.0.1:45769
# machine service listening on 127.0.0.1:45545
# Subtest: protected switch refuses launch on unreadable pre-respawn PID and avoids speculative respawn on restart
ok 10 - protected switch refuses launch on unreadable pre-respawn PID and avoids speculative respawn on restart
  ---
  duration_ms: 661.689136
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43727
# machine service listening on 127.0.0.1:38683
# machine service listening on 127.0.0.1:36335
# machine: injected post-respawn disk write error
# Subtest: protected switch rejects non-Codex and non-lead sessions and preserves post-respawn state on write error
ok 11 - protected switch rejects non-Codex and non-lead sessions and preserves post-respawn state on write error
  ---
  duration_ms: 762.120199
  type: 'test'
  ...
# machine service listening on 127.0.0.1:45087
# hook_timing receipt {"stage":"receipt","session":"wc-t-lead","trace_id":"3291c5af-40db-47ca-a210-018aa4f90470","bridge_started_at":"2026-12-26T08:12:21.062Z","provider":"codex","provider_event":"agent-turn-complete","machine_received_at":"2026-12-26T08:12:21.076Z","receipt_source":"direct"}
# hook_timing receipt {"stage":"receipt","session":"wc-t-lead","delivery_id":"256b4c00-c697-4961-a3c6-ddd271d41c9b","trace_id":"3291c5af-40db-47ca-a210-018aa4f90470","bridge_started_at":"2026-12-26T08:12:21.062Z","provider":"codex","provider_event":"agent-turn-complete","machine_received_at":"2026-12-26T08:12:21.080Z","receipt_source":"raw-spool"}
# Subtest: ordinary switch retains previous_pane snapshot, forwards stamped source hooks during switching and after completion without clearing current turn
ok 12 - ordinary switch retains previous_pane snapshot, forwards stamped source hooks during switching and after completion without clearing current turn
  ---
  duration_ms: 399.154756
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38533
# Subtest: protected switch rejects esc to interrupt at acceptance and rechecks idle pane before respawn
ok 13 - protected switch rejects esc to interrupt at acceptance and rechecks idle pane before respawn
  ---
  duration_ms: 329.309962
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41873
# machine service listening on 127.0.0.1:39749
# machine service listening on 127.0.0.1:32997
# Subtest: restart from durable acceptance before launch and again after durable readiness
ok 14 - restart from durable acceptance before launch and again after durable readiness
  ---
  duration_ms: 516.662106
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35993
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=8 outcome=failure
# Subtest: service fixture close stops listener before draining held startup and restores env
ok 15 - service fixture close stops listener before draining held startup and restores env
  ---
  duration_ms: 150.410121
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
# duration_ms 9664.456749
```

The machine runner reported `machine/test/commands.test.js` and `machine/test/switch-http.test.js` failed; its failure output for the former included `Missing expected exception` (expected `ESRCH`). Its last-80-line output for the latter omitted the individual failure details. Both files passed alone above.

Mutation 1: `npm --prefix viewer test -- --test-name-pattern='lead may stop any helper' test/protocol-rules.test.js`

```text
exit 1
not ok 1 - lead may stop any helper under the recovery rule
```

Mutation 2: `npm --prefix viewer test -- --test-name-pattern='lead and sub-lead follow' test/protocol-rules.test.js`

```text
exit 1
not ok 1 - lead and sub-lead follow the stuck notice recovery rule
```

Mutation 3: `npm --prefix viewer test -- --test-name-pattern='app card rules name current' test/protocol-rules.test.js`

```text
exit 1
not ok 1 - app card rules name current cards and retire Sessions ended
```
