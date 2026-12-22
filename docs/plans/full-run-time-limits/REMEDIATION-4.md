# Remediation 4 — full-run-time-limits

Verification attempt 4 checked `09459398b`: both verifiers PASS. The starter's full run then ran on `2b9986048` (`09459398b` plus one PLAN.md Log line):

```text
commit 2b9986048763f08975c905fe08c3ced749f02ea6
suite viewer-browser exit 1 seconds 2165
suite viewer-node exit 1 seconds 503
suite machine exit 1 seconds 642
suite test-support exit 0 seconds 211
suite sensitivity exit 0 seconds 8
suite codex exit 0 seconds 23
suite install exit 0 seconds 119
suite sudo-helper exit 0 seconds 11
secret-helper exit 0 seconds 36
```

Every suite is under 75% of its limit (viewer-browser 60%, viewer-node 56%, machine 54%, test-support 35%, others ≤ 20%).

Failures confirmed on the base `63d567e95` (same tests, same errors): viewer-node app-comparison-publication-integration 4-7, app-planning-approval S1, app-planning-experience S4, app-planning-remote-single (16) — per `wc/ddcc3cfa3989:docs/plans/lead-start-handoff-file/COMPLETION.md:135-138`; machine comparison-launch (3), folder-tools-launch (3), planning-sub-lead native drafter — same source `:102`; browser `app-settings.spec.js:781` (both browsers; `Aside access` radiogroup not visible, run at base by the sub-lead) and `background-settings-surfaces.spec.js:124` desktop and phone (both browsers; `.catview > .block[data-block="permission"] > .models > section` not found, run at base by the sub-lead in a scratch copy).

Failures not on the base (pass alone on this commit, so S4 load-only failures; must-fix under sub-lead rules — a non-baseline full-run failure is never deferred):

```text
GAP: full run — machine/test/service-archive-and-journal.test.js:1006 'journal relay admits at most two threads, rotates fairly and gives a freed slot to the next thread at once' failed at :1015: hub.calls ids ['b1','a1'], expected ['a1','b1']. Passes alone.
GAP: full run — viewer/test/browser.spec.js:2158 "no drawn arrow's line passes through either box it connects, over every committed graph": Test timeout of 120000ms exceeded, chromium and firefox. Takes 1.8 min alone (chromium), passes alone.
GAP: full run — viewer/test/app-mockups.spec.js:1276 [firefox] 'Check once built on the real chat, desktop › the stored reply renders and, from an older row, ...': row top moved 40.4 px, expected <= 1 (:1305).
GAP: full run — viewer/test/app-project-board.spec.js:416 [firefox] 'lane visibility › stale board refresh cannot clobber concurrent lane saves': .board-card count 0, expected 2 within 5 s.
```

Tasks follow in the brief format. Approach questions for the journal relay order and the arrow-check timeout went to the lead.

## T16 — Firefox mockups row-position check under load

Objective: `viewer/test/app-mockups.spec.js:1276` ("Check once built on the real chat, desktop › the stored reply renders and, from an older row, Mockups, history and new messages keep the row and focus") failed in the full run on Firefox only: after closing the overlay, the row `[data-key="card:fill-45"]` was 40.4 px from where it was before (`:1305`, expected <= 1). It passes alone. Follow D5: find what was still moving under load (for example, `before` read at `:1290` after a fixed `waitForTimeout(500)` while layout, fonts or lazy content were still settling, or the chat still applying the new cards when Close was pressed), and make the test wait on that real event (for example, poll until the row's top is stable before reading `before`, or wait for the chat's own settled state). Keep the `<= 1` assertion and every other assertion; no retries, no longer fixed sleeps. If the 40 px move is the product failing to keep the row in place (a real bug in normal use), message the lead `wc-64eb6b9ca137-lead` with evidence and report blocked instead.

Show it: run the test alone in Firefox once, and 5 times in a row under CPU load (`for i in $(seq $(nproc)); do (timeout 900 sh -c 'while :; do :; done') & done`; `pkill -f 'while :; do :; done'` afterwards), e.g. `npm --prefix viewer run test:browser -- test/app-mockups.spec.js:1276 --project=firefox --repeat-each=5`. Paste each summary. Also run the whole file in both browsers once.

Ownership: `viewer/test/app-mockups.spec.js` and report `docs/plans/full-run-time-limits/reports/T16.md`. List any `docs/maps/*.md` line citation of this file past your edit point (do not edit maps).

## T17 — Firefox board lane-save race test under load

Objective: `viewer/test/app-project-board.spec.js:416` ("lane visibility › stale board refresh cannot clobber concurrent lane saves") failed in the full run on Firefox only: `locator('.board-card')` count 0, expected 2 within 5 s. It passes alone. Find which step waits for `.board-card` (likely `seeded` or `loadedReload` helpers in this file) and why under load the cards were absent (for example, the reload racing the still-held route handlers from `page.route`, a route not unrouted, or a poll that did not wait for the board's own loaded state). Follow D5: wait on the real event; keep every assertion; no retries, no longer fixed sleeps, no raised expect timeouts as the fix. If the cause is a product bug in normal use, message the lead `wc-64eb6b9ca137-lead` with evidence and report blocked instead.

Show it: run the test alone in Firefox once, and 5 times in a row under CPU load (as in T16, `--project=firefox --repeat-each=5`). Paste each summary. Also run the whole file in both browsers once.

Ownership: `viewer/test/app-project-board.spec.js` and report `docs/plans/full-run-time-limits/reports/T17.md`. List any `docs/maps/*.md` line citation of this file past your edit point (do not edit maps).

## T18 — journal relay admission order under load

Objective: `machine/test/service-archive-and-journal.test.js:1006` ("journal relay admits at most two threads, rotates fairly and gives a freed slot to the next thread at once") failed in the full run at `:1015`: `hub.calls` ids `['b1','a1']`, expected `['a1','b1']`. Passes alone. Lead's ruling:

1. First read the relay code (`machine/` journal relay / `drainSpool` admission) and state with file:line whether the order in which the two admitted threads' first sends reach the hub is guaranteed.
2. If it is NOT guaranteed (the two sends run concurrently), change only the `:1015` comparison to compare the two admitted ids as a set (for example sort both sides), citing those lines in a one-line code comment. Keep exact every assertion that at most two are admitted and every assertion about fair rotation and the freed slot going to the next thread (`:1016` onward). No retries, no longer fixed sleeps.
3. If the code MEANS to admit in order (order is guaranteed by design and broke under load), that is a product bug: do not change the test; message the lead `wc-64eb6b9ca137-lead` with the evidence and report blocked.

Show it: the test alone, the whole file once, and the file 5 times under CPU load (`for i in $(seq $(nproc)); do (timeout 900 sh -c 'while :; do :; done') & done`; `pkill -f 'while :; do :; done'` afterwards). Paste summaries.

Ownership: `machine/test/service-archive-and-journal.test.js` and report `docs/plans/full-run-time-limits/reports/T18.md`. List any `docs/maps/*.md` line citation of this file past your edit point (do not edit maps).

## T19 — arrow check over committed graphs inside its 120 s timeout

Objective: `viewer/test/browser.spec.js:2158` ("no drawn arrow's line passes through either box it connects, over every committed graph") exceeds its own `test.setTimeout(120_000)` in the full run (both browsers) and takes 1.8 min alone, because it starts one viewer server per committed graph in sequence (`:2175-2181`). Lead's ruling: speed it up by reusing one server across all graphs (as the app specs do with `startWorld({ allowReset: true })`, or the graph viewer server's own way to open another graph, if it has one: find it), keeping the same test name, the same graph list and the same crossing check for every graph. Do NOT raise the 120 s timeout (that is raising a time limit, which the user ruled out), do not split the test, do not drop graphs. If one shared server still cannot finish inside 120 s under load, stop and report to the lead `wc-64eb6b9ca137-lead` with timings instead.

Show it: alone in chromium and firefox with durations (`npm --prefix viewer run test:browser -- test/browser.spec.js:<line> --project=chromium` and `--project=firefox`), then under CPU load (as in T18) 3 times in each browser, durations pasted. Also prove the shared server really checks each graph: e.g. temporarily confirm the count of graphs checked equals the `files` length (an assertion in the test that each graph rendered its own nodes is welcome). Run the whole `browser.spec.js` in chromium once.

Ownership: `viewer/test/browser.spec.js` (and `viewer/test/helpers/server.js` only if the server needs a way to switch graphs that does not exist; say so in the report) and report `docs/plans/full-run-time-limits/reports/T19.md`. List any `docs/maps/*.md` line citation of these files past your edit point (do not edit maps).
