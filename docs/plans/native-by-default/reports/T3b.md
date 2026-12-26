# T3b — Native usage limits and replacement placement

Current native usage failures hold the agent and its queued input. The queue pass reports a limit when normal placement finds another eligible account. It asks the existing ladder to stop a helper immediately when activity evidence permits. A lead stays live for the Restart lead action. If placement cannot find another eligible account, the queue waits silently, receives one `Continue.` at reset and delivers the waiting messages in order.

## Changes

- `viewer/app/sessions.js` admits a native limit only for the current launch and tracked turn or its verified completion receipt. Worker, reviewer and verifier role launches already use the same completion hold as leads. The hub uses the provider event's observation time for ordering and its own clock for deadlines. It clears quiet reminders from the failed turn and leaves subsequent queue entries held.
- `viewer/app/lead-recovery.js` interprets the ordinary reset and its one-hour fallback on the injected clock. `viewer/app/agy-admission.js` uses that clock when checking pool eligibility. `viewer/app/quota-pending.js` uses it for retry backoff and due work.
- `viewer/app/sessions.js` and `viewer/app/balancer.js` share the initial account choice with the indexed queue pass. The pass reads the original placement request in `_placement`, or the saved provider, pool and comparison binding for old sessions. `viewer/app/usage.js` runs lazy quota migration against a private snapshot during a preview so the choice writes no usage or reservation. Enrolled third-party delivery skips the Gemini account-wide reading.
- `viewer/app/sessions.js` and `viewer/app/chat-comparisons.js` exclude `_placement` from public records. The existing problem-report and handoff projections already allowlist the fields they emit. The tests exercise both projections with a populated placement request.
- The lead test runs through native event intake and the real queue pass, then uses the same placement entry point as a restart and verifies the alternate account. The sub-lead owns pressing the merged Restart lead card for C7.

## Cause

- `sessions.js` calculated its fallback from the event receipt timestamp, and `lead-recovery.js` evaluated resets against wall time. The terminal expired-event branch also used wall time on native failures. A valid delayed limit could therefore be treated as already expired. The usage-limit owner now calculates the deadline from the hub clock. The pool retry clock follows the same source.
- `sessions.js` let unmatched native limit completions fall through to generic failure. That path could end a newer turn or tell a helper's starter. Native usage failure now requires the current turn and never falls through to generic failure.
- Placement chose an account in launch preparation and then discarded the original constraints. The queue pass could neither ask about the actual replacement nor revisit the question for an empty queue. It now calls the same choice, using the original request, from the indexed native hold. Usage migration also used to persist a write during the choice, so the preview applies the same migration to a private copy.
- `sessions.js` checked the Gemini reading for all enrolled sessions on the Antigravity account. Third-party delivery now avoids that Gemini-only blocker.

## Numbered tests

| # | Existing file | Test |
|---|---|---|
| 1 | `viewer/test/app-native-pilot.test.js` | `native usage failure records the account reset once for the current launch and turn` exercises machine completion output through `Hub.event` for lead, worker, reviewer and verifier, an older launch, an older turn, delayed delivery and replay. |
| 2 | `viewer/test/app-native-pilot.test.js` | `no native room keeps the watchdog silent and delivers the continuation and queued messages once after reset` checks the watchdog, cards, notices, actual machine submits and two Hub reopenings. |
| 3 and C7 placement | `viewer/test/app-native-pilot.test.js` | `a lead reports a native limit once when another pinned account has room, including later availability` covers the first pass, room appearing later and the account chosen by restart placement. |
| 4 | `viewer/test/app-native-pilot.test.js` | `native helper limit uses the immediate stop ladder and keeps checkout and private messages` checks one limit notice, immediate confirmed stop, authenticated custody, and refusal without roster activity. |
| 5 and C3 | `viewer/test/app-agy-balancer.test.js` | `native third-party limit fences its pool through an inventory failure and attributes after retry` drives real intake, pending attribution, other-pool placement and successful retry. |
| 6 | `viewer/test/app-balancer.test.js`, `viewer/test/app-agy-balancer.test.js` | `replacement placement previews the same account as a real start without saving or reserving` covers a pinned lead, verifier avoidance, comparison sub-lead and paused account. The C3 test also compares a quota-pool preview with its real start. |
| 7 | `viewer/test/app-native-pilot.test.js` | `native limit waits for a verifier avoidance constraint or an unanswerable placement` checks both refusal cases through intake and pass. The later-room subtest of test 3 omits `_placement` and exercises the saved binding. |
| 8 | `viewer/test/app-balancer.test.js`, `viewer/test/problem-report.test.js`, `viewer/test/app-handoff.test.js` | The placement parity test checks `publicSession` and shared serialization. `1: thread details allowlist excludes private fields` checks the problem report. `handoff excludes saved stall state and placement requests` checks the export. |

## Integration finding

The picker found one stale expectation in `viewer/test/app-restart-routing.test.js:438`, outside this task's ownership. The `limit` row creates a helper without a native launch, injects only `native_limit: true` and expects a separate direct turn-failed message. Spec 3.7 replaces that behavior with a silent hold or a ladder report after placement. The isolated rerun reproduced the failure. The lead has the location and the proposed removal of the stale row. The real-machine-format tests cover both limit outcomes and preserve the independent plain, authentication and context behavior.

The earlier test for an old lead hold remains. The lead-only fixture for current usage failure now uses real completion output, an injected clock and helper cases. The handoff and problem-report privacy checks retain their previous assertions. No existing behavior assertion was removed in this task.

## Choices

- `sessions.js` preserves the observed machine event time separately from the hub decision clock. Legacy undated holds keep the established historical one-hour fallback from their saved observation.
- `sessions.js` runs settlement before the room query, then rechecks the deadline after placement I/O. One lead report remains open for the ladder. If a helper still lacks evidence, later passes can ask the same stop owner again without repeating the first limit notice.
- `sessions.js` retains verification round and slot coordinates plus the existing placement options affecting purpose, post-verification and model availability. The original text and other start payload fields are excluded. An old session stays within its saved provider. A legacy settings file awaiting migration, a mismatched comparison binding or a failed placement query leaves the hold in place.
- `sessions.js` evaluates a comparison sub-lead replacement on a copied thread with the original marked stopped, so the normal comparison replacement preference applies.
- `usage.js` isolates the preview's usage snapshot to its async call. The existing quota migration can interpret legacy readings without changing the saved file or scheduling a refresh.
- `app-native-pilot.test.js` waits for the persisted acceptance receipt between fixture completions because the real event route schedules delivery asynchronously. The private recovery notice after a confirmed stop is distinct from the one limit report and keeps its existing custody function.

## Documentation for T5

- `docs/guide/agents-and-models.md:41` describes live account switching without qualifying the terminal path. Add the native wait, restart card and helper outcome.
- `viewer/app/API.md:37` should mention automatic reset settlement and the single `Continue.` while retaining the distinction between continuation and replay. `viewer/app/API.md:242` should distinguish confirmed native limits from generic turn failure and document the tracked-turn requirement.
- `protocol/app/sub-lead.md:207` and `protocol/app/lead.md:1714` describe the five-minute wait. A native usage failure with eligible room attempts stop immediately and still requires activity evidence.
- `viewer/AGENTS.md` should describe the native limit candidates in the `queue_retry` index and the read-only placement preview on quota data. Remap shifted source references in the guide and router at T5.

## Validation

### Part 1 focused

`node --test --test-name-pattern='native usage failure records|limit pass finds' viewer/test/app-native-pilot.test.js`

```text
exit 0
TAP version 13
# Subtest: native usage failure records the account reset once for the current launch and turn
    # Subtest: lead/claude
    ok 1 - lead/claude
      ---
      duration_ms: 113.372443
      type: 'test'
      ...
    # Subtest: lead/codex
    ok 2 - lead/codex
      ---
      duration_ms: 40.773882
      type: 'test'
      ...
    # Subtest: worker/codex
    ok 3 - worker/codex
      ---
      duration_ms: 40.072059
      type: 'test'
      ...
    # Subtest: reviewer/claude
    ok 4 - reviewer/claude
      ---
      duration_ms: 28.935483
      type: 'test'
      ...
    # Subtest: verifier/codex
    ok 5 - verifier/codex
      ---
      duration_ms: 25.684946
      type: 'test'
      ...
    1..5
ok 1 - native usage failure records the account reset once for the current launch and turn
  ---
  duration_ms: 332.109036
  type: 'test'
  ...
# Subtest: limit pass finds an old native hold and resumes it once across hub restart
ok 2 - limit pass finds an old native hold and resumes it once across hub restart
  ---
  duration_ms: 42.52674
  type: 'test'
  ...
1..2
# tests 7
# suites 0
# pass 7
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 585.998945
```

### Part 2 focused

`node --test --test-name-pattern='native room|pinned account|native helper limit|native limit waits|native third-party limit|replacement placement previews' viewer/test/app-native-pilot.test.js viewer/test/app-agy-balancer.test.js viewer/test/app-balancer.test.js`

```text
exit 0
# Subtest: no native room keeps the watchdog silent and delivers the continuation and queued messages once after reset
ok 3 - no native room keeps the watchdog silent and delivers the continuation and queued messages once after reset
  ---
  duration_ms: 215.820518
  type: 'test'
  ...
# stall {"thread":"native-usage","at":"2030-02-01T12:00:00.000Z","session":"wc-native-usage-lead","reason":"limit","step":0,"outcome":"reported"}
# Subtest: a lead reports a native limit once when another pinned account has room, including later availability
    # Subtest: first pass
    ok 1 - first pass
      ---
      duration_ms: 97.544602
      type: 'test'
      ...
# stall {"thread":"native-usage","at":"2030-02-01T12:00:00.000Z","session":"wc-native-usage-lead","reason":"limit","step":0,"outcome":"reported"}
    # Subtest: later pass
    ok 2 - later pass
      ---
      duration_ms: 24.839176
      type: 'test'
      ...
    1..2
ok 4 - a lead reports a native limit once when another pinned account has room, including later availability
  ---
  duration_ms: 123.184443
  type: 'test'
  ...
# stall {"thread":"native-usage","at":"2030-02-01T12:00:00.000Z","session":"wc-native-usage-worker","reason":"limit","step":0,"outcome":"reported"}
# stall {"thread":"native-usage","at":"2030-02-01T12:00:00.000Z","session":"wc-native-usage-worker","reason":"limit","step":1,"outcome":"told"}
# stall {"thread":"native-usage","at":"2030-02-01T12:00:00.000Z","session":"wc-native-usage-worker","reason":"limit","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"native-usage","at":"2030-02-01T12:00:00.000Z","session":"wc-native-usage-worker","reason":"limit","step":2,"outcome":"stopped"}
# Subtest: native helper limit uses the immediate stop ladder and keeps checkout and private messages
    # Subtest: activity evidence
    ok 1 - activity evidence
      ---
      duration_ms: 59.601547
      type: 'test'
      ...
# stall {"thread":"native-usage","at":"2030-02-01T12:00:00.000Z","session":"wc-native-usage-worker","reason":"limit","step":0,"outcome":"reported"}
# stall {"thread":"native-usage","at":"2030-02-01T12:00:00.000Z","session":"wc-native-usage-worker","reason":"limit","step":1,"outcome":"told"}
    # Subtest: unobservable
    ok 2 - unobservable
      ---
      duration_ms: 17.620534
      type: 'test'
      ...
    1..2
ok 5 - native helper limit uses the immediate stop ladder and keeps checkout and private messages
  ---
  duration_ms: 77.738491
  type: 'test'
  ...
# Subtest: native limit waits for a verifier avoidance constraint or an unanswerable placement
    # Subtest: avoided provider
    ok 1 - avoided provider
      ---
      duration_ms: 14.777125
      type: 'test'
      ...
    # Subtest: unanswerable tier
    ok 2 - unanswerable tier
      ---
      duration_ms: 12.177233
      type: 'test'
      ...
    1..2
ok 6 - native limit waits for a verifier avoidance constraint or an unanswerable placement
  ---
  duration_ms: 27.564729
  type: 'test'
  ...
1..6
# tests 16
# suites 0
# pass 16
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 562.421074
```

### Required combined suite

`cd viewer && node --test test/app-native-pilot.test.js test/app-balancer.test.js test/app-agy-balancer.test.js test/app-hub-delivery.test.js test/app-quiet.test.js test/app-handoff.test.js test/problem-report.test.js`

```text
exit 0
  ---
  duration_ms: 38.409291
  type: 'test'
  ...
# Subtest: 11 and 19: chat filters before cutting, reports incomplete and refuses an absent machine
ok 341 - 11 and 19: chat filters before cutting, reports incomplete and refuses an absent machine
  ---
  duration_ms: 8.567197
  type: 'test'
  ...
# Subtest: 12: size cut removes oldest whole lines and combines minimum counts
ok 342 - 12: size cut removes oldest whole lines and combines minimum counts
  ---
  duration_ms: 1107.872947
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40093
# Subtest: 15, 21, 22 and 23: real machine and server filter stored keys and rotating tokens
ok 343 - 15, 21, 22 and 23: real machine and server filter stored keys and rotating tokens
  ---
  duration_ms: 1046.558315
  type: 'test'
  ...
# Subtest: R3.10 note combines saved ranges with full secret values
ok 344 - R3.10 note combines saved ranges with full secret values
  ---
  duration_ms: 7.952008
  type: 'test'
  ...
# Subtest: R3.11 base shifts saved ranges across non-ASCII log lines
ok 345 - R3.11 base shifts saved ranges across non-ASCII log lines
  ---
  duration_ms: 10.212639
  type: 'test'
  ...
# Subtest: chat leaves code blocks out before the machines, the filter and the cut; a note keeps them
ok 346 - chat leaves code blocks out before the machines, the filter and the cut; a note keeps them
  ---
  duration_ms: 5.085925
  type: 'test'
  ...
# Subtest: R3.12 chat combines saved ranges with full secret values
ok 347 - R3.12 chat combines saved ranges with full secret values
  ---
  duration_ms: 6.777968
  type: 'test'
  ...
# Subtest: R4.5 base filters the printed command of a failing execFile
ok 348 - R4.5 base filters the printed command of a failing execFile
  ---
  duration_ms: 37.782821
  type: 'test'
  ...
# Subtest: R4.6 base, note and chat filter printed breaks and quoted headers
ok 349 - R4.6 base, note and chat filter printed breaks and quoted headers
  ---
  duration_ms: 15.977707
  type: 'test'
  ...
# Subtest: R5.5 base, note and chat filter IPv6 errors, written punctuation and shell defaults
ok 350 - R5.5 base, note and chat filter IPv6 errors, written punctuation and shell defaults
  ---
  duration_ms: 15.158577
  type: 'test'
  ...
# Subtest: stall history prints named safe fields and rejects forged values
ok 351 - stall history prints named safe fields and rejects forged values
  ---
  duration_ms: 2.61469
  type: 'test'
  ...
1..351
# tests 386
# suites 0
# pass 386
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 38345.714105
```

### Test picker

`node test-support/pick-tests.js --base bf28d5d59d44addc4453f6f740e637b7a91a315c`

```text
exit 0
node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node -- viewer/test/app-activity.test.js viewer/test/app-agy-admission-aside-integration.test.js viewer/test/app-agy-admission.test.js viewer/test/app-agy-balancer.test.js viewer/test/app-agy-catalog.test.js viewer/test/app-agy-placement.test.js viewer/test/app-agy-succession.test.js viewer/test/app-archive-confirmed-gaps.test.js viewer/test/app-asides.test.js viewer/test/app-balancer.test.js viewer/test/app-chat-wire.test.js viewer/test/app-chat.test.js viewer/test/app-codex-missed-turn-end.test.js viewer/test/app-codex-stop.test.js viewer/test/app-compaction.test.js viewer/test/app-comparison-fallback.test.js viewer/test/app-comparison-launch-integration.test.js viewer/test/app-comparison-launch.test.js viewer/test/app-comparison-publication-integration.test.js viewer/test/app-comparison-rounds.test.js viewer/test/app-comparison-verifier-delivery.test.js viewer/test/app-comparison-workflow-integration.test.js viewer/test/app-comparisons.test.js viewer/test/app-durable-delivery-admission.test.js viewer/test/app-durable-lead-delivery.test.js viewer/test/app-ended.test.js viewer/test/app-follow-through-http.test.js viewer/test/app-follow-through-publication.test.js viewer/test/app-follow-through-quota.test.js viewer/test/app-follow-through-restart.test.js viewer/test/app-follow-through.test.js viewer/test/app-follow-up-recovery.test.js viewer/test/app-handoff-restart.test.js viewer/test/app-handoff.test.js viewer/test/app-harnesses.test.js viewer/test/app-hub-delivery.test.js viewer/test/app-hub-planning-typing.test.js viewer/test/app-hub-runtime.test.js viewer/test/app-idle-backstop.test.js viewer/test/app-internal-agents.test.js viewer/test/app-kimi-hub.test.js viewer/test/app-kimi-settings.test.js viewer/test/app-lead-messages.test.js viewer/test/app-lead-receipt-limits.test.js viewer/test/app-lead-succession-init.test.js viewer/test/app-lead-succession-routing.test.js viewer/test/app-lead-succession.test.js viewer/test/app-live-restart.test.js viewer/test/app-message-start-core.test.js viewer/test/app-message-start-recovery.test.js viewer/test/app-message-start.test.js viewer/test/app-native-history.test.js viewer/test/app-native-pilot.test.js viewer/test/app-native-special.test.js viewer/test/app-openrouter-hub.test.js viewer/test/app-openrouter-usage.test.js viewer/test/app-planning-remote-multi.test.js viewer/test/app-planning-remote-single.test.js viewer/test/app-planning-split.test.js viewer/test/app-polling-index.test.js viewer/test/app-post-verify.test.js viewer/test/app-private-secret-card.test.js viewer/test/app-project-delegation.test.js viewer/test/app-project-follow-delivery.test.js viewer/test/app-project-follow-recovery.test.js viewer/test/app-project-lead-helpers.test.js viewer/test/app-project-lead-parity.test.js viewer/test/app-project-schedule-delivery.test.js viewer/test/app-project-schedule-e2e.test.js viewer/test/app-project-tools-card.test.js viewer/test/app-queue-watchdog.test.js viewer/test/app-quiet.test.js viewer/test/app-remove-project.test.js viewer/test/app-repo-law.test.js viewer/test/app-report-retry.test.js viewer/test/app-restart-queue.test.js viewer/test/app-restart-routing.test.js viewer/test/app-round-start.test.js viewer/test/app-rounds.test.js viewer/test/app-scan-hot-paths.test.js viewer/test/app-session-history.test.js viewer/test/app-settings.test.js viewer/test/app-shared-tools-setting.test.js viewer/test/app-signin-diagnosis.test.js viewer/test/app-succession-policy.test.js viewer/test/app-switch.test.js viewer/test/app-usage.test.js viewer/test/app-verification-options.test.js viewer/test/assistant.test.js viewer/test/branch-name.test.js viewer/test/char-hub-dispatch.test.js viewer/test/multi-repo-projects.test.js viewer/test/problem-report.test.js viewer/test/project-lead-handoffs.test.js viewer/test/project-lead-memory.test.js viewer/test/project-lead.test.js viewer/test/report-default.test.js
node test-support/supervised-run.js --timeout-ms 3600000 --label viewer-browser -- node test-support/cached-run.js --suite viewer-browser -- viewer/test/app-assistant-popup.spec.js viewer/test/app-message-start.spec.js viewer/test/app-project-lead.spec.js viewer/test/app-send-now.spec.js
node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine -- machine/test/lead-input.test.js machine/test/name-guard.test.js machine/test/session-compaction.test.js machine/test/switch-http.test.js
```

### Picker-selected placement, quota, privacy and restart checks

`node test-support/supervised-run.js --timeout-ms 900000 --label t3b-picker -- node --test viewer/test/app-agy-{admission-aside-integration,admission,catalog,placement,succession}.test.js viewer/test/app-{chat-wire,comparison-fallback,comparison-launch,comparison-rounds,comparison-verifier-delivery,comparison-workflow-integration,follow-through-quota,handoff-restart,lead-receipt-limits,lead-succession-init,lead-succession-routing,live-restart,native-special,openrouter-usage,polling-index,queue-watchdog,restart-routing,switch,usage}.test.js viewer/test/report-default.test.js`

```text
exit 1
ok 395 - third-party observations are generation and machine scoped, with independent missing-window blockers
  ---
  duration_ms: 7.896983
  type: 'test'
  ...
# Subtest: Check Once Built \#1: a split probe begun before sign-out and sign-in cannot authorize that generation
ok 396 - Check Once Built \#1: a split probe begun before sign-out and sign-in cannot authorize that generation
  ---
  duration_ms: 5.476435
  type: 'test'
  ...
# Subtest: split probes retain good siblings, failed timestamps and order independent holds
ok 397 - split probes retain good siblings, failed timestamps and order independent holds
  ---
  duration_ms: 11.996068
  type: 'test'
  ...
# Subtest: legacy generic holds migrate using bound session machine, aside evidence, and measured Gemini blockers
ok 398 - legacy generic holds migrate using bound session machine, aside evidence, and measured Gemini blockers
  ---
  duration_ms: 18.955535
  type: 'test'
  ...
# Subtest: third-party blockers have a null ETA when any exhausted window lacks a reset
ok 399 - third-party blockers have a null ETA when any exhausted window lacks a reset
  ---
  duration_ms: 4.6235
  type: 'test'
  ...
# Subtest: one split poll publishes both pools while legacy machines leave third party inactive
ok 400 - one split poll publishes both pools while legacy machines leave third party inactive
  ---
  duration_ms: 14.461272
  type: 'test'
  ...
# Subtest: old and unproven admissions cannot hold a new generation with a partial probe
ok 401 - old and unproven admissions cannot hold a new generation with a partial probe
  ---
  duration_ms: 3.820752
  type: 'test'
  ...
# Subtest: third-party weekly forecast is scoped to its machine and current generation
ok 402 - third-party weekly forecast is scoped to its machine and current generation
  ---
  duration_ms: 9.009164
  type: 'test'
  ...
# Subtest: pool helpers expose reserve eligibility, absent history retention, retry holds, and conflict withholding
ok 403 - pool helpers expose reserve eligibility, absent history retention, retry holds, and conflict withholding
  ---
  duration_ms: 12.040684
  type: 'test'
  ...
# Subtest: Gemini partial split probes show omitted windows as unknown while keeping blockers, forecast, and failed-probe preservation
ok 404 - Gemini partial split probes show omitted windows as unknown while keeping blockers, forecast, and failed-probe preservation
  ---
  duration_ms: 17.195551
  type: 'test'
  ...
# Subtest: third-party resetless retry holds publish retry_at across stale, absent, and unusable probes while rejecting old generations and clearing expired holds
ok 405 - third-party resetless retry holds publish retry_at across stale, absent, and unusable probes while rejecting old generations and clearing expired holds
  ---
  duration_ms: 19.100172
  type: 'test'
  ...
# Subtest: a manifest without report takes hook text before reading the transcript
ok 406 - a manifest without report takes hook text before reading the transcript
  ---
  duration_ms: 29.333702
  type: 'test'
  ...
1..406
# tests 409
# suites 0
# pass 408
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 14933.210225
```

### Isolated rerun of the external test file

`node --test viewer/test/app-restart-routing.test.js`

```text
exit 1
ok 12 - a closed or missing draft is never offered to a replacement lead
  ---
  duration_ms: 0.127163
  type: 'test'
  ...
# Subtest: a result that lands while a replacement lead is still on inherited input waits
ok 13 - a result that lands while a replacement lead is still on inherited input waits
  ---
  duration_ms: 0.449191
  type: 'test'
  ...
# Subtest: only the current live lead reads, closes or supersedes a draft after succession
ok 14 - only the current live lead reads, closes or supersedes a draft after succession
  ---
  duration_ms: 0.578048
  type: 'test'
  ...
# Subtest: new messages on a replacement lead never hold back a later result
ok 15 - new messages on a replacement lead never hold back a later result
  ---
  duration_ms: 0.249648
  type: 'test'
  ...
# Subtest: a gated restart still counts its predecessor messages and held context as inherited
ok 16 - a gated restart still counts its predecessor messages and held context as inherited
  ---
  duration_ms: 0.363607
  type: 'test'
  ...
# Subtest: input a predecessor releases late is inherited, and adoption waits for it to move
ok 17 - input a predecessor releases late is inherited, and adoption waits for it to move
  ---
  duration_ms: 0.44892
  type: 'test'
  ...
# Subtest: the first newer delivery ends the inheritance even when no turn end announced it
ok 18 - the first newer delivery ends the inheritance even when no turn end announced it
  ---
  duration_ms: 12.475107
  type: 'test'
  ...
# Subtest: pending restart guards project lead background starts and queue consolidation
ok 19 - pending restart guards project lead background starts and queue consolidation
  ---
  duration_ms: 8.977374
  type: 'test'
  ...
# Subtest: special live migration preserves open cards and annotates queued answers
ok 20 - special live migration preserves open cards and annotates queued answers
  ---
  duration_ms: 13.117778
  type: 'test'
  ...
# Subtest: pending restart skips auto-group and holds direct project lead messages
ok 21 - pending restart skips auto-group and holds direct project lead messages
  ---
  duration_ms: 25.845899
  type: 'test'
  ...
# Subtest: assistant holds a receipt through live replacement and retains open and answered cards
ok 22 - assistant holds a receipt through live replacement and retains open and answered cards
  ---
  duration_ms: 361.431628
  type: 'test'
  ...
# Subtest: project_lead holds a receipt through live replacement and retains open and answered cards
ok 23 - project_lead holds a receipt through live replacement and retains open and answered cards
  ---
  duration_ms: 78.171311
  type: 'test'
  ...
1..23
# tests 23
# suites 0
# pass 22
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 886.685301
```

Relevant failure from each log:

```text
not ok 300 - a good turn end renews the one carry-on, and a failure a new turn cannot fix goes straight to the starter
  ---
  duration_ms: 108.320694
  type: 'test'
  location: '<worktree>/viewer/test/app-restart-routing.test.js:438:1'
  failureType: 'testCodeFailure'
  error: |-
    limit

    1 !== 0

  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 0
  actual: 1
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (<worktree>/viewer/test/app-restart-routing.test.js:450:12)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
```

```text
not ok 9 - a good turn end renews the one carry-on, and a failure a new turn cannot fix goes straight to the starter
  ---
  duration_ms: 53.542725
  type: 'test'
  location: '<worktree>/viewer/test/app-restart-routing.test.js:438:1'
  failureType: 'testCodeFailure'
  error: |-
    limit

    1 !== 0

  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 0
  actual: 1
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (<worktree>/viewer/test/app-restart-routing.test.js:450:12)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
```

The focused fixture iterations exposed a wall-clock comparison in the terminal expiry branch, a detached queue wake that raced the next pass and a test that sent the next completion before its acceptance was durable. The final focused and required suites above include the corrections. No full run was performed.

## Saved placement request clarification

The final change shares the model, verification and comparison placement fields with launch admission. Both the direct start and the waiting reservation preserve the requested values. A retry reads the saved pending request when it needs to backfill the field. The launch attempt digest retains its previous field order.

The queue-pass query reads fresh inventory for the target machine. It filters a saved explicit provider or excluded provider before ranking, then excludes the exhausted account or Antigravity pool. A session with no original provider preference can move across providers. Older sessions are confined to their saved provider and applicable pool and comparison binding.

| Addition | Test |
|---|---|
| a. Avoided provider is the only one with room | The `avoided provider` case in `app-balancer.test.js` starts a verifier, sends a real native completion and runs the queue pass. The verifier keeps its usage hold and the pass issues no stop. |
| b and c. Any provider versus an explicit provider | `native helper placement can move an unpinned request to another provider and preserves an explicit pin` in `app-native-pilot.test.js`. The supervisor's replacement start selects Claude for the unpinned request. The same room is insufficient for an explicitly pinned GPT request. |
| d. Antigravity pool isolation | The C3 test in `app-agy-balancer.test.js` checks that the dry query and a real third-party start both wait, and a real Gemini start uses the same physical account's healthy pool. |
| e. Old session fallback | The later-room case in `app-native-pilot.test.js` reports a session with no `_placement` when a second account on its saved provider signs in. |
| f. Waited start | The paused-account case in `app-balancer.test.js` checks a worker held in the wait state, then uses the real waiting pass to start it. Its saved request retains the original provider and excludes its brief. |

### Additional choices

- `balancer.js` scopes the fresh inventory read to the target machine for the room check. First placements continue to use the usual inventory behavior.
- `sessions.js` filters explicit provider constraints before the account choice so a soft launch fallback cannot authorize a stop. Inventory failures leave the agent waiting even if a previous read showed room.
- `app-balancer.test.js` uses a quota hold to make the waited fixture ineligible while signed in. This exercises waiting without changing normal provider fallback.

### Focused clarification checks

`node --test --test-name-pattern='native room|pinned account|native helper limit|native limit waits|native helper placement|native third-party limit|replacement placement previews' viewer/test/app-native-pilot.test.js viewer/test/app-agy-balancer.test.js viewer/test/app-balancer.test.js`

```text
exit 0
  ---
  duration_ms: 192.03364
  type: 'test'
  ...
# stall {"thread":"native-usage","at":"2030-02-01T12:00:00.000Z","session":"wc-native-usage-worker","reason":"limit","step":0,"outcome":"reported"}
# stall {"thread":"native-usage","at":"2030-02-01T12:00:00.000Z","session":"wc-native-usage-worker","reason":"limit","step":1,"outcome":"told"}
# stall {"thread":"native-usage","at":"2030-02-01T12:00:00.000Z","session":"wc-native-usage-worker","reason":"limit","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"native-usage","at":"2030-02-01T12:00:00.000Z","session":"wc-native-usage-worker","reason":"limit","step":2,"outcome":"stopped"}
# Subtest: native helper limit uses the immediate stop ladder and keeps checkout and private messages
    # Subtest: activity evidence
    ok 1 - activity evidence
      ---
      duration_ms: 39.944071
      type: 'test'
      ...
# stall {"thread":"native-usage","at":"2030-02-01T12:00:00.000Z","session":"wc-native-usage-worker","reason":"limit","step":0,"outcome":"reported"}
# stall {"thread":"native-usage","at":"2030-02-01T12:00:00.000Z","session":"wc-native-usage-worker","reason":"limit","step":1,"outcome":"told"}
    # Subtest: unobservable
    ok 2 - unobservable
      ---
      duration_ms: 31.06279
      type: 'test'
      ...
    1..2
ok 5 - native helper limit uses the immediate stop ladder and keeps checkout and private messages
  ---
  duration_ms: 71.676443
  type: 'test'
  ...
# Subtest: native limit waits for a verifier avoidance constraint or an unanswerable placement
    # Subtest: avoided provider
    ok 1 - avoided provider
      ---
      duration_ms: 22.04067
      type: 'test'
      ...
    # Subtest: unanswerable tier
    ok 2 - unanswerable tier
      ---
      duration_ms: 14.179604
      type: 'test'
      ...
    1..2
ok 6 - native limit waits for a verifier avoidance constraint or an unanswerable placement
  ---
  duration_ms: 36.900748
  type: 'test'
  ...
# stall {"thread":"native-usage","at":"2030-02-01T12:00:00.000Z","session":"wc-native-usage-worker","reason":"limit","step":0,"outcome":"reported"}
# stall {"thread":"native-usage","at":"2030-02-01T12:00:00.000Z","session":"wc-native-usage-worker","reason":"limit","step":1,"outcome":"told"}
# stall {"thread":"native-usage","at":"2030-02-01T12:00:00.000Z","session":"wc-native-usage-worker","reason":"limit","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"native-usage","at":"2030-02-01T12:00:00.000Z","session":"wc-native-usage-worker","reason":"limit","step":2,"outcome":"stopped"}
# Subtest: native helper placement can move an unpinned request to another provider and preserves an explicit pin
    # Subtest: any provider
    ok 1 - any provider
      ---
      duration_ms: 144.054623
      type: 'test'
      ...
    # Subtest: explicit provider
    ok 2 - explicit provider
      ---
      duration_ms: 21.264341
      type: 'test'
      ...
    1..2
ok 7 - native helper placement can move an unpinned request to another provider and preserves an explicit pin
  ---
  duration_ms: 165.869679
  type: 'test'
  ...
1..7
# tests 19
# suites 0
# pass 19
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 966.97606
```

### Required combined suite after clarification

`cd viewer && node --test test/app-native-pilot.test.js test/app-balancer.test.js test/app-agy-balancer.test.js test/app-hub-delivery.test.js test/app-quiet.test.js test/app-handoff.test.js test/problem-report.test.js`

```text
exit 0
  ---
  duration_ms: 40.107354
  type: 'test'
  ...
# Subtest: 11 and 19: chat filters before cutting, reports incomplete and refuses an absent machine
ok 342 - 11 and 19: chat filters before cutting, reports incomplete and refuses an absent machine
  ---
  duration_ms: 9.472824
  type: 'test'
  ...
# Subtest: 12: size cut removes oldest whole lines and combines minimum counts
ok 343 - 12: size cut removes oldest whole lines and combines minimum counts
  ---
  duration_ms: 1234.008646
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41599
# Subtest: 15, 21, 22 and 23: real machine and server filter stored keys and rotating tokens
ok 344 - 15, 21, 22 and 23: real machine and server filter stored keys and rotating tokens
  ---
  duration_ms: 1048.230883
  type: 'test'
  ...
# Subtest: R3.10 note combines saved ranges with full secret values
ok 345 - R3.10 note combines saved ranges with full secret values
  ---
  duration_ms: 8.309545
  type: 'test'
  ...
# Subtest: R3.11 base shifts saved ranges across non-ASCII log lines
ok 346 - R3.11 base shifts saved ranges across non-ASCII log lines
  ---
  duration_ms: 10.770351
  type: 'test'
  ...
# Subtest: chat leaves code blocks out before the machines, the filter and the cut; a note keeps them
ok 347 - chat leaves code blocks out before the machines, the filter and the cut; a note keeps them
  ---
  duration_ms: 4.631486
  type: 'test'
  ...
# Subtest: R3.12 chat combines saved ranges with full secret values
ok 348 - R3.12 chat combines saved ranges with full secret values
  ---
  duration_ms: 6.816894
  type: 'test'
  ...
# Subtest: R4.5 base filters the printed command of a failing execFile
ok 349 - R4.5 base filters the printed command of a failing execFile
  ---
  duration_ms: 37.019527
  type: 'test'
  ...
# Subtest: R4.6 base, note and chat filter printed breaks and quoted headers
ok 350 - R4.6 base, note and chat filter printed breaks and quoted headers
  ---
  duration_ms: 15.335059
  type: 'test'
  ...
# Subtest: R5.5 base, note and chat filter IPv6 errors, written punctuation and shell defaults
ok 351 - R5.5 base, note and chat filter IPv6 errors, written punctuation and shell defaults
  ---
  duration_ms: 12.734385
  type: 'test'
  ...
# Subtest: stall history prints named safe fields and rejects forged values
ok 352 - stall history prints named safe fields and rejects forged values
  ---
  duration_ms: 2.262345
  type: 'test'
  ...
1..352
# tests 390
# suites 0
# pass 390
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 36976.754689
```

### Clarification test picker

`node test-support/pick-tests.js --base 9769b988e95a618c7ec447016ae61115efce3a0c`

```text
exit 0
node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node -- viewer/test/app-activity.test.js viewer/test/app-agy-balancer.test.js viewer/test/app-agy-succession.test.js viewer/test/app-archive-confirmed-gaps.test.js viewer/test/app-balancer.test.js viewer/test/app-codex-missed-turn-end.test.js viewer/test/app-codex-stop.test.js viewer/test/app-compaction.test.js viewer/test/app-comparison-fallback.test.js viewer/test/app-comparison-launch-integration.test.js viewer/test/app-comparison-launch.test.js viewer/test/app-comparison-publication-integration.test.js viewer/test/app-comparison-verifier-delivery.test.js viewer/test/app-comparison-workflow-integration.test.js viewer/test/app-durable-delivery-admission.test.js viewer/test/app-durable-lead-delivery.test.js viewer/test/app-ended.test.js viewer/test/app-follow-through-http.test.js viewer/test/app-follow-through-publication.test.js viewer/test/app-follow-through-quota.test.js viewer/test/app-follow-through-restart.test.js viewer/test/app-follow-through.test.js viewer/test/app-follow-up-recovery.test.js viewer/test/app-handoff-restart.test.js viewer/test/app-handoff.test.js viewer/test/app-harnesses.test.js viewer/test/app-hub-delivery.test.js viewer/test/app-hub-planning-typing.test.js viewer/test/app-hub-runtime.test.js viewer/test/app-idle-backstop.test.js viewer/test/app-internal-agents.test.js viewer/test/app-kimi-hub.test.js viewer/test/app-lead-messages.test.js viewer/test/app-lead-receipt-limits.test.js viewer/test/app-lead-succession-init.test.js viewer/test/app-lead-succession-routing.test.js viewer/test/app-lead-succession.test.js viewer/test/app-live-restart.test.js viewer/test/app-message-start-core.test.js viewer/test/app-message-start-recovery.test.js viewer/test/app-message-start.test.js viewer/test/app-native-history.test.js viewer/test/app-native-pilot.test.js viewer/test/app-native-special.test.js viewer/test/app-openrouter-hub.test.js viewer/test/app-planning-remote-single.test.js viewer/test/app-planning-split.test.js viewer/test/app-polling-index.test.js viewer/test/app-post-verify.test.js viewer/test/app-project-delegation.test.js viewer/test/app-project-follow-delivery.test.js viewer/test/app-project-follow-recovery.test.js viewer/test/app-project-lead-helpers.test.js viewer/test/app-project-lead-parity.test.js viewer/test/app-project-schedule-delivery.test.js viewer/test/app-project-schedule-e2e.test.js viewer/test/app-project-tools-card.test.js viewer/test/app-queue-watchdog.test.js viewer/test/app-quiet.test.js viewer/test/app-remove-project.test.js viewer/test/app-repo-law.test.js viewer/test/app-report-retry.test.js viewer/test/app-restart-queue.test.js viewer/test/app-restart-routing.test.js viewer/test/app-round-start.test.js viewer/test/app-rounds.test.js viewer/test/app-scan-hot-paths.test.js viewer/test/app-session-history.test.js viewer/test/app-shared-tools-setting.test.js viewer/test/app-signin-diagnosis.test.js viewer/test/app-succession-policy.test.js viewer/test/app-switch.test.js viewer/test/app-verification-options.test.js viewer/test/assistant.test.js viewer/test/branch-name.test.js viewer/test/char-hub-dispatch.test.js viewer/test/multi-repo-projects.test.js viewer/test/project-lead-handoffs.test.js viewer/test/project-lead.test.js viewer/test/report-default.test.js
node test-support/supervised-run.js --timeout-ms 3600000 --label viewer-browser -- node test-support/cached-run.js --suite viewer-browser -- viewer/test/app-assistant-popup.spec.js viewer/test/app-message-start.spec.js viewer/test/app-project-lead.spec.js viewer/test/app-send-now.spec.js
node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine -- machine/test/lead-input.test.js machine/test/name-guard.test.js machine/test/session-compaction.test.js machine/test/switch-http.test.js
```

### Picker-selected launch and placement checks

`node test-support/supervised-run.js --timeout-ms 900000 --label t3b-placement-picker -- node --test viewer/test/app-comparison-launch-integration.test.js viewer/test/app-comparison-launch.test.js viewer/test/app-follow-through-quota.test.js viewer/test/app-project-lead-helpers.test.js viewer/test/app-switch.test.js`

```text
exit 0
ok 65 - delayed downgrade completion holds queue without interrupting newer accepted Send Now turn or busy 409
  ---
  duration_ms: 105.578839
  type: 'test'
  ...
# Subtest: restart after ambiguous switch response queries GET /switch/:id without starting a new switch
ok 66 - restart after ambiguous switch response queries GET /switch/:id without starting a new switch
  ---
  duration_ms: 68.34414
  type: 'test'
  ...
# Subtest: late evidence after completed switch with unconfirmed effort reassesses destination without capping it
ok 67 - late evidence after completed switch with unconfirmed effort reassesses destination without capping it
  ---
  duration_ms: 64.6552
  type: 'test'
  ...
# Subtest: lost submit response persists submit_id and reconciles accepted message before releasing recovery
ok 68 - lost submit response persists submit_id and reconciles accepted message before releasing recovery
  ---
  duration_ms: 50.710806
  type: 'test'
  ...
# Subtest: failure after earlier switch restores request source, updates one needs card, and resolves on recovery
ok 69 - failure after earlier switch restores request source, updates one needs card, and resolves on recovery
  ---
  duration_ms: 44.938854
  type: 'test'
  ...
# Subtest: protected recovery preserves assistant and project lead scope
ok 70 - protected recovery preserves assistant and project lead scope
  ---
  duration_ms: 63.076305
  type: 'test'
  ...
# Subtest: ordinary switch POST rejection with attached downgrade_evidence establishes protected hold with queue and effort
ok 71 - ordinary switch POST rejection with attached downgrade_evidence establishes protected hold with queue and effort
  ---
  duration_ms: 43.239939
  type: 'test'
  ...
# Subtest: destination reassessment compares against recovered original effort when configured pin is blank
ok 72 - destination reassessment compares against recovered original effort when configured pin is blank
  ---
  duration_ms: 48.864157
  type: 'test'
  ...
# Subtest: ordinary switch rollback uses classified ordinary reset instead of later unclassified general cap
ok 73 - ordinary switch rollback uses classified ordinary reset instead of later unclassified general cap
  ---
  duration_ms: 38.81661
  type: 'test'
  ...
# Subtest: legacy active cap followed by classified ordinary no-window reading uses one-hour fallback
ok 74 - legacy active cap followed by classified ordinary no-window reading uses one-hour fallback
  ---
  duration_ms: 41.567544
  type: 'test'
  ...
# Subtest: durable ready outcome effort overrides null hub request in continuation and saved source_effort
ok 75 - durable ready outcome effort overrides null hub request in continuation and saved source_effort
  ---
  duration_ms: 36.955855
  type: 'test'
  ...
# Subtest: subsequent downgrade after machine-confirmed high launch keeps high effort over copied low context
ok 76 - subsequent downgrade after machine-confirmed high launch keeps high effort over copied low context
  ---
  duration_ms: 121.472209
  type: 'test'
  ...
1..76
# tests 80
# suites 0
# pass 80
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 16088.02499
```

The required rerun includes the new unavailable-inventory case. The earlier out-of-bound restart-routing failure is recorded above. The clarification does not change that stale fixture or the generic turn-failure path.
