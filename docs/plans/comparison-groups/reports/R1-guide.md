# R1-6 guide citations

- `docs/guide/threads.md:150`: reanchored the three citations to the current candidate: `protocol/app/sub-lead.md:326` writes COMPLETION.md; `:332` enters verifying; `:450` records remediation in COMPLETION.md. Manually inspected the Source block and nearby canonical instructions; the skip and check-evidence citations remain applicable. Original merge-base citation pin: `be105cff311f4e3129934264e79c6c69a27b378f`.
- `docs/plans/comparison-groups/reports/R1-guide.md`: recorded this remediation and validation.

## Validation

`npm --prefix viewer test -- test/protocol-rules.test.js`:

```text
exit 0
ok 66 - lead hands off planning on a committed input and ends the turn
  ---
  duration_ms: 0.645097
  type: 'test'
  ...
# Subtest: lead supersedes a corrected draft and adopts a current one in one turn
ok 67 - lead supersedes a corrected draft and adopts a current one in one turn
  ---
  duration_ms: 0.69933
  type: 'test'
  ...
# Subtest: approval waits for the sub-lead slot and the build starts fresh
ok 68 - approval waits for the sub-lead slot and the build starts fresh
  ---
  duration_ms: 1.305663
  type: 'test'
  ...
# Subtest: a replacement lead recovers planning metadata and adopts after inherited input
ok 69 - a replacement lead recovers planning metadata and adopts after inherited input
  ---
  duration_ms: 0.646679
  type: 'test'
  ...
# Subtest: planning result contract is private and bounded
ok 70 - planning result contract is private and bounded
  ---
  duration_ms: 0.298563
  type: 'test'
  ...
# Subtest: full-run coverage has one definition and no blanket plan-file exemption
ok 71 - full-run coverage has one definition and no blanket plan-file exemption
  ---
  duration_ms: 0.965089
  type: 'test'
  ...
# Subtest: the reuse query is opted into in AGENTS.md as the shared rule runs it
ok 72 - the reuse query is opted into in AGENTS.md as the shared rule runs it
  ---
  duration_ms: 0.188752
  type: 'test'
  ...
# Subtest: a later edit that selects any focused command invalidates all earlier focused results
ok 73 - a later edit that selects any focused command invalidates all earlier focused results
  ---
  duration_ms: 0.684512
  type: 'test'
  ...
# Subtest: verifier may run a focused whole suite and cannot pass without it
ok 74 - verifier may run a focused whole suite and cannot pass without it
  ---
  duration_ms: 0.160478
  type: 'test'
  ...
# Subtest: planned build gates the final tip and limits publication recovery to before done
ok 75 - planned build gates the final tip and limits publication recovery to before done
  ---
  duration_ms: 0.922789
  type: 'test'
  ...
# Subtest: both restart entry points send only a Full saved build to first publication
ok 76 - both restart entry points send only a Full saved build to first publication
  ---
  duration_ms: 1.574037
  type: 'test'
  ...
# Subtest: mockup replies, exact agreement and reopen are specified once across the lead, designer and card rules
ok 77 - mockup replies, exact agreement and reopen are specified once across the lead, designer and card rules
  ---
  duration_ms: 0.90793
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
# duration_ms 128.216772
```

`git diff --check`:

```text
exit 0
```

## Choices

none
