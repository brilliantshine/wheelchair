# R2-4 report

- `machine/lib/comparison-custody.js`: normalize validated optional summary and note text at checkpoint/preparation and again before sealing older persisted choices; preserve request canonicalization and sealed replay.
- `machine/test/comparison-custody.test.js`: cover normalization, invalid text, conflicts, old unsealed choices, empty optional text and byte replay.
- `viewer/test/app-comparison-publication-integration.test.js`: exercise padded text and two captures through the authenticated real machine and hub, including replay.

## Validation

`node --test machine/test/comparison-custody.test.js machine/test/comparison-worker-results.test.js`

```
exit 0
ok 11 - seal contains exact public fields and stores the hub receipt after a lost acknowledgement
  ---
  duration_ms: 9.008423
  type: 'test'
  ...
# Subtest: custody reads through the authorized descriptor and refuses a sibling alias
ok 12 - custody reads through the authorized descriptor and refuses a sibling alias
  ---
  duration_ms: 5.814693
  type: 'test'
  ...
# Subtest: unused holds end at sharing and abandoned attempts keep late evidence private after restart
ok 13 - unused holds end at sharing and abandoned attempts keep late evidence private after restart
  ---
  duration_ms: 2.771181
  type: 'test'
  ...
# Subtest: deferred cleanup holds all worker revisions while one capture remains pending
ok 14 - deferred cleanup holds all worker revisions while one capture remains pending
  ---
  duration_ms: 2.685717
  type: 'test'
  ...
# Subtest: direct capture keeps bounded labels, exact mockups and a safe refused half
ok 15 - direct capture keeps bounded labels, exact mockups and a safe refused half
  ---
  duration_ms: 6.31924
  type: 'test'
  ...
# Subtest: mockup assertions refuse extra or malformed identity without leaking it and survive parsing twice
ok 16 - mockup assertions refuse extra or malformed identity without leaking it and survive parsing twice
  ---
  duration_ms: 0.733576
  type: 'test'
  ...
# Subtest: normalizes optional public text for unsealed persisted choices without changing checkpoint identity
ok 17 - normalizes optional public text for unsealed persisted choices without changing checkpoint identity
  ---
  duration_ms: 8.642202
  type: 'test'
  ...
# Subtest: real journal reserves stable delivery before relay and binds only the exact accepted response
ok 18 - real journal reserves stable delivery before relay and binds only the exact accepted response
  ---
  duration_ms: 75.528087
  type: 'test'
  ...
# Subtest: only checked commits and explicitly aliased recorded worktrees are accepted
ok 19 - only checked commits and explicitly aliased recorded worktrees are accepted
  ---
  duration_ms: 57.627653
  type: 'test'
  ...
# Subtest: legacy committed lists preserve order and ambiguous reports remain held
ok 20 - legacy committed lists preserve order and ambiguous reports remain held
  ---
  duration_ms: 118.317615
  type: 'test'
  ...
# Subtest: worker session and task authority cannot be supplied by result body
ok 21 - worker session and task authority cannot be supplied by result body
  ---
  duration_ms: 19.006342
  type: 'test'
  ...
# Subtest: checkpoint proof requires bound roster and immutable sealed wire without source paths
ok 22 - checkpoint proof requires bound roster and immutable sealed wire without source paths
  ---
  duration_ms: 33.093057
  type: 'test'
  ...
1..22
# tests 22
# suites 0
# pass 22
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 370.467495
```

`npm --prefix viewer test -- test/app-comparison-publication-integration.test.js test/app-comparison-delivery.test.js`

```
exit 0
> agent-graph-viewer@1.0.0 test
> exec node ../test-support/viewer-node-run.js test/app-comparison-publication-integration.test.js test/app-comparison-delivery.test.js

TAP version 13
# Subtest: authenticated authority, active run and ended enrolled sharer
ok 1 - authenticated authority, active run and ended enrolled sharer
  ---
  duration_ms: 5.193122
  type: 'test'
  ...
# Subtest: atomic publication, concurrent replay and immutable digest
ok 2 - atomic publication, concurrent replay and immutable digest
  ---
  duration_ms: 1.363032
  type: 'test'
  ...
# Subtest: archive shares lock and sees committed owner and final file
ok 3 - archive shares lock and sees committed owner and final file
  ---
  duration_ms: 0.597105
  type: 'test'
  ...
# Subtest: freeze, archive and advance reject fresh admission but replay is read-only
ok 4 - freeze, archive and advance reject fresh admission but replay is read-only
  ---
  duration_ms: 2.465715
  type: 'test'
  ...
# Subtest: late invalid pair degrades and temporary exact binding stays private
ok 5 - late invalid pair degrades and temporary exact binding stays private
  ---
  duration_ms: 0.714098
  type: 'test'
  ...
# Subtest: ordered entries and no evidence terminal receipt
ok 6 - ordered entries and no evidence terminal receipt
  ---
  duration_ms: 0.688018
  type: 'test'
  ...
# Subtest: independent reports survive permanent and temporary outcomes
ok 7 - independent reports survive permanent and temporary outcomes
  ---
  duration_ms: 0.841313
  type: 'test'
  ...
# Subtest: admits bounded labels and their sibling capture
ok 8 - admits bounded labels and their sibling capture
  ---
  duration_ms: 1.000858
  type: 'test'
  ...
# Subtest: authenticated comparison survives ended sharing session and existing Archive keeps the stored owner
ok 9 - authenticated comparison survives ended sharing session and existing Archive keeps the stored owner
  ---
  duration_ms: 472.021925
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44009
# Subtest: real machine and hub deliver the original stopped verifier capture after delayed intake
ok 10 - real machine and hub deliver the original stopped verifier capture after delayed intake
  ---
  duration_ms: 5778.677573
  type: 'test'
  ...
# Subtest: authorized pair check distinguishes sanitized refusal from intentional unavailability
ok 11 - authorized pair check distinguishes sanitized refusal from intentional unavailability
  ---
  duration_ms: 2.048616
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
# duration_ms 6350.760168
```

`git diff --check`

```
exit 0

```

## Choices

- `machine/lib/comparison-custody.js`: validate the original bounded text before trimming, so control characters and credential patterns cannot be hidden by normalization.
- `machine/test/comparison-custody.test.js`: simulate a pre-fix unsealed journal by restoring padded choice fields on disk before restarting custody.
- `viewer/test/app-comparison-publication-integration.test.js`: extend the existing real verifier fixture with a sibling capture and a whitespace-only sibling note.
