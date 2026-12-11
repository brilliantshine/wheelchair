# R2 media acceptance fixes

Merged worker branch wc-d1ba1ff177aa-w54, including its exact inline rendering and prior report R2-renderer.md.

- `viewer/server.js`: retain the default app CSP and allow data fonts only on thread and picture pages.
- `viewer/test/app-screenshot-view.spec.js`: match the chat pathname independently of the query and assert the exact row; exercise the two private retry reads.
- `viewer/test/app-comparisons.test.js`: exercise the authorized inline HTTP representation, sandbox and restrictive meta CSP, refresh removal, and unauthenticated, wrong-entry and inactive refusals.

The browser tests cover the existing exact UI rendering, identity, geometry and spot coordinates. No new visible UI was introduced in these acceptance fixes; the prior renderer report records the visual work.

## Validation

The first Node gate exited 1 because the app-pages source assertion required the default `APP_PAGE_CSP` assignment. Restored that assignment with the two-page override; the rerun passed.

`npm --prefix viewer run test:browser -- test/app-mockups.spec.js test/app-chat-stability.spec.js test/app-screenshot-view.spec.js test/app-spot-comment.spec.js --grep 'comparison'`

```
exit 0

> agent-graph-viewer@1.0.0 test:browser
> exec node ../test-support/viewer-browser-run.js test/app-mockups.spec.js test/app-chat-stability.spec.js test/app-screenshot-view.spec.js test/app-spot-comment.spec.js --grep comparison


Running 40 tests using 2 workers

(node:2112731) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
(node:2112732) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
  ✓   2 [chromium] › test/app-mockups.spec.js:1462:3 › comparison row fixture › comparison retries a failed Built image without remounting the Mockup (1.2s)
  ✓   3 [chromium] › test/app-mockups.spec.js:1474:3 › comparison row fixture › comparison retries a 503 Mockup without disturbing Built or selection (819ms)
  ✓   4 [chromium] › test/app-mockups.spec.js:1491:3 › comparison row fixture › comparison checks a previously displayed Mockup on reselect and retries in place (1.1s)
  ✓   5 [chromium] › test/app-mockups.spec.js:1516:3 › comparison row fixture › comparison treats a missing Mockup as terminal (846ms)
  ✓   6 [chromium] › test/app-mockups.spec.js:1525:3 › comparison row fixture › a late Mockup failure cannot replace the newly selected pane (790ms)
  ✓   7 [chromium] › test/app-mockups.spec.js:1548:5 › comparison row fixture › selected comparison and below-list geometry at 390px (1.0s)
  ✓   8 [chromium] › test/app-mockups.spec.js:1548:5 › comparison row fixture › selected comparison and below-list geometry at 1440px (878ms)
  ✓   9 [chromium] › test/app-mockups.spec.js:1548:5 › comparison row fixture › selected comparison and below-list geometry at 320px (791ms)
  ✓  10 [chromium] › test/app-mockups.spec.js:1592:3 › comparison row fixture › full chat renders one Built-only pane and resolves the original image card link (796ms)
  ✓  11 [chromium] › test/app-mockups.spec.js:1604:3 › comparison row fixture › repeated mockup comments keep distinct entry drafts and exact CSS coordinates (1.3s)
  ✓  12 [chromium] › test/app-screenshot-view.spec.js:107:1 › an exact comparison built target opens its image and returns to the entry (574ms)
  ✓  13 [chromium] › test/app-screenshot-view.spec.js:120:1 › an unavailable comparison half explains its state (412ms)
  ✓   1 [chromium] › test/app-chat-stability.spec.js:449:1 › package polls skip full chat comparison on unchanged and unrelated changes, but update relevant roadmap (11.0s)
  ✓  14 [chromium] › test/app-screenshot-view.spec.js:132:1 › comparison temporary half retries through its exact compact target (597ms)
  ✓  16 [chromium] › test/app-screenshot-view.spec.js:150:1 › comparison ignores a compact target for another entry (566ms)
  ✓  17 [chromium] › test/app-screenshot-view.spec.js:162:1 › comparison does not open a retracted built card embedded in the target (465ms)
  ✓  18 [chromium] › test/app-screenshot-view.spec.js:174:1 › comparison retry reads the exact mockup even when compact state stays retryable (729ms)
  ✓  15 [chromium] › test/app-chat-stability.spec.js:1206:1 › an off-page comparison keeps its selected media and focus across a report revision (2.9s)
  ✓  19 [chromium] › test/app-spot-comment.spec.js:687:1 › comparison mockup uses its exact file, entry and authorized media route (995ms)
(node:2117780) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
  ✓  20 [chromium] › test/app-spot-comment.spec.js:712:1 › comparison repeated mockup entries retain exact routes and send full-size point and rectangle (1.4s)
(node:2118346) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
  ✓  22 [firefox] › test/app-mockups.spec.js:1462:3 › comparison row fixture › comparison retries a failed Built image without remounting the Mockup (2.5s)
  ✓  23 [firefox] › test/app-mockups.spec.js:1474:3 › comparison row fixture › comparison retries a 503 Mockup without disturbing Built or selection (1.4s)
  ✓  24 [firefox] › test/app-mockups.spec.js:1491:3 › comparison row fixture › comparison checks a previously displayed Mockup on reselect and retries in place (1.6s)
  ✓  25 [firefox] › test/app-mockups.spec.js:1516:3 › comparison row fixture › comparison treats a missing Mockup as terminal (912ms)
  ✓  26 [firefox] › test/app-mockups.spec.js:1525:3 › comparison row fixture › a late Mockup failure cannot replace the newly selected pane (1.1s)
  ✓  27 [firefox] › test/app-mockups.spec.js:1548:5 › comparison row fixture › selected comparison and below-list geometry at 390px (1.2s)
  ✓  28 [firefox] › test/app-mockups.spec.js:1548:5 › comparison row fixture › selected comparison and below-list geometry at 1440px (1.2s)
  ✓  21 [firefox] › test/app-chat-stability.spec.js:449:1 › package polls skip full chat comparison on unchanged and unrelated changes, but update relevant roadmap (13.1s)
  ✓  29 [firefox] › test/app-mockups.spec.js:1548:5 › comparison row fixture › selected comparison and below-list geometry at 320px (1.4s)
  ✓  31 [firefox] › test/app-mockups.spec.js:1592:3 › comparison row fixture › full chat renders one Built-only pane and resolves the original image card link (1.1s)
  ✓  32 [firefox] › test/app-mockups.spec.js:1604:3 › comparison row fixture › repeated mockup comments keep distinct entry drafts and exact CSS coordinates (2.5s)
  ✓  30 [firefox] › test/app-chat-stability.spec.js:1206:1 › an off-page comparison keeps its selected media and focus across a report revision (3.1s)
  ✓  33 [firefox] › test/app-screenshot-view.spec.js:107:1 › an exact comparison built target opens its image and returns to the entry (862ms)
  ✓  35 [firefox] › test/app-screenshot-view.spec.js:120:1 › an unavailable comparison half explains its state (775ms)
  ✓  34 [firefox] › test/app-spot-comment.spec.js:687:1 › comparison mockup uses its exact file, entry and authorized media route (1.3s)
  ✓  36 [firefox] › test/app-screenshot-view.spec.js:132:1 › comparison temporary half retries through its exact compact target (947ms)
  ✓  38 [firefox] › test/app-screenshot-view.spec.js:150:1 › comparison ignores a compact target for another entry (831ms)
  ✓  37 [firefox] › test/app-spot-comment.spec.js:712:1 › comparison repeated mockup entries retain exact routes and send full-size point and rectangle (1.9s)
  ✓  39 [firefox] › test/app-screenshot-view.spec.js:162:1 › comparison does not open a retracted built card embedded in the target (700ms)
  ✓  40 [firefox] › test/app-screenshot-view.spec.js:174:1 › comparison retry reads the exact mockup even when compact state stays retryable (909ms)

  40 passed (40.4s)
```

`npm --prefix viewer test -- test/app-pages.test.js test/routes.test.js test/app-comparisons.test.js`

```
exit 0
ok 30 - a remember cookie reads the graph page, list, plan, document, and graph
  ---
  duration_ms: 225.344048
  type: 'test'
  ...
# Subtest: JSON reads accept token directly and never set a remember cookie
ok 31 - JSON reads accept token directly and never set a remember cookie
  ---
  duration_ms: 246.199394
  type: 'test'
  ...
# Subtest: a signed-in /wheelchair/ and /wheelchair/app/ redirect to the Threads page; a graph path still opens the graph page
ok 32 - a signed-in /wheelchair/ and /wheelchair/app/ redirect to the Threads page; a graph path still opens the graph page
  ---
  duration_ms: 149.585043
  type: 'test'
  ...
# Subtest: a wrong page token redirects with a valid cookie, but otherwise gets the sign-in page
ok 33 - a wrong page token redirects with a valid cookie, but otherwise gets the sign-in page
  ---
  duration_ms: 162.614453
  type: 'test'
  ...
# Subtest: wrong cookies and cookies from before a rotation are refused
ok 34 - wrong cookies and cookies from before a rotation are refused
  ---
  duration_ms: 381.612688
  type: 'test'
  ...
# Subtest: a remember cookie is not a token, header token, or registration key
ok 35 - a remember cookie is not a token, header token, or registration key
  ---
  duration_ms: 139.370919
  type: 'test'
  ...
# Subtest: PUT graph and view accept a remember cookie only from a permitted origin
ok 36 - PUT graph and view accept a remember cookie only from a permitted origin
  ---
  duration_ms: 116.322229
  type: 'test'
  ...
# Subtest: PUT /wheelchair/graph accepts a remember cookie only from a permitted origin
ok 37 - PUT /wheelchair/graph accepts a remember cookie only from a permitted origin
  ---
  duration_ms: 162.25317
  type: 'test'
  ...
# Subtest: root routes move to /wheelchair and /wheelchair gains its trailing slash
ok 38 - root routes move to /wheelchair and /wheelchair gains its trailing slash
  ---
  duration_ms: 131.898759
  type: 'test'
  ...
# Subtest: page responses renew the Lax cookie while JSON responses do not, and anonymous pages explain sign-in
ok 39 - page responses renew the Lax cookie while JSON responses do not, and anonymous pages explain sign-in
  ---
  duration_ms: 147.051618
  type: 'test'
  ...
# Subtest: an anonymous JSON route returns a JSON 401 error
ok 40 - an anonymous JSON route returns a JSON 401 error
  ---
  duration_ms: 156.986998
  type: 'test'
  ...
# Subtest: diagram readers restrict registered graph files and preserve forms and sandbox HTML
ok 41 - diagram readers restrict registered graph files and preserve forms and sandbox HTML
  ---
  duration_ms: 331.111779
  type: 'test'
  ...
1..41
# tests 41
# suites 0
# pass 41
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 4442.18711
```

`git diff --check`

```
exit 0
```

## Choices

none
