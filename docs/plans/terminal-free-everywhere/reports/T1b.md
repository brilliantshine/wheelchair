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

The final machine suite tested code commit `13552a851`. Its sole failure in this worktree is the stale `machine/test/service.test.js:3880` expectation: actual `native_settings`, expected undefined. The sub-lead confirmed that assertion is fixed on the thread branch in `e9972431b`; this task did not edit that file. The targeted command and isolated service-file rerun reproduce the same failure here. The viewer command has six pilot and two special-test failures from fixtures that set native options after startup, assigned separately to T10; the individual file reruns reproduce them. The native runner check passed with one zsh skip.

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
