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
| 11 | Average measured increases over a fixed rolling day and require the later qualifying increase to be bounded within the last six hours. | A fixed denominator cannot shrink as data expires, and a delayed reading alone cannot prove when older usage occurred. | review-round-5 |
| 12 | Estimate the pace over the observed stretch and cap it at the rate supported by the last three hours of that stretch. | A small return to work should not carry a much heavier burst forward. Sustained consumption can still warn before a near refill. | review-round-6 |
| 13 | Recheck a live switch deferred by the forecast. | Some sessions should resume on another eligible account once the projected reserve clears, even before the original account refills. | review-round-6 |
| 14 | Favor fewer false alarms and keep the three-hour cap. | Collin chose a forecast that gives less weight to a brief return to work. | user |
| 15 | Cap the provider forecast at the rate supported by actual increases in the most recent three hours. | An older pair can establish sustained use but cannot bring forward a pace that recent readings no longer support. | review-round-7 |
| 16 | Require at least two weighted percentage points of use in the three-hour window. | A one-point return can otherwise project a shortage almost a week out after a heavy burst. | review-round-8 |
| 17 | Allow up to one minute of forward clock skew and apply the original limit's deadline to first acceptance of a deferred switch. | A slightly fast machine can still supply observations. Retries cannot start a switch after the original account is due to continue. | review-round-8 |
| 18 | Require recent increases spread over time, in addition to two weighted percentage points. | A brief return can still use more than two points without establishing a pace worth projecting. | review-round-9 |
| 19 | Use timestamped Codex samples from the normal turn-end scan and handle replay explicitly. | Preserve real observed timing without letting uncertain cross-machine ordering replace newer readings. | review-round-9 |
| 20 | Use an advertised deferred-switch deadline with a clock-skew cushion. | Older machines and machines with slightly slow clocks cannot safely accept a retry near expiry. | review-round-9 |
| 21 | Split automatic retries for forecast-held account switches into a dependent follow-up. | Collin chose to finish the forecast here. The corrected forecast still applies to the existing immediate switch decision. | user |
| 22 | Recognize continued use when successive observed increases share an endpoint. | Unchanged periods are allowed but the forecast should also work with readings that come in every 90 minutes during steady work. | review-round-10 |
| 23 | Distinguish a fresh outbound send from replay and retain Codex weekly samples through a five-hour-only final reading. | Routine transport and provider reporting should not discard observed usage. | review-round-10 |
| 24 | Use the existing read-only Codex rate-limit probe during live sessions and drop the proposed turn-history batch. | Regular account observations cover long and concurrent turns without a second history delivery channel or a rollout offset change. | review-round-11 |
| 25 | Establish recent continuity over six hours and keep the chosen rate cap at three hours. | Sparse adjacent readings need room to establish continuity without mistaking a brief return for a sustained pace. | review-round-11 |

## Spec

### S1. Keep a short history of actual weekly readings

In the hub's existing usage store, keep weekly observations per account alongside the current readings. Each observation needs only the reading time, weekly used percentage and weekly reset timestamp. Use the same queued write as the accepted latest reading. The existing timestamp check still rejects old or duplicate readings before they can affect either snapshot or history. Older stores start with empty history and keep their current readings, last account choices and seen keys. Keep history internal to the hub.

Capture hub receipt for machine events before waiting for a thread lock or queued write. For a reading up to one minute ahead of receipt, use receipt as its observation timestamp for both snapshot and history, before the existing newest-reading check. Keep captured times as supplied for replayed readings. The machine marks recovered and retried usage deliveries as replay. A first send of a freshly captured live usage event is live even though the service persists its outbound record first. Track first-send eligibility in process by delivery ID, registering it before the spool file can be drained. Use it once, only for the first attempt within five seconds of emission, measured on the machine's monotonic clock. Retried sends, raw offline hooks, records recovered after restart and events waiting longer in the queue are replay. On replay, discard a future-dated sample instead of clamping it. When the latest accepted sample came from another machine, discard a sample whose capture time is no more than two minutes later than that sample's original capture time, including a delayed observation on a first send. Use the same rule for all observations so a two-minute ordering ambiguity never looks like a new same-window percentage drop. That covers uncertain ordering within the supported one-minute skew in either direction. Persist the original timestamp privately for this comparison, falling back to the latest reading's timestamp for legacy records. Use the existing hub machine resolver to compare canonical registry identities, so a probe for the hub host and a live event naming it as hub use the same identity. For the same machine, compare replay and latest original capture times as well as enforcing the regular newest-reading check. These guards affect samples only. Actual limit events are still processed separately. Document the optional replay marker in `machine/API.md`. On upgraded machine services, usage events explicitly report whether the send is fresh or replayed. Older machine event payloads without that field use the conservative replay policy. The marker can change across retries, while delivery ID and observation data stay the same. The hub's own probe calls do not use the outbound event spool. A reading over one minute ahead retains the existing latest-snapshot behavior but cannot supply history, even after the clock catches up. Use the same observation rules for live readings and probes, keeping the probe's existing start timestamp. Accept a history sample only when the observation and reset times parse, the reset is later than the observation, and the weekly percentage is finite and in [0, 100]. Compare reset times by instant by default. Add an optional connector manifest field under `usage` for weekly reset precision in milliseconds, validated as a positive integer when present. Claude declares 60000 because its idle probe reports minute precision while live reports can include seconds. Group a reset by flooring its epoch milliseconds to that precision. The hub uses the registry field and preserves the latest raw reset timestamp for expiry, display and capacity decisions. Document the field and regenerate the connector registry. Start a new series at a different reset or any decrease in used percentage. A reading with no usable weekly values does not add an observation. Eligibility always requires the latest snapshot to match the history's newest observation, so a snapshot with missing weekly values cannot drive forecast decisions.

In the session limit path, write limit metadata with a separate, queued usage-store operation. Read and update the current account record inside the write, changing only its limit metadata and leaving the last provider reading time and weekly values intact. If no provider reading exists, store the limit with the account identity and empty windows and no observation time. Accept the first genuine reading on that record regardless of the synthetic limit record's existence and carry forward the unexpired limit as today. Idle polling must treat a limit-only record without an observation time as having no prior sample and still honor the existing attempt throttle. When a limit event also carries a genuine reading, retain that reading as an observation and apply the separate limit update without adding another sample. Provider readings with a genuine limit field still use the regular observation path.

Keep history for a rolling 24 hours, with at most 512 runs of consecutive equal percentages per account. Store the first and latest observation times for each run, along with its percentage. A new percentage starts a new run, so compaction preserves the readings on each side of every increase. Drop runs whose latest observation is older than the cutoff and drop oldest runs if the count exceeds the cap. Also apply the cutoff when evaluating the forecast. Keep both actual endpoints of a run that crosses the cutoff. Compare window keys and percentages using the latest accepted sample before compaction. Reuse the latest reading and stored history from one read of the usage store in Usage summary, new-session placement and live account switching. Existing consumers of latest readings still get the same shape.

For machine usage-source hooks, stamp the event once in `machine/lib/hook-post.js` before the first HTTP attempt. Use that captured time as the parsed reading's `at` in the machine service, and preserve it through spooling and preparation. For an older raw usage-source spool event without a valid capture time, use the epoch-millisecond prefix of the existing spool filename if it follows the hook-post naming convention. If neither time is usable, ignore that old usage sample and leave any newer reading intact. Already prepared events retain their saved reading timestamps. An unstamped live HTTP usage-source event uses the machine receipt time, continuing to accept the existing live payload. Scope this timestamp change to usage-source hooks. Idle probes and usage readings parsed from turn transcripts keep their observation times.

Enable live polling for Codex through its existing connector manifest option for read-only usage probes during live sessions. Keep the existing probe interval and the attempt throttle. Use the probe's existing start timestamp and the normal ordering guard, so a probe finishing after a newer turn reading cannot replace it. Keep the Codex turn-end reading, spool payload and rollout offsets unchanged. Regenerate the connector registry and update the targeted poll characterization and usage documentation.

### S2. Estimate from observed usage

For each unpaused, non-spend account, collect adjacent increases from its weekly series if its latest snapshot matches the newest observation, is dated at or before now and has a future weekly reset. Bound each increase by the last actual observation of the lower percentage and the first actual observation of the higher percentage in the next run. Count an increase only when both bounds are within the prior 24 hours. No increase is inferred across resets, from a synthetic zero, before the first observation or through the cutoff.

Establish sustained use at the provider level. Require two measured increases with strictly more than five hours from the end of the earlier interval to the start of the later one, possibly on different accounts. Both bounds of that later interval must fall in the past six hours. A higher reading first collected after a long gap does not prove the increase was recent. An unchanged reading does not refresh an increase.

Measure the overall pace for each qualifying pair in the range from the earlier interval's lower bound to the later interval's upper bound. Separately measure the provider's recent pace for the three hours ending at the latest eligible actual weekly observation across the active accounts. Require that observation to be no more than three hours old. Anchoring the cap at its observation rather than its arrival avoids shrinking the measured period during delivery. In each range, sum only increases fully bounded within it, weighting by account capacity, then divide by 100, total provider capacity and the range's hours. Before using a forecast, the recent range must contain two non-overlapping increases whose end times are at least 30 minutes apart. Adjacent intervals may share an endpoint. It also requires and measured consumption of at least two percentage points of total provider capacity. Compare the consumption threshold inclusively, allowing for floating-point roundoff (one trillionth of a capacity fraction). Take the highest pair rate and cap it at that single provider-wide recent rate. Reuse weighted range totals across candidates instead of scanning every increase for every pair.

The recent cap keeps a small return to work from projecting a much faster earlier burst, even if older pairs still qualify. The overall range includes the time between observed increases. Each pair's range stays fixed and the recent range is always three hours. An increase or pair can age out. At a constant refill horizon and with unchanged account capacity and readings, passage of time by itself cannot make risk worse. If there is no positive supported rate, skip the run-out date and forecast warning.

Keep the existing weighted weekly used and left values, the selection of the earliest future refill and the exclusions for paused and spend-based accounts. With a positive rate, calculate projected run-out from current left and compare it with the first refill as before. When the first account refills, recalculate current capacity and compare against the next known refill. A warning or reserve can turn on then if the next refill is further away, even without a new reading.

### S3. Use the estimate for warnings and placement

Use the provider rate from S2 for both the Usage warning and the margin used by both new-session placement and live account switching before the earliest refill. When the estimate is unavailable, compare the current left with the configured reserve margin if current left and a future refill are known. A role's forecast-driven holdback can disappear when evidence goes stale or the rate slows. Existing role exemptions, reserves, provider selection, hard limits, leave thresholds, account refills, and actual low-usage alerts keep their behavior. Missing history cannot override an account's current eligibility.

The live-switch decision at the provider limit uses this forecast. When it does not switch, the existing limit-expiry Continue path applies. Automatic retries after a forecast hold clears belong to the follow-up.

Keep the current Usage layout and below-threshold notice. Update the **Keep for leads (%)** hint to explain that the reserve compares projected left at refill when an estimate exists, and current left when a refill is known but there is no estimate. Phrase the amber forecast as an estimate conditional on observed sustained pace, keeping the estimated run-out time and the first refill visible. A forecast alone may set the Settings dot subject to the current seen rules. During history collection, show current usage normally with no forecast warning. Explain the difference between observed usage, the forecast and actual limits in the agent models guide and guide index, including why a short burst can show consumption without a run-out warning. Update the existing account-limit answer to describe how the reserve affects an immediate switch and how the original account continues at expiry if it stays in place. Update the Settings guide answer about reserving capacity for leads to describe both comparisons, which require a known future refill. Update existing guide source references if the relevant code moves.

### S4. Validation

- `node --test viewer/test/app-usage.test.js viewer/test/app-balancer.test.js viewer/test/app-switch.test.js viewer/test/app-hub.test.js viewer/test/app-openrouter-usage.test.js viewer/test/char-hub-dispatch.test.js`
- `npm --prefix viewer run test:browser -- test/app-accounts.spec.js test/app-settings.spec.js`
- `node --test machine/test/name-guard.test.js machine/test/connectors-contract.test.js machine/test/char-hook.test.js machine/test/char-service-branches.test.js machine/test/steps.test.js machine/test/service.test.js`
- `node connectors/export.js --check`

Run the other file-specific commands selected by the test picker for the implementation's files, as required by repo law.

Update affected fixtures to use timestamped weekly history. Cover a five-hour burst early in a week, including several reported increases within five hours and an isolated increase after a long gap. Assert no forecast warning or projected holdback for those cases with ample current headroom. Cover sustained use with enough evidence to warn and hold back configured roles within the first day, unchanged readings leaving the estimated rate alone at a fixed time and never restoring it after evidence ages out, stale or missing snapshots, a reset, a Claude live-to-idle transition with different timestamp precision, a same-reset percentage drop, out-of-order writes and history bounds, mixed accounts with different weights and resets, and a legacy store. Include two genuine increases over five hours apart with flat readings between them. Compaction must preserve the early time that bounds the first increase. Include sustained work split across accounts with separated observed increases and a recent measured increase on the later account even when the first account has been idle longer than six hours, alongside a five-hour burst that spans accounts and does not qualify. Test that advancing the clock alone cannot create a warning or reserve holdback as an account loses its only increase, with a fixed refill horizon. Test separately that the new horizon is used immediately when the first account refills. Test 30- and 50-point bursts with only one point added more than six hours after the first burst, a case where an older qualifying pair would otherwise override the latest three-hour rate, and a near refill under sustained 4-point-per-hour use. Include a 50-point burst with a short two-point return, which cannot pass the recent spacing gate. Test the inclusive two-point threshold with a Kimi-style fractional reading and a distinct just-below case. Cover the Codex read-only probe while an account has live sessions, including a probe that finishes after a newer turn-end reading. Cover consecutive six-point increases reported every 90 minutes under a near refill, evaluated with a positive delivery delay. Use two adjacent increases that could both be consumed at their shared boundary to confirm they do not establish recent continuity. Assert the cap with increases fully inside and just outside the three-hour boundary. Also include an increase that starts just outside and ends just inside, plus an independently qualifying pair, and assert that only fully bounded increases contribute to the cap. Exercise the machine-to-hub path so a fresh live reading first sent through the spool supplies history with a slightly fast machine, while queued replay and retries follow the conservative policy. Verify that the canonical hub host and its hub alias are the same source. Test that a reading too far ahead cannot qualify by waiting for the clock to catch up. Advance the clock between receipt and recording to exercise the receipt-time check. Assert that a higher reading after a long gap cannot establish recent use even when the earlier qualifying interval exists. Test that a flat observation received after the last qualifying increase goes stale cannot restore the forecast. Keep the unstamped live hook coverage and give raw-spool characterization fixtures a capture time. Exercise a raw hook queued across a machine restart, including legacy filename fallback, so the hub rejects a replay older than a newer observation. Use a second machine with a skewed clock and newer observed usage to verify that neither a replay nor a delayed first send can clobber the current snapshot or history. Check that actual low-usage alerts, current reserve, and account limits still apply independently. Exercise a limit-only event with stale prior data and with a genuine reading in the same event, as well as idle polling after a limit before the first observation. In the live-switch path, verify that the same reserve decision as for new starts permits the switch with ample headroom and no supported forecast, that holdback still applies when forecasted headroom falls below the margin, and that existing Continue behavior at the original limit expiry still works. Exercise the existing Usage view and Settings dot. At the hub, assert that an unseen supported forecast sets the dot when current left is above the notification threshold. Remove only forecast evidence without marking it seen and assert that the dot clears. Use controlled timestamps rather than real delays.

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
| Intent | major | A contributor aging out can shrink the common denominator and create a warning during flat usage. | upheld | S2 uses a fixed time denominator and S4 covers a contributor aging out. |
| Intent | major | The end of an interval can be recent even when the measured increase is old. | upheld | S2 requires both bounds of the later qualifying increase to be recent. |
| Mechanics | major | Advancing the cutoff across flat evidence can trigger a warning or holdback with no reading. | upheld | The S2 denominator is fixed and S4 checks both thresholds. |
| Mechanics | minor | Raw-spool characterization relies on a timestamp eligible under S1. | upheld | S4 includes the fixture and its targeted test. |

### Round 6 — 2026-12-05

**Lanes:** intent (GPT / gpt-6.2-sol), mechanics (GPT / gpt-6.2-sol), cross-family: no.

**Changed since the last round:** Use a fixed rolling day for rate, counting only increases with both bounds inside it. Bound the later qualifying increase entirely within the last six hours. Cover a contributor aging out, clock movement across flat usage, polling after a gap, and the raw-spool fixture.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | A token increase after a heavy burst can sustain an unrealistically high forecast. | upheld | S2 limits the estimate using the pace supported by recent increases. |
| Intent | major | Averaging over a full day can miss steady usage drawing down quota shortly before refill. | upheld | S2 uses the confirmed stretch with a recent pace cap. |
| Intent | major | A forecast can block a live switch longer than its evidence lasts. | upheld | S3 and S4 cover rechecking forecast-deferred switches. |
| Mechanics | major | A refill can change the time horizon without a new reading. | upheld | S2 preserves refill transitions and S4 checks them separately from aging evidence. |
| Mechanics | minor | An equal reading does not lower the estimate at a fixed evaluation time. | upheld | S4 separates an unchanged reading from aging evidence. |
| Mechanics | minor | The Settings dot fixture can pass because of the current usage threshold alone. | upheld | S4 requires a hub-level forecast-only dot check. |

### Round 7 — 2026-12-05

**Lanes:** intent (GPT / gpt-6.2-sol), mechanics (GPT / gpt-6.2-sol), cross-family: no.

**Changed since the last round:** Use measured rates with a three-hour cap, as confirmed by Collin. Recheck live switches held by forecast reserve. Validate aging evidence separately from refill transitions, and isolate the forecast-only notification dot.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | An older qualifying pair can ignore a slowdown in the most recent three hours. | upheld | S2 applies a single provider-wide cap, and S4 covers overlapping pairs. |
| Intent | minor | Original expiry can pass during asynchronous switch selection. | upheld | S3 gives Continue precedence, with an expiry recheck after selection. |
| Intent | minor | The account-limit guide can omit deferred switch recovery. | upheld | S3 names the existing account-limit answer. |
| Mechanics | major | Deferred selection can dispatch to the original account or after its expiry. | upheld | S3 and S4 enforce expiry before dispatch and rule out the original account. |
| Mechanics | major | Rare path: a hub interruption can strand a saved switch intent before the machine accepts it. | accepted-risk | Moved to the follow-up by Decision 21. |
| Mechanics | minor | Clock catch-up can make a future-dated observation eligible. | upheld | S1 excludes it from history on receipt. |
| Mechanics | minor | Validation does not pin the selected three-hour boundary. | upheld | S4 asserts measured intervals directly inside and outside it. |
| Mechanics | minor | The existing account-limit guide answer needs deferred switching. | upheld | S3 names that answer. |

### Round 8 — 2026-12-05

**Lanes:** intent (GPT / gpt-6.2-sol), mechanics (GPT / gpt-6.2-sol), cross-family: no.

**Changed since the last round:** Apply one provider-wide three-hour cap using the evaluation time. Exclude future-dated observations from history. Give original-limit expiry precedence over a deferred switch, update the guide, and pin the cap boundary in validation.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | One point of recent work can still cause warning and holdback after a 50-point burst. | upheld | S2 requires two points of weighted recent use, and S4 covers the example. |
| Intent | major | A slightly fast machine can suppress all of an active account's live history. | upheld | S1 tolerates one minute of forward clock skew. |
| Intent | major | A deferred retry can first start the switch after the original limit expires. | upheld | Existing transport retries can overlap an expiring limit during a normal switch. S3 enforces the deadline on first machine acceptance. |
| Mechanics | major | The switch can start after expiry if the first HTTP attempt did not reach the machine. | upheld | S3 distinguishes first acceptance from recovery of an accepted ID. |
| Mechanics | minor | Queuing before recording can change the clock-skew decision. | upheld | S1 captures receipt before locks and S4 advances the clock in the queue. |
| Mechanics | minor | The three-hour boundary check must cover both interval bounds. | upheld | S4 includes an interval spanning the boundary. |

### Round 9 — 2026-12-05

**Lanes:** intent (GPT / gpt-6.2-sol), mechanics (GPT / gpt-6.2-sol), cross-family: no.

**Changed since the last round:** Require some meaningful recent use before a forecast. Accept small forward clock skew using hub receipt. Enforce the deferred switch deadline at first machine acceptance and cover its retry behavior.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | A short two-point return can still trigger both forecasts. | upheld | S2 also requires recent increases spread in time. |
| Intent | major | A slow machine can start a switch after the hub limit expires. | upheld | S3 uses a one-minute acceptance cushion. |
| Intent | major | The Codex turn scan loses genuine usage observations. | upheld | S1 keeps multiple timestamped observations from the same existing scan. |
| Intent | minor | The deferred deadline needs API documentation. | upheld | S3 updates the machine API reference. |
| Mechanics | major | The hub and machine clocks can disagree on the switch deadline. | upheld | S3 allows for up to one minute of skew. |
| Mechanics | major | Clamping a queued replay can overwrite different-machine latest usage. | upheld | S1 excludes future replays and rejects uncertain cross-machine ordering. |
| Mechanics | major | Old machines can silently ignore the deferred switch deadline. | upheld | S3 gates deferred retries on advertised support. |
| Mechanics | minor | A mathematically exact two-point change may round down in JavaScript. | upheld | S2 specifies an inclusive comparison with roundoff tolerance and S4 pins it. |

### Round 10 — 2026-12-05

**Lanes:** intent (GPT / gpt-6.2-sol), mechanics (GPT / gpt-6.2-sol), cross-family: no.

**Changed since the last round:** Remove automatic switch retries following Collin's decision to split them off. Keep the corrected forecast for the existing immediate switch. Require recent increases spread over time, retain timestamped observations from Codex turns, and guard against out-of-order cross-machine replay.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Marking every outbound spool send as replay discards healthy first live deliveries. | upheld | S1 distinguishes fresh first attempts in process. |
| Intent | major | A gap between intervals can exclude 90-minute sampling of steady use. | upheld | S2 permits adjacent observations and S4 covers steady usage. |
| Intent | major | A five-hour-only final reading can discard earlier Codex weekly history. | upheld | S1 bounds history by the final timestamp even without a weekly window. |
| Intent | minor | The account-limit answer still needs the immediate forecast reserve. | upheld | S3 names this guide change. |
| Mechanics | major | Live sends, queued sends and retries need explicit replay semantics. | upheld | S1 distinguishes them and S4 checks the service path. |
| Mechanics | major | A final five-hour-only Codex reading prevents recording valid weekly history. | upheld | S1 retains history and separately gates forecast eligibility. |
| Mechanics | minor | Machine aliases can turn a same-machine replay into cross-machine ordering. | upheld | S1 canonicalizes machine identity with the existing resolver. |

### Round 11 — 2026-12-05

**Lanes:** intent (GPT / gpt-6.2-sol), mechanics (GPT / gpt-6.2-sol), cross-family: no.

**Changed since the last round:** Preserve adjacent observations during sustained use. Distinguish fresh first sends from replay and canonicalize machine identity. Preserve Codex weekly history behind a five-hour-only final reading and update the existing account-limit guide answer.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | A positive delivery delay can make a 90-minute cadence miss the cap. | upheld | S2 anchors the cap to the last observed time and S4 includes delay. |
| Intent | major | Adjacent intervals can conceal a brief burst at their common boundary. | upheld | S2 establishes continuity over six hours with separated bounds, and S4 checks the shared-boundary case. |
| Intent | major | A delayed first send can clobber newer usage from another machine. | upheld | S1 applies the clock-ordering guard to all cross-machine observations. |
| Intent | minor | Replay metadata changes the documented identical retry body. | upheld | S1 updates the event API contract. |
| Mechanics | major | The sparse observation example only works with zero evaluation delay. | upheld | S2 timestamps the cap at the latest observation. |
| Mechanics | major | Interleaved turn completions can discard legitimate historical batches. | upheld | S1 drops retrospective batches and obtains current observations using the account probe. |
| Mechanics | major | A rollout scan can persist its offset before a batch is durable. | upheld | S1 drops the batch and preserves the existing rollout offset path. |
| Mechanics | major | A single hub receipt can collapse multiple future timestamps within a batch. | upheld | S1 no longer sends batches. Samples are observed and recorded individually. |
| Mechanics | minor | The API omits replay-marker semantics for older services. | upheld | S1 documents the marker, missing-field policy and delivery identity. |

### Round 12 — 2026-12-05

**Lanes:** intent (GPT / gpt-6.2-sol), mechanics (GPT / gpt-6.2-sol), cross-family: no.

**Changed since the last round:** Replace Codex turn-history batches with the existing read-only probe during live sessions. Use separate continuity and cap windows and anchor the three-hour cap at the latest actual weekly observation. Apply the ordering guard on delayed first sends and document replay metadata.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
