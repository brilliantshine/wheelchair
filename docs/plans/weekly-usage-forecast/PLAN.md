---
slug: weekly-usage-forecast
status: ready-for-review
created: 2026-12-04
---

# Weekly usage forecast

**Idea:** `IDEA.md`

## Open Questions

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan the complete forecast change in this thread. | Collin chose Thorough and confirmed the goal. | user |

| 2 | Require evidence of use across more than a single stretch, with time between observations included in the rate. | A busy stretch alone does not establish a schedule. A confirmed flat reading can show downtime. | defaulted |
| 3 | Use the same estimate for the warning and agent placement. | An isolated burst should not silently change which agents start when the forecast warning is absent. | defaulted |

## Spec

### S1. Keep a short history of actual weekly readings

In the hub's existing usage store, keep weekly observations per account alongside the current readings. Each observation needs only the reading time, weekly used percentage and weekly reset timestamp. Use the same queued write as the accepted latest reading. The existing timestamp check still rejects old or duplicate readings before they can affect either snapshot or history. Older stores start with empty history and keep their current readings, last account choices and seen keys. Keep history internal to the hub.

Accept a history sample only when the weekly percentage is finite and in [0, 100], the reading and reset times parse, and the reset is later than the sample. Compare reset times by instant. Start a new series at a different reset or any decrease in used percentage. A reading with no usable weekly values does not add an observation. Eligibility always requires the latest snapshot to match the history's newest observation, so a snapshot with missing weekly values cannot drive forecast decisions.

Retain only the last 72 hours relative to the accepted sample's time, keeping the newest valid observation per 30-minute UTC bucket and at most 145 observations per account. Apply the 72-hour cutoff again relative to forecast time. When a usage write runs, discard history for accounts whose newest observation is outside the retention window. Equal usage at a later observation is still evidence and may be retained. Reuse the latest reading and stored history from one read of the usage store in both Usage summary and new-session placement. Existing consumers of latest readings still get the same shape.

### S2. Estimate from observed usage

An unpaused, non-spend account contributes a positive estimated hourly rate only if all of these are true:

- Its latest snapshot matches the newest observation, is no more than six hours old, is dated at or before now and has a future weekly reset.
- Its retained observations for that series span at least 24 hours. Use the earliest and latest retained observations for the elapsed time.
- There are at least two increases between adjacent observations, with strictly more than five hours from the end of an earlier rising interval to the start of a later rising interval. A single increase spanning a long gap does not count as two. This spacing rules out one five-hour burst even if it crosses several sample buckets.

The rate is the change in weekly used since the earliest retained observation, divided by the full elapsed time and converted from percentage points to a quota fraction per hour. Observations of flat usage can reduce the rate and eventually remove the evidence needed for a prediction. Missing observations do not imply a flat interval or extend the observed span. Use each account's own matching weekly series. Do not infer a start time from its reported reset, project across windows, or synthesize a sample at reset.

Keep the existing weighted weekly used and left values, the selection of the earliest future refill and the exclusions for paused and spend-based accounts. For the provider-wide rate, sum weighted account rates and divide by the same total account capacity used for weekly left. Accounts without enough evidence contribute no projected burn. With a positive rate, calculate projected run-out from current left and compare it with the first refill as before. With no positive rate, have no run-out date or forecast warning.

### S3. Use the estimate for warnings and placement

Use the provider rate from S2 for both the Usage warning and the margin used by placement before the earliest refill. When the estimate is unavailable, compare the current left with the configured reserve margin if current left and a future refill are known. A role's forecast-driven holdback can disappear when evidence goes stale or the rate slows. Existing role exemptions, reserves, provider selection, hard limits, leave thresholds, limit recovery, refills, and actual low-usage alerts keep their behavior. Missing history cannot override an account's current eligibility.

Keep the current Usage layout and below-threshold notice. Phrase the amber forecast as an estimate conditional on observed pace, keeping the estimated run-out time and the first refill visible. A forecast alone may set the Settings dot subject to the current seen rules. During history collection, show current usage normally with no forecast warning. Explain the difference between observed usage, the forecast and actual limits in the agent models guide and its guide index, including why a short burst can show consumption without a run-out warning.

### S4. Validation

- `node --test viewer/test/app-usage.test.js viewer/test/app-balancer.test.js viewer/test/char-hub-dispatch.test.js`
- `npm --prefix viewer run test:browser -- test/app-accounts.spec.js`

Update affected fixtures to use timestamped weekly history. Cover a five-hour burst early in a week, including a burst spread over several sampling buckets and an isolated increase after a long gap. Assert no forecast warning or projected holdback for those cases with ample current headroom. Cover sustained use with enough evidence to warn and hold back configured roles, flat readings reducing or removing the estimated risk, stale or missing snapshots, a reset and same-reset percentage drop, out-of-order writes and history bounds, mixed accounts with different weights and resets, and a legacy store. Check that actual low-usage alerts, current reserve, and account limits still apply independently. Exercise the existing Usage view and Settings dot with both a supported forecast and a missing forecast. Use controlled timestamps rather than real delays.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-04

**Lanes:** intent (GPT / gpt-6.2-sol), mechanics (GPT / gpt-6.2-sol), cross-family: no.

**Changed since the last round:** First round, whole Spec in scope.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
