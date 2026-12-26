# T3d — retired prepared follow updates

## Cause

The enrolled sender in `sessions.js` skipped the delivery owner's saved-fact check for prepared entries, while `project-follow-delivery.js` treated saved reservations as proof of no dispatch even though the hub saves them before calling the machine. The send path invokes the existing reservation owner before a typing-refusal retry, and that owner judges only explicitly safe refusals.

The hub persists `reserved` at `sessions.js:2001` and calls the machine at `sessions.js:2067`; a crash after the call can therefore leave a saved reservation even if text reached the box. Reserved, uncertain, buffered and pasted attempts remain on their existing reconciliation or retry paths. The first T3d change raised an error when a source could not be read and recursively invoked delivery after a drop. The lead's later decision instead sends an unjudgeable prepared update and returns false after saving a drop, leaving the next delivery to the existing scheduler.

## Changes

- `viewer/app/sessions.js`: checks prepared enrolled typing refusals, saves a retired entry removal, and returns false; the normal follow scheduler delivers subsequent pending work.
- `viewer/app/project-follow-delivery.js`: limits prepared-entry removal to safe typing refusals, removes the old pending fact, queue entry, publication and detached-fact receipt, advances the cursor, and lets the existing follow scheduler create the next queue entry. Both send paths use the same prepared-entry decision; scheduled work remains exempt.
- `viewer/test/app-project-follow-delivery.test.js`: exercises prepared state through `sessions.deliver`, including enrolled and legacy refusal, uncertain, reserved, buffered Enter retry, pasted, unreadable source, Restart lead and scheduled cases, plus next-fact delivery and a fresh hub on the saved state.

## Test mapping

| Case | Test and file |
|---|---|
| F1 | `delivery drops retired saved facts and sends the next eligible update`, usage-limit and failed-start subtests, `viewer/test/app-project-follow-delivery.test.js`. |
| F2 | Same test, retired source card subtest. |
| F3 | Same test, journal lookup and compacted journal subtests. |
| F4 | `prepared retired updates drop only after a typing refusal and advance to the next update`, typing-refusal and uncertain subtests, same file; reserved, buffered, pasted and unreadable-source subtests also exercise the safety boundary. |
| F5 | Both named tests, same file: pending entries advance and deliver the next fact in one pass; prepared entries return false and the normal scheduled delivery sends the next fact. The prepared test also checks reconciliation and a fresh hub. |
| F6 | Explicitly assigned to another task. |

The prepared-update test added in this task was changed to follow the later lead decision: an unreadable source is sent, and the next update follows the saved drop through the scheduler. No pre-existing tests were changed or removed. Before the lead clarification, the initial combined suite had one failure outside this task's boundary: `3. Stop blocks the next relayed message and leaves the target unchanged` in `app-project-schedule-e2e.test.js`; the difference included a watchdog field. The file passed on its required isolated rerun. No full run was made. The picker also selected unrelated machine, browser and broad session suites; the additional run covers its follow, project-lead, schedule and receipt selections in this task's area.

## Documentation for T5

No additional fact in `docs/guide`, `protocol`, routers or API docs was found to become untrue from this send-path correction. T4a's already-reported notice and follow documentation changes remain applicable.

## Choices

- `project-follow-delivery.js`: use the existing save-triggered follow scheduler for the next pending entry after the enrolled sender returns false, as the later lead decision requires.
- `project-follow-delivery.js`: remove a saved publication and any matching detached fact keys with the rejected attempt, so its receipt state cannot survive the drop.
- `viewer/test/app-project-follow-delivery.test.js`: cover unreadable, buffered, pasted and crash-saved reserved states alongside the requested refusal, uncertainty, Restart lead and schedule cases.

## Validation

The command outputs below are the captured exit and last 80 lines. The first validation group predates the lead clarification; the final group validates the current code. Temporary paths and checkout paths are replaced with placeholders.

### Required combined suite

`cd viewer && node --test test/app-project-follow-delivery.test.js test/app-project-follow-recovery.test.js test/app-project-follow.test.js test/app-project-schedule-delivery.test.js test/app-project-schedule-e2e.test.js test/app-durable-lead-delivery.test.js`

```text
exit 1
    3781: 54
    3782: 84
    3783: 49
    3784: 49
    3785: 58
    3786: 50
    3787: 51
    3788: 58
    3789: 53
    3790: 52
    3791: 46
    3792: 57
    3793: 51
    3794: 48
    3795: 90
    3796: 34
    3797: 125
    3798: 10
  operator: 'deepStrictEqual'
  stack: |-
    TestContext.<anonymous> (<worktree>/viewer/test/app-project-schedule-e2e.test.js:169:12)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# To <test-temp>/wheelchair-test-run-2748222-RlQnZV/app-codex-missed-turn-end-oxJEEe/origin.git
#  * [new branch]      main -> main
# machine service listening on 127.0.0.1:43295
# Subtest: 4. schedule-quiet leaves only the nothing-new line
ok 172 - 4. schedule-quiet leaves only the nothing-new line
  ---
  duration_ms: 3203.289691
  type: 'test'
  ...
# To <test-temp>/wheelchair-test-run-2748222-RlQnZV/app-codex-missed-turn-end-7QxGj4/origin.git
#  * [new branch]      main -> main
# machine service listening on 127.0.0.1:37567
# CONTINUE_REFUSALS [["message",403,"follow update turns are read-only"],["delegate",403,"follow update turns are read-only"],["open-stub",403,"follow update turns are read-only"],["schedule-quiet",403,"follow update turns are read-only"],["schedule-create",403,"follow update turns are read-only"]]
# Subtest: 5. usage limit interrupts the run and Continue has no run authority
ok 173 - 5. usage limit interrupts the run and Continue has no run authority
  ---
  duration_ms: 5783.018762
  type: 'test'
  ...
# To <test-temp>/wheelchair-test-run-2748222-RlQnZV/app-codex-missed-turn-end-wRMbjK/origin.git
#  * [new branch]      main -> main
# machine service listening on 127.0.0.1:37099
# machine service listening on 127.0.0.1:35129
# Subtest: 6. machine returns after due time and a dropped submit reply settles from its receipt
ok 174 - 6. machine returns after due time and a dropped submit reply settles from its receipt
  ---
  duration_ms: 3666.067304
  type: 'test'
  ...
# To <test-temp>/wheelchair-test-run-2748222-RlQnZV/app-codex-missed-turn-end-BfJMeM/origin.git
#  * [new branch]      main -> main
# machine service listening on 127.0.0.1:38087
# Subtest: 7. a saved idea is placed on the Board after a run ends
ok 175 - 7. a saved idea is placed on the Board after a run ends
  ---
  duration_ms: 3560.306223
  type: 'test'
  ...
# To <test-temp>/wheelchair-test-run-2748222-RlQnZV/app-codex-missed-turn-end-MJkjsp/origin.git
#  * [new branch]      main -> main
# machine service listening on 127.0.0.1:36275
# Subtest: C1 live restart settles a scheduled run once without sending it to the replacement
ok 176 - C1 live restart settles a scheduled run once without sending it to the replacement
  ---
  duration_ms: 4928.138505
  type: 'test'
  ...
1..176
# tests 222
# suites 0
# pass 221
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 39137.617073
```

Failure excerpt (`grep -n -A30 'not ok\|FAIL\|Error'`):

```text
not ok 171 - 3. Stop blocks the next relayed message and leaves the target unchanged
  ---
  duration_ms: 3273.818655
  type: 'test'
  location: '<worktree>/viewer/test/app-project-schedule-e2e.test.js:151:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly deep-equal:
    + actual - expected
    ... Skipped lines
    
    + Buffer(3799) [Uint8Array] [
    - Buffer(3692) [Uint8Array] [
        123,
        34,
        105,
        100,
        34,
    ...
        101,
    +   44,
    +   34,
    +   95,
    +   119,
    +   97,
    +   116,
    +   99,
    +   104,
    +   100,
    +   111,
    +   103,
```

### Out-of-bound file rerun

`cd viewer && node --test test/app-project-schedule-e2e.test.js`

```text
exit 0
# Subtest: 1. CLI schedule runs once, hides its work until the reply, and advances
ok 2 - 1. CLI schedule runs once, hides its work until the reply, and advances
  ---
  duration_ms: 2507.422739
  type: 'test'
  ...
# To <test-temp>/wheelchair-test-run-2825175-quhwSO/app-codex-missed-turn-end-YiMEgj/origin.git
#  * [new branch]      main -> main
# machine service listening on 127.0.0.1:37779
# Subtest: 2. hub restart during a run does not resend and shows one line and reply
ok 3 - 2. hub restart during a run does not resend and shows one line and reply
  ---
  duration_ms: 2814.834606
  type: 'test'
  ...
# To <test-temp>/wheelchair-test-run-2825175-quhwSO/app-codex-missed-turn-end-YXElOd/origin.git
#  * [new branch]      main -> main
# machine service listening on 127.0.0.1:34941
# Subtest: 3. Stop blocks the next relayed message and leaves the target unchanged
ok 4 - 3. Stop blocks the next relayed message and leaves the target unchanged
  ---
  duration_ms: 2440.327562
  type: 'test'
  ...
# To <test-temp>/wheelchair-test-run-2825175-quhwSO/app-codex-missed-turn-end-M0qz03/origin.git
#  * [new branch]      main -> main
# machine service listening on 127.0.0.1:38321
# Subtest: 4. schedule-quiet leaves only the nothing-new line
ok 5 - 4. schedule-quiet leaves only the nothing-new line
  ---
  duration_ms: 2375.05708
  type: 'test'
  ...
# To <test-temp>/wheelchair-test-run-2825175-quhwSO/app-codex-missed-turn-end-qahh17/origin.git
#  * [new branch]      main -> main
# machine service listening on 127.0.0.1:40951
# CONTINUE_REFUSALS [["message",403,"follow update turns are read-only"],["delegate",403,"follow update turns are read-only"],["open-stub",403,"follow update turns are read-only"],["schedule-quiet",403,"follow update turns are read-only"],["schedule-create",403,"follow update turns are read-only"]]
# Subtest: 5. usage limit interrupts the run and Continue has no run authority
ok 6 - 5. usage limit interrupts the run and Continue has no run authority
  ---
  duration_ms: 4887.57239
  type: 'test'
  ...
# To <test-temp>/wheelchair-test-run-2825175-quhwSO/app-codex-missed-turn-end-rqO49Y/origin.git
#  * [new branch]      main -> main
# machine service listening on 127.0.0.1:41251
# machine service listening on 127.0.0.1:38311
# Subtest: 6. machine returns after due time and a dropped submit reply settles from its receipt
ok 7 - 6. machine returns after due time and a dropped submit reply settles from its receipt
  ---
  duration_ms: 2805.979241
  type: 'test'
  ...
# To <test-temp>/wheelchair-test-run-2825175-quhwSO/app-codex-missed-turn-end-NytoRi/origin.git
#  * [new branch]      main -> main
# machine service listening on 127.0.0.1:46395
# Subtest: 7. a saved idea is placed on the Board after a run ends
ok 8 - 7. a saved idea is placed on the Board after a run ends
  ---
  duration_ms: 2529.110085
  type: 'test'
  ...
# To <test-temp>/wheelchair-test-run-2825175-quhwSO/app-codex-missed-turn-end-iHb22p/origin.git
#  * [new branch]      main -> main
# machine service listening on 127.0.0.1:38265
# Subtest: C1 live restart settles a scheduled run once without sending it to the replacement
ok 9 - C1 live restart settles a scheduled run once without sending it to the replacement
  ---
  duration_ms: 3307.145475
  type: 'test'
  ...
1..9
# tests 9
# suites 0
# pass 9
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 29587.225955
```

### Picker

`node test-support/pick-tests.js --base 3dcab5f4e59698f2e9afa3c255aae42d95853c78`

```text
exit 0
node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node -- viewer/test/app-activity.test.js viewer/test/app-agy-balancer.test.js viewer/test/app-agy-succession.test.js viewer/test/app-archive-confirmed-gaps.test.js viewer/test/app-balancer.test.js viewer/test/app-codex-missed-turn-end.test.js viewer/test/app-codex-stop.test.js viewer/test/app-compaction.test.js viewer/test/app-comparison-fallback.test.js viewer/test/app-comparison-launch-integration.test.js viewer/test/app-comparison-launch.test.js viewer/test/app-comparison-publication-integration.test.js viewer/test/app-comparison-verifier-delivery.test.js viewer/test/app-comparison-workflow-integration.test.js viewer/test/app-durable-delivery-admission.test.js viewer/test/app-durable-lead-delivery.test.js viewer/test/app-ended.test.js viewer/test/app-follow-through-http.test.js viewer/test/app-follow-through-publication.test.js viewer/test/app-follow-through-quota.test.js viewer/test/app-follow-through-restart.test.js viewer/test/app-follow-through.test.js viewer/test/app-follow-up-recovery.test.js viewer/test/app-handoff-restart.test.js viewer/test/app-handoff.test.js viewer/test/app-hub-delivery.test.js viewer/test/app-hub-planning-typing.test.js viewer/test/app-hub-runtime.test.js viewer/test/app-idle-backstop.test.js viewer/test/app-internal-agents.test.js viewer/test/app-kimi-hub.test.js viewer/test/app-lead-messages.test.js viewer/test/app-lead-receipt-limits.test.js viewer/test/app-lead-succession-init.test.js viewer/test/app-lead-succession-routing.test.js viewer/test/app-lead-succession.test.js viewer/test/app-live-restart.test.js viewer/test/app-message-start-core.test.js viewer/test/app-message-start-recovery.test.js viewer/test/app-message-start.test.js viewer/test/app-native-history.test.js viewer/test/app-native-pilot.test.js viewer/test/app-native-special.test.js viewer/test/app-openrouter-hub.test.js viewer/test/app-planning-remote-single.test.js viewer/test/app-planning-split.test.js viewer/test/app-polling-index.test.js viewer/test/app-post-verify.test.js viewer/test/app-project-delegation.test.js viewer/test/app-project-follow-delivery.test.js viewer/test/app-project-follow-recovery.test.js viewer/test/app-project-follow.test.js viewer/test/app-project-lead-helpers.test.js viewer/test/app-project-lead-parity.test.js viewer/test/app-project-schedule-delivery.test.js viewer/test/app-project-schedule-e2e.test.js viewer/test/app-project-schedule.test.js viewer/test/app-project-tools-card.test.js viewer/test/app-queue-watchdog.test.js viewer/test/app-quiet.test.js viewer/test/app-remove-project.test.js viewer/test/app-repo-law.test.js viewer/test/app-report-retry.test.js viewer/test/app-restart-queue.test.js viewer/test/app-restart-routing.test.js viewer/test/app-round-start.test.js viewer/test/app-rounds.test.js viewer/test/app-scan-hot-paths.test.js viewer/test/app-session-history.test.js viewer/test/app-shared-tools-setting.test.js viewer/test/app-succession-policy.test.js viewer/test/app-switch.test.js viewer/test/app-verification-options.test.js viewer/test/assistant.test.js viewer/test/branch-name.test.js viewer/test/char-hub-dispatch.test.js viewer/test/multi-repo-projects.test.js viewer/test/project-lead-handoffs.test.js viewer/test/project-lead.test.js viewer/test/report-default.test.js
node test-support/supervised-run.js --timeout-ms 3600000 --label viewer-browser -- node test-support/cached-run.js --suite viewer-browser -- viewer/test/app-assistant-popup.spec.js viewer/test/app-message-start.spec.js viewer/test/app-project-lead.spec.js viewer/test/app-send-now.spec.js
node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine -- machine/test/lead-input.test.js machine/test/name-guard.test.js machine/test/session-compaction.test.js machine/test/switch-http.test.js
```

### Additional selected checks

`node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node -- viewer/test/app-project-delegation.test.js viewer/test/app-project-lead-parity.test.js viewer/test/app-project-schedule.test.js viewer/test/app-lead-receipt-limits.test.js viewer/test/app-follow-through-publication.test.js viewer/test/project-lead.test.js`

```text
exit 0
[cache] viewer-node: 0/6 cached (~0.0s CPU saved), 6 to run
  PASS viewer/test/app-project-schedule.test.js (0.5s) [1/6]
  PASS viewer/test/app-lead-receipt-limits.test.js (0.7s) [2/6]
  PASS viewer/test/app-follow-through-publication.test.js (7.7s) [3/6]
  PASS viewer/test/app-project-lead-parity.test.js (9.2s) [4/6]
  PASS viewer/test/app-project-delegation.test.js (12.4s) [5/6]
  PASS viewer/test/project-lead.test.js (108.8s) [6/6]
[cache] viewer-node: 6 passed, 0 failed, 0 cached
```

### Lead clarification — focused prepared-entry cases

`node --test --test-name-pattern='prepared retired updates' viewer/test/app-project-follow-delivery.test.js`

```text
exit 0
TAP version 13
# Subtest: prepared retired updates drop only after a typing refusal and advance to the next update
    # Subtest: typing_refusal
    ok 1 - typing_refusal
      ---
      duration_ms: 145.532038
      type: 'test'
      ...
    # Subtest: legacy_refusal
    ok 2 - legacy_refusal
      ---
      duration_ms: 39.382527
      type: 'test'
      ...
    # Subtest: uncertain
    ok 3 - uncertain
      ---
      duration_ms: 15.46261
      type: 'test'
      ...
    # Subtest: reserved
    ok 4 - reserved
      ---
      duration_ms: 12.906221
      type: 'test'
      ...
    # Subtest: buffered
    ok 5 - buffered
      ---
      duration_ms: 15.795979
      type: 'test'
      ...
    # Subtest: pasted
    ok 6 - pasted
      ---
      duration_ms: 15.105336
      type: 'test'
      ...
    # Subtest: unreadable
    ok 7 - unreadable
      ---
      duration_ms: 19.585851
      type: 'test'
      ...
    # Subtest: schedule
    ok 8 - schedule
      ---
      duration_ms: 14.549901
      type: 'test'
      ...
    # Subtest: restart
    ok 9 - restart
      ---
      duration_ms: 15.848059
      type: 'test'
      ...
    1..9
ok 1 - prepared retired updates drop only after a typing refusal and advance to the next update
  ---
  duration_ms: 295.825078
  type: 'test'
  ...
1..1
# tests 10
# suites 0
# pass 10
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 405.21608
```

### Lead clarification — required combined suite

`cd viewer && node --test test/app-project-follow-delivery.test.js test/app-project-follow-recovery.test.js test/app-project-follow.test.js test/app-project-schedule-delivery.test.js test/app-project-schedule-e2e.test.js test/app-durable-lead-delivery.test.js`

```text
exit 0
# Subtest: 1. CLI schedule runs once, hides its work until the reply, and advances
ok 169 - 1. CLI schedule runs once, hides its work until the reply, and advances
  ---
  duration_ms: 1816.572542
  type: 'test'
  ...
# To <test-temp>/wheelchair-test-run-3200453-KGGZ0k/app-codex-missed-turn-end-tV6kca/origin.git
#  * [new branch]      main -> main
# machine service listening on 127.0.0.1:42019
# Subtest: 2. hub restart during a run does not resend and shows one line and reply
ok 170 - 2. hub restart during a run does not resend and shows one line and reply
  ---
  duration_ms: 1714.85213
  type: 'test'
  ...
# To <test-temp>/wheelchair-test-run-3200453-KGGZ0k/app-codex-missed-turn-end-OugtZ1/origin.git
#  * [new branch]      main -> main
# machine service listening on 127.0.0.1:39163
# Subtest: 3. Stop blocks the next relayed message and leaves the target unchanged
ok 171 - 3. Stop blocks the next relayed message and leaves the target unchanged
  ---
  duration_ms: 1518.943447
  type: 'test'
  ...
# To <test-temp>/wheelchair-test-run-3200453-KGGZ0k/app-codex-missed-turn-end-gydQMj/origin.git
#  * [new branch]      main -> main
# machine service listening on 127.0.0.1:33325
# Subtest: 4. schedule-quiet leaves only the nothing-new line
ok 172 - 4. schedule-quiet leaves only the nothing-new line
  ---
  duration_ms: 1492.593544
  type: 'test'
  ...
# To <test-temp>/wheelchair-test-run-3200453-KGGZ0k/app-codex-missed-turn-end-YuFtqw/origin.git
#  * [new branch]      main -> main
# machine service listening on 127.0.0.1:43499
# CONTINUE_REFUSALS [["message",403,"follow update turns are read-only"],["delegate",403,"follow update turns are read-only"],["open-stub",403,"follow update turns are read-only"],["schedule-quiet",403,"follow update turns are read-only"],["schedule-create",403,"follow update turns are read-only"]]
# Subtest: 5. usage limit interrupts the run and Continue has no run authority
ok 173 - 5. usage limit interrupts the run and Continue has no run authority
  ---
  duration_ms: 2888.014844
  type: 'test'
  ...
# To <test-temp>/wheelchair-test-run-3200453-KGGZ0k/app-codex-missed-turn-end-1kk7ut/origin.git
#  * [new branch]      main -> main
# machine service listening on 127.0.0.1:37303
# machine service listening on 127.0.0.1:36905
# Subtest: 6. machine returns after due time and a dropped submit reply settles from its receipt
ok 174 - 6. machine returns after due time and a dropped submit reply settles from its receipt
  ---
  duration_ms: 1857.828281
  type: 'test'
  ...
# To <test-temp>/wheelchair-test-run-3200453-KGGZ0k/app-codex-missed-turn-end-kfydqr/origin.git
#  * [new branch]      main -> main
# machine service listening on 127.0.0.1:37661
# Subtest: 7. a saved idea is placed on the Board after a run ends
ok 175 - 7. a saved idea is placed on the Board after a run ends
  ---
  duration_ms: 1611.005001
  type: 'test'
  ...
# To <test-temp>/wheelchair-test-run-3200453-KGGZ0k/app-codex-missed-turn-end-L6THUQ/origin.git
#  * [new branch]      main -> main
# machine service listening on 127.0.0.1:35405
# Subtest: C1 live restart settles a scheduled run once without sending it to the replacement
ok 176 - C1 live restart settles a scheduled run once without sending it to the replacement
  ---
  duration_ms: 2221.057167
  type: 'test'
  ...
1..176
# tests 224
# suites 0
# pass 224
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 21156.825355
```

### Lead clarification — picker

`node test-support/pick-tests.js --base 3dcab5f4e59698f2e9afa3c255aae42d95853c78`

```text
exit 0
node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node -- viewer/test/app-activity.test.js viewer/test/app-agy-balancer.test.js viewer/test/app-agy-succession.test.js viewer/test/app-archive-confirmed-gaps.test.js viewer/test/app-balancer.test.js viewer/test/app-codex-missed-turn-end.test.js viewer/test/app-codex-stop.test.js viewer/test/app-compaction.test.js viewer/test/app-comparison-fallback.test.js viewer/test/app-comparison-launch-integration.test.js viewer/test/app-comparison-launch.test.js viewer/test/app-comparison-publication-integration.test.js viewer/test/app-comparison-verifier-delivery.test.js viewer/test/app-comparison-workflow-integration.test.js viewer/test/app-durable-delivery-admission.test.js viewer/test/app-durable-lead-delivery.test.js viewer/test/app-ended.test.js viewer/test/app-follow-through-http.test.js viewer/test/app-follow-through-publication.test.js viewer/test/app-follow-through-quota.test.js viewer/test/app-follow-through-restart.test.js viewer/test/app-follow-through.test.js viewer/test/app-follow-up-recovery.test.js viewer/test/app-handoff-restart.test.js viewer/test/app-handoff.test.js viewer/test/app-hub-delivery.test.js viewer/test/app-hub-planning-typing.test.js viewer/test/app-hub-runtime.test.js viewer/test/app-idle-backstop.test.js viewer/test/app-internal-agents.test.js viewer/test/app-kimi-hub.test.js viewer/test/app-lead-messages.test.js viewer/test/app-lead-receipt-limits.test.js viewer/test/app-lead-succession-init.test.js viewer/test/app-lead-succession-routing.test.js viewer/test/app-lead-succession.test.js viewer/test/app-live-restart.test.js viewer/test/app-message-start-core.test.js viewer/test/app-message-start-recovery.test.js viewer/test/app-message-start.test.js viewer/test/app-native-history.test.js viewer/test/app-native-pilot.test.js viewer/test/app-native-special.test.js viewer/test/app-openrouter-hub.test.js viewer/test/app-planning-remote-single.test.js viewer/test/app-planning-split.test.js viewer/test/app-polling-index.test.js viewer/test/app-post-verify.test.js viewer/test/app-project-delegation.test.js viewer/test/app-project-follow-delivery.test.js viewer/test/app-project-follow-recovery.test.js viewer/test/app-project-follow.test.js viewer/test/app-project-lead-helpers.test.js viewer/test/app-project-lead-parity.test.js viewer/test/app-project-schedule-delivery.test.js viewer/test/app-project-schedule-e2e.test.js viewer/test/app-project-schedule.test.js viewer/test/app-project-tools-card.test.js viewer/test/app-queue-watchdog.test.js viewer/test/app-quiet.test.js viewer/test/app-remove-project.test.js viewer/test/app-repo-law.test.js viewer/test/app-report-retry.test.js viewer/test/app-restart-queue.test.js viewer/test/app-restart-routing.test.js viewer/test/app-round-start.test.js viewer/test/app-rounds.test.js viewer/test/app-scan-hot-paths.test.js viewer/test/app-session-history.test.js viewer/test/app-shared-tools-setting.test.js viewer/test/app-succession-policy.test.js viewer/test/app-switch.test.js viewer/test/app-verification-options.test.js viewer/test/assistant.test.js viewer/test/branch-name.test.js viewer/test/char-hub-dispatch.test.js viewer/test/multi-repo-projects.test.js viewer/test/project-lead-handoffs.test.js viewer/test/project-lead.test.js viewer/test/report-default.test.js
node test-support/supervised-run.js --timeout-ms 3600000 --label viewer-browser -- node test-support/cached-run.js --suite viewer-browser -- viewer/test/app-assistant-popup.spec.js viewer/test/app-message-start.spec.js viewer/test/app-project-lead.spec.js viewer/test/app-send-now.spec.js
node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine -- machine/test/lead-input.test.js machine/test/name-guard.test.js machine/test/session-compaction.test.js machine/test/switch-http.test.js
```

### Lead clarification — additional selected checks

`node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node -- viewer/test/app-project-delegation.test.js viewer/test/app-project-lead-parity.test.js viewer/test/app-project-schedule.test.js viewer/test/app-lead-receipt-limits.test.js viewer/test/app-follow-through-publication.test.js viewer/test/project-lead.test.js`

```text
exit 0
[cache] viewer-node: 0/6 cached (~0.0s CPU saved), 6 to run
  PASS viewer/test/app-project-schedule.test.js (0.4s) [1/6]
  PASS viewer/test/app-lead-receipt-limits.test.js (0.5s) [2/6]
  PASS viewer/test/app-follow-through-publication.test.js (4.8s) [3/6]
  PASS viewer/test/app-project-lead-parity.test.js (5.8s) [4/6]
  PASS viewer/test/app-project-delegation.test.js (6.4s) [5/6]
  PASS viewer/test/project-lead.test.js (78.0s) [6/6]
[cache] viewer-node: 6 passed, 0 failed, 0 cached
```
