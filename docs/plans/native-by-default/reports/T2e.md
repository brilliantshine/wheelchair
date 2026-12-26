# T2e — partial; ownership clarification pending

## Status

The first part forwarded `session_instance` on synthesized idle turn ends and added the idle launch-identity and replay tests. The second part preserves specific stall reasons, routes queue watchdog reports to the ladder, and tells supervisors about silent busy helpers. It adds the real in-process result-card/retry/stop-window test. Commits `19806eda0`, `94f9c2fd6`, `43023e45f`, and `a4204f3d9` contain this work.

**Not complete:** blocked screens still create cards, the immediate confirmed-stop roster path is absent, and the remaining checks below have not been proven. The brief restricts `sessions.js` edits, but the existing synchronous `blockedInitial` caller at `viewer/app/sessions.js:2557` needs the hub and an awaited report; `finishManagedStop` at `viewer/app/sessions.js:5056` is private. The lead was asked to authorize the minimal caller and export changes. This branch must not be treated as a completed T2e delivery.

The first-part replay mutation attempt was inconclusive: a scratch copy initially lacked Git metadata, and an extra save inside the card transaction deadlocked before reaching the assertion. The normal replay test passed previously and in the picker run here. The prior idle-identity test passed after forwarding the identity.

## Cause

The idle verdict discarded launch identity before the existing turn-end check. The ladder allowed a general queue report to replace a specific reason. The watchdog reset its clock while delivery was permitted and posted a card instead of reporting; these decisions live at the idle handoff, ladder and detector respectively.

## Numbered tests

| Test | Test name and file | Status |
|---|---|---|
| 1 | `general stall reports preserve specific reasons and queue takes precedence over progress`, `viewer/test/app-quiet.test.js` | Pass |
| 2 | `watchdog clocks an idle head despite delivery permission and resets on a new head`, `viewer/test/app-queue-watchdog.test.js` | Partial: head replacement covered; actual starting still needs explicit clock proof |
| 3 | `watchdog respects legitimate holds and ignores old prompt holds and cards`, same file | Partial: follow and permission-card combinations need explicit coverage |
| 4 | `busy helper notifies supervisors every thirty minutes and activity resets the warning`; `busy lead reports one stall after thirty minutes and running steps prevent warnings`; `native output resets a busy warning but silent roster polling does not`, same file | Partial: real stop absence and shared-recipient deduplication need proof |
| 5 | Not implemented | Roster confirmation path blocked on ownership clarification |
| 6 | Not implemented | Blocked-screen cutover blocked on ownership clarification |
| 7 | Watchdog tests above | Partial: blocked screen still creates cards |
| 8 | `watchdog clocks an idle head despite delivery permission and resets on a new head` | Partial: unchanged return tested, real retry save count still needs proof |
| H1 | `accepted result is followed by a new watchdog stall and a fresh five-minute stop window`, `viewer/test/app-quiet.test.js` | Pass, one injected-clock hub and real card intake and retry pass |
| H2 (first part) | `replayed result delivery leaves a later stall untouched`, `viewer/test/app-quiet.test.js` | Pass in picker; earlier separate-process run failed intermittently |
| H3 (first part) | `idle progress clear respects the launch identity carried by the machine`, `viewer/test/app-idle-backstop.test.js` | Pass |

## Changed or removed earlier tests

The following `viewer/test/app-queue-watchdog.test.js` cases were changed or removed under Spec 1 inventory (queue stalls now report) and Spec 3.2 (busy helper notices instead of a card); dismissal cases also follow Spec 3.10's retirement of old cards. Coverage for head clocks, holds, running steps, native output and stopped queues was moved into the tests above. Follow-update hold and finished-native activity coverage still need explicit replacement before completion.

- `T12: watchdog idle case fires after 3 min with blocking condition and respects all exclusions`
- `the watchdog leaves ended or unconfirmed helper queues for roster recovery`
- `T14: watchdog busy case fires only after 30 min without transcript activity`
- `T15: watchdog auto-resolves on head delivery/removal, never sets needs_open, at most one per target`
- `A: busy watchdog ignores running step and step-less recent activity, fires when signal is 31 min old`
- `B: idle watchdog counts 3 min from when stall began, not from head.at`
- `C: new legitimate holds (restart_hold, succession, pending_submit_reconcile, awaiting_turn_end_seq, live restart) exclude watchdog`
- `A2: a busy target with a running step is not rewritten on any tick`
- `A3: a busy target with no transcript timestamps persists a baseline and fires after 30 min`
- `a dismissed live-stall card remains history when the helper exits`
- `native output resolves a busy warning, while polling a silent job does not reset its timer`
- `dismissed busy stall holds for same head (including cards.js queue entries without id) until head changes, case changes, or activity resumes and stalls again`
- `dismissed idle stall and timestamp-less busy stall hold until an intervening change clears and they stall again`
- `native activity keeps preventing false busy stalls on a worker running a follow-up turn after a blocked result`

The first part changed no old assertions. No picker-selected browser file directly asserts either retired card.

## Documentation made inaccurate

`docs/guide/README.md:20` advertises the queue-stalled watchdog card; `docs/guide/threads.md:138` says the watchdog posts and resolves that card. `viewer/AGENTS.md` describes delivery checks as producing stuck-screen cards; that remains true until the screen cutover. Further documentation consequences must be checked after the remaining changes.

## Choices

- `delivery-checks.js`: the busy head baseline starts at the first observed attempt, then advances only for newer activity; this applies the brief's head clock to busy queues.
- `quiet.js`: retain the existing stall return value and let the caller compare state to detect changes.
- `viewer/test/app-quiet.test.js`: the H1 fixture invokes the real `sessions.retryQueues` pass on the same hub because the fixture disables its detached scheduler.

## Validation

Outputs below are tails; paths are redacted. The required suite first failed the unrelated legacy quiet episode (`undefined !== 0`); a separate `app-quiet.test.js` rerun failed a different replay assertion (`undefined !== 'new'`). The later picker and final requested suite passed. Both failing tests use the separate-process fixture; the cause has not been established.

### First required suite

Command: `npm --prefix viewer test -- test/app-quiet.test.js test/app-queue-watchdog.test.js test/app-idle-backstop.test.js test/app-ended.test.js test/problem-report.test.js`

```text
exit 1
ok 174 - stall history prints named safe fields and rejects forged values
  ---
  duration_ms: 1.875252
  type: 'test'
  ...
1..174
# tests 177
# suites 0
# pass 176
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 13042.931119
```

First failure detail:

```text
not ok 77 - dismissed quiet episode rearms the ladder after starter message or child start
  ---
  duration_ms: 404.42924
  type: 'test'
  location: '<worktree>:291:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:
    
    undefined !== 0
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 0
  operator: 'strictEqual'
  stack: |-
    ladder (<worktree>:293:12)
    async <worktree>:314:5
    async run (<worktree>:182:71)
    async TestContext.<anonymous> (<worktree>:308:3)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
```

### Isolated quiet file

Command: `npm --prefix viewer test -- test/app-quiet.test.js`

```text
exit 1
ok 82 - a stale reviewer report does not clear the current launch stall
  ---
  duration_ms: 50.876883
  type: 'test'
  ...
1..82
# tests 82
# suites 0
# pass 81
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 13118.112264
```

Isolated failure detail:

```text
not ok 71 - replayed result delivery leaves a later stall untouched
  ---
  duration_ms: 49.666595
  type: 'test'
  location: '<worktree>:964:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:
    
    undefined !== 'new'
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 'new'
  operator: 'strictEqual'
  stack: |-
    <worktree>:982:10
    async run (<worktree>:182:71)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# Subtest: a planning result accepted through the card route clears the stall
ok 72 - a planning result accepted through the card route clears the stall
```

### Final requested suite

Same command as first required suite, after H1 was added and before the final focused activity-test additions.

```text
exit 0
  ---
  duration_ms: 34.149863
  type: 'test'
  ...
# Subtest: 11 and 19: chat filters before cutting, reports incomplete and refuses an absent machine
ok 165 - 11 and 19: chat filters before cutting, reports incomplete and refuses an absent machine
  ---
  duration_ms: 9.713826
  type: 'test'
  ...
# Subtest: 12: size cut removes oldest whole lines and combines minimum counts
ok 166 - 12: size cut removes oldest whole lines and combines minimum counts
  ---
  duration_ms: 1039.114863
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35869
# Subtest: 15, 21, 22 and 23: real machine and server filter stored keys and rotating tokens
ok 167 - 15, 21, 22 and 23: real machine and server filter stored keys and rotating tokens
  ---
  duration_ms: 879.708255
  type: 'test'
  ...
# Subtest: R3.10 note combines saved ranges with full secret values
ok 168 - R3.10 note combines saved ranges with full secret values
  ---
  duration_ms: 11.056528
  type: 'test'
  ...
# Subtest: R3.11 base shifts saved ranges across non-ASCII log lines
ok 169 - R3.11 base shifts saved ranges across non-ASCII log lines
  ---
  duration_ms: 10.933833
  type: 'test'
  ...
# Subtest: chat leaves code blocks out before the machines, the filter and the cut; a note keeps them
ok 170 - chat leaves code blocks out before the machines, the filter and the cut; a note keeps them
  ---
  duration_ms: 3.985174
  type: 'test'
  ...
# Subtest: R3.12 chat combines saved ranges with full secret values
ok 171 - R3.12 chat combines saved ranges with full secret values
  ---
  duration_ms: 6.277615
  type: 'test'
  ...
# Subtest: R4.5 base filters the printed command of a failing execFile
ok 172 - R4.5 base filters the printed command of a failing execFile
  ---
  duration_ms: 39.351817
  type: 'test'
  ...
# Subtest: R4.6 base, note and chat filter printed breaks and quoted headers
ok 173 - R4.6 base, note and chat filter printed breaks and quoted headers
  ---
  duration_ms: 12.041514
  type: 'test'
  ...
# Subtest: R5.5 base, note and chat filter IPv6 errors, written punctuation and shell defaults
ok 174 - R5.5 base, note and chat filter IPv6 errors, written punctuation and shell defaults
  ---
  duration_ms: 12.076752
  type: 'test'
  ...
# Subtest: stall history prints named safe fields and rejects forged values
ok 175 - stall history prints named safe fields and rejects forged values
  ---
  duration_ms: 2.072219
  type: 'test'
  ...
1..175
# tests 178
# suites 0
# pass 178
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 13586.974852
```

### Picker-selected viewer Node files

`node test-support/pick-tests.js --base a6c6a2e175edd1f8c2c45faad3865e6d281d0956` exited 0; the first command it selected was run before H1 and the final activity-test additions.

```text
exit 0
[cache] viewer-node: 1/78 cached (~0.3s CPU saved), 77 to run
  PASS viewer/test/report-default.test.js (0.2s) [1/77]
  PASS viewer/test/app-openrouter-hub.test.js (0.2s) [2/77]
  PASS viewer/test/app-rounds.test.js (0.3s) [3/77]
  PASS viewer/test/app-queue-watchdog.test.js (0.4s) [4/77]
  PASS viewer/test/app-comparison-verifier-delivery.test.js (0.2s) [5/77]
  PASS viewer/test/app-activity.test.js (0.2s) [6/77]
  PASS viewer/test/app-switch.test.js (5.9s) [7/77]
  PASS viewer/test/app-codex-missed-turn-end.test.js (38.2s) [8/77]
  PASS viewer/test/app-comparison-publication-integration.test.js (39.9s) [9/77]
  PASS viewer/test/app-hub-planning-typing.test.js (46.9s) [10/77]
  PASS viewer/test/app-round-start.test.js (10.1s) [11/77]
  PASS viewer/test/app-project-schedule-e2e.test.js (25.3s) [12/77]
  PASS viewer/test/app-comparison-launch-integration.test.js (17.7s) [13/77]
  PASS viewer/test/app-native-pilot.test.js (37.6s) [14/77]
  PASS viewer/test/project-lead.test.js (77.7s) [15/77]
  PASS viewer/test/app-native-history.test.js (13.9s) [16/77]
  PASS viewer/test/app-follow-through-restart.test.js (16.1s) [17/77]
  PASS viewer/test/app-hub-delivery.test.js (15.1s) [18/77]
  PASS viewer/test/app-quiet.test.js (15.6s) [19/77]
  PASS viewer/test/app-planning-remote-single.test.js (100.7s) [20/77]
  PASS viewer/test/app-native-special.test.js (15.9s) [21/77]
  PASS viewer/test/app-agy-succession.test.js (15.0s) [22/77]
  PASS viewer/test/app-follow-through-http.test.js (13.9s) [23/77]
  PASS viewer/test/branch-name.test.js (15.2s) [24/77]
  PASS viewer/test/app-durable-lead-delivery.test.js (9.4s) [25/77]
  PASS viewer/test/app-polling-index.test.js (8.6s) [26/77]
  PASS viewer/test/app-follow-up-recovery.test.js (8.4s) [27/77]
  PASS viewer/test/assistant.test.js (7.6s) [28/77]
  PASS viewer/test/app-balancer.test.js (6.8s) [29/77]
  PASS viewer/test/app-project-delegation.test.js (6.8s) [30/77]
  PASS viewer/test/app-lead-succession.test.js (6.5s) [31/77]
  PASS viewer/test/app-planning-split.test.js (6.1s) [32/77]
  PASS viewer/test/app-handoff.test.js (5.5s) [33/77]
  PASS viewer/test/app-project-lead-parity.test.js (5.6s) [34/77]
  PASS viewer/test/app-agy-balancer.test.js (5.3s) [35/77]
  PASS viewer/test/app-ended.test.js (5.2s) [36/77]
  PASS viewer/test/app-project-follow-recovery.test.js (5.8s) [37/77]
  PASS viewer/test/app-live-restart.test.js (6.1s) [38/77]
  PASS viewer/test/app-project-tools-card.test.js (5.5s) [39/77]
  PASS viewer/test/app-follow-through-publication.test.js (5.0s) [40/77]
  PASS viewer/test/app-comparison-fallback.test.js (4.5s) [41/77]
  PASS viewer/test/char-hub-dispatch.test.js (4.4s) [42/77]
  PASS viewer/test/app-comparison-launch.test.js (4.2s) [43/77]
  PASS viewer/test/app-project-schedule-delivery.test.js (3.9s) [44/77]
  PASS viewer/test/app-report-retry.test.js (3.4s) [45/77]
  PASS viewer/test/app-idle-backstop.test.js (4.0s) [46/77]
  PASS viewer/test/app-hub-runtime.test.js (2.9s) [47/77]
  PASS viewer/test/app-durable-delivery-admission.test.js (3.2s) [48/77]
  PASS viewer/test/app-scan-hot-paths.test.js (2.6s) [49/77]
  PASS viewer/test/multi-repo-projects.test.js (2.2s) [50/77]
  PASS viewer/test/app-handoff-restart.test.js (2.2s) [51/77]
  PASS viewer/test/app-remove-project.test.js (2.2s) [52/77]
  PASS viewer/test/app-lead-succession-init.test.js (2.1s) [53/77]
  PASS viewer/test/app-verification-options.test.js (2.0s) [54/77]
  PASS viewer/test/app-follow-through.test.js (1.9s) [55/77]
  PASS viewer/test/app-archive-confirmed-gaps.test.js (1.8s) [56/77]
  PASS viewer/test/app-project-lead-helpers.test.js (1.9s) [57/77]
  PASS viewer/test/app-post-verify.test.js (1.7s) [58/77]
  PASS viewer/test/app-lead-messages.test.js (1.6s) [59/77]
  PASS viewer/test/app-restart-queue.test.js (1.4s) [60/77]
  PASS viewer/test/app-shared-tools-setting.test.js (1.4s) [61/77]
  PASS viewer/test/app-repo-law.test.js (1.3s) [62/77]
  PASS viewer/test/app-internal-agents.test.js (1.4s) [63/77]
  PASS viewer/test/app-comparison-workflow-integration.test.js (1.5s) [64/77]
  PASS viewer/test/app-project-follow-delivery.test.js (1.4s) [65/77]
  PASS viewer/test/app-restart-routing.test.js (1.1s) [66/77]
  PASS viewer/test/app-compaction.test.js (1.3s) [67/77]
  PASS viewer/test/app-message-start-recovery.test.js (0.9s) [68/77]
  PASS viewer/test/app-codex-stop.test.js (0.7s) [69/77]
  PASS viewer/test/project-lead-handoffs.test.js (0.5s) [70/77]
  PASS viewer/test/app-message-start.test.js (0.5s) [71/77]
  PASS viewer/test/app-succession-policy.test.js (0.7s) [72/77]
  PASS viewer/test/app-lead-succession-routing.test.js (0.9s) [73/77]
  PASS viewer/test/app-kimi-hub.test.js (0.2s) [74/77]
  PASS viewer/test/app-session-history.test.js (0.3s) [75/77]
  PASS viewer/test/app-follow-through-quota.test.js (0.5s) [76/77]
  PASS viewer/test/app-lead-receipt-limits.test.js (0.4s) [77/77]
[cache] viewer-node: 77 passed, 0 failed, 1 cached
```

### H1 focused test

`node --test --test-name-pattern='accepted result is followed' viewer/test/app-quiet.test.js`

```text
exit 0
TAP version 13
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"cleared","cause":"result"}
# stall {"thread":"stall","at":"1970-01-01T00:21:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:21:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:26:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"stall","at":"1970-01-01T00:26:00.000Z","session":"wc-stall-worker","reason":"queue","step":2,"outcome":"stopped"}
# Subtest: accepted result is followed by a new watchdog stall and a fresh five-minute stop window
ok 1 - accepted result is followed by a new watchdog stall and a fresh five-minute stop window
  ---
  duration_ms: 69.002591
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
# duration_ms 182.155201
```

### Final activity and hold tests

`node --test --test-name-pattern='ended and stop-pending|native output resets|watchdog respects' viewer/test/app-queue-watchdog.test.js`

```text
exit 0
TAP version 13
# stall {"thread":"t1","at":"2023-11-14T22:13:20.000Z","session":"worker-1","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"t1","at":"2023-11-14T22:13:20.000Z","session":"worker-1","reason":"queue","step":1,"outcome":"told"}
# Subtest: watchdog respects legitimate holds and ignores old prompt holds and cards
ok 1 - watchdog respects legitimate holds and ignores old prompt holds and cards
  ---
  duration_ms: 6.83866
  type: 'test'
  ...
# Subtest: ended and stop-pending helpers retain their queues without opening a watchdog stall
ok 2 - ended and stop-pending helpers retain their queues without opening a watchdog stall
  ---
  duration_ms: 0.184835
  type: 'test'
  ...
# Subtest: native output resets a busy warning but silent roster polling does not
ok 3 - native output resets a busy warning but silent roster polling does not
  ---
  duration_ms: 2.161529
  type: 'test'
  ...
1..3
# tests 3
# suites 0
# pass 3
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 101.328634
```

### Reason precedence and initial watchdog tests

`node --test --test-name-pattern='general stall reports preserve' viewer/test/app-quiet.test.js` and `node --test --test-name-pattern='watchdog clocks|watchdog respects|busy helper notifies|busy lead reports' viewer/test/app-queue-watchdog.test.js`

```text
exit 0
TAP version 13
# stall {"thread":"thread","at":"1970-01-01T00:00:01.000Z","session":"helper","reason":"draft","step":0,"outcome":"reported"}
# stall {"thread":"thread","at":"1970-01-01T00:00:01.000Z","session":"helper","reason":"draft","step":1,"outcome":"told"}
# stall {"thread":"thread","at":"1970-01-01T00:00:01.000Z","session":"helper","reason":"prompt","step":0,"outcome":"reported"}
# stall {"thread":"thread","at":"1970-01-01T00:00:01.000Z","session":"helper","reason":"prompt","step":1,"outcome":"told"}
# stall {"thread":"thread","at":"1970-01-01T00:00:01.000Z","session":"helper","reason":"startup","step":0,"outcome":"reported"}
# stall {"thread":"thread","at":"1970-01-01T00:00:01.000Z","session":"helper","reason":"startup","step":1,"outcome":"told"}
# stall {"thread":"thread","at":"1970-01-01T00:00:01.000Z","session":"helper","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"thread","at":"1970-01-01T00:00:01.000Z","session":"helper","reason":"turn_failed","step":1,"outcome":"told"}
# stall {"thread":"thread","at":"1970-01-01T00:00:01.000Z","session":"helper","reason":"limit","step":0,"outcome":"reported"}
# stall {"thread":"thread","at":"1970-01-01T00:00:01.000Z","session":"helper","reason":"limit","step":1,"outcome":"told"}
# stall {"thread":"thread","at":"1970-01-01T00:00:01.000Z","session":"helper","reason":"progress","step":0,"outcome":"reported"}
# stall {"thread":"thread","at":"1970-01-01T00:00:01.000Z","session":"helper","reason":"progress","step":1,"outcome":"told"}
# Subtest: general stall reports preserve specific reasons and queue takes precedence over progress
ok 1 - general stall reports preserve specific reasons and queue takes precedence over progress
  ---
  duration_ms: 4.00432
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
# duration_ms 109.977979
exit 0
TAP version 13
# stall {"thread":"t1","at":"2023-11-14T22:13:20.000Z","session":"worker-1","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"t1","at":"2023-11-14T22:13:20.000Z","session":"worker-1","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"t1","at":"2023-11-14T22:13:20.000Z","session":"worker-1","reason":"queue","step":1,"outcome":"cleared","cause":"queue"}
# stall {"thread":"t1","at":"2023-11-14T22:13:20.000Z","session":"worker-1","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"t1","at":"2023-11-14T22:13:20.000Z","session":"worker-1","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"t1","at":"2023-11-14T22:13:20.000Z","session":"worker-1","reason":"queue","step":0,"outcome":"reported"}
# Subtest: watchdog clocks an idle head despite delivery permission and resets on a new head
ok 1 - watchdog clocks an idle head despite delivery permission and resets on a new head
  ---
  duration_ms: 5.811502
  type: 'test'
  ...
# Subtest: watchdog respects legitimate holds and ignores old prompt holds and cards
ok 2 - watchdog respects legitimate holds and ignores old prompt holds and cards
  ---
  duration_ms: 0.895806
  type: 'test'
  ...
# Subtest: busy helper notifies supervisors every thirty minutes and activity resets the warning
ok 3 - busy helper notifies supervisors every thirty minutes and activity resets the warning
  ---
  duration_ms: 2.078442
  type: 'test'
  ...
# Subtest: busy lead reports one stall after thirty minutes and running steps prevent warnings
ok 4 - busy lead reports one stall after thirty minutes and running steps prevent warnings
  ---
  duration_ms: 0.505197
  type: 'test'
  ...
1..4
# tests 4
# suites 0
# pass 4
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 101.36933
```
