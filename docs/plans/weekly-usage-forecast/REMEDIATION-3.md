# Verification attempt 3 remediation

Checked commit: `07c67d5dcbdf01c0aeaf6533ee5df4908a374209`

Verifier: GPT / gpt-6.2-sol.

## Gap

> GAP: S2/S4 — Clock time alone can start a weekly warning and reserve hold. When the latest counted increase falls outside the 24-hour lookback, the cap shifts backward to older increases. The same shift occurs when a timed probe series expires. In both replays, headroom stayed at 38% and the earliest refill stayed fixed. The rate rose from zero to 1.33 percentage points per hour, triggering the warning and blocking both a worker start and an immediate switch under the 25% reserve. — Forecast code, 24-hour replay, probe-expiry replay

Both prior fixes passed their independent reproductions. Attempt 3 passed the 278 Spec Node checks, 386 browser checks, 340 viewer picker checks, two machine picker checks, and 47 focused checks.

## T7 — Apply the approved timing-only ceiling

The lead resolved question `d911b046-70e1-4ee8-94f4-c2090d55e8ea`. Retain the cap at the latest eligible increase. When expiry or aging would move that anchor backward, also evaluate the cap at the newer measured bound, using only still-eligible increases. Take the lower rate. The newer bound supplies timing and contributes zero consumption. Keep the ceiling only while the older anchor can qualify under the existing three-hour rule. A fresh eligible increase at the same or a later bound supersedes the ceiling.

Lead session: `wc-fcd4be3c51e4-lead`. Own only `viewer/app/usage.js`, `viewer/test/app-usage.test.js` and `docs/plans/weekly-usage-forecast/reports/T7.md`.

Keep the existing forecast pair calculation and extract a shared function for the three-hour cap. Collect timing-only bounds for retained, non-vetoed measured increases that could have been eligible at capture but can no longer count because the probe reset passed or the lower observation aged past 24 hours. Only currently eligible intervals may support a cap range or a qualifying pair. For successive expiries, retain the minimum across applicable newer, recently observed timing bounds so each backward step remains conservative. Never let a future bound, interval wider than 24 hours, or conflicting live observation supply a timing ceiling.

Pin both replays: probe series expiry and aging of the latest increase's lower observation across 24 hours at unchanged 38% headroom and fixed refill. The verifier script is `/tmp/wc-1000/b6d12ad4fb2e/wc-scratch-5SH7He/clock-replay.cjs`. Its `anchor` and `aged-bound` modes accept the checkout's absolute path before the mode. Cover a positive lower ceiling to distinguish this rule from suppressing every estimate after expiry. Also show that later eligible evidence restores a supported estimate. Keep the two earlier remediations and five-hour burst behavior.

Validation: `node --test viewer/test/app-usage.test.js viewer/test/app-openrouter-usage.test.js`, plus the two replays named above. If the same gate fails twice, stop and report rather than iterating.

List each decision you made that this brief did not settle, one line each, naming the file or piece of the design it affected. Write 'none' if there were none.
