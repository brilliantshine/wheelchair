# R3-2 guide citation audit

- `docs/guide/asides-diagrams-mockups.md`: replaced the Done-card and partial-render references with the mockup action block at `viewer/pages/thread.js:4285-4296`. Checked the gallery paragraph against the gallery construction, selected-card actions and history code; the current gallery references are intentional re-anchors.
- `docs/guide/plan-modes.md`: cited `viewer/pages/thread.js:3883-3888` for Deferred labels and hint.
- `docs/guide/threads.md`: moved the two skip-verification references to `sub-lead.md:307` and `303-307`; preserved the other cited ranges.
- `docs/guide/review-and-verification.md`: moved the lighter-mode and failure references to `sub-lead.md:413-421` and `440-455`.

Generated a difflib line map using original guide Source citations and the actual comparison commit `be105cff311f4e3129934264e79c6c69a27b378f` against the working tree. It covered 415 citations into changed files. Compared source rows by guide heading and inspected changed or unmatched spans, replacement endpoints, the referenced gallery code, and the changed cards and sub-lead spans. The other unmatched gallery spans correspond to intentionally re-anchored date formatting, history summary or focus bookkeeping rather than displaced claims. No guide Source citation names `comparison-media.js` or `mockup-files.js`.

## Validation

`npm --prefix viewer test -- test/protocol-rules.test.js`:

```text
exit 0
ok 66 - lead hands off planning on a committed input and ends the turn
  ---
  duration_ms: 1.349477
  type: 'test'
  ...
# Subtest: lead supersedes a corrected draft and adopts a current one in one turn
ok 67 - lead supersedes a corrected draft and adopts a current one in one turn
  ---
  duration_ms: 1.021217
  type: 'test'
  ...
# Subtest: approval waits for the sub-lead slot and the build starts fresh
ok 68 - approval waits for the sub-lead slot and the build starts fresh
  ---
  duration_ms: 2.244182
  type: 'test'
  ...
# Subtest: a replacement lead recovers planning metadata and adopts after inherited input
ok 69 - a replacement lead recovers planning metadata and adopts after inherited input
  ---
  duration_ms: 1.094328
  type: 'test'
  ...
# Subtest: planning result contract is private and bounded
ok 70 - planning result contract is private and bounded
  ---
  duration_ms: 0.592596
  type: 'test'
  ...
# Subtest: full-run coverage has one definition and no blanket plan-file exemption
ok 71 - full-run coverage has one definition and no blanket plan-file exemption
  ---
  duration_ms: 1.521896
  type: 'test'
  ...
# Subtest: the reuse query is opted into in AGENTS.md as the shared rule runs it
ok 72 - the reuse query is opted into in AGENTS.md as the shared rule runs it
  ---
  duration_ms: 0.259067
  type: 'test'
  ...
# Subtest: a later edit that selects any focused command invalidates all earlier focused results
ok 73 - a later edit that selects any focused command invalidates all earlier focused results
  ---
  duration_ms: 0.984938
  type: 'test'
  ...
# Subtest: verifier may run a focused whole suite and cannot pass without it
ok 74 - verifier may run a focused whole suite and cannot pass without it
  ---
  duration_ms: 0.262974
  type: 'test'
  ...
# Subtest: planned build gates the final tip and limits publication recovery to before done
ok 75 - planned build gates the final tip and limits publication recovery to before done
  ---
  duration_ms: 1.471561
  type: 'test'
  ...
# Subtest: both restart entry points send only a Full saved build to first publication
ok 76 - both restart entry points send only a Full saved build to first publication
  ---
  duration_ms: 2.662593
  type: 'test'
  ...
# Subtest: mockup replies, exact agreement and reopen are specified once across the lead, designer and card rules
ok 77 - mockup replies, exact agreement and reopen are specified once across the lead, designer and card rules
  ---
  duration_ms: 2.355084
  type: 'test'
  ...
1..77
# tests 77
# suites 0
# pass 77
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 193.996778
```

`git diff --check`:

```text
exit 0
```

## Choices

none
