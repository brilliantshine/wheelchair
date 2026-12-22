# Remediation 3 — full-run-time-limits

Verification attempt 3 checked `e2033e076`. Slot 1 (gemini) FAIL, slot 2 (claude) PASS. Gap, verbatim:

```text
GAP: S4 load-only failures — `node --test viewer/test/app-follow-through-r19-check.test.js` failed in `multi-repo member change refuses Check before offer` with `202 !== 422` (the same `f.hub.save(state)` race S4 names at `:179`), and passed at comparison commit `63d567e95` (15/15 full file, 5/5 isolated test) — app-follow-through-r19-check.test.js:163-180, viewer/app/state.js:505-540.
```

Verifier detail: the test mutates thread state through a separate `Hub` instance (`f.hub.save(state)` at `:175`), whose `State.queued` lock (`viewer/app/state.js:505-540`) does not serialize against the serving hub process; reproduced by running the file beside other test commands. S4 names this race; T7 could not reproduce it then and left the file unchanged.

No rare paths. Must-fix (fails in a Spec S4 validation command; S4 names it). Not deferrable.

## T15 — r19-check multi-repo change race

Objective: make `viewer/test/app-follow-through-r19-check.test.js` stop failing under load in the three parametrized cases `multi-repo ${change} change refuses Check before ${point}` (declared at `:163`; the failing one is `member` / `offer`, assertion `:179` `assert.equal(response.status, 422, ...)` got 202). Follow D5 and the lead's instruction: wait on the real event, no looser assertions, no retries, no longer fixed sleeps.

1. Diagnose with file:line: between the test's read (`structuredClone(await f.hub.thread(f.id))` around `:168`) and its write (`await f.hub.save(state)` around `:175`), what write by the serving hub (the server process from `setup()`) can land and overwrite or ignore the test's injected `changed-done` card? Candidates: a save still in flight after `f.check()` / `f.yes()` returns (the `deliver` helper at `:32-36` already waits for the lead queue to empty in multi mode, see the comment at `:33-34`), the turn-ended event handling, or the serving process caching state and not re-reading the file. Reproduce under load: run the file while CPU hogs run (`for i in $(seq $(nproc)); do (timeout 600 sh -c 'while :; do :; done') & done`; `pkill -f 'while :; do :; done'` afterwards), several runs are fine for diagnosis.
2. Fix in the test: wait for the event the test assumed had happened before it reads and writes (for example, wait until the serving hub has finished the write the race showed, using an observable state the hub exposes, as `:35` does), and/or after saving wait until the serving hub's own view (through the HTTP API the test already uses, e.g. `api(context, ...)`) shows the injected `changed-done` card before posting. Keep the 422 assertion and every other assertion. Apply the same fix to all three parametrized cases (they share the code). If the cause is a product bug (the serving hub can lose a write it should keep in normal use), message the lead `wc-64eb6b9ca137-lead` with the evidence and report blocked instead.
3. Show it: the file alone once, and the file under CPU load 5 times in a row (paste each summary).

Ownership: `viewer/test/app-follow-through-r19-check.test.js` and report `docs/plans/full-run-time-limits/reports/T15.md`. If any `docs/maps/*.md` cites a line of this file after your edit point, list it in the report (do not edit maps).
