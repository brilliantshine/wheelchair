# T1c activity evidence

The machine roster now reports activity and progress for terminal and native agents. A terminal needs a successful observation within 30 seconds to publish activity. A native runner needs a contact less than 3 seconds old and a safe-integer provider timestamp to publish either field.

## Changes

- `machine/lib/activity.js:27` publishes terminal evidence for the exact session object and pane generation. The tracker attributes machine redraws separately from screen changes, active runs and transcript growth. Its idle-verdict clock still resets when a key or paste reaches the pane.
- `machine/lib/terminal-typing.js:193`, added in the follow-up, marks browser Typing batch writes as human input. The physical-pane lookup at line 58 remains a read.
- `machine/service.js:1622` attributes raw and enrolled terminal keys to the person using them. At `machine/service.js:3617` the readiness tick reads evidence ahead of lock-taking work, including during submission and compaction. Idle verdicts use the same sample under the session and hook locks and recheck the live pane before taking effect.
- `machine/lib/native/runner.js:422` records provider-frame arrival time in runner memory. The predicates at `connectors/codex/native.js:67`, `connectors/claude/native.js:28`, `connectors/pi/native.js:23` and `connectors/native-acp.js:65` exclude client acknowledgements and input echoes. `machine/lib/native/owners.js:137` publishes the fields after authenticated inspect or replay from the matching runner.
- `connectors/codex/machine.js:687` and `machine/service.js:3731` retain safe cancellation of the recognized model picker. The restored progress test verifies transcript mtime, growth and failure independently of spinner redraws.

## Cause

The terminal tracker used its idle-verdict clock for observations and had no independent way to attribute repainting after machine input. The monitor waited on lock-taking readiness work before sampling and skipped submitting and compacting sessions. The detached native runner did not record raw frame arrival times. Those three sources now produce evidence at their own boundaries.

## Enrolled terminal controller audit

The callback at `machine/service.js:691` marks writes as human input. The only write using that callback is the scoped key handler’s `sendKey` at `machine/lib/lead-terminal.js:973`. The other tmux call in that controller is a client-activity read at line 1183. The relay hands off persisted events via `emitEvent` at line 637. Lead-input’s buffered delivery calls the service’s tmux boundary directly for paste and Enter at `machine/lib/lead-input.js:1318` and `machine/lib/lead-input.js:1519`. Neither automatic path uses the human marker.

## Commits

| Step | Commit |
|---|---|
| Earlier picker dismissal and terminal progress | `8d19a94f8` |
| A. Terminal activity evidence | `378eabf24` |
| B. Lock-independent observation | `55728d377` |
| C. Native provider time | `4703109f8` |
| Read-only discovery and idle observer compatibility | `adfd31649` |
| Browser Typing attribution | `648f8bc0d` |

## Numbered tests

| Number | Test | File |
|---|---|---|
| 1 | terminal roster records activity at first sight and on screen, run and transcript activity | `machine/test/idle-backstop.test.js:647` |
| 2 | Enter redraws every five seconds preserve activity evidence without agent output | `machine/test/idle-backstop.test.js:670` |
| 3 | Enter redraws every five seconds preserve activity evidence with agent output | `machine/test/idle-backstop.test.js:670` |
| 4 | a person pressing a raw key moves terminal roster activity without a redraw. a browser Typing batch moves roster activity while machine paste and Enter redraws do not. | `machine/test/idle-backstop.test.js:694`, `machine/test/idle-backstop.test.js:806` |
| 5 | failed pane and known transcript reads remove activity and restart the terminal window | `machine/test/idle-backstop.test.js:702` |
| 6 | terminal activity expires after 30 seconds and service restart opens a fresh window | `machine/test/idle-backstop.test.js:726` |
| 7 | monitor keeps terminal evidence fresh during a locked submission and compaction | `machine/test/idle-backstop.test.js:740` |
| 8 | a key reaching the pane resets activity; a failed key does not | `machine/test/idle-backstop.test.js:178` |
| 9 | native roster counts provider frames but excludes submission acknowledgements and echoes, for all five native CLIs | `machine/test/native-runner.test.js:4069` |
| 10 | native roster counts provider frames but excludes submission acknowledgements and echoes, for all five native CLIs | `machine/test/native-runner.test.js:4069` |
| 11 | native roster counts provider frames but excludes submission acknowledgements and echoes, including reconnect through a replacement service | `machine/test/native-runner.test.js:4069` |
| 12 | a fresh legacy runner without a provider clock publishes neither timestamp. The provider-frame test also checks the 3-second expiry. | `machine/test/native-runner.test.js:4137`, `machine/test/native-runner.test.js:4069` |
| 13 | idle sampler safely dismisses a complete picker only without a typing lease. sessionList reports transcript progress but not spinner redraws. Codex model picker: every selected row and the wrapped forms are a recognised modal with no composer. Codex model picker: partial pictures block input but never offer a key. | `machine/test/idle-backstop.test.js:519`, `machine/test/idle-backstop.test.js:598`, `machine/test/codex-lead-recovery.test.js:591`, `machine/test/codex-lead-recovery.test.js:626` |

The restored change replaces the prior test `through the service the picker spools idle-blocked model_picker, sends no key and no prompt hook` because the Spec requires safe cancellation of a recognized picker at `docs/plans/native-by-default/PLAN.md:254`.

## Choices

- `machine/test/idle-backstop.test.js` exercises lease acquisition, batch typing and lease release over the machine HTTP route on loopback. It uses the same fake tmux and injected clock for the later machine paste and Enter.

- `machine/lib/activity.js` passes a snapshot to transcript discovery. The Kimi adapter can otherwise bind the live session as a side effect of finding the transcript.
- `machine/service.js` notifies the existing idle observer on every successful write, including on receivers that do not supply the roster tracker.

- `machine/lib/activity.js` uses a 200 ms redraw settle time. A one-shot capture after the write rebases the screen even when every periodic sample coincides with an Enter retry. An intervening write invalidates that capture.
- `machine/lib/activity.js` normalizes digits before hashing and shares transcript metadata with idle evaluation. It checks read access for roster evidence while keeping the existing metadata-based idle check.
- `machine/lib/activity.js` retains the restored first mtime rule for a transcript that appears, is replaced or is truncated. It keeps a separate transcript baseline for roster progress and clears it when sampling fails.
- `machine/service.js` uses the existing readiness interval for both lock-independent observations and a single lock-taking readiness pass. It keeps the second pane read at the action boundary when about to issue an idle verdict or cancel a picker.
- `machine/service.js` skips an idle verdict for a picker that was safely dismissed and allows lightweight roster fixtures with no tracker to omit terminal evidence.
- `machine/lib/native/runner.js` lets the integration fixture inject a clock into the detached process through the fork dependency. The tests use local scripted frames. The detached runner keeps its provider time through a machine-service restart, as specified in this brief.
- `machine/lib/native/owners.js` preserves a legacy runner's known replay job when its inspect reply omits the job field.
- `machine/test/idle-backstop.test.js` sends repeated Enter through the real service tmux boundary over a fake executable. The test schedules redraw and output separately and verifies both through the roster.
- `machine/test/native-runner.test.js` uses one runner fixture for all five CLIs. It checks that unjournaled usage or reasoning frames move the timestamps, and that Claude tool results inside a user envelope count as provider activity.

## Documentation handoff for T5

- `machine/API.md:18` omits both roster timestamp fields, their freshness and missing-field rules, and their native source.
- `docs/guide/threads.md:130` describes the stuck-screen card as the outcome for every blocked screen. A recognized Codex picker that the machine safely dismisses does not emit that blocker. `docs/guide/threads.md:132` and `docs/guide/agents-and-models.md:82` describe only the manual Back path.
- `docs/guide/threads.md:152` says every overlay except the Antigravity survey stays held. A complete Codex picker can be dismissed automatically.
- `docs/guide/threads.md:140` cites pre-change activity and service lines. The existing explanation at line 128 remains true for the idle verdict. The roster clock has separate input and freshness rules.
- `viewer/app/API.md:324` says the idle verdict produces the picker Back card. The sampler first tries safe cancellation.
- `connectors/README.md:28` omits the native adapter's provider-event predicate. Lines 91–92 describe the picker as an idle blocker and overlay dismissal only as a pre-submit check. The idle sampler can now dismiss a complete picker.
- `docs/plans/native-by-default/PLAN.md:202` mentions journal persistence for native evidence. The worker brief supersedes the storage detail and specifies runner memory.

## Validation

The final required command passed 155 tests. The initial picker-selected machine run passed 99 files, reused 38, and reported three failing files. The tmux observer fix passed the previously failing lead-terminal test. The service file passed standalone. The plain screen rerun failed, the starting revision passed, and the supervised standalone retry passed. Both selected Kimi files passed in the machine run.

The supplemental test `terminal activity reads the Kimi transcript without binding the live session` failed on the original lock-free lookup and passed after the snapshot change. The isolated tmux test `real isolated tmux preserves literal bytes and keeps a split batch on its original pane` caught the idle-observer compatibility gap and passed after the fix.


### Restored revision

`node --test machine/test/idle-backstop.test.js machine/test/native-runner.test.js machine/test/codex-lead-recovery.test.js`

```text
exit 0
  ---
  duration_ms: 214.618271
  type: 'test'
  ...
# Subtest: steer acceptance is returned once after journaling and never after settlement
ok 131 - steer acceptance is returned once after journaling and never after settlement
  ---
  duration_ms: 0.749216
  type: 'test'
  ...
# Subtest: reply-due follows disposition text, call start order, turn boundaries and the nudge limit
ok 132 - reply-due follows disposition text, call start order, turn boundaries and the nudge limit
  ---
  duration_ms: 5.403046
  type: 'test'
  ...
# Subtest: text-reporting adapter signals one reminder for an accepted steer and none for a late receipt
ok 133 - text-reporting adapter signals one reminder for an accepted steer and none for a late receipt
  ---
  duration_ms: 1.364255
  type: 'test'
  ...
# Subtest: reply-due bounds text by bytes and preserves structured tool results
ok 134 - reply-due bounds text by bytes and preserves structured tool results
  ---
  duration_ms: 0.860029
  type: 'test'
  ...
# Subtest: a condensed reply answers the steer before it and not a later one
ok 135 - a condensed reply answers the steer before it and not a later one
  ---
  duration_ms: 0.129327
  type: 'test'
  ...
# Subtest: parallel large dynamic tool replies queue across stdin backpressure instead of faulting the runner
ok 136 - parallel large dynamic tool replies queue across stdin backpressure instead of faulting the runner
  ---
  duration_ms: 221.221448
  type: 'test'
  ...
# Subtest: native lead retains document, shell and restart access across a branch rename
ok 137 - native lead retains document, shell and restart access across a branch rename
  ---
  duration_ms: 594.344881
  type: 'test'
  ...
# warning: could not open directory 'docs/plans/two/': No such file or directory
# Subtest: released plan permits a new round document
ok 138 - released plan permits a new round document
  ---
  duration_ms: 302.721661
  type: 'test'
  ...
# Subtest: thread document scope follows the lead, not helpers or fixed plans
ok 139 - thread document scope follows the lead, not helpers or fixed plans
  ---
  duration_ms: 1.702804
  type: 'test'
  ...
# Subtest: lead round tool posts its exact start request
ok 140 - lead round tool posts its exact start request
  ---
  duration_ms: 1.344327
  type: 'test'
  ...
# Subtest: lead document instructions describe the round slug lifetime
ok 141 - lead document instructions describe the round slug lifetime
  ---
  duration_ms: 0.265258
  type: 'test'
  ...
1..141
# tests 141
# suites 0
# pass 141
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 15649.2441
```

### A. Terminal activity

`node --test machine/test/idle-backstop.test.js`

```text
exit 0
ok 20 - tracker repeats every five minutes and an input restarts the window
  ---
  duration_ms: 0.388254
  type: 'test'
  ...
# Subtest: Codex model picker blocks idle with the model_picker reason, full, partial or on any selected row
ok 21 - Codex model picker blocks idle with the model_picker reason, full, partial or on any selected row
  ---
  duration_ms: 2.491596
  type: 'test'
  ...
# Subtest: idle sampler safely dismisses a complete picker only without a typing lease
ok 22 - idle sampler safely dismisses a complete picker only without a typing lease
  ---
  duration_ms: 24.850785
  type: 'test'
  ...
# Subtest: Codex lead with turn_active false transitions from blocked prompt to ready screen and emits idle after quiet window
ok 23 - Codex lead with turn_active false transitions from blocked prompt to ready screen and emits idle after quiet window
  ---
  duration_ms: 13.128917
  type: 'test'
  ...
# Subtest: a confirmed missing worker stops producing idle events without silencing its live peer
ok 24 - a confirmed missing worker stops producing idle events without silencing its live peer
  ---
  duration_ms: 8.688935
  type: 'test'
  ...
# Subtest: sessionList reports transcript progress but not spinner redraws
ok 25 - sessionList reports transcript progress but not spinner redraws
  ---
  duration_ms: 9.78205
  type: 'test'
  ...
# Subtest: terminal roster records activity at first sight and on screen, run and transcript activity
ok 26 - terminal roster records activity at first sight and on screen, run and transcript activity
  ---
  duration_ms: 9.100655
  type: 'test'
  ...
# Subtest: Enter redraws every five seconds preserve activity evidence without agent output
ok 27 - Enter redraws every five seconds preserve activity evidence without agent output
  ---
  duration_ms: 47.957629
  type: 'test'
  ...
# Subtest: Enter redraws every five seconds preserve activity evidence with agent output
ok 28 - Enter redraws every five seconds preserve activity evidence with agent output
  ---
  duration_ms: 49.64287
  type: 'test'
  ...
# Subtest: a person pressing a raw key moves terminal roster activity without a redraw
ok 29 - a person pressing a raw key moves terminal roster activity without a redraw
  ---
  duration_ms: 14.168991
  type: 'test'
  ...
# Subtest: failed pane and known transcript reads remove activity and restart the terminal window
ok 30 - failed pane and known transcript reads remove activity and restart the terminal window
  ---
  duration_ms: 7.120669
  type: 'test'
  ...
# Subtest: terminal activity expires after 30 seconds and service restart opens a fresh window
ok 31 - terminal activity expires after 30 seconds and service restart opens a fresh window
  ---
  duration_ms: 11.018542
  type: 'test'
  ...
1..31
# tests 31
# suites 0
# pass 31
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 626.777541
```

### B. Independent sampling

`node --test machine/test/idle-backstop.test.js`

```text
exit 0
ok 21 - Codex model picker blocks idle with the model_picker reason, full, partial or on any selected row
  ---
  duration_ms: 12.936339
  type: 'test'
  ...
# Subtest: idle sampler safely dismisses a complete picker only without a typing lease
ok 22 - idle sampler safely dismisses a complete picker only without a typing lease
  ---
  duration_ms: 103.795349
  type: 'test'
  ...
# Subtest: Codex lead with turn_active false transitions from blocked prompt to ready screen and emits idle after quiet window
ok 23 - Codex lead with turn_active false transitions from blocked prompt to ready screen and emits idle after quiet window
  ---
  duration_ms: 31.178971
  type: 'test'
  ...
# Subtest: a confirmed missing worker stops producing idle events without silencing its live peer
ok 24 - a confirmed missing worker stops producing idle events without silencing its live peer
  ---
  duration_ms: 22.856045
  type: 'test'
  ...
# Subtest: sessionList reports transcript progress but not spinner redraws
ok 25 - sessionList reports transcript progress but not spinner redraws
  ---
  duration_ms: 27.350061
  type: 'test'
  ...
# Subtest: terminal roster records activity at first sight and on screen, run and transcript activity
ok 26 - terminal roster records activity at first sight and on screen, run and transcript activity
  ---
  duration_ms: 19.293406
  type: 'test'
  ...
# Subtest: Enter redraws every five seconds preserve activity evidence without agent output
ok 27 - Enter redraws every five seconds preserve activity evidence without agent output
  ---
  duration_ms: 99.443687
  type: 'test'
  ...
# Subtest: Enter redraws every five seconds preserve activity evidence with agent output
ok 28 - Enter redraws every five seconds preserve activity evidence with agent output
  ---
  duration_ms: 109.444499
  type: 'test'
  ...
# Subtest: a person pressing a raw key moves terminal roster activity without a redraw
ok 29 - a person pressing a raw key moves terminal roster activity without a redraw
  ---
  duration_ms: 30.625861
  type: 'test'
  ...
# Subtest: failed pane and known transcript reads remove activity and restart the terminal window
ok 30 - failed pane and known transcript reads remove activity and restart the terminal window
  ---
  duration_ms: 12.638429
  type: 'test'
  ...
# Subtest: terminal activity expires after 30 seconds and service restart opens a fresh window
ok 31 - terminal activity expires after 30 seconds and service restart opens a fresh window
  ---
  duration_ms: 20.57856
  type: 'test'
  ...
# Subtest: monitor keeps terminal evidence fresh during a locked submission and compaction
ok 32 - monitor keeps terminal evidence fresh during a locked submission and compaction
  ---
  duration_ms: 11.995626
  type: 'test'
  ...
1..32
# tests 32
# suites 0
# pass 32
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 1489.05593
```

### C. Native provider time and restored tests

`node --test machine/test/idle-backstop.test.js machine/test/native-runner.test.js machine/test/codex-lead-recovery.test.js`

```text
exit 0
  ---
  duration_ms: 226.661672
  type: 'test'
  ...
# Subtest: native lead retains document, shell and restart access across a branch rename
ok 144 - native lead retains document, shell and restart access across a branch rename
  ---
  duration_ms: 510.296734
  type: 'test'
  ...
# warning: could not open directory 'docs/plans/two/': No such file or directory
# Subtest: released plan permits a new round document
ok 145 - released plan permits a new round document
  ---
  duration_ms: 231.812618
  type: 'test'
  ...
# Subtest: thread document scope follows the lead, not helpers or fixed plans
ok 146 - thread document scope follows the lead, not helpers or fixed plans
  ---
  duration_ms: 2.291393
  type: 'test'
  ...
# Subtest: lead round tool posts its exact start request
ok 147 - lead round tool posts its exact start request
  ---
  duration_ms: 1.75787
  type: 'test'
  ...
# Subtest: lead document instructions describe the round slug lifetime
ok 148 - lead document instructions describe the round slug lifetime
  ---
  duration_ms: 0.372073
  type: 'test'
  ...
# Subtest: codex native roster counts provider frames but excludes submission acknowledgements and echoes
ok 149 - codex native roster counts provider frames but excludes submission acknowledgements and echoes
  ---
  duration_ms: 170.059646
  type: 'test'
  ...
# Subtest: claude native roster counts provider frames but excludes submission acknowledgements and echoes
ok 150 - claude native roster counts provider frames but excludes submission acknowledgements and echoes
  ---
  duration_ms: 189.713305
  type: 'test'
  ...
# Subtest: pi native roster counts provider frames but excludes submission acknowledgements and echoes
ok 151 - pi native roster counts provider frames but excludes submission acknowledgements and echoes
  ---
  duration_ms: 169.031064
  type: 'test'
  ...
# Subtest: kimi native roster counts provider frames but excludes submission acknowledgements and echoes
ok 152 - kimi native roster counts provider frames but excludes submission acknowledgements and echoes
  ---
  duration_ms: 167.965842
  type: 'test'
  ...
# Subtest: agy native roster counts provider frames but excludes submission acknowledgements and echoes
ok 153 - agy native roster counts provider frames but excludes submission acknowledgements and echoes
  ---
  duration_ms: 170.378537
  type: 'test'
  ...
# Subtest: a fresh legacy runner without a provider clock publishes neither timestamp
ok 154 - a fresh legacy runner without a provider clock publishes neither timestamp
  ---
  duration_ms: 6.090927
  type: 'test'
  ...
1..154
# tests 154
# suites 0
# pass 154
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 17194.357792
```

### Read-only discovery and idle observer regression

`node --test machine/test/idle-backstop.test.js machine/test/lead-terminal.test.js`

```text
exit 0
ok 59 - an actual Codex permission prompt keeps its card, epoch and key behaviour
  ---
  duration_ms: 5.112251
  type: 'test'
  ...
# Subtest: a partly drawn picker takes no unscoped key of any kind and offers no scoped one
ok 60 - a partly drawn picker takes no unscoped key of any kind and offers no scoped one
  ---
  duration_ms: 5.263772
  type: 'test'
  ...
# Subtest: wrapped footer: Back is the row that exposes "esc back", and an unprovable row authorizes nothing
ok 61 - wrapped footer: Back is the row that exposes "esc back", and an unprovable row authorizes nothing
  ---
  duration_ms: 2.752828
  type: 'test'
  ...
# Subtest: a picker that changes while the final observation is being saved gets no key
ok 62 - a picker that changes while the final observation is being saved gets no key
  ---
  duration_ms: 6.432063
  type: 'test'
  ...
# Subtest: a picker that replaces a tracked permission prompt leaves its card to the ordinary clear, with no picker events
ok 63 - a picker that replaces a tracked permission prompt leaves its card to the ordinary clear, with no picker events
  ---
  duration_ms: 1.855357
  type: 'test'
  ...
# Subtest: a permission prompt covered by a picker settles through the matched clear, and returns without a second card
ok 64 - a permission prompt covered by a picker settles through the matched clear, and returns without a second card
  ---
  duration_ms: 1.555132
  type: 'test'
  ...
# Subtest: a different permission prompt replacing a picker supersedes the prompt the picker covered
ok 65 - a different permission prompt replacing a picker supersedes the prompt the picker covered
  ---
  duration_ms: 1.280805
  type: 'test'
  ...
# Subtest: a real permission prompt after a picker with nothing before it is an ordinary card with no superseded id
ok 66 - a real permission prompt after a picker with nothing before it is an ordinary card with no superseded id
  ---
  duration_ms: 1.75281
  type: 'test'
  ...
# Subtest: manual typing route fences ownership, transports literal batches, and preserves takeover across restart
ok 67 - manual typing route fences ownership, transports literal batches, and preserves takeover across restart
  ---
  duration_ms: 221.12309
  type: 'test'
  ...
# Subtest: manual batch refuses invalid input and rechecks lifecycle before every write
ok 68 - manual batch refuses invalid input and rechecks lifecycle before every write
  ---
  duration_ms: 1.358214
  type: 'test'
  ...
# Subtest: real isolated tmux preserves literal bytes and keeps a split batch on its original pane
ok 69 - real isolated tmux preserves literal bytes and keeps a split batch on its original pane
  ---
  duration_ms: 240.031063
  type: 'test'
  ...
# Subtest: manual scoped action rechecks its ownership fence immediately before the key
ok 70 - manual scoped action rechecks its ownership fence immediately before the key
  ---
  duration_ms: 2.220327
  type: 'test'
  ...
1..70
# tests 70
# suites 0
# pass 70
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 996.681623
```

### Picker

`node test-support/pick-tests.js --base 5345ced81e5162f71fa38637f36efd741f25161b`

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

### Initial selected machine run

`node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine`

```text
exit 1
  PASS machine/test/agy-launch-service.test.js (1.6s) [64/102]
  PASS machine/test/agy-submit-recovery.test.js (1.9s) [65/102]
  PASS machine/test/name-guard.test.js (2.2s) [66/102]
  PASS machine/test/tmp-cleanup.test.js (2.1s) [67/102]
  PASS machine/test/shared-keys-page.test.js (1.9s) [68/102]
  PASS machine/test/report-logs.test.js (1.8s) [69/102]
  PASS machine/test/project-tools-service.test.js (1.5s) [70/102]
  PASS machine/test/screen-tools-warning.test.js (1.3s) [71/102]
  PASS machine/test/project-keys.test.js (1.0s) [72/102]
  PASS machine/test/remediation-r5.test.js (2.6s) [73/102]
  PASS machine/test/sensitivity.test.js (1.4s) [74/102]
  PASS machine/test/char-service-branches.test.js (0.8s) [75/102]
  PASS machine/test/accounts.test.js (0.8s) [76/102]
  PASS machine/test/upload-scope.test.js (0.2s) [77/102]
  PASS machine/test/package.test.js (0.6s) [78/102]
  PASS machine/test/pi-login.test.js (0.8s) [79/102]
  PASS machine/test/pi.test.js (0.6s) [80/102]
  PASS machine/test/internal-agent-sources.test.js (0.1s) [81/102]
  PASS machine/test/idle-backstop.test.js (0.7s) [82/102]
  PASS machine/test/replace-entries.test.js (0.2s) [83/102]
  FAIL machine/test/lead-terminal.test.js (exit 1, 0.5s) [84/102]
ok 35 - manual batch refuses invalid input and rechecks lifecycle before every write
  ---
  duration_ms: 0.929482
  type: 'test'
  ...
# Subtest: real isolated tmux preserves literal bytes and keeps a split batch on its original pane
not ok 36 - real isolated tmux preserves literal bytes and keeps a split batch on its original pane
  ---
  duration_ms: 98.485114
  type: 'test'
  location: '<worktree>/machine/test/lead-terminal.test.js:1973:1'
  failureType: 'testCodeFailure'
  error: 'this.activity?.beforeWrite is not a function'
  code: 'ERR_TEST_FAILURE'
  name: 'TypeError'
  stack: |-
    MachineService.tmux (<worktree>/machine/service.js:1642:59)
    svc.tmux (<worktree>/machine/test/lead-terminal.test.js:2016:50)
    <worktree>/machine/lib/terminal-typing.js:193:24
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Object.execute (<worktree>/machine/lib/terminal-typing.js:128:14)
    async TestContext.<anonymous> (<worktree>/machine/test/lead-terminal.test.js:2032:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# Subtest: manual scoped action rechecks its ownership fence immediately before the key
ok 37 - manual scoped action rechecks its ownership fence immediately before the key
  ---
  duration_ms: 1.258944
  type: 'test'
  ...
1..37
# tests 37
# suites 0
# pass 36
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 502.580442
  PASS machine/test/internal-agents.test.js (0.6s) [85/102]
  PASS machine/test/comparison-worker-cleanup.test.js (0.5s) [86/102]
  PASS machine/test/project-mcp.test.js (0.5s) [87/102]
  PASS machine/test/folder-tools-codex-sandbox.test.js (0.6s) [88/102]
  PASS machine/test/steps.test.js (0.6s) [89/102]
  PASS machine/test/code-submit.test.js (0.4s) [90/102]
  PASS machine/test/switch.test.js (0.3s) [91/102]
  PASS machine/test/pane-target.test.js (0.4s) [92/102]
  PASS machine/test/runtime-stability.test.js (0.3s) [93/102]
  PASS machine/test/win-launch.test.js (0.3s) [94/102]
  PASS machine/test/board-relay.test.js (0.4s) [95/102]
  PASS machine/test/pi-spend.test.js (0.3s) [96/102]
  PASS machine/test/steps-turn-end.test.js (0.2s) [97/102]
  PASS machine/test/message-start-evidence.test.js (0.3s) [98/102]
  PASS machine/test/codex-steps.test.js (0.2s) [99/102]
  PASS machine/test/win-tool-sweep.test.js (0.2s) [100/102]
  PASS machine/test/codex-stop-evidence.test.js (0.2s) [101/102]
  PASS machine/test/connectors-contract.test.js (0.2s) [102/102]
[cache] machine: 99 passed, 3 failed, 38 cached
```

The initial run also reported these outside failures. The picker prints each failing file’s last 40 lines.

```text
  FAIL machine/test/service.test.js (exit 1, 77.7s) [11/102]
  duration_ms: 363.210141
  type: 'test'
  ...
# machine service listening on 127.0.0.1:39157
# Subtest: thread branch rename refuses unsafe states (3, 4, 5, 6, 7, 8, 9, 10)
ok 169 - thread branch rename refuses unsafe states (3, 4, 5, 6, 7, 8, 9, 10)
  ---
  duration_ms: 1158.274161
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35267
# Subtest: thread branch rename kills a hanging remote and frees locks (6)
ok 170 - thread branch rename kills a hanging remote and frees locks (6)
  ---
  duration_ms: 1658.326844
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41855
# Subtest: thread round route is hub authorized and advertised
ok 171 - thread round route is hub authorized and advertised
  ---
  duration_ms: 211.118685
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33019
# Subtest: round relay permits only a thread lead and forwards its request
ok 172 - round relay permits only a thread lead and forwards its request
  ---
  duration_ms: 119.635982
  type: 'test'
  ...
1..172
# tests 172
# suites 0
# pass 171
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 77710.812387
  FAIL machine/test/screen.test.js (exit 1, 79.4s) [13/102]
# Subtest: exited openbox leaves screen running
ok 44 - exited openbox leaves screen running
  ---
  duration_ms: 751.124019
  type: 'test'
  ...
# machine: screen openbox did not become ready
# Subtest: stopping session during openbox readiness fences the save
ok 45 - stopping session during openbox readiness fences the save
  ---
  duration_ms: 2159.883422
  type: 'test'
  ...
# Subtest: disabled openbox preserves root listing and direct focus
ok 46 - disabled openbox preserves root listing and direct focus
  ---
  duration_ms: 1119.726879
  type: 'test'
  ...
# Subtest: openbox not on PATH keeps today's window handling
ok 47 - openbox not on PATH keeps today's window handling # SKIP openbox installed on host
  ---
  duration_ms: 45.637929
  type: 'test'
  ...
# Subtest: screen launch wraps only sandboxed Codex for every CLI
ok 48 - screen launch wraps only sandboxed Codex for every CLI
  ---
  duration_ms: 1518.808984
  type: 'test'
  ...
1..48
# tests 48
# suites 0
# pass 46
# fail 1
# cancelled 0
# skipped 1
# todo 0
# duration_ms 79381.829978
```

### Standalone service run

`node --test machine/test/service.test.js`

```text
exit 0
# machine: tmux list-sessions failed: exit 1
# machine: tmux list-sessions failed: exit 1
# machine: tmux list-sessions failed: exit 1
# machine: tmux list-sessions failed: exit 1
# machine: tmux list-sessions failed: exit 1
# machine: tmux list-sessions failed: exit 1
# machine: tmux list-sessions failed: exit 1
# Subtest: status reports explicit login_observation, tool_observation and account_inventory without seeding
ok 164 - status reports explicit login_observation, tool_observation and account_inventory without seeding
  ---
  duration_ms: 1715.365595
  type: 'test'
  ...
# Subtest: version observations require complete strict semver for each CLI format
ok 165 - version observations require complete strict semver for each CLI format
  ---
  duration_ms: 0.733987
  type: 'test'
  ...
# machine service listening on 127.0.0.1:39125
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=1001 outcome=success
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=2003 outcome=success
# Subtest: launch routes wait for their provider install, with a bounded limit
ok 166 - launch routes wait for their provider install, with a bounded limit
  ---
  duration_ms: 4111.584963
  type: 'test'
  ...
# machine service listening on 127.0.0.1:37489
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=108 outcome=terminal-refusal
# Subtest: failed lead start rolls back its newly created branch and worktree so restart succeeds
ok 167 - failed lead start rolls back its newly created branch and worktree so restart succeeds
  ---
  duration_ms: 664.998651
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38967
# Subtest: thread branch rename preserves work and completes a lost reply (1, 2)
ok 168 - thread branch rename preserves work and completes a lost reply (1, 2)
  ---
  duration_ms: 420.838082
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33961
# Subtest: thread branch rename refuses unsafe states (3, 4, 5, 6, 7, 8, 9, 10)
ok 169 - thread branch rename refuses unsafe states (3, 4, 5, 6, 7, 8, 9, 10)
  ---
  duration_ms: 1164.631461
  type: 'test'
  ...
# machine service listening on 127.0.0.1:36621
# Subtest: thread branch rename kills a hanging remote and frees locks (6)
ok 170 - thread branch rename kills a hanging remote and frees locks (6)
  ---
  duration_ms: 1975.628643
  type: 'test'
  ...
# machine service listening on 127.0.0.1:46543
# Subtest: thread round route is hub authorized and advertised
ok 171 - thread round route is hub authorized and advertised
  ---
  duration_ms: 341.002851
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34563
# Subtest: round relay permits only a thread lead and forwards its request
ok 172 - round relay permits only a thread lead and forwards its request
  ---
  duration_ms: 259.098361
  type: 'test'
  ...
1..172
# tests 172
# suites 0
# pass 172
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 112019.688817
```

### Standalone screen run

`node --test machine/test/screen.test.js`

```text
exit 1
  duration_ms: 1838.128025
  type: 'test'
  ...
# Subtest: optional window manager detection requires both tools
ok 40 - optional window manager detection requires both tools
  ---
  duration_ms: 158.797854
  type: 'test'
  ...
# Subtest: openbox starts with isolated click-only config and drives windows
not ok 41 - openbox starts with isolated click-only config and drives windows
  ---
  duration_ms: 2600.483261
  type: 'test'
  location: '<worktree>/machine/test/screen.test.js:443:1'
  failureType: 'testCodeFailure'
  error: "Cannot read properties of null (reading 'id')"
  code: 'ERR_TEST_FAILURE'
  name: 'TypeError'
  stack: |-
    TestContext.<anonymous> (<worktree>/machine/test/screen.test.js:453:114)
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# machine: screen openbox did not become ready
# Subtest: openbox falls back when config path is missing
ok 42 - openbox falls back when config path is missing
  ---
  duration_ms: 1612.216793
  type: 'test'
  ...
# machine: screen openbox did not become ready
# Subtest: openbox falls back when config path is wrong
ok 43 - openbox falls back when config path is wrong
  ---
  duration_ms: 1510.561161
  type: 'test'
  ...
# machine: screen openbox did not become ready
# Subtest: exited openbox leaves screen running
ok 44 - exited openbox leaves screen running
  ---
  duration_ms: 1711.390165
  type: 'test'
  ...
# machine: screen openbox did not become ready
# Subtest: stopping session during openbox readiness fences the save
ok 45 - stopping session during openbox readiness fences the save
  ---
  duration_ms: 2982.120997
  type: 'test'
  ...
# Subtest: disabled openbox preserves root listing and direct focus
ok 46 - disabled openbox preserves root listing and direct focus
  ---
  duration_ms: 2409.249211
  type: 'test'
  ...
# Subtest: openbox not on PATH keeps today's window handling
ok 47 - openbox not on PATH keeps today's window handling # SKIP openbox installed on host
  ---
  duration_ms: 114.50072
  type: 'test'
  ...
# Subtest: screen launch wraps only sandboxed Codex for every CLI
ok 48 - screen launch wraps only sandboxed Codex for every CLI
  ---
  duration_ms: 2971.004015
  type: 'test'
  ...
1..48
# tests 48
# suites 0
# pass 36
# fail 11
# cancelled 0
# skipped 1
# todo 0
# duration_ms 107299.357162
```

### Final focused run

`node --test machine/test/idle-backstop.test.js machine/test/native-runner.test.js machine/test/codex-lead-recovery.test.js`

```text
exit 0
  ---
  duration_ms: 432.32381
  type: 'test'
  ...
# Subtest: native lead retains document, shell and restart access across a branch rename
ok 145 - native lead retains document, shell and restart access across a branch rename
  ---
  duration_ms: 2346.506535
  type: 'test'
  ...
# warning: could not open directory 'docs/plans/two/': No such file or directory
# Subtest: released plan permits a new round document
ok 146 - released plan permits a new round document
  ---
  duration_ms: 1012.177764
  type: 'test'
  ...
# Subtest: thread document scope follows the lead, not helpers or fixed plans
ok 147 - thread document scope follows the lead, not helpers or fixed plans
  ---
  duration_ms: 7.452369
  type: 'test'
  ...
# Subtest: lead round tool posts its exact start request
ok 148 - lead round tool posts its exact start request
  ---
  duration_ms: 7.464151
  type: 'test'
  ...
# Subtest: lead document instructions describe the round slug lifetime
ok 149 - lead document instructions describe the round slug lifetime
  ---
  duration_ms: 3.602627
  type: 'test'
  ...
# Subtest: codex native roster counts provider frames but excludes submission acknowledgements and echoes
ok 150 - codex native roster counts provider frames but excludes submission acknowledgements and echoes
  ---
  duration_ms: 363.313222
  type: 'test'
  ...
# Subtest: claude native roster counts provider frames but excludes submission acknowledgements and echoes
ok 151 - claude native roster counts provider frames but excludes submission acknowledgements and echoes
  ---
  duration_ms: 485.216406
  type: 'test'
  ...
# Subtest: pi native roster counts provider frames but excludes submission acknowledgements and echoes
ok 152 - pi native roster counts provider frames but excludes submission acknowledgements and echoes
  ---
  duration_ms: 340.364159
  type: 'test'
  ...
# Subtest: kimi native roster counts provider frames but excludes submission acknowledgements and echoes
ok 153 - kimi native roster counts provider frames but excludes submission acknowledgements and echoes
  ---
  duration_ms: 346.207514
  type: 'test'
  ...
# Subtest: agy native roster counts provider frames but excludes submission acknowledgements and echoes
ok 154 - agy native roster counts provider frames but excludes submission acknowledgements and echoes
  ---
  duration_ms: 319.794278
  type: 'test'
  ...
# Subtest: a fresh legacy runner without a provider clock publishes neither timestamp
ok 155 - a fresh legacy runner without a provider clock publishes neither timestamp
  ---
  duration_ms: 17.577143
  type: 'test'
  ...
1..155
# tests 155
# suites 0
# pass 155
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 35057.40686
```

### Starting revision, four selected screen cases

`node --test --test-name-pattern='screenshot numbers survive|starting generation survives|immediate teardown shares|openbox starts with isolated' machine/test/screen.test.js`

```text
exit 0
TAP version 13
# Subtest: screenshot numbers survive stop and startup
ok 1 - screenshot numbers survive stop and startup
  ---
  duration_ms: 2284.274824
  type: 'test'
  ...
# Subtest: starting generation survives sweep and late registration is fenced
ok 2 - starting generation survives sweep and late registration is fenced
  ---
  duration_ms: 1142.244447
  type: 'test'
  ...
# machine: screen teardown failed: wcscreen-ae0b3d9a79fb-thread.slice
# Subtest: immediate teardown shares its deadline when stop stalls
ok 3 - immediate teardown shares its deadline when stop stalls
  ---
  duration_ms: 371.403526
  type: 'test'
  ...
# Subtest: openbox starts with isolated click-only config and drives windows
ok 4 - openbox starts with isolated click-only config and drives windows
  ---
  duration_ms: 2140.082282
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
# duration_ms 34787.866584
```

### Starting revision, standalone screen file

`node --test machine/test/screen.test.js`

```text
exit 0
  ---
  duration_ms: 1594.138045
  type: 'test'
  ...
# Subtest: optional window manager detection requires both tools
ok 40 - optional window manager detection requires both tools
  ---
  duration_ms: 133.678717
  type: 'test'
  ...
# Subtest: openbox starts with isolated click-only config and drives windows
ok 41 - openbox starts with isolated click-only config and drives windows
  ---
  duration_ms: 4087.629093
  type: 'test'
  ...
# machine: screen openbox did not become ready
# machine: screen teardown failed: wcscreen-f678e365acfe-thread-b4889786b220g1.slice
# Subtest: openbox falls back when config path is missing
ok 42 - openbox falls back when config path is missing
  ---
  duration_ms: 2003.463644
  type: 'test'
  ...
# machine: screen openbox did not become ready
# Subtest: openbox falls back when config path is wrong
ok 43 - openbox falls back when config path is wrong
  ---
  duration_ms: 1422.441175
  type: 'test'
  ...
# machine: screen teardown failed: wcscreen-0406bc5544bf-thread-b4889786b220g1-wm.scope
# machine: screen openbox did not become ready
# machine: screen teardown failed: wcscreen-0406bc5544bf-thread-b4889786b220g1.slice
# Subtest: exited openbox leaves screen running
ok 44 - exited openbox leaves screen running
  ---
  duration_ms: 1736.727412
  type: 'test'
  ...
# machine: screen teardown failed: wcscreen-1aaf957337ae-thread-b4889786b220g1.slice
# machine: screen teardown timed out: wcscreen-1aaf957337ae-thread-b4889786b220g1.slice
# machine: screen teardown failed: wcscreen-1aaf957337ae-thread-b4889786b220g1-wm.scope
# machine: screen openbox did not become ready
# machine: screen teardown failed: wcscreen-1aaf957337ae-thread-b4889786b220g1-wm.scope
# Subtest: stopping session during openbox readiness fences the save
ok 45 - stopping session during openbox readiness fences the save
  ---
  duration_ms: 3420.301487
  type: 'test'
  ...
# machine: screen teardown failed: wcscreen-8790eecd7451-thread-b4889786b220g1.slice
# Subtest: disabled openbox preserves root listing and direct focus
ok 46 - disabled openbox preserves root listing and direct focus
  ---
  duration_ms: 3276.694115
  type: 'test'
  ...
# Subtest: openbox not on PATH keeps today's window handling
ok 47 - openbox not on PATH keeps today's window handling # SKIP openbox installed on host
  ---
  duration_ms: 179.830459
  type: 'test'
  ...
# machine: screen teardown failed: wcscreen-b41666b6c71c-thread-b4889786b220g1.slice
# Subtest: screen launch wraps only sandboxed Codex for every CLI
ok 48 - screen launch wraps only sandboxed Codex for every CLI
  ---
  duration_ms: 4107.523269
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
# duration_ms 93653.480896
```

### Supervised standalone screen retry

`bash machine/test/run.sh machine/test/screen.test.js`

```text
exit 0
  ...
# Subtest: removed failure log falls back and archive does not recreate directory
ok 38 - removed failure log falls back and archive does not recreate directory
  ---
  duration_ms: 1247.853744
  type: 'test'
  ...
# Subtest: unreadable failure log uses launcher fallback reason
ok 39 - unreadable failure log uses launcher fallback reason
  ---
  duration_ms: 1045.030638
  type: 'test'
  ...
# Subtest: optional window manager detection requires both tools
ok 40 - optional window manager detection requires both tools
  ---
  duration_ms: 86.141003
  type: 'test'
  ...
# Subtest: openbox starts with isolated click-only config and drives windows
ok 41 - openbox starts with isolated click-only config and drives windows
  ---
  duration_ms: 2117.957027
  type: 'test'
  ...
# machine: screen openbox did not become ready
# Subtest: openbox falls back when config path is missing
ok 42 - openbox falls back when config path is missing
  ---
  duration_ms: 1223.899256
  type: 'test'
  ...
# machine: screen openbox did not become ready
# Subtest: openbox falls back when config path is wrong
ok 43 - openbox falls back when config path is wrong
  ---
  duration_ms: 1217.605413
  type: 'test'
  ...
# machine: screen openbox did not become ready
# Subtest: exited openbox leaves screen running
ok 44 - exited openbox leaves screen running
  ---
  duration_ms: 1019.394731
  type: 'test'
  ...
# machine: screen openbox did not become ready
# Subtest: stopping session during openbox readiness fences the save
ok 45 - stopping session during openbox readiness fences the save
  ---
  duration_ms: 2573.084805
  type: 'test'
  ...
# Subtest: disabled openbox preserves root listing and direct focus
ok 46 - disabled openbox preserves root listing and direct focus
  ---
  duration_ms: 2125.271115
  type: 'test'
  ...
# Subtest: openbox not on PATH keeps today's window handling
ok 47 - openbox not on PATH keeps today's window handling # SKIP openbox installed on host
  ---
  duration_ms: 93.765917
  type: 'test'
  ...
# Subtest: screen launch wraps only sandboxed Codex for every CLI
ok 48 - screen launch wraps only sandboxed Codex for every CLI
  ---
  duration_ms: 2480.293597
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
# duration_ms 75366.617551
```

### Deliberate failure checks

The new activity tests failed before the roster clock existed. Removing the redraw guard made the retry-only test count the first retry redraw. Suppressing the pre-write observation hid the simulated agent output. Suppressing the manual key timestamp erased the raw key activity. The lock-held monitor test failed against the old code because a second poll waited on the same session lock. Removing the native frame filtering and retaining a stale cached timestamp when the legacy response omitted it made all six native assertions fail. Each change was restored before continuing.

### A. Before the roster activity clock

`node --test --test-name-pattern='first sight|Enter redraws|person pressing|known transcript reads|activity expires' machine/test/idle-backstop.test.js`

```text
exit 1
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 0
  operator: 'strictEqual'
  stack: |-
    <worktree>/machine/test/idle-backstop.test.js:731:29
    async withClock (<worktree>/machine/test/idle-backstop.test.js:27:16)
    async TestContext.<anonymous> (<worktree>/machine/test/idle-backstop.test.js:727:3)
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
# duration_ms 283.841707
```

### A. Redraw guard removed

`node --test --test-name-pattern='without agent output' machine/test/idle-backstop.test.js`

```text
exit 1
# Subtest: Enter redraws every five seconds preserve activity evidence without agent output
not ok 1 - Enter redraws every five seconds preserve activity evidence without agent output
  ---
  duration_ms: 40.871436
  type: 'test'
  location: '<worktree>/machine/test/idle-backstop.test.js:670:3'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:

    10000 !== 0

  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 0
  actual: 10000
  operator: 'strictEqual'
  stack: |-
    <worktree>/machine/test/idle-backstop.test.js:688:16
    async <worktree>/machine/test/idle-backstop.test.js:642:7
    async withClock (<worktree>/machine/test/idle-backstop.test.js:27:16)
    async withInputActivity (<worktree>/machine/test/idle-backstop.test.js:636:5)
    async TestContext.<anonymous> (<worktree>/machine/test/idle-backstop.test.js:671:5)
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
# duration_ms 183.47987
```

### A. Pre-write and raw key attribution removed

`node --test --test-name-pattern='Enter redraws|person pressing' machine/test/idle-backstop.test.js`

```text
exit 1
TAP version 13
# Subtest: Enter redraws every five seconds preserve activity evidence without agent output
ok 1 - Enter redraws every five seconds preserve activity evidence without agent output
  ---
  duration_ms: 75.081282
  type: 'test'
  ...
# Subtest: Enter redraws every five seconds preserve activity evidence with agent output
not ok 2 - Enter redraws every five seconds preserve activity evidence with agent output
  ---
  duration_ms: 43.222523
  type: 'test'
  location: '<worktree>/machine/test/idle-backstop.test.js:670:3'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:

    0 !== 20000

  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 20000
  actual: 0
  operator: 'strictEqual'
  stack: |-
    <worktree>/machine/test/idle-backstop.test.js:688:16
    async <worktree>/machine/test/idle-backstop.test.js:642:7
    async withClock (<worktree>/machine/test/idle-backstop.test.js:27:16)
    async withInputActivity (<worktree>/machine/test/idle-backstop.test.js:636:5)
    async TestContext.<anonymous> (<worktree>/machine/test/idle-backstop.test.js:671:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# Subtest: a person pressing a raw key moves terminal roster activity without a redraw
not ok 3 - a person pressing a raw key moves terminal roster activity without a redraw
  ---
  duration_ms: 23.773602
  type: 'test'
  location: '<worktree>/machine/test/idle-backstop.test.js:694:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:

    0 !== 5000

  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 5000
  actual: 0
  operator: 'strictEqual'
  stack: |-
    <worktree>/machine/test/idle-backstop.test.js:698:12
    async <worktree>/machine/test/idle-backstop.test.js:642:7
    async withClock (<worktree>/machine/test/idle-backstop.test.js:27:16)
    async withInputActivity (<worktree>/machine/test/idle-backstop.test.js:636:5)
    async TestContext.<anonymous> (<worktree>/machine/test/idle-backstop.test.js:695:3)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
1..3
# tests 3
# suites 0
# pass 1
# fail 2
# cancelled 0
# skipped 0
# todo 0
# duration_ms 342.827471
```

### B. Before lock-independent sampling

`node --test --test-name-pattern='locked submission and compaction' machine/test/idle-backstop.test.js`

```text
exit 1
TAP version 13
# Subtest: monitor keeps terminal evidence fresh during a locked submission and compaction
not ok 1 - monitor keeps terminal evidence fresh during a locked submission and compaction
  ---
  duration_ms: 46.609217
  type: 'test'
  location: '<worktree>/machine/test/idle-backstop.test.js:740:1'
  failureType: 'cancelledByParent'
  error: 'Promise resolution is still pending but the event loop has already resolved'
  code: 'ERR_TEST_FAILURE'
  stack: |-
    process.emit (node:events:519:28)
  ...
1..1
# tests 1
# suites 0
# pass 0
# fail 0
# cancelled 1
# skipped 0
# todo 0
# duration_ms 319.79913
```

### C. Before a provider clock was published

`node --test --test-name-pattern='native roster counts provider frames' machine/test/native-runner.test.js`

```text
exit 1
  name: 'AssertionError'
  expected: true
  actual: false
  operator: 'strictEqual'
  stack: |-
    assertRosterTime (<worktree>/machine/test/native-runner.test.js:4000:10)
    TestContext.<anonymous> (<worktree>/machine/test/native-runner.test.js:4076:5)
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
1..5
# tests 5
# suites 0
# pass 0
# fail 5
# cancelled 0
# skipped 0
# todo 0
# duration_ms 676.66432
```

### C. Provider filtering and legacy field clearing disabled

`node --test --test-name-pattern='native roster counts provider frames|legacy runner without a provider clock' machine/test/native-runner.test.js`

```text
exit 1
# Subtest: kimi native roster counts provider frames but excludes submission acknowledgements and echoes
not ok 4 - kimi native roster counts provider frames but excludes submission acknowledgements and echoes
  ---
  duration_ms: 167.545595
  type: 'test'
  location: '<worktree>/machine/test/native-runner.test.js:4069:3'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:

    400 !== 300

  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 300
  actual: 400
  operator: 'strictEqual'
  stack: |-
    assertRosterTime (<worktree>/machine/test/native-runner.test.js:4002:10)
    TestContext.<anonymous> (<worktree>/machine/test/native-runner.test.js:4118:5)
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# Subtest: agy native roster counts provider frames but excludes submission acknowledgements and echoes
not ok 5 - agy native roster counts provider frames but excludes submission acknowledgements and echoes
  ---
  duration_ms: 165.553665
  type: 'test'
  location: '<worktree>/machine/test/native-runner.test.js:4069:3'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:

    400 !== 300

  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 300
  actual: 400
  operator: 'strictEqual'
  stack: |-
    assertRosterTime (<worktree>/machine/test/native-runner.test.js:4002:10)
    TestContext.<anonymous> (<worktree>/machine/test/native-runner.test.js:4118:5)
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# Subtest: a fresh legacy runner without a provider clock publishes neither timestamp
not ok 6 - a fresh legacy runner without a provider clock publishes neither timestamp
  ---
  duration_ms: 6.920437
  type: 'test'
  location: '<worktree>/machine/test/native-runner.test.js:4137:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:

    true !== false

  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: false
  actual: true
  operator: 'strictEqual'
  stack: |-
    assertRosterTime (<worktree>/machine/test/native-runner.test.js:4000:10)
    TestContext.<anonymous> (<worktree>/machine/test/native-runner.test.js:4152:5)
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
# duration_ms 1039.26326
```

### Kimi. Before read-only discovery

`node --test --test-name-pattern='without binding the live session' machine/test/idle-backstop.test.js`

```text
exit 1
TAP version 13
# Subtest: terminal activity reads the Kimi transcript without binding the live session
not ok 1 - terminal activity reads the Kimi transcript without binding the live session
  ---
  duration_ms: 54.238351
  type: 'test'
  location: '<worktree>/machine/test/idle-backstop.test.js:784:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:
    + actual - expected

    + '<tmp>/wheelchair-test-run-1666316-e5bqXN/idle-service-kEa83f/sessions/workspace/conversation/agents/main/wire.jsonl'
    - undefined

  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  actual: '<tmp>/wheelchair-test-run-1666316-e5bqXN/idle-service-kEa83f/sessions/workspace/conversation/agents/main/wire.jsonl'
  operator: 'strictEqual'
  stack: |-
    <worktree>/machine/test/idle-backstop.test.js:798:12
    async withClock (<worktree>/machine/test/idle-backstop.test.js:27:16)
    async TestContext.<anonymous> (<worktree>/machine/test/idle-backstop.test.js:785:3)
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
# duration_ms 276.342612
```

## Browser Typing follow-up validation

Before the change, the real batch route returned success with the ActivityTracker timestamp still at 0. With all tmux writes temporarily marked as a person's, the machine paste advanced the timestamp and failed the same test. The completed change limits human attribution to the batch write.

### Before human attribution

`node --test --test-name-pattern='browser Typing batch moves' machine/test/idle-backstop.test.js`

```text
exit 1
TAP version 13
# Subtest: a browser Typing batch moves roster activity while machine paste and Enter redraws do not
not ok 1 - a browser Typing batch moves roster activity while machine paste and Enter redraws do not
  ---
  duration_ms: 153.246645
  type: 'test'
  location: '<worktree>/machine/test/idle-backstop.test.js:703:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:

    0 !== 5000

  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 5000
  actual: 0
  operator: 'strictEqual'
  stack: |-
    <worktree>/machine/test/idle-backstop.test.js:735:14
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async <worktree>/machine/test/idle-backstop.test.js:643:7
    async withClock (<worktree>/machine/test/idle-backstop.test.js:28:16)
    async withInputActivity (<worktree>/machine/test/idle-backstop.test.js:637:5)
    async TestContext.<anonymous> (<worktree>/machine/test/idle-backstop.test.js:709:3)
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
# duration_ms 382.868215
```

### Machine writes temporarily marked as human input

`node --test --test-name-pattern='browser Typing batch moves' machine/test/idle-backstop.test.js`

```text
exit 1
TAP version 13
# Subtest: a browser Typing batch moves roster activity while machine paste and Enter redraws do not
not ok 1 - a browser Typing batch moves roster activity while machine paste and Enter redraws do not
  ---
  duration_ms: 289.908812
  type: 'test'
  location: '<worktree>/machine/test/idle-backstop.test.js:806:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:

    10000 !== 5000

  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 5000
  actual: 10000
  operator: 'strictEqual'
  stack: |-
    <worktree>/machine/test/idle-backstop.test.js:850:14
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async <worktree>/machine/test/idle-backstop.test.js:642:7
    async withClock (<worktree>/machine/test/idle-backstop.test.js:27:16)
    async withInputActivity (<worktree>/machine/test/idle-backstop.test.js:636:5)
    async TestContext.<anonymous> (<worktree>/machine/test/idle-backstop.test.js:813:3)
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
# duration_ms 1011.60033
```

### Focused validation

`node --test machine/test/idle-backstop.test.js machine/test/native-runner.test.js machine/test/codex-lead-recovery.test.js machine/test/lead-terminal.test.js`

```text
exit 0
  ---
  duration_ms: 1144.690373
  type: 'test'
  ...
# Subtest: native lead retains document, shell and restart access across a branch rename
ok 183 - native lead retains document, shell and restart access across a branch rename
  ---
  duration_ms: 3720.968097
  type: 'test'
  ...
# warning: could not open directory 'docs/plans/two/': No such file or directory
# Subtest: released plan permits a new round document
ok 184 - released plan permits a new round document
  ---
  duration_ms: 905.571531
  type: 'test'
  ...
# Subtest: thread document scope follows the lead, not helpers or fixed plans
ok 185 - thread document scope follows the lead, not helpers or fixed plans
  ---
  duration_ms: 3.223445
  type: 'test'
  ...
# Subtest: lead round tool posts its exact start request
ok 186 - lead round tool posts its exact start request
  ---
  duration_ms: 3.46697
  type: 'test'
  ...
# Subtest: lead document instructions describe the round slug lifetime
ok 187 - lead document instructions describe the round slug lifetime
  ---
  duration_ms: 0.474636
  type: 'test'
  ...
# Subtest: codex native roster counts provider frames but excludes submission acknowledgements and echoes
ok 188 - codex native roster counts provider frames but excludes submission acknowledgements and echoes
  ---
  duration_ms: 293.631099
  type: 'test'
  ...
# Subtest: claude native roster counts provider frames but excludes submission acknowledgements and echoes
ok 189 - claude native roster counts provider frames but excludes submission acknowledgements and echoes
  ---
  duration_ms: 375.352819
  type: 'test'
  ...
# Subtest: pi native roster counts provider frames but excludes submission acknowledgements and echoes
ok 190 - pi native roster counts provider frames but excludes submission acknowledgements and echoes
  ---
  duration_ms: 297.972762
  type: 'test'
  ...
# Subtest: kimi native roster counts provider frames but excludes submission acknowledgements and echoes
ok 191 - kimi native roster counts provider frames but excludes submission acknowledgements and echoes
  ---
  duration_ms: 254.612441
  type: 'test'
  ...
# Subtest: agy native roster counts provider frames but excludes submission acknowledgements and echoes
ok 192 - agy native roster counts provider frames but excludes submission acknowledgements and echoes
  ---
  duration_ms: 288.25492
  type: 'test'
  ...
# Subtest: a fresh legacy runner without a provider clock publishes neither timestamp
ok 193 - a fresh legacy runner without a provider clock publishes neither timestamp
  ---
  duration_ms: 15.670161
  type: 'test'
  ...
1..193
# tests 193
# suites 0
# pass 193
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 43217.753607
```

### Follow-up picker

`node test-support/pick-tests.js --base 52979c41b`

```text
exit 0
node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine -- machine/test/idle-backstop.test.js machine/test/lead-terminal.test.js machine/test/name-guard.test.js machine/test/service.test.js machine/test/session-compaction.test.js
```

### Follow-up picker validation

`node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine -- machine/test/idle-backstop.test.js machine/test/lead-terminal.test.js machine/test/name-guard.test.js machine/test/service.test.js machine/test/session-compaction.test.js`

```text
exit 0
[cache] machine: 0/5 cached (~0.0s CPU saved), 5 to run
  PASS machine/test/lead-terminal.test.js (1.2s) [1/5]
  PASS machine/test/idle-backstop.test.js (1.9s) [2/5]
  PASS machine/test/name-guard.test.js (3.0s) [3/5]
  PASS machine/test/session-compaction.test.js (3.4s) [4/5]
  PASS machine/test/service.test.js (83.3s) [5/5]
[cache] machine: 5 passed, 0 failed, 0 cached
```
