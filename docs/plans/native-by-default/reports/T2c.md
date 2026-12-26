# T2c — incomplete: clearing recovered stalls and reporting hung turns

## Status

**Blocked after the same new idle-backstop test failed twice.** The required combined suite failed once, and the idle file run failed on the same test again after changing its fixture. Per the brief's stop-after-two-failures rule, no further implementation or test runs were attempted. This branch is not ready for merge.

The first failure was the draft case expecting a stop but seeing none. The fixture was changed to use a separate helper per reason; the second run passed queue and draft and failed because the progress stall was still present after the real idle verdict. The cause of the second failure has not been established: it may be fixture admission or product behavior. The failing assertion is in `viewer/test/app-idle-backstop.test.js:494`; the attempted clear is in `viewer/app/sessions.js:4112`. The required combined suite has not passed and picker-selected viewer tests were not run. Mutation checks for the new tests were not performed.

There is a separate unresolved rule F concern: `quiet.js:41` does not record which queue entry caused a stall, while `sessions.js:3218-3219` clears on any accepted delivery and `sessions.js:3327-3328` clears on taking back whichever entry is currently first. If a new entry is inserted ahead of the originally stalled entry and then leaves, these clears can remove the original stall even though its message remains queued. The new take-back test exercises this situation but currently expects a clear, so it needs correction along with the implementation; it does not establish the full rule. This needs attention before merge.

## Changes and cause

The earlier part of T2c was restored, including the open-turn detector in `quiet.js`, the pending retirement notice in `planning.js`, and clear calls in `sessions.js`. The previous report was read before replacement. `cards.js` again clears after accepted ordinary and planning results. `sessions.js` clears valid real completions when identity is absent, rejects explicit differences, permits idle-inferred clears only for progress, and no longer clears merely because insertion or reordering changed the first position. Existing tests were extended for those paths.

The underlying causes were that the event owners did not tell the ladder when work advanced, the progress detector did not cover hung open turns, the completion fence required identity fields some valid events omit, and queue operations treated a change of position as movement. The progress-only idle condition and accepted result-card risk are decisions in the brief. The separate queue-identity concern above remains unresolved.

## Numbered tests

| # | Test and file | Current status |
|---|---|---|
| 1 | `machine turn ends clear current or unstamped launches, never explicit mismatches` — `viewer/test/app-quiet.test.js` | Passed in combined run; covers all five requested identity cases. |
| 2 | `managed completion event without instance clears a queue stall` — `viewer/test/app-quiet.test.js` | Passed in combined run; payload follows the managed completion shape. |
| 3 | `failed, interrupted and limit-ended machine turns keep a stall` — `viewer/test/app-quiet.test.js` | Passed in combined run. |
| 4 | `idle backstop preserves queue and draft clocks through the stop deadline, but clears progress` — `viewer/test/app-idle-backstop.test.js` | Failed twice: the last run passed the queue and draft portions but retained the progress stall. |
| 5 | `a real result card clears the posting helper stall`; `a planning result accepted through the card route clears the stall` — `viewer/test/app-quiet.test.js` | Passed in combined run; checks subsequent pass and planning retirement with a result. |
| 6 | `late result clears a persistent queue stall once and a fresh report starts a new stop clock` — `viewer/test/app-quiet.test.js` | Passed in combined run; explicitly calls `report` after the present detector produces its card. |
| 7 | `ordinary accepted delivery clears the helper stall` — `viewer/test/app-quiet.test.js` | Passed in combined run. |
| 8 | `priority insertion keeps the stall and its original clock`; `send-now prioritization keeps a lead stall; taking back the head clears it`; `dropping an obsolete queue head clears its stall`; `T15: watchdog auto-resolves on head delivery/removal, never sets needs_open, at most one per target` — `viewer/test/app-queue-watchdog.test.js` | Passed in combined run, but the take-back test does not establish that the originally stalled entry left: see rule F concern above. |
| 9 | `planning retirement waits for confirmation before telling its starter once`; `a planning result accepted through the card route clears the stall` — `viewer/test/app-quiet.test.js` | Passed in combined run. |
| 10 | `an open turn with an empty queue reports at thirty minutes and clears on progress`; `unknown progress and legitimate waits do not report a hung turn`; `the roster sweep clears a progress stall only for the matching launch`; `confirmed helper exit in the roster sweep clears its stall`; `a reviewer report through the machine event clears the reporter stall`; `a stale reviewer report does not clear the current launch stall` — `viewer/test/app-quiet.test.js` | Passed in combined run. |

The changed pre-existing assertion that missing `session_instance` preserves a stall was replaced in `app-quiet.test.js`; Spec 3.1 (`PLAN.md:180`) requires a completed turn to clear, and the brief explicitly permits accepted events with missing identity. The earlier priority-insertion test was replaced under the same Spec line and rule F. The idle test was expanded under the lead's recorded Spec clarification (`PLAN.md:747`).

## Choices

- `app-quiet.test.js`: manually form the managed completion payload because its builder is private.
- `app-quiet.test.js`: use the detector's current card and call `report` at the future detector seam for the accepted late-result risk.
- `app-quiet.test.js`: use the existing injected-clock fake roster and planning reconciliation for pending retirement.
- `app-idle-backstop.test.js`: use a separate helper per reason so a confirmed stop does not leave recovery state in the next case.
- `app-queue-watchdog.test.js`: use the existing background Send now path and an inactive hub to inspect priority before dispatch; the take-back expectation needs correction as noted above.

## Documentation for T5

- `viewer/AGENTS.md:59` and `viewer/app/API.md:300` omit the hung-turn detector and planning-stop notice.
- `docs/guide/threads.md:128` includes key presses as activity; the roster contract excludes Wheelchair's own keys and redraws. `docs/guide/threads.md:144` needs the automatic stop and draft recovery behavior.
- `protocol/app/lead.md:1714` and `protocol/app/sub-lead.md:207` omit the positive evidence and hold conditions on automatic stopping; `protocol/app/cards.md:342` needs the draft recovery variant.
- T2a's report lists other guide, router, and API facts or source references requiring T5 updates. Source line references in the guide also need remapping after the `sessions.js` and `quiet.js` edits.

## Validation

The commands ran against isolated test fixtures. Paths in output are redacted to `<worktree>`.

### Required combined suite

`npm --prefix viewer test -- test/app-quiet.test.js test/app-queue-watchdog.test.js test/app-idle-backstop.test.js test/app-ended.test.js test/app-planning-split.test.js`

```text
exit 1
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:25:00.000Z","session":"wc-stall-worker","reason":"queue","step":2,"outcome":"pending"}
# Subtest: planning retirement waits for confirmation before telling its starter once
ok 135 - planning retirement waits for confirmation before telling its starter once
  ---
  duration_ms: 40.555566
  type: 'test'
  ...
# Subtest: ordinary accepted delivery clears the helper stall
ok 136 - ordinary accepted delivery clears the helper stall
  ---
  duration_ms: 93.311247
  type: 'test'
  ...
# stall {"thread":"f444a4af5327","at":"2026-12-26T09:23:08.809Z","session":"wc-f444a4af5327-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"f444a4af5327","at":"2026-12-26T09:23:08.809Z","session":"wc-f444a4af5327-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"f444a4af5327","at":"2026-12-26T09:28:08.809Z","session":"wc-f444a4af5327-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"f444a4af5327","at":"2026-12-26T09:28:08.809Z","session":"wc-f444a4af5327-worker","reason":"queue","step":2,"outcome":"stopped"}
# Subtest: late result clears a persistent queue stall once and a fresh report starts a new stop clock
ok 137 - late result clears a persistent queue stall once and a fresh report starts a new stop clock
  ---
  duration_ms: 90.491496
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:50:00.000Z","session":"wc-stall-worker","reason":"progress","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:50:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:51:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"cleared","cause":"progress"}
# Subtest: an open turn with an empty queue reports at thirty minutes and clears on progress
ok 138 - an open turn with an empty queue reports at thirty minutes and clears on progress
  ---
  duration_ms: 23.092844
  type: 'test'
  ...
# Subtest: unknown progress and legitimate waits do not report a hung turn
ok 139 - unknown progress and legitimate waits do not report a hung turn
  ---
  duration_ms: 103.527541
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"progress","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"2026-12-26T09:23:08.978Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"cleared","cause":"progress"}
# Subtest: the roster sweep clears a progress stall only for the matching launch
ok 140 - the roster sweep clears a progress stall only for the matching launch
  ---
  duration_ms: 31.130777
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# Subtest: confirmed helper exit in the roster sweep clears its stall
ok 141 - confirmed helper exit in the roster sweep clears its stall
  ---
  duration_ms: 32.32279
  type: 'test'
  ...
# Subtest: a reviewer report through the machine event clears the reporter stall
ok 142 - a reviewer report through the machine event clears the reporter stall
  ---
  duration_ms: 121.013428
  type: 'test'
  ...
# Subtest: a stale reviewer report does not clear the current launch stall
ok 143 - a stale reviewer report does not clear the current launch stall
  ---
  duration_ms: 230.331207
  type: 'test'
  ...
1..143
# tests 146
# suites 0
# pass 145
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 16936.337154
```

The failure omitted from the tail was `idle backstop preserves queue and draft clocks through the stop deadline, but clears progress`: draft expected one stop, actual zero.

### Focused idle file

`npm --prefix viewer test -- test/app-idle-backstop.test.js`

```text
exit 1
  type: 'test'
  ...
# Subtest: picker verdict names Back and never opens a permission hold
ok 16 - picker verdict names Back and never opens a permission hold
  ---
  duration_ms: 1.282526
  type: 'test'
  ...
# Subtest: picker waiting notice names Back and the receipt check when an enrolled receipt is unresolved
ok 17 - picker waiting notice names Back and the receipt check when an enrolled receipt is unresolved
  ---
  duration_ms: 0.309383
  type: 'test'
  ...
# Subtest: unresolved enrolled receipt: draft card inspects only, ordinary draft keeps clear-or-send advice
ok 18 - unresolved enrolled receipt: draft card inspects only, ordinary draft keeps clear-or-send advice
  ---
  duration_ms: 0.44911
  type: 'test'
  ...
# Subtest: machine sampler blocked-to-ready transition clears dismissed prompt_hold on idle lead and delivers queued reviewer result once
ok 19 - machine sampler blocked-to-ready transition clears dismissed prompt_hold on idle lead and delivers queued reviewer result once
  ---
  duration_ms: 250.07189
  type: 'test'
  ...
# Subtest: negative controls: real prompt or unknown idle-blocked keeps prompt_hold; independent holds still block delivery when prompt_hold clears
ok 20 - negative controls: real prompt or unknown idle-blocked keeps prompt_hold; independent holds still block delivery when prompt_hold clears
  ---
  duration_ms: 1.177184
  type: 'test'
  ...
# stall {"thread":"36eb3c4cdb04","at":"2026-12-26T09:24:00.474Z","session":"wc-36eb3c4cdb04-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"36eb3c4cdb04","at":"2026-12-26T09:24:00.474Z","session":"wc-36eb3c4cdb04-worker","reason":"queue","step":2,"outcome":"stopped"}
# stall {"thread":"36eb3c4cdb04","at":"2026-12-26T09:24:00.474Z","session":"wc-36eb3c4cdb04-worker-2","reason":"draft","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"36eb3c4cdb04","at":"2026-12-26T09:24:00.474Z","session":"wc-36eb3c4cdb04-worker-2","reason":"draft","step":2,"outcome":"stopped"}
# Subtest: idle backstop preserves queue and draft clocks through the stop deadline, but clears progress
not ok 21 - idle backstop preserves queue and draft clocks through the stop deadline, but clears progress
  ---
  duration_ms: 170.263338
  type: 'test'
  location: '<worktree>/viewer/test/app-idle-backstop.test.js:477:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:
    + actual - expected

    + {
    +   id: 'open',
    +   reason: 'progress',
    +   since: '2026-12-26T09:19:00.474Z',
    +   step: 1,
    +   told_at: '2026-12-26T09:19:00.474Z'
    + }
    - undefined

  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  actual:
    id: 'open'
    reason: 'progress'
    since: '2026-12-26T09:19:00.474Z'
    told_at: '2026-12-26T09:19:00.474Z'
    step: 1
  operator: 'strictEqual'
  stack: |-
    <worktree>/viewer/test/app-idle-backstop.test.js:494:41
    async app (<worktree>/viewer/test/app-idle-backstop.test.js:55:3)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
1..21
# tests 21
# suites 0
# pass 20
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 4340.359681
```

### Picker

`node test-support/pick-tests.js --base ad8d598bd3df251197805cef675e130957e2faea`

```text
exit 0
node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node -- viewer/test/app-activity.test.js viewer/test/app-agy-balancer.test.js viewer/test/app-agy-succession.test.js viewer/test/app-archive-confirmed-gaps.test.js viewer/test/app-archive-confirmed.test.js viewer/test/app-balancer.test.js viewer/test/app-check-card.test.js viewer/test/app-codex-missed-turn-end.test.js viewer/test/app-codex-stop.test.js viewer/test/app-command-card.test.js viewer/test/app-compaction.test.js viewer/test/app-comparison-fallback.test.js viewer/test/app-comparison-launch-integration.test.js viewer/test/app-comparison-launch.test.js viewer/test/app-comparison-publication-integration.test.js viewer/test/app-comparison-results.test.js viewer/test/app-comparison-verifier-delivery.test.js viewer/test/app-comparison-workflow-integration.test.js viewer/test/app-done-gate.test.js viewer/test/app-durable-delivery-admission.test.js viewer/test/app-durable-lead-delivery.test.js viewer/test/app-ended.test.js viewer/test/app-follow-through-http.test.js viewer/test/app-follow-through-publication.test.js viewer/test/app-follow-through-quota.test.js viewer/test/app-follow-through-restart.test.js viewer/test/app-follow-through.test.js viewer/test/app-follow-up-recovery.test.js viewer/test/app-gallery.test.js viewer/test/app-handoff-restart.test.js viewer/test/app-handoff.test.js viewer/test/app-hub-delivery.test.js viewer/test/app-hub-planning-typing.test.js viewer/test/app-hub-runtime.test.js viewer/test/app-hub.test.js viewer/test/app-idle-backstop.test.js viewer/test/app-internal-agents.test.js viewer/test/app-kimi-hub.test.js viewer/test/app-lead-messages.test.js viewer/test/app-lead-receipt-limits.test.js viewer/test/app-lead-succession-init.test.js viewer/test/app-lead-succession-routing.test.js viewer/test/app-lead-succession.test.js viewer/test/app-live-restart.test.js viewer/test/app-merged.test.js viewer/test/app-message-start-core.test.js viewer/test/app-message-start-recovery.test.js viewer/test/app-message-start.test.js viewer/test/app-mockup-cards.test.js viewer/test/app-native-history.test.js viewer/test/app-native-pilot.test.js viewer/test/app-native-special.test.js viewer/test/app-openrouter-hub.test.js viewer/test/app-planning-approval.test.js viewer/test/app-planning-remote-single.test.js viewer/test/app-planning-split.test.js viewer/test/app-polling-index.test.js viewer/test/app-post-verify.test.js viewer/test/app-project-delegation.test.js viewer/test/app-project-follow-delivery.test.js viewer/test/app-project-follow-recovery.test.js viewer/test/app-project-lead-helpers.test.js viewer/test/app-project-lead-parity.test.js viewer/test/app-project-schedule-delivery.test.js viewer/test/app-project-schedule-e2e.test.js viewer/test/app-project-tools-card.test.js viewer/test/app-questions.test.js viewer/test/app-queue-watchdog.test.js viewer/test/app-quiet.test.js viewer/test/app-remove-project.test.js viewer/test/app-repo-law.test.js viewer/test/app-report-retry.test.js viewer/test/app-restart-queue.test.js viewer/test/app-restart-routing.test.js viewer/test/app-round-start.test.js viewer/test/app-rounds.test.js viewer/test/app-scan-hot-paths.test.js viewer/test/app-session-history.test.js viewer/test/app-shared-tools-setting.test.js viewer/test/app-slug.test.js viewer/test/app-status.test.js viewer/test/app-succession-policy.test.js viewer/test/app-switch.test.js viewer/test/app-verification-options.test.js viewer/test/assistant.test.js viewer/test/branch-name.test.js viewer/test/char-hub-dispatch.test.js viewer/test/multi-repo-projects.test.js viewer/test/project-lead-handoffs.test.js viewer/test/project-lead.test.js viewer/test/report-default.test.js
node test-support/supervised-run.js --timeout-ms 3600000 --label viewer-browser -- node test-support/cached-run.js --suite viewer-browser -- viewer/test/app-assistant-popup.spec.js viewer/test/app-message-start.spec.js viewer/test/app-project-lead.spec.js viewer/test/app-send-now.spec.js
node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine -- machine/test/lead-input.test.js machine/test/name-guard.test.js machine/test/service.test.js machine/test/session-compaction.test.js machine/test/switch-http.test.js
```
