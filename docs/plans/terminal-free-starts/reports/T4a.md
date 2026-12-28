# T4a — hub refusals and lead start record

Base: `fdb6309d1`. The lead resolved the retry instruction conflict; the final code commit is `d12a000c2`.

## Work

| Item | Implementation |
|---|---|
| 1 | `viewer/app/state.js:21` defines `refusal`, with the shared marked-4xx predicate at `:28`. |
| 2 | `viewer/app/routes.js:144`, `:1189`, `:1229`, `:1242`, `:1246` and `viewer/server.js:2234` carry it; `viewer/app/machine-client.js:94` filters the machine response; `viewer/app/sessions.js:1451`, `:1480`, `:5034` retain it for definitely finished bound attempts. Split waits keep the generic unanswered error at `viewer/app/sessions.js:648`, `:1469`. |
| 3 | Complete marked producer list is below; checks after a possible effect are audited separately. |
| 4 | `viewer/app/sessions.js:1386` queues the first message, `:1389` marks the ordinary lead, and `:1390` saves both; `:1449`, `:1479`, `:1486`, `:824`, `:687`, `:709`, `:745` clear it on definite paths. `:1465` and `:1475` keep uncertainty. |
| 5 | `viewer/app/sessions.js:5494` clears the mark when the existing roster finds a lead. The missing roster path is the existing ending path at `viewer/app/sessions.js:5560`. |
| 6 | `viewer/app/sessions.js:1252` keeps the first entry in an account wait without putting it in `pending_start`; `:1379` excludes it from a frozen split request, `:1385` queues it for a launch, and `:1520` wakes ordinary delivery. |
| 7 | `viewer/app/sessions.js:388` projects the session with `start_unconfirmed` intact while removing token and pending bodies; `:412` removes the private first-message tracking id. |

## Marked producers

- `viewer/app/follow-through.js:204`, `:214`, `:216`: stale or absent proof and wrong lead.
- `viewer/app/follow-through-consent.js:749`: missing linked round card, only without a simultaneous consent classification.
- `viewer/app/cards.js:307`, `:344`, `:347`, `:350`, `:355`, `:358`, `:379`, `:385`, `:389`: special-session and follow-update permissions, lesson permission, card validation, and planning permission. The Done-card branches are unmarked because hub intake may have settled a branch first.
- `viewer/app/sessions.js:1137`, `:1138`, `:1162`, `:1166`, `:1168`: pending round and base switch, missing post-verification card, archived thread and invalid role. The latter three are marked only if branch settlement could not have run.
- `viewer/app/sessions.js:4948`, `:4952`, `:4959`, `:4962`, `:4965`, `:4967`, `:5001`, `:5002`, `:5005`, `:5010`, `:5011`, `:5013`, `:5016`, `:5017`, `:5028`, `:5032`, `:5033`, `:5036`, `:5043`, `:5046`, `:5049`: start permissions and request/attempt/comparison checks, before any launch or save on these paths. The mixed start/stop gates at `:4948`, `:4952`, `:4965` and `:4967` mark start only.

## Unmarked start checks and effect audit

- `viewer/app/sessions.js:1213`: stale binding can follow a saved branch settlement or project guard. `:1225`: conflicting build binding can follow those operations and waiting-build checks. `:1272` and `:1278`: placement already records the selected account. `:1284`: the hub has sent a handoff kill before checking its result.
- `viewer/app/sessions.js:1128` (`bindComparisonChild`) is deliberately unmarked: fresh placement can save `usage.last_chosen` before it throws; a waiting re-entry can have other prior effects. In contrast, the marked comparison-plan check at `:5033` and the replacement-task check at `:5043` occur in `sessionRequest` before `startSession` or any save; `comparison-replacement.js` `guardLaunch` is a read-only check before these and is itself left unmarked.
- `viewer/app/sessions.js:5040` leaves an ambiguous historical attempt unmarked because the previous launch might have happened. The other literal 4xx throws in `sessionRequest` at `:4944`, `:4956`, `:4972`, `:4976` are unsupported, stop-only, history-only, or leads-only actions, not start checks.
- `viewer/app/sessions.js:191`, `:200`, `:201`, `:463`, `:464`, `:468`, `:879`, `:937`, `:951`, `:981`, `:988`, `:1107`, `:1109`, `:1115`, `:1119`, `:1121` are shared model, effort, tier, placement, preflight and build checks. Branch reconciliation can save/send, settings loading can save a migration, and placement can save account choice before these checks; they remain unmarked. Missing-post-verification, archive and role checks at `:1162`, `:1166`, `:1168` use `appError` if branch settlement may already have happened.
- `viewer/app/cards.js:358` leaves invalid Done unmarked because `hub.acceptCard` can save and send branch settlement before calling cards; `viewer/test/app-follow-through-consent.test.js:1192` demonstrates that path.

## Tests

| Number | Evidence |
|---|---|
| 1 | `viewer/test/app-follow-through.test.js:591`: real hub HTTP, outer and local handlers, marked and ordinary 4xx, marked machine 500 yielding generic 503; direct marked-500 body filter at the same test. |
| 2 | `viewer/test/app-machines.test.js:207`: machine HTTP 422/409/500. |
| 3 | Missing proof `viewer/test/app-follow-through.test.js:310`; stale proof `viewer/test/app-follow-through-consent.test.js:316`; round linked card `:1093`; card validation and permission `:1181`; start checks `viewer/test/app-new-thread.test.js:734` and HTTP permission `viewer/test/app-follow-through.test.js:601`. Each checks saved state. |
| 4 | `viewer/test/app-new-thread.test.js:823` reads disk inside the fake machine handler; `:687` checks all launch cases and public projection. |
| 5 | `viewer/test/app-new-thread.test.js:687` tests success, definite 4xx, missing base, lost reply, and 500; `:823` is an actual marked machine refusal. |
| 6 | `viewer/test/app-restart-routing.test.js:791` starts a real hub request held at the machine and uses a second hub on the same state folder for listed and missing cases. |
| 7 | `viewer/test/app-new-thread.test.js:750` covers waiting, queued once, wake and one delivery. |
| 8 | `viewer/test/app-new-thread.test.js:784` compares requests with and without a first entry for helper, project lead and assistant, checking their on-disk record at the machine handler. |
| Corrections 2 | `viewer/test/app-ended.test.js:590`, `:662`, `:664` cover non-split 4xx, split 4xx, and confirmed split retirement independently. `:666` covers an ambiguous historical start. |

## Brief corrections

| Correction | Evidence |
|---|---|
| 1 | The shared 4xx predicate is `viewer/app/state.js:28`, used by `viewer/app/routes.js:145` and `viewer/app/sessions.js:1451`, `:1480`. |
| 2 | Definite resumed 4xx and retirement clear at `viewer/app/sessions.js:687`, `:709`, `:745`; separate tests at `viewer/test/app-ended.test.js:590`, `:662`, `:664`. |
| 3 | The 403 is marked at `viewer/app/sessions.js:5013` and checked over HTTP without a save at `viewer/test/app-follow-through.test.js:604`. |
| 4 | The unmarked checks and their effect audit are listed above. |
| 5 | The session-request comparison and replacement checks at `viewer/app/sessions.js:5033`, `:5043` run before any save. `bindComparisonChild` is left unmarked at `:1128`: its placement path can already save an account choice. |
| 6 | Real hub HTTP `viewer/test/app-follow-through.test.js:591`; second hub while the request is outstanding `viewer/test/app-restart-routing.test.js:791`; wait/delivery `viewer/test/app-new-thread.test.js:750`; special and helper requests `:784`; machine 422 `:823`. Machine-client tests moved to `viewer/test/app-machines.test.js:207`. |

## Retry conflict, resolved

`viewer/app/project-follow-recovery.js:919` and `:980` explicitly pass `{ retryOnTransportError: false }`. Removing that option caused `viewer/test/app-project-follow-recovery.test.js:846` and `:1617` to fail. The lead directed that the option and its check remain byte-identical to `ea8e53fbe`, and that only the earlier T4a argument at the ordinary start call be removed. `viewer/app/sessions.js:486` now matches the base function byte for byte, `viewer/app/sessions.js:1404` uses the original default call, and `git diff ea8e53fbe -- viewer/app/project-follow-recovery.js` is empty. The focused retry run below passes the project-follow and native retry tests.

## Choices

- `viewer/app/routes.js`: one `errorBody` helper serves both local catches and the outer server handler.
- `viewer/app/sessions.js`: a private first-message id tracks the queued entry through account waiting and is removed after scheduling ordinary delivery.
- `viewer/app/machine-client.js`: a transient `machine_response` flag distinguishes a real 4xx machine answer from a local preflight failure during replay; it is not public or saved.
- `viewer/app/cards.js`: invalid Done stays unmarked because intake may already have settled a branch; other permission checks mark only pre-effect cases.
- `viewer/app/sessions.js`: ambiguous historical attempts and checks after branch, placement, or settings writes stay unmarked; the role check runs before project admission to make its no-effect refusal accurate.
- `viewer/test/`: used the real hub server and the existing fake machine, plus real second-hub state reuse and deliberate mutations; used the Claude idle-start path for the account-wait delivery check.
- `viewer/app/sessions.js`: after the lead resolved the conflicting instruction, preserved the base retry option and the project-follow callers; ordinary starts use the base default.

## Validation

The earlier `http-wait` failure used a GPT lead whose role turn was still active; the corrected test uses an idle Claude lead. The initial restart fixture lacked the machine version; the second run added it. The HTTP 500 case expects 503 because a helper start with a 500 is deliberately recorded as unanswered. The broad Node run found a queue-drain timing race in the test; the final test waits for the saved drain.

The following historical checks ran before the retry correction, most recently on `4253d14bc`; the checks on final code `d12a000c2` follow them. The initial broad browser run at `d6eb91a8d` had a chat visibility failure which passed in isolation; the final broad browser run at `4253d14bc` had a last-run-file ENOENT after all board assertions passed, and the board spec passed in isolation. The final Node run has the project-follow failure described above.

`npm --prefix viewer test -- test/app-new-thread.test.js test/app-restart-routing.test.js test/app-follow-through.test.js test/app-follow-through-consent.test.js test/char-hub-dispatch.test.js` (`focused.log`)

```text
exit 0
  duration_ms: 107.083824
  type: 'test'
  ...
# Subtest: worker effort ceilings apply to every provider with effort
ok 153 - worker effort ceilings apply to every provider with effort
  ---
  duration_ms: 1451.052976
  type: 'test'
  ...
# Subtest: session model resolution uses provider cells and tier aliases
ok 154 - session model resolution uses provider cells and tier aliases
  ---
  duration_ms: 180.768247
  type: 'test'
  ...
# (node:1369936) ExperimentalWarning: The MockTimers API is an experimental feature and might change at any time
# (Use `node --trace-warnings ...` to show where the warning was created)
# Subtest: switch placement runs preflight only for GPT
ok 155 - switch placement runs preflight only for GPT
  ---
  duration_ms: 32.379174
  type: 'test'
  ...
# Subtest: five-hour-only events on a live Codex account cannot delay weekly probes or replace the snapshot
ok 156 - five-hour-only events on a live Codex account cannot delay weekly probes or replace the snapshot
  ---
  duration_ms: 14.544278
  type: 'test'
  ...
# Subtest: a probe whose account is paused or deleted during the request writes nothing
ok 157 - a probe whose account is paused or deleted during the request writes nothing
  ---
  duration_ms: 21.70644
  type: 'test'
  ...
# Subtest: a probe racing a newer snapshot keeps it even when its machine clock is slow
ok 158 - a probe racing a newer snapshot keeps it even when its machine clock is slow
  ---
  duration_ms: 17.057627
  type: 'test'
  ...
# Subtest: a probe launched where publication is disallowed stays forecast-only, and one that becomes live stays so too
ok 159 - a probe launched where publication is disallowed stays forecast-only, and one that becomes live stays so too
  ---
  duration_ms: 18.536102
  type: 'test'
  ...
# Subtest: fallback captures a fresh snapshot and hub time immediately before its request
ok 160 - fallback captures a fresh snapshot and hub time immediately before its request
  ---
  duration_ms: 9.012952
  type: 'test'
  ...
# Subtest: newer weekly usage from another machine crosses the leave threshold
ok 161 - newer weekly usage from another machine crosses the leave threshold
  ---
  duration_ms: 7.214903
  type: 'test'
  ...
# Subtest: worker effort must be a supported level and cannot exceed the manifest ceiling
ok 162 - worker effort must be a supported level and cannot exceed the manifest ceiling
  ---
  duration_ms: 245.556884
  type: 'test'
  ...
# Subtest: marked errors pass through the hub and machine client only for client refusals
ok 163 - marked errors pass through the hub and machine client only for client refusals
  ---
  duration_ms: 5.665803
  type: 'test'
  ...
1..163
# tests 163
# suites 0
# pass 163
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 14641.249136
```

`npm --prefix viewer test -- test/app-new-thread.test.js test/app-follow-through.test.js` (`http-wait.log`)

```text
exit 1
# Subtest: a multi-repository saved follow-up shows each fallback and none of the copied bases
ok 51 - a multi-repository saved follow-up shows each fallback and none of the copied bases
  ---
  duration_ms: 0.945683
  type: 'test'
  ...
# Subtest: a follow-up of a finished round uses the bases saved with that round
ok 52 - a follow-up of a finished round uses the bases saved with that round
  ---
  duration_ms: 0.327888
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38397
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=17 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=14 outcome=terminal-refusal
# Subtest: C1: through the real hub and machine, a deleted branch keeps the thread, and another pick starts it with its message once
ok 53 - C1: through the real hub and machine, a deleted branch keeps the thread, and another pick starts it with its message once
  ---
  duration_ms: 3725.233164
  type: 'test'
  ...
# Subtest: an open saved idea updates when the project setting or the base of its parent changes
ok 54 - an open saved idea updates when the project setting or the base of its parent changes
  ---
  duration_ms: 31.474772
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41845
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=90 outcome=terminal-refusal
# Subtest: C1: a multi-repository start names the repository whose branch is gone, and only that pick is replaced
ok 55 - C1: a multi-repository start names the repository whose branch is gone, and only that pick is replaced
  ---
  duration_ms: 2406.974636
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41943
# Subtest: through the real hub and machine, a renamed default is what a new thread records and a worker start keeps
ok 56 - through the real hub and machine, a renamed default is what a new thread records and a worker start keeps
  ---
  duration_ms: 2853.641773
  type: 'test'
  ...
# Subtest: lead start saves its message and uncertainty before dispatch and clears on a definite result
ok 57 - lead start saves its message and uncertainty before dispatch and clears on a definite result
  ---
  duration_ms: 145.89639
  type: 'test'
  ...
# Subtest: a start rejected before launch does not save a session
ok 58 - a start rejected before launch does not save a session
  ---
  duration_ms: 3.049518
  type: 'test'
  ...
# Subtest: first message waits with the account and is delivered once after the start
not ok 59 - first message waits with the account and is delivered once after the start
  ---
  duration_ms: 5192.081567
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w44/viewer/test/app-new-thread.test.js:745:1'
  failureType: 'testCodeFailure'
  error: 'Timed out waiting for first message delivery'
  code: 'ERR_TEST_FAILURE'
  stack: |-
    waitForHubEffect (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w44/viewer/test/helpers/app.js:158:9)
    async /home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w44/viewer/test/app-new-thread.test.js:766:7
    async withContext (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w44/viewer/test/app-new-thread.test.js:15:9)
    async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w44/viewer/test/app-new-thread.test.js:751:3)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
1..59
# tests 59
# suites 0
# pass 58
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 19625.982891
```

`npm --prefix viewer test -- test/app-new-thread.test.js test/app-follow-through.test.js` (`http-wait-retry.log`)

```text
exit 0
ok 49 - an unreachable GitHub is kept as its own message, and a retry that fails otherwise stays retryable
  ---
  duration_ms: 401.063195
  type: 'test'
  ...
# Subtest: the public thread carries the base, the pick and the fallback so pages never work it out
ok 50 - the public thread carries the base, the pick and the fallback so pages never work it out
  ---
  duration_ms: 348.733364
  type: 'test'
  ...
# Subtest: a multi-repository saved follow-up shows each fallback and none of the copied bases
ok 51 - a multi-repository saved follow-up shows each fallback and none of the copied bases
  ---
  duration_ms: 0.974218
  type: 'test'
  ...
# Subtest: a follow-up of a finished round uses the bases saved with that round
ok 52 - a follow-up of a finished round uses the bases saved with that round
  ---
  duration_ms: 0.310726
  type: 'test'
  ...
# machine service listening on 127.0.0.1:46235
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=17 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=14 outcome=terminal-refusal
# Subtest: C1: through the real hub and machine, a deleted branch keeps the thread, and another pick starts it with its message once
ok 53 - C1: through the real hub and machine, a deleted branch keeps the thread, and another pick starts it with its message once
  ---
  duration_ms: 3746.094404
  type: 'test'
  ...
# Subtest: an open saved idea updates when the project setting or the base of its parent changes
ok 54 - an open saved idea updates when the project setting or the base of its parent changes
  ---
  duration_ms: 34.518899
  type: 'test'
  ...
# machine service listening on 127.0.0.1:45621
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=85 outcome=terminal-refusal
# Subtest: C1: a multi-repository start names the repository whose branch is gone, and only that pick is replaced
ok 55 - C1: a multi-repository start names the repository whose branch is gone, and only that pick is replaced
  ---
  duration_ms: 2414.481321
  type: 'test'
  ...
# machine service listening on 127.0.0.1:37657
# Subtest: through the real hub and machine, a renamed default is what a new thread records and a worker start keeps
ok 56 - through the real hub and machine, a renamed default is what a new thread records and a worker start keeps
  ---
  duration_ms: 2852.466206
  type: 'test'
  ...
# Subtest: lead start saves its message and uncertainty before dispatch and clears on a definite result
ok 57 - lead start saves its message and uncertainty before dispatch and clears on a definite result
  ---
  duration_ms: 34.647715
  type: 'test'
  ...
# Subtest: a start rejected before launch does not save a session
ok 58 - a start rejected before launch does not save a session
  ---
  duration_ms: 3.164908
  type: 'test'
  ...
# Subtest: first message waits with the account and is delivered once after the start
ok 59 - first message waits with the account and is delivered once after the start
  ---
  duration_ms: 90.985983
  type: 'test'
  ...
1..59
# tests 59
# suites 0
# pass 59
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 14494.071167
```

`npm --prefix viewer test -- test/app-restart-routing.test.js` (`restart.log`)

```text
exit 1
  ---
  duration_ms: 0.528704
  type: 'test'
  ...
# Subtest: new messages on a replacement lead never hold back a later result
ok 15 - new messages on a replacement lead never hold back a later result
  ---
  duration_ms: 0.224421
  type: 'test'
  ...
# Subtest: a gated restart still counts its predecessor messages and held context as inherited
ok 16 - a gated restart still counts its predecessor messages and held context as inherited
  ---
  duration_ms: 0.295266
  type: 'test'
  ...
# Subtest: input a predecessor releases late is inherited, and adoption waits for it to move
ok 17 - input a predecessor releases late is inherited, and adoption waits for it to move
  ---
  duration_ms: 0.394647
  type: 'test'
  ...
# Subtest: the first newer delivery ends the inheritance even when no turn end announced it
ok 18 - the first newer delivery ends the inheritance even when no turn end announced it
  ---
  duration_ms: 12.43319
  type: 'test'
  ...
# Subtest: pending restart guards project lead background starts and queue consolidation
ok 19 - pending restart guards project lead background starts and queue consolidation
  ---
  duration_ms: 9.975788
  type: 'test'
  ...
# Subtest: special live migration preserves open cards and annotates queued answers
ok 20 - special live migration preserves open cards and annotates queued answers
  ---
  duration_ms: 15.592529
  type: 'test'
  ...
# Subtest: pending restart skips auto-group and holds direct project lead messages
ok 21 - pending restart skips auto-group and holds direct project lead messages
  ---
  duration_ms: 21.954748
  type: 'test'
  ...
# Subtest: assistant holds a receipt through live replacement and retains open and answered cards
ok 22 - assistant holds a receipt through live replacement and retains open and answered cards
  ---
  duration_ms: 324.273898
  type: 'test'
  ...
# Subtest: project_lead holds a receipt through live replacement and retains open and answered cards
ok 23 - project_lead holds a receipt through live replacement and retains open and answered cards
  ---
  duration_ms: 70.665049
  type: 'test'
  ...
# Subtest: roster reconciliation retains first messages and settles an interrupted lead start
not ok 24 - roster reconciliation retains first messages and settles an interrupted lead start
  ---
  duration_ms: 11.716035
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w44/viewer/test/app-restart-routing.test.js:791:1'
  failureType: 'unhandledRejection'
  error: 'machine service out of date'
  code: 'ERR_TEST_FAILURE'
  stack: |-
    appError (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w44/viewer/app/state.js:16:17)
    Object.startSession (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w44/viewer/app/sessions.js:1271:55)
  ...
1..24
# tests 24
# suites 0
# pass 23
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 803.23608
```

`npm --prefix viewer test -- test/app-restart-routing.test.js` (`restart-retry.log`)

```text
exit 0
  ---
  duration_ms: 0.430195
  type: 'test'
  ...
# Subtest: only the current live lead reads, closes or supersedes a draft after succession
ok 14 - only the current live lead reads, closes or supersedes a draft after succession
  ---
  duration_ms: 0.538302
  type: 'test'
  ...
# Subtest: new messages on a replacement lead never hold back a later result
ok 15 - new messages on a replacement lead never hold back a later result
  ---
  duration_ms: 0.229951
  type: 'test'
  ...
# Subtest: a gated restart still counts its predecessor messages and held context as inherited
ok 16 - a gated restart still counts its predecessor messages and held context as inherited
  ---
  duration_ms: 0.304924
  type: 'test'
  ...
# Subtest: input a predecessor releases late is inherited, and adoption waits for it to move
ok 17 - input a predecessor releases late is inherited, and adoption waits for it to move
  ---
  duration_ms: 0.429083
  type: 'test'
  ...
# Subtest: the first newer delivery ends the inheritance even when no turn end announced it
ok 18 - the first newer delivery ends the inheritance even when no turn end announced it
  ---
  duration_ms: 12.532261
  type: 'test'
  ...
# Subtest: pending restart guards project lead background starts and queue consolidation
ok 19 - pending restart guards project lead background starts and queue consolidation
  ---
  duration_ms: 8.413362
  type: 'test'
  ...
# Subtest: special live migration preserves open cards and annotates queued answers
ok 20 - special live migration preserves open cards and annotates queued answers
  ---
  duration_ms: 18.768539
  type: 'test'
  ...
# Subtest: pending restart skips auto-group and holds direct project lead messages
ok 21 - pending restart skips auto-group and holds direct project lead messages
  ---
  duration_ms: 20.590631
  type: 'test'
  ...
# Subtest: assistant holds a receipt through live replacement and retains open and answered cards
ok 22 - assistant holds a receipt through live replacement and retains open and answered cards
  ---
  duration_ms: 321.271604
  type: 'test'
  ...
# Subtest: project_lead holds a receipt through live replacement and retains open and answered cards
ok 23 - project_lead holds a receipt through live replacement and retains open and answered cards
  ---
  duration_ms: 68.315053
  type: 'test'
  ...
# stall {"thread":"tttttttttttt","at":"2026-12-27T22:14:25.944Z","session":"wc-tttttttttttt-lead","reason":"ended","step":0,"outcome":"reported"}
# Subtest: roster reconciliation retains first messages and settles an interrupted lead start
ok 24 - roster reconciliation retains first messages and settles an interrupted lead start
  ---
  duration_ms: 45.046977
  type: 'test'
  ...
1..24
# tests 24
# suites 0
# pass 24
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 828.193066
```

`npm --prefix viewer test -- test/app-new-thread.test.js test/app-machines.test.js` (`special.log`)

```text
exit 0
ok 33 - the public thread carries the base, the pick and the fallback so pages never work it out
  ---
  duration_ms: 361.351451
  type: 'test'
  ...
# Subtest: a multi-repository saved follow-up shows each fallback and none of the copied bases
ok 34 - a multi-repository saved follow-up shows each fallback and none of the copied bases
  ---
  duration_ms: 0.918892
  type: 'test'
  ...
# Subtest: a follow-up of a finished round uses the bases saved with that round
ok 35 - a follow-up of a finished round uses the bases saved with that round
  ---
  duration_ms: 0.317078
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40529
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=17 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=14 outcome=terminal-refusal
# Subtest: C1: through the real hub and machine, a deleted branch keeps the thread, and another pick starts it with its message once
ok 36 - C1: through the real hub and machine, a deleted branch keeps the thread, and another pick starts it with its message once
  ---
  duration_ms: 3764.112094
  type: 'test'
  ...
# Subtest: an open saved idea updates when the project setting or the base of its parent changes
ok 37 - an open saved idea updates when the project setting or the base of its parent changes
  ---
  duration_ms: 31.394288
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33521
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=84 outcome=terminal-refusal
# Subtest: C1: a multi-repository start names the repository whose branch is gone, and only that pick is replaced
ok 38 - C1: a multi-repository start names the repository whose branch is gone, and only that pick is replaced
  ---
  duration_ms: 2406.75805
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41551
# Subtest: through the real hub and machine, a renamed default is what a new thread records and a worker start keeps
ok 39 - through the real hub and machine, a renamed default is what a new thread records and a worker start keeps
  ---
  duration_ms: 2899.890513
  type: 'test'
  ...
# Subtest: lead start saves its message and uncertainty before dispatch and clears on a definite result
ok 40 - lead start saves its message and uncertainty before dispatch and clears on a definite result
  ---
  duration_ms: 146.539841
  type: 'test'
  ...
# Subtest: a start rejected before launch does not save a session
ok 41 - a start rejected before launch does not save a session
  ---
  duration_ms: 3.679695
  type: 'test'
  ...
# Subtest: first message waits with the account and is delivered once after the start
ok 42 - first message waits with the account and is delivered once after the start
  ---
  duration_ms: 87.277344
  type: 'test'
  ...
# Subtest: helper, project lead and assistant starts keep their existing request and no uncertainty mark
ok 43 - helper, project lead and assistant starts keep their existing request and no uncertainty mark
  ---
  duration_ms: 287.563714
  type: 'test'
  ...
1..43
# tests 43
# suites 0
# pass 43
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 14863.5438
```

`npm --prefix viewer test -- test/app-ended.test.js` (`resume.log`)

```text
exit 0
  ---
  duration_ms: 66.767496
  type: 'test'
  ...
# Subtest: a worker that died is recorded when the thread becomes busy during the saved read
ok 6 - a worker that died is recorded when the thread becomes busy during the saved read
  ---
  duration_ms: 54.882769
  type: 'test'
  ...
# Subtest: a worker that died is recorded when the thread becomes busy during the roster read
ok 7 - a worker that died is recorded when the thread becomes busy during the roster read
  ---
  duration_ms: 51.871735
  type: 'test'
  ...
# stall {"thread":"b8a6ca0e2b27","at":"2026-12-27T22:16:13.188Z","session":"wc-b8a6ca0e2b27-lead","reason":"ended","step":0,"outcome":"reported"}
# Subtest: a pending post-verification cancellation does not take a busy thread's roster check
ok 8 - a pending post-verification cancellation does not take a busy thread's roster check
  ---
  duration_ms: 48.184545
  type: 'test'
  ...
# Subtest: a busy thread whose agents all run does not hold up the roster poll
ok 9 - a busy thread whose agents all run does not hold up the roster poll
  ---
  duration_ms: 40.008817
  type: 'test'
  ...
# Subtest: a session the machine could not check stays live; one gone from tmux ends
ok 10 - a session the machine could not check stays live; one gone from tmux ends
  ---
  duration_ms: 829.267521
  type: 'test'
  ...
# Subtest: --replaces is refused while the old worker still runs in tmux
ok 11 - --replaces is refused while the old worker still runs in tmux
  ---
  duration_ms: 845.732282
  type: 'test'
  ...
# Subtest: session lifecycle scrubs pending_initial, keeps live/waiting/unanswered payloads, compacts terminal/archived, and cleans up on delete
ok 12 - session lifecycle scrubs pending_initial, keeps live/waiting/unanswered payloads, compacts terminal/archived, and cleans up on delete
  ---
  duration_ms: 876.394148
  type: 'test'
  ...
# Subtest: live restart omits machine pending_initial on replacement adoption and retains recovery_start inputs
ok 13 - live restart omits machine pending_initial on replacement adoption and retains recovery_start inputs
  ---
  duration_ms: 202.934891
  type: 'test'
  ...
# Subtest: startOnMachine sanitizes pending_initial across startSession and resumeUnanswered without mutating machine session object
ok 14 - startOnMachine sanitizes pending_initial across startSession and resumeUnanswered without mutating machine session object
  ---
  duration_ms: 169.215883
  type: 'test'
  ...
# Subtest: definite refusal while replaying an unanswered lead clears its uncertainty
ok 15 - definite refusal while replaying an unanswered lead clears its uncertainty
  ---
  duration_ms: 3.966135
  type: 'test'
  ...
# Subtest: a split lead clears uncertainty on a definite refusal or a retirement receipt
ok 16 - a split lead clears uncertainty on a definite refusal or a retirement receipt
  ---
  duration_ms: 119.053747
  type: 'test'
  ...
1..16
# tests 16
# suites 0
# pass 16
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 5277.488
```

`npm --prefix viewer test -- test/app-follow-through-consent.test.js` (`consent.log`)

```text
exit 0
ok 53 - an import from a finished round is not used for current PR lookup
  ---
  duration_ms: 1.476742
  type: 'test'
  ...
# Subtest: round evidence requires a started round and the linked card of its work type
ok 54 - round evidence requires a started round and the linked card of its work type
  ---
  duration_ms: 3.102229
  type: 'test'
  ...
# Subtest: round 2 fix completes with its linked Done after round 1 merged
ok 55 - round 2 fix completes with its linked Done after round 1 merged
  ---
  duration_ms: 2.491898
  type: 'test'
  ...
# Subtest: round 1 Done cannot prove the round 2 fix
ok 56 - round 1 Done cannot prove the round 2 fix
  ---
  duration_ms: 4.581325
  type: 'test'
  ...
# Subtest: round instructions quote the decided scope and encode its original data
ok 57 - round instructions quote the decided scope and encode its original data
  ---
  duration_ms: 0.416198
  type: 'test'
  ...
# Subtest: saved next round instructions use its frozen scope
ok 58 - saved next round instructions use its frozen scope
  ---
  duration_ms: 0.09916
  type: 'test'
  ...
# Subtest: merged press instructions ask the lead to choose a scope
ok 59 - merged press instructions ask the lead to choose a scope
  ---
  duration_ms: 0.12544
  type: 'test'
  ...
# Subtest: after-merge question instructions say it starts itself
ok 60 - after-merge question instructions say it starts itself
  ---
  duration_ms: 0.095142
  type: 'test'
  ...
# Subtest: started decisions continue without starting again; unrelated records have no instructions
ok 61 - started decisions continue without starting again; unrelated records have no instructions
  ---
  duration_ms: 0.077429
  type: 'test'
  ...
# Subtest: Check receipt instructions distinguish a finished round and a current unmerged Check
ok 62 - Check receipt instructions distinguish a finished round and a current unmerged Check
  ---
  duration_ms: 0.952115
  type: 'test'
  ...
# Subtest: a round base is checked on its question, delivered, and replaced only when missing
ok 63 - a round base is checked on its question, delivered, and replaced only when missing
  ---
  duration_ms: 20.23465
  type: 'test'
  ...
# Subtest: invalid and unauthorized cards are refused before saving
ok 64 - invalid and unauthorized cards are refused before saving
  ---
  duration_ms: 5.364396
  type: 'test'
  ...
1..64
# tests 64
# suites 0
# pass 64
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 11775.179371
```

`npm --prefix viewer test -- test/app-follow-through.test.js test/app-new-thread.test.js` (`refusals.log`)

```text
exit 0
ok 51 - a multi-repository saved follow-up shows each fallback and none of the copied bases
  ---
  duration_ms: 0.640889
  type: 'test'
  ...
# Subtest: a follow-up of a finished round uses the bases saved with that round
ok 52 - a follow-up of a finished round uses the bases saved with that round
  ---
  duration_ms: 0.301288
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44531
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=16 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=15 outcome=terminal-refusal
# Subtest: C1: through the real hub and machine, a deleted branch keeps the thread, and another pick starts it with its message once
ok 53 - C1: through the real hub and machine, a deleted branch keeps the thread, and another pick starts it with its message once
  ---
  duration_ms: 3750.63011
  type: 'test'
  ...
# Subtest: an open saved idea updates when the project setting or the base of its parent changes
ok 54 - an open saved idea updates when the project setting or the base of its parent changes
  ---
  duration_ms: 30.482701
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35321
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=89 outcome=terminal-refusal
# Subtest: C1: a multi-repository start names the repository whose branch is gone, and only that pick is replaced
ok 55 - C1: a multi-repository start names the repository whose branch is gone, and only that pick is replaced
  ---
  duration_ms: 2414.974594
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33235
# Subtest: through the real hub and machine, a renamed default is what a new thread records and a worker start keeps
ok 56 - through the real hub and machine, a renamed default is what a new thread records and a worker start keeps
  ---
  duration_ms: 2939.311336
  type: 'test'
  ...
# Subtest: lead start saves its message and uncertainty before dispatch and clears on a definite result
ok 57 - lead start saves its message and uncertainty before dispatch and clears on a definite result
  ---
  duration_ms: 34.463886
  type: 'test'
  ...
# Subtest: a start rejected before launch does not save a session
ok 58 - a start rejected before launch does not save a session
  ---
  duration_ms: 3.05597
  type: 'test'
  ...
# Subtest: first message waits with the account and is delivered once after the start
ok 59 - first message waits with the account and is delivered once after the start
  ---
  duration_ms: 94.71611
  type: 'test'
  ...
# Subtest: helper, project lead and assistant starts keep their existing request and no uncertainty mark
ok 60 - helper, project lead and assistant starts keep their existing request and no uncertainty mark
  ---
  duration_ms: 148.889391
  type: 'test'
  ...
# Subtest: a marked machine refusal clears the saved lead start
ok 61 - a marked machine refusal clears the saved lead start
  ---
  duration_ms: 66.007441
  type: 'test'
  ...
1..61
# tests 61
# suites 0
# pass 61
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 14750.381786
```

`npm --prefix viewer test -- test/app-new-thread.test.js test/app-follow-through-consent.test.js test/app-ended.test.js` (`audit.log`)

```text
exit 0
ok 106 - a follow-up of a finished round uses the bases saved with that round
  ---
  duration_ms: 0.450874
  type: 'test'
  ...
# machine service listening on 127.0.0.1:45707
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=17 outcome=terminal-refusal
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=16 outcome=terminal-refusal
# Subtest: C1: through the real hub and machine, a deleted branch keeps the thread, and another pick starts it with its message once
ok 107 - C1: through the real hub and machine, a deleted branch keeps the thread, and another pick starts it with its message once
  ---
  duration_ms: 3784.716966
  type: 'test'
  ...
# Subtest: an open saved idea updates when the project setting or the base of its parent changes
ok 108 - an open saved idea updates when the project setting or the base of its parent changes
  ---
  duration_ms: 30.996818
  type: 'test'
  ...
# machine service listening on 127.0.0.1:37685
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=91 outcome=terminal-refusal
# Subtest: C1: a multi-repository start names the repository whose branch is gone, and only that pick is replaced
ok 109 - C1: a multi-repository start names the repository whose branch is gone, and only that pick is replaced
  ---
  duration_ms: 2436.483675
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44019
# Subtest: through the real hub and machine, a renamed default is what a new thread records and a worker start keeps
ok 110 - through the real hub and machine, a renamed default is what a new thread records and a worker start keeps
  ---
  duration_ms: 2929.044939
  type: 'test'
  ...
# Subtest: lead start saves its message and uncertainty before dispatch and clears on a definite result
ok 111 - lead start saves its message and uncertainty before dispatch and clears on a definite result
  ---
  duration_ms: 33.780197
  type: 'test'
  ...
# Subtest: a start rejected before launch does not save a session
ok 112 - a start rejected before launch does not save a session
  ---
  duration_ms: 3.699033
  type: 'test'
  ...
# Subtest: first message waits with the account and is delivered once after the start
ok 113 - first message waits with the account and is delivered once after the start
  ---
  duration_ms: 91.391678
  type: 'test'
  ...
# Subtest: helper, project lead and assistant starts keep their existing request and no uncertainty mark
ok 114 - helper, project lead and assistant starts keep their existing request and no uncertainty mark
  ---
  duration_ms: 140.013934
  type: 'test'
  ...
# Subtest: a marked machine refusal clears the saved lead start
ok 115 - a marked machine refusal clears the saved lead start
  ---
  duration_ms: 71.379534
  type: 'test'
  ...
# Subtest: a start check after branch settlement does not claim nothing happened
ok 116 - a start check after branch settlement does not claim nothing happened
  ---
  duration_ms: 4.263526
  type: 'test'
  ...
1..116
# tests 116
# suites 0
# pass 116
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 14962.810154
```

`npm --prefix viewer test -- --test-name-pattern 'hub HTTP preserves|a split lead clears|invalid Done|unauthorized cards' test/app-follow-through.test.js test/app-ended.test.js test/app-follow-through-consent.test.js` (`focused-second.log`)

```text
exit 1

> agent-graph-viewer@1.0.0 test
> exec node ../test-support/viewer-node-run.js --test-name-pattern hub HTTP preserves|a split lead clears|invalid Done|unauthorized cards test/app-follow-through.test.js test/app-ended.test.js test/app-follow-through-consent.test.js

TAP version 13
# Subtest: a split lead clears uncertainty on a definite refusal
ok 1 - a split lead clears uncertainty on a definite refusal
  ---
  duration_ms: 155.914277
  type: 'test'
  ...
# Subtest: a split lead clears uncertainty when retirement is confirmed
ok 2 - a split lead clears uncertainty when retirement is confirmed
  ---
  duration_ms: 13.615539
  type: 'test'
  ...
# Subtest: invalid and unauthorized cards are refused before saving
ok 3 - invalid and unauthorized cards are refused before saving
  ---
  duration_ms: 38.86667
  type: 'test'
  ...
# Subtest: invalid Done after branch settlement does not claim nothing happened
ok 4 - invalid Done after branch settlement does not claim nothing happened
  ---
  duration_ms: 14.090419
  type: 'test'
  ...
# Subtest: hub HTTP preserves only marked client refusals through both error handlers
not ok 5 - hub HTTP preserves only marked client refusals through both error handlers
  ---
  duration_ms: 598.593146
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w44/viewer/test/app-follow-through.test.js:591:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:
    
    503 !== 500
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 500
  actual: 503
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w44/viewer/test/app-follow-through.test.js:610:12)
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async startSubtestAfterBootstrap (node:internal/test_runner/harness:296:3)
  ...
1..5
# tests 5
# suites 0
# pass 4
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 707.729041
```

`npm --prefix viewer test -- --test-name-pattern 'hub HTTP preserves|a split lead clears|invalid Done|unauthorized cards' test/app-follow-through.test.js test/app-ended.test.js test/app-follow-through-consent.test.js` (`focused-second-retry.log`)

```text
exit 0

> agent-graph-viewer@1.0.0 test
> exec node ../test-support/viewer-node-run.js --test-name-pattern hub HTTP preserves|a split lead clears|invalid Done|unauthorized cards test/app-follow-through.test.js test/app-ended.test.js test/app-follow-through-consent.test.js

TAP version 13
# Subtest: a split lead clears uncertainty on a definite refusal
ok 1 - a split lead clears uncertainty on a definite refusal
  ---
  duration_ms: 135.637204
  type: 'test'
  ...
# Subtest: a split lead clears uncertainty when retirement is confirmed
ok 2 - a split lead clears uncertainty when retirement is confirmed
  ---
  duration_ms: 11.205538
  type: 'test'
  ...
# Subtest: invalid and unauthorized cards are refused before saving
ok 3 - invalid and unauthorized cards are refused before saving
  ---
  duration_ms: 34.242452
  type: 'test'
  ...
# Subtest: invalid Done after branch settlement does not claim nothing happened
ok 4 - invalid Done after branch settlement does not claim nothing happened
  ---
  duration_ms: 13.580321
  type: 'test'
  ...
# Subtest: hub HTTP preserves only marked client refusals through both error handlers
ok 5 - hub HTTP preserves only marked client refusals through both error handlers
  ---
  duration_ms: 578.610237
  type: 'test'
  ...
1..5
# tests 5
# suites 0
# pass 5
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 683.038887
```

`npm --prefix viewer test -- --test-name-pattern 'ambiguous historical attempt|start check after branch|start rejected before launch|hub HTTP preserves' test/app-ended.test.js test/app-new-thread.test.js test/app-follow-through.test.js` (`audit-final.log`)

```text
exit 0

> agent-graph-viewer@1.0.0 test
> exec node ../test-support/viewer-node-run.js --test-name-pattern ambiguous historical attempt|start check after branch|start rejected before launch|hub HTTP preserves test/app-ended.test.js test/app-new-thread.test.js test/app-follow-through.test.js

TAP version 13
# Subtest: an ambiguous historical attempt is not a definite refusal
ok 1 - an ambiguous historical attempt is not a definite refusal
  ---
  duration_ms: 25.887768
  type: 'test'
  ...
# Subtest: hub HTTP preserves only marked client refusals through both error handlers
ok 2 - hub HTTP preserves only marked client refusals through both error handlers
  ---
  duration_ms: 564.692287
  type: 'test'
  ...
# Subtest: a start rejected before launch does not save a session
ok 3 - a start rejected before launch does not save a session
  ---
  duration_ms: 71.66304
  type: 'test'
  ...
# Subtest: a start check after branch settlement does not claim nothing happened
ok 4 - a start check after branch settlement does not claim nothing happened
  ---
  duration_ms: 7.721742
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
# duration_ms 678.492996
```

`npm --prefix viewer test -- test/app-new-thread.test.js test/app-restart-routing.test.js test/app-restart-queue.test.js test/app-durable-lead-delivery.test.js test/app-native-pilot.test.js test/app-native-special.test.js` (`required.log`)

```text
exit 0
  ---
  duration_ms: 0.532311
  type: 'test'
  ...
# Subtest: only the current live lead reads, closes or supersedes a draft after succession
ok 173 - only the current live lead reads, closes or supersedes a draft after succession
  ---
  duration_ms: 0.637422
  type: 'test'
  ...
# Subtest: new messages on a replacement lead never hold back a later result
ok 174 - new messages on a replacement lead never hold back a later result
  ---
  duration_ms: 0.270188
  type: 'test'
  ...
# Subtest: a gated restart still counts its predecessor messages and held context as inherited
ok 175 - a gated restart still counts its predecessor messages and held context as inherited
  ---
  duration_ms: 0.52661
  type: 'test'
  ...
# Subtest: input a predecessor releases late is inherited, and adoption waits for it to move
ok 176 - input a predecessor releases late is inherited, and adoption waits for it to move
  ---
  duration_ms: 0.768474
  type: 'test'
  ...
# Subtest: the first newer delivery ends the inheritance even when no turn end announced it
ok 177 - the first newer delivery ends the inheritance even when no turn end announced it
  ---
  duration_ms: 14.371639
  type: 'test'
  ...
# Subtest: pending restart guards project lead background starts and queue consolidation
ok 178 - pending restart guards project lead background starts and queue consolidation
  ---
  duration_ms: 10.116229
  type: 'test'
  ...
# Subtest: special live migration preserves open cards and annotates queued answers
ok 179 - special live migration preserves open cards and annotates queued answers
  ---
  duration_ms: 16.668053
  type: 'test'
  ...
# Subtest: pending restart skips auto-group and holds direct project lead messages
ok 180 - pending restart skips auto-group and holds direct project lead messages
  ---
  duration_ms: 25.873755
  type: 'test'
  ...
# Subtest: assistant holds a receipt through live replacement and retains open and answered cards
ok 181 - assistant holds a receipt through live replacement and retains open and answered cards
  ---
  duration_ms: 386.824216
  type: 'test'
  ...
# Subtest: project_lead holds a receipt through live replacement and retains open and answered cards
ok 182 - project_lead holds a receipt through live replacement and retains open and answered cards
  ---
  duration_ms: 79.291007
  type: 'test'
  ...
# stall {"thread":"tttttttttttt","at":"2026-12-27T22:22:54.378Z","session":"wc-tttttttttttt-lead","reason":"ended","step":0,"outcome":"reported"}
# Subtest: roster reconciliation retains first messages and settles an interrupted lead start
ok 183 - roster reconciliation retains first messages and settles an interrupted lead start
  ---
  duration_ms: 46.842995
  type: 'test'
  ...
1..183
# tests 218
# suites 0
# pass 218
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 43956.489106
```

`node test-support/pick-tests.js --base fdb6309d1` (`picker.log`)

```text
exit 0
node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node
node test-support/supervised-run.js --timeout-ms 3600000 --label viewer-browser -- node test-support/cached-run.js --suite viewer-browser
node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine -- machine/test/lead-input.test.js machine/test/name-guard.test.js machine/test/service.test.js machine/test/session-compaction.test.js machine/test/switch-http.test.js
node test-support/supervised-run.js --timeout-ms 600000 --label secret-helper -- node test-support/cached-run.js --suite secret-helper
```

`node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node` (`viewer-node.log`)

```text
exit 1
  PASS viewer/test/app-archive-confirmed-gaps.test.js (5.4s) [109/187]
  PASS viewer/test/app-project-lead-helpers.test.js (5.3s) [110/187]
  PASS viewer/test/app-project-follow-delivery.test.js (6.2s) [111/187]
  PASS viewer/test/app-archive-confirmed.test.js (5.5s) [112/187]
  PASS viewer/test/app-lead-messages.test.js (3.0s) [113/187]
  PASS viewer/test/app-thread-list.test.js (2.8s) [114/187]
  PASS viewer/test/app-internal-agents.test.js (2.2s) [115/187]
  PASS viewer/test/app-post-verify.test.js (2.9s) [116/187]
  PASS viewer/test/app-restart-queue.test.js (2.8s) [117/187]
  PASS viewer/test/app-compaction.test.js (2.3s) [118/187]
  PASS viewer/test/app-shared-tools-setting.test.js (2.6s) [119/187]
  PASS viewer/test/app-restart-routing.test.js (2.6s) [120/187]
  PASS viewer/test/app-project-delegation-ui.test.js (2.4s) [121/187]
  PASS viewer/test/theme.test.js (2.5s) [122/187]
  PASS viewer/test/background-completion.test.js (2.6s) [123/187]
  PASS viewer/test/app-repo-law.test.js (3.2s) [124/187]
  PASS viewer/test/app-comparison-workflow-integration.test.js (3.3s) [125/187]
  PASS viewer/test/app-machines.test.js (3.8s) [126/187]
  PASS viewer/test/project-lead-memory.test.js (3.6s) [127/187]
  PASS viewer/test/app-project-tools.test.js (4.2s) [128/187]
  PASS viewer/test/app-chat-codex-tail.test.js (3.5s) [129/187]
  PASS viewer/test/app-lessons-history.test.js (3.7s) [130/187]
  PASS viewer/test/app-mockup-cards.test.js (4.7s) [131/187]
  PASS viewer/test/app-message-start-recovery.test.js (4.1s) [132/187]
  PASS viewer/test/app-kimi-settings.test.js (1.5s) [133/187]
  PASS viewer/test/app-pr-ci-wait.test.js (1.5s) [134/187]
  PASS viewer/test/app-slug.test.js (1.2s) [135/187]
  PASS viewer/test/app-lead-succession-routing.test.js (1.1s) [136/187]
  PASS viewer/test/app-aside-retirement-integration.test.js (1.1s) [137/187]
  PASS viewer/test/pages-r3.test.js (1.1s) [138/187]
  PASS viewer/test/app-features.test.js (1.2s) [139/187]
  PASS viewer/test/app-comparisons.test.js (0.9s) [140/187]
  PASS viewer/test/app-merged.test.js (0.9s) [141/187]
  PASS viewer/test/app-thread-helpers.test.js (0.8s) [142/187]
  PASS viewer/test/graph-auto-layout.test.js (1.0s) [143/187]
  PASS viewer/test/app-succession-policy.test.js (0.8s) [144/187]
  PASS viewer/test/minimal-manifest.test.js (1.0s) [145/187]
  PASS viewer/test/app-try.test.js (0.8s) [146/187]
  PASS viewer/test/app-gallery-recovery.test.js (0.9s) [147/187]
  PASS viewer/test/app-kept-files.test.js (0.8s) [148/187]
  PASS viewer/test/app-codex-stop.test.js (0.9s) [149/187]
  PASS viewer/test/app-chat-tail.test.js (0.9s) [150/187]
  PASS viewer/test/background.test.js (0.8s) [151/187]
  PASS viewer/test/app-signin-diagnosis.test.js (0.9s) [152/187]
  PASS viewer/test/project-lead-handoffs.test.js (0.8s) [153/187]
  PASS viewer/test/app-permit.test.js (0.8s) [154/187]
  PASS viewer/test/app-queue-watchdog.test.js (0.9s) [155/187]
  PASS viewer/test/app-reach.test.js (1.1s) [156/187]
  PASS viewer/test/app-follow-through-quota.test.js (1.0s) [157/187]
  PASS viewer/test/app-thread-storage.test.js (0.8s) [158/187]
  PASS viewer/test/app-auto-update.test.js (1.2s) [159/187]
  PASS viewer/test/app-chat-sent.test.js (1.1s) [160/187]
  PASS viewer/test/app-lead-receipt-limits.test.js (0.9s) [161/187]
  PASS viewer/test/app-mockup-access.test.js (1.0s) [162/187]
  PASS viewer/test/app-session-history.test.js (0.5s) [163/187]
  PASS viewer/test/app-lead-list.test.js (0.5s) [164/187]
  PASS viewer/test/app-rounds.test.js (0.4s) [165/187]
  PASS viewer/test/app-openrouter-usage.test.js (0.7s) [166/187]
  PASS viewer/test/app-project-schedule.test.js (0.6s) [167/187]
  PASS viewer/test/app-comparison-verifier-delivery.test.js (0.4s) [168/187]
  PASS viewer/test/project-lead-known-paths.test.js (0.5s) [169/187]
  PASS viewer/test/app-openrouter-hub.test.js (0.5s) [170/187]
  PASS viewer/test/app-questions.test.js (0.5s) [171/187]
  PASS viewer/test/app-activity.test.js (0.6s) [172/187]
  PASS viewer/test/app-kimi-archive.test.js (0.6s) [173/187]
  PASS viewer/test/app-agents.test.js (0.8s) [174/187]
  PASS viewer/test/app-status.test.js (0.8s) [175/187]
  PASS viewer/test/app-state-queue.test.js (0.8s) [176/187]
  PASS viewer/test/app-agreed-mockups.test.js (1.0s) [177/187]
  PASS viewer/test/app-kimi-hub.test.js (0.8s) [178/187]
  PASS viewer/test/report-default.test.js (0.7s) [179/187]
  PASS viewer/test/app-thread-work.test.js (1.0s) [180/187]
  PASS viewer/test/app-check-card.test.js (1.3s) [181/187]
  PASS viewer/test/chat-search.test.js (1.1s) [182/187]
  PASS viewer/test/app-comparison-rounds.test.js (0.8s) [183/187]
  PASS viewer/test/app-comparison-results.test.js (1.1s) [184/187]
  PASS viewer/test/app-owner-normalize.test.js (0.5s) [185/187]
  PASS viewer/test/app-chat-wire.test.js (0.9s) [186/187]
  PASS viewer/test/project-memory-proof.test.js (0.8s) [187/187]
[cache] viewer-node: 185 passed, 2 failed, 27 cached
```

`npm --prefix viewer test -- test/app-project-follow-recovery.test.js` (`project-follow-alone.log`)

```text
exit 1
# Subtest: late evidence after an admitted stop with a lost reply completes the same recovery
ok 8 - late evidence after an admitted stop with a lost reply completes the same recovery
  ---
  duration_ms: 363.27395
  type: 'test'
  ...
# Subtest: stopped exact start replay holds recovery and retries only on explicit Resume
    # Subtest: stopped
    not ok 1 - stopped
      ---
      duration_ms: 374.063048
      type: 'test'
      location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w44/viewer/test/app-project-follow-recovery.test.js:1584:13'
      failureType: 'testCodeFailure'
      error: 'Missing expected rejection.'
      code: 'ERR_ASSERTION'
      name: 'AssertionError'
      operator: 'rejects'
      stack: |-
        async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w44/viewer/test/app-project-follow-recovery.test.js:1617:7)
        async Test.run (node:internal/test_runner/test:1054:7)
        async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w44/viewer/test/app-project-follow-recovery.test.js:1584:5)
        async Test.run (node:internal/test_runner/test:1054:7)
        async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
      ...
    # Subtest: ended
    not ok 2 - ended
      ---
      duration_ms: 408.624785
      type: 'test'
      location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w44/viewer/test/app-project-follow-recovery.test.js:1584:13'
      failureType: 'testCodeFailure'
      error: 'Missing expected rejection.'
      code: 'ERR_ASSERTION'
      name: 'AssertionError'
      operator: 'rejects'
      stack: |-
        async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w44/viewer/test/app-project-follow-recovery.test.js:1617:7)
        async Test.run (node:internal/test_runner/test:1054:7)
        async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w44/viewer/test/app-project-follow-recovery.test.js:1584:5)
        async Test.run (node:internal/test_runner/test:1054:7)
        async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
      ...
    # Subtest: failed
    not ok 3 - failed
      ---
      duration_ms: 402.346295
      type: 'test'
      location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w44/viewer/test/app-project-follow-recovery.test.js:1584:13'
      failureType: 'testCodeFailure'
      error: 'Missing expected rejection.'
      code: 'ERR_ASSERTION'
      name: 'AssertionError'
      operator: 'rejects'
      stack: |-
        async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w44/viewer/test/app-project-follow-recovery.test.js:1617:7)
        async Test.run (node:internal/test_runner/test:1054:7)
        async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w44/viewer/test/app-project-follow-recovery.test.js:1584:5)
        async Test.run (node:internal/test_runner/test:1054:7)
        async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
      ...
    1..3
not ok 9 - stopped exact start replay holds recovery and retries only on explicit Resume
  ---
  duration_ms: 1186.202137
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w44/viewer/test/app-project-follow-recovery.test.js:1582:1'
  failureType: 'subtestsFailed'
  error: '3 subtests failed'
  code: 'ERR_TEST_FAILURE'
  ...
1..9
# tests 12
# suites 0
# pass 7
# fail 5
# cancelled 0
# skipped 0
# todo 0
# duration_ms 5343.377392
```

`node test-support/supervised-run.js --timeout-ms 3600000 --label viewer-browser -- node test-support/cached-run.js --suite viewer-browser` (`viewer-browser.log`)

```text
exit 1
      1049 |   await expect(page.locator('#card-history-190')).toHaveCount(1);
      1050 |   await page.getByRole('button', { name: /load older/i }).click();
      1051 |   await expect(page.locator('#card-history-189')).toHaveCount(1);
        at /home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w44/viewer/test/app-chat-stability.spec.js:1048:51

    Error Context: test-results/app-chat-stability-an-anch-17565-t-after-a-multi-page-append-chromium/error-context.md

    Error Context: test-results/app-chat-stability-an-anch-17565-t-after-a-multi-page-append-chromium/error-context.md

  1 failed
    [chromium] › test/app-chat-stability.spec.js:1030:1 › an anchored reader can jump to latest after a multi-page append @firefox 
  44 passed (2.3m)
  PASS viewer/test/app-picture-zoom.spec.js (123.6s) [14/80]
  PASS viewer/test/browser.spec.js (99.5s) [15/80]
  PASS viewer/test/app-voice.spec.js (108.4s) [16/80]
  PASS viewer/test/app-settings.spec.js (101.1s) [17/80]
  PASS viewer/test/app-project-lead.spec.js (99.8s) [18/80]
  PASS viewer/test/app-project-tools.spec.js (97.5s) [19/80]
  PASS viewer/test/background-rendering.spec.js (84.4s) [20/80]
  PASS viewer/test/app-ui.spec.js (79.3s) [21/80]
  PASS viewer/test/app-harnesses.spec.js (70.2s) [22/80]
  PASS viewer/test/app-command-card.spec.js (65.7s) [23/80]
  PASS viewer/test/problem-report.spec.js (38.6s) [24/80]
  PASS viewer/test/app-spot-comment.spec.js (69.2s) [25/80]
  PASS viewer/test/theme-rendering.spec.js (47.8s) [26/80]
  PASS viewer/test/app-multi-repo.spec.js (46.3s) [27/80]
  PASS viewer/test/app-terminal-controls.spec.js (44.1s) [28/80]
  PASS viewer/test/app-send-now.spec.js (42.4s) [29/80]
  PASS viewer/test/app-project-board.spec.js (41.1s) [30/80]
  PASS viewer/test/app-project-schedule.spec.js (36.4s) [31/80]
  PASS viewer/test/app-try.spec.js (35.2s) [32/80]
  PASS viewer/test/app-merged.spec.js (36.2s) [33/80]
  PASS viewer/test/app-assistant.spec.js (33.9s) [34/80]
  PASS viewer/test/app-accounts.spec.js (33.9s) [35/80]
  PASS viewer/test/app-handoff.spec.js (29.6s) [36/80]
  PASS viewer/test/theme-editor.spec.js (36.2s) [37/80]
  PASS viewer/test/app-private-secret-card.spec.js (37.1s) [38/80]
  PASS viewer/test/app-thread-search.spec.js (33.2s) [39/80]
  PASS viewer/test/background-editor.spec.js (31.6s) [40/80]
  PASS viewer/test/app-verification-options.spec.js (32.4s) [41/80]
  PASS viewer/test/app-remove-project.spec.js (33.2s) [42/80]
  PASS viewer/test/run.spec.js (25.0s) [43/80]
  PASS viewer/test/app-screenshot-view.spec.js (28.1s) [44/80]
  PASS viewer/test/app-new-thread.spec.js (33.2s) [45/80]
  PASS viewer/test/app-asides.spec.js (20.7s) [46/80]
  PASS viewer/test/background-settings-surfaces.spec.js (26.6s) [47/80]
  PASS viewer/test/app-diagrams-uploads.spec.js (23.2s) [48/80]
  PASS viewer/test/app-settings-hold.spec.js (14.5s) [49/80]
  PASS viewer/test/app-edit-stub.spec.js (15.9s) [50/80]
  PASS viewer/test/app-doc.spec.js (17.2s) [51/80]
  PASS viewer/test/app-pictures.spec.js (16.1s) [52/80]
  PASS viewer/test/app-packages.spec.js (15.3s) [53/80]
  PASS viewer/test/project-setup.spec.js (13.4s) [54/80]
  PASS viewer/test/app-take-back.spec.js (12.5s) [55/80]
  PASS viewer/test/app-mockup-png.spec.js (13.2s) [56/80]
  PASS viewer/test/touch.spec.js (12.3s) [57/80]
  PASS viewer/test/app-check-card.spec.js (12.5s) [58/80]
  PASS viewer/test/app-hidden-tabs.spec.js (11.5s) [59/80]
  PASS viewer/test/app-files-followup.spec.js (11.6s) [60/80]
  PASS viewer/test/app-assistant-phone.spec.js (11.2s) [61/80]
  PASS viewer/test/app-updates.spec.js (11.8s) [62/80]
  PASS viewer/test/app-lessons.spec.js (10.8s) [63/80]
  PASS viewer/test/app-picture-download.spec.js (10.8s) [64/80]
  PASS viewer/test/app-needs.spec.js (9.6s) [65/80]
  PASS viewer/test/app-diagram-sensitivity.spec.js (10.4s) [66/80]
  PASS viewer/test/app-files.spec.js (8.8s) [67/80]
  PASS viewer/test/app-sudo.spec.js (9.4s) [68/80]
  PASS viewer/test/app-drafts.spec.js (7.1s) [69/80]
  PASS viewer/test/background-network.spec.js (7.8s) [70/80]
  PASS viewer/test/app-repo-law.spec.js (6.0s) [71/80]
  PASS viewer/test/app-archive-handoff.spec.js (6.7s) [72/80]
  PASS viewer/test/check-reorder.spec.js (4.5s) [73/80]
  PASS viewer/test/pages.spec.js (4.9s) [74/80]
  PASS viewer/test/app-post-verify.spec.js (4.0s) [75/80]
  PASS viewer/test/app-pr-ci-wait.spec.js (3.9s) [76/80]
  PASS viewer/test/app-fonts.spec.js (2.9s) [77/80]
  PASS viewer/test/app-reach.spec.js (3.2s) [78/80]
  PASS viewer/test/app-permit.spec.js (2.9s) [79/80]
  PASS viewer/test/background-readiness.spec.js (3.2s) [80/80]
[cache] viewer-browser: 79 passed, 1 failed, 3 cached
```

`npm --prefix viewer run test:browser -- test/app-chat-stability.spec.js` (`browser-chat-alone.log`)

```text
exit 0

> agent-graph-viewer@1.0.0 test:browser
> exec node ../test-support/viewer-browser-run.js test/app-chat-stability.spec.js


Running 45 tests using 2 workers

  ✓   2 [chromium] › test/app-chat-stability.spec.js:30:1 › new cards and a lead-state change leave mockups loaded and the reader in place @firefox (2.6s)
  ✓   1 [firefox-tagged] › test/app-chat-stability.spec.js:30:1 › new cards and a lead-state change leave mockups loaded and the reader in place @firefox (3.5s)
  ✓   3 [chromium] › test/app-chat-stability.spec.js:79:1 › scrolled to the bottom, a new card comes into view @firefox (2.6s)
  ✓   5 [chromium] › test/app-chat-stability.spec.js:92:1 › a mockup box has its final height before the iframe loads (273ms)
  ✓   6 [chromium] › test/app-chat-stability.spec.js:107:1 › the Built half and any image tap open the picture page in image view (232ms)
  ✓   4 [firefox-tagged] › test/app-chat-stability.spec.js:79:1 › scrolled to the bottom, a new card comes into view @firefox (2.8s)
  ✓   7 [chromium] › test/app-chat-stability.spec.js:122:1 › an entry hidden under the sticky header is not the scroll anchor @firefox (2.6s)
  ✓   8 [firefox-tagged] › test/app-chat-stability.spec.js:122:1 › an entry hidden under the sticky header is not the scroll anchor @firefox (2.8s)
  ✓   9 [chromium] › test/app-chat-stability.spec.js:148:1 › an entry hidden behind the composer is not the scroll anchor @firefox (2.6s)
  ✓  10 [firefox-tagged] › test/app-chat-stability.spec.js:148:1 › an entry hidden behind the composer is not the scroll anchor @firefox (2.4s)
  ✓  12 [firefox-tagged] › test/app-chat-stability.spec.js:699:1 › rate-limit banner expiry on 304 shifts geometry and marks newly visible notices without full render @firefox (703ms)
  ✓  13 [firefox-tagged] › test/app-chat-stability.spec.js:960:1 › long history loads older by keyboard and keeps the visible anchor @firefox (564ms)
  ✓  14 [firefox-tagged] › test/app-chat-stability.spec.js:979:1 › a historical insertion at the loaded page seam preserves order and anchor @firefox (2.9s)
  ✓  11 [chromium] › test/app-chat-stability.spec.js:195:1 › conditional ETag/304 polls skip full chat serialization and render changed responses (8.2s)
  ✓  15 [firefox-tagged] › test/app-chat-stability.spec.js:1009:1 › following a multi-page append keeps every new row reachable @firefox (3.4s)
  ✓  17 [firefox-tagged] › test/app-chat-stability.spec.js:1030:1 › an anchored reader can jump to latest after a multi-page append @firefox (2.5s)
  ✓  18 [firefox-tagged] › test/app-chat-stability.spec.js:1188:1 › a bottom follower reaches the latest page after a historical edit and disjoint append @firefox (3.1s)
  ✓  16 [chromium] › test/app-chat-stability.spec.js:241:1 › 304 clears load errors and completes forced command refresh (6.3s)
  ✓  19 [firefox-tagged] › test/app-chat-stability.spec.js:1206:1 › an off-page comparison keeps its selected media and focus across a report revision @firefox (2.7s)
  ✓  20 [chromium] › test/app-chat-stability.spec.js:333:1 › out-of-order chat response during verification save does not apply data or validator (4.4s)
  ✓  21 [chromium] › test/app-chat-stability.spec.js:429:3 › a verification save finishing while Archive is held down keeps the click (663ms)
  ✓  22 [chromium] › test/app-chat-stability.spec.js:438:5 › a verification save finishing while the menu toggle is held down keeps the click (635ms)
  ✓  23 [chromium] › test/app-chat-stability.spec.js:438:5 › a verification save finishing while the title is held down keeps the click (677ms)
  ✓  24 [chromium] › test/app-chat-stability.spec.js:429:3 › a group save finishing while Archive is held down keeps the click (665ms)
  ✓  25 [chromium] › test/app-chat-stability.spec.js:438:5 › a group save finishing while the menu toggle is held down keeps the click (654ms)
  ✓  26 [chromium] › test/app-chat-stability.spec.js:438:5 › a group save finishing while the title is held down keeps the click (662ms)
  ✓  27 [chromium] › test/app-chat-stability.spec.js:449:1 › package polls skip full chat comparison on unchanged and unrelated changes, but update relevant roadmap (10.5s)
  ✓  28 [chromium] › test/app-chat-stability.spec.js:550:1 › overlapping command actions with a delayed old poll only clear covered refresh states on 304 and 200 (8.2s)
  ✓  29 [chromium] › test/app-chat-stability.spec.js:699:1 › rate-limit banner expiry on 304 shifts geometry and marks newly visible notices without full render @firefox (501ms)
  ✓  30 [chromium] › test/app-chat-stability.spec.js:790:1 › rate-limit banner clears and composer enables when deadline elapses during 304 polls (259ms)
  ✓  31 [chromium] › test/app-chat-stability.spec.js:832:1 › failed Send now POST followed by unchanged 304 restores Send now without recomputing chatSig (384ms)
  ✓  32 [chromium] › test/app-chat-stability.spec.js:889:1 › successful Send now held until transcript poll renders leaves one human bubble across matching 304s (5.1s)
  ✓  33 [chromium] › test/app-chat-stability.spec.js:960:1 › long history loads older by keyboard and keeps the visible anchor @firefox (338ms)
  ✓  34 [chromium] › test/app-chat-stability.spec.js:979:1 › a historical insertion at the loaded page seam preserves order and anchor @firefox (2.6s)
  ✓  35 [chromium] › test/app-chat-stability.spec.js:1009:1 › following a multi-page append keeps every new row reachable @firefox (2.8s)
  ✓  36 [chromium] › test/app-chat-stability.spec.js:1030:1 › an anchored reader can jump to latest after a multi-page append @firefox (2.3s)
  ✓  37 [chromium] › test/app-chat-stability.spec.js:1054:1 › an older response held across import cannot restore old rows or clear the new queue (2.8s)
  ✓  38 [chromium] › test/app-chat-stability.spec.js:1095:1 › an unloaded question withdrawn elsewhere keeps its historical row and note without actions (444ms)
  ✓  39 [chromium] › test/app-chat-stability.spec.js:1111:1 › the active decision jump and card link find old history and reflect an answer from another tab (2.3s)
  ✓  40 [chromium] › test/app-chat-stability.spec.js:1139:1 › Files selects the latest artifact card when an older copy is outside the window (218ms)
  ✓  41 [chromium] › test/app-chat-stability.spec.js:1155:1 › a historical Done card keeps merged badges without the merge receipt page (255ms)
  ✓  42 [chromium] › test/app-chat-stability.spec.js:1172:1 › an unloaded card link survives a historical edit between opening and lookup (448ms)
  ✓  43 [chromium] › test/app-chat-stability.spec.js:1188:1 › a bottom follower reaches the latest page after a historical edit and disjoint append @firefox (2.6s)
  ✓  44 [chromium] › test/app-chat-stability.spec.js:1206:1 › an off-page comparison keeps its selected media and focus across a report revision @firefox (2.3s)
  ✓  45 [chromium] › test/app-chat-stability.spec.js:1280:1 › delivery retry stays in flight once and refreshes after a no-op (293ms)

  45 passed (1.3m)
```

`npm --prefix viewer test -- test/app-new-thread.test.js test/app-restart-routing.test.js test/app-restart-queue.test.js test/app-durable-lead-delivery.test.js test/app-native-pilot.test.js test/app-native-special.test.js` (`required-final.log`)

```text
exit 0
  ---
  duration_ms: 0.481503
  type: 'test'
  ...
# Subtest: only the current live lead reads, closes or supersedes a draft after succession
ok 173 - only the current live lead reads, closes or supersedes a draft after succession
  ---
  duration_ms: 0.602294
  type: 'test'
  ...
# Subtest: new messages on a replacement lead never hold back a later result
ok 174 - new messages on a replacement lead never hold back a later result
  ---
  duration_ms: 0.256001
  type: 'test'
  ...
# Subtest: a gated restart still counts its predecessor messages and held context as inherited
ok 175 - a gated restart still counts its predecessor messages and held context as inherited
  ---
  duration_ms: 0.352386
  type: 'test'
  ...
# Subtest: input a predecessor releases late is inherited, and adoption waits for it to move
ok 176 - input a predecessor releases late is inherited, and adoption waits for it to move
  ---
  duration_ms: 0.44867
  type: 'test'
  ...
# Subtest: the first newer delivery ends the inheritance even when no turn end announced it
ok 177 - the first newer delivery ends the inheritance even when no turn end announced it
  ---
  duration_ms: 13.549014
  type: 'test'
  ...
# Subtest: pending restart guards project lead background starts and queue consolidation
ok 178 - pending restart guards project lead background starts and queue consolidation
  ---
  duration_ms: 13.927479
  type: 'test'
  ...
# Subtest: special live migration preserves open cards and annotates queued answers
ok 179 - special live migration preserves open cards and annotates queued answers
  ---
  duration_ms: 15.540942
  type: 'test'
  ...
# Subtest: pending restart skips auto-group and holds direct project lead messages
ok 180 - pending restart skips auto-group and holds direct project lead messages
  ---
  duration_ms: 27.315505
  type: 'test'
  ...
# Subtest: assistant holds a receipt through live replacement and retains open and answered cards
ok 181 - assistant holds a receipt through live replacement and retains open and answered cards
  ---
  duration_ms: 396.920467
  type: 'test'
  ...
# Subtest: project_lead holds a receipt through live replacement and retains open and answered cards
ok 182 - project_lead holds a receipt through live replacement and retains open and answered cards
  ---
  duration_ms: 80.03551
  type: 'test'
  ...
# stall {"thread":"tttttttttttt","at":"2026-12-27T23:02:34.729Z","session":"wc-tttttttttttt-lead","reason":"ended","step":0,"outcome":"reported"}
# Subtest: roster reconciliation retains first messages and settles an interrupted lead start
ok 183 - roster reconciliation retains first messages and settles an interrupted lead start
  ---
  duration_ms: 49.81153
  type: 'test'
  ...
1..183
# tests 218
# suites 0
# pass 218
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 44843.491406
```

`npm --prefix viewer test -- test/app-ended.test.js test/app-machines.test.js test/app-follow-through.test.js test/app-follow-through-consent.test.js` (`focused-final.log`)

```text
exit 0
  ---
  duration_ms: 0.203951
  type: 'test'
  ...
# Subtest: hub HTTP preserves only marked client refusals through both error handlers
ok 110 - hub HTTP preserves only marked client refusals through both error handlers
  ---
  duration_ms: 570.898895
  type: 'test'
  ...
# Subtest: "hub" names the installer-registered entry for this host's own service
ok 111 - "hub" names the installer-registered entry for this host's own service
  ---
  duration_ms: 7.978896
  type: 'test'
  ...
# Subtest: a lead waits when its machine passes the path check but cannot start it
ok 112 - a lead waits when its machine passes the path check but cannot start it
  ---
  duration_ms: 273.732916
  type: 'test'
  ...
# Subtest: a reachable machine that refuses a lead start records failure
ok 113 - a reachable machine that refuses a lead start records failure
  ---
  duration_ms: 475.497196
  type: 'test'
  ...
# --cli is ignored: the hub picks the provider
# Subtest: an unreachable machine leaves no thread and no projects.json entry
ok 114 - an unreachable machine leaves no thread and no projects.json entry
  ---
  duration_ms: 14.319592
  type: 'test'
  ...
# Subtest: wc.js passes worktree-remove through with the worker session, and requires a commit message
ok 115 - wc.js passes worktree-remove through with the worker session, and requires a commit message
  ---
  duration_ms: 1.442766
  type: 'test'
  ...
# Subtest: wc.js preserves git flags and the worker replacement option
ok 116 - wc.js preserves git flags and the worker replacement option
  ---
  duration_ms: 0.596143
  type: 'test'
  ...
# Subtest: a hub keeps the version captured at construction after its clone advances
ok 117 - a hub keeps the version captured at construction after its clone advances
  ---
  duration_ms: 30.893835
  type: 'test'
  ...
# Subtest: wc.js sends provider constraints and prints waiting and notice output
ok 118 - wc.js sends provider constraints and prints waiting and notice output
  ---
  duration_ms: 48.169743
  type: 'test'
  ...
# Subtest: native-only machine and session pins cannot reach an older terminal launcher
ok 119 - native-only machine and session pins cannot reach an older terminal launcher
  ---
  duration_ms: 12.456509
  type: 'test'
  ...
# Subtest: machine client carries marked client refusals
ok 120 - machine client carries marked client refusals
  ---
  duration_ms: 2.937822
  type: 'test'
  ...
1..120
# tests 120
# suites 0
# pass 120
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 12017.848811
```

`node test-support/pick-tests.js --base fdb6309d1` (`picker-final.log`)

```text
exit 0
node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node
node test-support/supervised-run.js --timeout-ms 3600000 --label viewer-browser -- node test-support/cached-run.js --suite viewer-browser
node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine -- machine/test/lead-input.test.js machine/test/name-guard.test.js machine/test/service.test.js machine/test/session-compaction.test.js machine/test/switch-http.test.js
node test-support/supervised-run.js --timeout-ms 600000 --label secret-helper -- node test-support/cached-run.js --suite secret-helper
```

`node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node` (`viewer-node-final.log`)

```text
exit 1
  PASS viewer/test/app-scan-hot-paths.test.js (2.7s) [93/171]
  PASS viewer/test/app-asides.test.js (2.0s) [94/171]
  PASS viewer/test/app-auto-merge.test.js (3.0s) [95/171]
  PASS viewer/test/app-project-tools.test.js (1.6s) [96/171]
  PASS viewer/test/app-verification-options.test.js (2.4s) [97/171]
  PASS viewer/test/app-follow-through.test.js (3.4s) [98/171]
  PASS viewer/test/app-done-gate.test.js (3.7s) [99/171]
  PASS viewer/test/app-message-start-recovery.test.js (1.6s) [100/171]
  PASS viewer/test/app-diagram-sensitivity.test.js (2.3s) [101/171]
  PASS viewer/test/project-lead-attachment-history.test.js (2.9s) [102/171]
  PASS viewer/test/app-lessons.test.js (2.0s) [103/171]
  PASS viewer/test/app-edit-stub.test.js (2.7s) [104/171]
  PASS viewer/test/app-report-retry.test.js (3.6s) [105/171]
  PASS viewer/test/app-machines.test.js (2.1s) [106/171]
  PASS viewer/test/app-agy-cold-restart.test.js (3.4s) [107/171]
  PASS viewer/test/app-lessons-history.test.js (1.3s) [108/171]
  PASS viewer/test/project-board.test.js (2.9s) [109/171]
  PASS viewer/test/app-chat-codex-tail.test.js (1.2s) [110/171]
  PASS viewer/test/app-durable-delivery-admission.test.js (3.8s) [111/171]
  PASS viewer/test/project-lead-memory.test.js (1.4s) [112/171]
  PASS viewer/test/app-comparison-workflow-integration.test.js (2.3s) [113/171]
  PASS viewer/test/app-openrouter-settings.test.js (2.9s) [114/171]
  PASS viewer/test/app-remove-project.test.js (3.4s) [115/171]
  PASS viewer/test/helpers-reset.test.js (3.4s) [116/171]
  PASS viewer/test/app-repo-law.test.js (2.0s) [117/171]
  PASS viewer/test/app-lead-messages.test.js (2.9s) [118/171]
  PASS viewer/test/app-handoff-ops.test.js (7.0s) [119/171]
  PASS viewer/test/app-post-verify.test.js (2.8s) [120/171]
  PASS viewer/test/app-terminal-typing-integration.test.js (2.6s) [121/171]
  PASS viewer/test/app-thread-list.test.js (2.5s) [122/171]
  PASS viewer/test/app-restart-routing.test.js (1.6s) [123/171]
  PASS viewer/test/app-restart-queue.test.js (1.9s) [124/171]
  PASS viewer/test/background-completion.test.js (1.7s) [125/171]
  PASS viewer/test/app-shared-tools-setting.test.js (2.0s) [126/171]
  PASS viewer/test/theme.test.js (2.2s) [127/171]
  PASS viewer/test/app-project-delegation-ui.test.js (1.9s) [128/171]
  PASS viewer/test/app-compaction.test.js (1.8s) [129/171]
  PASS viewer/test/app-internal-agents.test.js (2.0s) [130/171]
  PASS viewer/test/app-check-card.test.js (0.3s) [131/171]
  PASS viewer/test/app-kimi-settings.test.js (1.3s) [132/171]
  PASS viewer/test/app-pr-ci-wait.test.js (1.4s) [133/171]
  PASS viewer/test/app-auto-update.test.js (0.8s) [134/171]
  PASS viewer/test/app-slug.test.js (1.3s) [135/171]
  PASS viewer/test/app-handoff-import.test.js (4.2s) [136/171]
  PASS viewer/test/app-lead-succession-routing.test.js (1.4s) [137/171]
  PASS viewer/test/pages-r3.test.js (1.3s) [138/171]
  PASS viewer/test/chat-search.test.js (0.3s) [139/171]
  PASS viewer/test/app-aside-retirement-integration.test.js (1.2s) [140/171]
  PASS viewer/test/app-reach.test.js (0.7s) [141/171]
  PASS viewer/test/app-thread-work.test.js (0.2s) [142/171]
  PASS viewer/test/app-follow-through-quota.test.js (0.6s) [143/171]
  PASS viewer/test/app-mockup-access.test.js (0.5s) [144/171]
  PASS viewer/test/app-signin-diagnosis.test.js (0.8s) [145/171]
  PASS viewer/test/graph-auto-layout.test.js (1.0s) [146/171]
  PASS viewer/test/app-chat-tail.test.js (0.9s) [147/171]
  PASS viewer/test/app-comparisons.test.js (1.1s) [148/171]
  PASS viewer/test/app-merged.test.js (1.0s) [149/171]
  PASS viewer/test/app-queue-watchdog.test.js (0.7s) [150/171]
  PASS viewer/test/app-lead-receipt-limits.test.js (0.6s) [151/171]
  PASS viewer/test/app-codex-stop.test.js (1.1s) [152/171]
  PASS viewer/test/app-gallery-recovery.test.js (1.1s) [153/171]
  PASS viewer/test/app-try.test.js (1.0s) [154/171]
  PASS viewer/test/app-kept-files.test.js (1.0s) [155/171]
  PASS viewer/test/app-thread-storage.test.js (0.5s) [156/171]
  PASS viewer/test/app-thread-helpers.test.js (1.1s) [157/171]
  PASS viewer/test/app-agents.test.js (0.4s) [158/171]
  PASS viewer/test/app-kimi-hub.test.js (0.3s) [159/171]
  PASS viewer/test/app-succession-policy.test.js (0.8s) [160/171]
  PASS viewer/test/background.test.js (0.8s) [161/171]
  PASS viewer/test/app-status.test.js (0.3s) [162/171]
  PASS viewer/test/report-default.test.js (0.3s) [163/171]
  PASS viewer/test/app-permit.test.js (0.6s) [164/171]
  PASS viewer/test/app-activity.test.js (0.3s) [165/171]
  PASS viewer/test/project-lead-handoffs.test.js (0.6s) [166/171]
  PASS viewer/test/app-kimi-archive.test.js (0.3s) [167/171]
  PASS viewer/test/app-openrouter-usage.test.js (0.6s) [168/171]
  PASS viewer/test/app-project-schedule.test.js (0.4s) [169/171]
  PASS viewer/test/app-openrouter-hub.test.js (0.3s) [170/171]
  PASS viewer/test/app-lead-list.test.js (0.4s) [171/171]
[cache] viewer-node: 170 passed, 1 failed, 43 cached
```

`node test-support/supervised-run.js --timeout-ms 3600000 --label viewer-browser -- node test-support/cached-run.js --suite viewer-browser` (`viewer-browser-final.log`)

```text
exit 1
  ✓   5 [chromium] › test/app-project-board.spec.js:115:1 › multi-repo placement is persisted by the hub (707ms)
  ✓   6 [chromium] › test/app-project-board.spec.js:132:1 › priority lanes show plain counts and status badges @firefox (458ms)
  ✓   7 [chromium] › test/app-project-board.spec.js:145:1 › phone filter strip contains its horizontal scrolling @firefox (503ms)
  ✓   8 [chromium] › test/app-project-board.spec.js:208:1 › search matches all displayed fields, counts, filters and clear (781ms)
  ✓   9 [chromium] › test/app-project-board.spec.js:225:1 › search matches every lane and status label (648ms)
  ✓  10 [chromium] › test/app-project-board.spec.js:239:1 › poll preserves search selection and search preserves dirty forms (785ms)
  ✓  11 [chromium] › test/app-project-board.spec.js:253:1 › quick manage resets filters and switches compact cards and hints (753ms)
  ✓  12 [chromium] › test/app-project-board.spec.js:269:3 › quick manage gestures › desktop drag persists both placement dimensions and cancels safely (3.2s)
  ✓  13 [chromium] › test/app-project-board.spec.js:289:3 › quick manage gestures › pending move locks normal controls and failed move rolls back (1.3s)
  ✓  14 [chromium] › test/app-project-board.spec.js:305:3 › quick manage gestures › phone search expansion is transient (1.4s)
  ✓  15 [chromium] › test/app-project-board.spec.js:312:3 › quick manage gestures › phone pick bar cancels by tap and Escape without saving (2.4s)
  ✓  16 [chromium] › test/app-project-board.spec.js:325:3 › quick manage gestures › phone touch hold-and-release keeps picked bar pinned until separate tap @firefox (1.8s)
  ✓  17 [chromium] › test/app-project-board.spec.js:351:3 › quick manage gestures › phone hold places in both modes, supports chevrons and tears down at breakpoint (7.8s)
  ✓  18 [chromium] › test/app-project-board.spec.js:372:3 › lane visibility › priority lane visibility defaults and accessible labels (1.2s)
  ✓  19 [chromium] › test/app-project-board.spec.js:379:3 › lane visibility › visibility controls are absent in topic and quick manage (1.3s)
  ✓  20 [chromium] › test/app-project-board.spec.js:384:3 › lane visibility › lane visibility persists after reload (2.1s)
  ✓  21 [chromium] › test/app-project-board.spec.js:389:3 › lane visibility › lane visibility saves preserve group drafts (1.4s)
  ✓  22 [chromium] › test/app-project-board.spec.js:397:3 › lane visibility › keyboard visibility save restores focus only when focus is lost (1.4s)
  ✓  23 [chromium] › test/app-project-board.spec.js:405:3 › lane visibility › phone checkbox does not change lane expansion (1.3s)
  ✓  24 [chromium] › test/app-project-board.spec.js:410:3 › lane visibility › intermediate width lane visibility remains inside headers @firefox (1.3s)
  ✓  25 [chromium] › test/app-project-board.spec.js:416:3 › lane visibility › stale board refresh cannot clobber concurrent lane saves (2.9s)
  ✓  26 [firefox-tagged] › test/app-project-board.spec.js:132:1 › priority lanes show plain counts and status badges @firefox (1.6s)
  ✓  27 [firefox-tagged] › test/app-project-board.spec.js:145:1 › phone filter strip contains its horizontal scrolling @firefox (1.2s)
  -  28 [firefox-tagged] › test/app-project-board.spec.js:325:3 › quick manage gestures › phone touch hold-and-release keeps picked bar pinned until separate tap @firefox
  ✓  29 [firefox-tagged] › test/app-project-board.spec.js:410:3 › lane visibility › intermediate width lane visibility remains inside headers @firefox (1.2s)

  1 skipped
  28 passed (46.3s)
Error: ENOENT: no such file or directory, open '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w44/viewer/test-results/.last-run.json'
  PASS viewer/test/app-private-secret-card.spec.js (41.6s) [31/80]
  PASS viewer/test/app-project-schedule.spec.js (54.9s) [32/80]
  PASS viewer/test/theme-editor.spec.js (36.7s) [33/80]
  PASS viewer/test/app-merged.spec.js (40.2s) [34/80]
  PASS viewer/test/app-try.spec.js (39.7s) [35/80]
  PASS viewer/test/app-accounts.spec.js (41.2s) [36/80]
  PASS viewer/test/app-assistant.spec.js (54.9s) [37/80]
  PASS viewer/test/app-thread-search.spec.js (57.0s) [38/80]
  PASS viewer/test/app-new-thread.spec.js (38.5s) [39/80]
  PASS viewer/test/app-remove-project.spec.js (31.7s) [40/80]
  PASS viewer/test/app-verification-options.spec.js (36.4s) [41/80]
  PASS viewer/test/background-editor.spec.js (39.5s) [42/80]
  PASS viewer/test/app-handoff.spec.js (30.8s) [43/80]
  PASS viewer/test/app-screenshot-view.spec.js (20.7s) [44/80]
  PASS viewer/test/background-settings-surfaces.spec.js (21.2s) [45/80]
  PASS viewer/test/run.spec.js (18.6s) [46/80]
  PASS viewer/test/app-diagrams-uploads.spec.js (17.5s) [47/80]
  PASS viewer/test/app-asides.spec.js (18.1s) [48/80]
  PASS viewer/test/app-doc.spec.js (18.6s) [49/80]
  PASS viewer/test/app-pictures.spec.js (17.0s) [50/80]
  PASS viewer/test/app-edit-stub.spec.js (16.2s) [51/80]
  PASS viewer/test/app-packages.spec.js (16.8s) [52/80]
  PASS viewer/test/app-settings-hold.spec.js (19.3s) [53/80]
  PASS viewer/test/project-setup.spec.js (17.5s) [54/80]
  PASS viewer/test/app-check-card.spec.js (14.5s) [55/80]
  PASS viewer/test/app-mockup-png.spec.js (17.2s) [56/80]
  PASS viewer/test/app-take-back.spec.js (14.5s) [57/80]
  PASS viewer/test/touch.spec.js (15.7s) [58/80]
  PASS viewer/test/app-updates.spec.js (14.7s) [59/80]
  PASS viewer/test/app-files-followup.spec.js (14.7s) [60/80]
  PASS viewer/test/app-hidden-tabs.spec.js (12.3s) [61/80]
  PASS viewer/test/app-assistant-phone.spec.js (12.6s) [62/80]
  PASS viewer/test/app-picture-download.spec.js (13.4s) [63/80]
  PASS viewer/test/app-lessons.spec.js (13.2s) [64/80]
  PASS viewer/test/app-diagram-sensitivity.spec.js (11.1s) [65/80]
  PASS viewer/test/app-needs.spec.js (10.4s) [66/80]
  PASS viewer/test/app-sudo.spec.js (11.0s) [67/80]
  PASS viewer/test/app-files.spec.js (10.5s) [68/80]
  PASS viewer/test/background-network.spec.js (9.5s) [69/80]
  PASS viewer/test/app-drafts.spec.js (8.9s) [70/80]
  PASS viewer/test/app-archive-handoff.spec.js (7.6s) [71/80]
  PASS viewer/test/app-repo-law.spec.js (7.3s) [72/80]
  PASS viewer/test/check-reorder.spec.js (4.8s) [73/80]
  PASS viewer/test/pages.spec.js (5.7s) [74/80]
  PASS viewer/test/app-pr-ci-wait.spec.js (5.1s) [75/80]
  PASS viewer/test/app-post-verify.spec.js (5.5s) [76/80]
  PASS viewer/test/background-readiness.spec.js (4.3s) [77/80]
  PASS viewer/test/app-reach.spec.js (4.7s) [78/80]
  PASS viewer/test/app-agents-account.spec.js (4.3s) [79/80]
  PASS viewer/test/app-permit.spec.js (4.0s) [80/80]
[cache] viewer-browser: 79 passed, 1 failed, 3 cached
```

`npm --prefix viewer run test:browser -- test/app-project-board.spec.js` (`browser-board-alone.log`)

```text
exit 0

> agent-graph-viewer@1.0.0 test:browser
> exec node ../test-support/viewer-browser-run.js test/app-project-board.spec.js


Running 29 tests using 2 workers

  ✓   2 [chromium] › test/app-project-board.spec.js:8:1 › board navigation and real group and placement persistence (1.3s)
  ✓   1 [firefox-tagged] › test/app-project-board.spec.js:132:1 › priority lanes show plain counts and status badges @firefox (1.7s)
  ✓   3 [chromium] › test/app-project-board.spec.js:58:1 › phone lanes collapse and preserve state on refresh (700ms)
  ✓   5 [chromium] › test/app-project-board.spec.js:76:1 › empty project and project selection (270ms)
  ✓   4 [firefox-tagged] › test/app-project-board.spec.js:145:1 › phone filter strip contains its horizontal scrolling @firefox (688ms)
  -   7 [firefox-tagged] › test/app-project-board.spec.js:325:3 › quick manage gestures › phone touch hold-and-release keeps picked bar pinned until separate tap @firefox
  ✓   6 [chromium] › test/app-project-board.spec.js:86:1 › stub footer opens the thread page without starting it (1.1s)
  ✓   8 [firefox-tagged] › test/app-project-board.spec.js:410:3 › lane visibility › intermediate width lane visibility remains inside headers @firefox (781ms)
  ✓   9 [chromium] › test/app-project-board.spec.js:115:1 › multi-repo placement is persisted by the hub (757ms)
  ✓  10 [chromium] › test/app-project-board.spec.js:132:1 › priority lanes show plain counts and status badges @firefox (346ms)
  ✓  11 [chromium] › test/app-project-board.spec.js:145:1 › phone filter strip contains its horizontal scrolling @firefox (473ms)
  ✓  12 [chromium] › test/app-project-board.spec.js:208:1 › search matches all displayed fields, counts, filters and clear (691ms)
  ✓  13 [chromium] › test/app-project-board.spec.js:225:1 › search matches every lane and status label (733ms)
  ✓  14 [chromium] › test/app-project-board.spec.js:239:1 › poll preserves search selection and search preserves dirty forms (947ms)
  ✓  15 [chromium] › test/app-project-board.spec.js:253:1 › quick manage resets filters and switches compact cards and hints (809ms)
  ✓  16 [chromium] › test/app-project-board.spec.js:269:3 › quick manage gestures › desktop drag persists both placement dimensions and cancels safely (3.4s)
  ✓  17 [chromium] › test/app-project-board.spec.js:289:3 › quick manage gestures › pending move locks normal controls and failed move rolls back (1.2s)
  ✓  18 [chromium] › test/app-project-board.spec.js:305:3 › quick manage gestures › phone search expansion is transient (673ms)
  ✓  19 [chromium] › test/app-project-board.spec.js:312:3 › quick manage gestures › phone pick bar cancels by tap and Escape without saving (1.7s)
  ✓  20 [chromium] › test/app-project-board.spec.js:325:3 › quick manage gestures › phone touch hold-and-release keeps picked bar pinned until separate tap @firefox (1.3s)
  ✓  21 [chromium] › test/app-project-board.spec.js:351:3 › quick manage gestures › phone hold places in both modes, supports chevrons and tears down at breakpoint (7.8s)
  ✓  22 [chromium] › test/app-project-board.spec.js:372:3 › lane visibility › priority lane visibility defaults and accessible labels (1.2s)
  ✓  23 [chromium] › test/app-project-board.spec.js:379:3 › lane visibility › visibility controls are absent in topic and quick manage (1.3s)
  ✓  24 [chromium] › test/app-project-board.spec.js:384:3 › lane visibility › lane visibility persists after reload (2.7s)
  ✓  25 [chromium] › test/app-project-board.spec.js:389:3 › lane visibility › lane visibility saves preserve group drafts (1.7s)
  ✓  26 [chromium] › test/app-project-board.spec.js:397:3 › lane visibility › keyboard visibility save restores focus only when focus is lost (1.7s)
  ✓  27 [chromium] › test/app-project-board.spec.js:405:3 › lane visibility › phone checkbox does not change lane expansion (1.4s)
  ✓  28 [chromium] › test/app-project-board.spec.js:410:3 › lane visibility › intermediate width lane visibility remains inside headers @firefox (1.4s)
  ✓  29 [chromium] › test/app-project-board.spec.js:416:3 › lane visibility › stale board refresh cannot clobber concurrent lane saves (3.2s)

  1 skipped
  28 passed (40.3s)
```

## Deliberate mutations

Each listed regression was introduced, its focused tests failed, and the code was restored. The labels identify the disabled behavior.

```text
refusal
exit
1
not ok 1 - a record handed to a replacement lead has no effect without a fresh receipt
not ok 2 - round 1 Done cannot prove the round 2 fix
not ok 3 - invalid and unauthorized cards are refused before saving
not ok 4 - an operation claim needs proof only while pending and never activates by itself
not ok 5 - hub HTTP preserves only marked client refusals through both error handlers
not ok 6 - a start rejected before launch does not save a session
# fail 6
machine-marker
exit
1
not ok 1 - machine client carries marked client refusals
not ok 2 - helper, project lead and assistant starts keep their existing request and no uncertainty mark
not ok 3 - a marked machine refusal clears the saved lead start
# fail 3
mark-save
exit
1
not ok 1 - lead start saves its message and uncertainty before dispatch and clears on a definite result
not ok 2 - a marked machine refusal clears the saved lead start
not ok 3 - roster reconciliation retains first messages and settles an interrupted lead start
# fail 3
mark-clear
exit
1
not ok 1 - definite refusal while replaying an unanswered lead clears its uncertainty
not ok 2 - a split lead clears uncertainty on a definite refusal or a retirement receipt
not ok 3 - lead start saves its message and uncertainty before dispatch and clears on a definite result
not ok 4 - a marked machine refusal clears the saved lead start
# fail 4
roster-clear
exit
1
not ok 1 - roster reconciliation retains first messages and settles an interrupted lead start
# fail 1
first-queue
exit
1
not ok 1 - lead start saves its message and uncertainty before dispatch and clears on a definite result
not ok 2 - first message waits with the account and is delivered once after the start
not ok 3 - a marked machine refusal clears the saved lead start
# fail 3
wake
exit
1
not ok 1 - first message waits with the account and is delivered once after the start
# fail 1
special
exit
1
not ok 1 - helper, project lead and assistant starts keep their existing request and no uncertainty mark
# fail 1
effects
exit
1
not ok 1 - invalid Done after branch settlement does not claim nothing happened
not ok 2 - a start check after branch settlement does not claim nothing happened
# fail 2
split-refusal
exit
1
not ok 1 - a split lead clears uncertainty on a definite refusal
# fail 1
split-retirement
exit
1
not ok 1 - a split lead clears uncertainty when retirement is confirmed
# fail 1
server-filter
exit
1
not ok 1 - hub HTTP preserves only marked client refusals through both error handlers
# fail 1
projection
exit
1
not ok 1 - lead start saves its message and uncertainty before dispatch and clears on a definite result
# fail 1
ambiguous historical attempt: exit 1, 1 test failed
```

The picker also printed machine and secret-helper commands; the brief asked this worker to run its viewer commands only. No machine, connector, live service, or account state was changed. The lead resolved the project-follow retry conflict; the final checks are below.

## Validation after the retry correction

The required six-file suite and the focused project-follow/native retry suite passed. The broad Node run had one project-lead test-file failure; its isolated rerun passed all 127 tests. The browser picker run passed 80 files with three cached.

`npm --prefix viewer test -- test/app-project-follow-recovery.test.js test/app-native-pilot.test.js test/app-ended.test.js`

```text
exit 0
  type: 'test'
  ...
# stall {"thread":"8ce819d586c6","at":"2026-12-27T23:43:34.878Z","session":"wc-8ce819d586c6-lead-2","reason":"startup","step":0,"outcome":"reported"}
# stall {"thread":"8ce819d586c6","at":"2026-12-27T23:43:34.884Z","session":"wc-8ce819d586c6-lead-2","reason":"startup","step":2,"outcome":"card"}
# Subtest: C1: follow-update unexpected-end wake preserves decisions, accepts concurrent message once, and bounds auto retries
ok 36 - C1: follow-update unexpected-end wake preserves decisions, accepts concurrent message once, and bounds auto retries
  ---
  duration_ms: 648.822878
  type: 'test'
  ...
# Subtest: D19 Resume chat: pre-stop cancel, coalescing, holds, exact recovery stop wire, and non-ownership of generic paths
ok 37 - D19 Resume chat: pre-stop cancel, coalescing, holds, exact recovery stop wire, and non-ownership of generic paths
  ---
  duration_ms: 540.077356
  type: 'test'
  ...
# Subtest: C3: lost start reply + new Hub before queue transfer adopts exact replacement, preserves provenance, no second bubble, and tests slot-waiting
ok 38 - C3: lost start reply + new Hub before queue transfer adopts exact replacement, preserves provenance, no second bubble, and tests slot-waiting
  ---
  duration_ms: 1324.598954
  type: 'test'
  ...
# Subtest: replacement identity guard: rejects numeric attempt and never adopts or transfers on mismatching or incomplete identity
ok 39 - replacement identity guard: rejects numeric attempt and never adopts or transfers on mismatching or incomplete identity
  ---
  duration_ms: 511.59962
  type: 'test'
  ...
# Subtest: recovery stop binding & settled before admission: uses original binding across session mutation and cancels after hub restart with zero stop/launch
ok 40 - recovery stop binding & settled before admission: uses original binding across session mutation and cancels after hub restart with zero stop/launch
  ---
  duration_ms: 58.593326
  type: 'test'
  ...
# Subtest: D19 zero-input Resume, publicStatus privacy, failed-op background reconcile vs explicit retry, and no-live-lead durable queue
ok 41 - D19 zero-input Resume, publicStatus privacy, failed-op background reconcile vs explicit retry, and no-live-lead durable queue
  ---
  duration_ms: 708.207761
  type: 'test'
  ...
# Subtest: late evidence after an admitted stop with a lost reply completes the same recovery
ok 42 - late evidence after an admitted stop with a lost reply completes the same recovery
  ---
  duration_ms: 425.702551
  type: 'test'
  ...
# Subtest: stopped exact start replay holds recovery and retries only on explicit Resume
    # Subtest: stopped
    ok 1 - stopped
      ---
      duration_ms: 462.51765
      type: 'test'
      ...
    # Subtest: ended
    ok 2 - ended
      ---
      duration_ms: 510.047899
      type: 'test'
      ...
    # Subtest: failed
    ok 3 - failed
      ---
      duration_ms: 551.747963
      type: 'test'
      ...
    1..3
ok 43 - stopped exact start replay holds recovery and retries only on explicit Resume
  ---
  duration_ms: 1525.324707
  type: 'test'
  ...
1..43
# tests 66
# suites 0
# pass 66
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 46890.847781
```

`npm --prefix viewer test -- test/app-new-thread.test.js test/app-restart-routing.test.js test/app-restart-queue.test.js test/app-durable-lead-delivery.test.js test/app-native-pilot.test.js test/app-native-special.test.js`

```text
exit 0
  ---
  duration_ms: 0.729716
  type: 'test'
  ...
# Subtest: only the current live lead reads, closes or supersedes a draft after succession
ok 173 - only the current live lead reads, closes or supersedes a draft after succession
  ---
  duration_ms: 0.784912
  type: 'test'
  ...
# Subtest: new messages on a replacement lead never hold back a later result
ok 174 - new messages on a replacement lead never hold back a later result
  ---
  duration_ms: 0.40226
  type: 'test'
  ...
# Subtest: a gated restart still counts its predecessor messages and held context as inherited
ok 175 - a gated restart still counts its predecessor messages and held context as inherited
  ---
  duration_ms: 0.455331
  type: 'test'
  ...
# Subtest: input a predecessor releases late is inherited, and adoption waits for it to move
ok 176 - input a predecessor releases late is inherited, and adoption waits for it to move
  ---
  duration_ms: 0.544562
  type: 'test'
  ...
# Subtest: the first newer delivery ends the inheritance even when no turn end announced it
ok 177 - the first newer delivery ends the inheritance even when no turn end announced it
  ---
  duration_ms: 19.629813
  type: 'test'
  ...
# Subtest: pending restart guards project lead background starts and queue consolidation
ok 178 - pending restart guards project lead background starts and queue consolidation
  ---
  duration_ms: 24.336679
  type: 'test'
  ...
# Subtest: special live migration preserves open cards and annotates queued answers
ok 179 - special live migration preserves open cards and annotates queued answers
  ---
  duration_ms: 21.517535
  type: 'test'
  ...
# Subtest: pending restart skips auto-group and holds direct project lead messages
ok 180 - pending restart skips auto-group and holds direct project lead messages
  ---
  duration_ms: 37.638537
  type: 'test'
  ...
# Subtest: assistant holds a receipt through live replacement and retains open and answered cards
ok 181 - assistant holds a receipt through live replacement and retains open and answered cards
  ---
  duration_ms: 608.956037
  type: 'test'
  ...
# Subtest: project_lead holds a receipt through live replacement and retains open and answered cards
ok 182 - project_lead holds a receipt through live replacement and retains open and answered cards
  ---
  duration_ms: 123.062402
  type: 'test'
  ...
# stall {"thread":"tttttttttttt","at":"2026-12-27T23:44:33.441Z","session":"wc-tttttttttttt-lead","reason":"ended","step":0,"outcome":"reported"}
# Subtest: roster reconciliation retains first messages and settles an interrupted lead start
ok 183 - roster reconciliation retains first messages and settles an interrupted lead start
  ---
  duration_ms: 88.714652
  type: 'test'
  ...
1..183
# tests 218
# suites 0
# pass 218
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 55054.319373
```

`node test-support/pick-tests.js --base fdb6309d1`

```text
exit 0
node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node
node test-support/supervised-run.js --timeout-ms 3600000 --label viewer-browser -- node test-support/cached-run.js --suite viewer-browser
node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine -- machine/test/lead-input.test.js machine/test/name-guard.test.js machine/test/service.test.js machine/test/session-compaction.test.js machine/test/switch-http.test.js
node test-support/supervised-run.js --timeout-ms 600000 --label secret-helper -- node test-support/cached-run.js --suite secret-helper
```

`node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node`

```text
exit 1
  PASS viewer/test/app-remove-project.test.js (3.2s) [96/174]
  PASS viewer/test/multi-repo-projects.test.js (3.4s) [97/174]
  PASS viewer/test/project-setup.test.js (3.2s) [98/174]
  PASS viewer/test/app-handoff-restart.test.js (3.4s) [99/174]
  PASS viewer/test/project-lead-attachment-history.test.js (2.9s) [100/174]
  PASS viewer/test/app-asides.test.js (3.2s) [101/174]
  PASS viewer/test/app-agy-cold-restart.test.js (3.0s) [102/174]
  PASS viewer/test/app-verification-options.test.js (2.8s) [103/174]
  PASS viewer/test/project-board.test.js (3.0s) [104/174]
  PASS viewer/test/app-openrouter-settings.test.js (3.6s) [105/174]
  PASS viewer/test/app-terminal-typing-integration.test.js (3.2s) [106/174]
  PASS viewer/test/app-post-verify.test.js (3.2s) [107/174]
  PASS viewer/test/app-lead-messages.test.js (3.5s) [108/174]
  PASS viewer/test/app-edit-stub.test.js (3.8s) [109/174]
  PASS viewer/test/app-thread-list.test.js (2.4s) [110/174]
  PASS viewer/test/app-project-lead-helpers.test.js (2.8s) [111/174]
  PASS viewer/test/app-project-follow-delivery.test.js (2.9s) [112/174]
  PASS viewer/test/app-archive-confirmed-gaps.test.js (2.6s) [113/174]
  PASS viewer/test/app-archive-confirmed.test.js (2.5s) [114/174]
  PASS viewer/test/app-diagram-sensitivity.test.js (2.6s) [115/174]
  PASS viewer/test/app-comparison-workflow-integration.test.js (2.2s) [116/174]
  PASS viewer/test/app-restart-queue.test.js (2.5s) [117/174]
  PASS viewer/test/app-shared-tools-setting.test.js (2.3s) [118/174]
  PASS viewer/test/app-follow-through.test.js (4.3s) [119/174]
  PASS viewer/test/app-repo-law.test.js (2.4s) [120/174]
  PASS viewer/test/theme.test.js (2.5s) [121/174]
  PASS viewer/test/app-internal-agents.test.js (2.5s) [122/174]
  PASS viewer/test/app-lessons.test.js (3.0s) [123/174]
  PASS viewer/test/background-completion.test.js (2.0s) [124/174]
  PASS viewer/test/app-machines.test.js (2.1s) [125/174]
  PASS viewer/test/app-project-tools.test.js (1.8s) [126/174]
  PASS viewer/test/app-compaction.test.js (1.9s) [127/174]
  PASS viewer/test/app-project-delegation-ui.test.js (1.9s) [128/174]
  PASS viewer/test/project-lead-memory.test.js (1.8s) [129/174]
  PASS viewer/test/app-restart-routing.test.js (2.1s) [130/174]
  PASS viewer/test/pages-r3.test.js (1.4s) [131/174]
  PASS viewer/test/app-lead-succession-routing.test.js (1.7s) [132/174]
  PASS viewer/test/app-slug.test.js (1.7s) [133/174]
  PASS viewer/test/app-pr-ci-wait.test.js (1.7s) [134/174]
  PASS viewer/test/app-chat-codex-tail.test.js (1.7s) [135/174]
  PASS viewer/test/app-lessons-history.test.js (1.9s) [136/174]
  PASS viewer/test/app-aside-retirement-integration.test.js (1.5s) [137/174]
  PASS viewer/test/app-kimi-settings.test.js (1.5s) [138/174]
  PASS viewer/test/app-thread-helpers.test.js (1.3s) [139/174]
  PASS viewer/test/app-merged.test.js (1.3s) [140/174]
  PASS viewer/test/app-message-start-recovery.test.js (1.9s) [141/174]
  PASS viewer/test/graph-auto-layout.test.js (1.2s) [142/174]
  PASS viewer/test/app-comparisons.test.js (1.3s) [143/174]
  PASS viewer/test/app-kept-files.test.js (1.1s) [144/174]
  PASS viewer/test/app-succession-policy.test.js (1.0s) [145/174]
  PASS viewer/test/app-codex-stop.test.js (1.2s) [146/174]
  PASS viewer/test/app-try.test.js (1.0s) [147/174]
  PASS viewer/test/app-gallery-recovery.test.js (1.2s) [148/174]
  PASS viewer/test/background.test.js (1.0s) [149/174]
  PASS viewer/test/app-chat-tail.test.js (1.1s) [150/174]
  PASS viewer/test/app-signin-diagnosis.test.js (1.1s) [151/174]
  PASS viewer/test/project-lead-handoffs.test.js (0.9s) [152/174]
  PASS viewer/test/app-auto-update.test.js (0.9s) [153/174]
  PASS viewer/test/app-permit.test.js (0.9s) [154/174]
  PASS viewer/test/app-queue-watchdog.test.js (0.7s) [155/174]
  PASS viewer/test/app-reach.test.js (0.7s) [156/174]
  PASS viewer/test/app-thread-storage.test.js (0.5s) [157/174]
  PASS viewer/test/app-follow-through-quota.test.js (0.7s) [158/174]
  PASS viewer/test/app-openrouter-usage.test.js (0.7s) [159/174]
  PASS viewer/test/app-lead-receipt-limits.test.js (0.5s) [160/174]
  PASS viewer/test/app-message-start-core.test.js (0.4s) [161/174]
  PASS viewer/test/app-session-history.test.js (0.4s) [162/174]
  PASS viewer/test/app-lead-list.test.js (0.4s) [163/174]
  PASS viewer/test/app-mockup-access.test.js (0.6s) [164/174]
  PASS viewer/test/app-agents.test.js (0.3s) [165/174]
  PASS viewer/test/app-project-schedule.test.js (0.4s) [166/174]
  PASS viewer/test/app-comparison-verifier-delivery.test.js (0.3s) [167/174]
  PASS viewer/test/app-openrouter-hub.test.js (0.3s) [168/174]
  PASS viewer/test/project-lead-known-paths.test.js (0.4s) [169/174]
  PASS viewer/test/app-kimi-archive.test.js (0.3s) [170/174]
  PASS viewer/test/app-rounds.test.js (0.3s) [171/174]
  PASS viewer/test/app-activity.test.js (0.3s) [172/174]
  PASS viewer/test/app-status.test.js (0.3s) [173/174]
  PASS viewer/test/app-questions.test.js (0.3s) [174/174]
[cache] viewer-node: 173 passed, 1 failed, 40 cached
```

`npm --prefix viewer test -- test/project-lead.test.js`

```text
exit 0
  ---
  duration_ms: 364.422755
  type: 'test'
  ...
# Subtest: Codex receipt publishes wrapper-shaped file turns and excludes adjacent internal wrappers on both routes
ok 118 - Codex receipt publishes wrapper-shaped file turns and excludes adjacent internal wrappers on both routes
  ---
  duration_ms: 123.588944
  type: 'test'
  ...
# Subtest: regression: special restart keeps open cards and silent wake keeps card answers
ok 119 - regression: special restart keeps open cards and silent wake keeps card answers
  ---
  duration_ms: 90.643865
  type: 'test'
  ...
# Subtest: deterministic machine project-lead route rejects a caller without its current copy
ok 120 - deterministic machine project-lead route rejects a caller without its current copy
  ---
  duration_ms: 19.054559
  type: 'test'
  ...
# Subtest: deterministic project-lead dispatcher fences refresh through downstream completion
ok 121 - deterministic project-lead dispatcher fences refresh through downstream completion
  ---
  duration_ms: 17.711798
  type: 'test'
  ...
# Subtest: protocol negotiation: start and pending/waiting start record follow_update_protocol >= 1 and delete absent/invalid
ok 122 - protocol negotiation: start and pending/waiting start record follow_update_protocol >= 1 and delete absent/invalid
  ---
  duration_ms: 225.410244
  type: 'test'
  ...
# Subtest: a project lead saves the first receipt before startup and publishes a later failure once
ok 123 - a project lead saves the first receipt before startup and publishes a later failure once
  ---
  duration_ms: 44.578869
  type: 'test'
  ...
# Subtest: schedule conflict responses include only cleaned schedule and handoff fields
ok 124 - schedule conflict responses include only cleaned schedule and handoff fields
  ---
  duration_ms: 77.256097
  type: 'test'
  ...
# stall {"thread":"9000027c09f8","at":"2026-12-27T23:54:24.773Z","session":"wc-9000027c09f8-lead","reason":"ended","step":0,"outcome":"reported"}
# stall {"thread":"9000027c09f8","at":"2026-12-27T23:54:24.819Z","session":"wc-9000027c09f8-lead","reason":"ended","step":0,"outcome":"cleared","cause":"replaced"}
# Subtest: Restart lead 4: automatic project lead recovery goes first and a failure exposes the card
    # Subtest: successful recovery
    ok 1 - successful recovery
      ---
      duration_ms: 112.475452
      type: 'test'
      ...
# stall {"thread":"822e2eeb4379","at":"2026-12-27T23:54:24.887Z","session":"wc-822e2eeb4379-lead","reason":"ended","step":0,"outcome":"reported"}
# stall {"thread":"822e2eeb4379","at":"2026-12-27T23:54:24.910Z","session":"wc-822e2eeb4379-lead-2","reason":"startup","step":0,"outcome":"reported"}
# stall {"thread":"822e2eeb4379","at":"2026-12-27T23:54:24.913Z","session":"wc-822e2eeb4379-lead","reason":"ended","step":0,"outcome":"cleared","cause":"replaced"}
# stall {"thread":"822e2eeb4379","at":"2026-12-27T23:54:24.913Z","session":"wc-822e2eeb4379-lead-2","reason":"startup","step":2,"outcome":"card"}
    # Subtest: failed recovery
    ok 2 - failed recovery
      ---
      duration_ms: 94.183053
      type: 'test'
      ...
    1..2
ok 125 - Restart lead 4: automatic project lead recovery goes first and a failure exposes the card
  ---
  duration_ms: 207.19358
  type: 'test'
  ...
1..125
# tests 127
# suites 0
# pass 127
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 63221.686527
```

`node test-support/supervised-run.js --timeout-ms 3600000 --label viewer-browser -- node test-support/cached-run.js --suite viewer-browser`

```text
exit 0
  PASS viewer/test/app-message-start.spec.js (3.2s) [2/80]
  PASS viewer/test/app-peer-lines.spec.js (3.4s) [3/80]
  PASS viewer/test/app-file-preview.spec.js (3.7s) [4/80]
  PASS viewer/test/app-fonts.spec.js (3.5s) [5/80]
  PASS viewer/test/browser.spec.js (115.7s) [6/80]
  PASS viewer/test/app-mockups.spec.js (264.3s) [7/80]
  PASS viewer/test/app-threads.spec.js (198.0s) [8/80]
  PASS viewer/test/app-assistant-popup.spec.js (186.3s) [9/80]
  PASS viewer/test/app-thread-header-menu.spec.js (181.3s) [10/80]
  PASS viewer/test/app-views.spec.js (146.4s) [11/80]
  PASS viewer/test/app-picture-zoom.spec.js (106.3s) [12/80]
  PASS viewer/test/app-voice.spec.js (106.4s) [13/80]
  PASS viewer/test/app-thread-helpers.spec.js (157.6s) [14/80]
  PASS viewer/test/app-agents-decks.spec.js (129.8s) [15/80]
  PASS viewer/test/app-settings.spec.js (98.2s) [16/80]
  PASS viewer/test/app-project-lead.spec.js (97.2s) [17/80]
  PASS viewer/test/app-chat-stability.spec.js (110.8s) [18/80]
  PASS viewer/test/app-project-schedule.spec.js (34.0s) [19/80]
  PASS viewer/test/app-project-tools.spec.js (96.6s) [20/80]
  PASS viewer/test/background-rendering.spec.js (73.7s) [21/80]
  PASS viewer/test/app-project-board.spec.js (39.5s) [22/80]
  PASS viewer/test/app-ui.spec.js (74.4s) [23/80]
  PASS viewer/test/app-harnesses.spec.js (69.3s) [24/80]
  PASS viewer/test/app-command-card.spec.js (65.6s) [25/80]
  PASS viewer/test/problem-report.spec.js (38.1s) [26/80]
  PASS viewer/test/app-spot-comment.spec.js (64.8s) [27/80]
  PASS viewer/test/app-thread-search.spec.js (27.1s) [28/80]
  PASS viewer/test/app-assistant.spec.js (29.5s) [29/80]
  PASS viewer/test/app-terminal-controls.spec.js (42.8s) [30/80]
  PASS viewer/test/theme-rendering.spec.js (44.9s) [31/80]
  PASS viewer/test/app-multi-repo.spec.js (45.4s) [32/80]
  PASS viewer/test/app-send-now.spec.js (42.1s) [33/80]
  PASS viewer/test/app-private-secret-card.spec.js (26.2s) [34/80]
  PASS viewer/test/app-merged.spec.js (33.5s) [35/80]
  PASS viewer/test/app-try.spec.js (34.2s) [36/80]
  PASS viewer/test/app-accounts.spec.js (28.9s) [37/80]
  PASS viewer/test/app-handoff.spec.js (25.1s) [38/80]
  PASS viewer/test/theme-editor.spec.js (30.2s) [39/80]
  PASS viewer/test/background-editor.spec.js (22.9s) [40/80]
  PASS viewer/test/app-remove-project.spec.js (19.8s) [41/80]
  PASS viewer/test/app-new-thread.spec.js (16.9s) [42/80]
  PASS viewer/test/app-verification-options.spec.js (20.3s) [43/80]
  PASS viewer/test/background-settings-surfaces.spec.js (17.1s) [44/80]
  PASS viewer/test/app-screenshot-view.spec.js (16.0s) [45/80]
  PASS viewer/test/run.spec.js (17.6s) [46/80]
  PASS viewer/test/app-doc.spec.js (14.5s) [47/80]
  PASS viewer/test/app-asides.spec.js (16.9s) [48/80]
  PASS viewer/test/app-settings-hold.spec.js (14.4s) [49/80]
  PASS viewer/test/app-diagrams-uploads.spec.js (15.9s) [50/80]
  PASS viewer/test/app-mockup-png.spec.js (12.4s) [51/80]
  PASS viewer/test/app-pictures.spec.js (14.4s) [52/80]
  PASS viewer/test/app-packages.spec.js (14.2s) [53/80]
  PASS viewer/test/app-edit-stub.spec.js (14.9s) [54/80]
  PASS viewer/test/touch.spec.js (10.5s) [55/80]
  PASS viewer/test/app-files-followup.spec.js (11.3s) [56/80]
  PASS viewer/test/app-updates.spec.js (11.2s) [57/80]
  PASS viewer/test/project-setup.spec.js (12.0s) [58/80]
  PASS viewer/test/app-check-card.spec.js (11.6s) [59/80]
  PASS viewer/test/app-picture-download.spec.js (9.8s) [60/80]
  PASS viewer/test/app-take-back.spec.js (11.8s) [61/80]
  PASS viewer/test/app-lessons.spec.js (9.9s) [62/80]
  PASS viewer/test/app-assistant-phone.spec.js (10.6s) [63/80]
  PASS viewer/test/app-repo-law.spec.js (5.5s) [64/80]
  PASS viewer/test/app-hidden-tabs.spec.js (11.0s) [65/80]
  PASS viewer/test/app-diagram-sensitivity.spec.js (9.5s) [66/80]
  PASS viewer/test/app-sudo.spec.js (8.2s) [67/80]
  PASS viewer/test/app-archive-handoff.spec.js (6.1s) [68/80]
  PASS viewer/test/pages.spec.js (4.5s) [69/80]
  PASS viewer/test/app-files.spec.js (8.0s) [70/80]
  PASS viewer/test/app-needs.spec.js (9.2s) [71/80]
  PASS viewer/test/background-network.spec.js (6.7s) [72/80]
  PASS viewer/test/app-post-verify.spec.js (3.7s) [73/80]
  PASS viewer/test/app-drafts.spec.js (6.5s) [74/80]
  PASS viewer/test/check-reorder.spec.js (4.1s) [75/80]
  PASS viewer/test/app-pr-ci-wait.spec.js (3.3s) [76/80]
  PASS viewer/test/background-readiness.spec.js (2.8s) [77/80]
  PASS viewer/test/app-reach.spec.js (3.0s) [78/80]
  PASS viewer/test/app-agents-account.spec.js (2.7s) [79/80]
  PASS viewer/test/app-permit.spec.js (2.6s) [80/80]
[cache] viewer-browser: 80 passed, 0 failed, 3 cached
```

The broad Node failure excerpt (the runner retained only the end of the failed file):

```text
12:  FAIL viewer/test/project-lead.test.js (exit 1, 208.2s) [11/174]
13-# Subtest: schedule conflict responses include only cleaned schedule and handoff fields
14-ok 124 - schedule conflict responses include only cleaned schedule and handoff fields
15-  ---
16-  duration_ms: 87.273465
17-  type: 'test'
18-  ...
19-# stall {"thread":"c12a844c4a83","at":"2026-12-27T23:49:07.228Z","session":"wc-c12a844c4a83-lead","reason":"ended","step":0,"outcome":"reported"}
20-# stall {"thread":"c12a844c4a83","at":"2026-12-27T23:49:07.311Z","session":"wc-c12a844c4a83-lead","reason":"ended","step":0,"outcome":"cleared","cause":"replaced"}
21-# Subtest: Restart lead 4: automatic project lead recovery goes first and a failure exposes the card
22-    # Subtest: successful recovery
23-    ok 1 - successful recovery
24-      ---
25-      duration_ms: 195.149888
26-      type: 'test'
27-      ...
28-# stall {"thread":"7654029120c1","at":"2026-12-27T23:49:07.426Z","session":"wc-7654029120c1-lead","reason":"ended","step":0,"outcome":"reported"}
29-# stall {"thread":"7654029120c1","at":"2026-12-27T23:49:07.455Z","session":"wc-7654029120c1-lead-2","reason":"startup","step":0,"outcome":"reported"}
30-# stall {"thread":"7654029120c1","at":"2026-12-27T23:49:07.459Z","session":"wc-7654029120c1-lead","reason":"ended","step":0,"outcome":"cleared","cause":"replaced"}
31-# stall {"thread":"7654029120c1","at":"2026-12-27T23:49:07.459Z","session":"wc-7654029120c1-lead-2","reason":"startup","step":2,"outcome":"card"}
32-    # Subtest: failed recovery
33-    ok 2 - failed recovery
34-      ---
35-      duration_ms: 147.814416
36-      type: 'test'
37-      ...
38-    1..2
39-ok 125 - Restart lead 4: automatic project lead recovery goes first and a failure exposes the card
40-  ---
41-  duration_ms: 343.756
42-  type: 'test'
```

The picker also prints machine and secret-helper commands; this worker was instructed to run the viewer commands only. No live service or machine state was touched.
