# R3-1 Exact Mockup media classification

- `viewer/app/mockup-files.js`: preserve exact local worktree permission failures as temporary, classify missing worktree paths as absent, and reject malformed remote replies. Standalone reads retain their existing behavior.
- `viewer/app/comparison-media.js`: return 503 only for temporary failures and 404 for terminal failures regardless of saved state. Bind the legacy artifact fallback before its read so a retry cannot switch directories.
- `viewer/test/app-comparisons.test.js`: cover local permission failure and recovery, absence and unsafe aliases, typed remote replies, and fallback binding.
- No production machine change was needed; the existing typed exact remote reply is consumed by the viewer.

## Validation

`npm --prefix viewer test -- test/app-comparisons.test.js test/app-mockup-access.test.js test/app-comparison-publication-integration.test.js`

```text
exit 0
ok 17 - 2 only this thread mockup cards are accessible
  ---
  duration_ms: 1.710749
  type: 'test'
  ...
# Subtest: 3 escaping symlink is unavailable
ok 18 - 3 escaping symlink is unavailable
  ---
  duration_ms: 2.747516
  type: 'test'
  ...
# Subtest: 4 remote worktree uses machine metadata
ok 19 - 4 remote worktree uses machine metadata
  ---
  duration_ms: 1.554138
  type: 'test'
  ...
# Subtest: 5 machine refusal becomes unavailable
ok 20 - 5 machine refusal becomes unavailable
  ---
  duration_ms: 0.934962
  type: 'test'
  ...
# Subtest: 6 imported checkout reads its exact commit
ok 21 - 6 imported checkout reads its exact commit
  ---
  duration_ms: 1.011618
  type: 'test'
  ...
# Subtest: 7 archive reads branch
ok 22 - 7 archive reads branch
  ---
  duration_ms: 0.8872
  type: 'test'
  ...
# Subtest: 8 legacy and other-plan cards use their own paths
ok 23 - 8 legacy and other-plan cards use their own paths
  ---
  duration_ms: 1.846168
  type: 'test'
  ...
# Subtest: 9 missing file has unavailable response
ok 24 - 9 missing file has unavailable response
  ---
  duration_ms: 1.374825
  type: 'test'
  ...
# Subtest: 10 archived local normalized artifact matches legacy HTML route
ok 25 - 10 archived local normalized artifact matches legacy HTML route
  ---
  duration_ms: 44.739063
  type: 'test'
  ...
# Subtest: 11 archived local diagram reads its graphs path
ok 26 - 11 archived local diagram reads its graphs path
  ---
  duration_ms: 37.324393
  type: 'test'
  ...
# Subtest: 12 archived local symlink blob is unavailable
ok 27 - 12 archived local symlink blob is unavailable
  ---
  duration_ms: 28.251345
  type: 'test'
  ...
# Subtest: 13 imported local thread reads checkout SHA instead of branch tip
ok 28 - 13 imported local thread reads checkout SHA instead of branch tip
  ---
  duration_ms: 52.137693
  type: 'test'
  ...
1..28
# tests 28
# suites 0
# pass 28
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 6450.995693
```

`npm --prefix viewer run test:browser -- test/app-mockups.spec.js test/app-screenshot-view.spec.js --grep comparison`

```text
exit 0

> agent-graph-viewer@1.0.0 test:browser
> exec node ../test-support/viewer-browser-run.js test/app-mockups.spec.js test/app-screenshot-view.spec.js --grep comparison


Running 32 tests using 2 workers

(node:2672189) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
(node:2672190) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
  ✓   1 [chromium] › test/app-screenshot-view.spec.js:107:1 › an exact comparison built target opens its image and returns to the entry (627ms)
  ✓   2 [chromium] › test/app-mockups.spec.js:1462:3 › comparison row fixture › comparison retries a failed Built image without remounting the Mockup (848ms)
  ✓   3 [chromium] › test/app-screenshot-view.spec.js:120:1 › an unavailable comparison half explains its state (390ms)
  ✓   4 [chromium] › test/app-mockups.spec.js:1474:3 › comparison row fixture › comparison retries a 503 Mockup without disturbing Built or selection (651ms)
  ✓   5 [chromium] › test/app-screenshot-view.spec.js:132:1 › comparison temporary half retries through its exact compact target (513ms)
  ✓   7 [chromium] › test/app-screenshot-view.spec.js:150:1 › comparison ignores a compact target for another entry (396ms)
  ✓   8 [chromium] › test/app-screenshot-view.spec.js:162:1 › comparison does not open a retracted built card embedded in the target (437ms)
  ✓   6 [chromium] › test/app-mockups.spec.js:1491:3 › comparison row fixture › comparison checks a previously displayed Mockup on reselect and retries in place (892ms)
  ✓  10 [chromium] › test/app-mockups.spec.js:1516:3 › comparison row fixture › comparison treats a missing Mockup as terminal (558ms)
  ✓   9 [chromium] › test/app-screenshot-view.spec.js:174:1 › comparison retry reads the exact mockup even when compact state stays retryable (633ms)
(node:2673471) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
  ✓  11 [chromium] › test/app-mockups.spec.js:1525:3 › comparison row fixture › a late Mockup failure cannot replace the newly selected pane (648ms)
  ✓  13 [chromium] › test/app-mockups.spec.js:1548:5 › comparison row fixture › selected comparison and below-list geometry at 390px (534ms)
  ✓  14 [chromium] › test/app-mockups.spec.js:1548:5 › comparison row fixture › selected comparison and below-list geometry at 1440px (570ms)
  ✓  15 [chromium] › test/app-mockups.spec.js:1548:5 › comparison row fixture › selected comparison and below-list geometry at 320px (622ms)
  ✓  16 [chromium] › test/app-mockups.spec.js:1592:3 › comparison row fixture › full chat renders one Built-only pane and resolves the original image card link (567ms)
  ✓  12 [firefox] › test/app-mockups.spec.js:1462:3 › comparison row fixture › comparison retries a failed Built image without remounting the Mockup (1.9s)
  ✓  18 [firefox] › test/app-mockups.spec.js:1474:3 › comparison row fixture › comparison retries a 503 Mockup without disturbing Built or selection (980ms)
  ✓  17 [chromium] › test/app-mockups.spec.js:1604:3 › comparison row fixture › repeated mockup comments keep distinct entry drafts and exact CSS coordinates (1.1s)
(node:2674810) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
  ✓  19 [firefox] › test/app-mockups.spec.js:1491:3 › comparison row fixture › comparison checks a previously displayed Mockup on reselect and retries in place (1.2s)
  ✓  21 [firefox] › test/app-mockups.spec.js:1516:3 › comparison row fixture › comparison treats a missing Mockup as terminal (793ms)
  ✓  20 [firefox] › test/app-screenshot-view.spec.js:107:1 › an exact comparison built target opens its image and returns to the entry (1.7s)
  ✓  22 [firefox] › test/app-mockups.spec.js:1525:3 › comparison row fixture › a late Mockup failure cannot replace the newly selected pane (969ms)
  ✓  23 [firefox] › test/app-screenshot-view.spec.js:120:1 › an unavailable comparison half explains its state (636ms)
  ✓  24 [firefox] › test/app-mockups.spec.js:1548:5 › comparison row fixture › selected comparison and below-list geometry at 390px (925ms)
  ✓  25 [firefox] › test/app-screenshot-view.spec.js:132:1 › comparison temporary half retries through its exact compact target (746ms)
  ✓  27 [firefox] › test/app-screenshot-view.spec.js:150:1 › comparison ignores a compact target for another entry (692ms)
  ✓  26 [firefox] › test/app-mockups.spec.js:1548:5 › comparison row fixture › selected comparison and below-list geometry at 1440px (987ms)
  ✓  28 [firefox] › test/app-screenshot-view.spec.js:162:1 › comparison does not open a retracted built card embedded in the target (674ms)
  ✓  29 [firefox] › test/app-mockups.spec.js:1548:5 › comparison row fixture › selected comparison and below-list geometry at 320px (1.5s)
  ✓  30 [firefox] › test/app-screenshot-view.spec.js:174:1 › comparison retry reads the exact mockup even when compact state stays retryable (893ms)
  ✓  31 [firefox] › test/app-mockups.spec.js:1592:3 › comparison row fixture › full chat renders one Built-only pane and resolves the original image card link (669ms)
  ✓  32 [firefox] › test/app-mockups.spec.js:1604:3 › comparison row fixture › repeated mockup comments keep distinct entry drafts and exact CSS coordinates (2.2s)

  32 passed (19.5s)
```

`git diff --check`

```text
exit 0
```

## Choices

- `comparison-media.js`: after definitive bare graph absence, retain the artifact binding if its first read is temporarily unavailable, so retry stays on the selected exact source.
- `mockup-files.js`: classify malformed remote reply envelopes as terminal and only local worktree EACCES/EPERM as temporary filesystem errors.
- `app-comparisons.test.js`: inject EACCES at the real isolated file's `fs.open` boundary for deterministic coverage even when the test runs as a privileged user; exercise remote results through the machine client fixture.
