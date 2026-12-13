# Remediation 3 — Unwatched machine lifecycle paths

The independent verifier passed at `e3fc457fb6ce063df7330330738ac4d50b3f710d`, then the full run failed at the same commit.

```text
commit e3fc457fb6ce063df7330330738ac4d50b3f710d
suite viewer-browser exit 1 seconds 1422
suite viewer-node exit 1 seconds 453
suite machine exit 1 seconds 800
suite test-support exit 0 seconds 86
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 19
suite install exit 0 seconds 85
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 34
```

## Required code fix

- `machine/test/agy-submit-recovery.test.js`, “idle recovery claims a finished turn and ignores duplicate stop” and “idle timer resets for busy, drafts, prompts, submits and incomplete turns,” failed when `sampleMessageStarts` unnecessarily called `liveTmux` for a machine without any watched ledger. Baseline passed all 25 tests.
- `machine/test/kimi-turns.test.js`, “fatal stop refuses input and waits for confirmed absence” and “recovery stops Kimi while leaving Claude and marker-priority panes alone,” plus `machine/test/pi.test.js`, “orphaned Pi pane is marked lost after restart,” failed because the normal stop paths tried to construct a watch controller without a watch. Baseline passed all 47 Kimi and Pi tests.
- The one name-guard failure is the previously confirmed baseline. Preserve its two exact errors and run the original approved command.

## Additional retry commands carried forward

- `npm --prefix viewer test -- test/app-planning-experience.test.js`, whose full-run fixture timed out waiting for a lead to pick up “Would I need an account for reminders?” The comparison file passed when isolated. The failure has not been classified as baseline.
- `npm --prefix viewer run test:browser -- test/app-project-tools.spec.js --project firefox -g 'timing: two keys due in one debounce'`, whose full-run fixture recorded two status calls where one was expected. The isolated check passed on both comparison and candidate. The failure has not been classified as baseline.

## T12 gate watch lifecycle work to indexed identities

Own only `machine/service.js` and `reports/T12.md`. Gate sampling and stop-time scanning on a known watch ledger identity so unrelated legacy paths use their existing readiness and stop operations. Preserve the same cadence, timing, retained proof, restart recovery and key fences for watched sessions.
