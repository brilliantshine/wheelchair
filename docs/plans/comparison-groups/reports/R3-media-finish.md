# R3 media finish

Merged wc-d1ba1ff177aa-w60 through wc.js.

- `viewer/app/mockup-files.js`: distinguish errors from remote transport from typed results and validation; exact ambiguous HTTP 404 retries, while malformed and oversized results remain terminal and standalone handling remains intact.
- `viewer/app/comparison-media.js`: adopt the legacy artifact only after its exact successful read; failed fallback retains the graph binding.
- `viewer/test/app-comparisons.test.js`: cover ambiguous 404 on pending and pinned reads, invalid bodies and 400, and the retained graph binding and exact retry.

## Validation

`npm --prefix viewer test -- test/app-comparisons.test.js test/app-mockup-access.test.js test/app-comparison-publication-integration.test.js`

```text
exit 0
ok 17 - 2 only this thread mockup cards are accessible
  ---
  duration_ms: 3.612935
  type: 'test'
  ...
# Subtest: 3 escaping symlink is unavailable
ok 18 - 3 escaping symlink is unavailable
  ---
  duration_ms: 3.159526
  type: 'test'
  ...
# Subtest: 4 remote worktree uses machine metadata
ok 19 - 4 remote worktree uses machine metadata
  ---
  duration_ms: 6.458067
  type: 'test'
  ...
# Subtest: 5 machine refusal becomes unavailable
ok 20 - 5 machine refusal becomes unavailable
  ---
  duration_ms: 2.50997
  type: 'test'
  ...
# Subtest: 6 imported checkout reads its exact commit
ok 21 - 6 imported checkout reads its exact commit
  ---
  duration_ms: 1.833684
  type: 'test'
  ...
# Subtest: 7 archive reads branch
ok 22 - 7 archive reads branch
  ---
  duration_ms: 3.185385
  type: 'test'
  ...
# Subtest: 8 legacy and other-plan cards use their own paths
ok 23 - 8 legacy and other-plan cards use their own paths
  ---
  duration_ms: 7.515814
  type: 'test'
  ...
# Subtest: 9 missing file has unavailable response
ok 24 - 9 missing file has unavailable response
  ---
  duration_ms: 6.816354
  type: 'test'
  ...
# Subtest: 10 archived local normalized artifact matches legacy HTML route
ok 25 - 10 archived local normalized artifact matches legacy HTML route
  ---
  duration_ms: 102.087132
  type: 'test'
  ...
# Subtest: 11 archived local diagram reads its graphs path
ok 26 - 11 archived local diagram reads its graphs path
  ---
  duration_ms: 87.767217
  type: 'test'
  ...
# Subtest: 12 archived local symlink blob is unavailable
ok 27 - 12 archived local symlink blob is unavailable
  ---
  duration_ms: 68.430037
  type: 'test'
  ...
# Subtest: 13 imported local thread reads checkout SHA instead of branch tip
ok 28 - 13 imported local thread reads checkout SHA instead of branch tip
  ---
  duration_ms: 92.617432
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
# duration_ms 7536.507308
```

`npm --prefix viewer run test:browser -- test/app-mockups.spec.js test/app-screenshot-view.spec.js --grep comparison`

```text
exit 0

> agent-graph-viewer@1.0.0 test:browser
> exec node ../test-support/viewer-browser-run.js test/app-mockups.spec.js test/app-screenshot-view.spec.js --grep comparison


Running 32 tests using 2 workers

(node:2741707) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
(node:2741714) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
  ✓   1 [chromium] › test/app-screenshot-view.spec.js:107:1 › an exact comparison built target opens its image and returns to the entry (910ms)
  ✓   2 [chromium] › test/app-mockups.spec.js:1462:3 › comparison row fixture › comparison retries a failed Built image without remounting the Mockup (1.3s)
  ✓   3 [chromium] › test/app-screenshot-view.spec.js:120:1 › an unavailable comparison half explains its state (715ms)
  ✓   4 [chromium] › test/app-mockups.spec.js:1474:3 › comparison row fixture › comparison retries a 503 Mockup without disturbing Built or selection (1.1s)
  ✓   5 [chromium] › test/app-screenshot-view.spec.js:132:1 › comparison temporary half retries through its exact compact target (952ms)
  ✓   7 [chromium] › test/app-screenshot-view.spec.js:150:1 › comparison ignores a compact target for another entry (726ms)
  ✓   6 [chromium] › test/app-mockups.spec.js:1491:3 › comparison row fixture › comparison checks a previously displayed Mockup on reselect and retries in place (1.4s)
  ✓   8 [chromium] › test/app-screenshot-view.spec.js:162:1 › comparison does not open a retracted built card embedded in the target (560ms)
  ✓   9 [chromium] › test/app-mockups.spec.js:1516:3 › comparison row fixture › comparison treats a missing Mockup as terminal (705ms)
  ✓  10 [chromium] › test/app-screenshot-view.spec.js:174:1 › comparison retry reads the exact mockup even when compact state stays retryable (883ms)
(node:2743865) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
  ✓  11 [chromium] › test/app-mockups.spec.js:1525:3 › comparison row fixture › a late Mockup failure cannot replace the newly selected pane (908ms)
  ✓  12 [chromium] › test/app-mockups.spec.js:1548:5 › comparison row fixture › selected comparison and below-list geometry at 390px (690ms)
  ✓  14 [chromium] › test/app-mockups.spec.js:1548:5 › comparison row fixture › selected comparison and below-list geometry at 1440px (765ms)
  ✓  15 [chromium] › test/app-mockups.spec.js:1548:5 › comparison row fixture › selected comparison and below-list geometry at 320px (910ms)
  ✓  16 [chromium] › test/app-mockups.spec.js:1592:3 › comparison row fixture › full chat renders one Built-only pane and resolves the original image card link (905ms)
  ✓  13 [firefox] › test/app-mockups.spec.js:1462:3 › comparison row fixture › comparison retries a failed Built image without remounting the Mockup (2.7s)
  ✓  18 [firefox] › test/app-mockups.spec.js:1474:3 › comparison row fixture › comparison retries a 503 Mockup without disturbing Built or selection (1.3s)
  ✓  17 [chromium] › test/app-mockups.spec.js:1604:3 › comparison row fixture › repeated mockup comments keep distinct entry drafts and exact CSS coordinates (1.4s)
(node:2745614) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
  ✓  19 [firefox] › test/app-mockups.spec.js:1491:3 › comparison row fixture › comparison checks a previously displayed Mockup on reselect and retries in place (1.5s)
  ✓  21 [firefox] › test/app-mockups.spec.js:1516:3 › comparison row fixture › comparison treats a missing Mockup as terminal (1.0s)
  ✓  20 [firefox] › test/app-screenshot-view.spec.js:107:1 › an exact comparison built target opens its image and returns to the entry (2.2s)
  ✓  22 [firefox] › test/app-mockups.spec.js:1525:3 › comparison row fixture › a late Mockup failure cannot replace the newly selected pane (1.3s)
  ✓  23 [firefox] › test/app-screenshot-view.spec.js:120:1 › an unavailable comparison half explains its state (861ms)
  ✓  24 [firefox] › test/app-mockups.spec.js:1548:5 › comparison row fixture › selected comparison and below-list geometry at 390px (1.1s)
  ✓  25 [firefox] › test/app-screenshot-view.spec.js:132:1 › comparison temporary half retries through its exact compact target (960ms)
  ✓  26 [firefox] › test/app-mockups.spec.js:1548:5 › comparison row fixture › selected comparison and below-list geometry at 1440px (1.3s)
  ✓  27 [firefox] › test/app-screenshot-view.spec.js:150:1 › comparison ignores a compact target for another entry (1.0s)
  ✓  29 [firefox] › test/app-screenshot-view.spec.js:162:1 › comparison does not open a retracted built card embedded in the target (655ms)
  ✓  28 [firefox] › test/app-mockups.spec.js:1548:5 › comparison row fixture › selected comparison and below-list geometry at 320px (1.4s)
  ✓  31 [firefox] › test/app-mockups.spec.js:1592:3 › comparison row fixture › full chat renders one Built-only pane and resolves the original image card link (735ms)
  ✓  30 [firefox] › test/app-screenshot-view.spec.js:174:1 › comparison retry reads the exact mockup even when compact state stays retryable (873ms)
  ✓  32 [firefox] › test/app-mockups.spec.js:1604:3 › comparison row fixture › repeated mockup comments keep distinct entry drafts and exact CSS coordinates (3.0s)

  32 passed (24.2s)
```

`node /tmp/wc-1000/bd4b6a8b465d/wc-comparison-build.uE89jHBO/verify-3-gpt-originals/exact-browser.cjs`

```text
exit 0
chromium: a pinned file with a temporary read failure returned 503
chromium: one real authenticated inline GET in each surface; 404 terminal in both; stored 503 retry recovered via the exact picture URL
chromium: after deleting the exact local file while its projection is retryable, read returned 404
chromium: chat Retry after the same exact local deletion returned 404
firefox: a pinned file with a temporary read failure returned 503
firefox: one real authenticated inline GET in each surface; 404 terminal in both; stored 503 retry recovered via the exact picture URL
firefox: after deleting the exact local file while its projection is retryable, read returned 404
firefox: chat Retry after the same exact local deletion returned 404
```

`git diff --check`

```text
exit 0

```

## Choices

- `viewer/test/app-comparisons.test.js`: exercised malformed and oversized remote bodies and HTTP 400 in the existing typed-outcome test to guard the transport boundary.
- `viewer/app/mockup-files.js`: retain the existing standalone null-response classification explicitly after separating transport from body validation.
