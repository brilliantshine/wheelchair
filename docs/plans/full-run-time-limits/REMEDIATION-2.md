# Remediation 2 — full-run-time-limits

Verification attempt 2 checked `a51c901d0`. Both verifiers FAIL. Gaps, verbatim:

```text
GAP: S3 validation — The permission-prompt clearing test failed with `0 !== 1` on the feature branch and passed at the comparison commit — `machine/test/service-worktrees.test.js:361`.

GAP: repo law CONTRIBUTING.md:52 — The updated map cites `full-run.sh:136-171` for suite ordering, but the script ends at line 143 — `docs/maps/load-sensitive-tests.md:6`. The correct ordering is at lines 129–137.

GAP: S3 validation / S4 load-only failures — The Spec command `node --test --test-concurrency=4 viewer/test/app-hub-*.test.js` failed on its first run here: 223 of 224 passed. The failing test was `a verifier report from its transcript reaches the lead as its result` at `viewer/test/app-hub-sessions.test.js:349`, with `TypeError: Cannot read properties of undefined (reading 'at')`. The lead's `submits` was still unset when the assertion ran, so the test reads before delivery to the lead has finished. [...] The likely fix is to wait for the lead's submit before the assertion instead of reading it straight away.
```

Also noted (not a gap): `docs/maps/full-test-runs.md:22` cites `detached-preload.js:348` for the fork re-injection; since T2 it is `:347`.

No rare paths. All three are must-fix (two fail in Spec validation commands; one breaks repo law), so none is deferrable. Routed to the builders' provider (gpt).

## T12 — app-hub verifier report test waits for the lead's submit

Objective: in `viewer/test/app-hub-sessions.test.js`, the test `a verifier report from its transcript reaches the lead as its result` (declared at `:330`) asserts at `:349` on `context.machine.sessions.get(lead.name).submits.at(-1)` without waiting for delivery to the lead. Insert, immediately before that assertion, `await waitForSubmitted(context, lead.name);` (helper already imported at `:11`, defined at `viewer/test/helpers/app-hub.js:6`; same pattern as `:224`). Change nothing else.

- Ownership: `viewer/test/app-hub-sessions.test.js` (that one line) and report `reports/T12.md`.
- Validation: `node --test viewer/test/app-hub-sessions.test.js` (paste summary); and the single test under CPU load once: hogs `for i in $(seq $(nproc)); do (timeout 300 sh -c 'while :; do :; done') & done`, run `node --test --test-name-pattern='a verifier report from its transcript' viewer/test/app-hub-sessions.test.js`, then `pkill -f 'while :; do :; done'`.

## T13 — permission prompt cleared test race

Objective: `machine/test/service-worktrees.test.js` test `a relayed permission prompt is reported cleared when the pane shows input again` (declared at `:351`) intermittently fails at `:361` `assert.equal(cleared.length, 1)` with `0 !== 1`: after writing the ready pane, `await env.instance.pollReadiness()` then `await env.instance.drainSpool('events')`, the hub has not yet received a `prompt-cleared` call. Seen once in a verifier's S3 run and once by the sub-lead running it alone beside other load; passes most runs; body moved verbatim from `63d567e95:machine/test/service.test.js:1162`.

- Diagnose: read how `pollReadiness` (`machine/service.js`) enqueues the `prompt-cleared` event and how `drainSpool('events')` sends it, and name what is not awaited or what background path can race (e.g. a background readiness poll or drain already in progress, a write not yet on disk, a drain that returns early because another drain holds the lock), with file:line. Reproduce under CPU load if you can (hogs as in T12; diagnosis runs are fine).
- Fix in the test under D5: wait for the event (e.g. wait until the hub has received the `prompt-cleared` call, with a deadline, using the existing `waitFor` helper from `machine/test/helpers/service.js`), keeping every assertion including the later "still exactly 1" and "no ready" checks. Never loosen an assertion. If the cause is a product bug (an event that can be lost, not just late), message the lead `wc-64eb6b9ca137-lead` with the evidence and report blocked.
- Ownership: `machine/test/service-worktrees.test.js` (that test only), `machine/test/helpers/service.js` only if needed, report `reports/T13.md`.
- Validation: `node --test machine/test/service-worktrees.test.js` (paste summary), and the test under CPU load 5 times in a row (paste each summary).

## T14 — map citations

Objective: fix two stale line citations, then check the rest.

- `docs/maps/load-sensitive-tests.md:6`: `test-support/full-run.sh:136-171` -> the suite order lines (`run_suite` calls, currently `:129-137`; confirm with `grep -n '^run_suite' test-support/full-run.sh`).
- `docs/maps/full-test-runs.md:22`: `test-support/detached-preload.js:348` -> the current line of the fork re-injection (confirm with `grep -n` for the `NODE_OPTIONS`/execArgv re-injection inside the fork wrapper).
- Then check every `test-support/full-run.sh:`, `test-support/detached-preload.js:`, `test-support/process-ownership.js:` and `test-support/node-concurrency.js:` citation in `docs/maps/full-test-runs.md` and `docs/maps/load-sensitive-tests.md` against the current files (`sed -n`), and fix any that no longer point at what the sentence says. List each in the report.
- Ownership: those two map files (citation text only) and report `reports/T14.md`.
- Validation: paste, for every citation you checked, the cited range's first line via `sed -n`.
