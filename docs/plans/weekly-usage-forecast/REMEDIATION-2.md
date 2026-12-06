# Verification attempt 2 remediation

Checked commit: `d10f7d21d107dffeb9ab7b527846398fa0e15cf6`

Verifier: GPT / gpt-6.2-sol.

## Gap

> GAP: S2/S4 — Rare path: When a conflicting live weekly reading expires, it can reactivate probe evidence collected before that reset. In a controlled two-account fixture with a newer reset-less reading, the clock alone raised the forecast from zero to 1.78 percentage points per hour and triggered both the warning and the 25% reserve hold. Weekly headroom stayed at 38% and the earliest refill stayed fixed — usage.js, fixture, [failure log]

Required remediation. S2 explicitly prohibits a rate or risk increase caused by clock time at a fixed refill horizon, and S4 requires controlled aging tests. The prior remediation, for a changed probe reset, passed independent verification. This gap involves expiry of a live observation without new input, so it is a separate failure.

## T6 — Keep superseded probe evidence out after live-window expiry

Lead: `wc-fcd4be3c51e4-lead`. Own only `viewer/app/usage.js`, `viewer/test/app-usage.test.js` and `docs/plans/weekly-usage-forecast/reports/T6.md`.

Keep the existing one-minute reset difference, and suppress a timed series superseded by a conflicting current observation that was newer than the series and unexpired at that observation's hub receipt. Expiry alone must not revive that stale series. A current window already expired when received cannot supersede a series, and an expired older current window must allow newly collected timed evidence after refill. Decide from the recorded times. Preserve the weekly freshest-selection and expiry rules, cap, hard holds and switch behavior. No change to provider hooks or polling.

Use the attempt 2 controlled reproduction as the regression pattern: a newer conflicting live report precedes a newer reset-less probe, another account supplies a fixed future refill, and advancing the clock across the live report's reset holds weekly headroom and earliest refill fixed. The reserve and warning must stay clear. Also pin the fresh post-refill case with actual timed observations newer than the expired live report, and a live window already expired at receipt. Update older fixtures that described a newer live observation as fresh probe evidence despite the probes predating it. Retain S1's expired probe-reset regression.

Validation: `node --test viewer/test/app-usage.test.js viewer/test/app-openrouter-usage.test.js`. If the same gate fails twice, stop and report rather than iterating.

List each decision you made that this brief did not settle, one line each, naming the file or piece of the design it affected. Write 'none' if there were none.
