# T3a: incomplete

Extracted the first-start eligibility rule in `viewer/app/assistant-notices.js` and retained its existing use by notices. Added a test for saved ideas, imports and sent messages in `viewer/test/assistant.test.js`. The card does not yet consume the exported rule.

The Restart lead card, its timing and holds, closing behavior, press and dismiss paths, failure handling, C5, C8 and C9 remain unimplemented. In particular `viewer/app/quiet.js:165` still has the empty `leadStall` function, and `viewer/app/threads.js:1178` still sends every restart press to `pressRecovery`. No complete part has been delivered. The work stopped before the implementation could be completed; no technical blocker was established.

| Brief test | Status |
|---|---|
| 1 | Not implemented |
| 2 | Not implemented |
| 3 | Not implemented |
| 4 | Not implemented |
| 5 | Not implemented |
| 6 | Not implemented |
| 7 | Not implemented |
| 8 | Not implemented |
| 9 | Not implemented |
| 10 | Not implemented |
| 11 | Not implemented |
| 12 | Not implemented |
| 13 | Not implemented |

The additional first-start test is `first start excludes saved ideas, imports, and sent user messages` in `viewer/test/assistant.test.js`; it does not fulfill test 5 by itself. No existing tests were removed or weakened. No documentation facts were changed by the extraction.

## Choices

- `assistant-notices.js`: named the exported predicate `firstStart`.

## Validation

`cd viewer && node --test test/app-quiet.test.js test/app-live-restart.test.js test/app-ended.test.js test/app-lead-succession-init.test.js test/app-lead-succession.test.js test/project-lead.test.js test/assistant.test.js test/app-project-follow.test.js`

```text
exit 0
  duration_ms: 152.413494
  type: 'test'
  ...
# Subtest: all three structured sent writers store trusted raw_text and public renderers do not interpret literal markers on structured rows
ok 464 - all three structured sent writers store trusted raw_text and public renderers do not interpret literal markers on structured rows
  ---
  duration_ms: 78.581434
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44465
# Subtest: end-to-end HTTP project-lead handoff through real machine and production routes preserves attribution, bytes after source removal, privacy, and replacement recovery (symlink state: false)
ok 465 - end-to-end HTTP project-lead handoff through real machine and production routes preserves attribution, bytes after source removal, privacy, and replacement recovery (symlink state: false)
  ---
  duration_ms: 2401.927266
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44045
# Subtest: end-to-end HTTP project-lead handoff through real machine and production routes preserves attribution, bytes after source removal, privacy, and replacement recovery (symlink state: true)
ok 466 - end-to-end HTTP project-lead handoff through real machine and production routes preserves attribution, bytes after source removal, privacy, and replacement recovery (symlink state: true)
  ---
  duration_ms: 2318.424109
  type: 'test'
  ...
# Subtest: receipt-bound file turns interpret reserved prefixes literally on both chat routes
ok 467 - receipt-bound file turns interpret reserved prefixes literally on both chat routes
  ---
  duration_ms: 247.100792
  type: 'test'
  ...
# Subtest: Codex receipt publishes wrapper-shaped file turns and excludes adjacent internal wrappers on both routes
ok 468 - Codex receipt publishes wrapper-shaped file turns and excludes adjacent internal wrappers on both routes
  ---
  duration_ms: 73.595075
  type: 'test'
  ...
# Subtest: regression: special restart keeps open cards and silent wake keeps card answers
ok 469 - regression: special restart keeps open cards and silent wake keeps card answers
  ---
  duration_ms: 59.591662
  type: 'test'
  ...
# Subtest: deterministic machine project-lead route rejects a caller without its current copy
ok 470 - deterministic machine project-lead route rejects a caller without its current copy
  ---
  duration_ms: 14.374795
  type: 'test'
  ...
# Subtest: deterministic project-lead dispatcher fences refresh through downstream completion
ok 471 - deterministic project-lead dispatcher fences refresh through downstream completion
  ---
  duration_ms: 14.319289
  type: 'test'
  ...
# Subtest: protocol negotiation: start and pending/waiting start record follow_update_protocol >= 1 and delete absent/invalid
ok 472 - protocol negotiation: start and pending/waiting start record follow_update_protocol >= 1 and delete absent/invalid
  ---
  duration_ms: 174.430429
  type: 'test'
  ...
# Subtest: a project lead saves the first receipt before startup and publishes a later failure once
ok 473 - a project lead saves the first receipt before startup and publishes a later failure once
  ---
  duration_ms: 28.067703
  type: 'test'
  ...
# Subtest: schedule conflict responses include only cleaned schedule and handoff fields
ok 474 - schedule conflict responses include only cleaned schedule and handoff fields
  ---
  duration_ms: 43.552998
  type: 'test'
  ...
1..474
# tests 474
# suites 0
# pass 474
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 56205.677471
```

`node test-support/pick-tests.js --base 7ff3726cece023c522db68243d370ae13fab2807` exited 0 and selected the viewer files below and machine `name-guard.test.js`; only the viewer files are in this task's area.

`node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node -- viewer/test/app-chat-wire.test.js viewer/test/app-chat.test.js viewer/test/app-project-schedule-delivery.test.js viewer/test/assistant.test.js`

```text
exit 0
[cache] viewer-node: 0/4 cached (~0.0s CPU saved), 4 to run
  PASS viewer/test/app-chat-wire.test.js (0.1s) [1/4]
  PASS viewer/test/app-project-schedule-delivery.test.js (3.5s) [2/4]
  PASS viewer/test/app-chat.test.js (5.5s) [3/4]
  PASS viewer/test/assistant.test.js (7.1s) [4/4]
[cache] viewer-node: 4 passed, 0 failed, 0 cached
```
