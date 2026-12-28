# T1b — machine restart admission and plan assignment

Grouped project leads follow the machine's transport switch, just like single-repository project leads. The earlier terminal fallback was based on an incorrect interpretation of the intentionally restricted special-role tools and has been removed. A fresh grouped lead and a terminal-to-native restart both start without terminals. The isolated real hub and machine fixture compares the group and single-project Wheelchair tool profiles, invokes project-lead refresh to resolve both member repositories, and starts a native researcher with `wheelchair_session_start` (`machine/test/multi-repo-workspace.test.js:1080`). The CLI and tmux are scripted doubles; the tool dispatcher, HTTP routes, hub, machine service and Git repositories are real.

## Changes by file and numbered implementation items

| Item | File and result |
|---|---|
| 1. Group lead restart | `machine/service.js:2677` chooses transport once, `machine/service.js:2683` checks every native-required restart, `machine/service.js:2022` refuses a missing checkout, and `machine/lib/native/selection.js:97` accepts an identical terminal workspace without a pin. Passed. |
| 2. Assistant and project lead | `machine/lib/native/selection.js:247` accepts a terminal source of the same kind and thread, with the same project for project leads. Passed, including another enrolled project refused. |
| 3. Group project lead | `machine/lib/native/selection.js:233` checks special starts before ordinary group workspace rules and requires the group's primary to match; `machine/lib/native/selection.js:336` applies the ordinary lead transport rule. Passed actual group-scoped refresh and researcher tool calls at `machine/test/multi-repo-workspace.test.js:1133`. |
| 4. Crashed terminal lead | `machine/lib/native/selection.js:165` recognizes a successful tmux listing without the terminal as stopped and treats an unavailable listing as unknown. Passed. |
| 5. Plan assignment | `machine/lib/native/documents.js:142` adopts in the primary checkout, accepts IDEA alone and permits the matching live terminal source only for an idle handover candidate; `machine/lib/native/documents.js:180` validates saved assignments before catching only adoption failures; its log names the session. Passed group, idea-only, handover, mapper, abort/reuse and refusal tests. |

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
| 14 | `machine/test/multi-repo-workspace.test.js:1253` | Passed live non-handover without adoption. |

A separate service-route regression at `machine/test/multi-repo-workspace.test.js:1231` verifies that a saved assignment from another actual checkout refuses the lead restart.

## Mutation evidence

Each new behavior test was exercised against a deliberate break and restored. Removing terminal workspace recognition broke the group starts; disabling `checkRestart` broke changed-workspace assertions; disabling missing-checkout refusal broke its assertion. Removing terminal special-source recognition broke the assistant/project test, and removing the project comparison made the other enrolled project start. Reintroducing the grouped project-lead terminal fallback broke the corrected native group test. Removing tmux absence evidence broke crashed-lead restart. Disabling resume adoption broke the group, IDEA-only, handover and reuse checks; suppressing the log broke the unadoptable test; accepting any live source broke the non-handover test. Swallowing the saved-assignment error made the other-checkout restart incorrectly succeed (201 instead of 409). Removing the guarded/planning special exclusion broke its focused test. The production code was restored after each mutation.

## Validation

The earlier machine suite tested code commit `13552a851`, before the later fixture-only changes below. Its sole failure in this worktree is the stale `machine/test/service.test.js:3880` expectation: actual `native_settings`, expected undefined. The sub-lead confirmed that assertion is fixed on the thread branch in `e9972431b`; this task did not edit that file. The targeted command and isolated service-file rerun reproduce the same failure here. The viewer command has six pilot and two special-test failures from fixtures that set native options after startup, assigned separately to T10; the individual file reruns reproduce them. The native runner check passed with one zsh skip.

The first attempt to start the researcher through the real hub waited because the fixture selected an unenrolled provider. Setting the fixture's researcher provider to its enrolled Codex provider made the complete group-tool test pass. No group-only failure was found. The saved-assignment regression was also observed failing before the fix and under a deliberate reintroduction of the swallowed error; the successful focused run includes both new cases.

`node --test --test-name-pattern 'group project lead uses native|native group restart adopts' machine/test/multi-repo-workspace.test.js`

```text
exit 0
TAP version 13
# Subtest: group project lead uses native special tools after restart and starts a researcher
ok 1 - group project lead uses native special tools after restart and starts a researcher
  ---
  duration_ms: 1234.793323
  type: 'test'
  ...
# Subtest: native group restart adopts only a matching terminal lead plan and preserves it across handover
    # Subtest: adopts a committed group plan
    ok 1 - adopts a committed group plan
      ---
      duration_ms: 178.671833
      type: 'test'
      ...
    # Subtest: adopts an idea without a plan
    ok 2 - adopts an idea without a plan
      ---
      duration_ms: 163.799883
      type: 'test'
      ...
    # Subtest: a live handover passes the plan to its mapper
    ok 3 - a live handover passes the plan to its mapper
      ---
      duration_ms: 237.37113
      type: 'test'
      ...
    # Subtest: a dropped handover leaves its assignment for a later start
    ok 4 - a dropped handover leaves its assignment for a later start
      ---
      duration_ms: 241.763667
      type: 'test'
      ...
    # Subtest: unadoptable plan logs and does not stop the lead
    ok 5 - unadoptable plan logs and does not stop the lead
      ---
      duration_ms: 159.852249
      type: 'test'
      ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=56 outcome=terminal-refusal
    # Subtest: a saved assignment from another checkout refuses the restart
    ok 6 - a saved assignment from another checkout refuses the restart
      ---
      duration_ms: 411.265467
      type: 'test'
      ...
# machine: wc-plan-8-other: existing plan could not be adopted
    # Subtest: a live lead gives no plan to a start that is not its handover
    ok 7 - a live lead gives no plan to a start that is not its handover
      ---
      duration_ms: 157.085257
      type: 'test'
      ...
    1..7
ok 2 - native group restart adopts only a matching terminal lead plan and preserves it across handover
  ---
  duration_ms: 1647.41039
  type: 'test'
  ...
1..2
# tests 9
# suites 0
# pass 9
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 3013.424315
```

`node --test --test-name-pattern 'native group restart adopts' machine/test/multi-repo-workspace.test.js (deliberately swallowed assignment error)`

```text
exit 1
      ---
      duration_ms: 210.541398
      type: 'test'
      ...
    # Subtest: adopts an idea without a plan
    ok 2 - adopts an idea without a plan
      ---
      duration_ms: 170.891716
      type: 'test'
      ...
    # Subtest: a live handover passes the plan to its mapper
    ok 3 - a live handover passes the plan to its mapper
      ---
      duration_ms: 225.870143
      type: 'test'
      ...
    # Subtest: a dropped handover leaves its assignment for a later start
    ok 4 - a dropped handover leaves its assignment for a later start
      ---
      duration_ms: 229.251233
      type: 'test'
      ...
    # Subtest: unadoptable plan logs and does not stop the lead
    ok 5 - unadoptable plan logs and does not stop the lead
      ---
      duration_ms: 154.585368
      type: 'test'
      ...
# machine: wc-plan-7-changed-assignment: existing plan could not be adopted
    # Subtest: a saved assignment from another checkout refuses the restart
    not ok 6 - a saved assignment from another checkout refuses the restart
      ---
      duration_ms: 417.398927
      type: 'test'
      location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w69/machine/test/multi-repo-workspace.test.js:1231:13'
      failureType: 'testCodeFailure'
      error: |-
        Expected values to be strictly equal:

        201 !== 409

      code: 'ERR_ASSERTION'
      name: 'AssertionError'
      expected: 409
      actual: 201
      operator: 'strictEqual'
      stack: |-
        TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w69/machine/test/multi-repo-workspace.test.js:1250:14)
        process.processTicksAndRejections (node:internal/process/task_queues:103:5)
        async Test.run (node:internal/test_runner/test:1054:7)
        async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w69/machine/test/multi-repo-workspace.test.js:1231:5)
        async Test.run (node:internal/test_runner/test:1054:7)
        async startSubtestAfterBootstrap (node:internal/test_runner/harness:296:3)
      ...
# machine: wc-plan-8-other: existing plan could not be adopted
    # Subtest: a live lead gives no plan to a start that is not its handover
    ok 7 - a live lead gives no plan to a start that is not its handover
      ---
      duration_ms: 155.794705
      type: 'test'
      ...
    1..7
not ok 1 - native group restart adopts only a matching terminal lead plan and preserves it across handover
  ---
  duration_ms: 1673.646251
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w69/machine/test/multi-repo-workspace.test.js:1162:1'
  failureType: 'subtestsFailed'
  error: '1 subtest failed'
  code: 'ERR_TEST_FAILURE'
  ...
1..1
# tests 8
# suites 0
# pass 6
# fail 2
# cancelled 0
# skipped 0
# todo 0
# duration_ms 1791.22936
```

`node --test machine/test/native-providers.test.js machine/test/service.test.js machine/test/service-live-restart.test.js machine/test/multi-repo-workspace.test.js`

```text
exit 1
# machine service listening on 127.0.0.1:32781
# Subtest: a lead checkout on another branch or used by a live session is refused intact
ok 349 - a lead checkout on another branch or used by a live session is refused intact
  ---
  duration_ms: 295.482954
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33661
# Subtest: a lead branch without its checkout is not reused
ok 350 - a lead branch without its checkout is not reused
  ---
  duration_ms: 226.094092
  type: 'test'
  ...
# machine service listening on 127.0.0.1:46725
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=80 outcome=terminal-refusal
# Subtest: reused lead checkout remains owned when replacement fails after its session is saved
ok 351 - reused lead checkout remains owned when replacement fails after its session is saved
  ---
  duration_ms: 320.289181
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33911
# Subtest: archive finds a reused lead checkout exactly once with or without the original session record
    # Subtest: owned
    ok 1 - owned
      ---
      duration_ms: 398.787461
      type: 'test'
      ...
# machine service listening on 127.0.0.1:40409
    # Subtest: unowned
    ok 2 - unowned
      ---
      duration_ms: 402.384303
      type: 'test'
      ...
# machine service listening on 127.0.0.1:40243
    # Subtest: absent
    ok 3 - absent
      ---
      duration_ms: 351.883797
      type: 'test'
      ...
    1..3
ok 352 - archive finds a reused lead checkout exactly once with or without the original session record
  ---
  duration_ms: 1153.846246
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35111
# Subtest: a lead checkout owned by another thread or repository is refused intact
ok 353 - a lead checkout owned by another thread or repository is refused intact
  ---
  duration_ms: 239.276764
  type: 'test'
  ...
# machine service listening on 127.0.0.1:36683
# Subtest: a lead checkout is not reused while another session in its thread is starting
ok 354 - a lead checkout is not reused while another session in its thread is starting
  ---
  duration_ms: 232.909281
  type: 'test'
  ...
# machine service listening on 127.0.0.1:46751
# Subtest: lead checkout reuse requires same-thread native owners to be confirmed stopped
ok 355 - lead checkout reuse requires same-thread native owners to be confirmed stopped
  ---
  duration_ms: 423.54796
  type: 'test'
  ...
1..355
# tests 398
# suites 0
# pass 397
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 52807.345882
```

`node --test machine/test/service.test.js (outside-boundary file rerun)`

```text
exit 1
# machine service listening on 127.0.0.1:45039
# Subtest: a lead checkout on another branch or used by a live session is refused intact
ok 184 - a lead checkout on another branch or used by a live session is refused intact
  ---
  duration_ms: 284.183168
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43329
# Subtest: a lead branch without its checkout is not reused
ok 185 - a lead branch without its checkout is not reused
  ---
  duration_ms: 198.792703
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40009
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=68 outcome=terminal-refusal
# Subtest: reused lead checkout remains owned when replacement fails after its session is saved
ok 186 - reused lead checkout remains owned when replacement fails after its session is saved
  ---
  duration_ms: 289.837673
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38547
# Subtest: archive finds a reused lead checkout exactly once with or without the original session record
    # Subtest: owned
    ok 1 - owned
      ---
      duration_ms: 372.487689
      type: 'test'
      ...
# machine service listening on 127.0.0.1:36237
    # Subtest: unowned
    ok 2 - unowned
      ---
      duration_ms: 367.590493
      type: 'test'
      ...
# machine service listening on 127.0.0.1:42057
    # Subtest: absent
    ok 3 - absent
      ---
      duration_ms: 369.355136
      type: 'test'
      ...
    1..3
ok 187 - archive finds a reused lead checkout exactly once with or without the original session record
  ---
  duration_ms: 1110.298998
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34093
# Subtest: a lead checkout owned by another thread or repository is refused intact
ok 188 - a lead checkout owned by another thread or repository is refused intact
  ---
  duration_ms: 236.206409
  type: 'test'
  ...
# machine service listening on 127.0.0.1:46655
# Subtest: a lead checkout is not reused while another session in its thread is starting
ok 189 - a lead checkout is not reused while another session in its thread is starting
  ---
  duration_ms: 230.314488
  type: 'test'
  ...
# machine service listening on 127.0.0.1:37561
# Subtest: lead checkout reuse requires same-thread native owners to be confirmed stopped
ok 190 - lead checkout reuse requires same-thread native owners to be confirmed stopped
  ---
  duration_ms: 421.449847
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
# duration_ms 53821.114359
```

`node --test machine/test/native-runner.test.js`

```text
exit 0
ok 160 - login output outside markers is ignored with and without newlines
  ---
  duration_ms: 88.430212
  type: 'test'
  ...
# Subtest: login read ends with the shell when a startup program keeps its output open
ok 161 - login read ends with the shell when a startup program keeps its output open
  ---
  duration_ms: 46.396401
  type: 'test'
  ...
# Subtest: failed login keeps service and session environment and warns once without retry
ok 162 - failed login keeps service and session environment and warns once without retry
  ---
  duration_ms: 27.365291
  type: 'test'
  ...
# Subtest: timed out login kills its process group and warns once
ok 163 - timed out login kills its process group and warns once
  ---
  duration_ms: 1025.127356
  type: 'test'
  ...
# Subtest: login cannot see the session token and session values override startup files
ok 164 - login cannot see the session token and session values override startup files
  ---
  duration_ms: 41.467606
  type: 'test'
  ...
# Subtest: concurrent first commands share one login read
ok 165 - concurrent first commands share one login read
  ---
  duration_ms: 43.310868
  type: 'test'
  ...
# Subtest: old flat shell environment still runs commands
ok 166 - old flat shell environment still runs commands
  ---
  duration_ms: 3.47535
  type: 'test'
  ...
# Subtest: zsh login reads interactive PATH
ok 167 - zsh login reads interactive PATH # SKIP zsh is not installed
  ---
  duration_ms: 0.083359
  type: 'test'
  ...
# Subtest: cancelled login starts no command and a later turn reads again
ok 168 - cancelled login starts no command and a later turn reads again
  ---
  duration_ms: 64.131197
  type: 'test'
  ...
# Subtest: bad login output uses the old environment without retry
ok 169 - bad login output uses the old environment without retry
  ---
  duration_ms: 11.693909
  type: 'test'
  ...
# Subtest: overlapping commands survive a login shell startup output larger than a pipe buffer
ok 170 - overlapping commands survive a login shell startup output larger than a pipe buffer
  ---
  duration_ms: 40.772724
  type: 'test'
  ...
# Subtest: session Windows environment overrides the login PATH last
ok 171 - session Windows environment overrides the login PATH last
  ---
  duration_ms: 39.7272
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
# duration_ms 29167.147591
```

`npm --prefix viewer test -- test/app-planning-remote-single.test.js test/app-native-pilot.test.js test/app-native-special.test.js`

```text
exit 1
  ---
  duration_ms: 11705.326052
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40087
# Subtest: a native lead shares a workspace file and its replacement builder inherits only a registered image
ok 51 - a native lead shares a workspace file and its replacement builder inherits only a registered image
  ---
  duration_ms: 2901.59796
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44651
# machine: launch hop=machine-start action=start attempt=strict elapsed_ms=1 outcome=terminal-refusal
# Subtest: strict native pilot refuses an ineligible drafter without opening a terminal
ok 52 - strict native pilot refuses an ineligible drafter without opening a terminal
  ---
  duration_ms: 1803.792251
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33759
# Subtest: a stream reviewer reports committed evidence to the lead
ok 53 - a stream reviewer reports committed evidence to the lead
  ---
  duration_ms: 1746.324104
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33757
# Subtest: a stream reviewer reports committed evidence to the lead across repositories
ok 54 - a stream reviewer reports committed evidence to the lead across repositories
  ---
  duration_ms: 1747.920121
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38997
# Subtest: a stream mapper reports committed evidence to the lead
ok 55 - a stream mapper reports committed evidence to the lead
  ---
  duration_ms: 1555.194395
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40531
# Subtest: a stream mapper reports committed evidence to the lead across repositories
ok 56 - a stream mapper reports committed evidence to the lead across repositories
  ---
  duration_ms: 1770.125925
  type: 'test'
  ...
# machine service listening on 127.0.0.1:45131
# Subtest: a stream designer reports committed evidence to the lead
ok 57 - a stream designer reports committed evidence to the lead
  ---
  duration_ms: 1572.143295
  type: 'test'
  ...
# machine service listening on 127.0.0.1:36105
# Subtest: a stream designer reports committed evidence to the lead across repositories
ok 58 - a stream designer reports committed evidence to the lead across repositories
  ---
  duration_ms: 1822.796941
  type: 'test'
  ...
# machine service listening on 127.0.0.1:32909
# machine: launch hop=machine-forward action=start attempt=refused-build elapsed_ms=6 outcome=terminal-refusal
# machine: launch hop=machine-forward action=start attempt=refused-build elapsed_ms=3 outcome=terminal-refusal
# machine: launch hop=machine-forward action=start attempt=refused-build elapsed_ms=3 outcome=terminal-refusal
# Subtest: hub refusals reach Codex, MCP and Pi through the machine service
ok 59 - hub refusals reach Codex, MCP and Pi through the machine service
  ---
  duration_ms: 682.316974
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
# duration_ms 145546.361606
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
# stall {"thread":"t5","at":"2026-12-28T11:27:56.390Z","session":"wc-t5-ver","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"t5","at":"2026-12-28T11:27:56.390Z","session":"wc-t5-ver","reason":"turn_failed","step":1,"outcome":"told"}
# stall {"thread":"t5","at":"2026-12-28T11:27:56.396Z","session":"wc-t5-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"t5","at":"2026-12-28T11:27:56.410Z","session":"wc-t5-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"t6","at":"2026-12-28T11:27:56.430Z","session":"wc-t6-lead","reason":"startup","step":0,"outcome":"reported"}
# stall {"thread":"t6","at":"2026-12-28T11:27:56.430Z","session":"wc-t6-lead","reason":"startup","step":2,"outcome":"card"}
# stall {"thread":"t7","at":"2026-12-28T11:27:56.439Z","session":"wc-t7-ver","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"t7","at":"2026-12-28T11:27:56.439Z","session":"wc-t7-ver","reason":"turn_failed","step":1,"outcome":"told"}
# Subtest: native Antigravity refusal follow-up, pre-emption, dedupe, fast receipt, exhaustion and exceptions
ok 15 - native Antigravity refusal follow-up, pre-emption, dedupe, fast receipt, exhaustion and exceptions
  ---
  duration_ms: 144.601244
  type: 'test'
  ...
# machine: Ignoring legacy native_runtime configuration
# machine service listening on 127.0.0.1:44173
# To /tmp/wc-1000/126895ef8a88/wheelchair-test-run-1584929-oLtCEO/real-machine-39YxwY/origin.git
#    d01e201..d309829  main -> main
# machine: launch hop=machine-start action=start attempt=eac63b3c-06b8-4cbb-a954-6a7860c25337 elapsed_ms=1219 outcome=success
# Subtest: slow native Windows copy and server join the hub retry
not ok 16 - slow native Windows copy and server join the hub retry
  ---
  duration_ms: 14079.517642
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
# machine service listening on 127.0.0.1:41153
# Subtest: restart settles an actual native lead whose start reply was lost or answered 500
    # Subtest: lost
    ok 1 - lost
      ---
      duration_ms: 839.227515
      type: 'test'
      ...
# machine: Ignoring legacy native_runtime configuration
# machine service listening on 127.0.0.1:41443
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=100 outcome=failure
    # Subtest: 500
    ok 2 - 500
      ---
      duration_ms: 862.304839
      type: 'test'
      ...
    1..2
ok 17 - restart settles an actual native lead whose start reply was lost or answered 500
  ---
  duration_ms: 1702.248587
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
# duration_ms 29684.634719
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
# machine service listening on 127.0.0.1:35163
# Subtest: claude native assistant and project lead use separate authenticated tools and accept direct corrections
not ok 2 - claude native assistant and project lead use separate authenticated tools and accept direct corrections
  ---
  duration_ms: 2126.883265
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
  duration_ms: 229.121412
  type: 'test'
  ...
# Subtest: assistant live restart uses the tmux request and adopts its receipt
ok 4 - assistant live restart uses the tmux request and adopts its receipt
  ---
  duration_ms: 31.427715
  type: 'test'
  ...
# stall {"thread":"pl-event","at":"2026-12-28T11:28:15.833Z","session":"wc-pl-event-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"pl-event","at":"2026-12-28T11:28:15.838Z","session":"wc-pl-event-lead","reason":"turn_failed","step":2,"outcome":"card"}
# Subtest: agy restricted project follow-update refusal creates no ordinary prompt and marks schedule run interrupted on event and receipt paths
ok 5 - agy restricted project follow-update refusal creates no ordinary prompt and marks schedule run interrupted on event and receipt paths
  ---
  duration_ms: 24.714131
  type: 'test'
  ...
# stall {"thread":"sp-assistant","at":"2026-12-28T11:28:15.875Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"sp-assistant","at":"2026-12-28T11:28:15.878Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"sp-assistant","at":"2026-12-28T11:28:15.881Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":2,"outcome":"cleared","cause":"turn"}
# stall {"thread":"sp-assistant","at":"2026-12-28T11:28:15.886Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"sp-assistant","at":"2026-12-28T11:28:15.887Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"sp-assistant","at":"2026-12-28T11:28:15.889Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":2,"outcome":"cleared","cause":"turn"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T11:28:15.955Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T11:28:15.957Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T11:28:15.961Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":2,"outcome":"cleared","cause":"turn"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T11:28:15.967Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T11:28:15.968Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T11:28:15.969Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":2,"outcome":"cleared","cause":"turn"}
# Subtest: empty assistant and project-lead turns retry once and keep one Restart lead card until a reply
ok 6 - empty assistant and project-lead turns retry once and keep one Restart lead card until a reply
  ---
  duration_ms: 123.639403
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
# duration_ms 3470.870305
```

`bash machine/test/run.sh`

```text
exit 1
ok 2585 - driver loads after the main window
  ---
  duration_ms: 1.242421
  type: 'test'
  ...
# Subtest: blocked quit is retried after three seconds
ok 2586 - blocked quit is retried after three seconds
  ---
  duration_ms: 0.925734
  type: 'test'
  ...
# Subtest: second session reuses the same process across lead stop
ok 2587 - second session reuses the same process across lead stop
  ---
  duration_ms: 0.614728
  type: 'test'
  ...
# Subtest: restart preserves ownership and process creation time
ok 2588 - restart preserves ownership and process creation time
  ---
  duration_ms: 0.587486
  type: 'test'
  ...
# Subtest: archive retains both folders without asking again
ok 2589 - archive retains both folders without asking again
  ---
  duration_ms: 1.052847
  type: 'test'
  ...
# Subtest: silent editor with no recognizable save prompt lacks coverage
ok 2590 - silent editor with no recognizable save prompt lacks coverage
  ---
  duration_ms: 1.337753
  type: 'test'
  ...
# Subtest: cancel keeps the modified scene in the same editor
ok 2591 - cancel keeps the modified scene in the same editor
  ---
  duration_ms: 0.564061
  type: 'test'
  ...
# Subtest: worker exit, dirty refusal, commit, preparation, merge and removal
ok 2592 - worker exit, dirty refusal, commit, preparation, merge and removal
  ---
  duration_ms: 1.653729
  type: 'test'
  ...
# Subtest: Godot scenario selection parses one, list and all, and rejects unknown
ok 2593 - Godot scenario selection parses one, list and all, and rejects unknown
  ---
  duration_ms: 0.274346
  type: 'test'
  ...
# Subtest: Godot preflight refuses a running Godot process
ok 2594 - Godot preflight refuses a running Godot process
  ---
  duration_ms: 0.204192
  type: 'test'
  ...
# Subtest: Godot process scan requires an explicit JSON list
ok 2595 - Godot process scan requires an explicit JSON list
  ---
  duration_ms: 0.183171
  type: 'test'
  ...
# Subtest: Godot driver answer waits for complete JSON
ok 2596 - Godot driver answer waits for complete JSON
  ---
  duration_ms: 0.295606
  type: 'test'
  ...
1..2596
# tests 2681
# suites 0
# pass 2677
# fail 1
# cancelled 0
# skipped 3
# todo 0
# duration_ms 327427.983144
```

## Real-machine tmux fixture follow-up

`viewer/test/helpers/real-machine.js:45` keeps each fixture's session records inside its own root. `new-session` records a name, `list-sessions -F #S` returns the recorded names or a no-server error, `has-session` checks the target, and `kill-session` removes it or fails (`viewer/test/helpers/real-machine.js:58`). The production liveness rule was not changed.

The real start/stop route test at `machine/test/multi-repo-workspace.test.js:1263` proves the terminal lead is not stopped immediately after start and is stopped after the route stops it; it also checks duplicate names, multiple sessions, absent targets and the no-server result. The isolation test at `machine/test/multi-repo-workspace.test.js:1311` launches two stand-in tmux executables and proves the same session name remains independent in their separate roots. Deliberately disabling creation, `has-session`, or removal each broke the start/stop test; pointing both fixtures at one shared session directory broke the isolation test. All mutations were restored.

The requested standalone native build passed. The 16-file viewer batch ran at code commit `04cc88b2a`: 456 passed and 22 failed. The later `530f8a041` adds only the isolated-root test, which passed separately; it does not change the fixture. Failures by file are below. The remaining ten files in the list had no failures in the batch. Every affected file was rerun alone.

| File | Batch failures | Alone | Cause and ownership |
|---|---:|---|---|
| `viewer/test/app-base-switch.test.js` | 2 | 32 passed, 2 failed | Native options are assigned after machine startup in `world`; pre-T10 test outside this boundary. |
| `viewer/test/app-native-history.test.js` | 6 | 0 passed, 6 failed | Native options or retired `native_runtime` are configured after startup; pre-T10 test outside this boundary. |
| `viewer/test/app-native-pilot.test.js` | 6 | 33 passed, 6 failed | Pre-T10 native options and retired config setup; outside this boundary. |
| `viewer/test/app-native-special.test.js` | 2 | 4 passed, 2 failed | Native options are assigned after startup; pre-T10 test outside this boundary. |
| `viewer/test/app-new-thread.test.js` | 2 subtests plus parent | 48 passed, 3 failed | Its gated-restart fixture at `viewer/test/app-new-thread.test.js:1184` uses retired `native_starts.projects`; it uses `startMachine`, not the changed real-machine helper. Outside this boundary and reported to the sub-lead. |
| `viewer/test/app-round-start.test.js` | 3 | 80 passed, 3 failed | Native options are assigned after startup in the shared test setup; pre-T10 test outside this boundary. |

The batch included these 16 files: `app-base-switch`, `app-comparison-launch-integration`, `app-comparison-publication-integration`, `app-comparison-workflow-integration`, `app-native-history`, `app-native-pilot`, `app-native-special`, `app-new-thread`, `app-planning-approval`, `app-planning-experience`, `app-planning-remote-single`, `app-private-secret-integration`, `app-round-start`, `app-uploads-archive`, `problem-report`, and `project-lead` (all under `viewer/test/` with `.test.js`).


`node --test --test-name-pattern 'real-machine fixture tracks terminal lead|real-machine tmux fixtures keep sessions' machine/test/multi-repo-workspace.test.js`

```text
exit 0
TAP version 13
# machine service listening on 127.0.0.1:39627
# Subtest: real-machine fixture tracks terminal lead liveness through start and stop
ok 1 - real-machine fixture tracks terminal lead liveness through start and stop
  ---
  duration_ms: 353.62728
  type: 'test'
  ...
# machine service listening on 127.0.0.1:36259
# machine service listening on 127.0.0.1:37377
# Subtest: real-machine tmux fixtures keep sessions in separate roots
ok 2 - real-machine tmux fixtures keep sessions in separate roots
  ---
  duration_ms: 321.542436
  type: 'test'
  ...
1..2
# tests 2
# suites 0
# pass 2
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 1304.39772
```

`node --test machine/test/multi-repo-workspace.test.js (before the isolation-test-only commit)`

```text
exit 0
# Subtest: group project lead uses native special tools after restart and starts a researcher
ok 44 - group project lead uses native special tools after restart and starts a researcher
  ---
  duration_ms: 1340.19501
  type: 'test'
  ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=1 outcome=terminal-refusal
# Subtest: crashed terminal group lead restarts only when tmux confirms it absent
ok 45 - crashed terminal group lead restarts only when tmux confirms it absent
  ---
  duration_ms: 277.624556
  type: 'test'
  ...
# Subtest: native group restart adopts only a matching terminal lead plan and preserves it across handover
    # Subtest: adopts a committed group plan
    ok 1 - adopts a committed group plan
      ---
      duration_ms: 186.165894
      type: 'test'
      ...
    # Subtest: adopts an idea without a plan
    ok 2 - adopts an idea without a plan
      ---
      duration_ms: 183.981785
      type: 'test'
      ...
    # Subtest: a live handover passes the plan to its mapper
    ok 3 - a live handover passes the plan to its mapper
      ---
      duration_ms: 248.144696
      type: 'test'
      ...
    # Subtest: a dropped handover leaves its assignment for a later start
    ok 4 - a dropped handover leaves its assignment for a later start
      ---
      duration_ms: 250.118062
      type: 'test'
      ...
    # Subtest: unadoptable plan logs and does not stop the lead
    ok 5 - unadoptable plan logs and does not stop the lead
      ---
      duration_ms: 169.588409
      type: 'test'
      ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=58 outcome=terminal-refusal
    # Subtest: a saved assignment from another checkout refuses the restart
    ok 6 - a saved assignment from another checkout refuses the restart
      ---
      duration_ms: 424.296256
      type: 'test'
      ...
# machine: wc-plan-8-other: existing plan could not be adopted
    # Subtest: a live lead gives no plan to a start that is not its handover
    ok 7 - a live lead gives no plan to a start that is not its handover
      ---
      duration_ms: 152.359614
      type: 'test'
      ...
    1..7
ok 46 - native group restart adopts only a matching terminal lead plan and preserves it across handover
  ---
  duration_ms: 1714.142904
  type: 'test'
  ...
# machine service listening on 127.0.0.1:45629
# Subtest: real-machine fixture tracks terminal lead liveness through start and stop
ok 47 - real-machine fixture tracks terminal lead liveness through start and stop
  ---
  duration_ms: 302.462558
  type: 'test'
  ...
1..47
# tests 87
# suites 0
# pass 87
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 19561.989635
```

`mapfile -t testfiles < <(grep -l real-machine viewer/test/*.test.js | sed 's|^viewer/||'); npm --prefix viewer test -- "${testfiles[@]}"`

```text
exit 1
  ---
  duration_ms: 346.829724
  type: 'test'
  ...
# Subtest: Codex receipt publishes wrapper-shaped file turns and excludes adjacent internal wrappers on both routes
ok 441 - Codex receipt publishes wrapper-shaped file turns and excludes adjacent internal wrappers on both routes
  ---
  duration_ms: 103.987186
  type: 'test'
  ...
# Subtest: regression: special restart keeps open cards and silent wake keeps card answers
ok 442 - regression: special restart keeps open cards and silent wake keeps card answers
  ---
  duration_ms: 57.247563
  type: 'test'
  ...
# Subtest: deterministic machine project-lead route rejects a caller without its current copy
ok 443 - deterministic machine project-lead route rejects a caller without its current copy
  ---
  duration_ms: 13.304744
  type: 'test'
  ...
# Subtest: deterministic project-lead dispatcher fences refresh through downstream completion
ok 444 - deterministic project-lead dispatcher fences refresh through downstream completion
  ---
  duration_ms: 14.735552
  type: 'test'
  ...
# Subtest: protocol negotiation: start and pending/waiting start record follow_update_protocol >= 1 and delete absent/invalid
ok 445 - protocol negotiation: start and pending/waiting start record follow_update_protocol >= 1 and delete absent/invalid
  ---
  duration_ms: 181.029356
  type: 'test'
  ...
# Subtest: a project lead saves the first receipt before startup and publishes a later failure once
ok 446 - a project lead saves the first receipt before startup and publishes a later failure once
  ---
  duration_ms: 38.301414
  type: 'test'
  ...
# Subtest: schedule conflict responses include only cleaned schedule and handoff fields
ok 447 - schedule conflict responses include only cleaned schedule and handoff fields
  ---
  duration_ms: 40.071794
  type: 'test'
  ...
# stall {"thread":"a903c67fa29a","at":"2026-12-28T11:39:22.184Z","session":"wc-a903c67fa29a-lead","reason":"ended","step":0,"outcome":"reported"}
# stall {"thread":"a903c67fa29a","at":"2026-12-28T11:39:22.210Z","session":"wc-a903c67fa29a-lead","reason":"ended","step":0,"outcome":"cleared","cause":"replaced"}
# Subtest: Restart lead 4: automatic project lead recovery goes first and a failure exposes the card
    # Subtest: successful recovery
    ok 1 - successful recovery
      ---
      duration_ms: 68.394854
      type: 'test'
      ...
# stall {"thread":"b9615f0bf4cc","at":"2026-12-28T11:39:22.264Z","session":"wc-b9615f0bf4cc-lead","reason":"ended","step":0,"outcome":"reported"}
# stall {"thread":"b9615f0bf4cc","at":"2026-12-28T11:39:22.278Z","session":"wc-b9615f0bf4cc-lead-2","reason":"startup","step":0,"outcome":"reported"}
# stall {"thread":"b9615f0bf4cc","at":"2026-12-28T11:39:22.280Z","session":"wc-b9615f0bf4cc-lead","reason":"ended","step":0,"outcome":"cleared","cause":"replaced"}
# stall {"thread":"b9615f0bf4cc","at":"2026-12-28T11:39:22.280Z","session":"wc-b9615f0bf4cc-lead-2","reason":"startup","step":2,"outcome":"card"}
    # Subtest: failed recovery
    ok 2 - failed recovery
      ---
      duration_ms: 70.574159
      type: 'test'
      ...
    1..2
ok 448 - Restart lead 4: automatic project lead recovery goes first and a failure exposes the card
  ---
  duration_ms: 139.344384
  type: 'test'
  ...
1..448
# tests 478
# suites 0
# pass 456
# fail 22
# cancelled 0
# skipped 0
# todo 0
# duration_ms 181253.163514
```

`node --test --test-name-pattern "a standalone native build commits, merges, verifies and reports through its sessions$" viewer/test/app-planning-remote-single.test.js`

```text
exit 0
TAP version 13
# machine service listening on 127.0.0.1:38491
# wc-0e49e951d54f-sub-lead: project tools: project tool servers need Claude Code 2.1.358 or newer
# wc-0e49e951d54f-worker: project tools: project tool servers need Claude Code 2.1.358 or newer
# wc-0e49e951d54f-verifier: project tools: project tool servers need Claude Code 2.1.358 or newer
# Subtest: a standalone native build commits, merges, verifies and reports through its sessions
ok 1 - a standalone native build commits, merges, verifies and reports through its sessions
  ---
  duration_ms: 4902.292744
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
# duration_ms 5026.239108
```

`npm --prefix viewer test -- test/app-base-switch.test.js (outside-boundary rerun)`

```text
exit 1
# machine service listening on 127.0.0.1:34651
# Subtest: --finish on a tip that adds a file ignored before the switch changes nothing and names it
ok 25 - --finish on a tip that adds a file ignored before the switch changes nothing and names it
  ---
  duration_ms: 2568.86715
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43761
# Subtest: a merged pull request whose branch was deleted is reported as merged; a moved branch is not
ok 26 - a merged pull request whose branch was deleted is reported as merged; a moved branch is not
  ---
  duration_ms: 2462.216217
  type: 'test'
  ...
# machine service listening on 127.0.0.1:36409
# Subtest: a push that landed with its reply lost finishes after the merge deleted the branch
ok 27 - a push that landed with its reply lost finishes after the merge deleted the branch
  ---
  duration_ms: 2579.615064
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33433
# Subtest: the files left uncommitted are named up to ten and the rest counted
ok 28 - the files left uncommitted are named up to ten and the rest counted
  ---
  duration_ms: 2498.302396
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43347
# machine service listening on 127.0.0.1:42183
# Subtest: 19: a never-pushed switch whose clear was lost is closed by a repeated command, and nothing is pushed
ok 29 - 19: a never-pushed switch whose clear was lost is closed by a repeated command, and nothing is pushed
  ---
  duration_ms: 4726.963805
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38595
# Subtest: a round started on another base keeps what only the old one ignored off GitHub
ok 30 - a round started on another base keeps what only the old one ignored off GitHub
  ---
  duration_ms: 3621.392348
  type: 'test'
  ...
# machine service listening on 127.0.0.1:39299
# Subtest: an abort tells the lead which files were copied out of the checkout
ok 31 - an abort tells the lead which files were copied out of the checkout
  ---
  duration_ms: 2672.065478
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35787
# Subtest: a contained switch tells the lead which files were copied out of the checkout
ok 32 - a contained switch tells the lead which files were copied out of the checkout
  ---
  duration_ms: 2643.239542
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40267
# Subtest: a failed replay tells the lead which files were copied out of the checkout
ok 33 - a failed replay tells the lead which files were copied out of the checkout
  ---
  duration_ms: 2686.460055
  type: 'test'
  ...
# machine service listening on 127.0.0.1:39265
# Subtest: an abort tells files still in the checkout from those only in the copy, alone and together
ok 34 - an abort tells files still in the checkout from those only in the copy, alone and together
  ---
  duration_ms: 3195.383398
  type: 'test'
  ...
1..34
# tests 34
# suites 0
# pass 32
# fail 2
# cancelled 0
# skipped 0
# todo 0
# duration_ms 132171.180483
```

`npm --prefix viewer test -- test/app-native-history.test.js (outside-boundary rerun)`

```text
exit 1
  ...
# machine service listening on 127.0.0.1:35055
# Subtest: a Kimi researcher reads its handoff without a decision while its native lead is idle
not ok 4 - a Kimi researcher reads its handoff without a decision while its native lead is idle
  ---
  duration_ms: 14027.831318
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w69/viewer/test/app-native-history.test.js:171:1'
  failureType: 'testCodeFailure'
  error: 'Timed out waiting for native input'
  code: 'ERR_TEST_FAILURE'
  stack: |-
    until (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w69/viewer/test/app-native-history.test.js:17:9)
    async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w69/viewer/test/app-native-history.test.js:220:3)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# machine: Ignoring legacy native_runtime configuration
# machine service listening on 127.0.0.1:40753
# Subtest: kimi queues identical follow-ups visibly until the current ACP request settles
not ok 5 - kimi queues identical follow-ups visibly until the current ACP request settles
  ---
  duration_ms: 585.12776
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w69/viewer/test/app-native-history.test.js:237:36'
  failureType: 'testCodeFailure'
  error: |-
    starting
    + actual - expected

    + 'terminal'
    - 'native'

  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 'native'
  actual: 'terminal'
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w69/viewer/test/app-native-history.test.js:321:12)
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# machine: Ignoring legacy native_runtime configuration
# machine service listening on 127.0.0.1:39799
# Subtest: agy queues identical follow-ups visibly until the current ACP request settles
not ok 6 - agy queues identical follow-ups visibly until the current ACP request settles
  ---
  duration_ms: 1170.220198
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w69/viewer/test/app-native-history.test.js:237:36'
  failureType: 'testCodeFailure'
  error: |-
    starting
    + actual - expected

    + 'terminal'
    - 'native'

  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 'native'
  actual: 'terminal'
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w69/viewer/test/app-native-history.test.js:321:12)
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
1..6
# tests 6
# suites 0
# pass 0
# fail 6
# cancelled 0
# skipped 0
# todo 0
# duration_ms 22033.694309
```

`npm --prefix viewer test -- test/app-native-pilot.test.js (outside-boundary rerun)`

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
# stall {"thread":"t5","at":"2026-12-28T11:44:13.272Z","session":"wc-t5-ver","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"t5","at":"2026-12-28T11:44:13.273Z","session":"wc-t5-ver","reason":"turn_failed","step":1,"outcome":"told"}
# stall {"thread":"t5","at":"2026-12-28T11:44:13.278Z","session":"wc-t5-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"t5","at":"2026-12-28T11:44:13.283Z","session":"wc-t5-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"t6","at":"2026-12-28T11:44:13.297Z","session":"wc-t6-lead","reason":"startup","step":0,"outcome":"reported"}
# stall {"thread":"t6","at":"2026-12-28T11:44:13.298Z","session":"wc-t6-lead","reason":"startup","step":2,"outcome":"card"}
# stall {"thread":"t7","at":"2026-12-28T11:44:13.306Z","session":"wc-t7-ver","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"t7","at":"2026-12-28T11:44:13.306Z","session":"wc-t7-ver","reason":"turn_failed","step":1,"outcome":"told"}
# Subtest: native Antigravity refusal follow-up, pre-emption, dedupe, fast receipt, exhaustion and exceptions
ok 15 - native Antigravity refusal follow-up, pre-emption, dedupe, fast receipt, exhaustion and exceptions
  ---
  duration_ms: 133.244184
  type: 'test'
  ...
# machine: Ignoring legacy native_runtime configuration
# machine service listening on 127.0.0.1:37787
# To /tmp/wc-1000/126895ef8a88/wheelchair-test-run-2124691-nR1L7n/real-machine-CkPxf9/origin.git
#    0b10859..060340e  main -> main
# machine: launch hop=machine-start action=start attempt=26591ca8-fe44-462d-a920-a32ee98a4290 elapsed_ms=1238 outcome=success
# Subtest: slow native Windows copy and server join the hub retry
not ok 16 - slow native Windows copy and server join the hub retry
  ---
  duration_ms: 14050.100356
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
# machine service listening on 127.0.0.1:37151
# Subtest: restart settles an actual native lead whose start reply was lost or answered 500
    # Subtest: lost
    ok 1 - lost
      ---
      duration_ms: 841.072302
      type: 'test'
      ...
# machine: Ignoring legacy native_runtime configuration
# machine service listening on 127.0.0.1:33083
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=108 outcome=failure
    # Subtest: 500
    ok 2 - 500
      ---
      duration_ms: 838.355235
      type: 'test'
      ...
    1..2
ok 17 - restart settles an actual native lead whose start reply was lost or answered 500
  ---
  duration_ms: 1679.93988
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
# duration_ms 29623.661464
```

`npm --prefix viewer test -- test/app-native-special.test.js (outside-boundary rerun)`

```text
exit 1
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w69/viewer/test/app-native-special.test.js:184:10)
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async startSubtestAfterBootstrap (node:internal/test_runner/harness:296:3)
  ...
# machine service listening on 127.0.0.1:42507
# Subtest: claude native assistant and project lead use separate authenticated tools and accept direct corrections
not ok 2 - claude native assistant and project lead use separate authenticated tools and accept direct corrections
  ---
  duration_ms: 2164.03286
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
  duration_ms: 238.021831
  type: 'test'
  ...
# Subtest: assistant live restart uses the tmux request and adopts its receipt
ok 4 - assistant live restart uses the tmux request and adopts its receipt
  ---
  duration_ms: 28.939347
  type: 'test'
  ...
# stall {"thread":"pl-event","at":"2026-12-28T11:44:32.700Z","session":"wc-pl-event-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"pl-event","at":"2026-12-28T11:44:32.705Z","session":"wc-pl-event-lead","reason":"turn_failed","step":2,"outcome":"card"}
# Subtest: agy restricted project follow-update refusal creates no ordinary prompt and marks schedule run interrupted on event and receipt paths
ok 5 - agy restricted project follow-update refusal creates no ordinary prompt and marks schedule run interrupted on event and receipt paths
  ---
  duration_ms: 26.105017
  type: 'test'
  ...
# stall {"thread":"sp-assistant","at":"2026-12-28T11:44:32.739Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"sp-assistant","at":"2026-12-28T11:44:32.742Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"sp-assistant","at":"2026-12-28T11:44:32.747Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":2,"outcome":"cleared","cause":"turn"}
# stall {"thread":"sp-assistant","at":"2026-12-28T11:44:32.752Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"sp-assistant","at":"2026-12-28T11:44:32.754Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"sp-assistant","at":"2026-12-28T11:44:32.755Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":2,"outcome":"cleared","cause":"turn"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T11:44:32.827Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T11:44:32.829Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T11:44:32.833Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":2,"outcome":"cleared","cause":"turn"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T11:44:32.838Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T11:44:32.839Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T11:44:32.841Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":2,"outcome":"cleared","cause":"turn"}
# Subtest: empty assistant and project-lead turns retry once and keep one Restart lead card until a reply
ok 6 - empty assistant and project-lead turns retry once and keep one Restart lead card until a reply
  ---
  duration_ms: 127.026192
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
# duration_ms 3511.919319
```

`npm --prefix viewer test -- test/app-new-thread.test.js (outside-boundary rerun)`

```text
exit 1
# Subtest: chat exposes whether the first lead can hold input in live and cached responses
ok 47 - chat exposes whether the first lead can hold input in live and cached responses
  ---
  duration_ms: 19.538334
  type: 'test'
  ...
# Subtest: gated start wait follows the saved operation in live, cached, and Agents projections
ok 48 - gated start wait follows the saved operation in live, cached, and Agents projections
  ---
  duration_ms: 26.132188
  type: 'test'
  ...
# Subtest: gated restart wait is public for automatic recovery and an attempted restart
    # Subtest: automatic
    not ok 1 - automatic
      ---
      duration_ms: 3018.1519
      type: 'test'
      location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w69/viewer/test/app-new-thread.test.js:1177:50'
      failureType: 'testCodeFailure'
      error: |-
        The input did not match the regular expression /Waiting:/. Input:

        ''

      code: 'ERR_ASSERTION'
      name: 'AssertionError'
      expected:
      actual: ''
      operator: 'match'
      stack: |-
        TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w69/viewer/test/app-new-thread.test.js:1204:12)
        async Test.run (node:internal/test_runner/test:1054:7)
        async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w69/viewer/test/app-new-thread.test.js:1177:42)
        async Test.run (node:internal/test_runner/test:1054:7)
        async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
      ...
    # Subtest: attempt
    not ok 2 - attempt
      ---
      duration_ms: 3018.561996
      type: 'test'
      location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w69/viewer/test/app-new-thread.test.js:1177:50'
      failureType: 'testCodeFailure'
      error: |-
        The input did not match the regular expression /Waiting:/. Input:

        ''

      code: 'ERR_ASSERTION'
      name: 'AssertionError'
      expected:
      actual: ''
      operator: 'match'
      stack: |-
        TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w69/viewer/test/app-new-thread.test.js:1204:12)
        async Test.run (node:internal/test_runner/test:1054:7)
        async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w69/viewer/test/app-new-thread.test.js:1177:42)
        async Test.run (node:internal/test_runner/test:1054:7)
        async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
      ...
    1..2
not ok 49 - gated restart wait is public for automatic recovery and an attempted restart
  ---
  duration_ms: 6037.552686
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w69/viewer/test/app-new-thread.test.js:1173:1'
  failureType: 'subtestsFailed'
  error: '2 subtests failed'
  code: 'ERR_TEST_FAILURE'
  ...
1..49
# tests 51
# suites 0
# pass 48
# fail 3
# cancelled 0
# skipped 0
# todo 0
# duration_ms 24350.701255
```

`npm --prefix viewer test -- test/app-round-start.test.js (outside-boundary rerun)`

```text
exit 1
# machine: launch hop=machine-forward action=start attempt=- elapsed_ms=5 outcome=terminal-refusal
# Subtest: C4: a lost reply, then the same decision with another base, is refused and dev stays
ok 77 - C4: a lost reply, then the same decision with another base, is refused and dev stays
  ---
  duration_ms: 2233.501577
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40285
# Subtest: S1: base through wheelchair_round changes the checkout and saved base, and the live native lead still writes its plan
not ok 78 - S1: base through wheelchair_round changes the checkout and saved base, and the live native lead still writes its plan
  ---
  duration_ms: 20799.080068
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w69/viewer/test/app-round-start.test.js:1606:1'
  failureType: 'testCodeFailure'
  error: 'the lead never became ready'
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  operator: 'fail'
  stack: |-
    eventually (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w69/viewer/test/app-round-start.test.js:1314:10)
    async shipped (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w69/viewer/test/app-round-start.test.js:1352:3)
    async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w69/viewer/test/app-round-start.test.js:1607:13)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# machine service listening on 127.0.0.1:46431
# Subtest: S1: in a multi-repository thread the live native lead writes its plan after a round starts on other bases
not ok 79 - S1: in a multi-repository thread the live native lead writes its plan after a round starts on other bases
  ---
  duration_ms: 21021.277897
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w69/viewer/test/app-round-start.test.js:1665:1'
  failureType: 'testCodeFailure'
  error: 'the lead never became ready'
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  operator: 'fail'
  stack: |-
    eventually (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w69/viewer/test/app-round-start.test.js:1314:10)
    async shippedMulti (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w69/viewer/test/app-round-start.test.js:1639:3)
    async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w69/viewer/test/app-round-start.test.js:1666:13)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# machine service listening on 127.0.0.1:42975
# Subtest: S5: of two frozen bases only the missing one may be replaced, and the other is kept
ok 80 - S5: of two frozen bases only the missing one may be replaced, and the other is kept
  ---
  duration_ms: 2752.682863
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42717
# Subtest: S1: a round saved for after the merge shows dev, tells a replacement lead, and starts there with no --base
ok 81 - S1: a round saved for after the merge shows dev, tells a replacement lead, and starts there with no --base
  ---
  duration_ms: 2246.608477
  type: 'test'
  ...
# Subtest: S1: a base other than the frozen one is refused
ok 82 - S1: a base other than the frozen one is refused
  ---
  duration_ms: 34.412547
  type: 'test'
  ...
# Subtest: S1: a follow-up of round 1 keeps its base after a later round moves
ok 83 - S1: a follow-up of round 1 keeps its base after a later round moves
  ---
  duration_ms: 147.91813
  type: 'test'
  ...
1..83
# tests 83
# suites 0
# pass 80
# fail 3
# cancelled 0
# skipped 0
# todo 0
# duration_ms 85518.946171
```

## Choices

- `selection.js`: preserve workspace safeguards for a pinned `auto` start, since that pin makes the optional start native.
- `selection.js`: treat a missing tmux probe as unknown, matching an unanswered probe.
- `selection.js`: preserve guarded/planning exclusions after moving special admission before group admission; added a focused regression.
- `documents.js`: require a committed IDEA and validate the PLAN slug when a PLAN exists; log the session name without paths or plan text.
- `multi-repo-workspace.test.js`: reuse the isolated real-service fixture, runner and tmux doubles, and real Git workspaces; drive succession abort and activation through HTTP.
- `multi-repo-workspace.test.js`: use an isolated real hub and the native tool dispatcher to compare group and single profiles and exercise project refresh and researcher start through the actual routes.
- `multi-repo-workspace.test.js`: enroll both candidate projects before the wrong-project test, so enrollment cannot mask an identity regression.
- `multi-repo-workspace.test.js`: keep the terminal source in the fake tmux listing for both live restart variants.
- `multi-repo-workspace.test.js`: use the persisted assignment from a second actual group checkout to prove the mismatch refusal.
- `real-machine.js`: use one directory per tmux session for atomic duplicate detection and separate fixture roots; return the no-server error when empty.
- `multi-repo-workspace.test.js`: test two fixture tmux executables with the same session name as well as real-route start/stop liveness.
