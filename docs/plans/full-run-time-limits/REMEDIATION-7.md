# Remediation 7 — full-run-time-limits

Verification attempt 7 checked `07e041f29` (round 83a6db4d), both slots on claude. Slot 1 PASS. Slot 2 FAIL with 1 gap. No rare paths.

1. S4 (D5: never looser assertions). In Firefox, `timing: two keys due in one debounce window go out in one request, not before it ends` no longer catches a request sent before the debounce ends. At `viewer/test/app-project-tools.spec.js:1416`, `expect(calls.status).toHaveLength(0)` runs right after `runFor(499)`, without waiting for the route handler to record anything. The verifier changed the page debounce to 150 ms. The branch test then passed 3/3 in Firefox, while the merge-base test failed 3/3 (`>= 400`, received 324).

This is the third failure on this test after two fix attempts. The lead brought it to the user, who chose one more claude worker for a page-clock timestamp check, proven by failing with a 150 ms debounce.

## T20 attempt 4

Spec S4, Decision 5: wait on the real event; never a looser assertion; no retries, no longer fixed sleeps, no raised timeouts. The user chose this exact fix.

Current state, at `viewer/test/app-project-tools.spec.js:1407-1421`: the test `timing: two keys due in one debounce window go out in one request, not before it ends` installs Playwright's clock and freezes it (`page.clock.pauseAt('2100-01-01')`). It presses key `loc`, runs `runFor(100)`, presses `loc2`, runs `runFor(499)`, checks `expect(calls.status).toHaveLength(0)`, runs `runFor(1)`, then checks one request carrying both URLs. Keep all of that.

Gap (verification attempt 7): `calls.status` is filled in by the Node-side route handler (`stub`, about line 59). The zero-requests check runs right after `runFor(499)` without waiting, so in Firefox a request the page sent too early is not yet recorded, and the check passes anyway. The verifier changed the page debounce at `viewer/pages/project-tools.js:551` from `setTimeout(flushChecks, 500)` to `150`. The branch test then passed 3/3 in Firefox, while the merge-base test (which asserted `calls.statusAt[0] - t0 >= 400` in real time) failed 3/3. The test lost its "not before it ends" power: a weakened assertion.

Objective: record the page-clock time when each Windows status request is issued, in the page, and assert on it.
- Add a page init script (`page.addInitScript`, before `open(...)`) that wraps `window.fetch`. For a request to the Windows status endpoint (the same URL `stub` routes for `calls.status`; read `stub` to get it exactly), push `Date.now()` onto a page array, for example `window.__statusSentAt`. Under the installed clock, `Date.now()` in the page is page-clock time. Call through to the original fetch unchanged.
- Record the page-clock time just before the first key (`const t0 = await page.evaluate(() => Date.now())` after `pauseAt`, before `sw(page, 'loc').check()`).
- After the final `runFor(1)` and the existing result checks, read the array and assert it has exactly one entry and `sentAt[0] - t0 >= 600`. Keep `expect(calls.status).toHaveLength(0)` after `runFor(499)` and every other existing assertion. Add nothing that retries or sleeps.
- Put the init script in a small local helper in this spec only if both timing tests or other tests can use it. Otherwise inline it in this test.

Required proof, paste the output:
1. Temporarily change `viewer/pages/project-tools.js:551` to `setTimeout(flushChecks, 150)`. Run `npm --prefix viewer run test:browser -- test/app-project-tools.spec.js -g "timing: two keys due" --project=chromium --project=firefox --repeat-each=3`. It must FAIL in both browsers, 6 of 6, because of the new `>= 600` check (paste the assertion message). Revert the page change; `git diff viewer/pages` must be empty, and the page file is not in your ownership.
2. Temporarily add `await page.waitForTimeout(450);` after each key press in this test and run it in both browsers: it must pass. Remove the waits.
3. Whole file once: `npm --prefix viewer run test:browser -- test/app-project-tools.spec.js --project=chromium --project=firefox`.
4. This test in Firefox with `--repeat-each=5` under CPU load (`for i in $(seq $(nproc)); do (timeout 900 sh -c 'while :; do :; done') & done`, killing only your own PIDs afterwards).

Ownership: `viewer/test/app-project-tools.spec.js` only. Report `docs/plans/full-run-time-limits/reports/T20.md`; add an "Attempt 4" section.
