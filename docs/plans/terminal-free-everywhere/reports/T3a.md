# T3a — built-in helpers, skills and web access

Base: `0070853b7860bfccd8350257521066ecf9379b54`. Implementation and tests are committed; personal servers are reserved for T3b. The implementation moves provider metadata into the connector after the name guard caught dispatch outside its owner.

| Brief item | Evidence | Result |
|---|---|---|
| 1. Separate own access | `machine/lib/native/lead.js:370`, `connectors/claude/native.js:7`, `connectors/agy/native.js:14`, `connectors/kimi/native.js:3`, `connectors/pi/native.js:7`, `machine/lib/native/runner.js:91`, `machine/lib/native/tools.js:295` | Saved from selection; older launches use command access when own access is absent. Codex has no `ownTools` call. |
| 2. Claude helper, skill, environment | `connectors/claude/native.js:89`, `connectors/claude/native.js:94`, `machine/lib/native/lead.js:413` | Granted per access; environment added to the program only. |
| 3. Claude helper events | `connectors/claude/native.js:44` | Helper frames are ignored before lead handling; activity detection remains unchanged. |
| 4. Kimi and Antigravity | `connectors/kimi/native.js:6`, `connectors/agy/native.js:18`, `connectors/native-acp.js:93`, `connectors/native-acp.js:101`, `connectors/native-acp.js:131` | First call name and original input are bound to the permission; exact additional names granted. |
| 5. Pi skills | `connectors/pi/native.js:14` | Full access enables skills; extensions remain disabled. |
| 6. Codex helper lifecycle | `connectors/codex/native.js:21`, `connectors/codex/native.js:129`, `connectors/codex/native.js:166`, `connectors/codex/native.js:218` | Active and late helpers are interrupted; interrupt replies are not treated as lead receipts. |
| 7. Instructions | `machine/lib/native/tools.js:321`, `machine/lib/native/tools.js:324`, `viewer/app/settings.js:303` | Per-connector helper and skill guidance; Pi scout text; restricted profiles retain the old text. |

| Test | Evidence | Result |
|---|---|---|
| 1 | `machine/test/native-providers.test.js:1924` | Pass; helper activity, text, failure and start isolated from lead text/result. |
| 2 | `machine/test/native-providers.test.js:1336`, `machine/test/native-providers.test.js:1344` | Pass; granted lists and launch arguments, including legacy access. |
| 3 | `machine/test/native-runner.test.js:6109` | Pass; real fixture AI process and shell environment. |
| 4 | `machine/test/native-providers.test.js:1948` | Pass; renamed allowed call, initially unlisted name, changed arguments. |
| 5 | `machine/test/native-providers.test.js:1963` | Pass; exact Antigravity helper and unlisted name. |
| 6 | `machine/test/native-providers.test.js:1973` | Pass; active, completed and late helpers on interruption and completion; refused interrupt reply does not affect receipt/status. |
| 7 | `machine/test/native-runner.test.js:6093`, `viewer/test/app-settings.test.js:426` | Pass; full and restricted text, Pi role layers. |
| 8 | `viewer/test/app-native-special.test.js:297` | Dedicated real-machine test passes: project lead starts its Claude researcher, which gets web tools and no shell. |
| 9 | `machine/test/native-providers.test.js:2006` | Pass; Pi reviewer and assistant tool lists and flags. |

Each new or extended behavioral test was mutation checked: the relevant product behavior was temporarily broken, its targeted test failed, and the implementation was restored. For Pi's launch arguments the existing test asserts the `--no-skills` distinction; the Pi reviewer/assistant test was broken by removing the read list. The name-guard correction was checked by `machine/test/name-guard.test.js`.

## Validation

All tests ran in this checkout using isolated fixtures.

### Known failures

The five failures below are assigned to the sub-lead. The lead confirmed these first two are expected until integration updates their fixtures: `app-native-pilot.test.js:1260` expects the old Antigravity list, and `app-native-special.test.js:24` rejects the new researcher tools.

Three other viewer files failed both in the broad selection and on individual reruns. I traced and reported each cause to the lead: `test-support/native-planning.js:415` exits when the full Claude list has `Agent,Skill`, causing seven failures in `app-planning-remote-single.test.js`, including the Mac build fixture; `viewer/test/char-hub-dispatch.test.js:87` requires the old scout text for Pi despite section 6; and `viewer/test/app-project-lead-parity.test.js:1078` replaces every hub call with `{ok:true}`, so the new `/v1/status` compatibility check at `viewer/app/live-restart.js:306` sees no `live_restart:1`. These fixture locations are outside my assigned edit boundary.

The new researcher test initially raced session registration in the full-file run; it now waits for registration and passes both alone and in the final combined run. The zsh check was skipped because zsh is unavailable.

### Initial machine validation (first run)

`node --test machine/test/native-providers.test.js machine/test/native-runner.test.js`

```text
exit 1
  type: 'test'
  ...
# Subtest: concurrent first commands share one login read
ok 245 - concurrent first commands share one login read
  ---
  duration_ms: 42.321404
  type: 'test'
  ...
# Subtest: old flat shell environment still runs commands
ok 246 - old flat shell environment still runs commands
  ---
  duration_ms: 2.640006
  type: 'test'
  ...
# Subtest: zsh login reads interactive PATH
ok 247 - zsh login reads interactive PATH # SKIP zsh is not installed
  ---
  duration_ms: 0.079784
  type: 'test'
  ...
# Subtest: cancelled login starts no command and a later turn reads again
ok 248 - cancelled login starts no command and a later turn reads again
  ---
  duration_ms: 69.738797
  type: 'test'
  ...
# Subtest: bad login output uses the old environment without retry
ok 249 - bad login output uses the old environment without retry
  ---
  duration_ms: 13.420212
  type: 'test'
  ...
# Subtest: overlapping commands survive a login shell startup output larger than a pipe buffer
ok 250 - overlapping commands survive a login shell startup output larger than a pipe buffer
  ---
  duration_ms: 48.132425
  type: 'test'
  ...
# Subtest: session Windows environment overrides the login PATH last
ok 251 - session Windows environment overrides the login PATH last
  ---
  duration_ms: 45.224034
  type: 'test'
  ...
# Subtest: fault and exit evidence in the machine session list survives a service restart
ok 252 - fault and exit evidence in the machine session list survives a service restart
  ---
  duration_ms: 120.733794
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40339
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=197 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=133 outcome=terminal-refusal
# Subtest: HTTP start returns native model and startup exit refusal codes
ok 253 - HTTP start returns native model and startup exit refusal codes
  ---
  duration_ms: 484.777422
  type: 'test'
  ...
# Subtest: full-access descriptions name each AI helper and route skill commands through the shell
ok 254 - full-access descriptions name each AI helper and route skill commands through the shell
  ---
  duration_ms: 0.686458
  type: 'test'
  ...
# Subtest: Claude disables background tasks only in the AI process environment
ok 255 - Claude disables background tasks only in the AI process environment
  ---
  duration_ms: 156.702266
  type: 'test'
  ...
1..255
# tests 255
# suites 0
# pass 251
# fail 3
# cancelled 0
# skipped 1
# todo 0
# duration_ms 29620.987823
```

### Machine validation after corrected fixture expectations

`node --test machine/test/native-providers.test.js machine/test/native-runner.test.js`

```text
exit 0
  type: 'test'
  ...
# Subtest: concurrent first commands share one login read
ok 245 - concurrent first commands share one login read
  ---
  duration_ms: 39.350466
  type: 'test'
  ...
# Subtest: old flat shell environment still runs commands
ok 246 - old flat shell environment still runs commands
  ---
  duration_ms: 3.305082
  type: 'test'
  ...
# Subtest: zsh login reads interactive PATH
ok 247 - zsh login reads interactive PATH # SKIP zsh is not installed
  ---
  duration_ms: 0.195145
  type: 'test'
  ...
# Subtest: cancelled login starts no command and a later turn reads again
ok 248 - cancelled login starts no command and a later turn reads again
  ---
  duration_ms: 61.800343
  type: 'test'
  ...
# Subtest: bad login output uses the old environment without retry
ok 249 - bad login output uses the old environment without retry
  ---
  duration_ms: 9.272011
  type: 'test'
  ...
# Subtest: overlapping commands survive a login shell startup output larger than a pipe buffer
ok 250 - overlapping commands survive a login shell startup output larger than a pipe buffer
  ---
  duration_ms: 41.332609
  type: 'test'
  ...
# Subtest: session Windows environment overrides the login PATH last
ok 251 - session Windows environment overrides the login PATH last
  ---
  duration_ms: 37.666354
  type: 'test'
  ...
# Subtest: fault and exit evidence in the machine session list survives a service restart
ok 252 - fault and exit evidence in the machine session list survives a service restart
  ---
  duration_ms: 95.781947
  type: 'test'
  ...
# machine service listening on 127.0.0.1:36143
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=130 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=129 outcome=terminal-refusal
# Subtest: HTTP start returns native model and startup exit refusal codes
ok 253 - HTTP start returns native model and startup exit refusal codes
  ---
  duration_ms: 383.00401
  type: 'test'
  ...
# Subtest: full-access descriptions name each AI helper and route skill commands through the shell
ok 254 - full-access descriptions name each AI helper and route skill commands through the shell
  ---
  duration_ms: 0.570425
  type: 'test'
  ...
# Subtest: Claude disables background tasks only in the AI process environment
ok 255 - Claude disables background tasks only in the AI process environment
  ---
  duration_ms: 155.53406
  type: 'test'
  ...
1..255
# tests 255
# suites 0
# pass 254
# fail 0
# cancelled 0
# skipped 1
# todo 0
# duration_ms 29934.54308
```

### Machine validation on corrected connector ownership

`node --test machine/test/native-providers.test.js machine/test/native-runner.test.js`

```text
exit 0
  type: 'test'
  ...
# Subtest: concurrent first commands share one login read
ok 245 - concurrent first commands share one login read
  ---
  duration_ms: 42.993861
  type: 'test'
  ...
# Subtest: old flat shell environment still runs commands
ok 246 - old flat shell environment still runs commands
  ---
  duration_ms: 3.459053
  type: 'test'
  ...
# Subtest: zsh login reads interactive PATH
ok 247 - zsh login reads interactive PATH # SKIP zsh is not installed
  ---
  duration_ms: 0.094602
  type: 'test'
  ...
# Subtest: cancelled login starts no command and a later turn reads again
ok 248 - cancelled login starts no command and a later turn reads again
  ---
  duration_ms: 64.678296
  type: 'test'
  ...
# Subtest: bad login output uses the old environment without retry
ok 249 - bad login output uses the old environment without retry
  ---
  duration_ms: 11.309859
  type: 'test'
  ...
# Subtest: overlapping commands survive a login shell startup output larger than a pipe buffer
ok 250 - overlapping commands survive a login shell startup output larger than a pipe buffer
  ---
  duration_ms: 42.71655
  type: 'test'
  ...
# Subtest: session Windows environment overrides the login PATH last
ok 251 - session Windows environment overrides the login PATH last
  ---
  duration_ms: 39.694473
  type: 'test'
  ...
# Subtest: fault and exit evidence in the machine session list survives a service restart
ok 252 - fault and exit evidence in the machine session list survives a service restart
  ---
  duration_ms: 99.32
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38681
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=140 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=136 outcome=terminal-refusal
# Subtest: HTTP start returns native model and startup exit refusal codes
ok 253 - HTTP start returns native model and startup exit refusal codes
  ---
  duration_ms: 415.169965
  type: 'test'
  ...
# Subtest: full-access descriptions name each AI helper and route skill commands through the shell
ok 254 - full-access descriptions name each AI helper and route skill commands through the shell
  ---
  duration_ms: 0.572548
  type: 'test'
  ...
# Subtest: Claude disables background tasks only in the AI process environment
ok 255 - Claude disables background tasks only in the AI process environment
  ---
  duration_ms: 158.250302
  type: 'test'
  ...
1..255
# tests 255
# suites 0
# pass 254
# fail 0
# cancelled 0
# skipped 1
# todo 0
# duration_ms 29976.297508
```

### Requested viewer validation

`npm --prefix viewer test -- test/app-native-special.test.js test/app-native-pilot.test.js`

```text
exit 1
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  operator: 'fail'
  stack: |-
    until (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/test/app-native-special.test.js:17:10)
    async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/test/app-native-special.test.js:256:3)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# machine service listening on 127.0.0.1:33289
# Subtest: a project lead starts a Claude researcher with web access and no shell
not ok 22 - a project lead starts a Claude researcher with web access and no shell
  ---
  duration_ms: 234.191622
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/test/app-native-special.test.js:297:1'
  failureType: 'testCodeFailure'
  error: |-
    {"error":"app-error","detail":"no such project"}
    
    404 !== 200
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 200
  actual: 404
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/test/app-native-special.test.js:313:10)
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# Subtest: assistant live restart uses the native-only request and adopts its receipt
ok 23 - assistant live restart uses the native-only request and adopts its receipt
  ---
  duration_ms: 262.804703
  type: 'test'
  ...
# Subtest: assistant live restart uses the tmux request and adopts its receipt
ok 24 - assistant live restart uses the tmux request and adopts its receipt
  ---
  duration_ms: 54.078562
  type: 'test'
  ...
# stall {"thread":"pl-event","at":"2026-12-28T12:17:53.014Z","session":"wc-pl-event-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"pl-event","at":"2026-12-28T12:17:53.020Z","session":"wc-pl-event-lead","reason":"turn_failed","step":2,"outcome":"card"}
# Subtest: agy restricted project follow-update refusal creates no ordinary prompt and marks schedule run interrupted on event and receipt paths
ok 25 - agy restricted project follow-update refusal creates no ordinary prompt and marks schedule run interrupted on event and receipt paths
  ---
  duration_ms: 31.733728
  type: 'test'
  ...
# stall {"thread":"sp-assistant","at":"2026-12-28T12:17:53.061Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"sp-assistant","at":"2026-12-28T12:17:53.063Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"sp-assistant","at":"2026-12-28T12:17:53.068Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":2,"outcome":"cleared","cause":"turn"}
# stall {"thread":"sp-assistant","at":"2026-12-28T12:17:53.075Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"sp-assistant","at":"2026-12-28T12:17:53.077Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"sp-assistant","at":"2026-12-28T12:17:53.079Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":2,"outcome":"cleared","cause":"turn"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T12:17:53.156Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T12:17:53.159Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T12:17:53.163Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":2,"outcome":"cleared","cause":"turn"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T12:17:53.170Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T12:17:53.171Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T12:17:53.172Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":2,"outcome":"cleared","cause":"turn"}
# Subtest: empty assistant and project-lead turns retry once and keep one Restart lead card until a reply
ok 26 - empty assistant and project-lead turns retry once and keep one Restart lead card until a reply
  ---
  duration_ms: 148.278387
  type: 'test'
  ...
1..26
# tests 48
# suites 0
# pass 45
# fail 3
# cancelled 0
# skipped 0
# todo 0
# duration_ms 60804.009445
```

### Pilot file alone

`npm --prefix viewer test -- test/app-native-pilot.test.js`

```text
exit 1
    4: 'write_file'
  operator: 'deepStrictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/test/app-native-pilot.test.js:1260:12)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# machine service listening on 127.0.0.1:35205
# To /tmp/wc-1000/a309d85fdf40/wheelchair-test-run-2730177-VEdPLx/real-machine-SY1ELK/origin.git
#    76cebc3..3cd1498  main -> main
# wc-6c83381d464f-lead: project tools: removed environment names: WHEELCHAIR_SESSION_TOKEN
# Subtest: native Antigravity server refusal names the call and keeps call_mcp_tool
ok 15 - native Antigravity server refusal names the call and keeps call_mcp_tool
  ---
  duration_ms: 2157.067699
  type: 'test'
  ...
# stall {"thread":"t5","at":"2026-12-28T12:20:30.683Z","session":"wc-t5-ver","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"t5","at":"2026-12-28T12:20:30.683Z","session":"wc-t5-ver","reason":"turn_failed","step":1,"outcome":"told"}
# stall {"thread":"t5","at":"2026-12-28T12:20:30.688Z","session":"wc-t5-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"t5","at":"2026-12-28T12:20:30.694Z","session":"wc-t5-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"t6","at":"2026-12-28T12:20:30.713Z","session":"wc-t6-lead","reason":"startup","step":0,"outcome":"reported"}
# stall {"thread":"t6","at":"2026-12-28T12:20:30.713Z","session":"wc-t6-lead","reason":"startup","step":2,"outcome":"card"}
# stall {"thread":"t7","at":"2026-12-28T12:20:30.723Z","session":"wc-t7-ver","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"t7","at":"2026-12-28T12:20:30.723Z","session":"wc-t7-ver","reason":"turn_failed","step":1,"outcome":"told"}
# Subtest: native Antigravity refusal follow-up, pre-emption, dedupe, fast receipt, exhaustion and exceptions
ok 16 - native Antigravity refusal follow-up, pre-emption, dedupe, fast receipt, exhaustion and exceptions
  ---
  duration_ms: 150.281602
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43121
# To /tmp/wc-1000/a309d85fdf40/wheelchair-test-run-2730177-VEdPLx/real-machine-a7NSoZ/origin.git
#    76cebc3..de71e84  main -> main
# wc-95e6b772c847-lead: project tools: removed environment names: WHEELCHAIR_SESSION_TOKEN
# machine: launch hop=machine-start action=start attempt=e971f1c0-8f9e-4e4a-9797-11c7d67a6446 elapsed_ms=1575 outcome=success
# Subtest: slow native Windows copy and server join the hub retry
ok 17 - slow native Windows copy and server join the hub retry
  ---
  duration_ms: 2963.090508
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44715
# Subtest: restart settles an actual native lead whose start reply was lost or answered 500
    # Subtest: lost
    ok 1 - lost
      ---
      duration_ms: 1181.183184
      type: 'test'
      ...
# machine service listening on 127.0.0.1:39495
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=237 outcome=failure
    # Subtest: 500
    ok 2 - 500
      ---
      duration_ms: 1226.613805
      type: 'test'
      ...
    1..2
ok 18 - restart settles an actual native lead whose start reply was lost or answered 500
  ---
  duration_ms: 2408.305824
  type: 'test'
  ...
# machine service listening on 127.0.0.1:37271
# Subtest: live and gated restarts follow the real machine switch in both directions
ok 19 - live and gated restarts follow the real machine switch in both directions
  ---
  duration_ms: 5750.710302
  type: 'test'
  ...
1..19
# tests 41
# suites 0
# pass 40
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 61338.830704
```

### Special file alone before registration wait

`npm --prefix viewer test -- test/app-native-special.test.js`

```text
exit 1
not ok 2 - claude native assistant and project lead use separate authenticated tools and accept direct corrections
  ---
  duration_ms: 17054.959325
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/test/app-native-special.test.js:72:40'
  failureType: 'testCodeFailure'
  error: 'project researcher returned'
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  operator: 'fail'
  stack: |-
    until (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/test/app-native-special.test.js:17:10)
    async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/test/app-native-special.test.js:256:3)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# machine service listening on 127.0.0.1:44509
# machine: CLI unavailable
# Subtest: a project lead starts a Claude researcher with web access and no shell
not ok 3 - a project lead starts a Claude researcher with web access and no shell
  ---
  duration_ms: 2220.722177
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/test/app-native-special.test.js:297:1'
  failureType: 'testCodeFailure'
  error: "Cannot read properties of undefined (reading 'role')"
  code: 'ERR_TEST_FAILURE'
  name: 'TypeError'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/test/app-native-special.test.js:326:23)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# Subtest: assistant live restart uses the native-only request and adopts its receipt
ok 4 - assistant live restart uses the native-only request and adopts its receipt
  ---
  duration_ms: 232.628109
  type: 'test'
  ...
# Subtest: assistant live restart uses the tmux request and adopts its receipt
ok 5 - assistant live restart uses the tmux request and adopts its receipt
  ---
  duration_ms: 36.683721
  type: 'test'
  ...
# stall {"thread":"pl-event","at":"2026-12-28T12:21:12.664Z","session":"wc-pl-event-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"pl-event","at":"2026-12-28T12:21:12.669Z","session":"wc-pl-event-lead","reason":"turn_failed","step":2,"outcome":"card"}
# Subtest: agy restricted project follow-update refusal creates no ordinary prompt and marks schedule run interrupted on event and receipt paths
ok 6 - agy restricted project follow-update refusal creates no ordinary prompt and marks schedule run interrupted on event and receipt paths
  ---
  duration_ms: 33.404722
  type: 'test'
  ...
# stall {"thread":"sp-assistant","at":"2026-12-28T12:21:12.704Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"sp-assistant","at":"2026-12-28T12:21:12.707Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"sp-assistant","at":"2026-12-28T12:21:12.710Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":2,"outcome":"cleared","cause":"turn"}
# stall {"thread":"sp-assistant","at":"2026-12-28T12:21:12.715Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"sp-assistant","at":"2026-12-28T12:21:12.716Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"sp-assistant","at":"2026-12-28T12:21:12.718Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":2,"outcome":"cleared","cause":"turn"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T12:21:12.785Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T12:21:12.787Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T12:21:12.791Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":2,"outcome":"cleared","cause":"turn"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T12:21:12.796Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T12:21:12.797Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T12:21:12.799Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":2,"outcome":"cleared","cause":"turn"}
# Subtest: empty assistant and project-lead turns retry once and keep one Restart lead card until a reply
ok 7 - empty assistant and project-lead turns retry once and keep one Restart lead card until a reply
  ---
  duration_ms: 121.160647
  type: 'test'
  ...
1..7
# tests 7
# suites 0
# pass 5
# fail 2
# cancelled 0
# skipped 0
# todo 0
# duration_ms 25770.55521
```

### Special file alone after registration wait

`npm --prefix viewer test -- test/app-native-special.test.js`

```text
exit 1
# Subtest: codex native assistant and project lead use separate authenticated tools and accept direct corrections
ok 1 - codex native assistant and project lead use separate authenticated tools and accept direct corrections
  ---
  duration_ms: 7828.389498
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40837
# machine: launch hop=machine-start action=start attempt=fixture-helper elapsed_ms=223 outcome=terminal-refusal
# machine: launch hop=machine-forward action=start attempt=fixture-helper elapsed_ms=425 outcome=terminal-refusal
# Subtest: claude native assistant and project lead use separate authenticated tools and accept direct corrections
not ok 2 - claude native assistant and project lead use separate authenticated tools and accept direct corrections
  ---
  duration_ms: 17131.01847
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/test/app-native-special.test.js:72:40'
  failureType: 'testCodeFailure'
  error: 'project researcher returned'
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  operator: 'fail'
  stack: |-
    until (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/test/app-native-special.test.js:17:10)
    async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/test/app-native-special.test.js:256:3)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# machine service listening on 127.0.0.1:40127
# Subtest: a project lead starts a Claude researcher with web access and no shell
ok 3 - a project lead starts a Claude researcher with web access and no shell
  ---
  duration_ms: 2292.99517
  type: 'test'
  ...
# Subtest: assistant live restart uses the native-only request and adopts its receipt
ok 4 - assistant live restart uses the native-only request and adopts its receipt
  ---
  duration_ms: 229.273347
  type: 'test'
  ...
# Subtest: assistant live restart uses the tmux request and adopts its receipt
ok 5 - assistant live restart uses the tmux request and adopts its receipt
  ---
  duration_ms: 34.527884
  type: 'test'
  ...
# stall {"thread":"pl-event","at":"2026-12-28T13:15:39.668Z","session":"wc-pl-event-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"pl-event","at":"2026-12-28T13:15:39.673Z","session":"wc-pl-event-lead","reason":"turn_failed","step":2,"outcome":"card"}
# Subtest: agy restricted project follow-update refusal creates no ordinary prompt and marks schedule run interrupted on event and receipt paths
ok 6 - agy restricted project follow-update refusal creates no ordinary prompt and marks schedule run interrupted on event and receipt paths
  ---
  duration_ms: 25.059437
  type: 'test'
  ...
# stall {"thread":"sp-assistant","at":"2026-12-28T13:15:39.707Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"sp-assistant","at":"2026-12-28T13:15:39.709Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"sp-assistant","at":"2026-12-28T13:15:39.714Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":2,"outcome":"cleared","cause":"turn"}
# stall {"thread":"sp-assistant","at":"2026-12-28T13:15:39.718Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"sp-assistant","at":"2026-12-28T13:15:39.720Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"sp-assistant","at":"2026-12-28T13:15:39.721Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":2,"outcome":"cleared","cause":"turn"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T13:15:39.791Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T13:15:39.793Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T13:15:39.796Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":2,"outcome":"cleared","cause":"turn"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T13:15:39.802Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T13:15:39.803Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T13:15:39.805Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":2,"outcome":"cleared","cause":"turn"}
# Subtest: empty assistant and project-lead turns retry once and keep one Restart lead card until a reply
ok 7 - empty assistant and project-lead turns retry once and keep one Restart lead card until a reply
  ---
  duration_ms: 123.893875
  type: 'test'
  ...
1..7
# tests 7
# suites 0
# pass 6
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 27801.132368
```

### New researcher test alone

`node --test --test-name-pattern 'a project lead starts a Claude researcher with web access and no shell' viewer/test/app-native-special.test.js`

```text
exit 0
TAP version 13
# machine service listening on 127.0.0.1:42735
# Subtest: a project lead starts a Claude researcher with web access and no shell
ok 1 - a project lead starts a Claude researcher with web access and no shell
  ---
  duration_ms: 2274.106062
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
# duration_ms 2408.948603
```

### Settings unit tests

`npm --prefix viewer test -- test/app-settings.test.js`

```text
exit 0
  duration_ms: 2.414231
  type: 'test'
  ...
# wc: invalid --repo
# Subtest: diff size limits workspace members and accepts hyphen aliases
ok 35 - diff size limits workspace members and accepts hyphen aliases
  ---
  duration_ms: 455.203215
  type: 'test'
  ...
# Subtest: auto-update preferences default, normalize and validate
ok 36 - auto-update preferences default, normalize and validate
  ---
  duration_ms: 17.014068
  type: 'test'
  ...
# Subtest: compaction limits default from the manifests and normalize keeps only null or in-range integers
ok 37 - compaction limits default from the manifests and normalize keeps only null or in-range integers
  ---
  duration_ms: 1.840711
  type: 'test'
  ...
# Subtest: compaction limits save partially through preferences and refuse bad values
ok 38 - compaction limits save partially through preferences and refuse bad values
  ---
  duration_ms: 43.827012
  type: 'test'
  ...
# Subtest: command expiry setting schema and preferences API
ok 39 - command expiry setting schema and preferences API
  ---
  duration_ms: 37.087584
  type: 'test'
  ...
# Subtest: role and entry order migration persists once, preserves explicit removals and standalone pins
ok 40 - role and entry order migration persists once, preserves explicit removals and standalone pins
  ---
  duration_ms: 198.275818
  type: 'test'
  ...
# stall {"thread":"agylegacy0001","at":"2026-12-28T12:21:51.570Z","session":"wc-agylegacy0001-lead","reason":"startup","step":0,"outcome":"reported"}
# Subtest: first remote catalog load, remote-only custom alias write, a placement recheck per write, and restart and aside routing
ok 41 - first remote catalog load, remote-only custom alias write, a placement recheck per write, and restart and aside routing
  ---
  duration_ms: 473.972799
  type: 'test'
  ...
# Subtest: fresh accounts take unknown weight from the manifest
ok 42 - fresh accounts take unknown weight from the manifest
  ---
  duration_ms: 1.02699
  type: 'test'
  ...
# Subtest: agent updates default on and preferences persist with a revision
ok 43 - agent updates default on and preferences persist with a revision
  ---
  duration_ms: 52.024247
  type: 'test'
  ...
# Subtest: settings description includes harness updates
ok 44 - settings description includes harness updates
  ---
  duration_ms: 174.575323
  type: 'test'
  ...
# Subtest: branch routes accept known projects and pass through machine answers
ok 45 - branch routes accept known projects and pass through machine answers
  ---
  duration_ms: 41.727364
  type: 'test'
  ...
1..45
# tests 45
# suites 0
# pass 45
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 14045.265039
```

### Name guard after ownership fix

`node --test machine/test/name-guard.test.js`

```text
exit 0
TAP version 13
# Subtest: detector recognizes name checks across lines
ok 1 - detector recognizes name checks across lines
  ---
  duration_ms: 5.034806
  type: 'test'
  ...
# Subtest: tool names do not dispatch outside connectors
ok 2 - tool names do not dispatch outside connectors
  ---
  duration_ms: 659.88447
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
# duration_ms 719.065049
```

### Picker

`node test-support/pick-tests.js --base 0070853b7860bfccd8350257521066ecf9379b54`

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

### Picker machine before connector ownership fix

`node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine`

```text
exit 1
    +   "machine/lib/native/tools.js:321: const helper = { claude: 'Agent', codex: 'spawn_agent', kimi: 'Agent', agy: 'invoke_subagent' }[cli];",
    +   "machine/lib/native/tools.js:321: const helper = { claude: 'Agent', codex: 'spawn_agent', kimi: 'Agent', agy: 'invoke_subagent' }[cli];",
    +   "machine/lib/native/tools.js:321: const helper = { claude: 'Agent', codex: 'spawn_agent', kimi: 'Agent', agy: 'invoke_subagent' }[cli];",
    +   "viewer/app/settings.js:302: if (scout && ['lead', 'sub-lead'].includes(role) && provider === 'openrouter') {"
    + ]
    - []
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected:
  actual:
    0: "machine/lib/native/lead.js:413: if (cli === 'claude') config.env.CLAUDE_CODE_DISABLE_BACKGROUND_TASKS = '1';"
    1: "machine/lib/native/tools.js:321: const helper = { claude: 'Agent', codex: 'spawn_agent', kimi: 'Agent', agy: 'invoke_subagent' }[cli];"
    2: "machine/lib/native/tools.js:321: const helper = { claude: 'Agent', codex: 'spawn_agent', kimi: 'Agent', agy: 'invoke_subagent' }[cli];"
    3: "machine/lib/native/tools.js:321: const helper = { claude: 'Agent', codex: 'spawn_agent', kimi: 'Agent', agy: 'invoke_subagent' }[cli];"
    4: "machine/lib/native/tools.js:321: const helper = { claude: 'Agent', codex: 'spawn_agent', kimi: 'Agent', agy: 'invoke_subagent' }[cli];"
    5: "viewer/app/settings.js:302: if (scout && ['lead', 'sub-lead'].includes(role) && provider === 'openrouter') {"
  operator: 'deepStrictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/machine/test/name-guard.test.js:147:10)
    Test.runInAsyncScope (node:async_hooks:214:14)
    Test.run (node:internal/test_runner/test:1047:25)
    Test.processPendingSubtests (node:internal/test_runner/test:744:18)
    Test.postRun (node:internal/test_runner/test:1173:19)
    Test.run (node:internal/test_runner/test:1101:12)
    async startSubtestAfterBootstrap (node:internal/test_runner/harness:296:3)
  ...
1..2
# tests 2
# suites 0
# pass 1
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 1971.596333
  PASS machine/test/tmp-cleanup.test.js (2.1s) [67/109]
  PASS machine/test/agy-launch-service.test.js (1.8s) [68/109]
  PASS machine/test/project-tools-service.test.js (1.6s) [69/109]
  PASS machine/test/update.test.js (1.9s) [70/109]
  PASS machine/test/report-logs.test.js (1.6s) [71/109]
  PASS machine/test/codex-missed-turn-end.test.js (1.6s) [72/109]
  PASS machine/test/codex-stop-launch.test.js (1.6s) [73/109]
  PASS machine/test/screen-tools-warning.test.js (1.4s) [74/109]
  PASS machine/test/project-keys.test.js (1.5s) [75/109]
  PASS machine/test/sensitivity.test.js (1.5s) [76/109]
  PASS machine/test/comparison-exact-entrypoint.test.js (2.1s) [77/109]
  PASS machine/test/comparison-fallback.test.js (1.9s) [78/109]
  PASS machine/test/idle-backstop.test.js (1.0s) [79/109]
  PASS machine/test/project-mcp-agy.test.js (1.2s) [80/109]
  PASS machine/test/accounts.test.js (0.9s) [81/109]
  PASS machine/test/pi-login.test.js (0.8s) [82/109]
  PASS machine/test/internal-agents.test.js (0.7s) [83/109]
  PASS machine/test/lead-terminal.test.js (0.7s) [84/109]
  PASS machine/test/package.test.js (0.7s) [85/109]
  PASS machine/test/folder-tools-codex-sandbox.test.js (0.7s) [86/109]
  PASS machine/test/steps.test.js (0.6s) [87/109]
  PASS machine/test/pi.test.js (0.6s) [88/109]
  PASS machine/test/code-submit.test.js (0.5s) [89/109]
  PASS machine/test/board-relay.test.js (0.4s) [90/109]
  PASS machine/test/pane-target.test.js (0.5s) [91/109]
  PASS machine/test/pi-spend.test.js (0.3s) [92/109]
  PASS machine/test/runtime-stability.test.js (0.3s) [93/109]
  PASS machine/test/comparison-worker-cleanup.test.js (0.6s) [94/109]
  PASS machine/test/message-start-evidence.test.js (0.4s) [95/109]
  PASS machine/test/win-launch.test.js (0.3s) [96/109]
  PASS machine/test/win-tool-sweep.test.js (0.3s) [97/109]
  PASS machine/test/connectors-contract.test.js (0.3s) [98/109]
  PASS machine/test/switch.test.js (0.3s) [99/109]
  PASS machine/test/folder-tools.test.js (0.2s) [100/109]
  PASS machine/test/codex-stop-evidence.test.js (0.2s) [101/109]
  PASS machine/test/win-tool-wrap.test.js (0.2s) [102/109]
  PASS machine/test/project-mcp-codex.test.js (0.3s) [103/109]
  PASS machine/test/steps-turn-end.test.js (0.2s) [104/109]
  PASS machine/test/upload-scope.test.js (0.2s) [105/109]
  PASS machine/test/codex-lead-recovery.test.js (0.2s) [106/109]
  PASS machine/test/shared-keys.test.js (0.2s) [107/109]
  PASS machine/test/adapters-loaded.test.js (0.2s) [108/109]
  PASS machine/test/base-switch.test.js (415.1s) [109/109]
[cache] machine: 108 passed, 1 failed, 32 cached
```

### Picker machine after connector ownership fix

`node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine`

```text
exit 0
  PASS machine/test/http-tool-proxy.test.js (11.4s) [31/109]
  PASS machine/test/lead-delivery-integration.test.js (9.3s) [32/109]
  PASS machine/test/folder-tools-run.test.js (11.2s) [33/109]
  PASS machine/test/win-tool-service.test.js (9.9s) [34/109]
  PASS machine/test/source-bridge.test.js (4.9s) [35/109]
  PASS machine/test/switch-http.test.js (12.0s) [36/109]
  PASS machine/test/tool-machine-run.test.js (7.3s) [37/109]
  PASS machine/test/aside-turns.test.js (6.2s) [38/109]
  PASS machine/test/native-providers.test.js (4.3s) [39/109]
  PASS machine/test/comparison-launch.test.js (6.7s) [40/109]
  PASS machine/test/char-hook.test.js (7.4s) [41/109]
  PASS machine/test/assistant.test.js (6.9s) [42/109]
  PASS machine/test/lead-send-now-evidence.test.js (6.6s) [43/109]
  PASS machine/test/planning-sub-lead.test.js (8.8s) [44/109]
  PASS machine/test/project-lead.test.js (10.5s) [45/109]
  PASS machine/test/pi-turns.test.js (6.3s) [46/109]
  PASS machine/test/codex-stop-completion.test.js (5.5s) [47/109]
  PASS machine/test/service-journal-relay.test.js (3.3s) [48/109]
  PASS machine/test/kimi.test.js (4.8s) [49/109]
  PASS machine/test/lead-input-s3.test.js (4.3s) [50/109]
  PASS machine/test/win-forward-service.test.js (6.9s) [51/109]
  PASS machine/test/project-lead-delegation.test.js (5.7s) [52/109]
  PASS machine/test/char-service-branches.test.js (2.1s) [53/109]
  PASS machine/test/connectors-char.test.js (4.5s) [54/109]
  PASS machine/test/server-relay.test.js (3.0s) [55/109]
  PASS machine/test/projects-setup.test.js (4.2s) [56/109]
  PASS machine/test/plan-files.test.js (3.3s) [57/109]
  PASS machine/test/sudo.test.js (2.5s) [58/109]
  PASS machine/test/upload-source-integration.test.js (3.2s) [59/109]
  PASS machine/test/shared-keys-page.test.js (2.0s) [60/109]
  PASS machine/test/session-compaction.test.js (3.0s) [61/109]
  PASS machine/test/service-own-paste.test.js (2.9s) [62/109]
  PASS machine/test/comparison-exact-entrypoint.test.js (2.9s) [63/109]
  PASS machine/test/kimi-turns.test.js (2.2s) [64/109]
  PASS machine/test/tmp-cleanup.test.js (2.0s) [65/109]
  PASS machine/test/comparison-fallback.test.js (1.7s) [66/109]
  PASS machine/test/update.test.js (1.9s) [67/109]
  PASS machine/test/agy-launch-service.test.js (1.5s) [68/109]
  PASS machine/test/project-tools-service.test.js (1.3s) [69/109]
  PASS machine/test/agy-submit-recovery.test.js (1.7s) [70/109]
  PASS machine/test/remediation-r5.test.js (1.9s) [71/109]
  PASS machine/test/codex-missed-turn-end.test.js (1.4s) [72/109]
  PASS machine/test/project-keys.test.js (1.1s) [73/109]
  PASS machine/test/codex-stop-launch.test.js (1.3s) [74/109]
  PASS machine/test/report-logs.test.js (1.3s) [75/109]
  PASS machine/test/sensitivity.test.js (1.4s) [76/109]
  PASS machine/test/screen-tools-warning.test.js (1.1s) [77/109]
  PASS machine/test/idle-backstop.test.js (0.9s) [78/109]
  PASS machine/test/accounts.test.js (0.9s) [79/109]
  PASS machine/test/project-mcp-agy.test.js (1.2s) [80/109]
  PASS machine/test/folder-tools-codex-sandbox.test.js (0.6s) [81/109]
  PASS machine/test/pi-login.test.js (0.8s) [82/109]
  PASS machine/test/internal-agents.test.js (0.6s) [83/109]
  PASS machine/test/package.test.js (0.7s) [84/109]
  PASS machine/test/lead-terminal.test.js (0.6s) [85/109]
  PASS machine/test/steps.test.js (0.6s) [86/109]
  PASS machine/test/project-mcp.test.js (0.5s) [87/109]
  PASS machine/test/pi.test.js (0.6s) [88/109]
  PASS machine/test/pane-target.test.js (0.4s) [89/109]
  PASS machine/test/message-start-evidence.test.js (0.3s) [90/109]
  PASS machine/test/comparison-worker-cleanup.test.js (0.5s) [91/109]
  PASS machine/test/code-submit.test.js (0.5s) [92/109]
  PASS machine/test/connectors-contract.test.js (0.3s) [93/109]
  PASS machine/test/pi-spend.test.js (0.3s) [94/109]
  PASS machine/test/board-relay.test.js (0.4s) [95/109]
  PASS machine/test/runtime-stability.test.js (0.3s) [96/109]
  PASS machine/test/win-tool-sweep.test.js (0.3s) [97/109]
  PASS machine/test/win-launch.test.js (0.3s) [98/109]
  PASS machine/test/project-mcp-codex.test.js (0.2s) [99/109]
  PASS machine/test/switch.test.js (0.3s) [100/109]
  PASS machine/test/connector-s4-observe.test.js (0.2s) [101/109]
  PASS machine/test/steps-turn-end.test.js (0.2s) [102/109]
  PASS machine/test/folder-tools.test.js (0.2s) [103/109]
  PASS machine/test/codex-lead-recovery.test.js (0.2s) [104/109]
  PASS machine/test/agy-split-parser.test.js (0.2s) [105/109]
  PASS machine/test/codex-steps.test.js (0.2s) [106/109]
  PASS machine/test/shared-keys.test.js (0.2s) [107/109]
  PASS machine/test/codex-stop-evidence.test.js (0.2s) [108/109]
  PASS machine/test/base-switch.test.js (344.1s) [109/109]
[cache] machine: 109 passed, 0 failed, 32 cached
```

### Picker viewer Node

`node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node`

```text
exit 1
  PASS viewer/test/app-handoff-import.test.js (2.6s) [98/176]
  PASS viewer/test/helpers-reset.test.js (2.3s) [99/176]
  PASS viewer/test/app-documents.test.js (2.5s) [100/176]
  PASS viewer/test/multi-repo-projects.test.js (2.3s) [101/176]
  PASS viewer/test/project-lead-attachment-history.test.js (2.5s) [102/176]
  PASS viewer/test/app-remove-project.test.js (2.3s) [103/176]
  PASS viewer/test/app-handoff-restart.test.js (2.3s) [104/176]
  PASS viewer/test/project-board.test.js (2.0s) [105/176]
  PASS viewer/test/app-asides.test.js (2.2s) [106/176]
  PASS viewer/test/project-setup.test.js (2.3s) [107/176]
  PASS viewer/test/app-lessons.test.js (1.8s) [108/176]
  PASS viewer/test/app-edit-stub.test.js (2.5s) [109/176]
  PASS viewer/test/app-terminal-typing-integration.test.js (1.9s) [110/176]
  PASS viewer/test/app-openrouter-settings.test.js (2.3s) [111/176]
  PASS viewer/test/app-agy-cold-restart.test.js (2.4s) [112/176]
  PASS viewer/test/app-archive-confirmed-gaps.test.js (1.9s) [113/176]
  PASS viewer/test/app-project-lead-helpers.test.js (1.9s) [114/176]
  PASS viewer/test/app-archive-confirmed.test.js (1.7s) [115/176]
  PASS viewer/test/app-post-verify.test.js (1.7s) [116/176]
  PASS viewer/test/app-diagram-sensitivity.test.js (1.9s) [117/176]
  PASS viewer/test/app-lead-messages.test.js (1.9s) [118/176]
  PASS viewer/test/app-shared-tools-setting.test.js (1.8s) [119/176]
  PASS viewer/test/app-comparison-workflow-integration.test.js (1.7s) [120/176]
  PASS viewer/test/theme.test.js (1.8s) [121/176]
  PASS viewer/test/app-thread-list.test.js (2.1s) [122/176]
  PASS viewer/test/app-repo-law.test.js (1.5s) [123/176]
  PASS viewer/test/app-machines.test.js (1.4s) [124/176]
  PASS viewer/test/app-restart-routing.test.js (1.3s) [125/176]
  PASS viewer/test/background-completion.test.js (1.3s) [126/176]
  PASS viewer/test/app-internal-agents.test.js (1.5s) [127/176]
  PASS viewer/test/app-project-tools.test.js (1.2s) [128/176]
  PASS viewer/test/app-project-delegation-ui.test.js (1.1s) [129/176]
  PASS viewer/test/pages-r3.test.js (1.1s) [130/176]
  PASS viewer/test/project-lead-memory.test.js (1.1s) [131/176]
  PASS viewer/test/app-compaction.test.js (1.3s) [132/176]
  PASS viewer/test/app-chat-codex-tail.test.js (1.0s) [133/176]
  PASS viewer/test/app-kimi-settings.test.js (1.0s) [134/176]
  PASS viewer/test/app-message-start-recovery.test.js (1.0s) [135/176]
  PASS viewer/test/app-slug.test.js (1.0s) [136/176]
  PASS viewer/test/app-lessons-history.test.js (1.0s) [137/176]
  PASS viewer/test/app-pr-ci-wait.test.js (1.0s) [138/176]
  PASS viewer/test/app-aside-retirement-integration.test.js (1.0s) [139/176]
  PASS viewer/test/app-lead-succession-routing.test.js (0.9s) [140/176]
  PASS viewer/test/app-comparisons.test.js (0.9s) [141/176]
  PASS viewer/test/graph-auto-layout.test.js (0.9s) [142/176]
  PASS viewer/test/app-merged.test.js (0.8s) [143/176]
  PASS viewer/test/app-thread-helpers.test.js (0.8s) [144/176]
  PASS viewer/test/app-try.test.js (0.7s) [145/176]
  PASS viewer/test/minimal-manifest.test.js (0.8s) [146/176]
  PASS viewer/test/app-kept-files.test.js (0.7s) [147/176]
  PASS viewer/test/app-codex-stop.test.js (0.7s) [148/176]
  PASS viewer/test/pi-chat-coordinates.test.js (0.5s) [149/176]
  PASS viewer/test/app-gallery-recovery.test.js (0.6s) [150/176]
  PASS viewer/test/app-chat-tail.test.js (0.7s) [151/176]
  PASS viewer/test/app-signin-diagnosis.test.js (0.7s) [152/176]
  PASS viewer/test/background.test.js (0.6s) [153/176]
  PASS viewer/test/app-auto-update.test.js (0.5s) [154/176]
  PASS viewer/test/project-lead-handoffs.test.js (0.5s) [155/176]
  PASS viewer/test/app-permit.test.js (0.5s) [156/176]
  PASS viewer/test/app-reach.test.js (0.5s) [157/176]
  PASS viewer/test/app-follow-through-quota.test.js (0.5s) [158/176]
  PASS viewer/test/app-queue-watchdog.test.js (0.5s) [159/176]
  PASS viewer/test/app-mockup-access.test.js (0.4s) [160/176]
  PASS viewer/test/app-lead-list.test.js (0.4s) [161/176]
  PASS viewer/test/app-lead-receipt-limits.test.js (0.5s) [162/176]
  PASS viewer/test/app-project-schedule.test.js (0.3s) [163/176]
  PASS viewer/test/project-lead-known-paths.test.js (0.3s) [164/176]
  PASS viewer/test/app-thread-storage.test.js (0.4s) [165/176]
  PASS viewer/test/app-openrouter-usage.test.js (0.5s) [166/176]
  PASS viewer/test/app-session-history.test.js (0.4s) [167/176]
  PASS viewer/test/app-agents.test.js (0.3s) [168/176]
  PASS viewer/test/app-message-start-core.test.js (0.3s) [169/176]
  PASS viewer/test/app-kimi-archive.test.js (0.3s) [170/176]
  PASS viewer/test/app-activity.test.js (0.3s) [171/176]
  PASS viewer/test/app-comparison-verifier-delivery.test.js (0.3s) [172/176]
  PASS viewer/test/app-rounds.test.js (0.2s) [173/176]
  PASS viewer/test/app-status.test.js (0.2s) [174/176]
  PASS viewer/test/app-openrouter-hub.test.js (0.3s) [175/176]
  PASS viewer/test/app-kimi-hub.test.js (0.2s) [176/176]
[cache] viewer-node: 171 passed, 5 failed, 39 cached
```

### Planning file alone

`npm --prefix viewer test -- test/app-planning-remote-single.test.js`

```text
exit 1
  ---
  duration_ms: 11790.188032
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44855
# Subtest: a native lead shares a workspace file and its replacement builder inherits only a registered image
ok 28 - a native lead shares a workspace file and its replacement builder inherits only a registered image
  ---
  duration_ms: 2889.04601
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40095
# machine: launch hop=machine-start action=start attempt=strict elapsed_ms=1 outcome=terminal-refusal
# Subtest: strict native pilot refuses an ineligible drafter without opening a terminal
ok 29 - strict native pilot refuses an ineligible drafter without opening a terminal
  ---
  duration_ms: 1834.264974
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42931
# Subtest: a stream reviewer reports committed evidence to the lead
ok 30 - a stream reviewer reports committed evidence to the lead
  ---
  duration_ms: 1762.156693
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43487
# Subtest: a stream reviewer reports committed evidence to the lead across repositories
ok 31 - a stream reviewer reports committed evidence to the lead across repositories
  ---
  duration_ms: 1737.79608
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43685
# Subtest: a stream mapper reports committed evidence to the lead
ok 32 - a stream mapper reports committed evidence to the lead
  ---
  duration_ms: 1568.122291
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41663
# Subtest: a stream mapper reports committed evidence to the lead across repositories
ok 33 - a stream mapper reports committed evidence to the lead across repositories
  ---
  duration_ms: 1793.128832
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40743
# Subtest: a stream designer reports committed evidence to the lead
ok 34 - a stream designer reports committed evidence to the lead
  ---
  duration_ms: 1556.773839
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33447
# Subtest: a stream designer reports committed evidence to the lead across repositories
ok 35 - a stream designer reports committed evidence to the lead across repositories
  ---
  duration_ms: 1769.627977
  type: 'test'
  ...
# machine service listening on 127.0.0.1:36199
# machine: launch hop=machine-forward action=start attempt=refused-build elapsed_ms=4 outcome=terminal-refusal
# machine: launch hop=machine-forward action=start attempt=refused-build elapsed_ms=3 outcome=terminal-refusal
# machine: launch hop=machine-forward action=start attempt=refused-build elapsed_ms=2 outcome=terminal-refusal
# Subtest: hub refusals reach Codex, MCP and Pi through the machine service
ok 36 - hub refusals reach Codex, MCP and Pi through the machine service
  ---
  duration_ms: 657.325814
  type: 'test'
  ...
1..36
# tests 36
# suites 0
# pass 29
# fail 7
# cancelled 0
# skipped 0
# todo 0
# duration_ms 146286.47802
```

### Project lead parity file alone

`npm --prefix viewer test -- test/app-project-lead-parity.test.js`

```text
exit 1
ok 38 - thread-overview 22. cross-project peer history is cleaned as in the thread read
  ---
  duration_ms: 14.180941
  type: 'test'
  ...
# Subtest: thread-overview 23. the byte guard drops the oldest peer history after queue texts and before cards
ok 39 - thread-overview 23. the byte guard drops the oldest peer history after queue texts and before cards
  ---
  duration_ms: 15.403166
  type: 'test'
  ...
# Subtest: thread-overview 24. a live lead's cached page is partial as of the hub's last transcript read after the transcript advances
ok 40 - thread-overview 24. a live lead's cached page is partial as of the hub's last transcript read after the transcript advances
  ---
  duration_ms: 14.442901
  type: 'test'
  ...
# Subtest: thread-overview 25. a cached page whose lead has ended stays complete with no as-of time
ok 41 - thread-overview 25. a cached page whose lead has ended stays complete with no as-of time
  ---
  duration_ms: 14.737414
  type: 'test'
  ...
# Subtest: thread-overview 26. a live lead with no readable transcript read time is partial as-of with no time
ok 42 - thread-overview 26. a live lead with no readable transcript read time is partial as-of with no time
  ---
  duration_ms: 17.780828
  type: 'test'
  ...
# Subtest: thread-overview 27. the byte guard keeps the as-of reason and time on a live thread
ok 43 - thread-overview 27. the byte guard keeps the as-of reason and time on a live thread
  ---
  duration_ms: 21.485345
  type: 'test'
  ...
# Subtest: thread-overview 28. the history proof reuses the overview's polling rows and reads no unrelated thread
ok 44 - thread-overview 28. the history proof reuses the overview's polling rows and reads no unrelated thread
  ---
  duration_ms: 28.141812
  type: 'test'
  ...
# Subtest: thread-overview 29. a delegation added, changed or stopped after the page was cached makes cached history stale
ok 45 - thread-overview 29. a delegation added, changed or stopped after the page was cached makes cached history stale
  ---
  duration_ms: 40.6991
  type: 'test'
  ...
# Subtest: thread-overview 30. a project-lead row without polling facts is re-read fresh, so its delegation is still seen
ok 46 - thread-overview 30. a project-lead row without polling facts is re-read fresh, so its delegation is still seen
  ---
  duration_ms: 21.657123
  type: 'test'
  ...
# Subtest: thread-overview 32. a failed transcript refresh keeps the cached page and its as-of time
ok 47 - thread-overview 32. a failed transcript refresh keeps the cached page and its as-of time
  ---
  duration_ms: 17.046845
  type: 'test'
  ...
# Subtest: thread-overview 33. a proved transcript read after a failure advances the as-of time
ok 48 - thread-overview 33. a proved transcript read after a failure advances the as-of time
  ---
  duration_ms: 24.625463
  type: 'test'
  ...
# Subtest: 17. project lead start and save-idea carry --base to the thread, and nothing without it
ok 49 - 17. project lead start and save-idea carry --base to the thread, and nothing without it
  ---
  duration_ms: 287.556708
  type: 'test'
  ...
1..49
# tests 49
# suites 0
# pass 48
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 4853.259772
```

### Hub dispatch file alone

`npm --prefix viewer test -- test/char-hub-dispatch.test.js`

```text
exit 1
  duration_ms: 5.107718
  type: 'test'
  ...
# Subtest: session limit switching and persisted harness ids vary by provider
ok 7 - session limit switching and persisted harness ids vary by provider
  ---
  duration_ms: 103.709596
  type: 'test'
  ...
# Subtest: worker effort ceilings apply to every provider with effort
ok 8 - worker effort ceilings apply to every provider with effort
  ---
  duration_ms: 1400.401198
  type: 'test'
  ...
# Subtest: session model resolution uses provider cells and tier aliases
ok 9 - session model resolution uses provider cells and tier aliases
  ---
  duration_ms: 186.686887
  type: 'test'
  ...
# (node:3701319) ExperimentalWarning: The MockTimers API is an experimental feature and might change at any time
# (Use `node --trace-warnings ...` to show where the warning was created)
# Subtest: switch placement runs preflight only for GPT
ok 10 - switch placement runs preflight only for GPT
  ---
  duration_ms: 27.728162
  type: 'test'
  ...
# Subtest: five-hour-only events on a live Codex account cannot delay weekly probes or replace the snapshot
ok 11 - five-hour-only events on a live Codex account cannot delay weekly probes or replace the snapshot
  ---
  duration_ms: 12.546549
  type: 'test'
  ...
# Subtest: a probe whose account is paused or deleted during the request writes nothing
ok 12 - a probe whose account is paused or deleted during the request writes nothing
  ---
  duration_ms: 15.570075
  type: 'test'
  ...
# Subtest: a probe racing a newer snapshot keeps it even when its machine clock is slow
ok 13 - a probe racing a newer snapshot keeps it even when its machine clock is slow
  ---
  duration_ms: 20.260817
  type: 'test'
  ...
# Subtest: a probe launched where publication is disallowed stays forecast-only, and one that becomes live stays so too
ok 14 - a probe launched where publication is disallowed stays forecast-only, and one that becomes live stays so too
  ---
  duration_ms: 16.683182
  type: 'test'
  ...
# Subtest: fallback captures a fresh snapshot and hub time immediately before its request
ok 15 - fallback captures a fresh snapshot and hub time immediately before its request
  ---
  duration_ms: 8.28146
  type: 'test'
  ...
# Subtest: newer weekly usage from another machine crosses the leave threshold
ok 16 - newer weekly usage from another machine crosses the leave threshold
  ---
  duration_ms: 6.975817
  type: 'test'
  ...
# Subtest: worker effort must be a supported level and cannot exceed the manifest ceiling
ok 17 - worker effort must be a supported level and cannot exceed the manifest ceiling
  ---
  duration_ms: 224.667027
  type: 'test'
  ...
1..17
# tests 17
# suites 0
# pass 16
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 3341.08401
```

### Picker browser

`node test-support/supervised-run.js --timeout-ms 3600000 --label viewer-browser -- node test-support/cached-run.js --suite viewer-browser`

```text
exit 0
  PASS viewer/test/app-message-start.spec.js (2.6s) [2/80]
  PASS viewer/test/app-peer-lines.spec.js (2.4s) [3/80]
  PASS viewer/test/app-fonts.spec.js (2.6s) [4/80]
  PASS viewer/test/app-file-preview.spec.js (2.6s) [5/80]
  PASS viewer/test/app-threads.spec.js (220.3s) [6/80]
  PASS viewer/test/app-mockups.spec.js (275.4s) [7/80]
  PASS viewer/test/app-assistant-popup.spec.js (194.6s) [8/80]
  PASS viewer/test/app-thread-header-menu.spec.js (192.0s) [9/80]
  PASS viewer/test/app-thread-helpers.spec.js (170.2s) [10/80]
  PASS viewer/test/app-views.spec.js (190.5s) [11/80]
  PASS viewer/test/app-agents-decks.spec.js (150.5s) [12/80]
  PASS viewer/test/app-settings.spec.js (117.0s) [13/80]
  PASS viewer/test/app-chat-stability.spec.js (116.9s) [14/80]
  PASS viewer/test/app-picture-zoom.spec.js (108.3s) [15/80]
  PASS viewer/test/app-voice.spec.js (108.0s) [16/80]
  PASS viewer/test/browser.spec.js (89.3s) [17/80]
  PASS viewer/test/app-project-lead.spec.js (98.4s) [18/80]
  PASS viewer/test/app-project-tools.spec.js (96.3s) [19/80]
  PASS viewer/test/theme-rendering.spec.js (46.5s) [20/80]
  PASS viewer/test/app-ui.spec.js (75.3s) [21/80]
  PASS viewer/test/app-command-card.spec.js (66.6s) [22/80]
  PASS viewer/test/background-rendering.spec.js (73.5s) [23/80]
  PASS viewer/test/app-harnesses.spec.js (71.0s) [24/80]
  PASS viewer/test/app-project-board.spec.js (39.4s) [25/80]
  PASS viewer/test/problem-report.spec.js (38.2s) [26/80]
  PASS viewer/test/app-spot-comment.spec.js (64.4s) [27/80]
  PASS viewer/test/app-multi-repo.spec.js (45.6s) [28/80]
  PASS viewer/test/app-send-now.spec.js (42.6s) [29/80]
  PASS viewer/test/app-terminal-controls.spec.js (44.5s) [30/80]
  PASS viewer/test/app-project-schedule.spec.js (34.8s) [31/80]
  PASS viewer/test/app-accounts.spec.js (28.8s) [32/80]
  PASS viewer/test/app-merged.spec.js (33.7s) [33/80]
  PASS viewer/test/app-try.spec.js (34.4s) [34/80]
  PASS viewer/test/app-needs.spec.js (28.7s) [35/80]
  PASS viewer/test/app-assistant.spec.js (30.1s) [36/80]
  PASS viewer/test/theme-editor.spec.js (30.2s) [37/80]
  PASS viewer/test/app-thread-search.spec.js (26.7s) [38/80]
  PASS viewer/test/app-private-secret-card.spec.js (27.0s) [39/80]
  PASS viewer/test/background-editor.spec.js (22.7s) [40/80]
  PASS viewer/test/app-handoff.spec.js (28.1s) [41/80]
  PASS viewer/test/app-verification-options.spec.js (20.0s) [42/80]
  PASS viewer/test/app-remove-project.spec.js (19.2s) [43/80]
  PASS viewer/test/app-asides.spec.js (19.3s) [44/80]
  PASS viewer/test/background-settings-surfaces.spec.js (16.9s) [45/80]
  PASS viewer/test/app-new-thread.spec.js (17.5s) [46/80]
  PASS viewer/test/run.spec.js (17.9s) [47/80]
  PASS viewer/test/app-pr-ci-wait.spec.js (3.3s) [48/80]
  PASS viewer/test/app-screenshot-view.spec.js (15.2s) [49/80]
  PASS viewer/test/app-diagrams-uploads.spec.js (15.9s) [50/80]
  PASS viewer/test/app-doc.spec.js (15.8s) [51/80]
  PASS viewer/test/app-pictures.spec.js (14.7s) [52/80]
  PASS viewer/test/background-readiness.spec.js (3.0s) [53/80]
  PASS viewer/test/app-settings-hold.spec.js (14.3s) [54/80]
  PASS viewer/test/app-edit-stub.spec.js (15.2s) [55/80]
  PASS viewer/test/app-packages.spec.js (14.2s) [56/80]
  PASS viewer/test/app-mockup-png.spec.js (12.0s) [57/80]
  PASS viewer/test/app-files.spec.js (8.2s) [58/80]
  PASS viewer/test/project-setup.spec.js (12.5s) [59/80]
  PASS viewer/test/app-updates.spec.js (11.0s) [60/80]
  PASS viewer/test/app-take-back.spec.js (12.0s) [61/80]
  PASS viewer/test/app-files-followup.spec.js (11.4s) [62/80]
  PASS viewer/test/app-check-card.spec.js (11.5s) [63/80]
  PASS viewer/test/app-hidden-tabs.spec.js (11.3s) [64/80]
  PASS viewer/test/touch.spec.js (10.7s) [65/80]
  PASS viewer/test/app-assistant-phone.spec.js (10.1s) [66/80]
  PASS viewer/test/app-diagram-sensitivity.spec.js (10.0s) [67/80]
  PASS viewer/test/app-lessons.spec.js (10.1s) [68/80]
  PASS viewer/test/app-sudo.spec.js (9.4s) [69/80]
  PASS viewer/test/background-network.spec.js (6.8s) [70/80]
  PASS viewer/test/app-picture-download.spec.js (9.1s) [71/80]
  PASS viewer/test/app-repo-law.spec.js (5.8s) [72/80]
  PASS viewer/test/app-drafts.spec.js (6.3s) [73/80]
  PASS viewer/test/app-archive-handoff.spec.js (6.5s) [74/80]
  PASS viewer/test/app-permit.spec.js (2.7s) [75/80]
  PASS viewer/test/pages.spec.js (4.6s) [76/80]
  PASS viewer/test/app-post-verify.spec.js (3.5s) [77/80]
  PASS viewer/test/check-reorder.spec.js (4.2s) [78/80]
  PASS viewer/test/app-reach.spec.js (3.0s) [79/80]
  PASS viewer/test/app-agents-account.spec.js (2.8s) [80/80]
[cache] viewer-browser: 80 passed, 0 failed, 3 cached
```

### Picker test-support

`node test-support/supervised-run.js --timeout-ms 600000 --label test-support -- node test-support/cached-run.js --suite test-support`

```text
exit 0
[cache] test-support: 7/10 cached (~68.9s CPU saved), 3 to run
  PASS test-support/test/verifier-pane-cleanup.test.js (2.9s) [1/3]
  PASS test-support/test/supervised-run.test.js (21.6s) [2/3]
  PASS test-support/test/pick-tests.test.js (52.6s) [3/3]
[cache] test-support: 3 passed, 0 failed, 7 cached
```

### Picker sensitivity

`node test-support/supervised-run.js --timeout-ms 600000 --label sensitivity -- node test-support/cached-run.js --suite sensitivity`

```text
exit 0
[cache] sensitivity: cached pass (4.6s saved)
```

### Picker codex

`node test-support/supervised-run.js --timeout-ms 600000 --label codex -- node test-support/cached-run.js --suite codex`

```text
exit 0
PASS unknown old-format levels exit 4
PASS show omits unknown old-format efforts after refresh failure
PASS old-format launch keeps effort on failure
PASS failure backoff avoids second invocation
PASS success clears failure
PASS stalled launch refresh times out and uses saved list
PASS timeout records failure
PASS without a list a suffix stays unchanged
PASS without a list a suffix does not invent effort
PASS missing-list failure backs off in sibling file
PASS missing list fetch normalizes pin on demand
PASS success removes sibling failure marker
PASS launch rounds down across a gap
PASS launch uses lowest level if none is below request
PASS missing pins use Light default
PASS reader succeeds with missing pins
PASS unknown tier exits 2
PASS reader defaults a missing tier
PASS malformed pins reader returns shipped default
PASS malformed pins reader warns on stderr
PASS init leaves an existing pins file unchanged
PASS init reports a write failure
PASS set succeeds
PASS set retains other defaults
PASS set removes skips for its selected model
PASS set rejects malformed pins
PASS set leaves malformed pins unchanged
PASS set rejects a bad tier
PASS set rejects a bad model
PASS skip succeeds
PASS skip adds its model
PASS skip does not duplicate a model
PASS skip rejects malformed pins
PASS skip leaves malformed pins unchanged
PASS skip rejects a bad model
PASS 6 equals 6.0 numerically
PASS 6.1 beats 6 numerically
PASS 6.10 beats 6.9 numerically
PASS normal heads-up uses the exact switch and skip form
PASS skip offers the next newest model
PASS a pinned no-tier model stays quiet
PASS a later pinned-family model is offered for that tier
PASS an unparseable pin uses its available-for line
PASS skipping the newest unparseable-pin candidate is quiet
PASS tierless models use three newest lines and the remainder line
PASS a missing cache prints no model lines
PASS a malformed cache prints no model lines
PASS a cache with an oversized integer prints no model lines
PASS a cache with an oversized integer keeps check successful
PASS a hidden-only cache prints no model lines
PASS malformed pins line prints even without a useful cache
PASS check is always successful
PASS preflight works without flock on PATH
PASS preflight keeps exit 0 with a heads-up
PASS preflight keeps exit 1 with a heads-up
PASS preflight keeps exit 2 with a heads-up
PASS preflight succeeds on read-only CODEX_HOME when token is fresh
PASS preflight reports fresh token without creating lock on read-only CODEX_HOME
PASS registry extension initializes
PASS registry extension accepts a new provider pin
PASS registry extension reads its pin
PASS registry extension leaves other providers unchanged
PASS registry extension seeds GPT override
PASS registry extension rejects uppercase pin with usage exit
PASS rejected uppercase pin preserves GPT override
PASS successful empty catalog is known
PASS failed stale refresh is unknown
PASS failed refresh retains stale display
PASS catalog excludes Auto and conflicting rows and carries pool
PASS concurrent catalog requests coalesce
PASS remote catalog name accepted
PASS remote catalog write preserves unversioned file
PASS remote alias evidence survives reload
PASS remote alias remains readable without catalog
PASS disagreeing remote name is rejected
PASS remote Auto is rejected
PASS cached show skips missing cache without running agy
PASS cached set writes remote alias without running agy
PASS cached show reads stale cache without running agy
RESULT 251 passed, 0 failed
```

### Picker install

`node test-support/supervised-run.js --timeout-ms 600000 --label install -- node test-support/cached-run.js --suite install`

```text
exit 0
PASS machine state directory and files have private modes
PASS machine state files contain the hub and this machine
PASS a rerun leaves the machine secret unchanged
PASS a rerun writes byte-identical machine state files
PASS reinstall preserves native enrollment and hub protocol pin
PASS real CLAUDE.md is byte-identical after suite
PASS real AGENTS.md is byte-identical after suite
PASS real Claude settings are byte-identical after suite
PASS real Codex hooks are byte-identical after suite
PASS real Codex config is byte-identical after suite
PASS Darwin serve writes valid complete LaunchAgent plists
PASS Darwin validates and bootstraps both plists
PASS Darwin app fallback runs serve without sudo
PASS Darwin prints the sudo helper and login messages
PASS Darwin rerun boots out and bootstraps both agents again
PASS Darwin disable boots out and removes both agents
PASS Darwin removal commands omit sudo
PASS Linux screen warning lists missing tools and unique packages
PASS missing screen tools do not print optional window manager hint
PASS screen warning leaves bookmark last
PASS screen warning leaves the exit status at 0
PASS Linux screen warning names only the missing tools and their packages
PASS partially missing screen tools do not print optional window manager hint
PASS Linux with screen tools prints optional window manager hint only
PASS optional screen hint leaves bookmark last
PASS Linux with screen tools and openbox prints no screen message
PASS Darwin prints no screen warning
PASS missing sudo helper prints install hint and no test password
PASS real wheelchair files the installer writes are byte-identical after suite
RESULT 185 passed, 0 failed
ok - 1: clone and serve succeeds
ok - 1: installer receives --serve
ok - 1: both services checked
ok - 1: no package manager used
ok - 2: local state preserved without clone or pull
ok - 2: rerun succeeds and runs installer again
ok - 2: fork checkout reused from CWD
ok - 3: failed clone leaves no target or staging
ok - 3: retry succeeds
ok - 4: unrelated directory refused
ok - 4: wrong origin refused
ok - 5: linked worktree refused
ok - 5: protected worktree path refused
ok - 5: protected worktree symlink refused
ok - 5: non-existent parent traversal refused before packages
ok - 6: root refused
ok - 6: whitespace path refused
ok - 7: apt installs missing tools and executes downloaded payloads
ok - 8: macOS missing Xcode stops before brew
ok - 8: Intel without brew gives manual guidance
ok - 8: CLI without app is refused
ok - 8: shadowing CLI is refused even with app
ok - 8: app-backed launcher is accepted
ok - 9: unsupported Linux lists missing tools
ok - 9: missing systemd refused
ok - 10: WSL symlink into Windows drive refused
ok - 10: WSL missing systemd gives configuration
ok - 11: interactive sign-ins recover stopped Tailscale
ok - 11: noninteractive sign-in fails before installer
ok - 11: false serving record fails
ok - 11: empty serving record fails
ok - 11: viewer service failure detected
ok - 11: machine service failure detected
ok - 12: help succeeds
ok - 12: unknown flag exits 2
ok - 12: missing dir exits 2
ok - 8: brew installs missing formulas, upgrades and reinstalls Node, installs app
ok - 8: stale Node still ahead on PATH gives guidance
ok - 8: signed-out CLI without app refused
ok - 6: relative target under spaced directory refused
ok - 6: symlink to spaced directory refused
ok - 6: literal Node path with spaces refused on fast path
ok - 6: resolved Node path with spaces refused on fast path
ok - 10: literal Windows drive target refused
ok - 10: relative Windows drive target refused
ok - 10: WSL sign-in warns about Windows Tailscale
ok - 11: status error starts daemon and signs in
ok - 11: no controlling terminal fails before installer
ok - 12: --dir overrides WHEELCHAIR_DIR
RESULT 49 passed, 0 failed
```

### Picker sudo-helper

`node test-support/supervised-run.js --timeout-ms 600000 --label sudo-helper -- node test-support/cached-run.js --suite sudo-helper`

```text
exit 0
[cache] sudo-helper: cached pass (2.1s saved)
```

### Picker secret-helper

`node test-support/supervised-run.js --timeout-ms 600000 --label secret-helper -- node test-support/cached-run.js --suite secret-helper`

```text
exit 0
[cache] secret-helper: cached pass (10.2s saved)
```

### Mutation checks

```text
Claude helper frames exit 1 ; not ok 1 - Claude helper frames count as activity but never alter the lead turn
Kimi renamed call exit 1 ; not ok 1 - Kimi binds a renamed helper to its first title and original arguments
Antigravity helper exit 1 ; not ok 1 - Antigravity approves only its exact helper name
Codex interruption exit 1 ; not ok 1 - Codex stops active and late helpers when the lead interrupts
Codex completion exit 1 ; not ok 1 - Codex stops active and late helpers when the lead completeds
Claude and Pi arguments exit 1 ; not ok 1 - Claude and Pi launch with exactly their granted tools and preserve ungranted arguments
own tool grants exit 1 ; not ok 1 - native adapters own exactly the granted file and web tools
Pi reviewer and assistant exit 1 ; not ok 1 - Pi reviewer and assistant keep their existing tool profiles
AI instruction exit 1 ; not ok 1 - full-access descriptions name each AI helper and route skill commands through the shell
Claude environment exit 1 ; not ok 1 - Claude disables background tasks only in the AI process environment
Pi settings exit 1 ; not ok 1 - scout preferences and session layers follow the selected provider
project researcher exit 1 ; not ok 1 - a project lead starts a Claude researcher with web access and no shell

Pi full-access skill flag: test failed when --no-skills was forced, then restored.
    10: '--no-skills'
    11: '--session-id'
    12: 'conversation'
  operator: 'deepStrictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/machine/test/native-providers.test.js:1364:14)
    Test.runInAsyncScope (node:async_hooks:214:14)
    Test.run (node:internal/test_runner/test:1047:25)
    Test.start (node:internal/test_runner/test:944:17)
    startSubtestAfterBootstrap (node:internal/test_runner/harness:296:17)
  ...
1..1
# tests 1
# suites 0
# pass 0
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 73.258061
```

### Final combined viewer validation

`npm --prefix viewer test -- test/app-native-special.test.js test/app-native-pilot.test.js`

```text
exit 1
# Subtest: codex native assistant and project lead use separate authenticated tools and accept direct corrections
ok 20 - codex native assistant and project lead use separate authenticated tools and accept direct corrections
  ---
  duration_ms: 12860.334306
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42923
# machine: launch hop=machine-start action=start attempt=fixture-helper elapsed_ms=226 outcome=terminal-refusal
# machine: launch hop=machine-forward action=start attempt=fixture-helper elapsed_ms=426 outcome=terminal-refusal
# Subtest: claude native assistant and project lead use separate authenticated tools and accept direct corrections
not ok 21 - claude native assistant and project lead use separate authenticated tools and accept direct corrections
  ---
  duration_ms: 17568.870182
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/test/app-native-special.test.js:72:40'
  failureType: 'testCodeFailure'
  error: 'project researcher returned'
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  operator: 'fail'
  stack: |-
    until (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/test/app-native-special.test.js:17:10)
    async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/test/app-native-special.test.js:256:3)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# machine service listening on 127.0.0.1:44509
# Subtest: a project lead starts a Claude researcher with web access and no shell
ok 22 - a project lead starts a Claude researcher with web access and no shell
  ---
  duration_ms: 2291.879083
  type: 'test'
  ...
# Subtest: assistant live restart uses the native-only request and adopts its receipt
ok 23 - assistant live restart uses the native-only request and adopts its receipt
  ---
  duration_ms: 228.882546
  type: 'test'
  ...
# Subtest: assistant live restart uses the tmux request and adopts its receipt
ok 24 - assistant live restart uses the tmux request and adopts its receipt
  ---
  duration_ms: 39.26862
  type: 'test'
  ...
# stall {"thread":"pl-event","at":"2026-12-28T13:17:15.235Z","session":"wc-pl-event-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"pl-event","at":"2026-12-28T13:17:15.242Z","session":"wc-pl-event-lead","reason":"turn_failed","step":2,"outcome":"card"}
# Subtest: agy restricted project follow-update refusal creates no ordinary prompt and marks schedule run interrupted on event and receipt paths
ok 25 - agy restricted project follow-update refusal creates no ordinary prompt and marks schedule run interrupted on event and receipt paths
  ---
  duration_ms: 32.458709
  type: 'test'
  ...
# stall {"thread":"sp-assistant","at":"2026-12-28T13:17:15.281Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"sp-assistant","at":"2026-12-28T13:17:15.284Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"sp-assistant","at":"2026-12-28T13:17:15.289Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":2,"outcome":"cleared","cause":"turn"}
# stall {"thread":"sp-assistant","at":"2026-12-28T13:17:15.296Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"sp-assistant","at":"2026-12-28T13:17:15.305Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"sp-assistant","at":"2026-12-28T13:17:15.307Z","session":"wc-sp-assistant-lead","reason":"turn_failed","step":2,"outcome":"cleared","cause":"turn"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T13:17:15.383Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T13:17:15.386Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T13:17:15.390Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":2,"outcome":"cleared","cause":"turn"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T13:17:15.396Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T13:17:15.397Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"sp-project-lead","at":"2026-12-28T13:17:15.398Z","session":"wc-sp-project-lead-lead","reason":"turn_failed","step":2,"outcome":"cleared","cause":"turn"}
# Subtest: empty assistant and project-lead turns retry once and keep one Restart lead card until a reply
ok 26 - empty assistant and project-lead turns retry once and keep one Restart lead card until a reply
  ---
  duration_ms: 144.930055
  type: 'test'
  ...
1..26
# tests 48
# suites 0
# pass 46
# fail 2
# cancelled 0
# skipped 0
# todo 0
# duration_ms 70419.076622
```

### Failure details from broad and individual reruns

The cached broad runner prints only each failed file’s tail; the individual logs contain the detailed assertions.

`viewer-final.log`

```text
241:not ok 14 - native Antigravity command refusal delivers the granted tools in its follow-up
242-  ---
243-  duration_ms: 1674.382883
244-  type: 'test'
245-  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/test/app-native-pilot.test.js:1187:1'
246-  failureType: 'testCodeFailure'
247-  error: |-
248-    [wc:from app] run_command is not available in this session and calling it ended your turn. Carry on with your current task without repeating that action or any completed work. Available Wheelchair tools: wheelchair_file, wheelchair_image, wheelchair_read_attachment, wheelchair_leads, wheelchair_reach, wheelchair_disposition, wheelchair_publish_mockups, wheelchair_agree_mockups, wheelchair_recover_mockups, wheelchair_restore_mockups, wheelchair_restore_baseline, wheelchair_command, wheelchair_sudo, wheelchair_private_secret, wheelchair_permit, wheelchair_card, wheelchair_git, wheelchair_board, wheelchair_package, wheelchair_private_tool, wheelchair_screen, wheelchair_win, wheelchair_session_stop, wheelchair_recovery_read, wheelchair_recovery_settle, wheelchair_session_history, wheelchair_session_list, wheelchair_message, wheelchair_session_start, wheelchair_approval, wheelchair_question, wheelchair_planning_start, wheelchair_planning_read, wheelchair_planning_close, wheelchair_planning_supersede, wheelchair_read_document, wheelchair_document, wheelchair_shell, wheelchair_shell_wait. Available program's own tools: read_file, write_file, edit_file, search_web, invoke_subagent. If the task cannot continue without that action, stop and report through your role's normal path (a blocked result, a question to your starter, or your final answer saying why) rather than trying something similar.
249-    + actual - expected
250-    
251-      [
252-        'edit_file',
253-    +   'invoke_subagent',
254-        'read_file',
255-        'search_web',
256-        'write_file'
257-      ]
258-    
259-  code: 'ERR_ASSERTION'
260:  name: 'AssertionError'
261-  expected:
262-    0: 'edit_file'
263-    1: 'read_file'
264-    2: 'search_web'
265-    3: 'write_file'
266-  actual:
267-    0: 'edit_file'
268-    1: 'invoke_subagent'
269-    2: 'read_file'
270-    3: 'search_web'
271-    4: 'write_file'
272-  operator: 'deepStrictEqual'
273-  stack: |-
274-    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/test/app-native-pilot.test.js:1260:12)
275-    async Test.run (node:internal/test_runner/test:1054:7)
276-    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
277-  ...
278-# machine service listening on 127.0.0.1:43753
279-# To /tmp/wc-1000/a309d85fdf40/wheelchair-test-run-297762-QbskAj/real-machine-sssAxQ/origin.git
280-#    0e40c6f..49e93ea  main -> main
281-# wc-2cdf35e31780-lead: project tools: removed environment names: WHEELCHAIR_SESSION_TOKEN
282-# Subtest: native Antigravity server refusal names the call and keeps call_mcp_tool
283-ok 15 - native Antigravity server refusal names the call and keeps call_mcp_tool
284-  ---
285-  duration_ms: 2151.529383
286-  type: 'test'
287-  ...
288-# stall {"thread":"t5","at":"2026-12-28T13:17:41.896Z","session":"wc-t5-ver","reason":"turn_failed","step":0,"outcome":"reported"}
289-# stall {"thread":"t5","at":"2026-12-28T13:17:41.896Z","session":"wc-t5-ver","reason":"turn_failed","step":1,"outcome":"told"}
290-# stall {"thread":"t5","at":"2026-12-28T13:17:41.901Z","session":"wc-t5-lead","reason":"turn_failed","step":0,"outcome":"reported"}
--
353:not ok 21 - claude native assistant and project lead use separate authenticated tools and accept direct corrections
354-  ---
355-  duration_ms: 17568.870182
356-  type: 'test'
357-  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/test/app-native-special.test.js:72:40'
358-  failureType: 'testCodeFailure'
359-  error: 'project researcher returned'
360-  code: 'ERR_ASSERTION'
361:  name: 'AssertionError'
362-  operator: 'fail'
363-  stack: |-
364-    until (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/test/app-native-special.test.js:17:10)
365-    async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/test/app-native-special.test.js:256:3)
366-    async Test.run (node:internal/test_runner/test:1054:7)
367-    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
368-  ...
369-# machine service listening on 127.0.0.1:44509
370-# Subtest: a project lead starts a Claude researcher with web access and no shell
371-ok 22 - a project lead starts a Claude researcher with web access and no shell
372-  ---
373-  duration_ms: 2291.879083
374-  type: 'test'
375-  ...
376-# Subtest: assistant live restart uses the native-only request and adopts its receipt
377-ok 23 - assistant live restart uses the native-only request and adopts its receipt
378-  ---
379-  duration_ms: 228.882546
380-  type: 'test'
381-  ...
382-# Subtest: assistant live restart uses the tmux request and adopts its receipt
383-ok 24 - assistant live restart uses the tmux request and adopts its receipt
384-  ---
385-  duration_ms: 39.26862
386-  type: 'test'
387-  ...
388-# stall {"thread":"pl-event","at":"2026-12-28T13:17:15.235Z","session":"wc-pl-event-lead","reason":"turn_failed","step":0,"outcome":"reported"}
389-# stall {"thread":"pl-event","at":"2026-12-28T13:17:15.242Z","session":"wc-pl-event-lead","reason":"turn_failed","step":2,"outcome":"card"}
390-# Subtest: agy restricted project follow-update refusal creates no ordinary prompt and marks schedule run interrupted on event and receipt paths
391-ok 25 - agy restricted project follow-update refusal creates no ordinary prompt and marks schedule run interrupted on event and receipt paths
```

`alone-app-planning-remote-single.test.js.log`

```text
66:not ok 9 - a direct approval starts a guarded native build on the remote machine with sandbox workers and verifiers
67-  ---
68-  duration_ms: 2283.240449
69-  type: 'test'
70-  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/test/app-planning-remote-single.test.js:149:59'
71-  failureType: 'testCodeFailure'
72-  error: |-
73-    {"error":"app-error","detail":"Claude Code stopped while starting on hearth. Try again. If it repeats, check it in Settings → AI providers.","agent_reason":true}
74-    
75-    422 !== 200
76-    
77-  code: 'ERR_ASSERTION'
78:  name: 'AssertionError'
79-  expected: 200
80-  actual: 422
81-  operator: 'strictEqual'
82-  stack: |-
83-    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/test/app-planning-remote-single.test.js:223:12)
84-    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
85-    async Test.run (node:internal/test_runner/test:1054:7)
86-    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
87-  ...
88-# machine service listening on 127.0.0.1:45869
89-# machine: launch hop=machine-start action=start attempt=direct-build elapsed_ms=243 outcome=terminal-refusal
90-# machine: launch hop=machine-forward action=start attempt=direct-build elapsed_ms=513 outcome=terminal-refusal
91-# Subtest: a direct approval starts a guarded native build on the remote machine across repositories with sandbox workers and verifiers
92:not ok 10 - a direct approval starts a guarded native build on the remote machine across repositories with sandbox workers and verifiers
93-  ---
94-  duration_ms: 2687.041441
95-  type: 'test'
96-  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/test/app-planning-remote-single.test.js:149:59'
97-  failureType: 'testCodeFailure'
98-  error: "Cannot read properties of undefined (reading 'name')"
99:  code: 'ERR_TEST_FAILURE'
100:  name: 'TypeError'
101-  stack: |-
102-    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/test/app-planning-remote-single.test.js:228:55)
103-    async Test.run (node:internal/test_runner/test:1054:7)
104-    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
105-  ...
106-# machine service listening on 127.0.0.1:38799
107-# wc-10b382cbe133-sub-lead: project tools: project tool servers need Claude Code 2.1.358 or newer
108-# machine: launch hop=machine-start action=start attempt=direct-build elapsed_ms=212 outcome=terminal-refusal
109-# machine: launch hop=machine-forward action=start attempt=direct-build elapsed_ms=796 outcome=terminal-refusal
110-# Subtest: a standalone native build commits, merges, verifies and reports through its sessions
111:not ok 11 - a standalone native build commits, merges, verifies and reports through its sessions
112-  ---
113-  duration_ms: 2447.979114
114-  type: 'test'
115-  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/test/app-planning-remote-single.test.js:492:84'
116-  failureType: 'testCodeFailure'
117-  error: "Cannot read properties of undefined (reading 'name')"
118:  code: 'ERR_TEST_FAILURE'
119:  name: 'TypeError'
120-  stack: |-
121-    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/test/app-planning-remote-single.test.js:540:41)
122-    async Test.run (node:internal/test_runner/test:1054:7)
123-    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
124-  ...
125-# machine service listening on 127.0.0.1:37469
126-# machine: launch hop=machine-start action=start attempt=direct-build elapsed_ms=238 outcome=terminal-refusal
127-# machine: launch hop=machine-forward action=start attempt=direct-build elapsed_ms=821 outcome=terminal-refusal
128-# Subtest: a standalone native build commits, merges, verifies and reports through its sessions across repositories
129:not ok 12 - a standalone native build commits, merges, verifies and reports through its sessions across repositories
130-  ---
131-  duration_ms: 2501.614142
132-  type: 'test'
133-  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/test/app-planning-remote-single.test.js:492:84'
134-  failureType: 'testCodeFailure'
135-  error: "Cannot read properties of undefined (reading 'name')"
136:  code: 'ERR_TEST_FAILURE'
137:  name: 'TypeError'
138-  stack: |-
139-    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/test/app-planning-remote-single.test.js:540:41)
140-    async Test.run (node:internal/test_runner/test:1054:7)
141-    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
142-  ...
143-# machine service listening on 127.0.0.1:46689
144-# machine: launch hop=machine-start action=start attempt=direct-build elapsed_ms=204 outcome=terminal-refusal
145-# machine: launch hop=machine-forward action=start attempt=direct-build elapsed_ms=785 outcome=terminal-refusal
146-# Subtest: a standalone native replacement continues on the stopped worker checkout and removes it
147:not ok 13 - a standalone native replacement continues on the stopped worker checkout and removes it
148-  ---
149-  duration_ms: 2462.913209
150-  type: 'test'
151-  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/test/app-planning-remote-single.test.js:492:84'
152-  failureType: 'testCodeFailure'
153-  error: "Cannot read properties of undefined (reading 'name')"
154:  code: 'ERR_TEST_FAILURE'
155:  name: 'TypeError'
156-  stack: |-
157-    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/test/app-planning-remote-single.test.js:540:41)
158-    async Test.run (node:internal/test_runner/test:1054:7)
159-    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
160-  ...
161-# machine service listening on 127.0.0.1:36509
162-# machine: launch hop=machine-start action=start attempt=first-idea-mapper elapsed_ms=209 outcome=terminal-refusal
163-# machine: launch hop=machine-forward action=start attempt=first-idea-mapper elapsed_ms=419 outcome=terminal-refusal
164-# Subtest: a native lead saves its first IDEA.md and starts a mapper
165:not ok 14 - a native lead saves its first IDEA.md and starts a mapper
166-  ---
167-  duration_ms: 11727.446133
168-  type: 'test'
169-  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/test/app-planning-remote-single.test.js:597:36'
170-  failureType: 'testCodeFailure'
171-  error: 'missing first-idea-mapped'
172-  code: 'ERR_ASSERTION'
173:  name: 'AssertionError'
174-  operator: 'fail'
175-  stack: |-
176-    until (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/test/app-planning-remote-single.test.js:653:10)
177-    async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/test/app-planning-remote-single.test.js:627:17)
178-    async Test.run (node:internal/test_runner/test:1054:7)
179-    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
180-  ...
181-# machine service listening on 127.0.0.1:36189
182-# machine: launch hop=machine-start action=start attempt=first-idea-mapper elapsed_ms=268 outcome=terminal-refusal
183-# machine: launch hop=machine-forward action=start attempt=first-idea-mapper elapsed_ms=483 outcome=terminal-refusal
184-# Subtest: a native lead saves its first IDEA.md and starts a mapper across repositories
185:not ok 15 - a native lead saves its first IDEA.md and starts a mapper across repositories
186-  ---
187-  duration_ms: 11813.370362
188-  type: 'test'
189-  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/test/app-planning-remote-single.test.js:597:36'
190-  failureType: 'testCodeFailure'
191-  error: 'missing first-idea-mapped'
192-  code: 'ERR_ASSERTION'
193:  name: 'AssertionError'
194-  operator: 'fail'
195-  stack: |-
196-    until (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/test/app-planning-remote-single.test.js:653:10)
197-    async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/test/app-planning-remote-single.test.js:627:17)
198-    async Test.run (node:internal/test_runner/test:1054:7)
199-    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
200-  ...
201-# machine service listening on 127.0.0.1:35057
202-# Subtest: a verifier report joins the original open Codex builder turn exactly once and stays out of chat
203-ok 16 - a verifier report joins the original open Codex builder turn exactly once and stays out of chat
204-  ---
205-  duration_ms: 3288.013628
206-  type: 'test'
207-  ...
208-# machine service listening on 127.0.0.1:45369
209-# Subtest: an id-less helper result nudges the open lead through a real tool reply without steering
210-ok 17 - an id-less helper result nudges the open lead through a real tool reply without steering
211-  ---
212-  duration_ms: 1842.520234
213-  type: 'test'
214-  ...
215-# machine service listening on 127.0.0.1:39927
216-# Subtest: a lost accepted report reply reconciles without a second provider write
217-ok 18 - a lost accepted report reply reconciles without a second provider write
218-  ---
219-  duration_ms: 3308.335214
220-  type: 'test'
221-  ...
222-# machine service listening on 127.0.0.1:44527
223-# Subtest: a never-sent report retries with the same id in the open turn after a real unrecorded receipt
```

`alone-app-project-lead-parity.test.js.log`

```text
91:not ok 15 - 15 (R2-6 & R2-7). real recovery press attribution: project-lead vs Collin vs no-op
92-  ---
93-  duration_ms: 56.872375
94-  type: 'test'
95-  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/test/app-project-lead-parity.test.js:1022:1'
96-  failureType: 'testCodeFailure'
97-  error: 'machine service does not support live restart; update it first'
98:  code: 'ERR_TEST_FAILURE'
99-  stack: |-
100:    appError (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/app/state.js:16:17)
101-    Object.checkMachineCompatibility (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/app/live-restart.js:307:11)
102-    async requestGatedRestart (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/app/succession.js:1110:18)
103-    async Object.pressRecovery (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/app/succession.js:1087:3)
104-  ...
105-# Subtest: 16. a route retry that arrives while a project-lead retry is being admitted joins it and dispatches once
106-ok 16 - 16. a route retry that arrives while a project-lead retry is being admitted joins it and dispatches once
107-  ---
108-  duration_ms: 17.838436
109-  type: 'test'
110-  ...
111-# Subtest: thread-overview 1. large Unicode fields stay under the byte cap as well-formed UTF-8 with every waiting ID
112-ok 17 - thread-overview 1. large Unicode fields stay under the byte cap as well-formed UTF-8 with every waiting ID
113-  ---
114-  duration_ms: 59.261307
115-  type: 'test'
116-  ...
117-# Subtest: thread-overview 2. many ended lead sessions and no cached chat return quickly without transcript reads
118-ok 18 - thread-overview 2. many ended lead sessions and no cached chat return quickly without transcript reads
119-  ---
120-  duration_ms: 26.481249
121-  type: 'test'
122-  ...
123-# Subtest: thread-overview 3. stalled history returns waiting IDs in time, and the thread page gzip compact read then supplies recent messages
124-ok 19 - thread-overview 3. stalled history returns waiting IDs in time, and the thread page gzip compact read then supplies recent messages
125-  ---
126-  duration_ms: 35.56129
127-  type: 'test'
128-  ...
129-# Subtest: thread-overview 4. a stale cached chat entry is not used and waiting IDs still return
130-ok 20 - thread-overview 4. a stale cached chat entry is not used and waiting IDs still return
```

`alone-char-hub-dispatch.test.js.log`

```text
19:not ok 3 - settings preserve provider plans, scout wording, review fallback and discovery
20-  ---
21-  duration_ms: 22.334657
22-  type: 'test'
23-  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/test/char-hub-dispatch.test.js:81:1'
24-  failureType: 'testCodeFailure'
25-  error: 'openrouter'
26-  code: 'ERR_ASSERTION'
27:  name: 'AssertionError'
28-  expected: true
29-  actual: false
30-  operator: '=='
31-  stack: |-
32-    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w77/viewer/test/char-hub-dispatch.test.js:87:12)
33-    Test.runInAsyncScope (node:async_hooks:214:14)
34-    Test.run (node:internal/test_runner/test:1047:25)
35-    Test.processPendingSubtests (node:internal/test_runner/test:744:18)
36-    Test.postRun (node:internal/test_runner/test:1173:19)
37-    Test.run (node:internal/test_runner/test:1101:12)
38-    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
39-  ...
40-# Subtest: model routes validate each provider, aliases, efforts and review choices
41-ok 4 - model routes validate each provider, aliases, efforts and review choices
42-  ---
43-  duration_ms: 1109.856586
44-  type: 'test'
45-  ...
46-# Subtest: aside fork chooses each supported parent and rejects unsupported providers
47-ok 5 - aside fork chooses each supported parent and rejects unsupported providers
48-  ---
49-  duration_ms: 1.195384
50-  type: 'test'
51-  ...
52-# Subtest: chat selects distinct report and transcript formats for every CLI
53-ok 6 - chat selects distinct report and transcript formats for every CLI
54-  ---
55-  duration_ms: 5.107718
56-  type: 'test'
57-  ...
```


## Choices

List each decision made that the brief did not settle:

- `connectors/*/native.js`: expose helper names and Claude's process-only environment as connector metadata so the existing name guard and ownership rule remain true.
- `connectors/codex/native.js`: discard each recorded helper turn immediately after sending its interrupt; no helper response is tracked, so unanswered or refused replies cannot affect the lead.
- `machine/test/native-providers.test.js`: combined Pi reviewer and assistant checks in one regression test and used exact argument-list assertions for the existing adapter fixtures.
- `viewer/test/app-native-special.test.js`: reused the existing scripted Claude program by deriving a fixture that logs the tool arguments and registers a project through an ordinary fixture thread; wait for the session record after its process starts.
- `machine/test/native-runner.test.js`: captured the actual Claude process environment and ran a command through the shell implementation using the launch's separate shell environment.
- `viewer/test/app-settings.test.js`: cover both lead and sub-lead Pi role layers in the existing scout-preference test.
