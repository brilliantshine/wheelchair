# T1b — machine restart admission and plan assignment

Grouped project leads follow the machine's transport switch, just like single-repository project leads. The earlier terminal fallback was based on an incorrect interpretation of the intentionally restricted special-role tools and has been removed. A fresh grouped lead and a terminal-to-native restart both start without terminals. The isolated real hub and machine fixture compares the group and single-project Wheelchair tool profiles, invokes project-lead refresh to resolve both member repositories, and starts a native researcher with `wheelchair_session_start` (`machine/test/multi-repo-workspace.test.js:1080`). The CLI and tmux are scripted doubles; the tool dispatcher, HTTP routes, hub, machine service and Git repositories are real.

## Changes by file and numbered implementation items

| Item | File and result |
|---|---|
| 1. Group lead restart | `machine/service.js:2677` chooses transport once, `machine/service.js:2683` checks every native-required restart, `machine/service.js:2022` refuses a missing checkout, and `machine/lib/native/selection.js:97` accepts an identical terminal workspace without a pin. Passed. |
| 2. Assistant and project lead | `machine/lib/native/selection.js:247` accepts a terminal source of the same kind and thread, with the same project for project leads. Passed, including another enrolled project refused. |
| 3. Group project lead | `machine/lib/native/selection.js:233` checks special starts before ordinary group workspace rules and requires the group's primary to match; `machine/lib/native/selection.js:336` applies the ordinary lead transport rule. Passed actual group-scoped refresh and researcher tool calls at `machine/test/multi-repo-workspace.test.js:1133`. |
| 4. Crashed terminal lead | `machine/lib/native/selection.js:165` recognizes a successful tmux listing without the terminal as stopped and treats an unavailable listing as unknown. Passed. |
| 5. Plan assignment | `machine/lib/native/documents.js:142` adopts in the primary checkout, accepts IDEA alone and permits the matching live terminal source only for an idle handover candidate; `machine/lib/native/documents.js:180` logs adoption failures without failing the lead. Passed group, idea-only, handover, mapper, abort/reuse and refusal tests. |

The service-route fixtures are in `machine/test/multi-repo-workspace.test.js`; `machine/test/native-providers.test.js:652` verifies special selection preserves guarded/planning restrictions.

## Numbered tests

All use the real machine HTTP start route with isolated repositories. Test 7 additionally invokes the tool dispatcher and a real isolated hub. Test 11 starts the mapper through the machine route after succession activation; it does not simulate a provider issuing the mapper tool call.

| Test | Evidence | Result |
|---|---|---|
| 1 | `machine/test/multi-repo-workspace.test.js:1054` | Passed pinned live restart. |
| 2 | `machine/test/multi-repo-workspace.test.js:1049` | Passed unpinned idle handover candidate. |
| 3 | `machine/test/multi-repo-workspace.test.js:1041` | Passed missing member refused and left absent. |
| 4 | `machine/test/multi-repo-workspace.test.js:1032` | Passed changed group, folder and branch refusals. |
| 5 | `machine/test/multi-repo-workspace.test.js:1073` | Passed assistant. |
| 6 | `machine/test/multi-repo-workspace.test.js:1074` | Passed matching project and refusal of another enrolled project. |
| 7 | `machine/test/multi-repo-workspace.test.js:1080` | Passed fresh and restarted native group lead, equal special tools, real group refresh and native researcher via tool. |
| 8 | `machine/test/multi-repo-workspace.test.js:1153` | Passed answered-empty and unanswered tmux cases. |
| 9 | `machine/test/multi-repo-workspace.test.js:1183` | Passed group plan adoption. |
| 10 | `machine/test/multi-repo-workspace.test.js:1188` | Passed IDEA-only adoption. |
| 11 | `machine/test/multi-repo-workspace.test.js:1193` | Passed live candidate, stop, activation and mapper assignment. |
| 12 | `machine/test/multi-repo-workspace.test.js:1207` | Passed succession abort and later assignment reuse. |
| 13 | `machine/test/multi-repo-workspace.test.js:1220` | Passed successful start, log and no assignment. |
| 14 | `machine/test/multi-repo-workspace.test.js:1231` | Passed live non-handover without adoption. |

## Mutation evidence

Each new behavior test was exercised against a deliberate break and restored. Removing terminal workspace recognition broke the group starts; disabling `checkRestart` broke changed-workspace assertions; disabling missing-checkout refusal broke its assertion. Removing terminal special-source recognition broke the assistant/project test, and removing the project comparison made the other enrolled project start. Reintroducing the grouped project-lead terminal fallback broke the corrected native group test. Removing tmux absence evidence broke crashed-lead restart. Disabling resume adoption broke the group, IDEA-only, handover and reuse checks; suppressing the log broke the unadoptable test; accepting any live source broke the non-handover test. Removing the guarded/planning special exclusion broke its focused test. The production code was restored after each mutation.

## Validation

The final machine suite tested code commit `99ca784cb`. It found one known out-of-boundary failure: `machine/test/service.test.js:3880` expects no refusal code, while the intended result is `native_settings`; the lead confirmed the assertion is stale and another task owns it. The targeted command and the isolated service-file rerun reproduce it. The viewer command still has six pilot and two special-test failures because those fixtures change native startup options after startup; the separate T10 task owns them, and the two file reruns reproduce them. The lead has both findings. The native runner check passed with one zsh skip.

The first attempt to start the researcher through the real hub waited because the fixture selected an unenrolled provider. Setting the fixture's researcher provider to its enrolled Codex provider made the complete group-tool test pass. No group-only failure was found.


`node --test --test-name-pattern 'group project lead uses native' machine/test/multi-repo-workspace.test.js (after fixture provider selection)`

```text
exit 0
TAP version 13
# Subtest: group project lead uses native special tools after restart and starts a researcher
ok 1 - group project lead uses native special tools after restart and starts a researcher
  ---
  duration_ms: 1239.341431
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
# duration_ms 1359.800764
```

`node --test --test-name-pattern 'group project lead uses native' machine/test/multi-repo-workspace.test.js (deliberately reintroduced fallback)`

```text
exit 1
TAP version 13
# Subtest: group project lead uses native special tools after restart and starts a researcher
not ok 1 - group project lead uses native special tools after restart and starts a researcher
  ---
  duration_ms: 382.846597
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w69/machine/test/multi-repo-workspace.test.js:1080:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:
    + actual - expected
    
    + 'terminal'
    - 'native'
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 'native'
  actual: 'terminal'
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w69/machine/test/multi-repo-workspace.test.js:1091:12)
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async startSubtestAfterBootstrap (node:internal/test_runner/harness:296:3)
  ...
1..1
# tests 1
# suites 0
# pass 0
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 500.306801
```

`node --test machine/test/native-providers.test.js machine/test/service.test.js machine/test/service-live-restart.test.js machine/test/multi-repo-workspace.test.js`

```text
exit 1
# machine service listening on 127.0.0.1:44715
# Subtest: a lead checkout on another branch or used by a live session is refused intact
ok 349 - a lead checkout on another branch or used by a live session is refused intact
  ---
  duration_ms: 305.678917
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43159
# Subtest: a lead branch without its checkout is not reused
ok 350 - a lead branch without its checkout is not reused
  ---
  duration_ms: 209.116413
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38793
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=99 outcome=terminal-refusal
# Subtest: reused lead checkout remains owned when replacement fails after its session is saved
ok 351 - reused lead checkout remains owned when replacement fails after its session is saved
  ---
  duration_ms: 347.594234
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40693
# Subtest: archive finds a reused lead checkout exactly once with or without the original session record
    # Subtest: owned
    ok 1 - owned
      ---
      duration_ms: 492.932722
      type: 'test'
      ...
# machine service listening on 127.0.0.1:37719
    # Subtest: unowned
    ok 2 - unowned
      ---
      duration_ms: 399.578538
      type: 'test'
      ...
# machine service listening on 127.0.0.1:38305
    # Subtest: absent
    ok 3 - absent
      ---
      duration_ms: 371.764033
      type: 'test'
      ...
    1..3
ok 352 - archive finds a reused lead checkout exactly once with or without the original session record
  ---
  duration_ms: 1265.027504
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43763
# Subtest: a lead checkout owned by another thread or repository is refused intact
ok 353 - a lead checkout owned by another thread or repository is refused intact
  ---
  duration_ms: 278.875901
  type: 'test'
  ...
# machine service listening on 127.0.0.1:37521
# Subtest: a lead checkout is not reused while another session in its thread is starting
ok 354 - a lead checkout is not reused while another session in its thread is starting
  ---
  duration_ms: 289.190178
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38705
# Subtest: lead checkout reuse requires same-thread native owners to be confirmed stopped
ok 355 - lead checkout reuse requires same-thread native owners to be confirmed stopped
  ---
  duration_ms: 541.418942
  type: 'test'
  ...
1..355
# tests 397
# suites 0
# pass 396
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 54825.091053
```

`node --test machine/test/service.test.js (outside-boundary file rerun)`

```text
exit 1
# machine service listening on 127.0.0.1:35445
# Subtest: a lead checkout on another branch or used by a live session is refused intact
ok 184 - a lead checkout on another branch or used by a live session is refused intact
  ---
  duration_ms: 294.51942
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40377
# Subtest: a lead branch without its checkout is not reused
ok 185 - a lead branch without its checkout is not reused
  ---
  duration_ms: 192.797503
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34273
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=67 outcome=terminal-refusal
# Subtest: reused lead checkout remains owned when replacement fails after its session is saved
ok 186 - reused lead checkout remains owned when replacement fails after its session is saved
  ---
  duration_ms: 287.265539
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41361
# Subtest: archive finds a reused lead checkout exactly once with or without the original session record
    # Subtest: owned
    ok 1 - owned
      ---
      duration_ms: 362.357925
      type: 'test'
      ...
# machine service listening on 127.0.0.1:35077
    # Subtest: unowned
    ok 2 - unowned
      ---
      duration_ms: 380.111457
      type: 'test'
      ...
# machine service listening on 127.0.0.1:41965
    # Subtest: absent
    ok 3 - absent
      ---
      duration_ms: 372.867464
      type: 'test'
      ...
    1..3
ok 187 - archive finds a reused lead checkout exactly once with or without the original session record
  ---
  duration_ms: 1116.322374
  type: 'test'
  ...
# machine service listening on 127.0.0.1:36709
# Subtest: a lead checkout owned by another thread or repository is refused intact
ok 188 - a lead checkout owned by another thread or repository is refused intact
  ---
  duration_ms: 241.193657
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38119
# Subtest: a lead checkout is not reused while another session in its thread is starting
ok 189 - a lead checkout is not reused while another session in its thread is starting
  ---
  duration_ms: 230.658549
  type: 'test'
  ...
# machine service listening on 127.0.0.1:45649
# Subtest: lead checkout reuse requires same-thread native owners to be confirmed stopped
ok 190 - lead checkout reuse requires same-thread native owners to be confirmed stopped
  ---
  duration_ms: 416.194865
  type: 'test'
  ...
1..190
# tests 193
# suites 0
# pass 192
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 53830.8669
```

`node --test machine/test/native-runner.test.js`

```text
exit 0
ok 160 - login output outside markers is ignored with and without newlines
  ---
  duration_ms: 94.774597
  type: 'test'
  ...
# Subtest: login read ends with the shell when a startup program keeps its output open
ok 161 - login read ends with the shell when a startup program keeps its output open
  ---
  duration_ms: 44.377966
  type: 'test'
  ...
# Subtest: failed login keeps service and session environment and warns once without retry
ok 162 - failed login keeps service and session environment and warns once without retry
  ---
  duration_ms: 22.947608
  type: 'test'
  ...
# Subtest: timed out login kills its process group and warns once
ok 163 - timed out login kills its process group and warns once
  ---
  duration_ms: 1050.040224
  type: 'test'
  ...
# Subtest: login cannot see the session token and session values override startup files
ok 164 - login cannot see the session token and session values override startup files
  ---
  duration_ms: 40.926442
  type: 'test'
  ...
# Subtest: concurrent first commands share one login read
ok 165 - concurrent first commands share one login read
  ---
  duration_ms: 44.304175
  type: 'test'
  ...
# Subtest: old flat shell environment still runs commands
ok 166 - old flat shell environment still runs commands
  ---
  duration_ms: 3.527891
  type: 'test'
  ...
# Subtest: zsh login reads interactive PATH
ok 167 - zsh login reads interactive PATH # SKIP zsh is not installed
  ---
  duration_ms: 0.200154
  type: 'test'
  ...
# Subtest: cancelled login starts no command and a later turn reads again
ok 168 - cancelled login starts no command and a later turn reads again
  ---
  duration_ms: 66.62962
  type: 'test'
  ...
# Subtest: bad login output uses the old environment without retry
ok 169 - bad login output uses the old environment without retry
  ---
  duration_ms: 9.211172
  type: 'test'
  ...
# Subtest: overlapping commands survive a login shell startup output larger than a pipe buffer
ok 170 - overlapping commands survive a login shell startup output larger than a pipe buffer
  ---
  duration_ms: 40.046026
  type: 'test'
  ...
# Subtest: session Windows environment overrides the login PATH last
ok 171 - session Windows environment overrides the login PATH last
  ---
  duration_ms: 39.016621
  type: 'test'
  ...
1..171
# tests 171
# suites 0
# pass 170
# fail 0
# cancelled 0
# skipped 1
# todo 0
# duration_ms 29533.928068
```

`npm --prefix viewer test -- test/app-planning-remote-single.test.js test/app-native-pilot.test.js test/app-native-special.test.js`

```text
exit 1
  ---
  duration_ms: 11685.811367
  type: 'test'
  ...
# machine service listening on 127.0.0.1:39529
# Subtest: a native lead shares a workspace file and its replacement builder inherits only a registered image
ok 51 - a native lead shares a workspace file and its replacement builder inherits only a registered image
  ---
  duration_ms: 2915.547505
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34927
# machine: launch hop=machine-start action=start attempt=strict elapsed_ms=2 outcome=terminal-refusal
# Subtest: strict native pilot refuses an ineligible drafter without opening a terminal
ok 52 - strict native pilot refuses an ineligible drafter without opening a terminal
  ---
  duration_ms: 1947.034138
  type: 'test'
  ...
# machine service listening on 127.0.0.1:36535
# Subtest: a stream reviewer reports committed evidence to the lead
ok 53 - a stream reviewer reports committed evidence to the lead
  ---
  duration_ms: 1742.034199
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43951
# Subtest: a stream reviewer reports committed evidence to the lead across repositories
ok 54 - a stream reviewer reports committed evidence to the lead across repositories
  ---
  duration_ms: 1733.833703
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44907
# Subtest: a stream mapper reports committed evidence to the lead
ok 55 - a stream mapper reports committed evidence to the lead
  ---
  duration_ms: 1638.333778
  type: 'test'
  ...
# machine service listening on 127.0.0.1:39567
# Subtest: a stream mapper reports committed evidence to the lead across repositories
ok 56 - a stream mapper reports committed evidence to the lead across repositories
  ---
  duration_ms: 1742.433082
  type: 'test'
  ...
# machine service listening on 127.0.0.1:36337
# Subtest: a stream designer reports committed evidence to the lead
ok 57 - a stream designer reports committed evidence to the lead
  ---
  duration_ms: 1648.454061
  type: 'test'
  ...
# machine service listening on 127.0.0.1:46657
# Subtest: a stream designer reports committed evidence to the lead across repositories
ok 58 - a stream designer reports committed evidence to the lead across repositories
  ---
  duration_ms: 1787.236562
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40795
# machine: launch hop=machine-forward action=start attempt=refused-build elapsed_ms=4 outcome=terminal-refusal
# machine: launch hop=machine-forward action=start attempt=refused-build elapsed_ms=2 outcome=terminal-refusal
# machine: launch hop=machine-forward action=start attempt=refused-build elapsed_ms=3 outcome=terminal-refusal
# Subtest: hub refusals reach Codex, MCP and Pi through the machine service
ok 59 - hub refusals reach Codex, MCP and Pi through the machine service
  ---
  duration_ms: 769.766248
  type: 'test'
  ...
1..59
# tests 81
# suites 0
# pass 73
# fail 8
# cancelled 0
# skipped 0
# todo 0
# duration_ms 139919.429042
```

`npm --prefix viewer test -- test/app-native-pilot.test.js (outside-boundary file rerun)`

```text
exit 1
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 'native'
  actual: 'terminal'
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w69/viewer/test/app-native-pilot.test.js:1326:12)
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# stall {"thread":"t5","at":"2026-12-28T11:13:22.767Z","session":"wc-t5-ver","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"t5","at":"2026-12-28T11:13:22.768Z","session":"wc-t5-ver","reason":"turn_failed","step":1,"outcome":"told"}
# stall {"thread":"t5","at":"2026-12-28T11:13:22.773Z","session":"wc-t5-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"t5","at":"2026-12-28T11:13:22.778Z","session":"wc-t5-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"t6","at":"2026-12-28T11:13:22.795Z","session":"wc-t6-lead","reason":"startup","step":0,"outcome":"reported"}
# stall {"thread":"t6","at":"2026-12-28T11:13:22.795Z","session":"wc-t6-lead","reason":"startup","step":2,"outcome":"card"}
# stall {"thread":"t7","at":"2026-12-28T11:13:22.803Z","session":"wc-t7-ver","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"t7","at":"2026-12-28T11:13:22.803Z","session":"wc-t7-ver","reason":"turn_failed","step":1,"outcome":"told"}
# Subtest: native Antigravity refusal follow-up, pre-emption, dedupe, fast receipt, exhaustion and exceptions
ok 15 - native Antigravity refusal follow-up, pre-emption, dedupe, fast receipt, exhaustion and exceptions
  ---
  duration_ms: 136.941762
  type: 'test'
  ...
# machine: Ignoring legacy native_runtime configuration
# machine service listening on 127.0.0.1:44365
# To /tmp/wc-1000/126895ef8a88/wheelchair-test-run-1097205-YaUfKd/real-machine-MC7NlO/origin.git
#    4b5cc52..ce5d028  main -> main
# machine: launch hop=machine-start action=start attempt=d0bb1be3-5971-4b5e-8046-6c02d01ceca4 elapsed_ms=1206 outcome=success
# Subtest: slow native Windows copy and server join the hub retry
not ok 16 - slow native Windows copy and server join the hub retry
  ---
  duration_ms: 14061.205938
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w69/viewer/test/app-native-pilot.test.js:1721:1'
  failureType: 'testCodeFailure'
  error: 'server waiting'
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  operator: 'fail'
  stack: |-
    until (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w69/viewer/test/app-native-pilot.test.js:18:10)
    async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w69/viewer/test/app-native-pilot.test.js:1789:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# machine: Ignoring legacy native_runtime configuration
# machine service listening on 127.0.0.1:42939
# Subtest: restart settles an actual native lead whose start reply was lost or answered 500
    # Subtest: lost
    ok 1 - lost
      ---
      duration_ms: 836.198629
      type: 'test'
      ...
# machine: Ignoring legacy native_runtime configuration
# machine service listening on 127.0.0.1:39083
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=102 outcome=failure
    # Subtest: 500
    ok 2 - 500
      ---
      duration_ms: 827.480001
      type: 'test'
      ...
    1..2
ok 17 - restart settles an actual native lead whose start reply was lost or answered 500
  ---
  duration_ms: 1664.180521
  type: 'test'
  ...
1..17
# tests 39
# suites 0
# pass 33
# fail 6
# cancelled 0
# skipped 0
# todo 0
# duration_ms 29496.631626
```

`npm --prefix viewer test -- test/app-native-special.test.js (outside-boundary file rerun)`

```text
exit 1
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w69/viewer/test/app-native-special.test.js:184:10)
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async startSubtestAfterBootstrap (node:internal/test_runner/harness:296:3)
  ...
# machine service listening on 127.0.0.1:45841
# Subtest: claude native assistant and project lead use separate authenticated tools and accept direct corrections
not ok 2 - claude native assistant and project lead use separate authenticated tools and accept direct corrections
  ---
  duration_ms: 2130.066202
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w69/viewer/test/app-native-special.test.js:72:40'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:
    + actual - expected
    
    + 'terminal'
    - 'native'
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 'native'
  actual: 'terminal'
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w69/viewer/test/app-native-special.test.js:184:10)
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# Subtest: assistant live restart uses the native-only request and adopts its receipt
ok 3 - assistant live restart uses the native-only request and adopts its receipt
  ---
  duration_ms: 270.212468
  type: 'test'
  ...
# Subtest: assistant live restart uses the tmux request and adopts its receipt
ok 4 - assistant live restart uses the tmux request and adopts its receipt
  ---
  duration_ms: 43.735444
  type: 'test'
  ...
# stall {"thread":"pl-event","at":"2026-12-28T11:13:42.199Z","session":"wc-pl-event-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"pl-event","at":"2026-12-28T11:13:42.204Z","session":"wc-pl-event-lead","reason":"turn_failed","step":2,"outcome":"card"}
# Subtest: agy restricted project follow-update refusal creates no ordinary prompt and marks schedule run interrupted on event and receipt paths
ok 5 - agy restricted project follow-update refusal creates no ordinary prompt and marks schedule run interrupted on event and receipt paths
  ---
  duration_ms: 29.875623
  type: 'test'
  ...
# stall {"thread":"sp-assistant","at":"2026-12-28T11:13:42.244Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"sp-assistant","at":"2026-12-28T11:13:42.247Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"sp-assistant","at":"2026-12-28T11:13:42.255Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":2,"outcome":"cleared","cause":"turn"}
# stall {"thread":"sp-assistant","at":"2026-12-28T11:13:42.261Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"sp-assistant","at":"2026-12-28T11:13:42.263Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"sp-assistant","at":"2026-12-28T11:13:42.265Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":2,"outcome":"cleared","cause":"turn"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T11:13:42.343Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T11:13:42.348Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T11:13:42.352Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":2,"outcome":"cleared","cause":"turn"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T11:13:42.361Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T11:13:42.363Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T11:13:42.366Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":2,"outcome":"cleared","cause":"turn"}
# Subtest: empty assistant and project-lead turns retry once and keep one Restart lead card until a reply
ok 6 - empty assistant and project-lead turns retry once and keep one Restart lead card until a reply
  ---
  duration_ms: 154.093812
  type: 'test'
  ...
1..6
# tests 6
# suites 0
# pass 4
# fail 2
# cancelled 0
# skipped 0
# todo 0
# duration_ms 3557.446534
```

`bash machine/test/run.sh`

```text
exit 1
ok 2585 - driver loads after the main window
  ---
  duration_ms: 1.456922
  type: 'test'
  ...
# Subtest: blocked quit is retried after three seconds
ok 2586 - blocked quit is retried after three seconds
  ---
  duration_ms: 1.001178
  type: 'test'
  ...
# Subtest: second session reuses the same process across lead stop
ok 2587 - second session reuses the same process across lead stop
  ---
  duration_ms: 0.621531
  type: 'test'
  ...
# Subtest: restart preserves ownership and process creation time
ok 2588 - restart preserves ownership and process creation time
  ---
  duration_ms: 0.620689
  type: 'test'
  ...
# Subtest: archive retains both folders without asking again
ok 2589 - archive retains both folders without asking again
  ---
  duration_ms: 1.208286
  type: 'test'
  ...
# Subtest: silent editor with no recognizable save prompt lacks coverage
ok 2590 - silent editor with no recognizable save prompt lacks coverage
  ---
  duration_ms: 1.355187
  type: 'test'
  ...
# Subtest: cancel keeps the modified scene in the same editor
ok 2591 - cancel keeps the modified scene in the same editor
  ---
  duration_ms: 0.553962
  type: 'test'
  ...
# Subtest: worker exit, dirty refusal, commit, preparation, merge and removal
ok 2592 - worker exit, dirty refusal, commit, preparation, merge and removal
  ---
  duration_ms: 1.585379
  type: 'test'
  ...
# Subtest: Godot scenario selection parses one, list and all, and rejects unknown
ok 2593 - Godot scenario selection parses one, list and all, and rejects unknown
  ---
  duration_ms: 0.27661
  type: 'test'
  ...
# Subtest: Godot preflight refuses a running Godot process
ok 2594 - Godot preflight refuses a running Godot process
  ---
  duration_ms: 0.208449
  type: 'test'
  ...
# Subtest: Godot process scan requires an explicit JSON list
ok 2595 - Godot process scan requires an explicit JSON list
  ---
  duration_ms: 0.19832
  type: 'test'
  ...
# Subtest: Godot driver answer waits for complete JSON
ok 2596 - Godot driver answer waits for complete JSON
  ---
  duration_ms: 0.306597
  type: 'test'
  ...
1..2596
# tests 2680
# suites 0
# pass 2676
# fail 1
# cancelled 0
# skipped 3
# todo 0
# duration_ms 345576.467897
```

## Choices

- `selection.js`: preserve workspace safeguards for a pinned `auto` start, since that pin makes the optional start native.
- `selection.js`: treat a missing tmux probe as unknown, matching an unanswered probe.
- `selection.js`: preserve guarded/planning exclusions after moving special admission before group admission; added a focused regression.
- `documents.js`: require a committed IDEA and validate the PLAN slug when a PLAN exists; log a generic message without paths or plan text.
- `multi-repo-workspace.test.js`: reuse the isolated real-service fixture, runner and tmux doubles, and real Git workspaces; drive succession abort and activation through HTTP.
- `multi-repo-workspace.test.js`: use an isolated real hub and the native tool dispatcher to compare group and single profiles and exercise project refresh and researcher start through the actual routes.
- `multi-repo-workspace.test.js`: enroll both candidate projects before the wrong-project test, so enrollment cannot mask an identity regression.
- `multi-repo-workspace.test.js`: keep the terminal source in the fake tmux listing for both live restart variants.
