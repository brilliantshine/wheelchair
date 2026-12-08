# R8 retry report

Merged worker branch `wc-bb4dfa1a4674-w16` at `3cba5ce5e` through the git relay; the historical R8 report is retained.

- `viewer/app/follow-through-consent.js`: associate objectless action replies with the open offer, and accept a decision-linked plan card without attributing a slug already claimed by another decision.
- `viewer/test/app-follow-through-consent.test.js`: cover objectless reply association and the Leave it race, and verify the second decision's own card settles it while the raw slug and the other decision's card are refused.

## Choices

- Reply association: recognize a bounded set of objectless action verbs, with an optional leading or trailing “please”; longer imperatives still carry their own subject and remain independent unless another existing reply shape matches.
- Plan regression: check the other decision's card before settling the second decision, then assert its own evidence contains only its card and no claimed slug.
- Leave it regression: exercise both direct workflow entry and the associated resolve after the press wins.

## Validation

Before the implementation, the two new regressions failed for the reported reasons. This is the complete output of `node --test --test-name-pattern='R8 plan slug attribution|R8 C2 elliptical' viewer/test/app-follow-through-consent.test.js`:

```text
exit 1
TAP version 13
# Subtest: R8 plan slug attribution distinguishes concurrent and sequential decisions
not ok 1 - R8 plan slug attribution distinguishes concurrent and sequential decisions
  ---
  duration_ms: 44.796939
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-bb4dfa1a4674-w18/viewer/test/app-follow-through-consent.test.js:173:1'
  failureType: 'testCodeFailure'
  error: 'that plan already belongs to another decision'
  code: 'ERR_TEST_FAILURE'
  stack: |-
    appError (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-bb4dfa1a4674-w18/viewer/app/state.js:16:17)
    enterWorkflow (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-bb4dfa1a4674-w18/viewer/app/follow-through-consent.js:252:17)
  ...
# Subtest: R8 C2 elliptical action cannot start a fix after Leave it wins
not ok 2 - R8 C2 elliptical action cannot start a fix after Leave it wins
  ---
  duration_ms: 462.778358
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-bb4dfa1a4674-w18/viewer/test/app-follow-through-consent.test.js:459:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:
    
    202 !== 422
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 422
  actual: 202
  operator: 'strictEqual'
  stack: |-
    /home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-bb4dfa1a4674-w18/viewer/test/app-follow-through-consent.test.js:465:10
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async live (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-bb4dfa1a4674-w18/viewer/test/app-follow-through-consent.test.js:386:9)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
1..2
# tests 2
# suites 0
# pass 0
# fail 2
# cancelled 0
# skipped 0
# todo 0
# duration_ms 593.114315
```

`node --test --test-name-pattern='R8|affirmative and referential|C2|Leave it|bare|go-ahead|distinct request' viewer/test/app-follow-through-consent.test.js`:

```text
exit 0
TAP version 13
# Subtest: a typed go-ahead that wins authorizes once and a repeat does not revoke it
ok 1 - a typed go-ahead that wins authorizes once and a repeat does not revoke it
  ---
  duration_ms: 37.445164
  type: 'test'
  ...
# Subtest: R8 plan slug attribution distinguishes concurrent and sequential decisions
ok 2 - R8 plan slug attribution distinguishes concurrent and sequential decisions
  ---
  duration_ms: 34.70843
  type: 'test'
  ...
# Subtest: R8 lone newly visible plan slug is valid evidence
ok 3 - R8 lone newly visible plan slug is valid evidence
  ---
  duration_ms: 9.449224
  type: 'test'
  ...
# Subtest: affirmative and referential replies are tied to the open offer
ok 4 - affirmative and referential replies are tied to the open offer
  ---
  duration_ms: 8.461402
  type: 'test'
  ...
# Subtest: R8 exact offered option replies bind without subject overlap
ok 5 - R8 exact offered option replies bind without subject overlap
  ---
  duration_ms: 8.562275
  type: 'test'
  ...
# Subtest: R8 unrelated imperative stays independent of an offer about totals when switching accounts
ok 6 - R8 unrelated imperative stays independent of an offer about totals when switching accounts
  ---
  duration_ms: 7.822097
  type: 'test'
  ...
# Subtest: C2: Leave it pressed before a typed go-ahead resolves is what the lead must honor
ok 7 - C2: Leave it pressed before a typed go-ahead resolves is what the lead must honor
  ---
  duration_ms: 520.759586
  type: 'test'
  ...
# Subtest: Leave it that wins over a queued go-ahead holds even when the lead skips resolve
ok 8 - Leave it that wins over a queued go-ahead holds even when the lead skips resolve
  ---
  duration_ms: 418.583
  type: 'test'
  ...
# Subtest: R8 C2 elliptical action cannot start a fix after Leave it wins
ok 9 - R8 C2 elliptical action cannot start a fix after Leave it wins
  ---
  duration_ms: 433.494188
  type: 'test'
  ...
# Subtest: a go-ahead needs its accepted resolve, which then beats a later press
ok 10 - a go-ahead needs its accepted resolve, which then beats a later press
  ---
  duration_ms: 420.323354
  type: 'test'
  ...
# Subtest: a distinct request proceeds while an offer waits
ok 11 - a distinct request proceeds while an offer waits
  ---
  duration_ms: 415.203395
  type: 'test'
  ...
1..11
# tests 11
# suites 0
# pass 11
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 2398.491129
```

`node --test viewer/test/app-follow-through-consent.test.js viewer/test/protocol-rules.test.js viewer/test/app-hub.test.js` (exit and last 80 lines):

```text
exit 0
ok 247 - verification levels carry the build outcome across roles
  ---
  duration_ms: 0.693478
  type: 'test'
  ...
# Subtest: done and check rules preserve verification evidence
ok 248 - done and check rules preserve verification evidence
  ---
  duration_ms: 0.713206
  type: 'test'
  ...
# Subtest: full-run scope is consistent with repo law
ok 249 - full-run scope is consistent with repo law
  ---
  duration_ms: 0.223368
  type: 'test'
  ...
# Subtest: full run follows passing verifiers and retries prior failures
ok 250 - full run follows passing verifiers and retries prior failures
  ---
  duration_ms: 1.62285
  type: 'test'
  ...
# Subtest: consultation prompts require private single-call files and scoped information
ok 251 - consultation prompts require private single-call files and scoped information
  ---
  duration_ms: 0.234049
  type: 'test'
  ...
# Subtest: project-lead attribution marker and labels are documented across lead, cards and project-lead
ok 252 - project-lead attribution marker and labels are documented across lead, cards and project-lead
  ---
  duration_ms: 0.681275
  type: 'test'
  ...
# Subtest: package_done, coordinator and lead rules cover finish identity, restart retries and settled check withdrawal
ok 253 - package_done, coordinator and lead rules cover finish identity, restart retries and settled check withdrawal
  ---
  duration_ms: 1.392669
  type: 'test'
  ...
# Subtest: lead.md enforces the eight-round review cap, reservation state, and re-entry rules
ok 254 - lead.md enforces the eight-round review cap, reservation state, and re-entry rules
  ---
  duration_ms: 1.918706
  type: 'test'
  ...
# Subtest: lead.md and reviewer.md scope later rounds to the last completed review without a whole-Spec pass
ok 255 - lead.md and reviewer.md scope later rounds to the last completed review without a whole-Spec pass
  ---
  duration_ms: 1.434088
  type: 'test'
  ...
# Subtest: capped approval, Check Once Built handoff, and Skip build checks stay aligned across roles
ok 256 - capped approval, Check Once Built handoff, and Skip build checks stay aligned across roles
  ---
  duration_ms: 1.941119
  type: 'test'
  ...
# Subtest: PLAN.md template aligns review round state, baseline diffing, and Check Once Built ownership
ok 257 - PLAN.md template aligns review round state, baseline diffing, and Check Once Built ownership
  ---
  duration_ms: 0.324482
  type: 'test'
  ...
# Subtest: lead consent policy covers refusal, the card box, inspection and workflow entry
ok 258 - lead consent policy covers refusal, the card box, inspection and workflow entry
  ---
  duration_ms: 0.571155
  type: 'test'
  ...
1..258
# tests 258
# suites 0
# pass 258
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 79471.297072
```

Nothing left undone.
