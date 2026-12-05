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
| 6 | Establish sustained use across the provider's active accounts and retain both ends of each sampling bucket. | Rotating accounts can spread real work, and a bucket can contain both the first reading and a measured increase. | review-round-2 |
| 7 | Timestamp usage-source hooks when captured and preserve that timestamp when forwarding or replaying. | Replay time does not establish freshness and can make a stale reading look newer than another machine's observation. | review-round-2 |
| 8 | Compact consecutive equal readings, and keep earlier intervals eligible when another contributing account has a fresh reading. | Preserve the actual bounds on consumption and let evidence survive a handoff between accounts. | review-round-3 |
| 9 | Keep the early weekly warning and forecast-based reserve. | Collin chose to keep the advance warning when observed use is sustained. | user |
| 10 | Keep the observed flat time that overlaps the lookback and require a recent qualifying increase. | Aging out a reading or receiving another flat reading should not create a new forecast warning. | review-round-4 |

## Spec

### S1. Keep a short history of actual weekly readings

In the hub's existing usage store, keep weekly observations per account alongside the current readings. Each observation needs only the reading time, weekly used percentage and weekly reset timestamp. Use the same queued write as the accepted latest reading. The existing timestamp check still rejects old or duplicate readings before they can affect either snapshot or history. Older stores start with empty history and keep their current readings, last account choices and seen keys. Keep history internal to the hub.

Accept a history sample only when the weekly percentage is finite and in [0, 100], the reading and reset times parse, and the reset is later than the sample. Compare reset times by instant by default. Add an optional connector manifest field under `usage` for weekly reset precision in milliseconds, validated as a positive integer when present. Claude declares 60000 because its idle probe reports minute precision while live reports can include seconds. Group a reset by flooring its epoch milliseconds to that precision. The hub uses the registry field and preserves the latest raw reset timestamp for expiry, display and capacity decisions. Document the field and regenerate the connector registry. Start a new series at a different reset or any decrease in used percentage. A reading with no usable weekly values does not add an observation. Eligibility always requires the latest snapshot to match the history's newest observation, so a snapshot with missing weekly values cannot drive forecast decisions.

In the session limit path, write limit metadata with a separate, queued usage-store operation. Read and update the current account record inside the write, changing only its limit metadata and leaving the last provider reading time and weekly values intact. If no provider reading exists, store the limit with the account identity and empty windows and no observation time. Accept the first genuine reading on that record regardless of the synthetic limit record's existence and carry forward the unexpired limit as today. Idle polling must treat a limit-only record without an observation time as having no prior sample and still honor the existing attempt throttle. When a limit event also carries a genuine reading, retain that reading as an observation and apply the separate limit update without adding another sample. Provider readings with a genuine limit field still use the regular observation path.

Keep history only for the last 72 hours, with at most 512 runs of consecutive equal percentages per account. Store the first and latest observation times for each run, along with its percentage. A new percentage starts a new run, so compaction preserves the readings on each side of every increase. Drop runs whose latest observation is older than the cutoff, and drop oldest runs if the count exceeds the cap. Keep both actual endpoints of a run that straddles the cutoff. For the rate baseline, count the part of that flat run inside the window, starting at the cutoff. Use the first retained actual observation if no run straddles the cutoff. This clipping affects the rate only. The cutoff is not a sample and never becomes an increase bound. At forecast time, count an increase only if both of its actual bounds fall within the lookback. Compare window keys and percentages using the latest accepted sample before compaction. Reuse the latest reading and stored history from one read of the usage store in Usage summary, new-session placement and live account switching. Existing consumers of latest readings still get the same shape.

For machine usage-source hooks, stamp the event once in `machine/lib/hook-post.js` before the first HTTP attempt. Use that captured time as the parsed reading's `at` in the machine service, and preserve it through spooling and preparation. For an older raw usage-source spool event without a valid capture time, use the epoch-millisecond prefix of the existing spool filename if it follows the hook-post naming convention. If neither time is usable, ignore that old usage sample and leave any newer reading intact. Already prepared events retain their saved reading timestamps. An unstamped live HTTP usage-source event uses the machine receipt time, continuing to accept the existing live payload. Scope this timestamp change to usage-source hooks. Idle probes and usage readings parsed from turn transcripts keep their existing observation times.

### S2. Estimate from observed usage

For each unpaused, non-spend account, collect adjacent increases from its retained weekly series if its latest snapshot matches the newest observation, is dated at or before now and has a future weekly reset. An increase is bounded by the last retained observation of the lower value and the first retained observation of the higher value in the next run. No increase is inferred across resets, from a synthetic zero or before the first observation.

Establish sustained use at the provider level. Among the increases across eligible accounts, require two intervals with strictly more than five hours from the end of the earlier interval to the start of the later interval. These may be from the same account or different accounts. The later interval in at least one such pair must end no more than six hours before now. Earlier increases from other contributing accounts may qualify within the 72-hour window. An unchanged usage reading may extend the observed flat span but cannot refresh an increase. One increase spanning a long gap, or increases whose bounds could all contain one five-hour burst, do not establish sustained use.

Once the intervals qualify, for each contributing account (one with at least one increase) take the increase from its S1 lookback baseline to its latest retained observation in its current series. Sum the account increases weighted by account capacity and divide by total provider capacity to get the observed fraction of provider capacity consumed. Divide that fraction by the elapsed hours between the earliest lookback baseline and latest retained observation across the contributing accounts. Using the full observed span gives time with flat readings weight, and each account contributes only its observed increase. A missing sample does not extend the observed span. If there is insufficient evidence or no positive rate, there is no run-out date or forecast warning.

Keep the existing weighted weekly used and left values, the selection of the earliest future refill and the exclusions for paused and spend-based accounts. With a positive rate, calculate projected run-out from current left and compare it with the first refill as before.

### S3. Use the estimate for warnings and placement

Use the provider rate from S2 for both the Usage warning and the margin used by both new-session placement and live account switching before the earliest refill. When the estimate is unavailable, compare the current left with the configured reserve margin if current left and a future refill are known. A role's forecast-driven holdback can disappear when evidence goes stale or the rate slows. Existing role exemptions, reserves, provider selection, hard limits, leave thresholds, limit recovery, refills, and actual low-usage alerts keep their behavior. Missing history cannot override an account's current eligibility.

Keep the current Usage layout and below-threshold notice. Update the **Keep for leads (%)** hint to explain that the reserve compares projected left at refill when an estimate exists, and current left when a refill is known but there is no estimate. Phrase the amber forecast as an estimate conditional on observed pace, keeping the estimated run-out time and the first refill visible. A forecast alone may set the Settings dot subject to the current seen rules. During history collection, show current usage normally with no forecast warning. Explain the difference between observed usage, the forecast and actual limits in the agent models guide and guide index, including why a short burst can show consumption without a run-out warning. Update the Settings guide answer about reserving capacity for leads to describe both comparisons, which require a known future refill. Update existing guide source references if the relevant code moves.

### S4. Validation

- `node --test viewer/test/app-usage.test.js viewer/test/app-balancer.test.js viewer/test/app-switch.test.js viewer/test/app-hub.test.js viewer/test/app-openrouter-usage.test.js viewer/test/char-hub-dispatch.test.js`
- `npm --prefix viewer run test:browser -- test/app-accounts.spec.js test/app-settings.spec.js`
- `node --test machine/test/name-guard.test.js machine/test/connectors-contract.test.js machine/test/char-hook.test.js machine/test/steps.test.js machine/test/service.test.js`
- `node connectors/export.js --check`

Run the other file-specific commands selected by the test picker for the implementation's files, as required by repo law.

Update affected fixtures to use timestamped weekly history. Cover a five-hour burst early in a week, including several reported increases within five hours and an isolated increase after a long gap. Assert no forecast warning or projected holdback for those cases with ample current headroom. Cover sustained use with enough evidence to warn and hold back configured roles within the first day, flat readings reducing or removing the estimated risk, stale or missing snapshots, a reset, a Claude live-to-idle transition with different timestamp precision, a same-reset percentage drop, out-of-order writes and history bounds, mixed accounts with different weights and resets, and a legacy store. Include two genuine increases over five hours apart with flat readings between them. Compaction must preserve the early time that bounds the first increase. Include sustained work split across accounts with separated observed increases and a recent measured increase on the later account even when the first account has been idle longer than six hours, alongside a five-hour burst that spans accounts and does not qualify. Test a cutoff moving into a long flat run that precedes two recent increases: retained downtime must contribute to the denominator without making the cutoff an increase bound. Test that a flat observation received after the last qualifying increase goes stale cannot restore the forecast. Exercise an unstamped live hook and a raw hook queued across a machine restart, including legacy filename fallback, so the hub rejects a replay older than a newer observation. Check that actual low-usage alerts, current reserve, and account limits still apply independently. Exercise a limit-only event with stale prior data and with a genuine reading in the same event, as well as idle polling after a limit before the first observation. In the live-switch path, verify that the same reserve decision as for new starts permits the switch with ample headroom and no supported forecast, and that the existing holdback still applies when forecasted headroom falls below the margin. Exercise the existing Usage view and Settings dot with both a supported forecast and a missing forecast. Use controlled timestamps rather than real delays.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| An old raw hook prepared after a newer reading for the same session may replace the machine's saved input to a later limit calculation. | Startup prepares old hooks before listening (`machine/service.js:540,3128–3131`). The remainder needs a raw hook queued in a failed request, a newer live hook on that same session, and out-of-order preparation before a further limit. The hub still rejects the old observation. | review-round-3 |
| A legacy raw hook's spool filename can sort beyond a newer observation from another machine. | Only pre-upgrade raw files lack capture time. This takes an overlapping newer observation from another machine during the first failed request's enqueue window (`machine/lib/hook-post.js:22–31`); new files record capture time. | review-round-3 |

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
| Intent | major | Keeping only the newest sample per bucket can erase the first observed increase. | upheld | S1 keeps both endpoints and S4 covers the example. |
| Intent | major | An account-local gate can miss sustained work spread across accounts. | upheld | S2 uses provider-wide timing evidence across matching account series. |
| Intent | minor | The fallback reserve copy omits the need for a future refill. | upheld | S3 aligns the hint and guide with the existing refill requirement. |
| Intent | minor | Targeted hub and spend tests are missing. | upheld | S4 names both directly and requires the other file-specific picker checks. |
| Mechanics | major | Queued hooks are timestamped when replayed and can overwrite a newer reading. | upheld | S1 preserves capture time and defines the legacy raw-spool fallback. |
| Mechanics | minor | Reset precision must belong to the connector. | upheld | S1 declares it in the connector contract and registry. |
| Mechanics | minor | The reserve hint and guide promise a comparison without a known refill. | upheld | S3 describes when the comparison can run. |
| Mechanics | minor | The Settings browser spec checks wording that S3 changes. | upheld | S4 includes the Settings browser spec. |

### Round 3 — 2026-12-04

**Lanes:** intent (GPT / gpt-6.2-sol), mechanics (GPT / gpt-6.2-sol), cross-family: no.

**Changed since the last round:** Keep first and last observations per bucket. Use provider-wide evidence of sustained usage while deriving consumption from each account's own readings. Preserve observation time across queued-hook replay and declare reset precision in the connector. Align reserve wording with the known-refill rule and expand targeted validation.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | Sampling by bucket can erase the bounds that prove sustained use. | upheld | S1 retains observations on each side of an increase and S4 checks the gap. |
| Mechanics | major | A six-hour cutoff on every account can erase evidence when work rotates. | upheld | S2 applies the freshness requirement to the provider evidence as a whole. |
| Mechanics | major | Rare path: a machine's saved limit input can regress on an out-of-order raw hook. | accepted-risk | Recorded above. |
| Mechanics | minor | Rare path: a legacy spool filename can order a reading too late. | accepted-risk | Recorded above. |
| Intent | major | Compaction can widen the first increase interval enough to erase the proved gap. | upheld | S1 compacts only consecutive flat readings. |
| Intent | major | The early account can age out before a later account supplies sustained-use evidence. | upheld | S2 and S4 cover earlier evidence backed by a fresh observation on the later account. |

### Round 4 — 2026-12-05

**Lanes:** intent (GPT / gpt-6.2-sol), mechanics (GPT / gpt-6.2-sol), cross-family: no.

**Changed since the last round:** Keep the early forecast as confirmed by Collin. Keep the actual bounds of each increase when compacting flat readings and apply freshness across the contributing accounts. Check the resulting behavior when usage rotates between accounts.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | Aging out the first endpoint of a flat run can make the rate jump during continued downtime. | upheld | S1 and S2 use the portion of an observed flat run within the window. |
| Mechanics | minor | The capture-time rule leaves legacy live hooks underspecified. | upheld | S1 preserves receipt-time fallback for unstamped live events. |
| Intent | major | A flat run cutoff can introduce a warning and holdback while usage is flat. | upheld | S1 preserves the in-window flat span and S4 checks its rate. |
| Intent | major | An unchanged poll can make a stale warning return. | upheld | S2 requires a recent later increase, and S4 exercises a flat poll after it ages out. |
| Intent | minor | The implementation can shift guide source references. | upheld | S3 includes affected source references. |

### Round 5 — 2026-12-05

**Lanes:** intent (GPT / gpt-6.2-sol), mechanics (GPT / gpt-6.2-sol), cross-family: no.

**Changed since the last round:** Clip the observed flat time at the lookback cutoff without fabricating an observation. Require a recent qualifying increase instead of a recent snapshot. Preserve receipt-time fallback for unstamped live hooks and update shifted guide references.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
