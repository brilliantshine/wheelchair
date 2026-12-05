# Verification attempt 1 remediation

Checked commit: `65da964892a8056fa8e6588dfcbc8f2203b28fc1`  
Verifier: GPT / gpt-6.2-sol.

## Gap

> GAP: S1/S2 — Rare path: A newer probe can report a different, already-expired weekly reset and leave the previous series driving the forecast. A controlled Codex-parser fixture reproduced a 20% reserve hold that cleared when the previous series was removed. viewer/app/usage.js:296–304, viewer/app/usage.js:118–128.

Treat this as required remediation. The approved Spec requires a series boundary at any changed known probe reset. The verifier and starter both reproduced the reserve decision using valid probe windows, and Spec validation explicitly covers reset discontinuities.

## T5 — End forecast history at a changed probe reset

Own only `viewer/app/usage.js`, `viewer/test/app-usage.test.js` and `docs/plans/weekly-usage-forecast/reports/T5.md`. The lead is `wc-fcd4be3c51e4-lead`. Retain the freshest weekly window as now. Treat a changed known reset as evidence that the prior timed series has ended, even if the newly reported reset has already passed and can supply no timed sample. Continue to preserve the original series across a reset-less probe unless the reported percentage decreases. Keep any active probe hold independent, keep newer/older rejection, and leave the current-window veto and placement code alone.

Use a controlled regression with one sustained timed account and another account supplying a future refill. Record a newer probe on the first account with an already-expired, different known reset and the same used percentage. Verify its weekly window updates according to existing expiry semantics, the obsolete series contributes zero pace, and the forecast-only reserve clears. Existing test should keep reset-less non-decreasing behavior.

Validation: `node --test viewer/test/app-usage.test.js viewer/test/app-openrouter-usage.test.js`. If the same gate fails twice, stop and report rather than iterating.

List each decision you made that this brief did not settle, one line each, naming the file or piece of the design it affected. Write 'none' if there were none.
