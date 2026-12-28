# T1b — machine restart admission and plan assignment

**Grouped project leads remain terminal.** A real service start captured the native Claude launch configuration; the connector produces `--tools ''`, and the project-lead tool profile offers no repository snapshot or document read (`machine/test/multi-repo-workspace.test.js:1093`). Thus the required native read of each member cannot be established. The specified fallback is `machine/lib/native/selection.js:337`; the test starts a terminal project lead and researcher in the shared folder. The test's file reads are fixture-side reads, not calls made by the agent. A native-pinned request for this exception is refused by existing preflight, so the hub must avoid that pin; the lead was notified.

## Implementation items

| Item | Implementation | Result |
|---|---|---|
| 1. Group restart | `machine/service.js:2677`, `machine/service.js:2683`, `machine/service.js:2022`, `machine/lib/native/selection.js:97`, `machine/lib/native/selection.js:267` | Passed service-route tests for native terminal-source admission and checkout refusal. Optional pinned native starts retain checks. |
| 2. Assistant and project lead | `machine/lib/native/selection.js:247` | Passed, including another enrolled project refused. |
| 3. Group project lead | `machine/lib/native/selection.js:233`, `machine/lib/native/selection.js:237`, `machine/lib/native/selection.js:337` | Specified terminal fallback; native Claude lacks repository read, evidence above. |
| 4. Crashed terminal | `machine/lib/native/selection.js:165` | Passed for absent session with answering tmux and refused unknown tmux. |
| 5. Plan assignment | `machine/lib/native/documents.js:142`, `machine/lib/native/documents.js:149`, `machine/lib/native/documents.js:158`, `machine/lib/native/documents.js:180` | Passed group, IDEA-only, handover, mapper, abort/reuse, unadoptable and unrelated live-start cases. |

## Numbered tests

All of these use the service's actual HTTP start route and isolated repositories; the native runner and tmux are fixture doubles. The mapper is started through the service route, after stop and activation, not by an actual provider tool call.

| Test | Evidence | Result |
|---|---|---|
| 1 | `machine/test/multi-repo-workspace.test.js:1054` | Passed pinned live restart. |
| 2 | `machine/test/multi-repo-workspace.test.js:1049` | Passed unpinned idle candidate. |
| 3 | `machine/test/multi-repo-workspace.test.js:1041` | Passed missing member refused and left absent. |
| 4 | `machine/test/multi-repo-workspace.test.js:1032` | Passed changed group, folder and branch refusals. |
| 5 | `machine/test/multi-repo-workspace.test.js:1073` | Passed assistant. |
| 6 | `machine/test/multi-repo-workspace.test.js:1074` | Passed matching project and refusal of another enrolled project. |
| 7 | `machine/test/multi-repo-workspace.test.js:1080` | Native tool parity failed; terminal fallback and terminal researcher passed, as described above. |
| 8 | `machine/test/multi-repo-workspace.test.js:1115` | Passed answered-empty and unanswered tmux cases. |
| 9 | `machine/test/multi-repo-workspace.test.js:1145` | Passed group plan adoption. |
| 10 | `machine/test/multi-repo-workspace.test.js:1150` | Passed IDEA-only adoption. |
| 11 | `machine/test/multi-repo-workspace.test.js:1155` | Passed live candidate, stop, activation and mapper assignment. |
| 12 | `machine/test/multi-repo-workspace.test.js:1169` | Passed real succession abort and subsequent assignment reuse. |
| 13 | `machine/test/multi-repo-workspace.test.js:1182` | Passed successful start, log, no assignment. |
| 14 | `machine/test/multi-repo-workspace.test.js:1193` | Passed live non-handover without adoption. |

## Mutation evidence

Each new behavior test was exercised against a deliberate break, then restored. Removing terminal workspace recognition broke the positive group starts; disabling `checkRestart` broke the changed-workspace assertions; disabling missing-checkout refusal broke its assertion. Removing terminal special-source recognition broke the assistant/project test; removing the project comparison made the other enrolled project start (201 instead of 409). Rejecting grouped special selection broke the grouped project probe; removing the transport fallback made its terminal assertion fail. Removing tmux absence evidence broke the crashed-lead start. Disabling resume adoption broke group, IDEA-only, handover and reuse checks; suppressing the log broke the unadoptable test; accepting any live source broke the non-handover test. Removing the guarded/planning special exclusion broke `machine/test/native-providers.test.js:652`. All temporary changes were restored.

## Validation

The final machine suite tested code commit `bb5718fb0`; subsequent test-only commits strengthened the different-project assertion and confirmed the source lead was live; both focused checks passed. No production code changed after the suite. The first required machine command and the full machine suite each encountered the same out-of-boundary assertion in `machine/test/service.test.js:3880`: actual `native_settings`, expected undefined. It reproduced with the file alone. The viewer pilot and special files fail because their tests change startup options after startup, already assigned to T10; each file alone reproduced its failures. The lead was notified of both causes. The runner's first attempt failed because this work initially assumed `liveTmux` existed on every service-like fixture; the fix was committed and the retry passed. The full machine suite was run once.

Failure excerpts from the requested machine command, its outside-boundary file rerun, and the machine suite (all the same assertion):

```text
adapter settings refusal returns a definite reason over HTTP before owner reservation
machine/test/service.test.js:3880:12
actual: 'native_settings'
expected: undefined
```

The viewer command and the two outside-boundary file reruns each show the same six pilot and two special failures; the individual run tails are included below.

`node --test machine/test/native-providers.test.js machine/test/service.test.js machine/test/service-live-restart.test.js machine/test/multi-repo-workspace.test.js`

```text
exit 1
# machine service listening on 127.0.0.1:39995
# Subtest: a lead checkout on another branch or used by a live session is refused intact
ok 348 - a lead checkout on another branch or used by a live session is refused intact
  ---
  duration_ms: 292.254274
  type: 'test'
  ...
# machine service listening on 127.0.0.1:45189
# Subtest: a lead branch without its checkout is not reused
ok 349 - a lead branch without its checkout is not reused
  ---
  duration_ms: 199.850425
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40763
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=70 outcome=terminal-refusal
# Subtest: reused lead checkout remains owned when replacement fails after its session is saved
ok 350 - reused lead checkout remains owned when replacement fails after its session is saved
  ---
  duration_ms: 290.67086
  type: 'test'
  ...
# machine service listening on 127.0.0.1:39225
# Subtest: archive finds a reused lead checkout exactly once with or without the original session record
    # Subtest: owned
    ok 1 - owned
      ---
      duration_ms: 371.714927
      type: 'test'
      ...
# machine service listening on 127.0.0.1:34357
    # Subtest: unowned
    ok 2 - unowned
      ---
      duration_ms: 389.686366
      type: 'test'
      ...
# machine service listening on 127.0.0.1:35781
    # Subtest: absent
    ok 3 - absent
      ---
      duration_ms: 342.783183
      type: 'test'
      ...
    1..3
ok 351 - archive finds a reused lead checkout exactly once with or without the original session record
  ---
  duration_ms: 1104.95894
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34559
# Subtest: a lead checkout owned by another thread or repository is refused intact
ok 352 - a lead checkout owned by another thread or repository is refused intact
  ---
  duration_ms: 246.01379
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44381
# Subtest: a lead checkout is not reused while another session in its thread is starting
ok 353 - a lead checkout is not reused while another session in its thread is starting
  ---
  duration_ms: 326.454622
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43731
# Subtest: lead checkout reuse requires same-thread native owners to be confirmed stopped
ok 354 - lead checkout reuse requires same-thread native owners to be confirmed stopped
  ---
  duration_ms: 795.141902
  type: 'test'
  ...
1..354
# tests 396
# suites 0
# pass 395
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 54930.779228
```

`node --test machine/test/service.test.js (outside-boundary failure rerun)`

```text
exit 1
# machine service listening on 127.0.0.1:42477
# Subtest: a lead checkout on another branch or used by a live session is refused intact
ok 184 - a lead checkout on another branch or used by a live session is refused intact
  ---
  duration_ms: 312.493598
  type: 'test'
  ...
# machine service listening on 127.0.0.1:39313
# Subtest: a lead branch without its checkout is not reused
ok 185 - a lead branch without its checkout is not reused
  ---
  duration_ms: 210.313224
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41147
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=77 outcome=terminal-refusal
# Subtest: reused lead checkout remains owned when replacement fails after its session is saved
ok 186 - reused lead checkout remains owned when replacement fails after its session is saved
  ---
  duration_ms: 301.364277
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41263
# Subtest: archive finds a reused lead checkout exactly once with or without the original session record
    # Subtest: owned
    ok 1 - owned
      ---
      duration_ms: 433.323522
      type: 'test'
      ...
# machine service listening on 127.0.0.1:41327
    # Subtest: unowned
    ok 2 - unowned
      ---
      duration_ms: 393.913891
      type: 'test'
      ...
# machine service listening on 127.0.0.1:44613
    # Subtest: absent
    ok 3 - absent
      ---
      duration_ms: 360.647561
      type: 'test'
      ...
    1..3
ok 187 - archive finds a reused lead checkout exactly once with or without the original session record
  ---
  duration_ms: 1188.663317
  type: 'test'
  ...
# machine service listening on 127.0.0.1:32775
# Subtest: a lead checkout owned by another thread or repository is refused intact
ok 188 - a lead checkout owned by another thread or repository is refused intact
  ---
  duration_ms: 304.296335
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41321
# Subtest: a lead checkout is not reused while another session in its thread is starting
ok 189 - a lead checkout is not reused while another session in its thread is starting
  ---
  duration_ms: 288.718852
  type: 'test'
  ...
# machine service listening on 127.0.0.1:46029
# Subtest: lead checkout reuse requires same-thread native owners to be confirmed stopped
ok 190 - lead checkout reuse requires same-thread native owners to be confirmed stopped
  ---
  duration_ms: 443.168844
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
# duration_ms 54876.120048
```

`node --test machine/test/native-runner.test.js (initial)`

```text
exit 1
ok 160 - login output outside markers is ignored with and without newlines
  ---
  duration_ms: 89.686755
  type: 'test'
  ...
# Subtest: login read ends with the shell when a startup program keeps its output open
ok 161 - login read ends with the shell when a startup program keeps its output open
  ---
  duration_ms: 49.022629
  type: 'test'
  ...
# Subtest: failed login keeps service and session environment and warns once without retry
ok 162 - failed login keeps service and session environment and warns once without retry
  ---
  duration_ms: 23.769659
  type: 'test'
  ...
# Subtest: timed out login kills its process group and warns once
ok 163 - timed out login kills its process group and warns once
  ---
  duration_ms: 1028.606553
  type: 'test'
  ...
# Subtest: login cannot see the session token and session values override startup files
ok 164 - login cannot see the session token and session values override startup files
  ---
  duration_ms: 50.62582
  type: 'test'
  ...
# Subtest: concurrent first commands share one login read
ok 165 - concurrent first commands share one login read
  ---
  duration_ms: 44.975987
  type: 'test'
  ...
# Subtest: old flat shell environment still runs commands
ok 166 - old flat shell environment still runs commands
  ---
  duration_ms: 3.127462
  type: 'test'
  ...
# Subtest: zsh login reads interactive PATH
ok 167 - zsh login reads interactive PATH # SKIP zsh is not installed
  ---
  duration_ms: 0.131672
  type: 'test'
  ...
# Subtest: cancelled login starts no command and a later turn reads again
ok 168 - cancelled login starts no command and a later turn reads again
  ---
  duration_ms: 64.906038
  type: 'test'
  ...
# Subtest: bad login output uses the old environment without retry
ok 169 - bad login output uses the old environment without retry
  ---
  duration_ms: 11.25873
  type: 'test'
  ...
# Subtest: overlapping commands survive a login shell startup output larger than a pipe buffer
ok 170 - overlapping commands survive a login shell startup output larger than a pipe buffer
  ---
  duration_ms: 46.045145
  type: 'test'
  ...
# Subtest: session Windows environment overrides the login PATH last
ok 171 - session Windows environment overrides the login PATH last
  ---
  duration_ms: 45.418845
  type: 'test'
  ...
1..171
# tests 171
# suites 0
# pass 169
# fail 1
# cancelled 0
# skipped 1
# todo 0
# duration_ms 30812.938178
```

`node --test machine/test/native-runner.test.js (after fix)`

```text
exit 0
ok 160 - login output outside markers is ignored with and without newlines
  ---
  duration_ms: 91.081139
  type: 'test'
  ...
# Subtest: login read ends with the shell when a startup program keeps its output open
ok 161 - login read ends with the shell when a startup program keeps its output open
  ---
  duration_ms: 46.89278
  type: 'test'
  ...
# Subtest: failed login keeps service and session environment and warns once without retry
ok 162 - failed login keeps service and session environment and warns once without retry
  ---
  duration_ms: 25.961729
  type: 'test'
  ...
# Subtest: timed out login kills its process group and warns once
ok 163 - timed out login kills its process group and warns once
  ---
  duration_ms: 1024.538035
  type: 'test'
  ...
# Subtest: login cannot see the session token and session values override startup files
ok 164 - login cannot see the session token and session values override startup files
  ---
  duration_ms: 38.241435
  type: 'test'
  ...
# Subtest: concurrent first commands share one login read
ok 165 - concurrent first commands share one login read
  ---
  duration_ms: 41.491302
  type: 'test'
  ...
# Subtest: old flat shell environment still runs commands
ok 166 - old flat shell environment still runs commands
  ---
  duration_ms: 3.539491
  type: 'test'
  ...
# Subtest: zsh login reads interactive PATH
ok 167 - zsh login reads interactive PATH # SKIP zsh is not installed
  ---
  duration_ms: 0.204893
  type: 'test'
  ...
# Subtest: cancelled login starts no command and a later turn reads again
ok 168 - cancelled login starts no command and a later turn reads again
  ---
  duration_ms: 63.82505
  type: 'test'
  ...
# Subtest: bad login output uses the old environment without retry
ok 169 - bad login output uses the old environment without retry
  ---
  duration_ms: 9.859299
  type: 'test'
  ...
# Subtest: overlapping commands survive a login shell startup output larger than a pipe buffer
ok 170 - overlapping commands survive a login shell startup output larger than a pipe buffer
  ---
  duration_ms: 43.759627
  type: 'test'
  ...
# Subtest: session Windows environment overrides the login PATH last
ok 171 - session Windows environment overrides the login PATH last
  ---
  duration_ms: 41.770146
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
# duration_ms 30774.774944
```

`npm --prefix viewer test -- test/app-planning-remote-single.test.js test/app-native-pilot.test.js test/app-native-special.test.js`

```text
exit 1
  ---
  duration_ms: 11808.091175
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34745
# Subtest: a native lead shares a workspace file and its replacement builder inherits only a registered image
ok 51 - a native lead shares a workspace file and its replacement builder inherits only a registered image
  ---
  duration_ms: 3769.247839
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43171
# machine: launch hop=machine-start action=start attempt=strict elapsed_ms=1 outcome=terminal-refusal
# Subtest: strict native pilot refuses an ineligible drafter without opening a terminal
ok 52 - strict native pilot refuses an ineligible drafter without opening a terminal
  ---
  duration_ms: 2272.170975
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40853
# Subtest: a stream reviewer reports committed evidence to the lead
ok 53 - a stream reviewer reports committed evidence to the lead
  ---
  duration_ms: 2303.663776
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43511
# Subtest: a stream reviewer reports committed evidence to the lead across repositories
ok 54 - a stream reviewer reports committed evidence to the lead across repositories
  ---
  duration_ms: 2809.154023
  type: 'test'
  ...
# machine service listening on 127.0.0.1:39621
# Subtest: a stream mapper reports committed evidence to the lead
ok 55 - a stream mapper reports committed evidence to the lead
  ---
  duration_ms: 1767.902212
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35561
# Subtest: a stream mapper reports committed evidence to the lead across repositories
ok 56 - a stream mapper reports committed evidence to the lead across repositories
  ---
  duration_ms: 2294.849469
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33155
# Subtest: a stream designer reports committed evidence to the lead
ok 57 - a stream designer reports committed evidence to the lead
  ---
  duration_ms: 2006.618811
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41157
# Subtest: a stream designer reports committed evidence to the lead across repositories
ok 58 - a stream designer reports committed evidence to the lead across repositories
  ---
  duration_ms: 2066.704676
  type: 'test'
  ...
# machine service listening on 127.0.0.1:37013
# machine: launch hop=machine-forward action=start attempt=refused-build elapsed_ms=9 outcome=terminal-refusal
# machine: launch hop=machine-forward action=start attempt=refused-build elapsed_ms=5 outcome=terminal-refusal
# machine: launch hop=machine-forward action=start attempt=refused-build elapsed_ms=7 outcome=terminal-refusal
# Subtest: hub refusals reach Codex, MCP and Pi through the machine service
ok 59 - hub refusals reach Codex, MCP and Pi through the machine service
  ---
  duration_ms: 1060.62625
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
# duration_ms 140864.269842
```

`npm --prefix viewer test -- test/app-native-pilot.test.js (outside-boundary failure rerun)`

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
# stall {"thread":"t5","at":"2026-12-28T10:50:53.109Z","session":"wc-t5-ver","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"t5","at":"2026-12-28T10:50:53.110Z","session":"wc-t5-ver","reason":"turn_failed","step":1,"outcome":"told"}
# stall {"thread":"t5","at":"2026-12-28T10:50:53.120Z","session":"wc-t5-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"t5","at":"2026-12-28T10:50:53.129Z","session":"wc-t5-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"t6","at":"2026-12-28T10:50:53.154Z","session":"wc-t6-lead","reason":"startup","step":0,"outcome":"reported"}
# stall {"thread":"t6","at":"2026-12-28T10:50:53.155Z","session":"wc-t6-lead","reason":"startup","step":2,"outcome":"card"}
# stall {"thread":"t7","at":"2026-12-28T10:50:53.166Z","session":"wc-t7-ver","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"t7","at":"2026-12-28T10:50:53.166Z","session":"wc-t7-ver","reason":"turn_failed","step":1,"outcome":"told"}
# Subtest: native Antigravity refusal follow-up, pre-emption, dedupe, fast receipt, exhaustion and exceptions
ok 15 - native Antigravity refusal follow-up, pre-emption, dedupe, fast receipt, exhaustion and exceptions
  ---
  duration_ms: 195.086374
  type: 'test'
  ...
# machine: Ignoring legacy native_runtime configuration
# machine service listening on 127.0.0.1:42225
# To /tmp/wc-1000/126895ef8a88/wheelchair-test-run-332439-kE0fxH/real-machine-xiTZAM/origin.git
#    69b884b..4427e92  main -> main
# machine: launch hop=machine-start action=start attempt=0b3d84dd-86c4-419b-9e31-41adafbbfa3f elapsed_ms=1344 outcome=success
# Subtest: slow native Windows copy and server join the hub retry
not ok 16 - slow native Windows copy and server join the hub retry
  ---
  duration_ms: 14801.745455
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
# machine service listening on 127.0.0.1:36643
# Subtest: restart settles an actual native lead whose start reply was lost or answered 500
    # Subtest: lost
    ok 1 - lost
      ---
      duration_ms: 1212.690894
      type: 'test'
      ...
# machine: Ignoring legacy native_runtime configuration
# machine service listening on 127.0.0.1:44565
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=145 outcome=failure
    # Subtest: 500
    ok 2 - 500
      ---
      duration_ms: 1049.1494
      type: 'test'
      ...
    1..2
ok 17 - restart settles an actual native lead whose start reply was lost or answered 500
  ---
  duration_ms: 2262.576173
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
# duration_ms 32773.945843
```

`npm --prefix viewer test -- test/app-native-special.test.js (outside-boundary failure rerun)`

```text
exit 1
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w69/viewer/test/app-native-special.test.js:184:10)
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async startSubtestAfterBootstrap (node:internal/test_runner/harness:296:3)
  ...
# machine service listening on 127.0.0.1:35317
# Subtest: claude native assistant and project lead use separate authenticated tools and accept direct corrections
not ok 2 - claude native assistant and project lead use separate authenticated tools and accept direct corrections
  ---
  duration_ms: 2329.499894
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
  duration_ms: 367.277054
  type: 'test'
  ...
# Subtest: assistant live restart uses the tmux request and adopts its receipt
ok 4 - assistant live restart uses the tmux request and adopts its receipt
  ---
  duration_ms: 55.525166
  type: 'test'
  ...
# stall {"thread":"pl-event","at":"2026-12-28T10:51:14.668Z","session":"wc-pl-event-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"pl-event","at":"2026-12-28T10:51:14.675Z","session":"wc-pl-event-lead","reason":"turn_failed","step":2,"outcome":"card"}
# Subtest: agy restricted project follow-update refusal creates no ordinary prompt and marks schedule run interrupted on event and receipt paths
ok 5 - agy restricted project follow-update refusal creates no ordinary prompt and marks schedule run interrupted on event and receipt paths
  ---
  duration_ms: 36.77984
  type: 'test'
  ...
# stall {"thread":"sp-assistant","at":"2026-12-28T10:51:14.724Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"sp-assistant","at":"2026-12-28T10:51:14.729Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"sp-assistant","at":"2026-12-28T10:51:14.735Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":2,"outcome":"cleared","cause":"turn"}
# stall {"thread":"sp-assistant","at":"2026-12-28T10:51:14.744Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"sp-assistant","at":"2026-12-28T10:51:14.749Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"sp-assistant","at":"2026-12-28T10:51:14.762Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":2,"outcome":"cleared","cause":"turn"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T10:51:14.857Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T10:51:14.862Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T10:51:14.868Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":2,"outcome":"cleared","cause":"turn"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T10:51:14.876Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T10:51:14.878Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T10:51:14.880Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":2,"outcome":"cleared","cause":"turn"}
# Subtest: empty assistant and project-lead turns retry once and keep one Restart lead card until a reply
ok 6 - empty assistant and project-lead turns retry once and keep one Restart lead card until a reply
  ---
  duration_ms: 194.120095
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
# duration_ms 4288.435867
```

`node --test machine/test/native-providers.test.js machine/test/service-live-restart.test.js machine/test/multi-repo-workspace.test.js machine/test/native-runner.test.js (final focused code)`

```text
exit 0
ok 327 - spool schedules other threads and legacy files while preserving a stalled thread order
  ---
  duration_ms: 87.114991
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40253
# Subtest: direct card admission isolates threads and refuses a synchronous card behind its own head
ok 328 - direct card admission isolates threads and refuses a synchronous card behind its own head
  ---
  duration_ms: 187.889726
  type: 'test'
  ...
# machine service listening on 127.0.0.1:46281
# Subtest: succession fence counts an unacknowledged in-flight card and excludes another session
ok 329 - succession fence counts an unacknowledged in-flight card and excludes another session
  ---
  duration_ms: 147.976007
  type: 'test'
  ...
# machine service listening on 127.0.0.1:39271
# machine service listening on 127.0.0.1:38571
# Subtest: succession decisions survive closing and reopening the machine service
ok 330 - succession decisions survive closing and reopening the machine service
  ---
  duration_ms: 273.761405
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42847
# Subtest: aborted idle start kills a pane that becomes ready late without emitting ready
ok 331 - aborted idle start kills a pane that becomes ready late without emitting ready
  ---
  duration_ms: 137.261036
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35553
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=33 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=0 outcome=terminal-refusal
# Subtest: archive cancels a dispatched but unregistered gated launch before removing checkout
ok 332 - archive cancels a dispatched but unregistered gated launch before removing checkout
  ---
  duration_ms: 118.054465
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33431
# Subtest: limit hooks remain deliverable for fenced and idle-start leads
ok 333 - limit hooks remain deliverable for fenced and idle-start leads
  ---
  duration_ms: 192.642092
  type: 'test'
  ...
# machine service listening on 127.0.0.1:37343
# Subtest: Codex idle start emits attempt readiness without a role turn
ok 334 - Codex idle start emits attempt readiness without a role turn
  ---
  duration_ms: 158.991745
  type: 'test'
  ...
# machine service listening on 127.0.0.1:39269
# Subtest: kept transcript tail proofs read only appended bytes and reject revisions
ok 335 - kept transcript tail proofs read only appended bytes and reject revisions
  ---
  duration_ms: 139.836561
  type: 'test'
  ...
# machine service listening on 127.0.0.1:32893
# Subtest: gallery relay is synchronous, lead-only and never spooled
ok 336 - gallery relay is synchronous, lead-only and never spooled
  ---
  duration_ms: 241.4955
  type: 'test'
  ...
1..336
# tests 375
# suites 0
# pass 374
# fail 0
# cancelled 0
# skipped 1
# todo 0
# duration_ms 29717.382786
```

`bash machine/test/run.sh`

```text
exit 1
ok 2585 - driver loads after the main window
  ---
  duration_ms: 2.585053
  type: 'test'
  ...
# Subtest: blocked quit is retried after three seconds
ok 2586 - blocked quit is retried after three seconds
  ---
  duration_ms: 2.000384
  type: 'test'
  ...
# Subtest: second session reuses the same process across lead stop
ok 2587 - second session reuses the same process across lead stop
  ---
  duration_ms: 1.182677
  type: 'test'
  ...
# Subtest: restart preserves ownership and process creation time
ok 2588 - restart preserves ownership and process creation time
  ---
  duration_ms: 1.083967
  type: 'test'
  ...
# Subtest: archive retains both folders without asking again
ok 2589 - archive retains both folders without asking again
  ---
  duration_ms: 1.903868
  type: 'test'
  ...
# Subtest: silent editor with no recognizable save prompt lacks coverage
ok 2590 - silent editor with no recognizable save prompt lacks coverage
  ---
  duration_ms: 1.981407
  type: 'test'
  ...
# Subtest: cancel keeps the modified scene in the same editor
ok 2591 - cancel keeps the modified scene in the same editor
  ---
  duration_ms: 0.888712
  type: 'test'
  ...
# Subtest: worker exit, dirty refusal, commit, preparation, merge and removal
ok 2592 - worker exit, dirty refusal, commit, preparation, merge and removal
  ---
  duration_ms: 2.407994
  type: 'test'
  ...
# Subtest: Godot scenario selection parses one, list and all, and rejects unknown
ok 2593 - Godot scenario selection parses one, list and all, and rejects unknown
  ---
  duration_ms: 0.397151
  type: 'test'
  ...
# Subtest: Godot preflight refuses a running Godot process
ok 2594 - Godot preflight refuses a running Godot process
  ---
  duration_ms: 0.315735
  type: 'test'
  ...
# Subtest: Godot process scan requires an explicit JSON list
ok 2595 - Godot process scan requires an explicit JSON list
  ---
  duration_ms: 0.300346
  type: 'test'
  ...
# Subtest: Godot driver answer waits for complete JSON
ok 2596 - Godot driver answer waits for complete JSON
  ---
  duration_ms: 0.431988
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
# duration_ms 414953.449613
```

`node --test --test-name-pattern 'terminal assistant and project leads' machine/test/multi-repo-workspace.test.js (final test-only change)`

```text
exit 0
TAP version 13
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=72 outcome=terminal-refusal
# Subtest: terminal assistant and project leads restart with their original special identity
ok 1 - terminal assistant and project leads restart with their original special identity
  ---
  duration_ms: 357.774193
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
# duration_ms 479.008094
```

`node --test --test-name-pattern 'terminal group lead restarts' machine/test/multi-repo-workspace.test.js` (live source fixture)

```text
exit 0
TAP version 13
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=1 outcome=terminal-refusal
# Subtest: terminal group lead restarts natively only in its saved workspace
    # Subtest: refuses changed group
    ok 1 - refuses changed group
      ---
      duration_ms: 4.384443
      type: 'test'
      ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=0 outcome=terminal-refusal
    # Subtest: refuses changed folder
    ok 2 - refuses changed folder
      ---
      duration_ms: 2.971915
      type: 'test'
      ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=1 outcome=terminal-refusal
    # Subtest: refuses changed branch
    ok 3 - refuses changed branch
      ---
      duration_ms: 2.26974
      type: 'test'
      ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=46 outcome=terminal-refusal
    # Subtest: refuses a missing member without creating it
    ok 4 - refuses a missing member without creating it
      ---
      duration_ms: 61.600307
      type: 'test'
      ...
    # Subtest: accepts an unpinned handover candidate
    ok 5 - accepts an unpinned handover candidate
      ---
      duration_ms: 76.813301
      type: 'test'
      ...
    # Subtest: accepts a pinned live restart
    ok 6 - accepts a pinned live restart
      ---
      duration_ms: 59.493659
      type: 'test'
      ...
    1..6
ok 1 - terminal group lead restarts natively only in its saved workspace
  ---
  duration_ms: 420.772937
  type: 'test'
  ...
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=1 outcome=terminal-refusal
# Subtest: crashed terminal group lead restarts only when tmux confirms it absent
ok 2 - crashed terminal group lead restarts only when tmux confirms it absent
  ---
  duration_ms: 263.937062
  type: 'test'
  ...
1..2
# tests 8
# suites 0
# pass 8
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 799.717531
```

## Choices

- `selection.js`: preserve workspace safeguards for a pinned `auto` start, since that pin makes the optional start native.
- `selection.js`: treat a missing tmux probe as unknown, matching an unanswered probe.
- `selection.js`: preserve guarded/planning exclusions after moving special admission before group admission; added a focused regression.
- `documents.js`: require a committed IDEA and validate the PLAN slug when a PLAN exists; log a generic message without paths or plan text.
- `multi-repo-workspace.test.js`: reuse the existing isolated real-service fixture, native runner double, and real Git workspaces for the numbered route tests; drive succession abort and activation through HTTP.
- `multi-repo-workspace.test.js`: capture the actual Claude connector's launch arguments after a temporary selection override to demonstrate the native project-lead read gap before testing the terminal fallback.
- `multi-repo-workspace.test.js`: enroll both candidate projects before the wrong-project test, so project enrollment cannot mask an identity regression.
- `multi-repo-workspace.test.js`: keep the terminal source in the fake tmux listing for both live restart variants.
