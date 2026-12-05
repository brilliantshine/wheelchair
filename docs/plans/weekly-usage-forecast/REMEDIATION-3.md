# Verification attempt 3 remediation

Checked commit: `07c67d5dcbdf01c0aeaf6533ee5df4908a374209`

Verifier: GPT / gpt-6.2-sol.

## Gap

> GAP: S2/S4 — Clock time alone can start a weekly warning and reserve hold. When the latest counted increase falls outside the 24-hour lookback, the cap shifts backward to older increases. The same shift occurs when a timed probe series expires. In both replays, headroom stayed at 38% and the earliest refill stayed fixed. The rate rose from zero to 1.33 percentage points per hour, triggering the warning and blocking both a worker start and an immediate switch under the 25% reserve. — Forecast code, 24-hour replay, probe-expiry replay

Both prior fixes passed their independent reproductions. Attempt 3 passed the 278 Spec Node checks, 386 browser checks, 340 viewer picker checks, two machine picker checks, and 47 focused checks.

## Proposed correction, awaiting lead decision

Keep the approved calculation for the latest counted increase. Suppress the estimate if expiry or aging would move that anchor backward past a more recent measured increase. A measured increase can prevent that backward move when it was eligible at capture and its upper bound remains within the latest three hours. It provides no consumption once expired or outside the 24-hour lookback. As soon as fresh eligible evidence supplies an equal or later anchor, normal calculation applies.

The starter tested this proposal in a scratch copy. It preserved zero pace, no forecast warning, and both placement choices across each clock-only replay. It also retained the independent five-hour burst and delayed sustained-use outcomes and matched the exhaustive arithmetic for 250 histories without the new guard condition.
