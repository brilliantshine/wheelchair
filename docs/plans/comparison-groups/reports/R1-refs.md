# R1-3 report

- `machine/lib/comparison-report.js`: reject extra mockup assertions and preserve a sanitized refusal through repeated parsing, retaining Built and sibling entries.
- `machine/lib/comparison-custody.js`: preserve the refusal for invalid checkpoint choices while retaining explicit withdrawal semantics.
- `viewer/app/comparison-media.js`: treat the reserved refusal as a refused pair, leaving the published unavailable half generic.
- `machine/test/comparison-custody.test.js` and `viewer/test/app-comparison-publication-integration.test.js`: cover conflicting assertions, traversal, repeated parsing, available captures and authorized pair checks.

The original reproduction stripped `plan: foreign` and relayed `header.html` as a local reference. The first machine run failed because an existing fixture expected this stripping and treated null withdrawal as invalid. Updated the expectation and retained the null withdrawal behavior; the rerun passed.

## Validation

### `node --test machine/test/comparison-custody.test.js machine/test/comparison-worker-results.test.js (initial)`

```
exit 1
        screenshot:
          file: '0-wc-comparison-fb48ae61b3ef6acc0884de11a8e60e9f.png'
          width: 1
          height: 1
    summary: 'Shared summary'
  operator: 'deepStrictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-d1ba1ff177aa-w52/machine/test/comparison-custody.test.js:264:10)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# Subtest: custody reads through the authorized descriptor and refuses a sibling alias
ok 12 - custody reads through the authorized descriptor and refuses a sibling alias
  ---
  duration_ms: 9.993052
  type: 'test'
  ...
# Subtest: unused holds end at sharing and abandoned attempts keep late evidence private after restart
ok 13 - unused holds end at sharing and abandoned attempts keep late evidence private after restart
  ---
  duration_ms: 5.531442
  type: 'test'
  ...
# Subtest: deferred cleanup holds all worker revisions while one capture remains pending
ok 14 - deferred cleanup holds all worker revisions while one capture remains pending
  ---
  duration_ms: 3.222286
  type: 'test'
  ...
# Subtest: direct capture keeps bounded labels, exact mockups and a safe refused half
ok 15 - direct capture keeps bounded labels, exact mockups and a safe refused half
  ---
  duration_ms: 9.630057
  type: 'test'
  ...
# Subtest: mockup assertions refuse extra or malformed identity without leaking it and survive parsing twice
ok 16 - mockup assertions refuse extra or malformed identity without leaking it and survive parsing twice
  ---
  duration_ms: 0.56378
  type: 'test'
  ...
# Subtest: real journal reserves stable delivery before relay and binds only the exact accepted response
ok 17 - real journal reserves stable delivery before relay and binds only the exact accepted response
  ---
  duration_ms: 97.37873
  type: 'test'
  ...
# Subtest: only checked commits and explicitly aliased recorded worktrees are accepted
ok 18 - only checked commits and explicitly aliased recorded worktrees are accepted
  ---
  duration_ms: 73.027557
  type: 'test'
  ...
# Subtest: legacy committed lists preserve order and ambiguous reports remain held
ok 19 - legacy committed lists preserve order and ambiguous reports remain held
  ---
  duration_ms: 145.106588
  type: 'test'
  ...
# Subtest: worker session and task authority cannot be supplied by result body
ok 20 - worker session and task authority cannot be supplied by result body
  ---
  duration_ms: 24.138264
  type: 'test'
  ...
# Subtest: checkpoint proof requires bound roster and immutable sealed wire without source paths
ok 21 - checkpoint proof requires bound roster and immutable sealed wire without source paths
  ---
  duration_ms: 41.045119
  type: 'test'
  ...
1..21
# tests 21
# suites 0
# pass 20
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 460.445559
```

### `node --test machine/test/comparison-custody.test.js machine/test/comparison-worker-results.test.js`

```
exit 0
ok 10 - a stalled source does not stop another report from reaching transport
  ---
  duration_ms: 8.167454
  type: 'test'
  ...
# Subtest: seal contains exact public fields and stores the hub receipt after a lost acknowledgement
ok 11 - seal contains exact public fields and stores the hub receipt after a lost acknowledgement
  ---
  duration_ms: 9.309553
  type: 'test'
  ...
# Subtest: custody reads through the authorized descriptor and refuses a sibling alias
ok 12 - custody reads through the authorized descriptor and refuses a sibling alias
  ---
  duration_ms: 6.001383
  type: 'test'
  ...
# Subtest: unused holds end at sharing and abandoned attempts keep late evidence private after restart
ok 13 - unused holds end at sharing and abandoned attempts keep late evidence private after restart
  ---
  duration_ms: 3.35487
  type: 'test'
  ...
# Subtest: deferred cleanup holds all worker revisions while one capture remains pending
ok 14 - deferred cleanup holds all worker revisions while one capture remains pending
  ---
  duration_ms: 2.330627
  type: 'test'
  ...
# Subtest: direct capture keeps bounded labels, exact mockups and a safe refused half
ok 15 - direct capture keeps bounded labels, exact mockups and a safe refused half
  ---
  duration_ms: 7.709837
  type: 'test'
  ...
# Subtest: mockup assertions refuse extra or malformed identity without leaking it and survive parsing twice
ok 16 - mockup assertions refuse extra or malformed identity without leaking it and survive parsing twice
  ---
  duration_ms: 0.403383
  type: 'test'
  ...
# Subtest: real journal reserves stable delivery before relay and binds only the exact accepted response
ok 17 - real journal reserves stable delivery before relay and binds only the exact accepted response
  ---
  duration_ms: 78.588867
  type: 'test'
  ...
# Subtest: only checked commits and explicitly aliased recorded worktrees are accepted
ok 18 - only checked commits and explicitly aliased recorded worktrees are accepted
  ---
  duration_ms: 63.359417
  type: 'test'
  ...
# Subtest: legacy committed lists preserve order and ambiguous reports remain held
ok 19 - legacy committed lists preserve order and ambiguous reports remain held
  ---
  duration_ms: 123.947983
  type: 'test'
  ...
# Subtest: worker session and task authority cannot be supplied by result body
ok 20 - worker session and task authority cannot be supplied by result body
  ---
  duration_ms: 19.368833
  type: 'test'
  ...
# Subtest: checkpoint proof requires bound roster and immutable sealed wire without source paths
ok 21 - checkpoint proof requires bound roster and immutable sealed wire without source paths
  ---
  duration_ms: 32.987966
  type: 'test'
  ...
1..21
# tests 21
# suites 0
# pass 21
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 381.363055
```

### `npm --prefix viewer test -- test/app-comparisons.test.js test/app-comparison-publication-integration.test.js test/app-comparison-delivery.test.js`

```
exit 0
  ---
  duration_ms: 508.845954
  type: 'test'
  ...
# machine service listening on 127.0.0.1:40809
# Subtest: real machine and hub deliver the original stopped verifier capture after delayed intake
ok 10 - real machine and hub deliver the original stopped verifier capture after delayed intake
  ---
  duration_ms: 5834.599792
  type: 'test'
  ...
# Subtest: authorized pair check distinguishes sanitized refusal from intentional unavailability
ok 11 - authorized pair check distinguishes sanitized refusal from intentional unavailability
  ---
  duration_ms: 2.360965
  type: 'test'
  ...
# Subtest: the stored exact member survives gallery and slug changes but rejects new bytes at the same path
ok 12 - the stored exact member survives gallery and slug changes but rejects new bytes at the same path
  ---
  duration_ms: 12.423261
  type: 'test'
  ...
# Subtest: legacy fallback uses the exact artifact only after definitive graph absence
ok 13 - legacy fallback uses the exact artifact only after definitive graph absence
  ---
  duration_ms: 6.859728
  type: 'test'
  ...
# Subtest: unsafe, wrong-kind, foreign and conflicting references cannot become bindings
ok 14 - unsafe, wrong-kind, foreign and conflicting references cannot become bindings
  ---
  duration_ms: 2.102911
  type: 'test'
  ...
# Subtest: a retry pins the first successful read under the lock and refuses later changes
ok 15 - a retry pins the first successful read under the lock and refuses later changes
  ---
  duration_ms: 2.622637
  type: 'test'
  ...
# Subtest: a retry racing Advance cannot update or serve the old group
ok 16 - a retry racing Advance cannot update or serve the old group
  ---
  duration_ms: 1.552074
  type: 'test'
  ...
# Subtest: exact committed primary media uses the admitted plan and alias
ok 17 - exact committed primary media uses the admitted plan and alias
  ---
  duration_ms: 40.71215
  type: 'test'
  ...
# Subtest: reserved previews and downloads require an active published Built binding or an archived kept image
ok 18 - reserved previews and downloads require an active published Built binding or an archived kept image
  ---
  duration_ms: 4.582843
  type: 'test'
  ...
# Subtest: browser GET and download require normal authentication and a published exact entry
ok 19 - browser GET and download require normal authentication and a published exact entry
  ---
  duration_ms: 366.196798
  type: 'test'
  ...
# Subtest: legacy exact paths and bare html bind their specified file without retargeting
ok 20 - legacy exact paths and bare html bind their specified file without retargeting
  ---
  duration_ms: 5.065388
  type: 'test'
  ...
1..20
# tests 20
# suites 0
# pass 20
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 6451.452417
```

### `git diff --check`

```
exit 0
```

## Choices

- `comparison-report.js` and `comparison-media.js`: reserve the bounded reason `invalid mockup reference` to distinguish sanitized refusal from intentional unavailability; repeated parsing preserves it.
- `comparison-custody.js`: preserve null checkpoint mockup choices as intentional withdrawal with the existing generic unavailable envelope.
- Focused fixtures: test malformed, extra and conflicting assertions alongside a surviving Built capture and authorized pair check.
