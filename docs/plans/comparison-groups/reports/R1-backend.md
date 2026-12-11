# R1 backend remediation

- `machine/lib/comparison-report.js`: accepts exact relative references and preserves malformed optional mockups as sanitized unavailable halves.
- `machine/lib/comparison-custody.js`: trims bounded labels before public projection while retaining existing credential guards.
- `viewer/app/comparison-media.js`: normalizes a bare HTML extension before exact resolution.
- `viewer/app/comparison-publication.js`: derives Build and Verifier bylines from saved identities.
- `viewer/app/comparison-delivery.js`: admits screen, device and state labels up to the intake limit.
- Focused custody, delivery, media and publication fixtures cover capture, refusal, exact binding, labels and compact/full bylines.

Visible output was checked through compact and full chat integration projections; no desktop screenshot was captured in this worker lane.

## Choices

- `comparison-custody.js`: trim label whitespace at public projection so otherwise valid labels satisfy the existing hub trim guard.
- `comparison-custody.test.js`, `app-comparisons.test.js`, and `app-comparison-delivery.test.js`: use three intake rows and separate exact resolver and delivery fixtures to exercise the specified cases.

## Evidence

`node --test machine/test/comparison-custody.test.js machine/test/comparison-worker-results.test.js`

```
exit 0
ok 9 - cleanup cannot accept a removed receipt for a different target
  ---
  duration_ms: 1.268721
  type: 'test'
  ...
# Subtest: a stalled source does not stop another report from reaching transport
ok 10 - a stalled source does not stop another report from reaching transport
  ---
  duration_ms: 8.713651
  type: 'test'
  ...
# Subtest: seal contains exact public fields and stores the hub receipt after a lost acknowledgement
ok 11 - seal contains exact public fields and stores the hub receipt after a lost acknowledgement
  ---
  duration_ms: 12.272052
  type: 'test'
  ...
# Subtest: custody reads through the authorized descriptor and refuses a sibling alias
ok 12 - custody reads through the authorized descriptor and refuses a sibling alias
  ---
  duration_ms: 8.241507
  type: 'test'
  ...
# Subtest: unused holds end at sharing and abandoned attempts keep late evidence private after restart
ok 13 - unused holds end at sharing and abandoned attempts keep late evidence private after restart
  ---
  duration_ms: 3.792529
  type: 'test'
  ...
# Subtest: deferred cleanup holds all worker revisions while one capture remains pending
ok 14 - deferred cleanup holds all worker revisions while one capture remains pending
  ---
  duration_ms: 3.29697
  type: 'test'
  ...
# Subtest: direct capture keeps bounded labels, exact mockups and a safe refused half
ok 15 - direct capture keeps bounded labels, exact mockups and a safe refused half
  ---
  duration_ms: 8.862456
  type: 'test'
  ...
# Subtest: real journal reserves stable delivery before relay and binds only the exact accepted response
ok 16 - real journal reserves stable delivery before relay and binds only the exact accepted response
  ---
  duration_ms: 87.488447
  type: 'test'
  ...
# Subtest: only checked commits and explicitly aliased recorded worktrees are accepted
ok 17 - only checked commits and explicitly aliased recorded worktrees are accepted
  ---
  duration_ms: 66.177391
  type: 'test'
  ...
# Subtest: legacy committed lists preserve order and ambiguous reports remain held
ok 18 - legacy committed lists preserve order and ambiguous reports remain held
  ---
  duration_ms: 148.840299
  type: 'test'
  ...
# Subtest: worker session and task authority cannot be supplied by result body
ok 19 - worker session and task authority cannot be supplied by result body
  ---
  duration_ms: 22.696622
  type: 'test'
  ...
# Subtest: checkpoint proof requires bound roster and immutable sealed wire without source paths
ok 20 - checkpoint proof requires bound roster and immutable sealed wire without source paths
  ---
  duration_ms: 38.246777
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
# duration_ms 427.009249
```

`npm --prefix viewer test -- test/app-comparison-results.test.js test/app-comparisons.test.js test/app-comparison-publication-integration.test.js test/app-comparison-delivery.test.js`

```
exit 0
ok 13 - same revision verifiers have distinct identities and sealed final cohort
  ---
  duration_ms: 1.380295
  type: 'test'
  ...
# Subtest: real card acceptance uses private receipt before rolling dedup and keeps legacy results
ok 14 - real card acceptance uses private receipt before rolling dedup and keeps legacy results
  ---
  duration_ms: 27.181939
  type: 'test'
  ...
# Subtest: multi-repository report binds its alias and full revision map
ok 15 - multi-repository report binds its alias and full revision map
  ---
  duration_ms: 0.390959
  type: 'test'
  ...
# Subtest: the stored exact member survives gallery and slug changes but rejects new bytes at the same path
ok 16 - the stored exact member survives gallery and slug changes but rejects new bytes at the same path
  ---
  duration_ms: 16.10549
  type: 'test'
  ...
# Subtest: legacy fallback uses the exact artifact only after definitive graph absence
ok 17 - legacy fallback uses the exact artifact only after definitive graph absence
  ---
  duration_ms: 7.864744
  type: 'test'
  ...
# Subtest: unsafe, wrong-kind, foreign and conflicting references cannot become bindings
ok 18 - unsafe, wrong-kind, foreign and conflicting references cannot become bindings
  ---
  duration_ms: 3.115681
  type: 'test'
  ...
# Subtest: a retry pins the first successful read under the lock and refuses later changes
ok 19 - a retry pins the first successful read under the lock and refuses later changes
  ---
  duration_ms: 3.672269
  type: 'test'
  ...
# Subtest: a retry racing Advance cannot update or serve the old group
ok 20 - a retry racing Advance cannot update or serve the old group
  ---
  duration_ms: 1.974825
  type: 'test'
  ...
# Subtest: exact committed primary media uses the admitted plan and alias
ok 21 - exact committed primary media uses the admitted plan and alias
  ---
  duration_ms: 50.263439
  type: 'test'
  ...
# Subtest: reserved previews and downloads require an active published Built binding or an archived kept image
ok 22 - reserved previews and downloads require an active published Built binding or an archived kept image
  ---
  duration_ms: 5.956266
  type: 'test'
  ...
# Subtest: browser GET and download require normal authentication and a published exact entry
ok 23 - browser GET and download require normal authentication and a published exact entry
  ---
  duration_ms: 406.301058
  type: 'test'
  ...
# Subtest: legacy exact paths and bare html bind their specified file without retargeting
ok 24 - legacy exact paths and bare html bind their specified file without retargeting
  ---
  duration_ms: 5.738418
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
# duration_ms 6578.321412
```

`git diff --check`

```
exit 0
```
