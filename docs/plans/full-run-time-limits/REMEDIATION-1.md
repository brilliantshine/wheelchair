# Remediation 1 — full-run-time-limits

Verification attempt 1 checked `775fe0ff7`. Claude verifier: PASS. GPT verifier: FAIL. Gaps, verbatim:

```text
GAP: S2 — The required before-and-after machine suite measurements were taken while source files were changing and other test jobs were active — `reports/T2.md:26-29`.

GAP: S3 — The completion report records matching test counts and empty name diffs but omits the required sorted test-name lists — `COMPLETION.md:90-91`.

GAP: S3 — Several map references remain incorrect after splitting. The card-spool reference is ambiguous, and the `forwardSession` references point to the wrong file — `docs/maps/machine-hub-delivery-spools.md:70`, `machine/test/service-worktrees.test.js:171,275,312`.

GAP: repo law CONTRIBUTING.md:52 — Updated maps incorrectly describe the gate polling interval as 20 ms — `docs/maps/full-test-runs.md:22`, `docs/maps/load-sensitive-tests.md:18`, `test-support/detached-preload.js:11`.
```

No rare paths. The lead's per-gap answer (two-part mode): gap 1 deferred (PLAN.md Deferred #3, source verification); gaps 2, 3 and 4 fixed below. Routed to the builders' provider (gpt).

## T9 — sorted test-name lists (gap 2)

Objective: the Spec's S3 "Check of no loss" asks the build report to list, for each original file, its test count and sorted test names, and the same for the union of its new files. Add them.

- For each of `viewer/test/app-hub.test.js`, `viewer/test/project-lead.test.js`, `machine/test/service.test.js`: write the original content from `git show 63d567e95:<path>` to a temporary test file beside it (e.g. `viewer/test/zz-orig-app-hub.test.js`, so relative requires resolve; the helpers it requires are unchanged since 63d567e95 except the new `helpers/*.js` files, which the original does not use), run `node --test --test-reporter=tap <tmp file>`, extract names from lines matching `^\s*(not )?ok [0-9]+ - `, sort with `LC_ALL=C sort`, and delete the temporary file (never commit it).
- Do the same for the union of the new split files at HEAD, listed explicitly: app-hub-{cards,delivery,planning,runtime,sessions,threads}; project-lead-{actions,consultation,lifecycle,recovery}; service-{archive-and-journal,core,hooks-and-restart,modes-and-accounts,succession,uploads-and-handoff,worktrees}.
- Write `docs/plans/full-run-time-limits/test-names.md`: for each original, a heading, "original at 63d567e95: N tests" and "split at <HEAD sha>: N tests", the `diff` result (must be empty), and the sorted name list once (since they are identical) in a fenced block. If a test fails on either side, the name still counts (`not ok` lines are included); note any failure.
- Ownership: `docs/plans/full-run-time-limits/test-names.md` and report `reports/T9.md`. Do not edit COMPLETION.md (the sub-lead links it).
- Validation: paste the counts and the three `diff` outputs (empty) in the report.

## T10 — machine-hub-delivery-spools map references (gap 3)

Objective: `docs/maps/machine-hub-delivery-spools.md:70` must point each reference at the real test.

- The test named "an event timeout holds its own thread..." must cite only the split file that holds it, with its line (find with `grep -n 'an event timeout holds its own thread' machine/test/service-*.test.js`), not all seven files.
- "Card spool order: `:354`" is a bare reference left from the old file: find the test that checks card spool order in the split files (grep test names for card order / spool) and cite it as full `file:line`.
- "`forwardSession` windows": cite the tests that set `retryWindow` / `retryDelay` (find with `grep -n 'retryWindow\|retryDelay' machine/test/service-*.test.js`); the verifier saw them at `machine/test/service-worktrees.test.js:171,275,312` — confirm each, cite the test declaration line of each.
- Check the rest of that map for any other reference into `machine/test/service-*.test.js` whose cited line is not inside the test the sentence describes; fix those the same way and list them.
- Ownership: `docs/maps/machine-hub-delivery-spools.md` and report `reports/T10.md`. Change nothing else in the map.
- Validation: for each cited `file:line`, paste `sed -n '<line>p' <file>` showing the test declaration.

## T11 — gate polling claims in two maps (gap 4)

Objective: `docs/maps/full-test-runs.md:22` and `docs/maps/load-sensitive-tests.md:18` say the detached gate polls with `GATE_POLL_MS = 20` and `/bin/sleep 0.02`. Since T2: the fork gate polls every 1 ms against an unchanged 2 s deadline (`test-support/detached-preload.js:11`, loop around `:34-42`); the watchdog shell gate sleeps 1 ms for its first 19 tries then 20 ms, giving up at 120 tries (`test-support/detached-preload.js:12`); the anchor gate does the same with a 270-try limit, about 5 s (`test-support/process-ownership.js:11`); the anchor-file wait polls every 1 ms (`test-support/process-ownership.js` `sleepSync(1)` around `:413`).

- Replace only the parenthetical gate description in each of the two lines with an accurate one, with current file:line citations (check every cited line number against the current files; other line numbers cited in those two sentences, e.g. `:44`, `:76-89`, may have moved by one when `GATE_SHELL_SCRIPT` was deleted: fix them if so).
- Then `grep -n '0\.02\|GATE_POLL_MS = 20\|sleepSync(10)' docs/maps/*.md` and fix any other claim about these gates the same way.
- Ownership: `docs/maps/full-test-runs.md`, `docs/maps/load-sensitive-tests.md` (only gate-description text), any other `docs/maps/*.md` the grep finds except `machine-hub-delivery-spools.md`, and report `reports/T11.md`.
- Validation: paste the grep output after the change, and `sed -n` of each cited line.
