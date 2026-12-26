# T2h — joined stall tests

## Changes

- `viewer/test/app-message-start.test.js`: joined a real `Hub`, queue retry, quiet pass, roster sweep, stop and private recovery to the real machine service, terminal tracker, connector evidence and typing lease. It also runs a native runner with a scripted provider and uses the real owner and session roster. The scripted tmux executable keeps a composer, redraws on keypress and removes its own fake pane on the machine's real stop. Checkouts are isolated Git repositories and their branch and marker are checked after stop.
- `viewer/test/app-message-start-core.test.js`: the existing footer and ellipsis test records the text accepted by the scripted composer and checks it exactly once.
- `machine/lib/own-paste.js`: classify a changed readable draft after a typing-stamp change as `foreign_text`, while still refusing Enter on a changed typing stamp even if the text matches. This lets the existing hub draft classification run.
- `machine/test/own-paste.test.js`: adjust the one precedence expectation from `typed` to the existing `foreign_text` reason for a visibly different draft; both results refuse keys. Spec `PLAN.md:143-144,154` requires refusing changed typing continuity, looking at the box and reporting different text as draft. No other existing assertion was removed or weakened.

## Cause

The paste-ownership decision in `machine/lib/own-paste.js` returned the typing-stamp refusal before checking whether the readable draft differs, so the hub never received its existing foreign-text reason and could not report a draft stall. The ownership decision owns both the refusal and text comparison; classifying the mismatch there preserves the ban on Enter after typing without duplicating that rule in the hub. Fix commit: `b3f1117a7`.

## Numbered tests and boundaries

All tests below are in `viewer/test/app-message-start.test.js` except number 6. The joined terminal fixture uses the real machine service, message-start controller, connector parser and transcript evidence, tracker, roster, typing code, and Hub methods. The clock and terminal process are scripted; the other two supervisor roster entries are scripted as running. Machine spool events are drained to the real `hub.event` after each request to avoid holding the hub's thread lock. The native fixture runs the real native runner and owner against a scripted provider executable; its frame clock is the same injected clock as the hub and machine. The joined stall tests do not assign a machine verdict, worker `activity_at`, or stall state; the pre-existing unit-level test in row 6 retains its scripted evidence verdict.

| Number | Test name | Real and scripted details |
|---|---|---|
| 1 | `joined ignored Enter remains inactive and the helper is stopped with private recovery` | Real service, tracker, session roster, retry, event, quiet pass, stop and recovery; fake tmux retains text and redraws. Checks cadence, no activity advance, reporting, no card, one stop, recovery and real temporary Git checkout. |
| 2 | `joined agent redraw restarts the helper stop window` | Same fixture; one scripted agent output change, not caused by a key. Checks the shifted stop deadline and recovery. |
| 3 | `joined failed pane read restarts the helper stop window` | Same fixture; one scripted pane-read failure and successful reread. Checks the shifted stop deadline and recovery. |
| 4 | `joined old machine without activity keeps the helper and reminds both supervisors` | Same real roster with its two activity fields omitted at the simulated old-machine boundary; checks both supervisors, no stop and two hours of virtual time. |
| 5 | `joined native accepted input waits for a start`; `joined native accepted input waits for a start and a provider event moves the stop window` | Real runner, native owner, service roster and Hub; fake provider sends an acceptance response but no start event, then optionally a real provider frame. Real owner receipt is checked as accepted. The idle queue detector reports after three minutes as specified for native input; stop is five minutes after report or later provider event. Runner shutdown may be pending; real pump and `pollDead` confirm it with an injected deadline. |
| 6 | `machine and hub send once with an unknown footer or an authored ellipsis`, `viewer/test/app-message-start-core.test.js` | Existing T2b unit-level join retains its scripted transcript verdict; the added composer receipt checks the exact message once. It uses real connector recognition, own-paste and message-start controller. |
| 7 | `joined real typing lease holds Enter until released`; `joined typing lease keeps a changed draft untouched and reports draft` | Real machine lease acquisition, batch and release, machine submit and Hub; fake terminal input and transcript. |
| 8 | `joined Enter retry schedule survives a hub reload after five minutes` | Real machine service and two real Hub instances sharing the state directory; scripted ignored Enter and transcript. Scheduled virtual ticks cover two hours and assert 35 Enters with and without reload. |
| 9 | `joined post-paste busy screen retains custody until one Enter starts the message` | Real machine service, connector transcript proof and Hub; scripted pane becomes busy at the post-paste guard and later accepts Enter. Checks original queue reservation, paste custody and one delivery. |
| 10 | `joined ignored Enter remains inactive and the helper is stopped with private recovery` | Same incident test: starter and lead each receive one ladder notice, sender receives none, and the starter later gets the separate recovery notice. |

## Documentation for T5

The fix changes the machine's refusal reason for a readable changed draft after a typing-stamp change. `machine/API.md`'s ordinary message-start section does not enumerate that distinction and should document it with the other `pasted` and refusal semantics. `docs/guide/threads.md`'s “What if an agent may have missed a message?” still describes the retired card and capped retries; that text was already stale under the earlier task changes and should be updated as T1a/T2b reported. No additional false fact was found in the routers, protocol or other API documents from this fix.

## Choices

- In `app-message-start.test.js`, the native idle queue reports at the Spec's three-minute native idle threshold; the five-minute quiet period is measured from that report.
- In `app-message-start.test.js`, native stop can first return pending while the runner drains; the test drives the existing native pump and roster sweep to confirmation instead of manufacturing a completed stop.
- In `app-message-start.test.js`, the two-hour retry comparison ticks at each due retry and at the five-minute reload; the old-machine test ticks immediately before and at reminder boundaries and at the first stop deadline.
- In `app-message-start.test.js`, a real temporary Git branch and marker verify checkout preservation; the fake tmux and fake provider process are isolated in test-owned directories.
- In `app-message-start-core.test.js`, retained the T2b test's scripted evidence and added a receipt of the exact composer text, as the brief specifically requested extending that existing test.
- In `own-paste.js`, an empty or unreadable visible text after typing retains `typed`; a nonempty mismatch uses the existing `foreign_text` refusal. Neither permits Enter.

## Validation

All suite logs were captured in a session scratch directory. The failure excerpts below replace the checkout's absolute prefix with `<worktree>` to keep machine-specific paths out of the report. Initial failures were fixed: the typing test exposed the ownership bug; the old-machine test originally counted unrelated supervisor queue messages rather than the named helper's ladder notices; the native test originally expected an asynchronous runner stop to have completed immediately. The later runs passed. The machine code did not change after its selected suite passed; the final changes were tests only.

### `focused.log`

Command: `node --test --test-name-pattern='joined post-paste' viewer/test/app-message-start.test.js`

```text
exit 0
TAP version 13
# Subtest: joined post-paste busy screen retains custody until one Enter starts the message
ok 1 - joined post-paste busy screen retains custody until one Enter starts the message
  ---
  duration_ms: 152.039357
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
# duration_ms 250.421949
```

### `footer.log`

Command: `node --test --test-name-pattern='joined post-paste|machine and hub send once with an unknown footer' viewer/test/app-message-start.test.js viewer/test/app-message-start-core.test.js`

```text
exit 0
TAP version 13
# Subtest: machine and hub send once with an unknown footer or an authored ellipsis
ok 1 - machine and hub send once with an unknown footer or an authored ellipsis
  ---
  duration_ms: 21.679719
  type: 'test'
  ...
# Subtest: joined post-paste busy screen retains custody until one Enter starts the message
ok 2 - joined post-paste busy screen retains custody until one Enter starts the message
  ---
  duration_ms: 141.472893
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
# duration_ms 237.597375
```

### `reload.log`

Command: `node --test --test-name-pattern='joined Enter retry schedule' viewer/test/app-message-start.test.js`

```text
exit 0
TAP version 13
# stall {"thread":"d00be17661a2","at":"2026-12-26T11:08:43.775Z","session":"wc-d00be17661a2-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"d00be17661a2","at":"2026-12-26T11:08:43.775Z","session":"wc-d00be17661a2-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"ce0bd0a4560e","at":"2026-12-26T11:08:53.935Z","session":"wc-ce0bd0a4560e-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"ce0bd0a4560e","at":"2026-12-26T11:08:53.935Z","session":"wc-ce0bd0a4560e-worker","reason":"queue","step":1,"outcome":"told"}
# Subtest: joined Enter retry schedule survives a hub reload after five minutes
ok 1 - joined Enter retry schedule survives a hub reload after five minutes
  ---
  duration_ms: 20163.097425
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
# duration_ms 20267.010308
```

### `typing.log`

Command: `node --test --test-name-pattern='joined real typing lease' viewer/test/app-message-start.test.js`

```text
exit 0
TAP version 13
# Subtest: joined real typing lease holds Enter until released
ok 1 - joined real typing lease holds Enter until released
  ---
  duration_ms: 153.085672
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
# duration_ms 246.525349
```

### `changed.log`

Command: `node --test --test-name-pattern='joined typing lease keeps' viewer/test/app-message-start.test.js`

```text
exit 1
TAP version 13
# stall {"thread":"213582f39193","at":"2026-12-26T11:09:58.231Z","session":"wc-213582f39193-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"213582f39193","at":"2026-12-26T11:09:58.231Z","session":"wc-213582f39193-worker","reason":"queue","step":1,"outcome":"told"}
# Subtest: joined typing lease keeps a changed draft untouched and reports draft
not ok 1 - joined typing lease keeps a changed draft untouched and reports draft
  ---
  duration_ms: 229.407555
  type: 'test'
  location: '<worktree>/viewer/test/app-message-start.test.js:445:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:
    
    'queue' !== 'draft'
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 'draft'
  actual: 'queue'
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (<worktree>/viewer/test/app-message-start.test.js:463:10)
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
# duration_ms 326.65956
```

### `typing-fix.log`

Command: `node --test --test-name-pattern='joined typing lease keeps|joined real typing lease' viewer/test/app-message-start.test.js`

```text
exit 0
TAP version 13
# Subtest: joined real typing lease holds Enter until released
ok 1 - joined real typing lease holds Enter until released
  ---
  duration_ms: 154.619543
  type: 'test'
  ...
# stall {"thread":"3dd9f5d0cd15","at":"2026-12-26T11:10:41.812Z","session":"wc-3dd9f5d0cd15-worker","reason":"draft","step":0,"outcome":"reported"}
# stall {"thread":"3dd9f5d0cd15","at":"2026-12-26T11:10:41.812Z","session":"wc-3dd9f5d0cd15-worker","reason":"draft","step":1,"outcome":"told"}
# Subtest: joined typing lease keeps a changed draft untouched and reports draft
ok 2 - joined typing lease keeps a changed draft untouched and reports draft
  ---
  duration_ms: 64.300419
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
# duration_ms 315.207798
```

### `machine.log`

Command: `node --test machine/test/own-paste.test.js machine/test/message-start-own-paste.test.js machine/test/message-start.test.js machine/test/lead-input.test.js machine/test/lead-input-s3.test.js`

```text
exit 0
ok 90 - contradicts cleans authored terminal markers on both sides
  ---
  duration_ms: 0.16182
  type: 'test'
  ...
# Subtest: 6. contradicts: null, empty, or undefined visible returns false
ok 91 - 6. contradicts: null, empty, or undefined visible returns false
  ---
  duration_ms: 0.158384
  type: 'test'
  ...
# Subtest: 7. pasteLanded: slow echo, timeout, and flicker reset
ok 92 - 7. pasteLanded: slow echo, timeout, and flicker reset
  ---
  duration_ms: 0.795024
  type: 'test'
  ...
# Subtest: 8. pasteLanded: paste_indicator with empty composer lands; overlay never counts
ok 93 - 8. pasteLanded: paste_indicator with empty composer lands; overlay never counts
  ---
  duration_ms: 0.362465
  type: 'test'
  ...
# Subtest: 9. settled: working, draft present, overlay, full window ok, and mid-window working
ok 94 - 9. settled: working, draft present, overlay, full window ok, and mid-window working
  ---
  duration_ms: 0.670505
  type: 'test'
  ...
# Subtest: 10. settled with sendNow: working ok in one read; overlay still fails
ok 95 - 10. settled with sendNow: working ok in one read; overlay still fails
  ---
  duration_ms: 0.249839
  type: 'test'
  ...
# Subtest: 11. continuity: identical, typed, pane_changed, session_changed, client_keys, unknown client activity
ok 96 - 11. continuity: identical, typed, pane_changed, session_changed, client_keys, unknown client activity
  ---
  duration_ms: 0.805724
  type: 'test'
  ...
# Subtest: 12. mayEnter: precedence order
ok 97 - 12. mayEnter: precedence order
  ---
  duration_ms: 1.135977
  type: 'test'
  ...
# Subtest: 13. normalize: maps Claude-like observation and overlay observation correctly
ok 98 - 13. normalize: maps Claude-like observation and overlay observation correctly
  ---
  duration_ms: 0.152322
  type: 'test'
  ...
# Subtest: 14. parseClientActivity and CLIENT_ACTIVITY_FORMAT
ok 99 - 14. parseClientActivity and CLIENT_ACTIVITY_FORMAT
  ---
  duration_ms: 0.13015
  type: 'test'
  ...
# Subtest: 4b. contradicts: a paste chip cut off by truncation or the box edge returns false
ok 100 - 4b. contradicts: a paste chip cut off by truncation or the box edge returns false
  ---
  duration_ms: 0.089652
  type: 'test'
  ...
# Subtest: client activity requires matching text or the recorded chip and no typing lease
ok 101 - client activity requires matching text or the recorded chip and no typing lease
  ---
  duration_ms: 0.171649
  type: 'test'
  ...
1..101
# tests 109
# suites 0
# pass 109
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 17207.578079
```

### `stall.log`

Command: `node --test --test-name-pattern='joined ignored Enter remains' viewer/test/app-message-start.test.js`

```text
exit 0
TAP version 13
# stall {"thread":"cdc97d12389d","at":"2026-12-26T11:12:49.711Z","session":"wc-cdc97d12389d-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"cdc97d12389d","at":"2026-12-26T11:12:49.711Z","session":"wc-cdc97d12389d-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"cdc97d12389d","at":"2026-12-26T11:17:49.712Z","session":"wc-cdc97d12389d-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"cdc97d12389d","at":"2026-12-26T11:17:49.712Z","session":"wc-cdc97d12389d-worker","reason":"queue","step":2,"outcome":"stopped"}
# Subtest: joined ignored Enter remains inactive and the helper is stopped with private recovery
ok 1 - joined ignored Enter remains inactive and the helper is stopped with private recovery
  ---
  duration_ms: 1628.875373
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
# duration_ms 1727.54257
```

### `stall-final.log`

Command: `node --test --test-name-pattern='joined ignored Enter remains' viewer/test/app-message-start.test.js`

```text
exit 0
TAP version 13
# stall {"thread":"0d853558f492","at":"2026-12-26T11:13:27.310Z","session":"wc-0d853558f492-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"0d853558f492","at":"2026-12-26T11:13:27.310Z","session":"wc-0d853558f492-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"0d853558f492","at":"2026-12-26T11:18:27.311Z","session":"wc-0d853558f492-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"0d853558f492","at":"2026-12-26T11:18:27.311Z","session":"wc-0d853558f492-worker","reason":"queue","step":2,"outcome":"stopped"}
# Subtest: joined ignored Enter remains inactive and the helper is stopped with private recovery
ok 1 - joined ignored Enter remains inactive and the helper is stopped with private recovery
  ---
  duration_ms: 1667.608501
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
# duration_ms 1764.991056
```

### `windows.log`

Command: `node --test --test-name-pattern='joined (agent redraw|failed pane read|old machine)' viewer/test/app-message-start.test.js`

```text
exit 1
TAP version 13
# stall {"thread":"724e5b9faa38","at":"2026-12-26T11:14:05.146Z","session":"wc-724e5b9faa38-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"724e5b9faa38","at":"2026-12-26T11:14:05.146Z","session":"wc-724e5b9faa38-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"724e5b9faa38","at":"2026-12-26T11:21:05.147Z","session":"wc-724e5b9faa38-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"724e5b9faa38","at":"2026-12-26T11:21:05.147Z","session":"wc-724e5b9faa38-worker","reason":"queue","step":2,"outcome":"stopped"}
# Subtest: joined agent redraw restarts the helper stop window
ok 1 - joined agent redraw restarts the helper stop window
  ---
  duration_ms: 2023.631589
  type: 'test'
  ...
# stall {"thread":"c154c27fd6e5","at":"2026-12-26T11:14:07.170Z","session":"wc-c154c27fd6e5-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"c154c27fd6e5","at":"2026-12-26T11:14:07.170Z","session":"wc-c154c27fd6e5-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"c154c27fd6e5","at":"2026-12-26T11:21:07.171Z","session":"wc-c154c27fd6e5-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"c154c27fd6e5","at":"2026-12-26T11:21:07.171Z","session":"wc-c154c27fd6e5-worker","reason":"queue","step":2,"outcome":"stopped"}
# Subtest: joined failed pane read restarts the helper stop window
ok 2 - joined failed pane read restarts the helper stop window
  ---
  duration_ms: 1904.410583
  type: 'test'
  ...
# stall {"thread":"8913a8469daf","at":"2026-12-26T11:14:09.074Z","session":"wc-8913a8469daf-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"8913a8469daf","at":"2026-12-26T11:14:09.074Z","session":"wc-8913a8469daf-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"8913a8469daf","at":"2026-12-26T11:44:09.074Z","session":"wc-8913a8469daf-worker","reason":"queue","step":1,"outcome":"reminded"}
# stall {"thread":"8913a8469daf","at":"2026-12-26T11:44:39.074Z","session":"wc-8913a8469daf-lead","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"8913a8469daf","at":"2026-12-26T12:14:09.074Z","session":"wc-8913a8469daf-worker","reason":"queue","step":1,"outcome":"reminded"}
# Subtest: joined old machine without activity keeps the helper and reminds both supervisors
not ok 3 - joined old machine without activity keeps the helper and reminds both supervisors
  ---
  duration_ms: 2620.118997
  type: 'test'
  location: '<worktree>/viewer/test/app-message-start.test.js:603:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:
    
    4 !== 3
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 3
  actual: 4
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (<worktree>/viewer/test/app-message-start.test.js:613:16)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
1..3
# tests 3
# suites 0
# pass 2
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 6649.78819
```

### `windows2.log`

Command: `node --test --test-name-pattern='joined (agent redraw|failed pane read|old machine)' viewer/test/app-message-start.test.js`

```text
exit 0
TAP version 13
# stall {"thread":"ec24db1e7516","at":"2026-12-26T11:14:37.313Z","session":"wc-ec24db1e7516-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"ec24db1e7516","at":"2026-12-26T11:14:37.313Z","session":"wc-ec24db1e7516-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"ec24db1e7516","at":"2026-12-26T11:21:37.314Z","session":"wc-ec24db1e7516-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"ec24db1e7516","at":"2026-12-26T11:21:37.314Z","session":"wc-ec24db1e7516-worker","reason":"queue","step":2,"outcome":"stopped"}
# Subtest: joined agent redraw restarts the helper stop window
ok 1 - joined agent redraw restarts the helper stop window
  ---
  duration_ms: 2043.643691
  type: 'test'
  ...
# stall {"thread":"2a30596fe064","at":"2026-12-26T11:14:39.356Z","session":"wc-2a30596fe064-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"2a30596fe064","at":"2026-12-26T11:14:39.356Z","session":"wc-2a30596fe064-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"2a30596fe064","at":"2026-12-26T11:21:39.357Z","session":"wc-2a30596fe064-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"2a30596fe064","at":"2026-12-26T11:21:39.357Z","session":"wc-2a30596fe064-worker","reason":"queue","step":2,"outcome":"stopped"}
# Subtest: joined failed pane read restarts the helper stop window
ok 2 - joined failed pane read restarts the helper stop window
  ---
  duration_ms: 2039.517642
  type: 'test'
  ...
# stall {"thread":"e8e199a25092","at":"2026-12-26T11:14:41.396Z","session":"wc-e8e199a25092-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"e8e199a25092","at":"2026-12-26T11:14:41.396Z","session":"wc-e8e199a25092-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"e8e199a25092","at":"2026-12-26T11:44:41.396Z","session":"wc-e8e199a25092-worker","reason":"queue","step":1,"outcome":"reminded"}
# stall {"thread":"e8e199a25092","at":"2026-12-26T11:45:11.396Z","session":"wc-e8e199a25092-lead","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"e8e199a25092","at":"2026-12-26T12:14:41.396Z","session":"wc-e8e199a25092-worker","reason":"queue","step":1,"outcome":"reminded"}
# stall {"thread":"e8e199a25092","at":"2026-12-26T12:44:41.396Z","session":"wc-e8e199a25092-worker","reason":"queue","step":1,"outcome":"reminded"}
# stall {"thread":"e8e199a25092","at":"2026-12-26T13:14:41.396Z","session":"wc-e8e199a25092-worker","reason":"queue","step":1,"outcome":"reminded"}
# Subtest: joined old machine without activity keeps the helper and reminds both supervisors
ok 3 - joined old machine without activity keeps the helper and reminds both supervisors
  ---
  duration_ms: 3646.379736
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
# duration_ms 7844.738534
```

### `picker.log`

Command: `node test-support/pick-tests.js --base 3170f6fc7907698c159c068753733a922241568c`

```text
exit 0
node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node -- viewer/test/app-message-start-core.test.js viewer/test/app-message-start.test.js
node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine -- machine/test/connector-s4-observe.test.js machine/test/lead-input-s3.test.js machine/test/lead-input.test.js machine/test/message-start-own-paste.test.js machine/test/name-guard.test.js machine/test/own-paste.test.js machine/test/service-own-paste.test.js
```

### `required.log`

Command: `cd viewer && node --test test/app-message-start-core.test.js test/app-message-start-recovery.test.js test/app-message-start.test.js test/app-lead-messages.test.js`

```text
exit 0
  ---
  duration_ms: 148.36826
  type: 'test'
  ...
# stall {"thread":"c1eb55c7fc8a","at":"2026-12-26T11:16:05.861Z","session":"wc-c1eb55c7fc8a-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"c1eb55c7fc8a","at":"2026-12-26T11:16:05.861Z","session":"wc-c1eb55c7fc8a-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"751e1757798b","at":"2026-12-26T11:16:21.323Z","session":"wc-751e1757798b-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"751e1757798b","at":"2026-12-26T11:16:21.323Z","session":"wc-751e1757798b-worker","reason":"queue","step":1,"outcome":"told"}
# Subtest: joined Enter retry schedule survives a hub reload after five minutes
ok 78 - joined Enter retry schedule survives a hub reload after five minutes
  ---
  duration_ms: 30722.119859
  type: 'test'
  ...
# Subtest: joined real typing lease holds Enter until released
ok 79 - joined real typing lease holds Enter until released
  ---
  duration_ms: 64.306773
  type: 'test'
  ...
# stall {"thread":"a479d34741f1","at":"2026-12-26T11:16:36.647Z","session":"wc-a479d34741f1-worker","reason":"draft","step":0,"outcome":"reported"}
# stall {"thread":"a479d34741f1","at":"2026-12-26T11:16:36.647Z","session":"wc-a479d34741f1-worker","reason":"draft","step":1,"outcome":"told"}
# Subtest: joined typing lease keeps a changed draft untouched and reports draft
ok 80 - joined typing lease keeps a changed draft untouched and reports draft
  ---
  duration_ms: 85.457827
  type: 'test'
  ...
# stall {"thread":"3fac8fb82c68","at":"2026-12-26T11:16:36.733Z","session":"wc-3fac8fb82c68-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"3fac8fb82c68","at":"2026-12-26T11:16:36.733Z","session":"wc-3fac8fb82c68-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"3fac8fb82c68","at":"2026-12-26T11:21:36.734Z","session":"wc-3fac8fb82c68-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"3fac8fb82c68","at":"2026-12-26T11:21:36.734Z","session":"wc-3fac8fb82c68-worker","reason":"queue","step":2,"outcome":"stopped"}
# Subtest: joined ignored Enter remains inactive and the helper is stopped with private recovery
ok 81 - joined ignored Enter remains inactive and the helper is stopped with private recovery
  ---
  duration_ms: 2431.704578
  type: 'test'
  ...
# stall {"thread":"1769ab41dbfc","at":"2026-12-26T11:16:39.165Z","session":"wc-1769ab41dbfc-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"1769ab41dbfc","at":"2026-12-26T11:16:39.165Z","session":"wc-1769ab41dbfc-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"1769ab41dbfc","at":"2026-12-26T11:23:39.166Z","session":"wc-1769ab41dbfc-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"1769ab41dbfc","at":"2026-12-26T11:23:39.166Z","session":"wc-1769ab41dbfc-worker","reason":"queue","step":2,"outcome":"stopped"}
# Subtest: joined agent redraw restarts the helper stop window
ok 82 - joined agent redraw restarts the helper stop window
  ---
  duration_ms: 2925.059988
  type: 'test'
  ...
# stall {"thread":"2fe3ec94ed90","at":"2026-12-26T11:16:42.090Z","session":"wc-2fe3ec94ed90-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"2fe3ec94ed90","at":"2026-12-26T11:16:42.090Z","session":"wc-2fe3ec94ed90-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"2fe3ec94ed90","at":"2026-12-26T11:23:42.091Z","session":"wc-2fe3ec94ed90-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"2fe3ec94ed90","at":"2026-12-26T11:23:42.091Z","session":"wc-2fe3ec94ed90-worker","reason":"queue","step":2,"outcome":"stopped"}
# Subtest: joined failed pane read restarts the helper stop window
ok 83 - joined failed pane read restarts the helper stop window
  ---
  duration_ms: 2757.900155
  type: 'test'
  ...
# stall {"thread":"f4fbb9140cb1","at":"2026-12-26T11:16:44.848Z","session":"wc-f4fbb9140cb1-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"f4fbb9140cb1","at":"2026-12-26T11:16:44.848Z","session":"wc-f4fbb9140cb1-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"f4fbb9140cb1","at":"2026-12-26T11:46:44.848Z","session":"wc-f4fbb9140cb1-worker","reason":"queue","step":1,"outcome":"reminded"}
# stall {"thread":"f4fbb9140cb1","at":"2026-12-26T11:47:14.848Z","session":"wc-f4fbb9140cb1-lead","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"f4fbb9140cb1","at":"2026-12-26T12:16:44.848Z","session":"wc-f4fbb9140cb1-worker","reason":"queue","step":1,"outcome":"reminded"}
# stall {"thread":"f4fbb9140cb1","at":"2026-12-26T12:46:44.848Z","session":"wc-f4fbb9140cb1-worker","reason":"queue","step":1,"outcome":"reminded"}
# stall {"thread":"f4fbb9140cb1","at":"2026-12-26T13:16:44.848Z","session":"wc-f4fbb9140cb1-worker","reason":"queue","step":1,"outcome":"reminded"}
# Subtest: joined old machine without activity keeps the helper and reminds both supervisors
ok 84 - joined old machine without activity keeps the helper and reminds both supervisors
  ---
  duration_ms: 4595.769534
  type: 'test'
  ...
1..84
# tests 84
# suites 0
# pass 84
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 44308.535495
```

### `picker-viewer.log`

Command: `node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node -- viewer/test/app-message-start-core.test.js viewer/test/app-message-start.test.js`

```text
exit 0
[cache] viewer-node: 0/2 cached (~0.0s CPU saved), 2 to run
  PASS viewer/test/app-message-start-core.test.js (0.3s) [1/2]
  PASS viewer/test/app-message-start.test.js (42.4s) [2/2]
[cache] viewer-node: 2 passed, 0 failed, 0 cached
```

### `picker-machine.log`

Command: `node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine -- machine/test/connector-s4-observe.test.js machine/test/lead-input-s3.test.js machine/test/lead-input.test.js machine/test/message-start-own-paste.test.js machine/test/name-guard.test.js machine/test/own-paste.test.js machine/test/service-own-paste.test.js`

```text
exit 0
[cache] machine: 1/7 cached (1 via executed-code match) (~12.6s CPU saved), 6 to run
  PASS machine/test/own-paste.test.js (0.1s) [1/6]
  PASS machine/test/connector-s4-observe.test.js (0.2s) [2/6]
  PASS machine/test/name-guard.test.js (3.8s) [3/6]
  PASS machine/test/service-own-paste.test.js (4.4s) [4/6]
  PASS machine/test/lead-input-s3.test.js (5.9s) [5/6]
  PASS machine/test/message-start-own-paste.test.js (9.2s) [6/6]
[cache] machine: 6 passed, 0 failed, 1 cached
```

### `native.log`

Command: `node --test --test-name-pattern='joined native accepted input waits for a start$' viewer/test/app-message-start.test.js`

```text
exit 1
TAP version 13
# stall {"thread":"0d62c5b259e5","at":"2026-12-26T11:21:46.872Z","session":"wc-0d62c5b259e5-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"0d62c5b259e5","at":"2026-12-26T11:21:46.872Z","session":"wc-0d62c5b259e5-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"0d62c5b259e5","at":"2026-12-26T11:26:46.873Z","session":"wc-0d62c5b259e5-worker","reason":"queue","step":2,"outcome":"pending"}
# Subtest: joined native accepted input waits for a start
not ok 1 - joined native accepted input waits for a start
  ---
  duration_ms: 710.649035
  type: 'test'
  location: '<worktree>/viewer/test/app-message-start.test.js:626:3'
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
    TestContext.<anonymous> (<worktree>/viewer/test/app-message-start.test.js:711:14)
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
# duration_ms 809.04651
```

### `native2.log`

Command: `node --test --test-name-pattern='joined native accepted input waits for a start' viewer/test/app-message-start.test.js`

```text
exit 0
TAP version 13
# stall {"thread":"e4749826c896","at":"2026-12-26T11:22:31.190Z","session":"wc-e4749826c896-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"e4749826c896","at":"2026-12-26T11:22:31.190Z","session":"wc-e4749826c896-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"e4749826c896","at":"2026-12-26T11:27:31.191Z","session":"wc-e4749826c896-worker","reason":"queue","step":2,"outcome":"pending"}
# stall {"thread":"e4749826c896","at":"2026-12-26T11:27:31.191Z","session":"wc-e4749826c896-worker","reason":"queue","step":2,"outcome":"cleared","cause":"ended"}
# Subtest: joined native accepted input waits for a start
ok 1 - joined native accepted input waits for a start
  ---
  duration_ms: 2875.36471
  type: 'test'
  ...
# stall {"thread":"3bf3b42f8157","at":"2026-12-26T11:22:34.168Z","session":"wc-3bf3b42f8157-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"3bf3b42f8157","at":"2026-12-26T11:22:34.168Z","session":"wc-3bf3b42f8157-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"3bf3b42f8157","at":"2026-12-26T11:29:34.174Z","session":"wc-3bf3b42f8157-worker","reason":"queue","step":2,"outcome":"pending"}
# stall {"thread":"3bf3b42f8157","at":"2026-12-26T11:29:34.174Z","session":"wc-3bf3b42f8157-worker","reason":"queue","step":2,"outcome":"cleared","cause":"ended"}
# Subtest: joined native accepted input waits for a start and a provider event moves the stop window
ok 2 - joined native accepted input waits for a start and a provider event moves the stop window
  ---
  duration_ms: 5958.064435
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
# duration_ms 9019.281754
```

### `native-final.log`

Command: `node --test --test-name-pattern='joined native accepted input waits for a start' viewer/test/app-message-start.test.js`

```text
exit 0
TAP version 13
# stall {"thread":"ee18bce51090","at":"2026-12-26T11:23:09.213Z","session":"wc-ee18bce51090-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"ee18bce51090","at":"2026-12-26T11:23:09.213Z","session":"wc-ee18bce51090-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"ee18bce51090","at":"2026-12-26T11:28:09.214Z","session":"wc-ee18bce51090-worker","reason":"queue","step":2,"outcome":"pending"}
# stall {"thread":"ee18bce51090","at":"2026-12-26T11:28:09.214Z","session":"wc-ee18bce51090-worker","reason":"queue","step":2,"outcome":"cleared","cause":"ended"}
# Subtest: joined native accepted input waits for a start
ok 1 - joined native accepted input waits for a start
  ---
  duration_ms: 2929.23856
  type: 'test'
  ...
# stall {"thread":"a991e6150ec1","at":"2026-12-26T11:23:12.118Z","session":"wc-a991e6150ec1-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"a991e6150ec1","at":"2026-12-26T11:23:12.118Z","session":"wc-a991e6150ec1-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"a991e6150ec1","at":"2026-12-26T11:30:12.124Z","session":"wc-a991e6150ec1-worker","reason":"queue","step":2,"outcome":"pending"}
# stall {"thread":"a991e6150ec1","at":"2026-12-26T11:30:12.124Z","session":"wc-a991e6150ec1-worker","reason":"queue","step":2,"outcome":"cleared","cause":"ended"}
# Subtest: joined native accepted input waits for a start and a provider event moves the stop window
ok 2 - joined native accepted input waits for a start and a provider event moves the stop window
  ---
  duration_ms: 3226.908202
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
# duration_ms 6361.649896
```

### `checkout.log`

Command: `node --test --test-name-pattern='joined (Enter retry schedule|ignored Enter remains|native accepted input)' viewer/test/app-message-start.test.js`

```text
exit 0
TAP version 13
# stall {"thread":"3b40a35dd7ac","at":"2026-12-26T11:22:08.599Z","session":"wc-3b40a35dd7ac-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"3b40a35dd7ac","at":"2026-12-26T11:22:08.599Z","session":"wc-3b40a35dd7ac-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"74f2f16c376b","at":"2026-12-26T11:22:21.031Z","session":"wc-74f2f16c376b-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"74f2f16c376b","at":"2026-12-26T11:22:21.031Z","session":"wc-74f2f16c376b-worker","reason":"queue","step":1,"outcome":"told"}
# Subtest: joined Enter retry schedule survives a hub reload after five minutes
ok 1 - joined Enter retry schedule survives a hub reload after five minutes
  ---
  duration_ms: 23257.305926
  type: 'test'
  ...
# stall {"thread":"8558e625d580","at":"2026-12-26T11:22:31.763Z","session":"wc-8558e625d580-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"8558e625d580","at":"2026-12-26T11:22:31.763Z","session":"wc-8558e625d580-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"8558e625d580","at":"2026-12-26T11:27:31.764Z","session":"wc-8558e625d580-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"8558e625d580","at":"2026-12-26T11:27:31.764Z","session":"wc-8558e625d580-worker","reason":"queue","step":2,"outcome":"stopped"}
# Subtest: joined ignored Enter remains inactive and the helper is stopped with private recovery
ok 2 - joined ignored Enter remains inactive and the helper is stopped with private recovery
  ---
  duration_ms: 4839.942849
  type: 'test'
  ...
# stall {"thread":"9532b0a99905","at":"2026-12-26T11:24:36.679Z","session":"wc-9532b0a99905-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"9532b0a99905","at":"2026-12-26T11:24:36.679Z","session":"wc-9532b0a99905-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"9532b0a99905","at":"2026-12-26T11:29:36.680Z","session":"wc-9532b0a99905-worker","reason":"queue","step":2,"outcome":"pending"}
# stall {"thread":"9532b0a99905","at":"2026-12-26T11:29:36.680Z","session":"wc-9532b0a99905-worker","reason":"queue","step":2,"outcome":"cleared","cause":"ended"}
# Subtest: joined native accepted input waits for a start
ok 3 - joined native accepted input waits for a start
  ---
  duration_ms: 1795.769576
  type: 'test'
  ...
# stall {"thread":"302ab44ad9cf","at":"2026-12-26T11:24:38.483Z","session":"wc-302ab44ad9cf-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"302ab44ad9cf","at":"2026-12-26T11:24:38.483Z","session":"wc-302ab44ad9cf-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"302ab44ad9cf","at":"2026-12-26T11:31:38.489Z","session":"wc-302ab44ad9cf-worker","reason":"queue","step":2,"outcome":"pending"}
# stall {"thread":"302ab44ad9cf","at":"2026-12-26T11:31:38.489Z","session":"wc-302ab44ad9cf-worker","reason":"queue","step":2,"outcome":"cleared","cause":"ended"}
# Subtest: joined native accepted input waits for a start and a provider event moves the stop window
ok 4 - joined native accepted input waits for a start and a provider event moves the stop window
  ---
  duration_ms: 2395.600813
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
# duration_ms 32586.297102
```

### `cadence.log`

Command: `node --test --test-name-pattern='joined ignored Enter remains' viewer/test/app-message-start.test.js`

```text
exit 0
TAP version 13
# stall {"thread":"52388851f75d","at":"2026-12-26T11:23:04.324Z","session":"wc-52388851f75d-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"52388851f75d","at":"2026-12-26T11:23:04.324Z","session":"wc-52388851f75d-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"52388851f75d","at":"2026-12-26T11:28:04.325Z","session":"wc-52388851f75d-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"52388851f75d","at":"2026-12-26T11:28:04.325Z","session":"wc-52388851f75d-worker","reason":"queue","step":2,"outcome":"stopped"}
# Subtest: joined ignored Enter remains inactive and the helper is stopped with private recovery
ok 1 - joined ignored Enter remains inactive and the helper is stopped with private recovery
  ---
  duration_ms: 4408.072948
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
# duration_ms 4609.04256
```

### `picker-final.log`

Command: `node test-support/pick-tests.js --base 3170f6fc7907698c159c068753733a922241568c`

```text
exit 0
node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node -- viewer/test/app-message-start-core.test.js viewer/test/app-message-start.test.js
node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine -- machine/test/connector-s4-observe.test.js machine/test/lead-input-s3.test.js machine/test/lead-input.test.js machine/test/message-start-own-paste.test.js machine/test/name-guard.test.js machine/test/own-paste.test.js machine/test/service-own-paste.test.js
```

### `required-final.log`

Command: `cd viewer && node --test test/app-message-start-core.test.js test/app-message-start-recovery.test.js test/app-message-start.test.js test/app-lead-messages.test.js`

```text
exit 0
# stall {"thread":"6bae067cd85c","at":"2026-12-26T11:24:18.802Z","session":"wc-6bae067cd85c-worker","reason":"draft","step":0,"outcome":"reported"}
# stall {"thread":"6bae067cd85c","at":"2026-12-26T11:24:18.802Z","session":"wc-6bae067cd85c-worker","reason":"draft","step":1,"outcome":"told"}
# Subtest: joined typing lease keeps a changed draft untouched and reports draft
ok 80 - joined typing lease keeps a changed draft untouched and reports draft
  ---
  duration_ms: 137.304222
  type: 'test'
  ...
# stall {"thread":"1aaf0cf3b16c","at":"2026-12-26T11:24:18.940Z","session":"wc-1aaf0cf3b16c-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"1aaf0cf3b16c","at":"2026-12-26T11:24:18.940Z","session":"wc-1aaf0cf3b16c-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"1aaf0cf3b16c","at":"2026-12-26T11:29:18.941Z","session":"wc-1aaf0cf3b16c-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"1aaf0cf3b16c","at":"2026-12-26T11:29:18.941Z","session":"wc-1aaf0cf3b16c-worker","reason":"queue","step":2,"outcome":"stopped"}
# Subtest: joined ignored Enter remains inactive and the helper is stopped with private recovery
ok 81 - joined ignored Enter remains inactive and the helper is stopped with private recovery
  ---
  duration_ms: 4458.574011
  type: 'test'
  ...
# stall {"thread":"1144eba74445","at":"2026-12-26T11:24:23.398Z","session":"wc-1144eba74445-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"1144eba74445","at":"2026-12-26T11:24:23.398Z","session":"wc-1144eba74445-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"1144eba74445","at":"2026-12-26T11:31:23.399Z","session":"wc-1144eba74445-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"1144eba74445","at":"2026-12-26T11:31:23.399Z","session":"wc-1144eba74445-worker","reason":"queue","step":2,"outcome":"stopped"}
# Subtest: joined agent redraw restarts the helper stop window
ok 82 - joined agent redraw restarts the helper stop window
  ---
  duration_ms: 5578.606536
  type: 'test'
  ...
# stall {"thread":"ec97ab858b95","at":"2026-12-26T11:24:28.977Z","session":"wc-ec97ab858b95-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"ec97ab858b95","at":"2026-12-26T11:24:28.977Z","session":"wc-ec97ab858b95-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"ec97ab858b95","at":"2026-12-26T11:31:28.978Z","session":"wc-ec97ab858b95-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"ec97ab858b95","at":"2026-12-26T11:31:28.978Z","session":"wc-ec97ab858b95-worker","reason":"queue","step":2,"outcome":"stopped"}
# Subtest: joined failed pane read restarts the helper stop window
ok 83 - joined failed pane read restarts the helper stop window
  ---
  duration_ms: 5811.342459
  type: 'test'
  ...
# stall {"thread":"d120a37ee364","at":"2026-12-26T11:24:34.789Z","session":"wc-d120a37ee364-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"d120a37ee364","at":"2026-12-26T11:24:34.789Z","session":"wc-d120a37ee364-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"d120a37ee364","at":"2026-12-26T11:54:34.789Z","session":"wc-d120a37ee364-worker","reason":"queue","step":1,"outcome":"reminded"}
# stall {"thread":"d120a37ee364","at":"2026-12-26T11:55:04.789Z","session":"wc-d120a37ee364-lead","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"d120a37ee364","at":"2026-12-26T12:24:34.789Z","session":"wc-d120a37ee364-worker","reason":"queue","step":1,"outcome":"reminded"}
# stall {"thread":"d120a37ee364","at":"2026-12-26T12:54:34.789Z","session":"wc-d120a37ee364-worker","reason":"queue","step":1,"outcome":"reminded"}
# stall {"thread":"d120a37ee364","at":"2026-12-26T13:24:34.789Z","session":"wc-d120a37ee364-worker","reason":"queue","step":1,"outcome":"reminded"}
# Subtest: joined old machine without activity keeps the helper and reminds both supervisors
ok 84 - joined old machine without activity keeps the helper and reminds both supervisors
  ---
  duration_ms: 18812.486278
  type: 'test'
  ...
# stall {"thread":"3e1291747e42","at":"2026-12-26T11:26:53.708Z","session":"wc-3e1291747e42-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"3e1291747e42","at":"2026-12-26T11:26:53.708Z","session":"wc-3e1291747e42-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"3e1291747e42","at":"2026-12-26T11:31:53.709Z","session":"wc-3e1291747e42-worker","reason":"queue","step":2,"outcome":"pending"}
# stall {"thread":"3e1291747e42","at":"2026-12-26T11:31:53.709Z","session":"wc-3e1291747e42-worker","reason":"queue","step":2,"outcome":"cleared","cause":"ended"}
# Subtest: joined native accepted input waits for a start
ok 85 - joined native accepted input waits for a start
  ---
  duration_ms: 2672.732962
  type: 'test'
  ...
# stall {"thread":"98f9956df797","at":"2026-12-26T11:26:56.384Z","session":"wc-98f9956df797-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"98f9956df797","at":"2026-12-26T11:26:56.384Z","session":"wc-98f9956df797-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"98f9956df797","at":"2026-12-26T11:33:56.390Z","session":"wc-98f9956df797-worker","reason":"queue","step":2,"outcome":"pending"}
# stall {"thread":"98f9956df797","at":"2026-12-26T11:33:56.390Z","session":"wc-98f9956df797-worker","reason":"queue","step":2,"outcome":"cleared","cause":"ended"}
# Subtest: joined native accepted input waits for a start and a provider event moves the stop window
ok 86 - joined native accepted input waits for a start and a provider event moves the stop window
  ---
  duration_ms: 2957.230922
  type: 'test'
  ...
1..86
# tests 86
# suites 0
# pass 86
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 62644.532953
```

### `real-stop.log`

Command: `node --test --test-name-pattern='joined (ignored Enter remains|agent redraw|failed pane read)' viewer/test/app-message-start.test.js`

```text
exit 0
TAP version 13
# stall {"thread":"ac4b2472e6ec","at":"2026-12-26T11:25:18.883Z","session":"wc-ac4b2472e6ec-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"ac4b2472e6ec","at":"2026-12-26T11:25:18.883Z","session":"wc-ac4b2472e6ec-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"ac4b2472e6ec","at":"2026-12-26T11:30:18.884Z","session":"wc-ac4b2472e6ec-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"ac4b2472e6ec","at":"2026-12-26T11:30:18.884Z","session":"wc-ac4b2472e6ec-worker","reason":"queue","step":2,"outcome":"stopped"}
# Subtest: joined ignored Enter remains inactive and the helper is stopped with private recovery
ok 1 - joined ignored Enter remains inactive and the helper is stopped with private recovery
  ---
  duration_ms: 6104.507788
  type: 'test'
  ...
# stall {"thread":"6abb0762f6be","at":"2026-12-26T11:25:24.986Z","session":"wc-6abb0762f6be-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"6abb0762f6be","at":"2026-12-26T11:25:24.986Z","session":"wc-6abb0762f6be-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"6abb0762f6be","at":"2026-12-26T11:32:24.987Z","session":"wc-6abb0762f6be-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"6abb0762f6be","at":"2026-12-26T11:32:24.987Z","session":"wc-6abb0762f6be-worker","reason":"queue","step":2,"outcome":"stopped"}
# Subtest: joined agent redraw restarts the helper stop window
ok 2 - joined agent redraw restarts the helper stop window
  ---
  duration_ms: 6555.144668
  type: 'test'
  ...
# stall {"thread":"d2510f0156a7","at":"2026-12-26T11:25:31.541Z","session":"wc-d2510f0156a7-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"d2510f0156a7","at":"2026-12-26T11:25:31.541Z","session":"wc-d2510f0156a7-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"d2510f0156a7","at":"2026-12-26T11:32:31.542Z","session":"wc-d2510f0156a7-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"d2510f0156a7","at":"2026-12-26T11:32:31.542Z","session":"wc-d2510f0156a7-worker","reason":"queue","step":2,"outcome":"stopped"}
# Subtest: joined failed pane read restarts the helper stop window
ok 3 - joined failed pane read restarts the helper stop window
  ---
  duration_ms: 5979.984391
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
# duration_ms 18844.861647
```

### `bounded.log`

Command: `node --test --test-name-pattern='joined (Enter retry schedule|old machine)' viewer/test/app-message-start.test.js`

```text
exit 0
TAP version 13
# stall {"thread":"8bc89484ec2d","at":"2026-12-26T11:26:28.133Z","session":"wc-8bc89484ec2d-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"8bc89484ec2d","at":"2026-12-26T11:26:28.133Z","session":"wc-8bc89484ec2d-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"fb18e94881b6","at":"2026-12-26T11:26:30.711Z","session":"wc-fb18e94881b6-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"fb18e94881b6","at":"2026-12-26T11:26:30.711Z","session":"wc-fb18e94881b6-worker","reason":"queue","step":1,"outcome":"told"}
# Subtest: joined Enter retry schedule survives a hub reload after five minutes
ok 1 - joined Enter retry schedule survives a hub reload after five minutes
  ---
  duration_ms: 4581.565587
  type: 'test'
  ...
# stall {"thread":"56094cbd751c","at":"2026-12-26T11:26:32.630Z","session":"wc-56094cbd751c-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"56094cbd751c","at":"2026-12-26T11:26:32.630Z","session":"wc-56094cbd751c-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"56094cbd751c","at":"2026-12-26T11:56:32.630Z","session":"wc-56094cbd751c-worker","reason":"queue","step":1,"outcome":"reminded"}
# stall {"thread":"56094cbd751c","at":"2026-12-26T12:26:31.630Z","session":"wc-56094cbd751c-lead","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"56094cbd751c","at":"2026-12-26T12:26:32.630Z","session":"wc-56094cbd751c-worker","reason":"queue","step":1,"outcome":"reminded"}
# stall {"thread":"56094cbd751c","at":"2026-12-26T12:56:32.630Z","session":"wc-56094cbd751c-worker","reason":"queue","step":1,"outcome":"reminded"}
# stall {"thread":"56094cbd751c","at":"2026-12-26T13:26:32.630Z","session":"wc-56094cbd751c-worker","reason":"queue","step":1,"outcome":"reminded"}
# Subtest: joined old machine without activity keeps the helper and reminds both supervisors
ok 2 - joined old machine without activity keeps the helper and reminds both supervisors
  ---
  duration_ms: 1582.533174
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
# duration_ms 6361.959654
```

### `assertions.log`

Command: `node --test --test-name-pattern='joined (post-paste busy|ignored Enter remains|old machine)' viewer/test/app-message-start.test.js`

```text
exit 0
TAP version 13
# Subtest: joined post-paste busy screen retains custody until one Enter starts the message
ok 1 - joined post-paste busy screen retains custody until one Enter starts the message
  ---
  duration_ms: 245.387994
  type: 'test'
  ...
# stall {"thread":"50b2aff87a75","at":"2026-12-26T11:27:07.397Z","session":"wc-50b2aff87a75-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"50b2aff87a75","at":"2026-12-26T11:27:07.397Z","session":"wc-50b2aff87a75-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"50b2aff87a75","at":"2026-12-26T11:32:07.398Z","session":"wc-50b2aff87a75-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"50b2aff87a75","at":"2026-12-26T11:32:07.398Z","session":"wc-50b2aff87a75-worker","reason":"queue","step":2,"outcome":"stopped"}
# Subtest: joined ignored Enter remains inactive and the helper is stopped with private recovery
ok 2 - joined ignored Enter remains inactive and the helper is stopped with private recovery
  ---
  duration_ms: 3501.00329
  type: 'test'
  ...
# stall {"thread":"c4748bffe4bb","at":"2026-12-26T11:27:10.898Z","session":"wc-c4748bffe4bb-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"c4748bffe4bb","at":"2026-12-26T11:27:10.898Z","session":"wc-c4748bffe4bb-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"c4748bffe4bb","at":"2026-12-26T11:57:10.898Z","session":"wc-c4748bffe4bb-worker","reason":"queue","step":1,"outcome":"reminded"}
# stall {"thread":"c4748bffe4bb","at":"2026-12-26T12:27:09.898Z","session":"wc-c4748bffe4bb-lead","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"c4748bffe4bb","at":"2026-12-26T12:27:10.898Z","session":"wc-c4748bffe4bb-worker","reason":"queue","step":1,"outcome":"reminded"}
# stall {"thread":"c4748bffe4bb","at":"2026-12-26T12:57:10.898Z","session":"wc-c4748bffe4bb-worker","reason":"queue","step":1,"outcome":"reminded"}
# stall {"thread":"c4748bffe4bb","at":"2026-12-26T13:27:10.898Z","session":"wc-c4748bffe4bb-worker","reason":"queue","step":1,"outcome":"reminded"}
# Subtest: joined old machine without activity keeps the helper and reminds both supervisors
ok 3 - joined old machine without activity keeps the helper and reminds both supervisors
  ---
  duration_ms: 1462.297258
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
# duration_ms 5389.319941
```

### `required-last.log`

Command: `cd viewer && node --test test/app-message-start-core.test.js test/app-message-start-recovery.test.js test/app-message-start.test.js test/app-lead-messages.test.js`

```text
exit 0
# stall {"thread":"b1ed4e07583b","at":"2026-12-26T11:27:26.098Z","session":"wc-b1ed4e07583b-worker","reason":"draft","step":0,"outcome":"reported"}
# stall {"thread":"b1ed4e07583b","at":"2026-12-26T11:27:26.098Z","session":"wc-b1ed4e07583b-worker","reason":"draft","step":1,"outcome":"told"}
# Subtest: joined typing lease keeps a changed draft untouched and reports draft
ok 80 - joined typing lease keeps a changed draft untouched and reports draft
  ---
  duration_ms: 109.990566
  type: 'test'
  ...
# stall {"thread":"d732eb86ead6","at":"2026-12-26T11:27:26.209Z","session":"wc-d732eb86ead6-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"d732eb86ead6","at":"2026-12-26T11:27:26.209Z","session":"wc-d732eb86ead6-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"d732eb86ead6","at":"2026-12-26T11:32:26.210Z","session":"wc-d732eb86ead6-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"d732eb86ead6","at":"2026-12-26T11:32:26.210Z","session":"wc-d732eb86ead6-worker","reason":"queue","step":2,"outcome":"stopped"}
# Subtest: joined ignored Enter remains inactive and the helper is stopped with private recovery
ok 81 - joined ignored Enter remains inactive and the helper is stopped with private recovery
  ---
  duration_ms: 2882.628733
  type: 'test'
  ...
# stall {"thread":"256de19f8975","at":"2026-12-26T11:27:29.091Z","session":"wc-256de19f8975-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"256de19f8975","at":"2026-12-26T11:27:29.091Z","session":"wc-256de19f8975-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"256de19f8975","at":"2026-12-26T11:34:29.092Z","session":"wc-256de19f8975-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"256de19f8975","at":"2026-12-26T11:34:29.092Z","session":"wc-256de19f8975-worker","reason":"queue","step":2,"outcome":"stopped"}
# Subtest: joined agent redraw restarts the helper stop window
ok 82 - joined agent redraw restarts the helper stop window
  ---
  duration_ms: 3652.081211
  type: 'test'
  ...
# stall {"thread":"b1221a9db37b","at":"2026-12-26T11:27:32.743Z","session":"wc-b1221a9db37b-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"b1221a9db37b","at":"2026-12-26T11:27:32.743Z","session":"wc-b1221a9db37b-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"b1221a9db37b","at":"2026-12-26T11:34:32.744Z","session":"wc-b1221a9db37b-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"b1221a9db37b","at":"2026-12-26T11:34:32.744Z","session":"wc-b1221a9db37b-worker","reason":"queue","step":2,"outcome":"stopped"}
# Subtest: joined failed pane read restarts the helper stop window
ok 83 - joined failed pane read restarts the helper stop window
  ---
  duration_ms: 3996.97142
  type: 'test'
  ...
# stall {"thread":"7e27df619fb9","at":"2026-12-26T11:27:36.741Z","session":"wc-7e27df619fb9-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"7e27df619fb9","at":"2026-12-26T11:27:36.741Z","session":"wc-7e27df619fb9-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"7e27df619fb9","at":"2026-12-26T11:57:36.741Z","session":"wc-7e27df619fb9-worker","reason":"queue","step":1,"outcome":"reminded"}
# stall {"thread":"7e27df619fb9","at":"2026-12-26T12:27:35.741Z","session":"wc-7e27df619fb9-lead","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"7e27df619fb9","at":"2026-12-26T12:27:36.741Z","session":"wc-7e27df619fb9-worker","reason":"queue","step":1,"outcome":"reminded"}
# stall {"thread":"7e27df619fb9","at":"2026-12-26T12:57:36.741Z","session":"wc-7e27df619fb9-worker","reason":"queue","step":1,"outcome":"reminded"}
# stall {"thread":"7e27df619fb9","at":"2026-12-26T13:27:36.741Z","session":"wc-7e27df619fb9-worker","reason":"queue","step":1,"outcome":"reminded"}
# Subtest: joined old machine without activity keeps the helper and reminds both supervisors
ok 84 - joined old machine without activity keeps the helper and reminds both supervisors
  ---
  duration_ms: 1318.418304
  type: 'test'
  ...
# stall {"thread":"489cf14aab71","at":"2026-12-26T11:29:38.135Z","session":"wc-489cf14aab71-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"489cf14aab71","at":"2026-12-26T11:29:38.135Z","session":"wc-489cf14aab71-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"489cf14aab71","at":"2026-12-26T11:34:38.136Z","session":"wc-489cf14aab71-worker","reason":"queue","step":2,"outcome":"pending"}
# stall {"thread":"489cf14aab71","at":"2026-12-26T11:34:38.136Z","session":"wc-489cf14aab71-worker","reason":"queue","step":2,"outcome":"cleared","cause":"ended"}
# Subtest: joined native accepted input waits for a start
ok 85 - joined native accepted input waits for a start
  ---
  duration_ms: 1356.447913
  type: 'test'
  ...
# stall {"thread":"93013dd5d271","at":"2026-12-26T11:29:39.505Z","session":"wc-93013dd5d271-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"93013dd5d271","at":"2026-12-26T11:29:39.505Z","session":"wc-93013dd5d271-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"93013dd5d271","at":"2026-12-26T11:36:39.516Z","session":"wc-93013dd5d271-worker","reason":"queue","step":2,"outcome":"pending"}
# stall {"thread":"93013dd5d271","at":"2026-12-26T11:36:39.526Z","session":"wc-93013dd5d271-worker","reason":"queue","step":2,"outcome":"cleared","cause":"ended"}
# Subtest: joined native accepted input waits for a start and a provider event moves the stop window
ok 86 - joined native accepted input waits for a start and a provider event moves the stop window
  ---
  duration_ms: 1839.172809
  type: 'test'
  ...
1..86
# tests 86
# suites 0
# pass 86
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 19643.987547
```

### `observation-final.log`

Command: `node --test --test-name-pattern='joined (agent redraw|failed pane read)' viewer/test/app-message-start.test.js`

```text
exit 0
TAP version 13
# stall {"thread":"fdbb47f58c6e","at":"2026-12-26T11:28:03.275Z","session":"wc-fdbb47f58c6e-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"fdbb47f58c6e","at":"2026-12-26T11:28:03.275Z","session":"wc-fdbb47f58c6e-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"fdbb47f58c6e","at":"2026-12-26T11:35:03.276Z","session":"wc-fdbb47f58c6e-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"fdbb47f58c6e","at":"2026-12-26T11:35:03.276Z","session":"wc-fdbb47f58c6e-worker","reason":"queue","step":2,"outcome":"stopped"}
# Subtest: joined agent redraw restarts the helper stop window
ok 1 - joined agent redraw restarts the helper stop window
  ---
  duration_ms: 4436.926346
  type: 'test'
  ...
# stall {"thread":"900cfb48a752","at":"2026-12-26T11:28:07.711Z","session":"wc-900cfb48a752-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"900cfb48a752","at":"2026-12-26T11:28:07.711Z","session":"wc-900cfb48a752-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"900cfb48a752","at":"2026-12-26T11:35:07.712Z","session":"wc-900cfb48a752-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"900cfb48a752","at":"2026-12-26T11:35:07.712Z","session":"wc-900cfb48a752-worker","reason":"queue","step":2,"outcome":"stopped"}
# Subtest: joined failed pane read restarts the helper stop window
ok 2 - joined failed pane read restarts the helper stop window
  ---
  duration_ms: 4136.36658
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
# duration_ms 8760.631862
```

### `required-complete.log`

Command: `cd viewer && node --test test/app-message-start-core.test.js test/app-message-start-recovery.test.js test/app-message-start.test.js test/app-lead-messages.test.js`

```text
exit 0
# stall {"thread":"ab4841e76677","at":"2026-12-26T11:28:33.805Z","session":"wc-ab4841e76677-worker","reason":"draft","step":0,"outcome":"reported"}
# stall {"thread":"ab4841e76677","at":"2026-12-26T11:28:33.805Z","session":"wc-ab4841e76677-worker","reason":"draft","step":1,"outcome":"told"}
# Subtest: joined typing lease keeps a changed draft untouched and reports draft
ok 80 - joined typing lease keeps a changed draft untouched and reports draft
  ---
  duration_ms: 93.469347
  type: 'test'
  ...
# stall {"thread":"7f7d492d1dec","at":"2026-12-26T11:28:33.899Z","session":"wc-7f7d492d1dec-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"7f7d492d1dec","at":"2026-12-26T11:28:33.899Z","session":"wc-7f7d492d1dec-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"7f7d492d1dec","at":"2026-12-26T11:33:33.900Z","session":"wc-7f7d492d1dec-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"7f7d492d1dec","at":"2026-12-26T11:33:33.900Z","session":"wc-7f7d492d1dec-worker","reason":"queue","step":2,"outcome":"stopped"}
# Subtest: joined ignored Enter remains inactive and the helper is stopped with private recovery
ok 81 - joined ignored Enter remains inactive and the helper is stopped with private recovery
  ---
  duration_ms: 2915.676834
  type: 'test'
  ...
# stall {"thread":"582a1a620260","at":"2026-12-26T11:28:36.815Z","session":"wc-582a1a620260-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"582a1a620260","at":"2026-12-26T11:28:36.815Z","session":"wc-582a1a620260-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"582a1a620260","at":"2026-12-26T11:35:36.816Z","session":"wc-582a1a620260-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"582a1a620260","at":"2026-12-26T11:35:36.816Z","session":"wc-582a1a620260-worker","reason":"queue","step":2,"outcome":"stopped"}
# Subtest: joined agent redraw restarts the helper stop window
ok 82 - joined agent redraw restarts the helper stop window
  ---
  duration_ms: 3599.944435
  type: 'test'
  ...
# stall {"thread":"c00a4bbe413e","at":"2026-12-26T11:28:40.415Z","session":"wc-c00a4bbe413e-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"c00a4bbe413e","at":"2026-12-26T11:28:40.415Z","session":"wc-c00a4bbe413e-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"c00a4bbe413e","at":"2026-12-26T11:35:40.416Z","session":"wc-c00a4bbe413e-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"c00a4bbe413e","at":"2026-12-26T11:35:40.416Z","session":"wc-c00a4bbe413e-worker","reason":"queue","step":2,"outcome":"stopped"}
# Subtest: joined failed pane read restarts the helper stop window
ok 83 - joined failed pane read restarts the helper stop window
  ---
  duration_ms: 3723.375856
  type: 'test'
  ...
# stall {"thread":"d5b3d54d2699","at":"2026-12-26T11:28:44.138Z","session":"wc-d5b3d54d2699-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"d5b3d54d2699","at":"2026-12-26T11:28:44.138Z","session":"wc-d5b3d54d2699-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"d5b3d54d2699","at":"2026-12-26T11:58:44.138Z","session":"wc-d5b3d54d2699-worker","reason":"queue","step":1,"outcome":"reminded"}
# stall {"thread":"d5b3d54d2699","at":"2026-12-26T12:28:43.138Z","session":"wc-d5b3d54d2699-lead","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"d5b3d54d2699","at":"2026-12-26T12:28:44.138Z","session":"wc-d5b3d54d2699-worker","reason":"queue","step":1,"outcome":"reminded"}
# stall {"thread":"d5b3d54d2699","at":"2026-12-26T12:58:44.138Z","session":"wc-d5b3d54d2699-worker","reason":"queue","step":1,"outcome":"reminded"}
# stall {"thread":"d5b3d54d2699","at":"2026-12-26T13:28:44.138Z","session":"wc-d5b3d54d2699-worker","reason":"queue","step":1,"outcome":"reminded"}
# Subtest: joined old machine without activity keeps the helper and reminds both supervisors
ok 84 - joined old machine without activity keeps the helper and reminds both supervisors
  ---
  duration_ms: 840.360006
  type: 'test'
  ...
# stall {"thread":"3f80aa905af2","at":"2026-12-26T11:30:45.039Z","session":"wc-3f80aa905af2-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"3f80aa905af2","at":"2026-12-26T11:30:45.039Z","session":"wc-3f80aa905af2-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"3f80aa905af2","at":"2026-12-26T11:35:45.040Z","session":"wc-3f80aa905af2-worker","reason":"queue","step":2,"outcome":"pending"}
# stall {"thread":"3f80aa905af2","at":"2026-12-26T11:35:45.040Z","session":"wc-3f80aa905af2-worker","reason":"queue","step":2,"outcome":"cleared","cause":"ended"}
# Subtest: joined native accepted input waits for a start
ok 85 - joined native accepted input waits for a start
  ---
  duration_ms: 657.918478
  type: 'test'
  ...
# stall {"thread":"c9bcaf9936fc","at":"2026-12-26T11:30:45.696Z","session":"wc-c9bcaf9936fc-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"c9bcaf9936fc","at":"2026-12-26T11:30:45.696Z","session":"wc-c9bcaf9936fc-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"c9bcaf9936fc","at":"2026-12-26T11:37:45.702Z","session":"wc-c9bcaf9936fc-worker","reason":"queue","step":2,"outcome":"pending"}
# stall {"thread":"c9bcaf9936fc","at":"2026-12-26T11:37:45.702Z","session":"wc-c9bcaf9936fc-worker","reason":"queue","step":2,"outcome":"cleared","cause":"ended"}
# Subtest: joined native accepted input waits for a start and a provider event moves the stop window
ok 86 - joined native accepted input waits for a start and a provider event moves the stop window
  ---
  duration_ms: 754.129239
  type: 'test'
  ...
1..86
# tests 86
# suites 0
# pass 86
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 16922.358886
```

### `picker-viewer-final.log`

Command: `node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node -- viewer/test/app-message-start-core.test.js viewer/test/app-message-start.test.js`

```text
exit 0
[cache] viewer-node: 1/2 cached (~0.3s CPU saved), 1 to run
  PASS viewer/test/app-message-start.test.js (18.3s) [1/1]
[cache] viewer-node: 1 passed, 0 failed, 1 cached
```
