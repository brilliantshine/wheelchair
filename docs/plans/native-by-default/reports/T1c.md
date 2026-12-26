# T1c report

## Outcome

Partial. The recognised Codex picker is cancelled through the existing typing-lease-checked path; terminal transcript progress is exposed through `sessionList()`. The terminal `activity_at` and both native timestamps remain unimplemented. No inactivity timestamp is emitted, so these changes cannot by themselves authorize an automatic stop.

- `connectors/codex/machine.js`: exposes Escape only for a complete recognised picker.
- `machine/service.js`: invokes safe dismissal for an idle picker; publishes tracker progress for terminal rows.
- `machine/lib/activity.js`: records first transcript mtime (capped at observation time) and later size growth, and clears its transcript baseline on a failed pane or transcript read.
- `machine/test/idle-backstop.test.js`, `machine/test/codex-lead-recovery.test.js`: exercise the roster and picker.

## Remaining work

- `machine/lib/activity.js:11` resets the idle clock on our own input, while `machine/lib/activity.js:44` hashes the entire pane. No separate `activity_at` is produced at `machine/lib/activity.js:16`. The existing observer exposes focus and composer state but not the composer screen region; discarding the first redraw after input can also discard genuine output, while counting it can make repeated retries appear active. Asked the lead whether other connectors will provide that distinction. The 30-second freshness and reset-window rules for `activity_at` remain to be implemented with it.
- `machine/lib/native/runner.js:419` passes raw provider frames to adapters but does not distinguish streamed provider events from replies or submission echoes. No provider timestamp is returned by replay, stored, or published by `machine/lib/native/owners.js:128`. Consequently native `activity_at` and `progress_at` and restart recovery remain undone. Provider-specific classification needs a design that excludes our submissions without dropping stream events.
- `machine/service.js:3677` and `machine/service.js:3682` still skip compacting and submitting sessions, contrary to the request to sample every ready terminal session.

## Numbered tests

| Number | Test and file | Coverage |
|---|---|---|
| 17 | Not implemented | Terminal `activity_at` and own-input redraw separation missing. |
| 18 | `sessionList reports transcript progress but not spinner redraws`, `machine/test/idle-backstop.test.js` | Progress is cleared on read failure; activity freshness and restart window missing. |
| 19 | `sessionList reports transcript progress but not spinner redraws`, `machine/test/idle-backstop.test.js` | Transcript growth and spinner redraw through `sessionList()`. |
| 20 | Not implemented | Native provider timestamp missing. |
| 21 | `idle sampler safely dismisses a complete picker only without a typing lease`, `machine/test/idle-backstop.test.js`; `Codex model picker: every selected row and the wrapped forms are a recognised modal with no composer` and `Codex model picker: partial pictures block input but never offer a key`, `machine/test/codex-lead-recovery.test.js` | Complete, leased, partial, unknown and idle path. |

The prior test `through the service the picker spools idle-blocked model_picker, sends no key and no prompt hook` was replaced because the Spec requires safe cancellation for a stuck screen (`docs/plans/native-by-default/PLAN.md:115`, `:186`).

## Documentation facts for T5

- `docs/guide/threads.md:152` says every overlay other than the Antigravity survey stays held; a complete Codex picker can now be dismissed.
- `docs/guide/threads.md:132` and `docs/guide/agents-and-models.md:82` describe manual Back but omit automatic safe cancellation.
- `connectors/README.md:91` says the idle monitor reports the picker as a blocker; a successfully cancelled complete picker is no longer reported. `connectors/README.md:92` describes dismissal only as pre-settled, but the idle sampler now uses it too.

## Choices

- `machine/lib/activity.js`: kept a separate progress transcript baseline so a failed pane read clears progress without changing the existing idle-verdict clock.
- `machine/lib/activity.js`: a transcript replacement or truncation begins a new progress baseline using its mtime, capped at the sampling time.
- `machine/service.js`: return after a successful idle dismissal, avoiding publication of an already-dismissed blocker.
- `machine/service.js`: omit tracker evidence when a lightweight service receiver has no tracker; the existing Kimi fixture exercises this.
- `machine/test/idle-backstop.test.js`: combined failure, recovery, transcript growth and spinner assertions in one roster test.

## Validation

The failure-oriented runs below were performed before the corresponding implementation or fix. The selected machine suite failed in two files outside this task; each was rerun alone. The screen file passed alone. The Kimi file identified a roster receiver without a tracker; the roster fix was committed and the file then passed with the focused idle tests.

### Failure demonstration: picker recognition and idle dismissal

```text
exit 1
# Subtest: Codex model picker: every selected row and the wrapped forms are a recognised modal with no composer
not ok 1 - Codex model picker: every selected row and the wrapped forms are a recognised modal with no composer
  ---
  duration_ms: 2.311665
  type: 'test'
  location: '<worktree>/machine/test/codex-lead-recovery.test.js:591:1'
  failureType: 'testCodeFailure'
  error: 'codex.dismissOverlayKeys is not a function'
  code: 'ERR_TEST_FAILURE'
  name: 'TypeError'
  stack: |-
    TestContext.<anonymous> (<worktree>/machine/test/codex-lead-recovery.test.js:609:28)
    Test.runInAsyncScope (node:async_hooks:214:14)
    Test.run (node:internal/test_runner/test:1047:25)
    Test.start (node:internal/test_runner/test:944:17)
    startSubtestAfterBootstrap (node:internal/test_runner/harness:296:17)
  ...
# Subtest: Codex model picker: partial pictures block input but never offer a key
not ok 2 - Codex model picker: partial pictures block input but never offer a key
  ---
  duration_ms: 0.356023
  type: 'test'
  location: '<worktree>/machine/test/codex-lead-recovery.test.js:626:1'
  failureType: 'testCodeFailure'
  error: 'codex.dismissOverlayKeys is not a function'
  code: 'ERR_TEST_FAILURE'
  name: 'TypeError'
  stack: |-
    TestContext.<anonymous> (<worktree>/machine/test/codex-lead-recovery.test.js:642:24)
    Test.runInAsyncScope (node:async_hooks:214:14)
    Test.run (node:internal/test_runner/test:1047:25)
    Test.processPendingSubtests (node:internal/test_runner/test:744:18)
    Test.postRun (node:internal/test_runner/test:1173:19)
    Test.run (node:internal/test_runner/test:1101:12)
    async startSubtestAfterBootstrap (node:internal/test_runner/harness:296:3)
  ...
# Subtest: idle sampler safely dismisses a complete picker only without a typing lease
not ok 3 - idle sampler safely dismisses a complete picker only without a typing lease
  ---
  duration_ms: 19.488159
  type: 'test'
  location: '<worktree>/machine/test/idle-backstop.test.js:519:1'
  failureType: 'testCodeFailure'
  error: |-
    false:   Approaching rate limits
      Switch to gpt-6-luna for lower credit usage?
    
    
    › 1. Switch to gpt-6-luna                   Fast and affordable model for easier
                                                tasks.
      2. Keep current model
      3. Keep current model (never show again)  Hide future rate limit reminders
                                                about switching models
    
      enter select · esc back
    
    
    0 !== 1
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 1
  actual: 0
  operator: 'strictEqual'
  stack: |-
    <worktree>/machine/test/idle-backstop.test.js:527:14
    async withClock (<worktree>/machine/test/idle-backstop.test.js:27:16)
    async TestContext.<anonymous> (<worktree>/machine/test/idle-backstop.test.js:520:3)
    async Test.run (node:internal/test_runner/test:1054:7)
    async startSubtestAfterBootstrap (node:internal/test_runner/harness:296:3)
  ...
1..3
# tests 3
# suites 0
# pass 0
# fail 3
# cancelled 0
# skipped 0
# todo 0
# duration_ms 119.093145
```

### Failure demonstration: roster progress

```text
exit 1
TAP version 13
# Subtest: sessionList reports transcript progress but not spinner redraws
not ok 1 - sessionList reports transcript progress but not spinner redraws
  ---
  duration_ms: 18.699074
  type: 'test'
  location: '<worktree>/machine/test/idle-backstop.test.js:598:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:
    + actual - expected
    
    + undefined
    - 1000
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 1000
  operator: 'strictEqual'
  stack: |-
    <worktree>/machine/test/idle-backstop.test.js:607:12
    async withClock (<worktree>/machine/test/idle-backstop.test.js:27:16)
    async TestContext.<anonymous> (<worktree>/machine/test/idle-backstop.test.js:599:3)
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
# duration_ms 114.389397
```

### Failure demonstration: progress recovery

```text
exit 1
TAP version 13
# Subtest: sessionList reports transcript progress but not spinner redraws
not ok 1 - sessionList reports transcript progress but not spinner redraws
  ---
  duration_ms: 20.546168
  type: 'test'
  location: '<worktree>/machine/test/idle-backstop.test.js:598:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:
    + actual - expected
    
    + undefined
    - 60000
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 60000
  operator: 'strictEqual'
  stack: |-
    <worktree>/machine/test/idle-backstop.test.js:626:12
    async withClock (<worktree>/machine/test/idle-backstop.test.js:27:16)
    async TestContext.<anonymous> (<worktree>/machine/test/idle-backstop.test.js:599:3)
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
# duration_ms 120.593637
```

### node --test machine/test/idle-backstop.test.js machine/test/native-runner.test.js

```text
exit 0
  ---
  duration_ms: 215.324006
  type: 'test'
  ...
# Subtest: steer acceptance is returned once after journaling and never after settlement
ok 117 - steer acceptance is returned once after journaling and never after settlement
  ---
  duration_ms: 0.64743
  type: 'test'
  ...
# Subtest: reply-due follows disposition text, call start order, turn boundaries and the nudge limit
ok 118 - reply-due follows disposition text, call start order, turn boundaries and the nudge limit
  ---
  duration_ms: 4.122328
  type: 'test'
  ...
# Subtest: text-reporting adapter signals one reminder for an accepted steer and none for a late receipt
ok 119 - text-reporting adapter signals one reminder for an accepted steer and none for a late receipt
  ---
  duration_ms: 1.136968
  type: 'test'
  ...
# Subtest: reply-due bounds text by bytes and preserves structured tool results
ok 120 - reply-due bounds text by bytes and preserves structured tool results
  ---
  duration_ms: 0.805083
  type: 'test'
  ...
# Subtest: a condensed reply answers the steer before it and not a later one
ok 121 - a condensed reply answers the steer before it and not a later one
  ---
  duration_ms: 0.117225
  type: 'test'
  ...
# Subtest: parallel large dynamic tool replies queue across stdin backpressure instead of faulting the runner
ok 122 - parallel large dynamic tool replies queue across stdin backpressure instead of faulting the runner
  ---
  duration_ms: 182.067988
  type: 'test'
  ...
# Subtest: native lead retains document, shell and restart access across a branch rename
ok 123 - native lead retains document, shell and restart access across a branch rename
  ---
  duration_ms: 462.056238
  type: 'test'
  ...
# warning: could not open directory 'docs/plans/two/': No such file or directory
# Subtest: released plan permits a new round document
ok 124 - released plan permits a new round document
  ---
  duration_ms: 213.701787
  type: 'test'
  ...
# Subtest: thread document scope follows the lead, not helpers or fixed plans
ok 125 - thread document scope follows the lead, not helpers or fixed plans
  ---
  duration_ms: 1.571421
  type: 'test'
  ...
# Subtest: lead round tool posts its exact start request
ok 126 - lead round tool posts its exact start request
  ---
  duration_ms: 1.169991
  type: 'test'
  ...
# Subtest: lead document instructions describe the round slug lifetime
ok 127 - lead document instructions describe the round slug lifetime
  ---
  duration_ms: 0.202548
  type: 'test'
  ...
1..127
# tests 127
# suites 0
# pass 127
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 13913.027669
```

### node --test machine/test/codex-lead-recovery.test.js

```text
exit 0
ok 3 - submissionBoundary and correlation handle new turn, delayed hook, steering, unbound startup, and turn_aborted
  ---
  duration_ms: 5.814575
  type: 'test'
  ...
# Subtest: usageFrom, onTurnEnded, and parseUsage classify ordinary, reserve, and bucketless readings
ok 4 - usageFrom, onTurnEnded, and parseUsage classify ordinary, reserve, and bucketless readings
  ---
  duration_ms: 2.010868
  type: 'test'
  ...
# Subtest: command passes explicit model and effort on resume
ok 5 - command passes explicit model and effort on resume
  ---
  duration_ms: 0.813661
  type: 'test'
  ...
# Subtest: onTurnEnded ignores pre-baseline source quota on replacement pane while keeping sourceView and later destination quota
ok 6 - onTurnEnded ignores pre-baseline source quota on replacement pane while keeping sourceView and later destination quota
  ---
  duration_ms: 1.830141
  type: 'test'
  ...
# Subtest: Codex leadInputComposer distinguishes empty, verified draft, pasteIndicator, clipped, and overlay panes
ok 7 - Codex leadInputComposer distinguishes empty, verified draft, pasteIndicator, clipped, and overlay panes
  ---
  duration_ms: 2.227854
  type: 'test'
  ...
# Subtest: Codex leadInputBoundary, leadInputEvidence, leadInputTurn, and leadInputCompletion handle acceptance, same-turn Send now, abort, and negatives
ok 8 - Codex leadInputBoundary, leadInputEvidence, leadInputTurn, and leadInputCompletion handle acceptance, same-turn Send now, abort, and negatives
  ---
  duration_ms: 5.680508
  type: 'test'
  ...
# Subtest: Codex observeTerminalState provides positive permission evidence and refuses unknown/ambiguous/modal/refocused panes
ok 9 - Codex observeTerminalState provides positive permission evidence and refuses unknown/ambiguous/modal/refocused panes
  ---
  duration_ms: 3.018902
  type: 'test'
  ...
# Subtest: Codex leadInputEvidence rejects unbound explicit UserMessage rows, thread/file mismatches, and later unrelated duplicates
ok 10 - Codex leadInputEvidence rejects unbound explicit UserMessage rows, thread/file mismatches, and later unrelated duplicates
  ---
  duration_ms: 2.014234
  type: 'test'
  ...
# Subtest: idle initialize binds first Codex role turn to an unbound receipt
ok 11 - idle initialize binds first Codex role turn to an unbound receipt
  ---
  duration_ms: 1.277151
  type: 'test'
  ...
# Subtest: Codex model picker: every selected row and the wrapped forms are a recognised modal with no composer
ok 12 - Codex model picker: every selected row and the wrapped forms are a recognised modal with no composer
  ---
  duration_ms: 1.674312
  type: 'test'
  ...
# Subtest: Codex model picker: partial pictures block input but never offer a key
ok 13 - Codex model picker: partial pictures block input but never offer a key
  ---
  duration_ms: 0.652051
  type: 'test'
  ...
# Subtest: Codex model picker: scrollback mentions, a live composer and long pastes are not the picker
ok 14 - Codex model picker: scrollback mentions, a live composer and long pastes are not the picker
  ---
  duration_ms: 0.744829
  type: 'test'
  ...
1..14
# tests 14
# suites 0
# pass 14
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 97.122031
```

### node test-support/pick-tests.js --base 0dd86af34d6c23d24e96e7f2ad3a7ba91a20254b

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

### Selected machine suite (supervised cached-run)

```text
exit 1
  FAIL machine/test/screen.test.js (exit 1, 66.2s) [14/120]
  FAIL machine/test/kimi-turns.test.js (exit 1, 1.7s) [79/120]
  ---
  duration_ms: 4.546121
  type: 'test'
  ...
# Subtest: Kimi observeTerminalState provides positive permission evidence and refuses unknown/ambiguous/modal/refocused panes
ok 27 - Kimi observeTerminalState provides positive permission evidence and refuses unknown/ambiguous/modal/refocused panes
  ---
  duration_ms: 3.147635
  type: 'test'
  ...
# machine: simulated crash before poller return
# Subtest: Kimi turnPoller prepares stable source_id with connectorCursor, survives crash/replay, and discovers stopped session completions by exact name
ok 28 - Kimi turnPoller prepares stable source_id with connectorCursor, survives crash/replay, and discovers stopped session completions by exact name
  ---
  duration_ms: 13.987965
  type: 'test'
  ...
# Subtest: idle initialize binds the first Kimi role prompt and its session marker
ok 29 - idle initialize binds the first Kimi role prompt and its session marker
  ---
  duration_ms: 5.453058
  type: 'test'
  ...
# Subtest: native Kimi binds only its ACP session and never runs the legacy turn poller
ok 30 - native Kimi binds only its ACP session and never runs the legacy turn poller
  ---
  duration_ms: 3.424294
  type: 'test'
  ...
1..30
# tests 30
# suites 0
# pass 29
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 1618.285199
  PASS machine/test/win-tool-ready.test.js (1.9s) [80/120]
  PASS machine/test/comparison-fallback.test.js (1.6s) [81/120]
  PASS machine/test/report-logs.test.js (1.4s) [82/120]
  PASS machine/test/project-mcp-agy.test.js (1.2s) [83/120]
  PASS machine/test/codex-missed-turn-end.test.js (1.4s) [84/120]
  PASS machine/test/screen-tools-warning.test.js (1.2s) [85/120]
  PASS machine/test/agy-launch-service.test.js (1.5s) [86/120]
  PASS machine/test/win-env.test.js (0.5s) [87/120]
  PASS machine/test/project-keys.test.js (1.0s) [88/120]
  PASS machine/test/internal-agents.test.js (0.6s) [89/120]
  PASS machine/test/folder-tools-codex-sandbox.test.js (0.6s) [90/120]
  PASS machine/test/accounts.test.js (0.8s) [91/120]
  PASS machine/test/pi-login.test.js (0.8s) [92/120]
  PASS machine/test/package.test.js (0.6s) [93/120]
  PASS machine/test/code-submit.test.js (0.4s) [94/120]
  PASS machine/test/comparison-worker-cleanup.test.js (0.5s) [95/120]
  PASS machine/test/lead-terminal.test.js (0.6s) [96/120]
  PASS machine/test/pi.test.js (0.6s) [97/120]
  PASS machine/test/folder-tools.test.js (0.2s) [98/120]
  PASS machine/test/connectors-contract.test.js (0.2s) [99/120]
  PASS machine/test/agy-split-parser.test.js (0.1s) [100/120]
  PASS machine/test/project-mcp-codex.test.js (0.2s) [101/120]
  PASS machine/test/adapters-loaded.test.js (0.2s) [102/120]
  PASS machine/test/switch.test.js (0.2s) [103/120]
  PASS machine/test/board-relay.test.js (0.4s) [104/120]
  PASS machine/test/pane-target.test.js (0.5s) [105/120]
  PASS machine/test/internal-agent-sources.test.js (0.1s) [106/120]
  PASS machine/test/codex-steps.test.js (0.2s) [107/120]
  PASS machine/test/win-tool-sweep.test.js (0.2s) [108/120]
  PASS machine/test/win-tool-wrap.test.js (0.2s) [109/120]
  PASS machine/test/upload-scope.test.js (0.2s) [110/120]
  PASS machine/test/win-health.test.js (0.2s) [111/120]
  PASS machine/test/replace-entries.test.js (0.2s) [112/120]
  PASS machine/test/unity-prep.test.js (0.1s) [113/120]
  PASS machine/test/connector-s4-observe.test.js (0.2s) [114/120]
  PASS machine/test/runtime-stability.test.js (0.2s) [115/120]
  PASS machine/test/shared-keys.test.js (0.2s) [116/120]
  PASS machine/test/pi-spend.test.js (0.3s) [117/120]
  PASS machine/test/codex-lead-recovery.test.js (0.2s) [118/120]
  PASS machine/test/win-godot.test.js (0.2s) [119/120]
  PASS machine/test/godot-guard.test.js (1.6s) [120/120]
[cache] machine: 118 passed, 2 failed, 20 cached
```

### node --test machine/test/screen.test.js

```text
exit 0
  ...
# Subtest: removed failure log falls back and archive does not recreate directory
ok 38 - removed failure log falls back and archive does not recreate directory
  ---
  duration_ms: 520.199033
  type: 'test'
  ...
# Subtest: unreadable failure log uses launcher fallback reason
ok 39 - unreadable failure log uses launcher fallback reason
  ---
  duration_ms: 374.764491
  type: 'test'
  ...
# Subtest: optional window manager detection requires both tools
ok 40 - optional window manager detection requires both tools
  ---
  duration_ms: 27.203364
  type: 'test'
  ...
# Subtest: openbox starts with isolated click-only config and drives windows
ok 41 - openbox starts with isolated click-only config and drives windows
  ---
  duration_ms: 783.729624
  type: 'test'
  ...
# machine: screen openbox did not become ready
# Subtest: openbox falls back when config path is missing
ok 42 - openbox falls back when config path is missing
  ---
  duration_ms: 486.831242
  type: 'test'
  ...
# machine: screen openbox did not become ready
# Subtest: openbox falls back when config path is wrong
ok 43 - openbox falls back when config path is wrong
  ---
  duration_ms: 466.992958
  type: 'test'
  ...
# machine: screen openbox did not become ready
# Subtest: exited openbox leaves screen running
ok 44 - exited openbox leaves screen running
  ---
  duration_ms: 445.498281
  type: 'test'
  ...
# machine: screen openbox did not become ready
# Subtest: stopping session during openbox readiness fences the save
ok 45 - stopping session during openbox readiness fences the save
  ---
  duration_ms: 1841.56752
  type: 'test'
  ...
# Subtest: disabled openbox preserves root listing and direct focus
ok 46 - disabled openbox preserves root listing and direct focus
  ---
  duration_ms: 637.324502
  type: 'test'
  ...
# Subtest: openbox not on PATH keeps today's window handling
ok 47 - openbox not on PATH keeps today's window handling # SKIP openbox installed on host
  ---
  duration_ms: 29.046856
  type: 'test'
  ...
# Subtest: screen launch wraps only sandboxed Codex for every CLI
ok 48 - screen launch wraps only sandboxed Codex for every CLI
  ---
  duration_ms: 969.429169
  type: 'test'
  ...
1..48
# tests 48
# suites 0
# pass 47
# fail 0
# cancelled 0
# skipped 1
# todo 0
# duration_ms 47987.61687
```

### node --test machine/test/kimi-turns.test.js (before roster fix)

```text
exit 1
not ok 5 - incompatible marker and missing binding stop with a reason
  ---
  duration_ms: 3.776144
  type: 'test'
  location: '<worktree>/machine/test/kimi-turns.test.js:62:1'
  failureType: 'testCodeFailure'
  error: "Cannot read properties of undefined (reading 'evidence')"
  code: 'ERR_TEST_FAILURE'
  name: 'TypeError'
  stack: |-
    <worktree>/machine/service.js:7551:92
    Array.map (<anonymous>)
    MachineService.sessionList (<worktree>/machine/service.js:7548:71)
    TestContext.<anonymous> (<worktree>/machine/test/kimi-turns.test.js:68:239)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# Subtest: protocol versions must be well formed and respect the full minimum
...
  ...
# Subtest: sign-in refuses when no Kimi binary is installed
ok 20 - sign-in refuses when no Kimi binary is installed
  ---
  duration_ms: 3.295073
  type: 'test'
  ...
# Subtest: duplicate turn ends in one read hand off once
ok 21 - duplicate turn ends in one read hand off once
  ---
  duration_ms: 3.8213
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-7fee8e91275b.slice
# machine service listening on 127.0.0.1:35259
# Subtest: HTTP start retry and listing keep Kimi binding state private
ok 22 - HTTP start retry and listing keep Kimi binding state private
  ---
  duration_ms: 52.503068
  type: 'test'
  ...
# machine: screen teardown failed: wcscreen-b5c904e0fc22-archive.slice
# Subtest: fatal verifier stop and archive remove created worktrees, while worker stop keeps its checkout
ok 23 - fatal verifier stop and archive remove created worktrees, while worker stop keeps its checkout
  ---
  duration_ms: 92.592914
  type: 'test'
  ...
# Subtest: unchanged Kimi copy does not read source content or persist
ok 24 - unchanged Kimi copy does not read source content or persist
  ---
  duration_ms: 3.061806
  type: 'test'
  ...
# Subtest: Kimi leadInputComposer, leadInputBoundary, leadInputEvidence, leadInputTurn, and leadInputCompletion distinguish verified evidence from uncertain signals
ok 25 - Kimi leadInputComposer, leadInputBoundary, leadInputEvidence, leadInputTurn, and leadInputCompletion distinguish verified evidence from uncertain signals
  ---
  duration_ms: 5.53312
  type: 'test'
  ...
# Subtest: Kimi stop before binding and ordered polled completion
ok 26 - Kimi stop before binding and ordered polled completion
  ---
  duration_ms: 1.556783
  type: 'test'
  ...
# Subtest: Kimi observeTerminalState provides positive permission evidence and refuses unknown/ambiguous/modal/refocused panes
ok 27 - Kimi observeTerminalState provides positive permission evidence and refuses unknown/ambiguous/modal/refocused panes
  ---
  duration_ms: 1.728371
  type: 'test'
  ...
# machine: simulated crash before poller return
# Subtest: Kimi turnPoller prepares stable source_id with connectorCursor, survives crash/replay, and discovers stopped session completions by exact name
ok 28 - Kimi turnPoller prepares stable source_id with connectorCursor, survives crash/replay, and discovers stopped session completions by exact name
  ---
  duration_ms: 2.606383
  type: 'test'
  ...
# Subtest: idle initialize binds the first Kimi role prompt and its session marker
ok 29 - idle initialize binds the first Kimi role prompt and its session marker
  ---
  duration_ms: 1.533508
  type: 'test'
  ...
# Subtest: native Kimi binds only its ACP session and never runs the legacy turn poller
ok 30 - native Kimi binds only its ACP session and never runs the legacy turn poller
  ---
  duration_ms: 1.31542
  type: 'test'
  ...
1..30
# tests 30
# suites 0
# pass 29
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 907.495177
```

### node --test machine/test/kimi-turns.test.js machine/test/idle-backstop.test.js (after roster fix)

```text
exit 0
  ...
# Subtest: sign-in refuses when no Kimi binary is installed
ok 45 - sign-in refuses when no Kimi binary is installed
  ---
  duration_ms: 3.985395
  type: 'test'
  ...
# Subtest: duplicate turn ends in one read hand off once
ok 46 - duplicate turn ends in one read hand off once
  ---
  duration_ms: 3.887037
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-2b406854b64f.slice
# machine service listening on 127.0.0.1:44963
# Subtest: HTTP start retry and listing keep Kimi binding state private
ok 47 - HTTP start retry and listing keep Kimi binding state private
  ---
  duration_ms: 52.499855
  type: 'test'
  ...
# machine: screen teardown failed: wcscreen-17b03df39388-archive.slice
# Subtest: fatal verifier stop and archive remove created worktrees, while worker stop keeps its checkout
ok 48 - fatal verifier stop and archive remove created worktrees, while worker stop keeps its checkout
  ---
  duration_ms: 97.752765
  type: 'test'
  ...
# Subtest: unchanged Kimi copy does not read source content or persist
ok 49 - unchanged Kimi copy does not read source content or persist
  ---
  duration_ms: 2.237427
  type: 'test'
  ...
# Subtest: Kimi leadInputComposer, leadInputBoundary, leadInputEvidence, leadInputTurn, and leadInputCompletion distinguish verified evidence from uncertain signals
ok 50 - Kimi leadInputComposer, leadInputBoundary, leadInputEvidence, leadInputTurn, and leadInputCompletion distinguish verified evidence from uncertain signals
  ---
  duration_ms: 4.261434
  type: 'test'
  ...
# Subtest: Kimi stop before binding and ordered polled completion
ok 51 - Kimi stop before binding and ordered polled completion
  ---
  duration_ms: 1.351449
  type: 'test'
  ...
# Subtest: Kimi observeTerminalState provides positive permission evidence and refuses unknown/ambiguous/modal/refocused panes
ok 52 - Kimi observeTerminalState provides positive permission evidence and refuses unknown/ambiguous/modal/refocused panes
  ---
  duration_ms: 1.367079
  type: 'test'
  ...
# machine: simulated crash before poller return
# Subtest: Kimi turnPoller prepares stable source_id with connectorCursor, survives crash/replay, and discovers stopped session completions by exact name
ok 53 - Kimi turnPoller prepares stable source_id with connectorCursor, survives crash/replay, and discovers stopped session completions by exact name
  ---
  duration_ms: 5.117375
  type: 'test'
  ...
# Subtest: idle initialize binds the first Kimi role prompt and its session marker
ok 54 - idle initialize binds the first Kimi role prompt and its session marker
  ---
  duration_ms: 1.55024
  type: 'test'
  ...
# Subtest: native Kimi binds only its ACP session and never runs the legacy turn poller
ok 55 - native Kimi binds only its ACP session and never runs the legacy turn poller
  ---
  duration_ms: 1.36735
  type: 'test'
  ...
1..55
# tests 55
# suites 0
# pass 55
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 894.543903
```
