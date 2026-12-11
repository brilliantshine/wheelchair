# R1-2 renderer reselect

- `viewer/pages/thread.js`: probe each newly mounted Mockup, render into its connected stage on success, and share that rendering with Retry. Detached failures do not update the pane.
- `viewer/test/app-mockups.spec.js`: exercise a successful first display, a 503 on reselect, and in-place Retry while preserving Built, controls, selection, and a chat draft.
- `docs/plans/comparison-groups/reports/R1-renderer.md`: remove the four trailing spaces from the first-run output.
- Merged `wc-d1ba1ff177aa-w49` as the prerequisite, retaining its desktop geometry and report.

Validation:

```text
$ npm --prefix viewer run test:browser -- test/app-mockups.spec.js --grep 'comparison row fixture'
exit 0

> agent-graph-viewer@1.0.0 test:browser
> exec node ../test-support/viewer-browser-run.js test/app-mockups.spec.js --grep comparison row fixture


Running 20 tests using 2 workers

(node:1662168) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
(node:1662167) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
  ✓   1 [chromium] › test/app-mockups.spec.js:1462:3 › comparison row fixture › comparison retries a failed Built image without remounting the Mockup (1.0s)
  ✓   3 [chromium] › test/app-mockups.spec.js:1474:3 › comparison row fixture › comparison retries a 503 Mockup without disturbing Built or selection (906ms)
  ✓   2 [firefox] › test/app-mockups.spec.js:1462:3 › comparison row fixture › comparison retries a failed Built image without remounting the Mockup (2.5s)
  ✓   4 [chromium] › test/app-mockups.spec.js:1491:3 › comparison row fixture › comparison checks a previously displayed Mockup on reselect and retries in place (1.1s)
  ✓   6 [chromium] › test/app-mockups.spec.js:1516:3 › comparison row fixture › comparison treats a missing Mockup as terminal (582ms)
  ✓   5 [firefox] › test/app-mockups.spec.js:1474:3 › comparison row fixture › comparison retries a 503 Mockup without disturbing Built or selection (1.1s)
  ✓   7 [chromium] › test/app-mockups.spec.js:1525:3 › comparison row fixture › a late Mockup failure cannot replace the newly selected pane (838ms)
  ✓   9 [chromium] › test/app-mockups.spec.js:1548:5 › comparison row fixture › selected comparison and below-list geometry at 390px (755ms)
  ✓   8 [firefox] › test/app-mockups.spec.js:1491:3 › comparison row fixture › comparison checks a previously displayed Mockup on reselect and retries in place (1.6s)
  ✓  10 [chromium] › test/app-mockups.spec.js:1548:5 › comparison row fixture › selected comparison and below-list geometry at 1440px (758ms)
  ✓  11 [firefox] › test/app-mockups.spec.js:1516:3 › comparison row fixture › comparison treats a missing Mockup as terminal (1.0s)
  ✓  12 [chromium] › test/app-mockups.spec.js:1548:5 › comparison row fixture › selected comparison and below-list geometry at 320px (763ms)
  ✓  14 [chromium] › test/app-mockups.spec.js:1592:3 › comparison row fixture › full chat renders one Built-only pane and resolves the original image card link (568ms)
  ✓  13 [firefox] › test/app-mockups.spec.js:1525:3 › comparison row fixture › a late Mockup failure cannot replace the newly selected pane (1.1s)
  ✓  15 [chromium] › test/app-mockups.spec.js:1604:3 › comparison row fixture › repeated mockup comments keep distinct entry drafts and exact CSS coordinates (1.3s)
  ✓  16 [firefox] › test/app-mockups.spec.js:1548:5 › comparison row fixture › selected comparison and below-list geometry at 390px (1.2s)
  ✓  17 [firefox] › test/app-mockups.spec.js:1548:5 › comparison row fixture › selected comparison and below-list geometry at 1440px (1.2s)
  ✓  18 [firefox] › test/app-mockups.spec.js:1548:5 › comparison row fixture › selected comparison and below-list geometry at 320px (1.1s)
  ✓  19 [firefox] › test/app-mockups.spec.js:1592:3 › comparison row fixture › full chat renders one Built-only pane and resolves the original image card link (684ms)
  ✓  20 [firefox] › test/app-mockups.spec.js:1604:3 › comparison row fixture › repeated mockup comments keep distinct entry drafts and exact CSS coordinates (2.6s)

  20 passed (16.6s)
```

```text
$ git diff --check
exit 0
$ git diff --check HEAD^1
combined exit 0
```

Screenshot: not captured; this fixes availability and selection behavior without changing the visual design.

## Choices

- `viewer/pages/thread.js`: retain recovered identities for projection stability while still probing every newly mounted Mockup.
- `viewer/test/app-mockups.spec.js`: use the thread composer as the draft and compare each screen-control DOM node across Retry.
