# Remediation 2

Second full-run commit `682155f5ec61f805d9c16ce4ade954367bdd28a1`. Comparison commit `e556cd1e6a54a5677f4a64b2bfb1658e5627e387`.

## Gap

In Chromium, `viewer/test/app-spot-comment.spec.js:339`, “the picture page sends the same format and shows Sent to the thread”, failed its exact posted-message assertion. The expected coordinates were `x=100, y=200`; the received message contained `x=100, y=252`. It reads a layer bounding box then uses a separate absolute mouse click during picture layout changes. Focused baseline comparisons (16, 72, and 32 repeats under several scheduling conditions, plus 6 repeats of the entire spec file) did not reproduce the failure, so this remains a full-run gate.

## Task T6

Stabilize the interaction in that single test. Keep the exercised pan, spot selection, exact message format and coordinates, and confirmation. Prefer an element-relative Playwright click that waits for stable hit-test geometry if it preserves the intended interaction. Change only that test and its report. Validate the exact test and the spec in both Chromium and Firefox. The verifier retry file is `viewer/test/app-spot-comment.spec.js`.
