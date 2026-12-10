# R2-4: Own public notes

- `machine/lib/comparison-custody.js`: check for an own note before normalizing it, so inherited properties cannot prevent sealing.
- `machine/test/comparison-custody.test.js`: extend the seal and replay fixture with an omitted `constructor` note and an explicit padded `toString` note.

## Validation

`node --test machine/test/comparison-custody.test.js machine/test/comparison-worker-results.test.js`:

```text
exit 0
ok 11 - seal contains exact public fields and stores the hub receipt after a lost acknowledgement
  ---
  duration_ms: 18.389571
  type: 'test'
  ...
# Subtest: custody reads through the authorized descriptor and refuses a sibling alias
ok 12 - custody reads through the authorized descriptor and refuses a sibling alias
  ---
  duration_ms: 9.170534
  type: 'test'
  ...
# Subtest: unused holds end at sharing and abandoned attempts keep late evidence private after restart
ok 13 - unused holds end at sharing and abandoned attempts keep late evidence private after restart
  ---
  duration_ms: 3.309503
  type: 'test'
  ...
# Subtest: deferred cleanup holds all worker revisions while one capture remains pending
ok 14 - deferred cleanup holds all worker revisions while one capture remains pending
  ---
  duration_ms: 3.785223
  type: 'test'
  ...
# Subtest: direct capture keeps bounded labels, exact mockups and a safe refused half
ok 15 - direct capture keeps bounded labels, exact mockups and a safe refused half
  ---
  duration_ms: 12.448035
  type: 'test'
  ...
# Subtest: mockup assertions refuse extra or malformed identity without leaking it and survive parsing twice
ok 16 - mockup assertions refuse extra or malformed identity without leaking it and survive parsing twice
  ---
  duration_ms: 0.548001
  type: 'test'
  ...
# Subtest: normalizes optional public text for unsealed persisted choices without changing checkpoint identity
ok 17 - normalizes optional public text for unsealed persisted choices without changing checkpoint identity
  ---
  duration_ms: 14.193741
  type: 'test'
  ...
# Subtest: real journal reserves stable delivery before relay and binds only the exact accepted response
ok 18 - real journal reserves stable delivery before relay and binds only the exact accepted response
  ---
  duration_ms: 96.983475
  type: 'test'
  ...
# Subtest: only checked commits and explicitly aliased recorded worktrees are accepted
ok 19 - only checked commits and explicitly aliased recorded worktrees are accepted
  ---
  duration_ms: 77.170295
  type: 'test'
  ...
# Subtest: legacy committed lists preserve order and ambiguous reports remain held
ok 20 - legacy committed lists preserve order and ambiguous reports remain held
  ---
  duration_ms: 158.574666
  type: 'test'
  ...
# Subtest: worker session and task authority cannot be supplied by result body
ok 21 - worker session and task authority cannot be supplied by result body
  ---
  duration_ms: 27.410819
  type: 'test'
  ...
# Subtest: checkpoint proof requires bound roster and immutable sealed wire without source paths
ok 22 - checkpoint proof requires bound roster and immutable sealed wire without source paths
  ---
  duration_ms: 48.568184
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
# duration_ms 496.853808
```

`git diff --check`:

```text
exit 0
```

Temporarily restoring the regressed lookup made the seal fixture fail (exit 1, no sealed batch); the fix was restored afterward.

## Choices

- `machine/test/comparison-custody.test.js`: used `constructor` for the omitted note and `toString` for an explicit padded own note in the existing seal-and-replay fixture, covering both cases together.
