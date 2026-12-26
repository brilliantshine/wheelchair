# T2a — Stop a stalled helper after confirmed inactivity

The quiet pass stops a reported helper only after the report and its last observed activity are at least five minutes old. It checks the same launch on a fresh roster and checks terminal typing immediately before invoking the managed stop. The existing stop path confirms exit, keeps the checkout and branch, and gives the starter private recovery. Both transports were tested through the real hub with fake machine replies and an injected clock.

## Changes

- `viewer/app/quiet.js` owns the stop decision, refusal interval, reason precedence, reminder and metadata log. `stopStalled(hub, thread, session, { wait })` runs under the caller's thread lock and returns `null`, `stopped`, `pending` or `refused`. The caller saves the outcome. `wait: false` skips the two waits and still requires exact activity evidence, the hold checks and an idle lease for terminals.
- `viewer/app/native-activity.js` provides the restored `evidence(hub, thread, session, now)` API for an exact launch. It expires the cached observation after 45 seconds.
- `viewer/app/helper-recovery.js` adds the staged terminal draft to the private recovery record when the existing exit capture runs. `viewer/app/sessions.js` and `viewer/app/chat-comparisons.js` keep the staged and confirmed records out of public projections.
- `viewer/app/thread-work.js` already delegates `quiet_check` to `quiet.needsCheck`. The restored predicate includes open stalls and its tests exercise index admission.
- `viewer/test/app-quiet.test.js` drives reports, the scheduled pass, the manual-time override, the roster sweep and authenticated recovery reads. The restored helper, index and handoff tests also cover roster identity and private state.

The detector calls to `clear(thread, session, cause)` belong to T2c. The lead seam remains available for T3. Verification used the roster contract from the T2a brief. Verification of machine-generated activity timestamps belongs to the T1 integration.

## Cause

- The ladder reported stalls without an automatic stop decision. `quiet.js` holds the thread lock and can validate the launch, activity and typing lease immediately before the stop. `helper-recovery.js` takes the staged draft during exit capture because the presence of a recovery record already signals that the helper has stopped.
- `quiet.js` reused the first notice for reminders, allowed a progress report to overwrite another open reason, and cleared stalls without an audit entry. The ladder owns those decisions.
- The draft test exposed a path through `chat-cache.serializeChatJson` that accepts nested records independently of `publicSession`. The shared privacy list in `chat-comparisons.js` omitted the confirmed recovery record, so the draft lost that protection as soon as capture moved it into the record.
- The first combined validation let the roster sweep's detached retry acquire the test thread lock between two explicitly driven sweeps. The second sweep correctly skipped that locked thread. The test fixture suppresses the detached queue wake so it controls the two sweeps.

## Numbered tests

| # | File | Test |
|---|---|---|
| 1 | `viewer/test/app-quiet.test.js` | stall stop confirms a tmux helper and gives its starter private recovery |
| 1 | `viewer/test/app-quiet.test.js` | stall stop confirms a native helper and gives its starter private recovery |
| 2 | `viewer/test/app-quiet.test.js` | stall pass at 4:59 makes no machine calls |
| 3 | `viewer/test/app-quiet.test.js` | stall with no activity reminds at 30 and 60 minutes without making machine calls |
| 4 | `viewer/test/app-quiet.test.js` | stall activity after report delays the stop by five minutes |
| 5 | `viewer/test/app-quiet.test.js` | stall stop defers when the fresh roster shows activity or lacks evidence |
| 6 | `viewer/test/app-quiet.test.js` | stall stop requires an idle typing lease and calls DELETE immediately after the pane read |
| 7 | `viewer/test/app-quiet.test.js` | stall stop requires an idle typing lease and calls DELETE immediately after the pane read |
| 8 | `viewer/test/app-quiet.test.js` | stall with a running tmux step reminds the starter without stopping |
| 8 | `viewer/test/app-quiet.test.js` | stall with a running native step reminds the starter without stopping |
| 9 | `viewer/test/app-quiet.test.js` | stall stop leaves a helper waiting on child alone |
| 9 | `viewer/test/app-quiet.test.js` | stall stop leaves a helper waiting on user alone |
| 10 | `viewer/test/app-quiet.test.js` | stall stop rejects roster evidence for another launch |
| 11 | `viewer/test/app-quiet.test.js` | stall remains open through a pending stop and the roster confirms it without another DELETE |
| 11 | `viewer/test/app-quiet.test.js` | stall survives a hub restart without repeating its first notice or stop |
| 12 | `viewer/test/app-quiet.test.js` | stall draft survives pending confirmation and is visible only in private recovery |
| 13 | `viewer/test/app-quiet.test.js` | stall progress report and newer progress leave an open queue reason alone |
| 14 | `viewer/test/app-quiet.test.js` | stall pass neither saves nor calls the machine when nothing is due |
| 15 | `viewer/test/app-quiet.test.js` | stall clear records its cause once in state and in the hub log |

The terminal order assertion covers roster GET, pane GET, DELETE and the existing confirmation roster GET. Additional cases cover refusal pacing, the permission prompt gate and the wait override. The new tests preserve the existing expectations of the prior quiet-turn stages.

## Choices

- `quiet.js` uses the existing exact roster observation matcher and requires the pane's instance and generation to match as well as its idle lease state.
- `quiet.js` accepts an absent native activity kind or the known `turn` and `response` kinds. An unfamiliar kind holds the stop.
- `quiet.js` honors archive input holds, typing transfers, launch waiting and planning's separate retirement path before entering the ordinary managed stop.
- `quiet.js` records the retry timestamp on the open stall. A returned pending stop advances the stall to step 2 so a roster observation that temporarily shows the helper running cannot cause another DELETE for that stall.
- `quiet.js` supports an optional hub argument to timestamp a clear on the injected clock. The three-argument form still works.
- `quiet.js` logs reminders as `reminded` at step 1. The initial notice still logs `told`.
- `helper-recovery.js` consumes one staged `draft` item keyed by stall ID. Staging remains private while the stop is pending, and a refusal discards it so a later attempt uses the latest pane.
- `chat-comparisons.js` protects the whole confirmed recovery record in shared serialization as well as the new staging field.
- `app-quiet.test.js` reopens the same saved state in a second hub to exercise restart and uses the actual session request handler for recovery reads. It controls queue retry wakes and tests a still-running roster before exit confirmation as part of the pending case.

## Documentation for T5

- `viewer/AGENTS.md:23,44,59` needs the draft item, exact-launch evidence for terminals and native agents, and the automatic stop and reminder in the quiet pass.
- `viewer/app/API.md:438` describes recovery items as queue evidence. It needs the private draft variant and the timing of availability after confirmed exit.
- `docs/guide/threads.md:142-148` and its `docs/guide/README.md:21` index entry need to cover the stop and draft recovery. The quiet-screen and missed-message sections still describe the existing detectors, whose cutover is assigned separately.
- `protocol/app/lead.md:1714` and `protocol/app/sub-lead.md:207` describe stopping after five minutes without activity. Add the requirement for positive evidence and the hold conditions, plus the 30-minute reminder. `protocol/app/cards.md:340-349` needs the draft item in recovery.
- Remap source references to shifted lines in `docs/guide/projects-and-tools.md:61`, `docs/guide/agents-and-models.md:64`, `docs/guide/threads.md:78,124,140,148,160,309`, `docs/guide/asides-diagrams-mockups.md:67` and `docs/guide/assistant-and-project-lead.md:55,129,169`.
- The problem report's named-field projection of the stall log belongs to T4.

## Validation

The commands ran in the worktree with isolated fixtures. The picker selected broad viewer, browser and machine dependencies. The additional viewer command below covers the selected helper recovery, stop, roster and public session projections in this task's area. Each mutation was restored before the final suites.

### Restored commit

`npm --prefix viewer test -- test/app-quiet.test.js test/app-thread-work.test.js test/app-thread-helpers.test.js test/app-handoff.test.js`

```text
exit 0
ok 133 - the route returns the selection through the thread guard and refuses unknown threads
  ---
  duration_ms: 19.060235
  type: 'test'
  ...
# Subtest: over the server: browser token succeeds, no credentials is refused, the machine secret matches the chat route, unknown thread is 404
ok 134 - over the server: browser token succeeds, no credentials is refused, the machine secret matches the chat route, unknown thread is 404
  ---
  duration_ms: 1233.807632
  type: 'test'
  ...
# Subtest: native activity follows the exact session and turn, with only counters in both status views
ok 135 - native activity follows the exact session and turn, with only counters in both status views
  ---
  duration_ms: 12.468065
  type: 'test'
  ...
# Subtest: an unanswered launch is distinct from a provider wait and keeps the request private
ok 136 - an unanswered launch is distinct from a provider wait and keeps the request private
  ---
  duration_ms: 0.921417
  type: 'test'
  ...
# Subtest: a live worker running a follow-up turn after a blocked result appears in helpers with its live native step
ok 137 - a live worker running a follow-up turn after a blocked result appears in helpers with its live native step
  ---
  duration_ms: 1.234216
  type: 'test'
  ...
# Subtest: quiet index seeds open stalls, live turns, ended leads, idle checks and retired cards
ok 138 - quiet index seeds open stalls, live turns, ended leads, idle checks and retired cards
  ---
  duration_ms: 30.863928
  type: 'test'
  ...
# Subtest: ThreadWork indexes each scheduled work kind and respects archived boundaries
ok 139 - ThreadWork indexes each scheduled work kind and respects archived boundaries
  ---
  duration_ms: 5.954487
  type: 'test'
  ...
# Subtest: ThreadWork probe guards 404 pruning against concurrent writes without retaining idle metadata
ok 140 - ThreadWork probe guards 404 pruning against concurrent writes without retaining idle metadata
  ---
  duration_ms: 0.587877
  type: 'test'
  ...
# Subtest: ThreadWork startup seeding does not regress writes or deletions committed during seed
ok 141 - ThreadWork startup seeding does not regress writes or deletions committed during seed
  ---
  duration_ms: 0.590422
  type: 'test'
  ...
# Subtest: ThreadWork.candidateIds seeds once lazily and avoids subsequent allThreads scans
ok 142 - ThreadWork.candidateIds seeds once lazily and avoids subsequent allThreads scans
  ---
  duration_ms: 0.431347
  type: 'test'
  ...
# Subtest: queue retry index retains only the exact running retried generation with an empty queue
ok 143 - queue retry index retains only the exact running retried generation with an empty queue
  ---
  duration_ms: 3.20229
  type: 'test'
  ...
# Subtest: each S2/S3 kind enters and leaves its bucket on apply and remove, and a throwing predicate counts the thread in
ok 144 - each S2/S3 kind enters and leaves its bucket on apply and remove, and a throwing predicate counts the thread in
  ---
  duration_ms: 11.073111
  type: 'test'
  ...
1..144
# tests 144
# suites 0
# pass 144
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 27798.007672
```

### Required final suite

`npm --prefix viewer test -- test/app-quiet.test.js test/app-thread-work.test.js test/app-thread-helpers.test.js test/app-handoff.test.js`

```text
exit 0
ok 154 - the route returns the selection through the thread guard and refuses unknown threads
  ---
  duration_ms: 43.426482
  type: 'test'
  ...
# Subtest: over the server: browser token succeeds, no credentials is refused, the machine secret matches the chat route, unknown thread is 404
ok 155 - over the server: browser token succeeds, no credentials is refused, the machine secret matches the chat route, unknown thread is 404
  ---
  duration_ms: 2417.032886
  type: 'test'
  ...
# Subtest: native activity follows the exact session and turn, with only counters in both status views
ok 156 - native activity follows the exact session and turn, with only counters in both status views
  ---
  duration_ms: 10.10996
  type: 'test'
  ...
# Subtest: an unanswered launch is distinct from a provider wait and keeps the request private
ok 157 - an unanswered launch is distinct from a provider wait and keeps the request private
  ---
  duration_ms: 0.891352
  type: 'test'
  ...
# Subtest: a live worker running a follow-up turn after a blocked result appears in helpers with its live native step
ok 158 - a live worker running a follow-up turn after a blocked result appears in helpers with its live native step
  ---
  duration_ms: 0.851004
  type: 'test'
  ...
# Subtest: quiet index seeds open stalls, live turns, ended leads, idle checks and retired cards
ok 159 - quiet index seeds open stalls, live turns, ended leads, idle checks and retired cards
  ---
  duration_ms: 48.498765
  type: 'test'
  ...
# Subtest: ThreadWork indexes each scheduled work kind and respects archived boundaries
ok 160 - ThreadWork indexes each scheduled work kind and respects archived boundaries
  ---
  duration_ms: 2.030035
  type: 'test'
  ...
# Subtest: ThreadWork probe guards 404 pruning against concurrent writes without retaining idle metadata
ok 161 - ThreadWork probe guards 404 pruning against concurrent writes without retaining idle metadata
  ---
  duration_ms: 0.751725
  type: 'test'
  ...
# Subtest: ThreadWork startup seeding does not regress writes or deletions committed during seed
ok 162 - ThreadWork startup seeding does not regress writes or deletions committed during seed
  ---
  duration_ms: 0.916831
  type: 'test'
  ...
# Subtest: ThreadWork.candidateIds seeds once lazily and avoids subsequent allThreads scans
ok 163 - ThreadWork.candidateIds seeds once lazily and avoids subsequent allThreads scans
  ---
  duration_ms: 0.553116
  type: 'test'
  ...
# Subtest: queue retry index retains only the exact running retried generation with an empty queue
ok 164 - queue retry index retains only the exact running retried generation with an empty queue
  ---
  duration_ms: 0.892815
  type: 'test'
  ...
# Subtest: each S2/S3 kind enters and leaves its bucket on apply and remove, and a throwing predicate counts the thread in
ok 165 - each S2/S3 kind enters and leaves its bucket on apply and remove, and a throwing predicate counts the thread in
  ---
  duration_ms: 24.837555
  type: 'test'
  ...
1..165
# tests 165
# suites 0
# pass 165
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 32203.054106
```

### Picker-selected checks

`npm --prefix viewer test -- test/app-queue-watchdog.test.js test/app-hub-delivery.test.js test/app-kimi-hub.test.js test/app-ended.test.js test/app-codex-stop.test.js test/app-native-pilot.test.js test/app-project-lead-helpers.test.js test/app-handoff-restart.test.js test/app-idle-backstop.test.js test/app-agents.test.js`

```text
exit 0
  ---
  duration_ms: 1.354386
  type: 'test'
  ...
# Subtest: pending helper stop preserves a live queue until the exact roster reconciles it
ok 195 - pending helper stop preserves a live queue until the exact roster reconciles it
  ---
  duration_ms: 105.825642
  type: 'test'
  ...
# Subtest: recovery preserves distinct legacy messages and advances ownership with durable handoff receipts
ok 196 - recovery preserves distinct legacy messages and advances ownership with durable handoff receipts
  ---
  duration_ms: 7.741414
  type: 'test'
  ...
# Subtest: private notice reminder and terminal refusal transfer custody once without a warning
ok 197 - private notice reminder and terminal refusal transfer custody once without a warning
  ---
  duration_ms: 5.91762
  type: 'test'
  ...
# Subtest: acceptance survives an owner exit without settling the helper item
ok 198 - acceptance survives an owner exit without settling the helper item
  ---
  duration_ms: 0.961856
  type: 'test'
  ...
# Subtest: departed owner notice reconciles the original exact receipt before advancing on restart
    # Subtest: accepted
    ok 1 - accepted
      ---
      duration_ms: 56.639979
      type: 'test'
      ...
    # Subtest: no_effect
    ok 2 - no_effect
      ---
      duration_ms: 32.529417
      type: 'test'
      ...
    # Subtest: pending
    ok 3 - pending
      ---
      duration_ms: 54.055656
      type: 'test'
      ...
    1..3
ok 199 - departed owner notice reconciles the original exact receipt before advancing on restart
  ---
  duration_ms: 144.353816
  type: 'test'
  ...
# Subtest: dismissed busy stall holds for same head (including cards.js queue entries without id) until head changes, case changes, or activity resumes and stalls again
ok 200 - dismissed busy stall holds for same head (including cards.js queue entries without id) until head changes, case changes, or activity resumes and stalls again
  ---
  duration_ms: 11.952554
  type: 'test'
  ...
# Subtest: dismissed idle stall and timestamp-less busy stall hold until an intervening change clears and they stall again
ok 201 - dismissed idle stall and timestamp-less busy stall hold until an intervening change clears and they stall again
  ---
  duration_ms: 3.024705
  type: 'test'
  ...
# Subtest: native activity keeps preventing false busy stalls on a worker running a follow-up turn after a blocked result
ok 202 - native activity keeps preventing false busy stalls on a worker running a follow-up turn after a blocked result
  ---
  duration_ms: 0.77469
  type: 'test'
  ...
1..202
# tests 205
# suites 0
# pass 205
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 57293.360071
```

### Test picker

`node test-support/pick-tests.js --base 3a97b343f917932e40a66ceeedbb97f1a267842d`

Selected files used by the two viewer commands above.

```text
exit 0
viewer/test/app-agents.test.js
viewer/test/app-codex-stop.test.js
viewer/test/app-ended.test.js
viewer/test/app-handoff-restart.test.js
viewer/test/app-handoff.test.js
viewer/test/app-hub-delivery.test.js
viewer/test/app-idle-backstop.test.js
viewer/test/app-kimi-hub.test.js
viewer/test/app-native-pilot.test.js
viewer/test/app-project-lead-helpers.test.js
viewer/test/app-queue-watchdog.test.js
viewer/test/app-quiet.test.js
viewer/test/app-thread-helpers.test.js
viewer/test/app-thread-work.test.js
```

### Regression checks

Each line comes from a separate `node --test --test-name-pattern=<case> viewer/test/app-quiet.test.js` run with a temporary regression. The exit status of 1 means the named tests detected it.

```text
1 exit 1 | stall stop confirms a tmux helper and gives its starter private recovery | stall stop confirms a native helper and gives its starter private recovery
2 exit 1 | stall pass at 4:59 makes no machine calls
3 exit 1 | stall with no activity reminds at 30 and 60 minutes without making machine calls
4 exit 1 | stall activity after report delays the stop by five minutes
5 exit 1 | stall stop defers when the fresh roster shows activity or lacks evidence
6 exit 1 | stall stop requires an idle typing lease and calls DELETE immediately after the pane read
7 exit 1 | stall stop requires an idle typing lease and calls DELETE immediately after the pane read
8 exit 1 | stall with a running tmux step reminds the starter without stopping | stall with a running native step reminds the starter without stopping
9 exit 1 | stall stop leaves a helper waiting on child alone | stall stop leaves a helper waiting on user alone | stall stop leaves a helper waiting on permission alone
10 exit 1 | stall stop rejects roster evidence for another launch
11 pending exit 1 | stall remains open through a pending stop and the roster confirms it without another DELETE
11 restart exit 1 | stall survives a hub restart without repeating its first notice or stop
12 custody exit 1 | stall draft survives pending confirmation and is visible only in private recovery
12 privacy exit 1 | stall draft survives pending confirmation and is visible only in private recovery
13 exit 1 | stall progress report and newer progress leave an open queue reason alone
14 exit 1 | stall pass neither saves nor calls the machine when nothing is due
15 exit 1 | stall clear records its cause once in state and in the hub log
refusal exit 1 | stall retries a stop refusal at most once a minute
wait override exit 1 | stall wait override still needs fresh evidence and an idle lease
```

### Focused suite after fixture corrections

`node --test --test-name-pattern='^stall ' viewer/test/app-quiet.test.js`

```text
exit 0
ok 24 - stall wait override still needs fresh evidence and an idle lease
  ---
  duration_ms: 34.416304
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
# duration_ms 908.715688
```

### Failures corrected during development

```text
exit 1
not ok 20 - stall draft survives pending confirmation and is visible only in private recovery
  ---
  duration_ms: 99.661994
  type: 'test'
  location: 'viewer/test/app-quiet.test.js:782:1'
  failureType: 'testCodeFailure'
  error: |-
    The expression evaluated to a falsy value:
    
exit 1
not ok 133 - stall remains open through a pending stop and the roster confirms it without another DELETE
  ---
  duration_ms: 118.104301
  type: 'test'
  location: 'viewer/test/app-quiet.test.js:745:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:
    + actual - expected
```
