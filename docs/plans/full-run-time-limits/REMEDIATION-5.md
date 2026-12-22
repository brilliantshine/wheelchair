# Remediation 5 — full-run-time-limits

Verification attempt 5 checked `ee9c0c6ad`: both verifiers PASS. The starter's full run on `964840516` (same code plus one PLAN.md Log line):

```text
commit 964840516e7da2948a946ec376867458f6e6be50
suite viewer-browser exit 1 seconds 2676
suite viewer-node exit 1 seconds 502
suite machine exit 1 seconds 648
suite test-support exit 0 seconds 215
suite sensitivity exit 0 seconds 7
suite codex exit 0 seconds 23
suite install exit 0 seconds 120
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 37
```

Share of each suite's limit:

| Suite | Share |
|---|---|
| viewer-browser | 74.3% |
| viewer-node | 56% |
| machine | 54% |
| test-support | 36% |
| everything else | 20% or less |

The machine was also running other sessions; its load average was about 4-11 around the start.

viewer-node failures are the same base-confirmed set as Remediation 4's run. machine failures are that set minus the journal relay test, which now passes. Browser: `app-settings.spec.js:781` and `background-settings-surfaces.spec.js:124` are base-confirmed (Remediation 4). New, not on the base, so must-fix:

```text
GAP: full run — viewer/test/app-project-board.spec.js:432 [firefox] 'lane visibility › stale board refresh cannot clobber concurrent lane saves': at :436 `expect.poll(() => !!releaseGet).toBe(true)` timed out after 5000 ms (received false); afterwards "route.fetch: Test ended" from the route handler at :434. Second fix attempt for this gap (T17 attempt 1 fixed the earlier failure point).
GAP: full run — viewer/test/app-project-tools.spec.js:1404 [firefox] 'timing: two keys due in one debounce window go out in one request, not before it ends': at :1412 calls.status had length 2, expected 1.
GAP: full run — viewer/test/app-thread-header-menu.spec.js:492 [firefox] 'wide menu floats in order without moving the page at 900px': route.fetch: read ECONNRESET (helper at :104), then expect(locator).toBeVisible() failed.
```

## T17 (attempt 2) — board lane-save race test, the held GET's arrival

Objective: in `viewer/test/app-project-board.spec.js:432`, the test waits for its held GET with `expect.poll(() => !!releaseGet).toBe(true)` (`:436`, default 5 s). `releaseGet` is assigned only after `route.fetch()` has returned from the server (`:434`), and under full-run load that took longer than 5 s. Make the test wait for the real event and keep the poll's fixed timeout out of it: have the route handler resolve a promise once `releaseGet` is assigned, and `await` that promise in place of the poll. The same pattern already exists for `getSettled` on that line. Keep every assertion and the held-GET and held-PUT ordering. Add no retries and no longer timeouts.

If the refresh's GET is never routed at all (no handler call), find out why from `window.WCProjectBoard.refresh` in `viewer/pages/`. Report that with file:line, and fix it only by waiting on the event that makes the refresh possible.

Show it: the test alone in Firefox once, then `--repeat-each=5` under CPU load (`for i in $(seq $(nproc)); do (timeout 900 sh -c 'while :; do :; done') & done`, and kill only the PIDs you started). Then run the whole file in both browsers once.

Ownership: `viewer/test/app-project-board.spec.js`, report `docs/plans/full-run-time-limits/reports/T17.md` (add an "Attempt 2" section).

## T20 — project tools debounce timing test under load

Objective: `viewer/test/app-project-tools.spec.js:1404` checks one switch, waits `waitForTimeout(100)` (`:1408`), then checks a second switch, and expects one status request carrying both keys (`:1412`). Under load the wall-clock gap between the two checks exceeded the page's debounce window, so the page sent two requests. Remove the dependency on real wall-clock gaps, for example with Playwright's clock (`page.clock.install` / `runFor`), if the page's debounce uses `setTimeout`/`Date`. Find the debounce in `viewer/pages/` and cite it.

Keep every assertion's meaning: one request carrying both URLs, and that request sent no sooner than the debounce after the later key. Adapt `:1415`'s `>= 400` check to the controlled clock without loosening it. Add no retries and no longer sleeps. Use the same approach for neighbouring `timing:` tests only if they share the same weakness; list them in your report and do not change any that do not.

If the page cannot run under a controlled clock, stop and report to the lead `wc-64eb6b9ca137-lead` with the reason.

Show it: the test alone in both browsers, then Firefox `--repeat-each=5` under CPU load as in T17. Then run the whole file in both browsers once.

Ownership: `viewer/test/app-project-tools.spec.js`, report `docs/plans/full-run-time-limits/reports/T20.md`.

## T21 — thread header menu route ECONNRESET under load

Objective: `viewer/test/app-thread-header-menu.spec.js:492` (900 px case) failed when `route.fetch` raised `read ECONNRESET` (`:104`, a route helper that proxies requests to the test server). A `toBeVisible` failure followed. Find out with file:line which request was reset and why. Candidates:
- the test server closing a keep-alive or long-poll connection;
- a request still in flight when the page navigated;
- a server restart between tests.

Fix it in the test by waiting on the real event, for example by not proxying a request the test does not need, or by waiting for the page's own load before acting. Keep every assertion. Add no retries, no swallowing of the error and no longer timeouts. If the cause is a product bug in normal use, message the lead `wc-64eb6b9ca137-lead` with evidence and report blocked.

Show it: the test (both widths) alone in both browsers, then Firefox `--repeat-each=5` under CPU load as in T17. Then run the whole file in both browsers once.

Ownership: `viewer/test/app-thread-header-menu.spec.js` (and the helper it uses at `:104`, only if it lives in this file), report `docs/plans/full-run-time-limits/reports/T21.md`.

For each task, list any `docs/maps/*.md` line citation of your file past your edit point (do not edit maps).

## T21 (attempt 2, rewritten brief) — header menu chat-proxy reset under load

Attempt 1 (gpt, default effort) found the request but no cause, and changed nothing (`reports/T21.md`). What is known:
- `overrideThread` (`viewer/test/app-thread-header-menu.spec.js:30-32`) routes every chat poll through `fetchUnconditionalChat` (`viewer/test/helpers/app-threads-world.js:97-107`, `route.fetch` at `:104`) and decorates the JSON.
- The full run's error was `route.fetch: read ECONNRESET` at `:104`. After it, an `expect(...).toBeVisible()` failed in `wide menu floats in order without moving the page at 900px` (`:492`).
- The route handler has no error path. When `route.fetch` rejects, that poll is never fulfilled, and the overridden fields (`pr_url`, `board`) may not reach the page before the 5 s expect gives up.

Do this:
1. **Reproduce first.** Run the whole spec file in Firefox under CPU load (`--repeat-each` 5-10; hogs from `for i in $(seq $(nproc)); do (timeout 900 sh -c 'while :; do :; done') & done`, killing only your PIDs). Capture the failing request: `DEBUG=pw:api`, or a temporary log in the helper of the URL, the time and whether `route.request()` was already aborted by the page. Remove the log afterwards.
2. **Find the cause with file:line.** Candidates to confirm or rule out:
   - the page aborting a superseded poll (its AbortController in `viewer/pages/thread.js` or the chat poller), so the proxied fetch for an abandoned request is reset;
   - the test server closing a keep-alive socket that `route.fetch` reused (`viewer/server.js:2140` `http.createServer`, Node's default `keepAliveTimeout`);
   - a request still in flight when the test navigated.
3. **Fix in the test files**, by D5: wait on the real event, keep every assertion, no retries of the failing call, no swallowing the error to turn a failure into a pass, no longer timeouts. For example:
   - if the reset hits only polls the page already abandoned, handling that case is correct (the page no longer wants that response); show it was abandoned;
   - if the test acts before the overridden poll arrives, wait for the overridden fields to render before measuring.

   You own `viewer/test/app-thread-header-menu.spec.js`. You may change `viewer/test/helpers/app-threads-world.js` only for a fix that is correct for every caller; grep its callers and run each caller's spec once.
4. If it is a product bug in normal use, message the lead `wc-64eb6b9ca137-lead` with evidence and report blocked. If you cannot reproduce it after 10 loaded repeats of the whole file, report that with the evidence. Do not guess a fix.

Show it: the failing test alone in both browsers, the whole file in Firefox `--repeat-each=5` under CPU load, the whole file once in both browsers, and each other caller spec of any changed helper. Paste the summaries.

Ownership: `viewer/test/app-thread-header-menu.spec.js`, optionally `viewer/test/helpers/app-threads-world.js` as above. Report `docs/plans/full-run-time-limits/reports/T21.md`; add an "Attempt 2" section.
