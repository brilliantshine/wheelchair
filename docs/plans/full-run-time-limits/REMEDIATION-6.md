# Remediation 6 — full-run-time-limits

Verification attempt 6 checked `60da3a0b1` (round 864c9cd5). Slot 1 (claude) FAIL with 2 gaps. Slot 2 (gpt) was stopped unreported when the user put the build on hold; at the lead's ruling it is not re-run, and remediation goes ahead on slot 1's gaps. No rare paths.

Gaps:

1. S4 — Firefox `app-thread-header-menu.spec.js:1011` ('an old hub refuses explicitly and Archive falls back to nothing') fails with `route.fetch: read ECONNRESET` at `viewer/test/helpers/archive-confirm-fixture.js:49`, then `#head h1` not visible. A second chat proxy, `archiveFixture`, still reuses keep-alive sockets: the T21 gap, reached by another route. Not reproduced on the base in two runs.
2. S4 — T20's `page.clock.install()` keeps the clock advancing in real time, so the two `timing:` debounce tests in `app-project-tools.spec.js` still depend on real-time gaps between steps. The verifier inserted a real 450 ms wait and both failed in both browsers.

Both are second fix attempts for their gaps; a third failure goes to the lead as a plan defect. Per the user, workers run on claude only (no gpt, no gemini).

## T20 attempt 3

This is the second fix attempt for this gap. Spec S4, Decision 5: wait on the real event, no looser assertions, no retries, no longer fixed sleeps, no raised timeouts.

Gap (verification attempt 6): the two `timing:` tests in `viewer/test/app-project-tools.spec.js` (about lines 1387-1420: `timing: same-name rows with different URLs go in one request...` and `timing: two keys due in one debounce window go out in one request, not before it ends`) call `page.clock.install()`, but an installed clock keeps advancing in real time. So real time between the clicks and `runFor` still moves the page's 500 ms debounce (`viewer/pages/project-tools.js:548-552`, `clearTimeout` then `setTimeout(flushChecks, 500)`). The verifier proved it: inserting a real `await page.waitForTimeout(450)` between the steps made the tests fail in both browsers. Under heavy load such real gaps happen by themselves.

Objective: freeze the page clock before the first key in both tests, so only `page.clock.runFor(...)` moves page time. Use Playwright's clock API (for example `page.clock.install()` followed by `page.clock.pauseAt(...)` once the page has loaded and before the first key; see the Playwright clock docs in `viewer/node_modules/playwright-core` if you need the exact semantics). Keep every existing step and assertion, including the 100 ms gap, `runFor(499)` with zero requests, then `runFor(1)`. If the page needs page-time to pass for anything after the request is sent (rendering of the result), drive it with `runFor`, not real waits.

Proof required in the report:
1. Temporarily insert `await page.waitForTimeout(450);` right after each key press (`check()`) in both tests, run both tests in chromium and firefox, paste the passing output, then remove the inserted waits (they must not be committed). Show `git diff` of the final file.
2. `npm --prefix viewer run test:browser -- test/app-project-tools.spec.js --project=chromium --project=firefox` once, whole file.
3. The two timing tests in Firefox with `--repeat-each=5` under CPU load (`for i in $(seq $(nproc)); do (timeout 900 sh -c 'while :; do :; done') & done`, killing only your own PIDs afterwards).

Ownership: `viewer/test/app-project-tools.spec.js` only. Report `docs/plans/full-run-time-limits/reports/T20.md`; add an "Attempt 3" section.

## T21 attempt 3

This is the second fix attempt for this gap. Spec S4, Decision 5: wait on the real event, no looser assertions, no retries, no longer fixed sleeps, no raised timeouts.

Background: attempt 2 found the cause of Firefox `route.fetch: read ECONNRESET` in `viewer/test/app-thread-header-menu.spec.js`: Playwright's `route.fetch` reuses a keep-alive socket to the test server after the server's Node default 5 s keep-alive timeout has closed it. Attempt 2 fixed it only in a local copy, `fetchHeaderChat` (about lines 30-42 of that spec), which sends `connection: 'close'`.

Gap (verification attempt 6): Firefox `app-thread-header-menu.spec.js:1011` ('an old hub refuses explicitly and Archive falls back to nothing') still failed with `route.fetch: read ECONNRESET` at `viewer/test/helpers/archive-confirm-fixture.js:49`, then `#head h1` not visible. The shared proxies still reuse keep-alive sockets.

Objective, fix the root once in the shared helpers:
1. `viewer/test/helpers/app-threads-world.js` `fetchUnconditionalChat` (about lines 97-107): send `connection: 'close'` in the headers it passes to `route.fetch`, with the one-line why comment now in the spec.
2. `viewer/test/helpers/archive-confirm-fixture.js`: every `route.fetch` call (the list read at about line 30 and the chat read at about line 49) sends `connection: 'close'` the same way (the list read currently passes no headers; pass the request's headers plus `connection: 'close'`).
3. `viewer/test/app-thread-header-menu.spec.js`: delete the local `fetchHeaderChat` and use the shared `fetchUnconditionalChat` instead (it is now identical apart from the header). Keep everything else.
Do not change the server, timeouts or any assertion. In the report, list the other `route.fetch` calls under `viewer/test/` that do not go through these helpers (file:line); do not change them.

Validation, paste summaries:
- `npm --prefix viewer run test:browser -- test/app-thread-header-menu.spec.js --project=chromium --project=firefox` once.
- The same file in Firefox with `--repeat-each=3` under CPU load (`for i in $(seq $(nproc)); do (timeout 900 sh -c 'while :; do :; done') & done`, killing only your own PIDs afterwards).
- Once, without load, every spec that uses either helper: `grep -l "fetchUnconditionalChat\|archive-confirm-fixture" viewer/test/*.spec.js` (about 20 files) via `npm --prefix viewer run test:browser -- <those files>`. If something fails there, check whether it also fails at the feature-branch base of your branch (same test, same error) before reporting.

Ownership: `viewer/test/helpers/app-threads-world.js`, `viewer/test/helpers/archive-confirm-fixture.js`, `viewer/test/app-thread-header-menu.spec.js`. Report `docs/plans/full-run-time-limits/reports/T21.md`; add an "Attempt 3" section.
