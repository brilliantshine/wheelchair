# R10 retry

Merged worker branch `wc-bb4dfa1a4674-w19` through the git relay. The historical R10 report is unchanged.

## Changes

- `viewer/app/follow-through-consent.js`: associate genuine reply shapes under the enqueue lock, including closed offers; retain exact-card references and ask on ambiguity. Allow referential questions to be answered while fencing workflow authorization.
- `viewer/app/follow-through.js`: centralize legacy/current reply provenance checks and exact-card or ambiguous clarification for trusted trailers and workflow refusals.
- `viewer/test/app-follow-through-consent.test.js`: update obsolete reply expectations and exercise HTTP ingress, delivery, disposition, closed-offer replacement, ambiguity, privacy, exact card choices and independent requests.
- `viewer/test/protocol-rules.test.js`: align the lead policy assertions with the F45 documentation already on the base.

## Choices

- Reply association considers all retained offers, including closed ones, when no exact card ID is given. With multiple possible historical offers it asks rather than inferring recency or interpreting ordinal references.
- Referential questions use a grammatical question shape instead of a pronoun appearing anywhere; polite questions containing an incidental pronoun stay independent.
- A deliberate mutation removed association temporarily to demonstrate that the question regression test detects the break; it was restored before validation.
- The HTTP privacy check inspects the public chat JSON for candidate metadata and the trusted delivery for ambiguous-card instructions.

## Validation

Each command ran with output redirected to a scratch log and its final 80 lines printed. The first gate failed once because the inherited protocol test expected the prior wording; the assertion was updated to the current F45 text. No work remains untested.

### Initial focused check

`node --test --test-name-pattern='affirmative and referential|C2:|a chat go-ahead|distinct request|legacy chat' viewer/test/app-follow-through-consent.test.js`

```text
exit 0
TAP version 13
# Subtest: legacy chat consent cannot revive workflow after recovery
ok 1 - legacy chat consent cannot revive workflow after recovery
  ---
  duration_ms: 25.830706
  type: 'test'
  ...
# Subtest: affirmative and referential replies are tied to the open offer
ok 2 - affirmative and referential replies are tied to the open offer
  ---
  duration_ms: 13.149978
  type: 'test'
  ...
# Subtest: C2: Leave it pressed before a typed go-ahead resolves is what the lead must honor
ok 3 - C2: Leave it pressed before a typed go-ahead resolves is what the lead must honor
  ---
  duration_ms: 512.374679
  type: 'test'
  ...
# Subtest: a chat go-ahead cannot authorize or resolve an offer
ok 4 - a chat go-ahead cannot authorize or resolve an offer
  ---
  duration_ms: 408.744495
  type: 'test'
  ...
# Subtest: C2: multiple offers keep exact chat references and card decisions separate
ok 5 - C2: multiple offers keep exact chat references and card decisions separate
  ---
  duration_ms: 809.968343
  type: 'test'
  ...
# Subtest: a distinct request proceeds while an offer waits
ok 6 - a distinct request proceeds while an offer waits
  ---
  duration_ms: 422.942441
  type: 'test'
  ...
# Subtest: C2: a referential question can be answered while the offer stays open
ok 7 - C2: a referential question can be answered while the offer stays open
  ---
  duration_ms: 403.192862
  type: 'test'
  ...
# Subtest: C2: closed offer provenance survives replacement and later chat
ok 8 - C2: closed offer provenance survives replacement and later chat
  ---
  duration_ms: 824.500138
  type: 'test'
  ...
1..8
# tests 8
# suites 0
# pass 8
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 3503.285277
```

### Deliberate association regression (restored afterward)

`node --test --test-name-pattern='C2: a referential question' viewer/test/app-follow-through-consent.test.js`

```text
exit 1
TAP version 13
# Subtest: C2: a referential question can be answered while the offer stays open
not ok 1 - C2: a referential question can be answered while the offer stays open
  ---
  duration_ms: 448.075946
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-bb4dfa1a4674-w20/viewer/test/app-follow-through-consent.test.js:508:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:
    + actual - expected
    
    + undefined
    - 'a83a89ad-8171-42c3-b1f1-c3803b3a2b83'
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 'a83a89ad-8171-42c3-b1f1-c3803b3a2b83'
  operator: 'strictEqual'
  stack: |-
    /home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-bb4dfa1a4674-w20/viewer/test/app-follow-through-consent.test.js:512:10
    async live (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-bb4dfa1a4674-w20/viewer/test/app-follow-through-consent.test.js:367:9)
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
# duration_ms 530.257193
```

### Focused check after restoring the implementation

`node --test --test-name-pattern='affirmative and referential|C2:|a chat go-ahead|distinct request|legacy chat' viewer/test/app-follow-through-consent.test.js`

```text
exit 0
TAP version 13
# Subtest: legacy chat consent cannot revive workflow after recovery
ok 1 - legacy chat consent cannot revive workflow after recovery
  ---
  duration_ms: 24.348084
  type: 'test'
  ...
# Subtest: affirmative and referential replies are tied to the open offer
ok 2 - affirmative and referential replies are tied to the open offer
  ---
  duration_ms: 13.134438
  type: 'test'
  ...
# Subtest: C2: Leave it pressed before a typed go-ahead resolves is what the lead must honor
ok 3 - C2: Leave it pressed before a typed go-ahead resolves is what the lead must honor
  ---
  duration_ms: 524.075962
  type: 'test'
  ...
# Subtest: a chat go-ahead cannot authorize or resolve an offer
ok 4 - a chat go-ahead cannot authorize or resolve an offer
  ---
  duration_ms: 411.180038
  type: 'test'
  ...
# Subtest: C2: multiple offers keep exact chat references and card decisions separate
ok 5 - C2: multiple offers keep exact chat references and card decisions separate
  ---
  duration_ms: 817.140898
  type: 'test'
  ...
# Subtest: a distinct request proceeds while an offer waits
ok 6 - a distinct request proceeds while an offer waits
  ---
  duration_ms: 416.35128
  type: 'test'
  ...
# Subtest: C2: a referential question can be answered while the offer stays open
ok 7 - C2: a referential question can be answered while the offer stays open
  ---
  duration_ms: 408.4845
  type: 'test'
  ...
# Subtest: C2: closed offer provenance survives replacement and later chat
ok 8 - C2: closed offer provenance survives replacement and later chat
  ---
  duration_ms: 846.025208
  type: 'test'
  ...
1..8
# tests 8
# suites 0
# pass 8
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 3542.24745
```

### First exact gate

`node --test viewer/test/app-follow-through*.test.js viewer/test/app-hub.test.js viewer/test/protocol-rules.test.js viewer/test/app-handoff-restart.test.js`

```text
exit 1
  duration_ms: 2.023599
  type: 'test'
  ...
# Subtest: consultation prompts require private single-call files and scoped information
ok 354 - consultation prompts require private single-call files and scoped information
  ---
  duration_ms: 0.287681
  type: 'test'
  ...
# Subtest: project-lead attribution marker and labels are documented across lead, cards and project-lead
ok 355 - project-lead attribution marker and labels are documented across lead, cards and project-lead
  ---
  duration_ms: 0.807548
  type: 'test'
  ...
# Subtest: package_done, coordinator and lead rules cover finish identity, restart retries and settled check withdrawal
ok 356 - package_done, coordinator and lead rules cover finish identity, restart retries and settled check withdrawal
  ---
  duration_ms: 1.244476
  type: 'test'
  ...
# Subtest: lead.md enforces the eight-round review cap, reservation state, and re-entry rules
ok 357 - lead.md enforces the eight-round review cap, reservation state, and re-entry rules
  ---
  duration_ms: 1.569409
  type: 'test'
  ...
# Subtest: lead.md and reviewer.md scope later rounds to the last completed review without a whole-Spec pass
ok 358 - lead.md and reviewer.md scope later rounds to the last completed review without a whole-Spec pass
  ---
  duration_ms: 1.202215
  type: 'test'
  ...
# Subtest: capped approval, Check Once Built handoff, and Skip build checks stay aligned across roles
ok 359 - capped approval, Check Once Built handoff, and Skip build checks stay aligned across roles
  ---
  duration_ms: 1.631377
  type: 'test'
  ...
# Subtest: PLAN.md template aligns review round state, baseline diffing, and Check Once Built ownership
ok 360 - PLAN.md template aligns review round state, baseline diffing, and Check Once Built ownership
  ---
  duration_ms: 0.382193
  type: 'test'
  ...
# Subtest: lead consent policy covers refusal, the card box, inspection and workflow entry
not ok 361 - lead consent policy covers refusal, the card box, inspection and workflow entry
  ---
  duration_ms: 4.311535
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-bb4dfa1a4674-w20/viewer/test/protocol-rules.test.js:330:1'
  failureType: 'testCodeFailure'
  error: |-
    The expression evaluated to a falsy value:
    
      assert.ok(paragraphHas(section, 'refusal', 'final', 'honor', 'no\nchange'))
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: true
  actual: false
  operator: '=='
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-bb4dfa1a4674-w20/viewer/test/protocol-rules.test.js:335:10)
    Test.runInAsyncScope (node:async_hooks:214:14)
    Test.run (node:internal/test_runner/test:1047:25)
    Test.processPendingSubtests (node:internal/test_runner/test:744:18)
    Test.postRun (node:internal/test_runner/test:1173:19)
    Test.run (node:internal/test_runner/test:1101:12)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
1..361
# tests 361
# suites 0
# pass 360
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 78474.285515
```

### Focused check after updating policy assertions and narrowing questions

`node --test --test-name-pattern='affirmative and referential|C2:|a chat go-ahead|distinct request|legacy chat|lead consent policy' viewer/test/app-follow-through-consent.test.js viewer/test/protocol-rules.test.js`

```text
exit 0
TAP version 13
# Subtest: legacy chat consent cannot revive workflow after recovery
ok 1 - legacy chat consent cannot revive workflow after recovery
  ---
  duration_ms: 24.692793
  type: 'test'
  ...
# Subtest: affirmative and referential replies are tied to the open offer
ok 2 - affirmative and referential replies are tied to the open offer
  ---
  duration_ms: 13.771088
  type: 'test'
  ...
# Subtest: C2: Leave it pressed before a typed go-ahead resolves is what the lead must honor
ok 3 - C2: Leave it pressed before a typed go-ahead resolves is what the lead must honor
  ---
  duration_ms: 529.473857
  type: 'test'
  ...
# Subtest: a chat go-ahead cannot authorize or resolve an offer
ok 4 - a chat go-ahead cannot authorize or resolve an offer
  ---
  duration_ms: 415.012428
  type: 'test'
  ...
# Subtest: C2: multiple offers keep exact chat references and card decisions separate
ok 5 - C2: multiple offers keep exact chat references and card decisions separate
  ---
  duration_ms: 834.547847
  type: 'test'
  ...
# Subtest: a distinct request proceeds while an offer waits
ok 6 - a distinct request proceeds while an offer waits
  ---
  duration_ms: 417.346402
  type: 'test'
  ...
# Subtest: C2: a referential question can be answered while the offer stays open
ok 7 - C2: a referential question can be answered while the offer stays open
  ---
  duration_ms: 425.106156
  type: 'test'
  ...
# Subtest: C2: closed offer provenance survives replacement and later chat
ok 8 - C2: closed offer provenance survives replacement and later chat
  ---
  duration_ms: 861.941556
  type: 'test'
  ...
# Subtest: lead consent policy covers refusal, the card box, inspection and workflow entry
ok 9 - lead consent policy covers refusal, the card box, inspection and workflow entry
  ---
  duration_ms: 2.096559
  type: 'test'
  ...
1..9
# tests 9
# suites 0
# pass 9
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 3609.480474
```

### Exact gate retry

`node --test viewer/test/app-follow-through*.test.js viewer/test/app-hub.test.js viewer/test/protocol-rules.test.js viewer/test/app-handoff-restart.test.js`

```text
exit 0
ok 350 - verification levels carry the build outcome across roles
  ---
  duration_ms: 1.261549
  type: 'test'
  ...
# Subtest: done and check rules preserve verification evidence
ok 351 - done and check rules preserve verification evidence
  ---
  duration_ms: 1.254104
  type: 'test'
  ...
# Subtest: full-run scope is consistent with repo law
ok 352 - full-run scope is consistent with repo law
  ---
  duration_ms: 0.403383
  type: 'test'
  ...
# Subtest: full run follows passing verifiers and retries prior failures
ok 353 - full run follows passing verifiers and retries prior failures
  ---
  duration_ms: 2.40517
  type: 'test'
  ...
# Subtest: consultation prompts require private single-call files and scoped information
ok 354 - consultation prompts require private single-call files and scoped information
  ---
  duration_ms: 0.447668
  type: 'test'
  ...
# Subtest: project-lead attribution marker and labels are documented across lead, cards and project-lead
ok 355 - project-lead attribution marker and labels are documented across lead, cards and project-lead
  ---
  duration_ms: 1.0695
  type: 'test'
  ...
# Subtest: package_done, coordinator and lead rules cover finish identity, restart retries and settled check withdrawal
ok 356 - package_done, coordinator and lead rules cover finish identity, restart retries and settled check withdrawal
  ---
  duration_ms: 1.668849
  type: 'test'
  ...
# Subtest: lead.md enforces the eight-round review cap, reservation state, and re-entry rules
ok 357 - lead.md enforces the eight-round review cap, reservation state, and re-entry rules
  ---
  duration_ms: 2.179087
  type: 'test'
  ...
# Subtest: lead.md and reviewer.md scope later rounds to the last completed review without a whole-Spec pass
ok 358 - lead.md and reviewer.md scope later rounds to the last completed review without a whole-Spec pass
  ---
  duration_ms: 1.756517
  type: 'test'
  ...
# Subtest: capped approval, Check Once Built handoff, and Skip build checks stay aligned across roles
ok 359 - capped approval, Check Once Built handoff, and Skip build checks stay aligned across roles
  ---
  duration_ms: 2.478421
  type: 'test'
  ...
# Subtest: PLAN.md template aligns review round state, baseline diffing, and Check Once Built ownership
ok 360 - PLAN.md template aligns review round state, baseline diffing, and Check Once Built ownership
  ---
  duration_ms: 0.621161
  type: 'test'
  ...
# Subtest: lead consent policy covers refusal, the card box, inspection and workflow entry
ok 361 - lead consent policy covers refusal, the card box, inspection and workflow entry
  ---
  duration_ms: 1.086623
  type: 'test'
  ...
1..361
# tests 361
# suites 0
# pass 361
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 78454.188609
```

### Focused explicit references

`node --test --test-name-pattern='affirmative and referential' viewer/test/app-follow-through-consent.test.js`

```text
exit 0
TAP version 13
# Subtest: affirmative and referential replies are tied to the open offer
ok 1 - affirmative and referential replies are tied to the open offer
  ---
  duration_ms: 33.843712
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
# duration_ms 113.18652
```

### Exact final gate after explicit reference additions

`node --test viewer/test/app-follow-through*.test.js viewer/test/app-hub.test.js viewer/test/protocol-rules.test.js viewer/test/app-handoff-restart.test.js`

```text
exit 0
ok 350 - verification levels carry the build outcome across roles
  ---
  duration_ms: 0.848336
  type: 'test'
  ...
# Subtest: done and check rules preserve verification evidence
ok 351 - done and check rules preserve verification evidence
  ---
  duration_ms: 0.993094
  type: 'test'
  ...
# Subtest: full-run scope is consistent with repo law
ok 352 - full-run scope is consistent with repo law
  ---
  duration_ms: 0.368356
  type: 'test'
  ...
# Subtest: full run follows passing verifiers and retries prior failures
ok 353 - full run follows passing verifiers and retries prior failures
  ---
  duration_ms: 2.598391
  type: 'test'
  ...
# Subtest: consultation prompts require private single-call files and scoped information
ok 354 - consultation prompts require private single-call files and scoped information
  ---
  duration_ms: 0.465382
  type: 'test'
  ...
# Subtest: project-lead attribution marker and labels are documented across lead, cards and project-lead
ok 355 - project-lead attribution marker and labels are documented across lead, cards and project-lead
  ---
  duration_ms: 0.982734
  type: 'test'
  ...
# Subtest: package_done, coordinator and lead rules cover finish identity, restart retries and settled check withdrawal
ok 356 - package_done, coordinator and lead rules cover finish identity, restart retries and settled check withdrawal
  ---
  duration_ms: 1.271968
  type: 'test'
  ...
# Subtest: lead.md enforces the eight-round review cap, reservation state, and re-entry rules
ok 357 - lead.md enforces the eight-round review cap, reservation state, and re-entry rules
  ---
  duration_ms: 1.696883
  type: 'test'
  ...
# Subtest: lead.md and reviewer.md scope later rounds to the last completed review without a whole-Spec pass
ok 358 - lead.md and reviewer.md scope later rounds to the last completed review without a whole-Spec pass
  ---
  duration_ms: 1.487792
  type: 'test'
  ...
# Subtest: capped approval, Check Once Built handoff, and Skip build checks stay aligned across roles
ok 359 - capped approval, Check Once Built handoff, and Skip build checks stay aligned across roles
  ---
  duration_ms: 1.515134
  type: 'test'
  ...
# Subtest: PLAN.md template aligns review round state, baseline diffing, and Check Once Built ownership
ok 360 - PLAN.md template aligns review round state, baseline diffing, and Check Once Built ownership
  ---
  duration_ms: 0.367193
  type: 'test'
  ...
# Subtest: lead consent policy covers refusal, the card box, inspection and workflow entry
ok 361 - lead consent policy covers refusal, the card box, inspection and workflow entry
  ---
  duration_ms: 0.773974
  type: 'test'
  ...
1..361
# tests 361
# suites 0
# pass 361
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 78364.432256
```

