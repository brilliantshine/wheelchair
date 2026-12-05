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

| 4 | Let separated increases establish sustained use as soon as the readings show it. | A full-day wait can outlast the remaining quota under sustained heavy use. | review-round-1 |
| 5 | Treat provider observations and limit-only writes separately, and use the resulting forecast for both placement paths. | Limit events can end a turn without measuring usage. New starts and account switches should make the same reserve decision. | review-round-1 |

## Spec

### S1. Keep a short history of actual weekly readings

In the hub's existing usage store, keep weekly observations per account alongside the current readings. Each observation needs only the reading time, weekly used percentage and weekly reset timestamp. Use the same queued write as the accepted latest reading. The existing timestamp check still rejects old or duplicate readings before they can affect either snapshot or history. Older stores start with empty history and keep their current readings, last account choices and seen keys. Keep history internal to the hub.

Accept a history sample only when the weekly percentage is finite and in [0, 100], the reading and reset times parse, and the reset is later than the sample. Compare reset times by instant, except for Claude history, where the window key is the UTC minute containing the reset instant. Its idle probe reports minute precision, while live reports may include seconds. Preserve the actual latest reset timestamp for expiry, display and capacity decisions. Start a new series at a different reset or any decrease in used percentage. A reading with no usable weekly values does not add an observation. Eligibility always requires the latest snapshot to match the history's newest observation, so a snapshot with missing weekly values cannot drive forecast decisions.

In the session limit path, write limit metadata with a separate, queued usage-store operation. Read and update the current account record inside the write, changing only its limit metadata and leaving the last provider reading time and weekly values intact. If no provider reading exists, store the limit with the account identity and empty windows and no observation time. Accept the first genuine reading on that record regardless of the synthetic limit record's existence and carry forward the unexpired limit as today. Idle polling must treat a limit-only record without an observation time as having no prior sample and still honor the existing attempt throttle. When a limit event also carries a genuine reading, retain that reading as an observation and apply the separate limit update without adding another sample. Provider readings with a genuine limit field still use the regular observation path.

Retain only the last 72 hours relative to the accepted sample's time, keeping the newest valid observation per 30-minute UTC bucket and at most 145 observations per account. Apply the 72-hour cutoff again relative to forecast time. When a usage write runs, discard history for accounts whose newest observation is outside the retention window. Equal usage at a later observation is still evidence and may be retained. Reuse the latest reading and stored history from one read of the usage store in Usage summary, new-session placement and live account switching. Existing consumers of latest readings still get the same shape.

### S2. Estimate from observed usage

An unpaused, non-spend account contributes a positive estimated hourly rate only if all of these are true:

- Its latest snapshot matches the newest observation, is no more than six hours old, is dated at or before now and has a future weekly reset.
- There are at least two increases between adjacent observations, with strictly more than five hours from the end of an earlier rising interval to the start of a later rising interval. A single increase spanning a long gap does not count as two. This spacing rules out one five-hour burst even if it crosses several sample buckets.

Calculate as soon as the separated increases qualify. The rate is the change in weekly used since the earliest retained observation, divided by the full elapsed time and converted from percentage points to a quota fraction per hour. Observations of flat usage can reduce the rate and eventually remove the evidence needed for a prediction. Missing observations do not imply a flat interval or extend the observed span. Use each account's own matching weekly series. Do not infer a start time from its reported reset, project across windows, or synthesize a sample at reset.

Keep the existing weighted weekly used and left values, the selection of the earliest future refill and the exclusions for paused and spend-based accounts. For the provider-wide rate, sum weighted account rates and divide by the same total account capacity used for weekly left. Accounts without enough evidence contribute no projected burn. With a positive rate, calculate projected run-out from current left and compare it with the first refill as before. With no positive rate, have no run-out date or forecast warning.

### S3. Use the estimate for warnings and placement

Use the provider rate from S2 for both the Usage warning and the margin used by both new-session placement and live account switching before the earliest refill. When the estimate is unavailable, compare the current left with the configured reserve margin if current left and a future refill are known. A role's forecast-driven holdback can disappear when evidence goes stale or the rate slows. Existing role exemptions, reserves, provider selection, hard limits, leave thresholds, limit recovery, refills, and actual low-usage alerts keep their behavior. Missing history cannot override an account's current eligibility.

Keep the current Usage layout and below-threshold notice. Update the **Keep for leads (%)** hint to explain that the reserve compares projected left at refill when an estimate exists, and current left otherwise. Phrase the amber forecast as an estimate conditional on observed pace, keeping the estimated run-out time and the first refill visible. A forecast alone may set the Settings dot subject to the current seen rules. During history collection, show current usage normally with no forecast warning. Explain the difference between observed usage, the forecast and actual limits in the agent models guide and guide index, including why a short burst can show consumption without a run-out warning. Update the Settings guide answer about reserving capacity for leads to describe both comparisons.

### S4. Validation

- `node --test viewer/test/app-usage.test.js viewer/test/app-balancer.test.js viewer/test/app-switch.test.js viewer/test/char-hub-dispatch.test.js machine/test/name-guard.test.js`
- `npm --prefix viewer run test:browser -- test/app-accounts.spec.js`

Update affected fixtures to use timestamped weekly history. Cover a five-hour burst early in a week, including a burst spread over several sampling buckets and an isolated increase after a long gap. Assert no forecast warning or projected holdback for those cases with ample current headroom. Cover sustained use with enough evidence to warn and hold back configured roles within the first day, flat readings reducing or removing the estimated risk, stale or missing snapshots, a reset, a Claude live-to-idle transition with different timestamp precision, a same-reset percentage drop, out-of-order writes and history bounds, mixed accounts with different weights and resets, and a legacy store. Check that actual low-usage alerts, current reserve, and account limits still apply independently. Exercise a limit-only event with stale prior data and with a genuine reading in the same event, as well as idle polling after a limit before the first observation. In the live-switch path, verify that the same reserve decision as for new starts permits the switch with ample headroom and no supported forecast, and that the existing holdback still applies when forecasted headroom falls below the margin. Exercise the existing Usage view and Settings dot with both a supported forecast and a missing forecast. Use controlled timestamps rather than real delays.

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
| Intent | major | The fixed 24-hour wait can outlast the remaining quota even after sufficient evidence. | upheld | S2 uses separated increases without a full-day wait. |
| Intent | major | A limit-only event can refresh old weekly values. | upheld | S1 keeps observation time intact through a separate limit operation. |
| Intent | minor | Name guard and account-switch checks are missing. | upheld | S4 names both suites. |
| Intent | minor | The Settings guide needs both reserve cases. | upheld | S3 updates the reserve answer. |
| Mechanics | blocking | A limit-only write also breaks the snapshot match if only the append is skipped. | upheld | S1 preserves the observation time and covers a limit alongside a genuine reading. |
| Mechanics | major | The live account switch may still use the old reserve estimate. | upheld | S1 and S3 share the calculation, and S4 covers the switch. |
| Mechanics | major | Claude live and idle reset precision can split the same window. | upheld | S1 uses a Claude-specific UTC minute window key and retains the actual reset. |
| Mechanics | minor | Targeted name guard and switch checks are missing. | upheld | S4 names both suites. |
| Mechanics | minor | The reserve hint describes only the forecast case. | upheld | S3 updates the hint and guide for both cases. |

### Round 2 — 2026-12-04

**Lanes:** intent (GPT / gpt-6.2-sol), mechanics (GPT / gpt-6.2-sol), cross-family: no.

**Changed since the last round:** Separate limit-only writes from observations and apply the same reserve to account switches. Match Claude windows at their shared reset precision. Drop the full-day wait, explain the reserve comparison, and expand targeted validation.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
